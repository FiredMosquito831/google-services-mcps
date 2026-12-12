/**
 * Curated Drive tools (drive_*) and Sheets tools (sheets_*), served by the gdrive server.
 * Read: search, list recent, get file, read text, download; Sheets get values.
 * Write: create folder, create text file, create file (a blank Google file or an upload); update a file's metadata
 * (rename, move, star, description); untrash a file; Sheets write values, insert rows.
 * Destructive: trash file (asks for approval first).
 *
 * Auth: OAuth user token from `gsm login workspace-user`. The local-file guard is in local-files.ts (shared with Gmail
 * attachments); the text of Office and OpenDocument files in office-text.ts.
 */
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { drive, type drive_v3 } from '@googleapis/drive';
import type { JWT, OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import type { RuntimeConfig } from '../core/config.js';
import { getAuthClient, googleScopes } from '../core/auth.js';
import { defineTool, type PreparedAction, type ToolDef } from '../core/tools.js';
import { base64Part, base64PartBytes, base64PartsNote, fitItems, fitText } from '../core/result-shape.js';
import { checkLocalFile, mimeTypeOf, protectedPaths } from './local-files.js';
import { OFFICE_TYPES, officeText } from './office-text.js';

type Auth = OAuth2Client | JWT;

// The account is chosen per call (see account-context.ts), so the client is not cached here.
async function authFor(cfg: RuntimeConfig): Promise<Auth> {
  return getAuthClient('workspace-user', cfg);
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const GOOGLE_PREFIX = 'application/vnd.google-apps.';
const MIME_RE = /^[\w.+-]+\/[\w.+-]+$/;

/** Export targets for Google Workspace files read as text. Sheets have no text/plain export; CSV is the text form. */
const EXPORT_TEXT: Record<string, string> = {
  'application/vnd.google-apps.document': 'text/plain',
  'application/vnd.google-apps.presentation': 'text/plain',
  'application/vnd.google-apps.spreadsheet': 'text/csv',
};

/** Default export types for drive_download: text, as Google's download_file_content defaults to; a drawing as PNG. */
const EXPORT_DEFAULT: Record<string, string> = {
  ...EXPORT_TEXT,
  'application/vnd.google-apps.drawing': 'image/png',
  'application/vnd.google-apps.script': 'application/vnd.google-apps.script+json',
};

/**
 * application types whose content is text a person reads: JSON, XML (SVG is XML), YAML, CSV, TOML, source code. Read as
 * text by drive_read_text; every other type is bytes, which drive_download returns.
 */
const TEXT_APPLICATION = new Set([
  'application/json',
  'application/xml',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
  'application/x-toml',
  'application/csv',
  'application/javascript',
  'application/ecmascript',
  'application/x-ndjson',
  'application/ndjson',
  'application/sql',
  'application/graphql',
  'application/x-sh',
  'application/x-shellscript',
]);

/** True for a content type whose bytes are text: text/*, the text application types, and +json, +xml or +yaml types. */
export function isTextMime(mime: string): boolean {
  return mime.startsWith('text/') || TEXT_APPLICATION.has(mime) || /[+](json|xml|yaml)$/.test(mime);
}

/** One cell of a spreadsheet row as CSV (RFC 4180 quoting, which the export format uses too). */
const csvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Spreadsheet values as CSV text, the form Drive's own CSV export has. */
export const csvOf = (rows: readonly (readonly unknown[])[]): string => rows.map((row) => row.map(csvCell).join(',')).join('\n');

/** Blank Google files drive_create_file makes, and the Google type an upload is converted to. */
const GOOGLE_TYPES = {
  document: 'application/vnd.google-apps.document',
  spreadsheet: 'application/vnd.google-apps.spreadsheet',
  presentation: 'application/vnd.google-apps.presentation',
  folder: FOLDER_MIME,
} as const;

/** The largest Office or OpenDocument file drive_read_text downloads to read: 20 MB (the file is held in memory). */
export const OFFICE_READ_MAX_BYTES = 20 * 1024 * 1024;

/** At most this many pages of 100 comments are read with include_comments. */
const COMMENT_PAGES = 10;

/** Bytes of a media or export answer, whatever form the HTTP layer gave them in. */
function bytesOf(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  throw new Error('Drive returned no file content.');
}

/** base64 text: the standard or the URL-safe alphabet, padding optional, whitespace ignored. */
const BASE64_RE = /^[A-Za-z0-9+/_-]*={0,2}$/;

// ---------- Drive helpers ----------

function driveSummary(f: drive_v3.Schema$File) {
  return {
    id: f.id,
    name: f.name,
    mime_type: f.mimeType,
    modified_time: f.modifiedTime,
    owners: (f.owners ?? []).map((o) => o.emailAddress ?? o.displayName),
    web_view_link: f.webViewLink,
  };
}

/** Recent-file orders, as Google's list_recent_files names them, and the Drive orderBy each one sends. */
const RECENT_ORDER = {
  recency: 'recency desc',
  lastModified: 'modifiedTime desc',
  lastModifiedByMe: 'modifiedByMeTime desc',
  viewedByMe: 'viewedByMeTime desc',
} as const;

// ---------- Sheets (requests on the auth client: this package has no Sheets client library) ----------

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const VALUE_RENDER = { formatted: 'FORMATTED_VALUE', unformatted: 'UNFORMATTED_VALUE', formula: 'FORMULA' } as const;

/** data: values are stored as given (RAW), so "=A1+B1" stays text. formulas: parsed as if typed (USER_ENTERED). */
export const VALUE_INPUT = { data: 'RAW', formulas: 'USER_ENTERED' } as const;

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const spreadsheetId = z.string().min(1).describe('The spreadsheet ID (the file ID in Drive, the long part of its URL).');

/** Full parent ids live outside preview: approval shows bounded strings while move executes real ids. */
type UpdatePrepared = PreparedAction & { parents: string[] };
type UpdateArgs = { name?: string; description?: string; starred?: boolean; parent_id?: string; add_parent_id?: string; remove_parent_id?: string };
const bound = (s: string) => (s.length > 200 ? `${s.slice(0, 197)}...` : s);

/** Validation shared between prepare and handler so invalid calls never read Google. */
function validateUpdateArgs({ name, description, starred, parent_id, add_parent_id, remove_parent_id }: UpdateArgs): void {
  const given = [name, description, starred, parent_id, add_parent_id, remove_parent_id].filter((v) => v !== undefined).length;
  if (given === 0) throw new Error('Nothing to change: give name, description, starred, parent_id, add_parent_id or remove_parent_id.');
  if (parent_id !== undefined && (add_parent_id !== undefined || remove_parent_id !== undefined)) {
    throw new Error('parent_id moves the file on its own. Give it without add_parent_id and remove_parent_id.');
  }
}

const SHEETS_READ_SCOPES = googleScopes('drive', 'drive.readonly', 'spreadsheets', 'spreadsheets.readonly');
const DOCS_URL = 'https://docs.googleapis.com/v1/documents';
const SLIDES_URL = 'https://slides.googleapis.com/v1/presentations';
const EXPORT_CACHE_TTL_MS = 60_000;
const EXPORT_CACHE_MAX_BYTES = 20 * 1024 * 1024;

interface DocsParagraphElement {
  textRun?: { content?: string };
}

interface DocsStructuralElement {
  paragraph?: { paragraphStyle?: { namedStyleType?: string }; elements?: DocsParagraphElement[] };
  table?: { tableRows?: Array<{ tableCells?: Array<{ content?: DocsStructuralElement[] }> }> };
}

function docsBodyText(content: DocsStructuralElement[] | undefined): string {
  const lines: string[] = [];
  for (const el of content ?? []) {
    if (el.paragraph?.elements) {
      const text = el.paragraph.elements.map((e) => e.textRun?.content ?? '').join('').replace(/\s+$/, '');
      if (text) lines.push(text);
    } else if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const cells = (row.tableCells ?? []).map((c) =>
          (c.content ?? []).map((p) => (p.paragraph?.elements ?? []).map((e) => e.textRun?.content ?? '').join('').trim()).filter(Boolean).join(' '),
        );
        if (cells.some(Boolean)) lines.push(`| ${cells.join(' | ')} |`);
      }
    }
  }
  return lines.join('\n');
}

interface SlidesElement {
  objectId?: string;
  shape?: { shapeType?: string; text?: { textElements?: Array<{ textRun?: { content?: string } }> } };
  table?: { tableRows?: Array<{ tableCells?: Array<{ text?: { textElements?: Array<{ textRun?: { content?: string } }> } }> }> };
}

function slideElementsText(elements: SlidesElement[] | undefined): string[] {
  const out: string[] = [];
  for (const el of elements ?? []) {
    const shapeText = (el.shape?.text?.textElements ?? []).map((t) => t.textRun?.content ?? '').join('').trim();
    if (shapeText) out.push(shapeText);
    if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const rowText = (row.tableCells ?? []).map((c) => (c.text?.textElements ?? []).map((t) => t.textRun?.content ?? '').join('').trim()).filter(Boolean).join(' | ');
        if (rowText) out.push(rowText);
      }
    }
  }
  return out;
}

export async function buildTools(cfg: RuntimeConfig): Promise<ToolDef[]> {
  const driveApi = async () => drive({ version: 'v3', auth: await authFor(cfg) });
  const exportCache = new Map<string, { data: Buffer; expiresAt: number }>();
  const googleRequest = async <T>(opts: { url: string; method: 'GET' | 'PUT' | 'POST'; params?: Record<string, unknown>; data?: unknown }): Promise<T> => {
    const auth = (await authFor(cfg)) as OAuth2Client;
    const u = new URL(opts.url);
    for (const [k, v] of Object.entries(opts.params ?? {})) {
      if (v === undefined) continue;
      if (Array.isArray(v)) for (const item of v) u.searchParams.append(k, String(item));
      else u.searchParams.set(k, String(v));
    }
    return (await auth.request<T>({ url: u.toString(), method: opts.method, ...(opts.data !== undefined ? { data: opts.data } : {}) })).data;
  };
  const sheetsRequest = googleRequest;
  // Room for the JSON around base64 data: the whole answer must fit the result limit, or it would be cut.
  const room = cfg.maxResultChars - 1000;
  // Bytes of one part, when drive_download reads a file in parts (offset).
  const part = base64PartBytes(cfg.maxResultChars);

  /** Comment threads of a file, for drive_read_text with include_comments. Bounded: COMMENT_PAGES pages of 100. */
  async function readComments(api: drive_v3.Drive, fileId: string): Promise<{ comments: Array<Record<string, unknown>>; more: boolean }> {
    const comments: Array<Record<string, unknown>> = [];
    let pageToken: string | undefined;
    for (let page = 0; page < COMMENT_PAGES; page++) {
      const res = await api.comments.list({
        fileId,
        pageSize: 100,
        pageToken,
        // Drive's comment methods need fields.
        fields:
          'nextPageToken, comments(id, author(displayName, emailAddress), content, quotedFileContent(value), resolved, createdTime, deleted, replies(author(displayName, emailAddress), content, createdTime, deleted))',
      });
      for (const c of res.data.comments ?? []) {
        if (c.deleted) continue;
        comments.push({
          id: c.id,
          author: c.author?.emailAddress ?? c.author?.displayName,
          content: c.content,
          ...(c.quotedFileContent?.value ? { quoted_text: c.quotedFileContent.value } : {}),
          resolved: c.resolved ?? false,
          created_time: c.createdTime,
          replies: (c.replies ?? [])
            .filter((r) => !r.deleted)
            .map((r) => ({ author: r.author?.emailAddress ?? r.author?.displayName, content: r.content, created_time: r.createdTime })),
        });
      }
      pageToken = res.data.nextPageToken ?? undefined;
      if (!pageToken) return { comments, more: false };
    }
    return { comments, more: true };
  }

  /** What drive_trash_file shows before it asks: the file's name, type and whether it is in the trash already. Read only. */
  async function trashPreview(file_id: string): Promise<Record<string, unknown>> {
    const api = await driveApi();
    const res = await api.files.get({ fileId: file_id, fields: 'id, name, mimeType, trashed', supportsAllDrives: true });
    return {
      file_id,
      name: res.data.name,
      mime_type: res.data.mimeType,
      already_trashed: res.data.trashed ?? false,
      effect: 'Moves the file to Drive trash. Restorable from trash.',
    };
  }

  return [
    // ---- read ----
    defineTool({
      name: 'drive_search',
      title: 'Search Drive',
      description:
        "Search Drive files with Drive query syntax (matches search_files in Google's Drive MCP server, which takes its own query dialect: here it is Drive's q, such as \"name contains 'report'\" or \"'<folder id>' in parents\"). Includes shared drives. Returns id, name, mimeType, modifiedTime, owners and webViewLink.",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.metadata', 'drive.metadata.readonly', 'drive.readonly'),
      inputSchema: {
        q: z.string().optional().describe("Drive query, for example \"name contains 'report' and trashed = false\""),
        page_size: z.number().int().min(1).max(100).optional().describe('1 to 100. Default 20.'),
        page_token: z.string().optional().describe('next_page_token from the previous call'),
      },
      async handler({ q, page_size, page_token }) {
        const api = await driveApi();
        const base = {
          q,
          pageSize: page_size ?? 20,
          pageToken: page_token,
          fields: 'nextPageToken, incompleteSearch, files(id, name, mimeType, modifiedTime, owners(displayName, emailAddress), webViewLink)',
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
        };
        let res;
        try {
          res = await api.files.list({ ...base, corpora: 'allDrives' });
        } catch (err) {
          const status = (err as { code?: number; response?: { status?: number } })?.code ?? (err as { response?: { status?: number } })?.response?.status;
          if (status !== 400) throw err;
          res = await api.files.list({ ...base, corpora: 'user' });
        }
        return {
          files: (res.data.files ?? []).map(driveSummary),
          next_page_token: res.data.nextPageToken ?? undefined,
          ...(res.data.incompleteSearch ? { incomplete_search: true } : {}),
        };
      },
    }),
    defineTool({
      name: 'drive_list_recent',
      title: 'List recent Drive files',
      description:
        "List the most recent files, newest first (matches list_recent_files in Google's Drive MCP server). order_by: recency (the latest of the file's dates, the default), lastModified (by anyone), lastModifiedByMe or viewedByMe. Folders and trashed files are left out. 10 a page by default.",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.metadata', 'drive.metadata.readonly', 'drive.readonly'),
      inputSchema: {
        order_by: z.enum(['recency', 'lastModified', 'lastModifiedByMe', 'viewedByMe']).optional().describe('Default recency.'),
        page_size: z.number().int().min(1).max(100).optional().describe('1 to 100. Default 10.'),
        page_token: z.string().optional().describe('next_page_token from the previous call'),
      },
      async handler({ order_by, page_size, page_token }) {
        const api = await driveApi();
        const res = await api.files.list({
          q: `trashed = false and mimeType != '${FOLDER_MIME}'`,
          orderBy: RECENT_ORDER[order_by ?? 'recency'],
          pageSize: page_size ?? 10,
          pageToken: page_token,
          fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, modifiedByMeTime, viewedByMeTime, owners(displayName, emailAddress), webViewLink)',
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
        });
        return {
          order_by: order_by ?? 'recency',
          files: (res.data.files ?? []).map((f) => ({ ...driveSummary(f), modified_by_me_time: f.modifiedByMeTime ?? null, viewed_by_me_time: f.viewedByMeTime ?? null })),
          next_page_token: res.data.nextPageToken ?? undefined,
        };
      },
    }),
    defineTool({
      name: 'drive_get_file',
      title: 'Get Drive file',
      description:
        "Get metadata for one Drive file (matches get_file_metadata in Google's Drive MCP server): name, type, size, description, extension, dates (created, modified, last viewed by you, shared with you), owners, parents, whether it can hold files, and link. Drive's API has no content snippet; read the content with drive_read_text.",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.metadata', 'drive.metadata.readonly', 'drive.readonly'),
      inputSchema: { file_id: z.string() },
      async handler({ file_id }) {
        const api = await driveApi();
        const res = await api.files.get({
          fileId: file_id,
          fields:
            'id, name, mimeType, size, createdTime, modifiedTime, owners(displayName, emailAddress), parents, trashed, webViewLink, description, fileExtension, viewedByMeTime, sharedWithMeTime, capabilities(canAddChildren)',
          supportsAllDrives: true,
        });
        const f = res.data;
        return {
          ...driveSummary(f),
          size: f.size,
          created_time: f.createdTime,
          parents: f.parents,
          trashed: f.trashed,
          // Added in 1.9.0 (Google's get_file_metadata returns these).
          description: f.description ?? null,
          file_extension: f.fileExtension ?? null,
          viewed_by_me_time: f.viewedByMeTime ?? null,
          shared_with_me_time: f.sharedWithMeTime ?? null,
          can_add_children: f.capabilities?.canAddChildren ?? false,
        };
      },
    }),
    defineTool({
      name: 'drive_read_text',
      title: 'Read Drive file as text',
      description:
        `Read the text of a file (matches read_file_content in Google's Drive MCP server): Google Docs and Slides as plain text, Sheets as CSV, text files (text/*, JSON, XML and SVG, YAML, TOML, CSV, source code), and Word, Excel and PowerPoint (docx, xlsx, pptx) and OpenDocument (odt, ods, odp) files up to ${OFFICE_READ_MAX_BYTES / 1024 / 1024} MB, whose text is taken from the downloaded file (Drive exports only Google files). A spreadsheet reads its first sheet, as Drive's CSV export does; "sheets" names every sheet and "sheet" reads one by name. PDF and image text (a scan, a photo metafile) is not read: Drive has no public text-extraction call, and this server has no PDF reader, so the call refuses rather than return nonsense; use drive_download for the bytes. include_comments adds the file's comment threads. A longer text comes in parts: next_offset, passed as offset, reads on.`,
      kind: 'read',
      scopes: googleScopes('drive', 'drive.readonly'),
      inputSchema: {
        file_id: z.string(),
        max_chars: z
          .number()
          .int()
          .min(100)
          .max(200000)
          .optional()
          .describe('Cap on returned characters. Default 20000. The text also stops where the answer would pass the result limit; next_offset then continues.'),
        offset: z.number().int().min(0).optional().describe('Start at this character of the text, from 0: next_offset of the previous answer reads on.'),
        sheet: z.string().optional().describe('A spreadsheet only: the name of the sheet to read (a tab of it), from "sheets". Without it the first sheet is read, as the CSV export does.'),
        include_comments: z.boolean().optional().describe('Also return the comment threads (author, text, quoted text, replies, resolved). Default false.'),
      },
      async handler({ file_id, max_chars, offset, sheet, include_comments }, ctx) {
        if (sheet !== undefined && ctx.grantedScopes !== null && !ctx.hasScope(SHEETS_READ_SCOPES)) {
          throw new Error(
            'Reading a named spreadsheet tab needs a Drive or Sheets read scope (drive.readonly, drive, spreadsheets.readonly, or spreadsheets). Sign in again with workspace-user or pass a broader scope.',
          );
        }
        const api = await driveApi();
        const meta = await api.files.get({ fileId: file_id, fields: 'id, name, mimeType', supportsAllDrives: true });
        const mime = meta.data.mimeType ?? '';
        const exportMime = EXPORT_TEXT[mime];
        const isSheet = mime === 'application/vnd.google-apps.spreadsheet';

        /** The sheets (tabs) of a spreadsheet. A failure is not fatal: the CSV export still reads the first one. */
        async function tabsOf(): Promise<string[] | undefined> {
          try {
            const res = await sheetsRequest<{ sheets?: Array<{ properties?: { title?: string; sheetType?: string } }> }>({
              url: `${SHEETS}/${encodeURIComponent(file_id)}`,
              method: 'GET',
              params: { fields: 'sheets.properties(title,sheetType)' },
            });
            const tabs = (res.sheets ?? []).map((s) => s.properties?.title).filter((t): t is string => typeof t === 'string');
            return tabs.length > 0 ? tabs : undefined;
          } catch {
            return undefined;
          }
        }

        let raw: unknown;
        let source: string | undefined;
        let tabPart: Record<string, unknown> = {};
        if (isSheet && sheet !== undefined) {
          const tabs = await tabsOf();
          if (tabs && !tabs.includes(sheet)) {
            throw new Error(`"${sheet}" is not a sheet of "${meta.data.name ?? file_id}". Its sheets: ${tabs.join(', ')}.`);
          }
          let values: { values?: unknown[][] };
          try {
            values = await sheetsRequest<{ values?: unknown[][] }>({
              url: `${SHEETS}/${encodeURIComponent(file_id)}/values/${encodeURIComponent(sheet)}`,
              method: 'GET',
              params: { valueRenderOption: 'FORMATTED_VALUE' },
            });
          } catch (err) {
            const status = (err as { code?: number; response?: { status?: number } })?.code ?? (err as { response?: { status?: number } })?.response?.status;
            if (status === 403) {
              throw new Error(
                `Google Sheets refused reading sheet "${sheet}" (HTTP 403). Ensure your token includes spreadsheets.readonly (or drive.readonly/drive) for Sheets API access, or use sheets_get_values after re-authenticating.`,
              );
            }
            throw err;
          }
          raw = csvOf(values.values ?? []);
          source = `values of the sheet "${sheet}"`;
          if (tabs) tabPart = { sheet, sheets: tabs };
        } else if (exportMime) {
          raw = (await api.files.export({ fileId: file_id, mimeType: exportMime }, { responseType: 'text' })).data;
          if (isSheet) {
            // Drive exports a spreadsheet as CSV one sheet deep; say which one, so a second sheet is not read as an empty one.
            const tabs = await tabsOf();
            if (tabs) {
              tabPart = {
                sheet: tabs[0],
                sheets: tabs,
                ...(tabs.length > 1
                  ? { sheet_note: `Drive's CSV export reads the first sheet only (${tabs[0]}). This spreadsheet has ${tabs.length} sheets: ${tabs.join(', ')}. Read another with "sheet", or one range with sheets_get_values.` }
                  : {}),
              };
            }
          }
        } else if (isTextMime(mime)) {
          raw = (await api.files.get({ fileId: file_id, alt: 'media', supportsAllDrives: true }, { responseType: 'text' })).data;
        } else if (OFFICE_TYPES[mime]) {
          const sized = await api.files.get({ fileId: file_id, fields: 'size', supportsAllDrives: true });
          const size = Number(sized.data.size ?? 0);
          if (size > OFFICE_READ_MAX_BYTES) {
            throw new Error(
              `"${meta.data.name ?? file_id}" is ${size} bytes, over the ${OFFICE_READ_MAX_BYTES} bytes drive_read_text reads from an Office file. Open it in Drive, or convert it to a Google file there and read that.`,
            );
          }
          const media = await api.files.get({ fileId: file_id, alt: 'media', supportsAllDrives: true }, { responseType: 'arraybuffer' });
          raw = officeText(bytesOf(media.data), mime);
          source = 'text taken from the downloaded file';
        } else if (mime === 'application/pdf') {
          throw new Error(
            `"${meta.data.name ?? file_id}" is a PDF, and reading its text needs a PDF extractor this server does not have. Use drive_download for the bytes (it stores nothing on this machine), or open the file in Drive, where a PDF's text can be copied.`,
          );
        } else if (mime.startsWith('image/')) {
          throw new Error(
            `"${meta.data.name ?? file_id}" is an image (mimeType ${mime}). This server does not read text out of an image: Drive has no public text-extraction call. Use drive_download for the bytes, or open the file in Drive.`,
          );
        } else {
          throw new Error(
            `Cannot read "${meta.data.name ?? file_id}" as text (mimeType ${mime || 'unknown'}). drive_read_text supports Google Docs, Sheets, Slides, text files (text/*, JSON, XML, YAML) and Office or OpenDocument files (docx, xlsx, pptx, odt, ods, odp). Use drive_download for the bytes, or drive_get_file for metadata.`,
          );
        }
        if (typeof raw !== 'string') throw new Error('Drive returned no text content for this file.');

        const start = offset ?? 0;
        if (start > raw.length) throw new Error(`offset ${start} is past the end of the text (${raw.length} characters).`);
        const comments = include_comments === true ? await readComments(api, file_id) : undefined;
        const commentPart = comments ? { comments: comments.comments, ...(comments.more ? { comments_note: `Only the first ${COMMENT_PAGES * 100} comment threads were read.` } : {}) } : {};
        const answer = (text: string, withComments = true) => {
          const end = start + text.length;
          return {
            id: meta.data.id,
            name: meta.data.name,
            mime_type: mime,
            ...(offset !== undefined ? { offset: start } : {}),
            ...(end < raw.length ? { next_offset: end } : {}),
            text,
            text_total_chars: raw.length,
            truncated: end < raw.length,
            ...(source ? { text_source: source } : {}),
            ...tabPart,
            ...(withComments ? commentPart : {}),
          };
        };
        // The text is as long as max_chars allows and as long as the answer (escapes counted) fits the result limit. The
        // comments take at most half of it: more of them are cut at whole threads by the result limit, not the text.
        const rest = JSON.stringify(answer('', false)).length + 40;
        const commentRoom = comments ? Math.min(JSON.stringify(commentPart).length, Math.floor(cfg.maxResultChars / 2)) : 0;
        return answer(fitText(raw.slice(start), max_chars ?? 20000, Math.max(0, cfg.maxResultChars - rest - commentRoom)));
      },
    }),
    defineTool({
      name: 'drive_download',
      title: 'Download Drive file',
      description: `Download a file's content as base64 (matches download_file_content in Google's Drive MCP server). A Google Docs, Sheets, Slides or Drawings file is exported to export_mime_type (default: text/plain for Docs and Slides, text/csv for Sheets, image/png for Drawings; for example application/pdf or the Office type). The base64 text must fit this server's result limit (GSM_MAX_RESULT_CHARS, now ${cfg.maxResultChars} characters, so files up to about ${part} bytes); a larger file returns its size and a note instead, and is not downloaded when Drive reports its size. With offset, it returns one part of ${part} bytes and next_offset (join the data_base64 parts in order). For readable text, drive_read_text is smaller.`,
      kind: 'read',
      scopes: googleScopes('drive', 'drive.file', 'drive.readonly'),
      inputSchema: {
        file_id: z.string(),
        export_mime_type: z.string().optional().describe('Google files only: the type to export to, for example application/pdf. Ignored for other files.'),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Read the file in parts: the first byte of this part, 0 for the first, then next_offset from the previous answer. Without it, a file over the result limit returns its size and a note.'),
      },
      async handler({ file_id, export_mime_type, offset }) {
        const api = await driveApi();
        const meta = await api.files.get({ fileId: file_id, fields: 'id, name, mimeType, size', supportsAllDrives: true });
        const mime = meta.data.mimeType ?? '';
        const name = meta.data.name ?? file_id;
        const tooLarge = (bytes: number, contentType: string) => ({
          id: meta.data.id,
          name,
          mime_type: contentType,
          size_bytes: bytes,
          data_base64: null,
          note: `The content is ${bytes} bytes, ${Math.ceil(bytes / 3) * 4} characters as base64, over this server's result limit of ${cfg.maxResultChars} characters (GSM_MAX_RESULT_CHARS). Raise GSM_MAX_RESULT_CHARS to at least ${Math.ceil(bytes / 3) * 4 + 1000} to download it here, or open it in Drive. ${base64PartsNote(bytes, part)}`,
        });
        let data: Buffer;
        let contentType: string;
        if (mime.startsWith(GOOGLE_PREFIX)) {
          contentType = export_mime_type ?? EXPORT_DEFAULT[mime] ?? '';
          if (!contentType) throw new Error(`"${name}" is a ${mime} file, which has no default export. Give export_mime_type, for example application/pdf.`);
          if (!MIME_RE.test(contentType)) throw new Error(`export_mime_type "${contentType}" is not a valid content type.`);
          // An export has no byte ranges: reuse an in-session buffered export across sequential offset > 0 pages.
          const cacheKey = `${file_id}\0${contentType}`;
          const now = Date.now();
          const cached = offset !== undefined && offset > 0 ? exportCache.get(cacheKey) : undefined;
          if (cached && cached.expiresAt > now) {
            data = cached.data;
          } else {
            data = bytesOf((await api.files.export({ fileId: file_id, mimeType: contentType }, { responseType: 'arraybuffer' })).data);
            if (offset !== undefined && offset + part < data.length && data.length <= EXPORT_CACHE_MAX_BYTES) {
              if (exportCache.size >= 2) {
                const oldest = exportCache.keys().next().value;
                if (oldest !== undefined) exportCache.delete(oldest);
              }
              exportCache.set(cacheKey, { data, expiresAt: now + EXPORT_CACHE_TTL_MS });
            } else {
              exportCache.delete(cacheKey);
            }
          }
          if (offset !== undefined) {
            if (offset + part >= data.length) exportCache.delete(cacheKey);
            return { id: meta.data.id, name, mime_type: contentType, ...base64Part(data, offset, part) };
          }
        } else {
          contentType = mime || 'application/octet-stream';
          const reported = Number(meta.data.size ?? NaN);
          if (offset !== undefined) {
            // One part: a Range request for the bytes of this part only, when Drive reports the size.
            if (Number.isFinite(reported) && offset > reported) throw new Error(`offset ${offset} is past the end of the file (${reported} bytes).`);
            const ranged = Number.isFinite(reported) && reported > 0 && offset < reported;
            const last = ranged ? Math.min(reported, offset + part) - 1 : 0;
            const res = await api.files.get(
              { fileId: file_id, alt: 'media', supportsAllDrives: true },
              { responseType: 'arraybuffer', ...(ranged ? { headers: { Range: `bytes=${offset}-${last}` } } : {}) },
            );
            const got = bytesOf(res.data);
            // A 206 holds the asked range; anything else is the whole file, and the part is cut from it.
            if (ranged && res.status === 206) {
              const slice = got.subarray(0, last - offset + 1);
              const end = offset + slice.length;
              return {
                id: meta.data.id,
                name,
                mime_type: contentType,
                size_bytes: reported,
                offset,
                bytes_read: slice.length,
                ...(end < reported ? { next_offset: end } : {}),
                data_base64: slice.toString('base64'),
              };
            }
            return { id: meta.data.id, name, mime_type: contentType, ...base64Part(got, offset, part) };
          }
          if (Number.isFinite(reported) && Math.ceil(reported / 3) * 4 > room) return tooLarge(reported, contentType);
          data = bytesOf((await api.files.get({ fileId: file_id, alt: 'media', supportsAllDrives: true }, { responseType: 'arraybuffer' })).data);
        }
        const base64 = data.toString('base64');
        if (base64.length > room) return tooLarge(data.length, contentType);
        return { id: meta.data.id, name, mime_type: contentType, size_bytes: data.length, data_base64: base64 };
      },
    }),
    defineTool({
      name: 'sheets_get_values',
      title: 'Read spreadsheet values',
      description:
        "Read a range of a Google Sheet (matches get_values in Google's Sheets MCP server), for example \"Sheet1!A1:D20\" or \"Sheet1\". value_render: formatted (as shown, the default), unformatted (numbers as numbers) or formula (the formulas). Empty trailing rows and columns are left out by Google.",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.file', 'drive.readonly', 'spreadsheets', 'spreadsheets.readonly'),
      inputSchema: {
        spreadsheet_id: spreadsheetId,
        range: z.string().min(1).describe('A1 notation, for example "Sheet1!A1:D20", "Sheet1" or a named range.'),
        value_render: z.enum(['formatted', 'unformatted', 'formula']).optional().describe('Default formatted.'),
      },
      async handler({ spreadsheet_id, range, value_render }) {
        const res = await sheetsRequest<{ range?: string; majorDimension?: string; values?: unknown[][] }>({
          url: `${SHEETS}/${encodeURIComponent(spreadsheet_id)}/values/${encodeURIComponent(range)}`,
          method: 'GET',
          params: { valueRenderOption: VALUE_RENDER[value_render ?? 'formatted'] },
        });
        const values = res.values ?? [];
        return { range: res.range, rows: values.length, columns: values.reduce((n, row) => Math.max(n, row.length), 0), values };
      },
    }),

    // ---- write ----
    defineTool({
      name: 'drive_create_folder',
      title: 'Create Drive folder',
      description: 'Create a folder in Drive, optionally inside a parent folder.',
      kind: 'write',
      scopes: googleScopes('drive', 'drive.file'),
      inputSchema: {
        name: z.string().min(1),
        parent_id: z.string().optional().describe('ID of the parent folder. Omit for My Drive root.'),
      },
      async handler({ name, parent_id }) {
        const api = await driveApi();
        const res = await api.files.create({
          requestBody: { name, mimeType: FOLDER_MIME, parents: parent_id ? [parent_id] : undefined },
          fields: 'id, name, mimeType, webViewLink',
          supportsAllDrives: true,
        });
        return { id: res.data.id, name: res.data.name, mime_type: res.data.mimeType, web_view_link: res.data.webViewLink };
      },
    }),
    defineTool({
      name: 'drive_create_text_file',
      title: 'Create Drive text file',
      description: 'Upload a text file to Drive with the given content. Google Workspace types are not created here; use drive_create_folder for folders.',
      kind: 'write',
      scopes: googleScopes('drive', 'drive.file'),
      inputSchema: {
        name: z.string().min(1),
        content: z.string(),
        mime_type: z.string().optional().describe('Content type. Default text/plain.'),
        parent_id: z.string().optional().describe('ID of the parent folder. Omit for My Drive root.'),
      },
      async handler({ name, content, mime_type, parent_id }) {
        const mime = mime_type ?? 'text/plain';
        if (!MIME_RE.test(mime)) throw new Error(`mime_type "${mime}" is not a valid content type.`);
        if (mime.startsWith('application/vnd.google-apps.')) {
          throw new Error('drive_create_text_file cannot create Google Workspace types. Use a regular content type such as text/plain or text/markdown.');
        }
        const api = await driveApi();
        // requestBody plus media makes googleapis send a multipart/related upload.
        const res = await api.files.create({
          requestBody: { name, mimeType: mime, parents: parent_id ? [parent_id] : undefined },
          media: { mimeType: mime, body: content },
          fields: 'id, name, mimeType, webViewLink',
          supportsAllDrives: true,
        });
        return { id: res.data.id, name: res.data.name, mime_type: res.data.mimeType, web_view_link: res.data.webViewLink };
      },
    }),
    defineTool({
      name: 'drive_create_file',
      title: 'Create or upload Drive file',
      description:
        "Create a file in Drive (matches create_file in Google's Drive MCP server): a blank Google Doc, Sheet, Slides or folder (google_type alone), or a file from text_content, base64_content or a local file (local_path, a full path; files in the folder that holds the Google sign-in data are refused). With google_type and content, Drive converts the content to that Google type (for example docx or text to a Doc, xlsx or csv to a Sheet, pptx to Slides); without google_type the file keeps its own type. Google's server converts by default; here conversion is asked for with google_type. One request uploads the content (uploadType=multipart).",
      kind: 'write',
      scopes: googleScopes('drive', 'drive.file'),
      inputSchema: {
        name: z.string().min(1).describe('The file name (title).'),
        google_type: z
          .enum(['document', 'spreadsheet', 'presentation', 'folder'])
          .optional()
          .describe('A blank Google file of this type, or with content: convert the content to this type. folder takes no content.'),
        text_content: z.string().optional().describe('UTF-8 text to upload. One of text_content, base64_content and local_path.'),
        base64_content: z.string().optional().describe('base64 bytes to upload (for binary content).'),
        local_path: z.string().optional().describe('Full path of a local file to upload.'),
        content_mime_type: z
          .string()
          .optional()
          .describe('The type of the content. Default: text/plain for text_content, by extension for local_path; required for base64_content.'),
        parent_id: z.string().optional().describe('ID of the parent folder. Omit for My Drive root.'),
      },
      async handler({ name, google_type, text_content, base64_content, local_path, content_mime_type, parent_id }) {
        const given = [text_content, base64_content, local_path].filter((v) => v !== undefined).length;
        if (given > 1) throw new Error('Give one of text_content, base64_content and local_path, not several.');
        if (given === 0 && google_type === undefined) throw new Error('drive_create_file needs google_type (a blank Google file) or content (text_content, base64_content or local_path).');
        if (given === 1 && google_type === 'folder') throw new Error('A folder takes no content.');
        const parents = parent_id ? [parent_id] : undefined;
        const fields = 'id, name, mimeType, webViewLink, size';
        const api = await driveApi();

        if (given === 0) {
          const res = await api.files.create({ requestBody: { name, mimeType: GOOGLE_TYPES[google_type as keyof typeof GOOGLE_TYPES], parents }, fields, supportsAllDrives: true });
          return { id: res.data.id, name: res.data.name, mime_type: res.data.mimeType, web_view_link: res.data.webViewLink, source: 'blank' };
        }

        let body: string | Readable;
        let contentType: string;
        let bytes: number;
        let source: string;
        if (text_content !== undefined) {
          body = text_content;
          contentType = content_mime_type ?? 'text/plain';
          bytes = Buffer.byteLength(text_content, 'utf8');
          source = 'text_content';
        } else if (base64_content !== undefined) {
          if (!content_mime_type) throw new Error('base64_content needs content_mime_type, for example application/pdf.');
          const compact = base64_content.replace(/\s+/g, '');
          if (!BASE64_RE.test(compact)) throw new Error('base64_content is not base64 text.');
          const buf = Buffer.from(compact, compact.includes('-') || compact.includes('_') ? 'base64url' : 'base64');
          // googleapis takes a string or a stream for the media body, not a Buffer.
          body = Readable.from([buf]);
          contentType = content_mime_type;
          bytes = buf.length;
          source = 'base64_content';
        } else {
          const file = checkLocalFile(local_path as string, protectedPaths(cfg), 'File');
          body = createReadStream(file.path);
          contentType = content_mime_type ?? mimeTypeOf(file.path);
          bytes = file.size;
          source = 'local_path';
        }
        if (!MIME_RE.test(contentType)) throw new Error(`content_mime_type "${contentType}" is not a valid content type.`);
        if (contentType.startsWith(GOOGLE_PREFIX)) throw new Error('content_mime_type is the type of the content you upload, not a Google type. To convert, give google_type.');
        const target = google_type ? GOOGLE_TYPES[google_type] : contentType;
        // requestBody plus media makes googleapis send a multipart/related upload to /upload/drive/v3/files.
        const res = await api.files.create({
          requestBody: { name, mimeType: target, parents },
          media: { mimeType: contentType, body },
          fields,
          supportsAllDrives: true,
        });
        return {
          id: res.data.id,
          name: res.data.name,
          mime_type: res.data.mimeType,
          web_view_link: res.data.webViewLink,
          source,
          uploaded_bytes: bytes,
          ...(google_type ? { converted_from: contentType } : {}),
        };
      },
    }),
    defineTool({
      name: 'drive_update_file',
      title: 'Update Drive file metadata',
      description:
        "Change a Drive file's metadata: rename it, move it to another folder, star or unstar it, or set its description. Google's Drive MCP server has no such tool, so this one is not in the google toolset. Only the fields given change; the request is Drive's PATCH, so every other field keeps its value. parent_id moves the file (it is added to that folder and taken out of the others), while add_parent_id and remove_parent_id change one folder at a time. The file's type is never changed: Drive converts a Google file when mimeType changes, so this tool takes no mime_type. To restore a file from the trash, use drive_untrash_file.",
      kind: 'write',
      scopes: googleScopes('drive', 'drive.file'),
      inputSchema: {
        file_id: z.string(),
        name: z.string().min(1).optional().describe('The new name.'),
        description: z.string().optional().describe('The new description. An empty string clears it.'),
        starred: z.boolean().optional().describe('true stars the file, false unstars it.'),
        parent_id: z.string().optional().describe('Move the file into this folder: it is added there and taken out of the folders it is in now.'),
        add_parent_id: z.string().optional().describe('Add the file to this folder and keep the folders it is in now.'),
        remove_parent_id: z.string().optional().describe('Take the file out of this folder.'),
      },
      async prepare({ file_id, name, description, starred, parent_id, add_parent_id, remove_parent_id }) {
        validateUpdateArgs({ name, description, starred, parent_id, add_parent_id, remove_parent_id });
        const api = await driveApi();
        const res = await api.files.get({ fileId: file_id, fields: 'id,name,mimeType,parents', supportsAllDrives: true });
        const preview = {
          file_id: bound(file_id),
          name_before: res.data.name == null ? null : bound(res.data.name),
          mime_type: res.data.mimeType == null ? null : bound(res.data.mimeType),
          parents_before: (res.data.parents ?? []).map(bound),
          ...(name !== undefined ? { name_after: bound(name) } : {}),
          ...(description !== undefined ? { description_after: bound(description) } : {}),
          ...(starred !== undefined ? { starred_after: starred } : {}),
          ...(parent_id !== undefined ? { move_to_parent: bound(parent_id) } : {}),
          ...(add_parent_id !== undefined ? { add_parent: bound(add_parent_id) } : {}),
          ...(remove_parent_id !== undefined ? { remove_parent: bound(remove_parent_id) } : {}),
          effect: 'Changes only the listed metadata of this Drive file; no file content is touched. Long values are shortened for display; the full values are used for the change.',
        };
        const prepared: UpdatePrepared = { preview, parents: res.data.parents ?? [] };
        return prepared;
      },
      async handler(args, ctx, prepared?) {
        const { file_id, name, description, starred, parent_id, add_parent_id, remove_parent_id } = args;
        validateUpdateArgs(args);
        const api = await driveApi();
        let addParents = add_parent_id;
        let removeParents = remove_parent_id;
        if (parent_id !== undefined) {
          // A move: reuse full ids approved during prepare, falling back to a fresh GET on direct handler calls.
          const fullParents = Array.isArray((prepared as UpdatePrepared | undefined)?.parents) ? (prepared as UpdatePrepared).parents : undefined;
          const current = fullParents ?? (await api.files.get({ fileId: file_id, fields: 'parents', supportsAllDrives: true })).data.parents ?? [];
          const others = current.filter((p) => p !== parent_id);
          addParents = parent_id;
          removeParents = others.length > 0 ? others.join(',') : undefined;
        }
        const res = await api.files.update({
          fileId: file_id,
          requestBody: {
            ...(name !== undefined ? { name } : {}),
            ...(description !== undefined ? { description } : {}),
            ...(starred !== undefined ? { starred } : {}),
          },
          ...(addParents !== undefined ? { addParents } : {}),
          ...(removeParents !== undefined ? { removeParents } : {}),
          fields: 'id, name, mimeType, parents, starred, description, webViewLink, modifiedTime',
          supportsAllDrives: true,
        });
        const f = res.data;
        return {
          id: f.id,
          name: f.name,
          mime_type: f.mimeType,
          parents: f.parents ?? [],
          starred: f.starred ?? false,
          description: f.description ?? null,
          web_view_link: f.webViewLink,
          modified_time: f.modifiedTime,
          changed: [name !== undefined ? 'name' : undefined, description !== undefined ? 'description' : undefined, starred !== undefined ? 'starred' : undefined, addParents !== undefined ? 'parents' : undefined].filter(
            (c): c is string => c !== undefined,
          ),
        };
      },
    }),
    defineTool({
      name: 'drive_untrash_file',
      title: 'Restore Drive file from trash',
      description:
        "Restore a file from the Drive trash, the inverse of drive_trash_file, with the file's folder and sharing kept. Nothing is uploaded and nothing is overwritten. The approval shows the file's name, read from Drive.",
      kind: 'write',
      scopes: googleScopes('drive', 'drive.file', 'drive.metadata'),
      inputSchema: { file_id: z.string() },
      async prepare({ file_id }) {
        const api = await driveApi();
        const res = await api.files.get({ fileId: file_id, fields: 'id, name, mimeType, trashed', supportsAllDrives: true });
        return {
          preview: {
            file_id,
            name: res.data.name,
            mime_type: res.data.mimeType,
            in_trash: res.data.trashed ?? false,
            effect: 'Restores the file from Drive trash to its folder, with its sharing as it was.',
          },
        };
      },
      async handler({ file_id }) {
        const api = await driveApi();
        const res = await api.files.update({
          fileId: file_id,
          requestBody: { trashed: false },
          fields: 'id, name, trashed',
          supportsAllDrives: true,
        });
        return { id: res.data.id, name: res.data.name, trashed: res.data.trashed };
      },
    }),
    defineTool({
      name: 'sheets_write_values',
      title: 'Write spreadsheet values',
      description:
        "Write values into a range of a Google Sheet (matches update_values and update_formulas in Google's Sheets MCP server). value_input says how they are read, and must be given: data stores them as given (RAW: \"=A1+B1\" stays text, \"1/2\" stays text), formulas parses them as if typed (USER_ENTERED: formulas, numbers and dates). values is a list of rows; null leaves a cell as it is, \"\" empties it. It overwrites the cells of the range.",
      kind: 'write',
      // One PUT (spreadsheets.values.update), idempotent as the generated tools' PUT methods are.
      idempotent: true,
      scopes: googleScopes('drive', 'drive.file', 'spreadsheets'),
      inputSchema: {
        spreadsheet_id: spreadsheetId,
        range: z.string().min(1).describe('A1 notation of the top-left cell or the whole range, for example "Sheet1!A1" or "Sheet1!A1:C3".'),
        values: z.array(z.array(cell)).min(1).describe('Rows of cells: strings, numbers, booleans or null.'),
        value_input: z.enum(['data', 'formulas']).describe('data: stored as given (RAW). formulas: parsed as if typed (USER_ENTERED).'),
      },
      async handler({ spreadsheet_id, range, values, value_input }) {
        const option = VALUE_INPUT[value_input];
        const res = await sheetsRequest<{ updatedRange?: string; updatedRows?: number; updatedColumns?: number; updatedCells?: number }>({
          url: `${SHEETS}/${encodeURIComponent(spreadsheet_id)}/values/${encodeURIComponent(range)}`,
          method: 'PUT',
          params: { valueInputOption: option },
          data: { range, majorDimension: 'ROWS', values },
        });
        return {
          value_input,
          value_input_option: option,
          updated_range: res.updatedRange,
          updated_rows: res.updatedRows ?? 0,
          updated_columns: res.updatedColumns ?? 0,
          updated_cells: res.updatedCells ?? 0,
        };
      },
    }),
    defineTool({
      name: 'sheets_insert_rows',
      title: 'Insert spreadsheet rows or columns',
      description:
        "Insert empty rows (or columns) into a sheet at a position (matches insert_dimension in Google's Sheets MCP server). sheet_id is the sheet's numeric id (properties.sheetId from sheets_spreadsheets_get; 0 is often the first sheet). start_index is 0-based and inclusive, end_index exclusive: start 2, end 5 inserts three rows before row 3. Rows below move down.",
      kind: 'write',
      scopes: googleScopes('drive', 'drive.file', 'spreadsheets'),
      inputSchema: {
        spreadsheet_id: spreadsheetId,
        sheet_id: z.number().int().min(0).describe('The numeric sheet id (not its name).'),
        start_index: z.number().int().min(0).describe('0-based index of the first new row or column.'),
        end_index: z.number().int().min(1).describe('0-based index after the last new row or column (exclusive).'),
        dimension: z.enum(['ROWS', 'COLUMNS']).optional().describe('Default ROWS.'),
        inherit_from_before: z.boolean().optional().describe('Take formatting from the row or column before (start_index above 0), else from the one after. Default false.'),
      },
      async handler({ spreadsheet_id, sheet_id, start_index, end_index, dimension, inherit_from_before }) {
        if (end_index <= start_index) throw new Error('end_index must be greater than start_index (it is exclusive).');
        if (inherit_from_before === true && start_index === 0) throw new Error('inherit_from_before needs start_index above 0: there is nothing before the first row or column.');
        const dim = dimension ?? 'ROWS';
        await sheetsRequest<unknown>({
          url: `${SHEETS}/${encodeURIComponent(spreadsheet_id)}:batchUpdate`,
          method: 'POST',
          data: {
            requests: [
              {
                insertDimension: {
                  range: { sheetId: sheet_id, dimension: dim, startIndex: start_index, endIndex: end_index },
                  inheritFromBefore: inherit_from_before === true,
                },
              },
            ],
          },
        });
        return { spreadsheet_id, sheet_id, dimension: dim, inserted: end_index - start_index, start_index, end_index };
      },
    }),

    // ---- destructive (asks for approval before each call) ----
    defineTool({
      name: 'drive_trash_file',
      title: 'Trash Drive file',
      description: 'Move a Drive file to the trash. Never a permanent delete; the file can be restored from trash. The approval names the file, read from Drive.',
      kind: 'destructive',
      scopes: googleScopes('drive', 'drive.file', 'drive.metadata'),
      inputSchema: { file_id: z.string() },
      async prepare({ file_id }) {
        return { preview: await trashPreview(file_id) };
      },
      async preview({ file_id }) {
        return trashPreview(file_id);
      },
      async handler({ file_id }) {
        const api = await driveApi();
        const res = await api.files.update({
          fileId: file_id,
          requestBody: { trashed: true },
          fields: 'id, name, trashed',
          supportsAllDrives: true,
        });
        return { id: res.data.id, name: res.data.name, trashed: res.data.trashed };
      },
    }),

    // ---- Drive Copy & Permissions + Docs/Sheets/Slides task-shaped parity ----
    defineTool({
      name: 'drive_list_permissions',
      title: 'List Drive file permissions',
      description:
        "List who has access to a Drive file or shared folder (matches get_file_permissions in Google's Drive MCP server): compact permission rows with role, type, email or domain, and expiration time.",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.file', 'drive.metadata', 'drive.metadata.readonly', 'drive.readonly'),
      inputSchema: {
        file_id: z.string().min(1).describe('Drive file or folder ID.'),
        page_size: z.number().int().min(1).max(100).optional().describe('Permissions per page (1-100; default 50).'),
        page_token: z.string().optional().describe('next_page_token from the previous call.'),
      },
      async handler({ file_id, page_size, page_token }) {
        const api = await driveApi();
        const res = await api.permissions.list({
          fileId: file_id,
          supportsAllDrives: true,
          pageSize: page_size ?? 50,
          pageToken: page_token,
          fields: 'nextPageToken, permissions(id, type, role, emailAddress, domain, displayName, expirationTime, deleted)',
        });
        const permissions = (res.data.permissions ?? []).map((p) => ({
          id: p.id,
          type: p.type,
          role: p.role,
          ...(p.emailAddress ? { email: p.emailAddress } : {}),
          ...(p.domain ? { domain: p.domain } : {}),
          ...(p.displayName ? { display_name: p.displayName } : {}),
          ...(p.expirationTime ? { expiration_time: p.expirationTime } : {}),
          ...(p.deleted ? { deleted: true } : {}),
        }));
        return fitItems(
          {
            file_id,
            permissions,
            next_page_token: res.data.nextPageToken ?? undefined,
          },
          'permissions',
          cfg.maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} permissions; lower page_size or use page_token.` }),
        );
      },
    }),
    defineTool({
      name: 'drive_copy_file',
      title: 'Copy a Drive file',
      description:
        "Make a copy of a Drive file with flat arguments (matches copy_file in Google's Drive MCP server): name, optional destination folder parent_id, description, and copy_comments. Reads the source file name for the approval preview.",
      kind: 'write',
      scopes: googleScopes('drive', 'drive.file'),
      inputSchema: {
        file_id: z.string().min(1).describe('Source Drive file ID to copy.'),
        name: z.string().min(1).optional().describe('Name of the copied file (omit to let Drive name it "Copy of ...").'),
        parent_id: z.string().min(1).optional().describe('Destination folder ID (defaults to source folder or My Drive).'),
        description: z.string().optional().describe('Optional description on the copy.'),
        copy_comments: z.boolean().optional().describe('Also copy open/resolved comments onto Google Docs/Sheets/Slides if supported.'),
      },
      async prepare({ file_id, name, parent_id }) {
        const api = await driveApi();
        const src = await api.files.get({ fileId: file_id, fields: 'id, name, mimeType', supportsAllDrives: true });
        let destination: string | undefined;
        if (parent_id) {
          try {
            const p = await api.files.get({ fileId: parent_id, fields: 'id, name', supportsAllDrives: true });
            destination = p.data.name ?? parent_id;
          } catch {
            destination = parent_id;
          }
        }
        return {
          preview: {
            source_file_id: file_id,
            source_name: src.data.name,
            source_type: src.data.mimeType,
            ...(name ? { copy_name: name } : {}),
            ...(destination ? { destination_folder: destination } : {}),
          },
        };
      },
      async handler({ file_id, name, parent_id, description, copy_comments }) {
        const api = await driveApi();
        const res = await api.files.copy({
          fileId: file_id,
          supportsAllDrives: true,
          ...(copy_comments !== undefined ? { copyComments: copy_comments } : {}),
          requestBody: {
            ...(name ? { name } : {}),
            ...(parent_id ? { parents: [parent_id] } : {}),
            ...(description !== undefined ? { description } : {}),
          },
          fields: 'id, name, mimeType, parents, webViewLink',
        });
        return {
          id: res.data.id,
          name: res.data.name,
          mime_type: res.data.mimeType,
          parents: res.data.parents ?? [],
          web_view_link: res.data.webViewLink,
        };
      },
    }),
    defineTool({
      name: 'docs_get_document',
      title: 'Read a Google Doc',
      description:
        "Read a Google Doc's structure, extracted text, tabs and optionally its comments (matches read_doc in Google's Docs MCP server). Pass comments_included: true to include document comments (automatically sets includeTabsContent and suggestionsViewMode=SUGGESTIONS_INLINE as Google Docs requires).",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.file', 'drive.readonly', 'documents', 'documents.readonly'),
      inputSchema: {
        document_id: z.string().min(1).describe('Google Doc ID (from the Docs URL).'),
        include_tabs_content: z.boolean().optional().describe('Include all document tabs cleanly (enabled automatically with comments_included).'),
        comments_included: z.boolean().optional().describe('Include comments returned by the Docs API (sets commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED).'),
        include_raw: z.boolean().optional().describe('Return raw Docs JSON as `raw` instead of only extracted text/tabs.'),
      },
      async handler({ document_id, include_tabs_content, comments_included, include_raw }) {
        const params: Record<string, unknown> = comments_included
          ? { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', includeTabsContent: true, suggestionsViewMode: 'SUGGESTIONS_INLINE' }
          : include_tabs_content
            ? { includeTabsContent: true }
            : {};
        const doc = await googleRequest<{
          documentId?: string;
          title?: string;
          revisionId?: string;
          body?: { content?: DocsStructuralElement[] };
          tabs?: Array<{ tabProperties?: { tabId?: string; title?: string }; documentTab?: { body?: { content?: DocsStructuralElement[] } } }>;
          comments?: unknown;
          commentsViewMode?: string;
        }>({ url: `${DOCS_URL}/${encodeURIComponent(document_id)}`, method: 'GET', params });
        if (include_raw) return doc;
        const tabs = doc.tabs?.length
          ? doc.tabs.map((t) => ({
              tab_id: t.tabProperties?.tabId,
              title: t.tabProperties?.title,
              text: fitText(docsBodyText(t.documentTab?.body?.content), room, room),
            }))
          : undefined;
        return {
          document_id: doc.documentId ?? document_id,
          title: doc.title,
          revision_id: doc.revisionId,
          ...(tabs ? { tabs } : { text: fitText(docsBodyText(doc.body?.content), room, room) }),
          ...(doc.commentsViewMode ? { comments_view_mode: doc.commentsViewMode } : {}),
          ...(doc.comments !== undefined ? { comments: doc.comments } : {}),
        };
      },
    }),
    defineTool({
      name: 'sheets_get_spreadsheet',
      title: 'Read spreadsheet metadata',
      description:
        "Read a Google Spreadsheet's title, locale, time zone, sheet names/IDs/dimensions, named ranges and optionally comments (matches get_spreadsheet in Google's Sheets MCP server).",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.file', 'drive.readonly', 'spreadsheets', 'spreadsheets.readonly'),
      inputSchema: {
        spreadsheet_id: spreadsheetId,
        ranges: z.array(z.string()).optional().describe('Optional A1 ranges to restrict returned sheet grid data.'),
        include_grid_data: z.boolean().optional().describe('Include cell grid data (default false; use sheets_get_values for specific ranges).'),
        comments_included: z.boolean().optional().describe('Include spreadsheet comments (sets commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED).'),
      },
      async handler({ spreadsheet_id, ranges, include_grid_data, comments_included }) {
        const res = await googleRequest<{
          spreadsheetId?: string;
          spreadsheetUrl?: string;
          properties?: { title?: string; locale?: string; timeZone?: string };
          sheets?: Array<{
            properties?: { sheetId?: number; title?: string; index?: number; sheetType?: string; hidden?: boolean; gridProperties?: { rowCount?: number; columnCount?: number } };
            data?: unknown[];
          }>;
          namedRanges?: Array<{ namedRangeId?: string; name?: string; range?: unknown }>;
          commentsViewMode?: string;
          comments?: unknown;
        }>({
          url: `${SHEETS}/${encodeURIComponent(spreadsheet_id)}`,
          method: 'GET',
          params: {
            ...(ranges?.length ? { ranges } : {}),
            ...(include_grid_data ? { includeGridData: true } : {}),
            ...(comments_included ? { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' } : {}),
          },
        });
        return {
          spreadsheet_id: res.spreadsheetId ?? spreadsheet_id,
          title: res.properties?.title,
          locale: res.properties?.locale,
          time_zone: res.properties?.timeZone,
          spreadsheet_url: res.spreadsheetUrl,
          sheets: (res.sheets ?? []).map((s) => ({
            sheet_id: s.properties?.sheetId,
            title: s.properties?.title,
            index: s.properties?.index,
            sheet_type: s.properties?.sheetType,
            hidden: s.properties?.hidden ?? false,
            row_count: s.properties?.gridProperties?.rowCount,
            column_count: s.properties?.gridProperties?.columnCount,
            ...(include_grid_data && s.data ? { data: s.data } : {}),
          })),
          ...(res.namedRanges?.length ? { named_ranges: res.namedRanges } : {}),
          ...(res.commentsViewMode ? { comments_view_mode: res.commentsViewMode } : {}),
          ...(res.comments !== undefined ? { comments: res.comments } : {}),
        };
      },
    }),
    defineTool({
      name: 'slides_get_presentation',
      title: 'Read a Google Slides presentation',
      description:
        "Read a presentation's title, slide IDs, extracted slide text, speaker notes and optionally comments (matches read_presentation in Google's Slides MCP server).",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.file', 'drive.readonly', 'presentations', 'presentations.readonly'),
      inputSchema: {
        presentation_id: z.string().min(1).describe('Google Slides presentation ID.'),
        comments_included: z.boolean().optional().describe('Include presentation comments (sets commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED).'),
      },
      async handler({ presentation_id, comments_included }) {
        const res = await googleRequest<{
          presentationId?: string;
          title?: string;
          revisionId?: string;
          locale?: string;
          slides?: Array<{
            objectId?: string;
            pageElements?: SlidesElement[];
            slideProperties?: { notesPage?: { pageElements?: SlidesElement[] } };
          }>;
          commentsViewMode?: string;
          comments?: unknown;
        }>({
          url: `${SLIDES_URL}/${encodeURIComponent(presentation_id)}`,
          method: 'GET',
          params: comments_included ? { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' } : {},
        });
        const slides = (res.slides ?? []).map((s, idx) => ({
          index: idx + 1,
          object_id: s.objectId,
          text: slideElementsText(s.pageElements),
          notes: slideElementsText(s.slideProperties?.notesPage?.pageElements),
        }));
        return fitItems(
          {
            presentation_id: res.presentationId ?? presentation_id,
            title: res.title,
            locale: res.locale,
            revision_id: res.revisionId,
            slide_count: slides.length,
            slides,
            ...(res.commentsViewMode ? { comments_view_mode: res.commentsViewMode } : {}),
            ...(res.comments !== undefined ? { comments: res.comments } : {}),
          },
          'slides',
          cfg.maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} slides; use slides_get_page with a specific object_id for full slide details.` }),
        );
      },
    }),
    defineTool({
      name: 'slides_get_page',
      title: 'Read one slide or page',
      description:
        "Read one Google Slides page by object ID, extracting shapes/tables text, speaker notes and optionally comments (matches read_slide_page in Google's Slides MCP server).",
      kind: 'read',
      scopes: googleScopes('drive', 'drive.file', 'drive.readonly', 'presentations', 'presentations.readonly'),
      inputSchema: {
        presentation_id: z.string().min(1).describe('Google Slides presentation ID.'),
        page_object_id: z.string().min(1).describe('Slide or page objectId (from slides_get_presentation).'),
        comments_included: z.boolean().optional().describe('Include comments on this page (sets commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED).'),
      },
      async handler({ presentation_id, page_object_id, comments_included }) {
        const res = await googleRequest<{
          objectId?: string;
          pageType?: string;
          revisionId?: string;
          pageElements?: SlidesElement[];
          slideProperties?: { notesPage?: { pageElements?: SlidesElement[] } };
          commentsViewMode?: string;
          comments?: unknown;
          commentAnchors?: unknown;
        }>({
          url: `${SLIDES_URL}/${encodeURIComponent(presentation_id)}/pages/${encodeURIComponent(page_object_id)}`,
          method: 'GET',
          params: comments_included ? { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' } : {},
        });
        return {
          presentation_id,
          object_id: res.objectId ?? page_object_id,
          page_type: res.pageType,
          revision_id: res.revisionId,
          text: slideElementsText(res.pageElements),
          notes: slideElementsText(res.slideProperties?.notesPage?.pageElements),
          ...(res.commentsViewMode ? { comments_view_mode: res.commentsViewMode } : {}),
          ...(res.comments !== undefined ? { comments: res.comments } : {}),
          ...(res.commentAnchors !== undefined ? { comment_anchors: res.commentAnchors } : {}),
        };
      },
    }),
  ];
}
