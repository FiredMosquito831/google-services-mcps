// Request contract of every curated tool (src/servers/*.ts) against Google's Discovery documents (data/discovery).
// Each tool's handler runs with representative arguments. The HTTP layer is stubbed (OAuth2Client.prototype.request),
// so no request leaves the machine; every outgoing request is recorded and checked: a Discovery method exists for its
// verb and URL (the path matches the method's template), every query parameter is a parameter of that method or a
// standard parameter of the API, every body field exists in the method's request schema (nested objects too), and
// nothing used is marked deprecated. A tool that cannot run here is listed in SKIPPED with the reason; a real mismatch
// in a curated tool is listed in KNOWN_DEFECTS (skipped with the defect named) until its own fix.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JWT, OAuth2Client } from 'google-auth-library';
import { DOCX, docx } from './fixtures/office-zip.mjs';

// No Application Default Credentials from this machine: every group below has its own login in a temp folder.
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = (rel) => pathToFileURL(join(REPO, 'dist', rel)).href;
const { loadConfig } = await import(DIST('core/config.js'));

// ---------------------------------------------------------------------------
// Logins in a temp folder: an OAuth token per group, and a throwaway service account key for the admin group.

const tokenDir = mkdtempSync(join(tmpdir(), 'gsm-contract-'));
after(() => rmSync(tokenDir, { recursive: true, force: true }));
writeFileSync(join(tokenDir, 'client_secret.json'), JSON.stringify({ installed: { client_id: 'test-client', client_secret: 'test-secret' } }));
const token = { access_token: 'test-token', refresh_token: 'test-refresh', expiry_date: Date.now() + 3600_000, token_type: 'Bearer' };
for (const group of ['cloud', 'workspace-user', 'searchconsole', 'business', 'developer']) {
  writeFileSync(join(tokenDir, `${group}.token.json`), JSON.stringify(token));
}
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
// Not named service-account.json: that name is the service-account group's setup record (below).
const keyFile = join(tokenDir, 'sa-key.json');
writeFileSync(keyFile, JSON.stringify({ type: 'service_account', client_email: 'sa@test-project.iam.gserviceaccount.com', private_key: privateKey, private_key_id: 'k1' }));
// The service-account group (gplay) uses the same throwaway key, as `gsm setup-service-account` records it.
writeFileSync(join(tokenDir, 'service-account.json'), JSON.stringify({ keyFile, clientEmail: 'sa@test-project.iam.gserviceaccount.com', savedAt: '2026-10-30T00:00:00Z' }));
const cfg = loadConfig({
  GSM_TOKEN_DIR: tokenDir,
  GSM_ALLOW_WRITES: 'true',
  GSM_SERVICE_ACCOUNT_KEY_FILE: keyFile,
  GSM_ADMIN_SUBJECT: 'admin@example.com',
  // A fake key for the apikey group (gmaps). Never sent anywhere: fetch is stubbed below.
  GSM_API_KEY: 'test-api-key',
});

// ---------------------------------------------------------------------------
// The stubbed HTTP layer. Typed clients (@googleapis/*) and raw calls both end in the auth client's request.

let calls = [];
let respond = () => ({});

/** The JSON metadata part of a multipart upload body (a stream), or undefined. */
async function multipartMetadata(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  const match = /content-type: application\/json[^\r\n]*\r\n\r\n([\s\S]*?)\r\n--/i.exec(text);
  return match ? JSON.parse(match[1]) : undefined;
}

async function fakeRequest(opts) {
  const url = new URL(opts.url);
  const query = Object.fromEntries(url.searchParams);
  for (const [key, value] of Object.entries(opts.params ?? {})) if (value !== undefined) query[key] = String(value);
  let body = opts.data;
  let multipart = false;
  if (body && typeof body.pipe === 'function') {
    multipart = true;
    body = await multipartMetadata(body);
  }
  const call = { method: String(opts.method ?? 'GET').toUpperCase(), url: `${url.origin}${url.pathname}`, query, body, multipart };
  calls.push(call);
  return { data: await respond(call), status: 200, headers: new Headers(), config: opts };
}
OAuth2Client.prototype.request = fakeRequest;
if (Object.prototype.hasOwnProperty.call(JWT.prototype, 'request')) JWT.prototype.request = fakeRequest;

// The apikey group's client (gmaps) sends with fetch; its test seam records the same shape.
const { setFetchForTests } = await import(DIST('core/discovery/apikey-client.js'));
setFetchForTests(async (input, init = {}) => {
  const url = new URL(String(input));
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
  const call = { method: String(init.method ?? 'GET').toUpperCase(), url: `${url.origin}${url.pathname}`, query: Object.fromEntries(url.searchParams), body, multipart: false };
  calls.push(call);
  return new Response(JSON.stringify(await respond(call)), { status: 200, headers: { 'content-type': 'application/json' } });
});
after(() => setFetchForTests(undefined));

/**
 * A response that most handlers can read: one item in each list (so list-then-get tools make their get calls), done
 * operations, a SELECT dry run, and a plain text Drive file.
 */
const generic = () => ({
  id: 'id-1',
  name: 'projects/123456789012',
  done: true,
  messages: [{ id: 'msg-1' }],
  drafts: [{ id: 'draft-1' }],
  message: { id: 'msg-1', threadId: 'thr-1', payload: { headers: [{ name: 'Subject', value: 'Hi' }] } },
  labels: [],
  items: [],
  files: [],
  services: [],
  keys: [],
  projects: [],
  siteEntry: [],
  sitemap: [],
  rows: [],
  calendars: {},
  mimeType: 'text/plain',
  statistics: { totalBytesProcessed: '10', query: { statementType: 'SELECT' } },
  statementType: 'SELECT',
  totalBytesProcessed: '10',
  jobComplete: true,
  jobReference: { jobId: 'job-1', location: 'US' },
  schema: { fields: [] },
  resourceNames: ['customers/1234567890'],
  results: [],
  users: [],
  groups: [],
  members: [],
  organizationUnits: [],
  domains: [],
  start: { dateTime: '2026-11-02T10:00:00Z' },
  end: { dateTime: '2026-11-02T11:00:00Z' },
});

// ---------------------------------------------------------------------------
// Discovery: an index of every method of the documents the curated servers call, by verb and URL template.

const DOCS = [
  'gmail.v1',
  'calendar.v3',
  'drive.v3',
  'docs.v1',
  'sheets.v4',
  'slides.v1',
  'searchconsole.v1',
  'cloudresourcemanager.v3',
  'serviceusage.v1',
  'apikeys.v2',
  'bigquery.v2',
  'googleads.v26',
  'admin.directory_v1',
  'cloudbilling.v1',
  'storage.v1',
  'chat.v1',
  'people.v1',
  'oauth2.v2',
  'classroom.v1',
  'meet.v2',
  'analyticsdata.v1beta',
  'analyticsadmin.v1beta',
  // 2.11.0: the curated firebase_get_sdk_config reads an app's config (and the app list) here.
  'firebase.v1beta1',
  // 2.12.0: the curated androidpub_upload_bundle uploads an app bundle and writes a track here.
  'androidpublisher.v3',
  // 2.14.0: the curated gtm_publish_version publishes a container version here.
  'tagmanager.v2',
  // 2.13.0: the curated psi_run runs one PageSpeed Insights analysis here.
  'pagespeedonline.v5',
  // OD13d: curated CrUX reads run records:queryRecord and records:queryHistoryRecord here.
  'chromeuxreport.v1',
  // Q038: the curated appsscript_get_content reads Apps Script files here.
  'script.v1',
  'tasks.v1',
  'keep.v1',
  'youtube.v3',
];

/**
 * APIs the curated gcloud, ganalytics and gfirebase tools call that have no per-method tools, so data/discovery has no
 * snapshot of them: trimmed copies of Google's documents in tests/fixtures/discovery (the methods called and their
 * request schemas).
 */
const FIXTURE_DOCS = [
  'logging.v2',
  'monitoring.v1',
  'iam.v1',
  'cloudbilling.v1beta',
  'run.v2',
  'compute.v1',
  'sqladmin.v1',
  'container.v1',
  'analyticsdata.v1alpha',
  'analyticsadmin.v1alpha',
  'firestore.v1',
  'firebaseremoteconfig.v1',
  'identitytoolkit.v1',
  'aiplatform.v1',
  'weather.v1',
  // Hand-written from Google's REST reference: the Routes API's Discovery document needs an API key (see its _source).
  'routes.v2',
  'androidmanagement.v1',
  // OD13g: the four curated gbusiness reads call My Business API v4, whose two public Discovery URLs 404ed on
  // 2026-11-19; this file is a test fixture, not a refreshable data/discovery snapshot (see its _source).
  'mybusiness.v4',
];

/**
 * Other hosts a document's methods are called on. sc_* tools use @googleapis/webmasters, which calls the Search Console
 * API on its older host www.googleapis.com/webmasters/v3. The searchconsole v1 document serves the same paths
 * (webmasters/v3/...) on searchconsole.googleapis.com. Only the host differs, so the paths are checked as usual.
 */
const HOST_ALIASES = { 'searchconsole.v1': ['https://www.googleapis.com/'] };

/** A URL template as a regular expression: {+name} spans slashes, {name} does not. */
function templateRegex(template) {
  const parts = template.split(/(\{\+?[^}]+\})/);
  const body = parts
    .map((part) => {
      if (/^\{\+/.test(part)) return '(.+)';
      if (/^\{/.test(part)) return '([^/]+)';
      return part.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    })
    .join('');
  return new RegExp(`^${body}$`);
}

const methods = [];
const docs = {};
for (const file of [...DOCS, ...FIXTURE_DOCS]) {
  const dir = FIXTURE_DOCS.includes(file) ? join(REPO, 'tests', 'fixtures', 'discovery') : join(REPO, 'data', 'discovery');
  const doc = JSON.parse(readFileSync(join(dir, `${file}.json`), 'utf8'));
  docs[file] = doc;
  // A document's regional hosts (Discovery "endpoints", such as us-central1-aiplatform.googleapis.com) serve its paths too.
  const regional = (doc.endpoints ?? []).map((e) => e.endpointUrl);
  const bases = [`${doc.rootUrl}${doc.servicePath ?? ''}`, ...[...(HOST_ALIASES[file] ?? []), ...regional].map((root) => `${root}${doc.servicePath ?? ''}`)];
  const add = (m) => {
    const templates = bases.flatMap((base) => [m.path, m.flatPath].filter(Boolean).map((p) => `${base}${p}`));
    // Media uploads go to the same path under /upload/, such as /upload/drive/v3/files. Discovery lists the protocols;
    // the snapshots keep only that the method takes media (mediaUpload: true).
    for (const proto of Object.values(typeof m.mediaUpload === 'object' ? (m.mediaUpload.protocols ?? {}) : {})) {
      if (proto.path) templates.push(`${doc.rootUrl.replace(/\/$/, '')}${proto.path}`);
    }
    if (m.mediaUpload === true || m.supportsMediaUpload === true) templates.push(`${doc.rootUrl}upload/${doc.servicePath ?? ''}${m.path}`);
    for (const template of templates) {
      methods.push({ doc: file, id: m.id, httpMethod: m.httpMethod, regex: templateRegex(template), literal: template.replace(/\{[^}]+\}/g, '').length, method: m });
    }
  };
  const walk = (resources) => {
    for (const r of Object.values(resources ?? {})) {
      for (const m of Object.values(r.methods ?? {})) add(m);
      walk(r.resources);
    }
  };
  for (const m of Object.values(doc.methods ?? {})) add(m);
  walk(doc.resources);
}

/** The Discovery method of one recorded request: same verb, URL matches the template. The most literal match wins. */
function methodFor(call) {
  const found = methods.filter((m) => m.httpMethod === call.method && m.regex.test(call.url)).sort((a, b) => b.literal - a.literal);
  return found[0];
}

/** Marked deprecated in Discovery: the deprecated flag, or the word in its description. */
const isDeprecated = (schema) => schema?.deprecated === true || /\bdeprecated\b/i.test(schema?.description ?? '');

/**
 * Body fields whose description uses the word for some of their values, not for the field. Each with the reason.
 * ConferenceSolutionKey.type: "eventHangout" and "eventNamedHangout" are deprecated; "hangoutsMeet" is how a Meet link
 * is created (Calendar API release notes, 2020-09-07: set conferenceData.createRequest.conferenceSolutionKey.type).
 */
const DEPRECATED_VALUES_ONLY = new Set(['ConferenceSolutionKey.type']);

/**
 * Body fields Google's reference pages mark deprecated while the Discovery document does not. Each with its source.
 * SearchAnalyticsQueryRequest.searchType: "Deprecated, use type instead"
 * (https://developers.google.com/webmaster-tools/v1/searchanalytics/query, checked 2026-10-31).
 */
const DEPRECATED_IN_REFERENCE = new Set(['SearchAnalyticsQueryRequest.searchType']);

/** A schema by reference (a $ref, or the bare name the snapshots keep for a method's request), or the inline schema. */
const resolve = (doc, schema) => (typeof schema === 'string' ? doc.schemas?.[schema] : schema?.$ref ? doc.schemas?.[schema.$ref] : schema);

/**
 * Google's system parameters, which every API takes (https://cloud.google.com/apis/docs/system-parameters). A Discovery
 * document lists them at its top level; the snapshots in data/discovery leave that list out, so it is written here.
 */
const STANDARD_PARAMETERS = ['$.xgafv', 'access_token', 'alt', 'callback', 'fields', 'key', 'oauth_token', 'prettyPrint', 'quotaUser', 'upload_protocol', 'uploadType'];

/** A method's parameters by name. The snapshots keep them as a list with a name on each; Discovery uses a map. */
function parametersOf(method) {
  const raw = method.parameters ?? {};
  return Array.isArray(raw) ? Object.fromEntries(raw.map((p) => [p.name, p])) : raw;
}

/** Problems of one body value against a schema: unknown fields and deprecated fields, nested objects and arrays included. */
function bodyProblems(doc, schema, value, where) {
  const s = resolve(doc, schema);
  if (!s || value === null || value === undefined) return [];
  if (Array.isArray(value)) return s.type === 'array' ? value.flatMap((item, i) => bodyProblems(doc, s.items, item, `${where}[${i}]`)) : [];
  if (typeof value !== 'object') return [];
  // A map (additionalProperties) or a free-form object takes any key.
  if (!s.properties) return s.additionalProperties ? Object.entries(value).flatMap(([k, v]) => bodyProblems(doc, s.additionalProperties, v, `${where}.${k}`)) : [];
  const out = [];
  for (const [key, child] of Object.entries(value)) {
    if (child === undefined) continue;
    const prop = s.properties[key];
    if (!prop) {
      out.push(`body field ${where}.${key} is not in ${typeof schema === 'string' ? schema : (schema?.$ref ?? s.id ?? 'the schema')}`);
      continue;
    }
    if ((isDeprecated(prop) || DEPRECATED_IN_REFERENCE.has(`${s.id}.${key}`)) && !DEPRECATED_VALUES_ONLY.has(`${s.id}.${key}`)) out.push(`body field ${where}.${key} is deprecated`);
    out.push(...bodyProblems(doc, prop, child, `${where}.${key}`));
  }
  return out;
}

/** Problems of one recorded request against Discovery. Empty means it matches. */
function problemsOf(call) {
  const m = methodFor(call);
  if (!m) return { id: undefined, problems: [`no Discovery method for ${call.method} ${call.url}`] };
  const doc = docs[m.doc];
  const problems = [];
  if (isDeprecated(m.method)) problems.push(`method ${m.id} is deprecated`);
  const params = parametersOf(m.method);
  for (const key of Object.keys(call.query)) {
    const p = params[key];
    if (p && p.location !== 'query') problems.push(`parameter ${key} of ${m.id} belongs in the ${p.location}, not the query`);
    else if (p && isDeprecated(p)) problems.push(`query parameter ${key} of ${m.id} is deprecated`);
    else if (!p && !STANDARD_PARAMETERS.includes(key)) problems.push(`query parameter ${key} is not a parameter of ${m.id}`);
  }
  const hasBody = call.body !== undefined && !(typeof call.body === 'object' && call.body !== null && Object.keys(call.body).length === 0);
  if (hasBody) {
    if (!m.method.request) problems.push(`${m.id} takes no request body, but one was sent`);
    else problems.push(...bodyProblems(doc, m.method.request, call.body, 'body'));
  }
  return { id: m.id, problems };
}

// ---------------------------------------------------------------------------
// The servers and their tools.

const SERVERS = ['gmail', 'gcalendar', 'gdrive', 'searchconsole', 'cloud', 'gads', 'workspace-admin', 'gchat', 'gcontacts', 'gclassroom', 'gtasks', 'gapps', 'ganalytics', 'gfirebase', 'gai', 'gmaps', 'gplay', 'meet', 'gsearch', 'gtm', 'gbusiness', 'gyoutube'];
const tools = new Map();
for (const mod of SERVERS) {
  const { buildTools } = await import(DIST(`servers/${mod}.js`));
  for (const tool of await buildTools(cfg)) tools.set(tool.name, tool);
}

const ctx = { gate: async () => undefined, grantedScopes: null, hasScope: () => true };
const SITE = 'sc-domain:example.com';

// Local files for the Gmail attachments (outside the token folder, which the Gmail tools refuse). The large one sends
// the message through the upload endpoint (over 5 MB).
const attachDir = mkdtempSync(join(tmpdir(), 'gsm-contract-files-'));
after(() => rmSync(attachDir, { recursive: true, force: true }));
const SMALL_FILE = join(attachDir, 'notes.txt');
writeFileSync(SMALL_FILE, 'notes');
const LARGE_FILE = join(attachDir, 'large.bin');
writeFileSync(LARGE_FILE, Buffer.alloc(6 * 1024 * 1024, 1));
// 2.12.0: the Play build upload reads an Android App Bundle from disk.
const AAB_FILE = join(attachDir, 'app-release.aab');
writeFileSync(AAB_FILE, Buffer.from('an Android App Bundle'));
const VIDEO_FILE = join(attachDir, 'clip.mp4');
writeFileSync(VIDEO_FILE, Buffer.from('fake mp4 bytes'));
const THUMB_FILE = join(attachDir, 'thumb.png');
writeFileSync(THUMB_FILE, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

/** A message to reply to: the headers a reply reads, and a text part Gmail keeps apart (only an attachment id). */
const replyable = (call) => {
  if (call.url.endsWith('/profile')) return { emailAddress: 'me@example.com' };
  if (/\/messages\/msg-1$/.test(call.url)) {
    return {
      id: 'msg-1',
      threadId: 'thr-1',
      payload: {
        mimeType: 'multipart/alternative',
        headers: [
          { name: 'From', value: 'Ana <ana@example.com>' },
          { name: 'Subject', value: 'Hi' },
          { name: 'Message-ID', value: '<m1@example.com>' },
        ],
        parts: [
          { mimeType: 'text/plain', headers: [{ name: 'Content-Type', value: 'text/plain; charset=iso-8859-2' }], body: { size: 9, data: 'SGVsbG8' } },
          { mimeType: 'text/html', headers: [], body: { size: 900000, attachmentId: 'part-1' } },
        ],
      },
    };
  }
  if (call.url.includes('/attachments/')) return { size: 5, data: 'PGI-eDwvYj4' };
  return generic();
};

/** Threads and labels for the thread and label tools: one thread of two messages, and a user label. */
const threaded = (call) => {
  const message = (id) => ({ id, threadId: 'thr-1', labelIds: ['INBOX'], snippet: 's', payload: { mimeType: 'text/plain', headers: [{ name: 'Subject', value: 'Hi' }], body: { data: 'SGk' } } });
  if (call.url.endsWith('/threads')) return { threads: [{ id: 'thr-1' }], nextPageToken: 'n', resultSizeEstimate: 1 };
  if (call.url.endsWith('/threads/thr-1')) return { id: 'thr-1', messages: [message('m1'), message('m2')] };
  if (call.url.endsWith('/labels')) return { labels: [{ id: 'INBOX', name: 'INBOX', type: 'system' }, { id: 'Label_1', name: 'Invoices', type: 'user' }] };
  return generic();
};
const SITEMAP = 'https://example.com/sitemap.xml';

/** A calendar whose time zone is read first (events.list with fields=timeZone, 1.40.0), then the generic answer. */
const zoned = (call) => (call.query.fields === 'timeZone' ? { timeZone: 'Europe/Berlin' } : generic());

/**
 * One row per curated tool: the arguments, the Discovery methods its requests must match (in order of first use), and
 * an optional responder. A tool can have several cases (args differ); `preview` also runs the tool's preview, and
 * `prepare` its prepare step (the read that names the action in the approval).
 */
const CASES = {
  // gmail
  gmail_search: [{ args: { q: 'from:a@example.com', max_results: 5, page_token: 'p1' }, expect: ['gmail.users.messages.list', 'gmail.users.messages.get'] }],
  gmail_get_message: [
    { args: { id: 'msg-1', format: 'full', max_body_chars: 500 }, expect: ['gmail.users.messages.get'] },
    { args: { id: 'msg-1', format: 'metadata' }, expect: ['gmail.users.messages.get'] },
    // A text part kept apart by Gmail is fetched by its id.
    { args: { id: 'msg-1', include_html: true }, expect: ['gmail.users.messages.get', 'gmail.users.messages.attachments.get'], respond: replyable },
  ],
  gmail_get_attachment: [{ args: { message_id: 'msg-1', attachment_id: 'att-1' }, expect: ['gmail.users.messages.attachments.get'] }],
  gmail_list_labels: [
    { args: {}, expect: ['gmail.users.labels.list'] },
    { args: { user_only: true, page_size: 1, page_token: '0' }, expect: ['gmail.users.labels.list'], respond: threaded },
  ],
  gmail_list_drafts: [
    { args: { max_results: 5, page_token: 'p1' }, expect: ['gmail.users.drafts.list', 'gmail.users.drafts.get'] },
    { args: { query: 'subject:plan' }, expect: ['gmail.users.drafts.list', 'gmail.users.drafts.get'] },
  ],
  gmail_get_draft: [
    { args: { draft_id: 'draft-1', max_body_chars: 500, include_html: true }, expect: ['gmail.users.drafts.get'] },
  ],
  gmail_search_threads: [
    { args: { query: 'from:a@example.com', page_size: 5, page_token: 'p1', include_trash: true }, expect: ['gmail.users.threads.list', 'gmail.users.threads.get'], respond: threaded },
    { args: { view: 'concise' }, expect: ['gmail.users.threads.list', 'gmail.users.threads.get'], respond: threaded },
  ],
  gmail_get_thread: [
    { args: { thread_id: 'thr-1', max_body_chars: 500, include_html: true }, expect: ['gmail.users.threads.get'], respond: threaded },
    { args: { thread_id: 'thr-1', view: 'concise' }, expect: ['gmail.users.threads.get'], respond: threaded },
  ],
  gmail_label: [
    { args: { thread_id: 'thr-1', labels: ['invoices', 'INBOX'] }, expect: ['gmail.users.labels.list', 'gmail.users.threads.modify'], respond: threaded },
    { args: { message_id: 'm1', labels: ['Label_1'] }, expect: ['gmail.users.labels.list', 'gmail.users.messages.modify'], respond: threaded },
  ],
  gmail_unlabel: [
    { args: { thread_id: 'thr-1', labels: ['INBOX'] }, expect: ['gmail.users.labels.list', 'gmail.users.threads.modify'], respond: threaded },
    { args: { message_id: 'm1', labels: ['Invoices'] }, expect: ['gmail.users.labels.list', 'gmail.users.messages.modify'], respond: threaded },
  ],
  // 1.39.0: Google's create_label (display name and colour).
  gmail_create_label: [
    { args: { display_name: 'Clients/Acme', color: { text_color: '#ffffff', background_color: '#fb4c2f' } }, expect: ['gmail.users.labels.create'] },
    { args: { display_name: 'Invoices' }, expect: ['gmail.users.labels.create'] },
  ],
  gmail_untrash: [
    { args: { thread_id: 'thr-1' }, expect: ['gmail.users.threads.untrash'] },
    { args: { message_id: 'm1' }, expect: ['gmail.users.messages.untrash'] },
  ],
  gmail_trash: [
    { args: { thread_id: 'thr-1' }, expect: ['gmail.users.threads.get', 'gmail.users.threads.trash'], respond: threaded },
    { args: { message_id: 'm1' }, expect: ['gmail.users.messages.get', 'gmail.users.messages.trash'] },
  ],
  gmail_create_draft: [
    { args: { to: ['a@example.com'], subject: 'Hi', body: 'Text', cc: ['b@example.com'], bcc: ['c@example.com'] }, expect: ['gmail.users.drafts.create'] },
    {
      args: { reply_to_message_id: 'msg-1', body: 'Text', body_html: '<p>Text</p>', quote_original: true, attachments: [SMALL_FILE] },
      expect: ['gmail.users.messages.get', 'gmail.users.messages.attachments.get', 'gmail.users.getProfile', 'gmail.users.drafts.create'],
      respond: replyable,
    },
    { args: { to: ['a@example.com'], subject: 'Large', attachments: [LARGE_FILE] }, expect: ['gmail.users.drafts.create'] },
  ],
  gmail_update_draft: [
    { args: { draft_id: 'draft-1', to: ['a@example.com'], subject: 'Updated', body: 'New text' }, expect: ['gmail.users.drafts.update'] },
  ],
  gmail_send_draft: [{ args: { draft_id: 'draft-1' }, preview: true, expect: ['gmail.users.drafts.get', 'gmail.users.drafts.send'] }],
  gmail_send: [
    { args: { to: ['a@example.com'], cc: ['b@example.com'], bcc: ['c@example.com'], subject: 'Hi', body_text: 'Text', body_html: '<p>Text</p>', attachments: [SMALL_FILE] }, expect: ['gmail.users.messages.send'] },
    // Over 5 MB: the upload endpoint, uploadType=multipart.
    { args: { to: ['a@example.com'], subject: 'Large', body_text: 'See attached', attachments: [LARGE_FILE] }, expect: ['gmail.users.messages.send'] },
  ],
  gmail_reply: [
    { args: { message_id: 'msg-1', body_text: 'Thanks', reply_all: true }, expect: ['gmail.users.messages.get', 'gmail.users.getProfile', 'gmail.users.messages.send'], respond: replyable },
    {
      args: { message_id: 'msg-1', body_html: '<p>Thanks</p>', quote_original: true, attachments: [LARGE_FILE] },
      expect: ['gmail.users.messages.get', 'gmail.users.messages.attachments.get', 'gmail.users.getProfile', 'gmail.users.messages.send'],
      respond: replyable,
    },
  ],
  gmail_forward: [
    {
      args: { message_id: 'msg-1', to: ['b@example.com'], cc: ['c@example.com'], body_text: 'FYI', attachments: [SMALL_FILE] },
      preview: true,
      expect: ['gmail.users.messages.get', 'gmail.users.messages.attachments.get', 'gmail.users.messages.send'],
      respond: replyable,
    },
    {
      args: { message_id: 'msg-1', to: ['b@example.com'], body_html: '<p>FYI</p>', include_attachments: false, attachments: [LARGE_FILE] },
      expect: ['gmail.users.messages.get', 'gmail.users.messages.attachments.get', 'gmail.users.messages.send'],
      respond: replyable,
    },
  ],

  // gcalendar
  calendar_list_calendars: [
    { args: {}, expect: ['calendar.calendarList.list'] },
    // 1.40.0: paging.
    { args: { page_size: 50, page_token: 'p1' }, expect: ['calendar.calendarList.list'] },
  ],
  calendar_list_events: [
    {
      args: { calendar_id: 'primary', time_min: '2026-11-01T00:00:00Z', time_max: '2026-11-08T00:00:00Z', q: 'standup', max_results: 10, single_events: true, page_token: 'p1' },
      expect: ['calendar.events.list'],
    },
    // 1.8.0: no lower bound, event types, time zone, order by last change.
    {
      args: { include_past: true, event_types: ['default', 'outOfOffice'], time_zone: 'Europe/Zurich', order_by: 'updated', q: 'review' },
      expect: ['calendar.events.list'],
    },
    // 1.40.0: local times without time_zone: the calendar's zone is read first (events.list, fields=timeZone).
    { args: { time_min: '2026-11-02T00:00', time_max: '2026-11-03T00:00' }, expect: ['calendar.events.list'], respond: zoned },
  ],
  calendar_get_event: [{ args: { calendar_id: 'primary', event_id: 'ev-1' }, expect: ['calendar.events.get'] }],
  calendar_freebusy: [
    { args: { time_min: '2026-11-01T00:00:00Z', time_max: '2026-11-02T00:00:00Z', calendar_ids: ['primary'] }, expect: ['calendar.freebusy.query'] },
    // 1.40.0: local times in time_zone, which is also the zone of the answer (FreeBusyRequest.timeZone).
    { args: { time_min: '2026-11-02T09:00', time_max: '2026-11-02T17:00', time_zone: 'Europe/Berlin' }, expect: ['calendar.freebusy.query'] },
  ],
  calendar_suggest_time: [
    {
      args: {
        attendees: ['a@example.com'],
        start_time: '2026-11-02T08:00:00+01:00',
        end_time: '2026-11-06T18:00:00+01:00',
        duration_minutes: 45,
        time_zone: 'Europe/Berlin',
        working_hours: { start: '09:00', end: '17:00' },
        weekdays_only: true,
        max_suggestions: 3,
      },
      expect: ['calendar.freebusy.query'],
    },
    // 1.40.0: a local window without time_zone: the primary calendar's zone first.
    { args: { attendees: ['a@example.com'], start_time: '2026-11-02T09:00', end_time: '2026-11-02T17:00' }, expect: ['calendar.events.list', 'calendar.freebusy.query'], respond: zoned },
  ],
  calendar_respond: [
    {
      args: { calendar_id: 'primary', event_id: 'ev-1', response: 'accepted', comment: 'See you', send_updates: 'all' },
      expect: ['calendar.events.get', 'calendar.events.patch'],
      respond: () => ({ ...generic(), attendees: [{ email: 'me@example.com', self: true, responseStatus: 'needsAction' }, { email: 'b@example.com' }] }),
    },
  ],
  calendar_create_event: [
    {
      args: {
        calendar_id: 'primary',
        summary: 'Review',
        start: '2026-11-02T10:00:00+01:00',
        end: '2026-11-02T11:00:00+01:00',
        time_zone: 'Europe/Berlin',
        description: 'Agenda',
        location: 'Room 1',
        attendees: ['a@example.com'],
        send_updates: 'none',
      },
      expect: ['calendar.events.insert'],
    },
    { args: { summary: 'Holiday', start: '2026-12-24', end: '2026-12-25' }, expect: ['calendar.events.insert'] },
    // 1.8.0: Meet link, recurrence, reminders.
    {
      args: {
        summary: 'Weekly',
        start: '2026-11-02T10:00:00+01:00',
        end: '2026-11-02T10:30:00+01:00',
        time_zone: 'Europe/Berlin',
        add_meet: true,
        recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=10'],
        reminders: [{ method: 'popup', minutes: 10 }, { method: 'email', minutes: 60 }],
      },
      expect: ['calendar.events.insert'],
    },
    // 1.40.0: visibility, colour, availability and attachments (supportsAttachments).
    {
      args: {
        summary: 'Plan',
        start: '2026-11-02T10:00:00+01:00',
        end: '2026-11-02T11:00:00+01:00',
        visibility: 'private',
        color_id: '5',
        availability: 'free',
        attachments: [{ file_url: 'https://drive.google.com/file/d/f1/view', title: 'Agenda' }],
      },
      expect: ['calendar.events.insert'],
    },
    // 1.40.0: local times without time_zone (the calendar's zone first), and the three status event types.
    { args: { summary: 'Sync', start: '2026-11-02T10:00', end: '2026-11-02T10:30' }, expect: ['calendar.events.list', 'calendar.events.insert'], respond: zoned },
    {
      args: { summary: 'Focus', start: '2026-11-02T09:00:00Z', end: '2026-11-02T11:00:00Z', event_type: 'focusTime', auto_decline: 'declineOnlyNewConflictingInvitations', decline_message: 'In focus', chat_status: 'doNotDisturb' },
      expect: ['calendar.events.insert'],
    },
    { args: { summary: 'Away', start: '2026-11-02T09:00:00Z', end: '2026-11-06T17:00:00Z', event_type: 'outOfOffice', auto_decline: 'declineAllConflictingInvitations', decline_message: 'Back on Monday' }, expect: ['calendar.events.insert'] },
    {
      args: { summary: 'Office', start: '2026-11-02', end: '2026-11-03', event_type: 'workingLocation', working_location: { type: 'officeLocation', label: 'HQ', building_id: 'b1', floor_id: '2', desk_id: 'd7' } },
      expect: ['calendar.events.insert'],
    },
    { args: { summary: 'Home', start: '2026-11-03', end: '2026-11-04', event_type: 'workingLocation', working_location: { type: 'homeOffice' } }, expect: ['calendar.events.insert'] },
    { args: { summary: 'Café', start: '2026-11-04T09:00:00Z', end: '2026-11-04T12:00:00Z', event_type: 'workingLocation', working_location: { type: 'customLocation', label: 'Café' } }, expect: ['calendar.events.insert'] },
  ],
  calendar_update_event: [
    {
      args: {
        calendar_id: 'primary',
        event_id: 'ev-1',
        summary: 'Review 2',
        description: 'New agenda',
        location: 'Room 2',
        start: '2026-11-02T12:00:00+01:00',
        end: '2026-11-02T13:00:00+01:00',
        time_zone: 'Europe/Berlin',
        attendees: ['a@example.com'],
        send_updates: 'all',
      },
      expect: ['calendar.events.patch'],
    },
    // 1.8.0: add and remove guests (read the event first), a Meet link, recurrence and reminders.
    {
      args: { event_id: 'ev-1', add_attendees: ['c@example.com'], remove_attendees: ['b@example.com'], add_meet: true, recurrence: ['RRULE:FREQ=DAILY;COUNT=3'], reminders: [] },
      expect: ['calendar.events.get', 'calendar.events.patch'],
      respond: () => ({ ...generic(), attendees: [{ email: 'a@example.com', responseStatus: 'accepted' }, { email: 'b@example.com' }] }),
    },
    // 1.40.0: only start moves (the event is read, its duration kept), and a local start in the event's zone.
    { args: { event_id: 'ev-1', start: '2026-11-02T12:00:00+01:00' }, expect: ['calendar.events.get', 'calendar.events.patch'] },
    { args: { event_id: 'ev-1', start: '2026-11-03T09:15' }, expect: ['calendar.events.get', 'calendar.events.patch'], respond: () => ({ ...generic(), start: { dateTime: '2026-11-02T10:00:00+01:00', timeZone: 'Europe/Berlin' } }) },
    // 1.40.0: visibility, colour, availability, and attachments added and removed (supportsAttachments).
    {
      args: { event_id: 'ev-1', visibility: 'public', color_id: '11', availability: 'busy', add_attachments: [{ file_url: 'https://drive.google.com/file/d/c/view' }], remove_attachments: ['https://drive.google.com/file/d/a/view'] },
      expect: ['calendar.events.get', 'calendar.events.patch'],
      respond: () => ({ ...generic(), attachments: [{ fileUrl: 'https://drive.google.com/file/d/a/view', title: 'A' }] }),
    },
  ],
  calendar_delete_event: [{ args: { calendar_id: 'primary', event_id: 'ev-1', send_updates: 'none' }, preview: true, expect: ['calendar.events.get', 'calendar.events.delete'] }],

  // gdrive
  drive_search: [{ args: { q: "name contains 'report'", page_size: 10, page_token: 'p1' }, expect: ['drive.files.list'] }],
  drive_get_file: [{ args: { file_id: 'file-1' }, expect: ['drive.files.get'] }],
  drive_read_text: [
    { args: { file_id: 'file-1', max_chars: 1000 }, expect: ['drive.files.get'], respond: (call) => (call.query.alt === 'media' ? 'plain text' : generic()) },
    {
      args: { file_id: 'doc-1' },
      expect: ['drive.files.get', 'drive.files.export'],
      respond: (call) => (call.url.endsWith('/export') ? 'exported text' : { ...generic(), mimeType: 'application/vnd.google-apps.document' }),
    },
    // 1.9.0: an Office file (size, then the bytes) and the comment threads.
    {
      args: { file_id: 'docx-1', include_comments: true },
      expect: ['drive.files.get', 'drive.comments.list'],
      respond: (call) =>
        call.url.endsWith('/comments') ? { comments: [{ id: 'c1', content: 'Check this', replies: [] }] } : call.query.alt === 'media' ? docx() : { ...generic(), mimeType: DOCX, size: '900' },
    },
    // 2.1.0: a spreadsheet names the sheet it read (Drive's CSV export is one sheet deep), and "sheet" reads one by name.
    {
      args: { file_id: 'sheet-1' },
      expect: ['drive.files.get', 'drive.files.export', 'sheets.spreadsheets.get'],
      respond: (call) =>
        call.url.endsWith('/export')
          ? 'a,b\n1,2'
          : call.url === 'https://sheets.googleapis.com/v4/spreadsheets/sheet-1'
            ? { sheets: [{ properties: { title: 'Budget', sheetType: 'GRID' } }, { properties: { title: 'Notes', sheetType: 'GRID' } }] }
            : { ...generic(), mimeType: 'application/vnd.google-apps.spreadsheet' },
    },
    {
      args: { file_id: 'sheet-1', sheet: 'Notes' },
      expect: ['drive.files.get', 'sheets.spreadsheets.get', 'sheets.spreadsheets.values.get'],
      respond: (call) =>
        call.url.endsWith('/values/Notes')
          ? { values: [['item', 'cost']] }
          : call.url === 'https://sheets.googleapis.com/v4/spreadsheets/sheet-1'
            ? { sheets: [{ properties: { title: 'Budget', sheetType: 'GRID' } }, { properties: { title: 'Notes', sheetType: 'GRID' } }] }
            : { ...generic(), mimeType: 'application/vnd.google-apps.spreadsheet' },
    },
    // 2.1.0: JSON and XML are text.
    { args: { file_id: 'json-1' }, expect: ['drive.files.get'], respond: (call) => (call.query.alt === 'media' ? '{"a":1}' : { ...generic(), mimeType: 'application/json' }) },
  ],
  drive_list_recent: [{ args: { order_by: 'lastModifiedByMe', page_size: 5, page_token: 'p1' }, expect: ['drive.files.list'] }],
  drive_download: [
    { args: { file_id: 'doc-1', export_mime_type: 'application/pdf' }, expect: ['drive.files.get', 'drive.files.export'], respond: (call) => (call.url.endsWith('/export') ? '%PDF' : { ...generic(), mimeType: 'application/vnd.google-apps.document' }) },
    { args: { file_id: 'file-1' }, expect: ['drive.files.get'], respond: (call) => (call.query.alt === 'media' ? 'bytes' : { ...generic(), mimeType: 'application/pdf', size: '5' }) },
  ],
  drive_create_file: [
    { args: { name: 'Plan', google_type: 'document', parent_id: 'folder-1' }, expect: ['drive.files.create'] },
    { args: { name: 'Budget', google_type: 'spreadsheet', text_content: 'a,b\n1,2', content_mime_type: 'text/csv' }, expect: ['drive.files.create'] },
    { args: { name: 'logo.png', base64_content: 'iVBORw0KGgo=', content_mime_type: 'image/png' }, expect: ['drive.files.create'] },
    { args: { name: 'notes.txt', local_path: SMALL_FILE }, expect: ['drive.files.create'] },
  ],
  sheets_get_values: [{ args: { spreadsheet_id: 'sheet-1', range: 'Sheet1!A1:C3', value_render: 'formula' }, expect: ['sheets.spreadsheets.values.get'] }],
  sheets_write_values: [
    { args: { spreadsheet_id: 'sheet-1', range: 'Sheet1!A1', values: [['a', 1, true, null]], value_input: 'data' }, expect: ['sheets.spreadsheets.values.update'] },
    { args: { spreadsheet_id: 'sheet-1', range: "'My sheet'!C1:C2", values: [['=A1+B1'], ['=A2+B2']], value_input: 'formulas' }, expect: ['sheets.spreadsheets.values.update'] },
  ],
  sheets_insert_rows: [{ args: { spreadsheet_id: 'sheet-1', sheet_id: 0, start_index: 2, end_index: 5, dimension: 'ROWS', inherit_from_before: true }, expect: ['sheets.spreadsheets.batchUpdate'] }],
  drive_create_folder: [{ args: { name: 'Reports', parent_id: 'folder-1' }, expect: ['drive.files.create'] }],
  drive_create_text_file: [{ args: { name: 'notes.txt', content: 'Hello', mime_type: 'text/plain', parent_id: 'folder-1' }, expect: ['drive.files.create'] }],
  drive_trash_file: [{ args: { file_id: 'file-1' }, preview: true, prepare: true, expect: ['drive.files.get', 'drive.files.update'] }],
  // 2.1.0: metadata only, a PATCH; a move reads the file's folders first.
  drive_update_file: [
    { args: { file_id: 'file-1', name: 'Renamed', starred: true }, expect: ['drive.files.update'] },
    { args: { file_id: 'file-1', parent_id: 'folder-1' }, expect: ['drive.files.get', 'drive.files.update'], respond: (call) => (call.method === 'GET' ? { id: 'file-1', parents: ['folder-2'] } : generic()) },
    { args: { file_id: 'file-1', description: '' }, expect: ['drive.files.update'] },
  ],
  drive_untrash_file: [{ args: { file_id: 'file-1' }, prepare: true, expect: ['drive.files.get', 'drive.files.update'] }],
  drive_list_permissions: [{ args: { file_id: 'file-1', page_size: 25, page_token: 'p1' }, expect: ['drive.permissions.list'] }],
  drive_copy_file: [
    {
      args: { file_id: 'file-1', name: 'Copy', parent_id: 'folder-1', description: 'Backup copy', copy_comments: true },
      prepare: true,
      expect: ['drive.files.get', 'drive.files.copy'],
    },
  ],
  docs_get_document: [
    { args: { document_id: 'doc-1' }, expect: ['docs.documents.get'] },
    { args: { document_id: 'doc-1', comments_included: true }, expect: ['docs.documents.get'], sends: { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', includeTabsContent: 'true', suggestionsViewMode: 'SUGGESTIONS_INLINE' } },
  ],
  sheets_get_spreadsheet: [
    { args: { spreadsheet_id: 'sheet-1', comments_included: true, ranges: ['Sheet1!A1:B2'] }, expect: ['sheets.spreadsheets.get'], sends: { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' } },
  ],
  slides_get_presentation: [
    { args: { presentation_id: 'pres-1', comments_included: true }, expect: ['slides.presentations.get'], sends: { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' } },
  ],
  slides_get_page: [
    { args: { presentation_id: 'pres-1', page_object_id: 'page-1', comments_included: true }, expect: ['slides.presentations.pages.get'], sends: { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' } },
  ],

  // searchconsole
  sc_sites_list: [{ args: {}, expect: ['webmasters.sites.list'] }],
  sc_site_get: [{ args: { site_url: SITE }, expect: ['webmasters.sites.get'] }],
  sc_sitemaps_list: [{ args: { site_url: SITE, sitemap_index: SITEMAP }, expect: ['webmasters.sitemaps.list'] }],
  sc_sitemap_get: [{ args: { site_url: SITE, feedpath: SITEMAP }, expect: ['webmasters.sitemaps.get'] }],
  sc_search_analytics_query: [
    {
      args: {
        site_url: SITE,
        start_date: '2026-10-01',
        end_date: '2026-10-28',
        dimensions: ['query', 'page'],
        type: 'web',
        row_limit: 100,
        start_row: 0,
        dimension_filter_groups: [{ groupType: 'and', filters: [{ dimension: 'query', operator: 'contains', expression: 'mcp' }] }],
      },
      expect: ['webmasters.searchanalytics.query'],
    },
    // 1.41.0: typed filters (with the old groups), the data state, the aggregation type and the hour dimension.
    {
      args: {
        site_url: SITE,
        start_date: '2026-10-28',
        end_date: '2026-10-30',
        dimensions: ['hour', 'page'],
        data_state: 'hourly_all',
        aggregation_type: 'byPage',
        filters: [
          { dimension: 'country', expression: 'FRA' },
          { dimension: 'page', operator: 'includingRegex', expression: '/blog/' },
        ],
        dimension_filter_groups: [{ filters: [{ dimension: 'device', operator: 'notEquals', expression: 'TABLET' }] }],
      },
      expect: ['webmasters.searchanalytics.query'],
    },
    { args: { site_url: SITE, start_date: '2026-10-01', end_date: '2026-10-28', data_state: 'all', aggregation_type: 'byProperty' }, expect: ['webmasters.searchanalytics.query'] },
  ],
  sc_url_inspect: [{ args: { site_url: SITE, inspection_url: 'https://example.com/page', language_code: 'en-US' }, expect: ['searchconsole.urlInspection.index.inspect'] }],
  sc_site_add: [{ args: { site_url: SITE }, expect: ['webmasters.sites.add'] }],
  sc_sitemap_submit: [{ args: { site_url: SITE, feedpath: SITEMAP }, expect: ['webmasters.sitemaps.submit'] }],
  sc_site_delete: [{ args: { site_url: SITE }, preview: true, expect: ['webmasters.sites.delete'] }],
  sc_sitemap_delete: [{ args: { site_url: SITE, feedpath: SITEMAP }, preview: true, expect: ['webmasters.sitemaps.delete'] }],

  // cloud
  cloud_projects_search: [
    { args: { query: 'name:demo*' }, expect: ['cloudresourcemanager.projects.search'] },
    // 1.29.0: paging.
    { args: { query: 'name:demo*', page_size: 50, page_token: 'p1' }, expect: ['cloudresourcemanager.projects.search'] },
  ],
  cloud_project_get: [{ args: { project_id: 'my-project-123' }, expect: ['cloudresourcemanager.projects.get'] }],
  cloud_project_iam_policy: [{ args: { project_id: 'my-project-123' }, expect: ['cloudresourcemanager.projects.getIamPolicy'] }],
  cloud_services_list: [
    { args: { project_id: 'my-project-123', enabled_only: true }, expect: ['serviceusage.services.list'] },
    { args: { project_id: 'my-project-123', enabled_only: false, page_size: 50, page_token: 'p1' }, expect: ['serviceusage.services.list'] },
  ],
  cloud_operation_get: [{ args: { name: 'operations/op-1' }, expect: ['cloudresourcemanager.operations.get'] }],
  cloud_apikeys_list: [
    { args: { project_id: 'my-project-123' }, expect: ['cloudresourcemanager.projects.get', 'apikeys.projects.locations.keys.list'] },
    // The project number is cached by now, so only the list is sent.
    { args: { project_id: 'my-project-123', page_size: 20, page_token: 'p1' }, expect: ['apikeys.projects.locations.keys.list'] },
  ],
  cloud_apikey_get: [{ args: { key_name: 'projects/123456789012/locations/global/keys/key-1' }, expect: ['apikeys.projects.locations.keys.get'] }],
  cloud_apikey_reveal: [{ args: { key_name: 'projects/123456789012/locations/global/keys/key-1' }, expect: ['apikeys.projects.locations.keys.getKeyString'] }],
  bq_query_read: [
    { args: { project_id: 'my-project-123', query: 'SELECT 1', max_bytes_billed: 1000000, max_rows: 10, location: 'EU' }, expect: ['bigquery.jobs.query'] },
  ],
  bq_job_get: [
    { args: { project_id: 'my-project-123', job_id: 'job-1', location: 'EU', max_rows: 10 }, expect: ['bigquery.jobs.getQueryResults'] },
    { args: { project_id: 'my-project-123', job_id: 'job-1', page_token: 'p1' }, expect: ['bigquery.jobs.getQueryResults'] },
    { args: { project_id: 'my-project-123', job_id: 'job-1', start_index: 40 }, expect: ['bigquery.jobs.getQueryResults'] },
  ],
  bq_dataset_list: [
    { args: { project_id: 'my-project-123', max_results: 10 }, expect: ['bigquery.datasets.list'] },
    { args: { project_id: 'my-project-123', page_token: 'p1' }, expect: ['bigquery.datasets.list'] },
  ],
  bq_table_list: [
    { args: { project_id: 'my-project-123', dataset_id: 'analytics', max_results: 10 }, expect: ['bigquery.tables.list'] },
    { args: { project_id: 'my-project-123', dataset_id: 'analytics', page_token: 'p1' }, expect: ['bigquery.tables.list'] },
  ],
  bq_table_get: [{ args: { project_id: 'my-project-123', dataset_id: 'analytics', table_id: 'events' }, expect: ['bigquery.tables.get'] }],
  bq_table_preview: [{ args: { project_id: 'my-project-123', dataset_id: 'analytics', table_id: 'events', max_rows: 5 }, expect: ['bigquery.tables.get', 'bigquery.tabledata.list'] }],
  cloud_project_create: [{ args: { project_id: 'my-project-123', display_name: 'My project', parent: 'organizations/123' }, expect: ['cloudresourcemanager.projects.create'] }],
  project_readiness: [{ args: { project_id: 'my-project-123', groups: ['workspace-user'] }, expect: ['serviceusage.services.list'] }],
  project_enable_missing: [{ args: { project_id: 'my-project-123', groups: ['searchconsole'] }, expect: ['serviceusage.services.list', 'serviceusage.services.batchEnable'] }],
  cloud_service_enable: [{ args: { project_id: 'my-project-123', service: 'gmail.googleapis.com' }, expect: ['serviceusage.services.enable'] }],
  cloud_apikey_create: [
    {
      // Another project than cloud_apikeys_list's: the project number is cached per project id, so this one is looked up.
      args: { project_id: 'other-project-456', display_name: 'Maps key', api_targets: ['maps-backend.googleapis.com'] },
      expect: ['cloudresourcemanager.projects.get', 'apikeys.projects.locations.keys.create'],
    },
  ],
  cloud_project_delete: [{ args: { project_id: 'my-project-123' }, preview: true, expect: ['cloudresourcemanager.projects.delete'] }],
  cloud_service_disable: [{ args: { project_id: 'my-project-123', service: 'gmail.googleapis.com', disable_dependent_services: false }, preview: true, expect: ['serviceusage.services.disable'] }],
  cloud_apikey_delete: [{ args: { key_name: 'projects/123456789012/locations/global/keys/key-1' }, preview: true, expect: ['apikeys.projects.locations.keys.delete'] }],
  // 1.10.0: Logging, Monitoring, IAM roles, Billing prices, Cloud Storage objects.
  logging_entries_list: [
    {
      args: { project_id: 'my-project-123', filter: 'textPayload:"timeout"', severity: 'ERROR', resource_type: 'cloud_run_revision', freshness: '6h', page_size: 20, page_token: 'p1' },
      expect: ['logging.entries.list'],
    },
    {
      args: { resource_names: ['folders/123', 'projects/my-project-123'], start_time: '2026-10-29T00:00:00Z', end_time: '2026-10-30T00:00:00Z', order: 'oldest', view: 'full' },
      expect: ['logging.entries.list'],
    },
  ],
  monitoring_query_promql: [
    {
      args: { project_id: 'my-project-123', query: 'sum(rate(run_googleapis_com:request_count[5m]))', start_time: '2026-10-30T00:00:00Z', end_time: '2026-10-30T01:00:00Z', step: '60s', timeout: '30s' },
      expect: ['monitoring.projects.location.prometheus.api.v1.query_range'],
      respond: () => ({ status: 'success', data: { resultType: 'matrix', result: [] } }),
    },
    { args: { project_id: 'my-project-123', query: 'up', time: '2026-10-30T00:00:00Z' }, expect: ['monitoring.projects.location.prometheus.api.v1.query'], respond: () => ({ status: 'success', data: { resultType: 'vector', result: [] } }) },
  ],
  monitoring_dashboards_list: [{ args: { project_id: 'my-project-123', page_size: 10, page_token: 'p1' }, expect: ['monitoring.projects.dashboards.list'] }],
  monitoring_dashboard_get: [
    { args: { project_id: 'my-project-123', dashboard_id: 'dash-1' }, expect: ['monitoring.projects.dashboards.get'] },
    { args: { name: 'projects/my-project-123/dashboards/dash-2' }, expect: ['monitoring.projects.dashboards.get'] },
  ],
  iam_roles_list: [
    { args: { view: 'full', page_size: 10, page_token: 'p1' }, expect: ['iam.roles.list'] },
    { args: { project_id: 'my-project-123', show_deleted: true }, expect: ['iam.projects.roles.list'] },
    { args: { organization_id: '123456789' }, expect: ['iam.organizations.roles.list'] },
  ],
  iam_role_get: [
    { args: { name: 'roles/viewer' }, expect: ['iam.roles.get'] },
    { args: { name: 'projects/my-project-123/roles/auditor' }, expect: ['iam.projects.roles.get'] },
    { args: { name: 'organizations/123456789/roles/auditor' }, expect: ['iam.organizations.roles.get'] },
  ],
  billing_price_lookup: [
    { args: { sku_id: 'D041-B8A1-6E0B', currency_code: 'EUR' }, expect: ['cloudbilling.skus.price.get'] },
    {
      args: { service: 'Compute Engine', query: 'N2 core', region: 'us-central1', billing_account: '012345-6789AB-CDEF01', currency_code: 'EUR', max_skus: 5 },
      expect: ['cloudbilling.services.list', 'cloudbilling.services.skus.list', 'cloudbilling.billingAccounts.skus.price.get'],
      respond: (call) =>
        call.url.endsWith('/v1/services')
          ? { services: [{ serviceId: '6F81-5844-456A', displayName: 'Compute Engine' }] }
          : call.url.endsWith('/skus')
            ? { skus: [{ skuId: 'AAAA-BBBB-CCCC', description: 'N2 Instance Core running in Americas', serviceRegions: ['us-central1'] }] }
            : {},
    },
  ],
  logging_log_names_list: [{ args: { parent: 'projects/my-project-123', page_token: 'p1' }, expect: ['logging.projects.logs.list'] }],
  logging_buckets: [
    { args: { parent: 'projects/my-project-123/locations/global', page_token: 'p1' }, expect: ['logging.projects.locations.buckets.list'] },
    { args: { parent: 'projects/my-project-123/locations/global', bucket_id: 'bucket-1' }, expect: ['logging.projects.locations.buckets.get'] },
    { args: { name: 'projects/my-project-123/locations/global/buckets/bucket-1' }, expect: ['logging.projects.locations.buckets.get'] },
  ],
  logging_views: [
    { args: { parent: 'projects/my-project-123/locations/global/buckets/bucket-1', page_token: 'p1' }, expect: ['logging.projects.locations.buckets.views.list'] },
    { args: { name: 'projects/my-project-123/locations/global/buckets/bucket-1/views/view-1' }, expect: ['logging.projects.locations.buckets.views.get'] },
  ],
  billing_account_services: [
    { args: { billing_account: '012345-6789AB-CDEF01', page_token: 'p1' }, expect: ['cloudbilling.billingAccounts.services.list'] },
    { args: { billing_account: 'billingAccounts/012345-6789AB-CDEF01', service: '6F81-5844-456A' }, expect: ['cloudbilling.billingAccounts.services.get'] },
  ],
  billing_account_sku_groups: [
    { args: { billing_account: '012345-6789AB-CDEF01', page_token: 'p1' }, expect: ['cloudbilling.billingAccounts.skuGroups.list'] },
    { args: { billing_account: '012345-6789AB-CDEF01', group_id: 'group-1' }, expect: ['cloudbilling.billingAccounts.skuGroups.get'] },
    { args: { billing_account: '012345-6789AB-CDEF01', group_id: 'group-1', list_skus: true, page_token: 'p1' }, expect: ['cloudbilling.billingAccounts.skuGroups.skus.list'] },
    { args: { billing_account: '012345-6789AB-CDEF01', group_id: 'group-1', sku_id: 'D041-B8A1-6E0B' }, expect: ['cloudbilling.billingAccounts.skuGroups.skus.get'] },
  ],
  billing_account_skus: [
    { args: { billing_account: '012345-6789AB-CDEF01', filter: 'service="6F81-5844-456A"', page_token: 'p1' }, expect: ['cloudbilling.billingAccounts.skus.list'] },
    { args: { billing_account: '012345-6789AB-CDEF01', sku_id: 'D041-B8A1-6E0B' }, expect: ['cloudbilling.billingAccounts.skus.get'] },
  ],
  billing_sku_groups: [
    { args: { page_token: 'p1' }, expect: ['cloudbilling.skuGroups.list'] },
    { args: { group_id: 'group-1' }, expect: ['cloudbilling.skuGroups.get'] },
    { args: { group_id: 'group-1', list_skus: true, page_token: 'p1' }, expect: ['cloudbilling.skuGroups.skus.list'] },
    { args: { group_id: 'group-1', sku_id: 'D041-B8A1-6E0B' }, expect: ['cloudbilling.skuGroups.skus.get'] },
  ],
  cloudrun_services_list: [{ args: { project_id: 'my-project-123', location: 'us-central1', page_size: 10 }, expect: ['run.projects.locations.services.list'] }],
  cloudrun_service_get: [{ args: { project_id: 'my-project-123', location: 'us-central1', service_id: 'api' }, expect: ['run.projects.locations.services.get'] }],
  compute_instances_list: [
    { args: { project_id: 'my-project-123', max_results: 10 }, expect: ['compute.instances.aggregatedList'] },
    { args: { project_id: 'my-project-123', zone: 'us-central1-a', max_results: 10 }, expect: ['compute.instances.list'] },
  ],
  compute_instance_get: [{ args: { project_id: 'my-project-123', zone: 'us-central1-a', instance: 'vm-1' }, expect: ['compute.instances.get'] }],
  sql_instances_list: [{ args: { project_id: 'my-project-123', max_results: 10 }, expect: ['sql.instances.list'] }],
  sql_instance_get: [{ args: { project_id: 'my-project-123', instance: 'pg-1' }, expect: ['sql.instances.get'] }],
  gke_clusters_list: [{ args: { project_id: 'my-project-123', location: 'us-central1' }, expect: ['container.projects.locations.clusters.list'] }],
  gke_cluster_get: [{ args: { project_id: 'my-project-123', location: 'us-central1', cluster_id: 'c1' }, expect: ['container.projects.locations.clusters.get'] }],
  gcs_read_text: [
    {
      args: { bucket: 'my-bucket', object: 'logs/app.txt', generation: '7', read_offset: 2, max_bytes: 100 },
      expect: ['storage.objects.get'],
      respond: (call) => (call.query.alt === 'media' ? 'llo text' : { size: '10', contentType: 'text/plain', generation: '7' }),
    },
  ],
  gcs_read_object: [
    { args: { bucket: 'my-bucket', object: 'img/logo.png' }, expect: ['storage.objects.get'], respond: (call) => (call.query.alt === 'media' ? 'PNG' : { size: '3', contentType: 'image/png', generation: '9' }) },
  ],
  gcs_write_text: [
    { args: { bucket: 'my-bucket', object: 'notes/today.txt', text: 'hello' }, expect: ['storage.objects.insert'] },
    { args: { bucket: 'my-bucket', object: 'notes/notes.txt', local_path: SMALL_FILE, content_type: 'text/plain', overwrite: true }, expect: ['storage.objects.insert'] },
  ],

  // gads
  ads_list_customers: [{ args: {}, expect: ['googleads.customers.listAccessibleCustomers'] }],
  ads_search: [
    { args: { customer_id: '1234567890', query: 'SELECT campaign.id FROM campaign' }, expect: ['googleads.customers.googleAds.search'] },
    // 1.29.0: the next page.
    { args: { customer_id: '1234567890', query: 'SELECT campaign.id FROM campaign', page_token: 'p1' }, expect: ['googleads.customers.googleAds.search'] },
    // 1.16.0: the structured form.
    {
      args: { customer_id: '1234567890', fields: ['campaign.id', 'metrics.clicks'], resource: 'campaign', conditions: ["campaign.status = 'ENABLED'"], orderings: ['metrics.clicks DESC'], limit: 10 },
      expect: ['googleads.customers.googleAds.search'],
    },
  ],
  ads_search_stream: [
    {
      args: { customer_id: '1234567890', query: 'SELECT campaign.id FROM campaign' },
      expect: ['googleads.customers.googleAds.searchStream'],
      respond: () => [{ results: [{ campaign: { id: '1' } }] }, { results: [] }],
    },
    {
      args: { customer_id: '1234567890', fields: ['campaign.id'], resource: 'campaign', login_customer_id: '111-111-1111' },
      expect: ['googleads.customers.googleAds.searchStream'],
      respond: () => [{ results: [] }],
    },
  ],
  ads_resource_metadata: [
    {
      args: { resource: 'campaign' },
      expect: ['googleads.googleAdsFields.search'],
      respond: (call) => (call.body.query.includes('selectable_with') && !call.body.pageToken ? { results: [{ name: 'metrics.clicks', selectable: true }], nextPageToken: 'p2' } : { results: [] }),
    },
  ],
  ads_mutate: [
    { args: { customer_id: '1234567890', operations: [{ campaignOperation: { remove: 'customers/1234567890/campaigns/9' } }] }, expect: ['googleads.customers.googleAds.mutate'] },
    {
      args: { customer_id: '1234567890', operations: [{ campaignOperation: { update: { resourceName: 'customers/1234567890/campaigns/9', name: 'New' }, updateMask: 'name' } }], validate_only: false },
      expect: ['googleads.customers.googleAds.mutate'],
    },
  ],
  ads_create_label: [
    { args: { customer_id: '1234567890', name: 'Brand Q4', description: 'Holiday campaigns', background_color: '#1A73E8' }, expect: ['googleads.customers.googleAds.mutate'] },
  ],
  ads_create_text_asset: [
    { args: { customer_id: '1234567890', text: 'Shop Winter Sale', name: 'Headline 1', final_urls: ['https://example.com/sale'] }, expect: ['googleads.customers.googleAds.mutate'] },
  ],

  // workspace-admin
  admin_users_list: [{ args: { customer: 'my_customer', query: 'email:a*', max_results: 10, page_token: 'p1', order_by: 'email' }, expect: ['directory.users.list'] }],
  admin_user_get: [{ args: { user_key: 'a@example.com' }, expect: ['directory.users.get', 'directory.groups.list'] }],
  admin_orgunits_list: [{ args: { customer_id: 'my_customer', org_unit_path: '/Sales', type: 'all' }, expect: ['directory.orgunits.list'] }],
  admin_orgunit_get: [{ args: { org_unit_path: '/Sales' }, expect: ['directory.orgunits.get'] }],
  admin_groups_list: [{ args: { domain: 'example.com', query: 'email:team*', max_results: 10, page_token: 'p1' }, expect: ['directory.groups.list'] }],
  admin_group_get: [{ args: { group_key: 'team@example.com' }, expect: ['directory.groups.get'] }],
  admin_group_members_list: [{ args: { group_key: 'team@example.com', roles: 'OWNER', max_results: 10, page_token: 'p1' }, expect: ['directory.members.list'] }],
  admin_domains_list: [{ args: { customer: 'my_customer' }, expect: ['directory.domains.list'] }],
  admin_user_create: [
    {
      args: { primary_email: 'n@example.com', given_name: 'New', family_name: 'User', password: 'a-long-test-password', org_unit_path: '/Sales', change_password_at_next_login: true },
      expect: ['directory.users.insert'],
    },
  ],
  admin_user_move_org_unit: [{ args: { user_key: 'a@example.com', org_unit_path: '/Sales' }, expect: ['directory.users.patch'] }],
  admin_user_set_suspended: [{ args: { user_key: 'a@example.com', suspended: true }, expect: ['directory.users.patch'] }],
  admin_orgunit_create: [{ args: { name: 'Sales', parent_org_unit_path: '/', description: 'Sales team' }, expect: ['directory.orgunits.insert'] }],
  admin_orgunit_update: [{ args: { org_unit_path: '/Sales', name: 'Sales EU', description: 'EU', parent_org_unit_path: '/' }, expect: ['directory.orgunits.patch'] }],
  admin_group_create: [{ args: { email: 'team@example.com', name: 'Team', description: 'The team' }, expect: ['directory.groups.insert'] }],
  admin_group_member_add: [{ args: { group_key: 'team@example.com', email: 'a@example.com', role: 'MEMBER' }, expect: ['directory.members.insert'] }],
  // 2.4.0: the four deletes work their approval out in prepare (a preview alone never reaches the gate), so the row
  // runs prepare and then the handler, as drive_trash_file does since 2.1.0.
  admin_user_delete: [{ args: { user_key: 'a@example.com' }, prepare: true, expect: ['directory.users.get', 'directory.users.delete'] }],
  admin_orgunit_delete: [{ args: { org_unit_path: '/Sales' }, prepare: true, expect: ['directory.orgunits.list', 'directory.users.list', 'directory.orgunits.delete'] }],
  admin_group_delete: [{ args: { group_key: 'team@example.com' }, prepare: true, expect: ['directory.groups.get', 'directory.groups.delete'] }],
  admin_member_remove: [{ args: { group_key: 'team@example.com', member_key: 'a@example.com' }, prepare: true, expect: ['directory.members.get', 'directory.members.delete'] }],

  // gchat (1.12.0)
  chat_search_conversations: [
    { args: { query: 'apollo', page_size: 50, page_token: 'p1' }, expect: ['chat.spaces.list'] },
    { args: { participants: ['bo@example.com'] }, expect: ['chat.spaces.findDirectMessage'] },
    { args: { participants: ['a@example.com', 'b@example.com'], page_size: 10, page_token: 'p1' }, expect: ['chat.spaces.findGroupChats'] },
  ],
  // 1.35.4: orderBy in Google's spelling ("Valid ordering operation values are as follows: - `ASC` for ascending. -
  // `DESC` for descending. The default ordering is `create_time ASC`.", spaces.messages.list).
  chat_list_messages: [
    {
      args: { conversation_id: 'spaces/AAA', thread_id: 'spaces/AAA/threads/t1', start_time: '2026-10-29T00:00:00Z', end_time: '2026-10-30T00:00:00Z', page_size: 10, page_token: 'p1' },
      expect: ['chat.spaces.messages.list'],
      sends: { orderBy: 'create_time DESC', filter: 'create_time > "2026-10-29T00:00:00Z" AND create_time < "2026-10-30T00:00:00Z" AND thread.name = spaces/AAA/threads/t1' },
    },
    { args: { conversation_id: 'spaces/AAA', order: 'oldest', format: 'chat' }, expect: ['chat.spaces.messages.list'], sends: { orderBy: 'create_time ASC' } },
  ],
  chat_search_messages: [
    {
      args: { query: 'budget', conversation_ids: ['spaces/AAA'], senders: ['a@example.com'], unread_only: true, start_time: '2026-10-01T00:00:00Z', page_size: 10, page_token: 'p1' },
      expect: ['chat.spaces.messages.search'],
    },
  ],
  chat_list_members: [{ args: { conversation_id: 'spaces/AAA', include_invited: true, include_groups: true, managers_only: true, page_size: 10, page_token: 'p1' }, expect: ['chat.spaces.members.list'] }],
  chat_send_message: [
    { args: { conversation_id: 'spaces/AAA', text: '**Hi**' }, expect: ['chat.spaces.get', 'chat.spaces.messages.create'] },
    {
      args: { conversation_id: 'spaces/AAA', text: '*Hi*', thread_id: 'spaces/AAA/threads/t1', format: 'chat', attachments: [{ resource_name: 'spaces/AAA/messages/m1/attachments/a1', attachment_upload_token: 'tok-1' }] },
      expect: ['chat.spaces.get', 'chat.spaces.messages.create'],
    },
  ],
  chat_upload_attachment: [
    { args: { conversation_id: 'spaces/AAA', file_path: SMALL_FILE }, prepare: true, expect: ['chat.media.upload'] },
  ],
  chat_mark_read: [{ args: { conversation_ids: ['spaces/AAA', 'spaces/BBB'] }, expect: ['chat.users.spaces.updateSpaceReadState'] }],
  chat_mark_unread: [{ args: { conversation_id: 'spaces/AAA', last_read_time: '2026-10-29T08:00:00Z' }, expect: ['chat.users.spaces.updateSpaceReadState'] }],
  // 2.3.0: Google's get_notification_settings and update_notification_settings take a conversation id and two enums;
  // updateMask is built from what the call passes (Discovery, chat v1 spaceNotificationSetting.patch).
  chat_get_notification_settings: [{ args: { conversation_id: 'spaces/AAA' }, expect: ['chat.users.spaces.spaceNotificationSetting.get'] }],
  chat_update_notification_settings: [
    { args: { conversation_id: 'spaces/AAA', notification_setting: 'ALL', mute_setting: 'MUTED' }, expect: ['chat.users.spaces.spaceNotificationSetting.patch'], sends: { updateMask: 'notification_setting,mute_setting' } },
    { args: { conversation_id: 'spaces/AAA', mute_setting: 'UNMUTED' }, expect: ['chat.users.spaces.spaceNotificationSetting.patch'], sends: { updateMask: 'mute_setting' } },
  ],

  // gmeet (2.6.0)
  meet_find_conference: [
    {
      args: { space: 'abc-mnop-xyz', start_from: '2026-10-01T00:00:00Z', start_to: '2026-10-02T00:00:00Z', page_size: 5, page_token: 'p1' },
      expect: ['meet.conferenceRecords.list', 'meet.spaces.get', 'meet.conferenceRecords.participants.list'],
      sends: { filter: 'space.meeting_code = "abc-mnop-xyz" AND start_time >= "2026-10-01T00:00:00Z" AND start_time <= "2026-10-02T00:00:00Z"', pageSize: '5' },
      respond: (call) => {
        if (call.url.endsWith('/v2/conferenceRecords')) return { conferenceRecords: [{ name: 'conferenceRecords/cr1', space: 'spaces/AAA', startTime: '2026-10-01T09:00:00Z' }] };
        if (call.url.endsWith('/participants')) return { participants: [{ name: 'conferenceRecords/cr1/participants/p1', signedinUser: { displayName: 'Ana' } }] };
        return { meetingCode: 'abc-mnop-xyz', meetingUri: 'https://meet.google.com/abc-mnop-xyz' };
      },
    },
    // No participants: the record list and the space read only.
    { args: { include_participants: false }, expect: ['meet.conferenceRecords.list', 'meet.spaces.get'], respond: (call) => (call.url.endsWith('/v2/conferenceRecords') ? { conferenceRecords: [{ name: 'conferenceRecords/cr1', space: 'spaces/AAA' }] } : { meetingCode: 'abc-mnop-xyz' }) },
  ],
  meet_get_transcript: [
    {
      args: { conference: 'conferenceRecords/cr1', page_size: 5, page_token: 'p1', max_chars: 400 },
      expect: ['meet.conferenceRecords.transcripts.list', 'meet.conferenceRecords.participants.list', 'meet.conferenceRecords.transcripts.entries.list'],
      respond: (call) => {
        if (call.url.endsWith('/transcripts')) return { transcripts: [{ name: 'conferenceRecords/cr1/transcripts/t1', state: 'ENDED' }] };
        if (call.url.endsWith('/participants')) return { participants: [{ name: 'conferenceRecords/cr1/participants/p1', signedinUser: { displayName: 'Ana' } }] };
        return { transcriptEntries: [{ name: 'conferenceRecords/cr1/transcripts/t1/entries/e1', participant: 'conferenceRecords/cr1/participants/p1', startTime: '2026-10-01T09:05:00Z', text: 'Hello' }] };
      },
    },
    // A meeting code reads the newest conference of that space first.
    {
      args: { space: 'abc-mnop-xyz' },
      expect: ['meet.conferenceRecords.list', 'meet.conferenceRecords.transcripts.list', 'meet.conferenceRecords.participants.list', 'meet.conferenceRecords.transcripts.entries.list'],
      respond: (call) => {
        if (call.url.endsWith('/v2/conferenceRecords')) return { conferenceRecords: [{ name: 'conferenceRecords/cr1', space: 'spaces/AAA' }] };
        if (call.url.endsWith('/transcripts')) return { transcripts: [{ name: 'conferenceRecords/cr1/transcripts/t1' }] };
        if (call.url.endsWith('/participants')) return { participants: [] };
        return { transcriptEntries: [] };
      },
    },
  ],

  // gcontacts (1.13.0)
  contacts_search_directory: [
    { args: { query: 'ana' }, expect: ['people.people.searchDirectoryPeople'] },
    { args: { query: 'ana', sources: ['profile', 'contact'], fields: ['names', 'photos'], page_size: 50, page_token: 'p1' }, expect: ['people.people.searchDirectoryPeople'] },
  ],
  contacts_search: [{ args: { query: 'ana', fields: ['names', 'emailAddresses'], max_results: 5 }, expect: ['people.people.searchContacts'] }],
  // 2.8.0: every contact, paged, and the delete whose approval names the contact it read.
  contacts_list: [
    { args: {}, expect: ['people.people.connections.list'] },
    { args: { fields: ['photos'], page_size: 1000, page_token: 'p1', sort_order: 'FIRST_NAME_ASCENDING' }, expect: ['people.people.connections.list'] },
  ],
  contacts_delete: [{ args: { resource_name: 'people/c1' }, prepare: true, expect: ['people.people.get', 'people.people.deleteContact'] }],
  contacts_search_other: [{ args: { query: 'ana', max_results: 5 }, expect: ['people.otherContacts.search'] }],
  contacts_list_groups: [{ args: { page_size: 20, page_token: 'p1' }, expect: ['people.contactGroups.list'] }],
  profile_me: [{ args: {}, expect: ['oauth2.userinfo.get'] }],

  // gclassroom (1.14.0)
  classroom_list_courses: [
    { args: { states: ['ACTIVE', 'ARCHIVED'], role: 'teacher', page_size: 10, page_token: 'p1' }, expect: ['classroom.courses.list'] },
    { args: { role: 'student' }, expect: ['classroom.courses.list'] },
  ],
  classroom_get_course: [{ args: { course_id: '123' }, expect: ['classroom.courses.get'] }],
  classroom_list_topics: [{ args: { course_id: '123', page_size: 5, page_token: 'p1' }, expect: ['classroom.courses.topics.list'] }],
  classroom_list_coursework: [
    {
      args: { course_id: '123', include_drafts: true, include_submission_overview: true, page_size: 5 },
      expect: ['classroom.courses.courseWork.list', 'classroom.courses.courseWorkMaterials.list', 'classroom.courses.courseWork.studentSubmissions.list'],
      respond: (call) => (call.url.endsWith('/courseWork') ? { courseWork: [{ id: 'w1', workType: 'ASSIGNMENT' }] } : {}),
    },
  ],
  classroom_get_coursework: [{ args: { course_id: '123', coursework_ids: ['w1'] }, expect: ['classroom.courses.courseWork.get'] }],
  classroom_get_roster: [{ args: { course_id: '123', page_size: 20 }, expect: ['classroom.courses.teachers.list', 'classroom.courses.students.list'] }],
  classroom_list_announcements: [{ args: { course_id: '123', include_drafts: true, page_size: 5, page_token: 'p1' }, expect: ['classroom.courses.announcements.list'] }],
  classroom_get_announcements: [{ args: { course_id: '123', announcement_ids: ['a1', 'a2'] }, expect: ['classroom.courses.announcements.get'] }],
  classroom_list_submissions: [
    {
      args: { course_id: '123', coursework_id: 'w1', states: ['TURNED_IN'], late: true, page_size: 5, page_token: 'p1' },
      expect: ['classroom.courses.courseWork.get', 'classroom.courses.courseWork.studentSubmissions.list', 'classroom.courses.students.list'],
    },
    { args: { course_id: '123', coursework_id: 'w1', student_ids: ['s1'] }, expect: ['classroom.courses.courseWork.get', 'classroom.courses.courseWork.studentSubmissions.list', 'classroom.courses.students.list'] },
  ],
  classroom_get_rubric: [{ args: { course_id: '123', coursework_id: 'w1' }, expect: ['classroom.courses.courseWork.rubrics.list'] }],
  classroom_get_guardians: [{ args: { student_ids: ['s1'] }, expect: ['classroom.userProfiles.guardians.list'] }],
  classroom_create_topic: [{ args: { course_id: '123', name: 'Unit 1' }, expect: ['classroom.courses.topics.create'] }],
  classroom_create_announcement: [
    {
      args: { course_id: '123', text: 'Hello', links: ['https://example.com'], drive_file_ids: ['f1'], assignee_ids: ['s1'], scheduled_time: '2026-11-02T07:00:00Z' },
      expect: ['classroom.courses.announcements.create'],
    },
  ],
  classroom_create_rubric: [
    { args: { course_id: '123', coursework_id: 'w1', criteria: [{ title: 'Clarity', description: 'Clear', levels: [{ title: 'Poor', points: 0 }, { title: 'Good', description: 'd', points: 2 }] }] }, expect: ['classroom.courses.courseWork.rubrics.create'] },
  ],
  // 2.9.0: the two coursework writes, whose approvals read the course or the item first.
  classroom_create_coursework: [
    {
      args: {
        course_id: '123',
        title: 'Essay',
        work_type: 'MULTIPLE_CHOICE_QUESTION',
        quiz_choices: ['A', 'B'],
        description: 'Instructions',
        links: ['https://example.com/a'],
        drive_file_ids: ['f1'],
        topic_id: 't1',
        max_points: 10,
        due_date: '2026-11-06',
        due_time: '17:00',
        time_zone: 'Europe/Berlin',
        scheduled_time: '2026-11-02T07:00:00Z',
        assignee_ids: ['s1'],
        submission_modification_mode: 'MODIFIED',
      },
      prepare: true,
      expect: ['classroom.courses.get', 'classroom.courses.courseWork.create'],
    },
  ],
  classroom_update_coursework: [
    {
      args: { course_id: '123', coursework_id: 'w1', title: 'New', max_points: 5, due_date: '2026-11-06', due_time: '17:00', state: 'DRAFT', submission_modification_mode: 'MODIFIED', assignee_ids: ['s1'] },
      prepare: true,
      expect: ['classroom.courses.courseWork.get', 'classroom.courses.courseWork.patch', 'classroom.courses.courseWork.modifyAssignees'],
    },
    // clear: the fields go into the mask alone.
    { args: { course_id: '123', coursework_id: 'w1', clear: ['description', 'topic', 'due', 'scheduled_time'] }, prepare: true, expect: ['classroom.courses.courseWork.get', 'classroom.courses.courseWork.patch'] },
  ],

  // ganalytics (1.17.0)
  ga_run_report: [
    {
      args: {
        property_id: '123',
        date_ranges: [{ start_date: '30daysAgo', end_date: 'yesterday', name: 'last30' }],
        dimensions: ['country'],
        metrics: ['activeUsers'],
        dimension_filter: { filter: { fieldName: 'country', stringFilter: { value: 'France', matchType: 'EXACT' } } },
        metric_filter: { filter: { fieldName: 'activeUsers', numericFilter: { operation: 'GREATER_THAN', value: { int64Value: '10' } } } },
        order_bys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 10,
        offset: 10,
        currency_code: 'EUR',
        return_property_quota: true,
      },
      expect: ['analyticsdata.properties.runReport'],
    },
    // The conversions report: Data API v1alpha.
    {
      args: { property_id: '123', date_ranges: [{ start_date: 'today', end_date: 'today' }], metrics: ['conversions'], conversion_spec: { conversion_actions: ['conversionActions/1'], attribution_model: 'DATA_DRIVEN' } },
      expect: ['analyticsdata.properties.runReport'],
    },
  ],
  ga_run_realtime_report: [{ args: { property_id: '123', dimensions: ['country'], metrics: ['activeUsers'], order_bys: [{ dimension: { dimensionName: 'country' } }], limit: 5, return_property_quota: true }, expect: ['analyticsdata.properties.runRealtimeReport'] }],
  ga_run_funnel_report: [
    {
      args: {
        property_id: '123',
        steps: [
          { name: 'View', event_name: 'page_view' },
          { name: 'Buy', filter_expression: { funnelEventFilter: { eventName: 'purchase' } }, is_directly_followed_by: false, within_duration_from_prior_step: '600s' },
        ],
        date_ranges: [{ start_date: '28daysAgo', end_date: 'yesterday' }],
        open_funnel: true,
        breakdown_dimension: 'deviceCategory',
        breakdown_limit: 3,
        next_action_dimension: 'eventName',
        next_action_limit: 2,
        trended: false,
        limit: 100,
        return_property_quota: true,
      },
      expect: ['analyticsdata.properties.runFunnelReport'],
    },
  ],
  ga_annotations_list: [{ args: { property_id: '123', filter: 'title:Sale', page_size: 20, page_token: 'p1' }, expect: ['analyticsadmin.properties.reportingDataAnnotations.list'] }],
  // 2.17.0: one read of the property's field catalogue, filtered and paged here.
  ga_get_metadata: [
    { args: { property_id: 123456789 }, expect: ['analyticsdata.properties.getMetadata'] },
    { args: { property_id: 'properties/123456789', custom_only: false, search: 'session', category: 'Session', limit: 5, offset: 10 }, expect: ['analyticsdata.properties.getMetadata'] },
  ],
  ga_annotation_create: [
    { args: { property_id: '123', title: 'Launch', start_date: '2026-10-01', description: 'New site', color: 'BLUE' }, expect: ['analyticsadmin.properties.reportingDataAnnotations.create'] },
    { args: { property_id: '123', title: 'Sale', start_date: '2026-10-05', end_date: '2026-10-09' }, expect: ['analyticsadmin.properties.reportingDataAnnotations.create'] },
  ],
  ga_custom_dimension_create: [
    { args: { property_id: '123', parameter_name: 'plan_tier', display_name: 'Plan Tier', scope: 'USER', description: 'Subscription tier', disallow_ads_personalization: true }, expect: ['analyticsadmin.properties.customDimensions.create'] },
  ],
  ga_key_event_create: [
    { args: { property_id: '123', event_name: 'purchase', counting_method: 'ONCE_PER_SESSION', default_value: { numeric_value: 25, currency_code: 'USD' } }, expect: ['analyticsadmin.properties.keyEvents.create'] },
  ],

  // gfirebase (1.20.0)
  firestore_get_document: [
    { args: { project_id: 'my-app-1234', document_path: 'users/alice', field_paths: ['name', 'address.city'], read_time: '2026-10-30T00:00:00Z' }, expect: ['firestore.projects.databases.documents.get'] },
    // A deeper path (users/alice/orders/o1) is a get as well, but its URL also fits documents.list's template
    // (v1/{+parent}/{collectionId}), which has more fixed text, so the checker would name list; a two-part path is used.
    { args: { project_id: 'my-app-1234', database: 'orders-db', document_path: 'users/bob' }, expect: ['firestore.projects.databases.documents.get'] },
  ],
  firestore_list_documents: [
    {
      args: { project_id: 'my-app-1234', collection_path: 'users', page_size: 10, page_token: 'p1', order_by: 'name desc', field_paths: ['name'], show_missing: true },
      expect: ['firestore.projects.databases.documents.list'],
    },
    { args: { project_id: 'my-app-1234', collection_path: 'users/alice/orders' }, expect: ['firestore.projects.databases.documents.list'] },
  ],
  firestore_query_collection: [
    {
      args: {
        project_id: 'my-app-1234',
        collection_path: 'users',
        filters: [
          { field: 'status', op: 'EQUAL', value: 'active' },
          { field: 'age', op: 'GREATER_THAN_OR_EQUAL', value: 18 },
          { field: 'tags', op: 'ARRAY_CONTAINS_ANY', value: ['a', 'b'] },
          { field: 'deletedAt', op: 'IS_NULL' },
          { field: 'createdAt', op: 'LESS_THAN', value: { timestampValue: '2026-10-30T00:00:00Z' } },
        ],
        order_by: [{ field: 'age', direction: 'DESCENDING' }],
        limit: 5,
      },
      expect: ['firestore.projects.databases.documents.runQuery'],
      respond: () => [{ document: { name: 'projects/my-app-1234/databases/(default)/documents/users/alice', fields: {} } }],
    },
    { args: { project_id: 'my-app-1234', collection_path: 'users/alice/orders', all_descendants: true }, expect: ['firestore.projects.databases.documents.runQuery'], respond: () => [] },
    // 1.29.0: the default limit and an offset (StructuredQuery.offset).
    { args: { project_id: 'my-app-1234', collection_path: 'users', offset: 10 }, expect: ['firestore.projects.databases.documents.runQuery'], respond: () => [] },
  ],
  remoteconfig_get_template: [
    { args: { project_id: 'my-app-1234' }, expect: ['firebaseremoteconfig.projects.getRemoteConfig'] },
    { args: { project_id: 'my-app-1234', version_number: 7 }, expect: ['firebaseremoteconfig.projects.getRemoteConfig'] },
  ],
  auth_get_users: [
    { args: { project_id: 'my-app-1234', uids: ['u1'], emails: ['a@example.com'], phone_numbers: ['+15555550100'] }, expect: ['identitytoolkit.projects.accounts.lookup'] },
    { args: { project_id: 'my-app-1234', limit: 20 }, expect: ['identitytoolkit.projects.accounts.query'] },
    { args: { project_id: 'my-app-1234', offset: 100 }, expect: ['identitytoolkit.projects.accounts.query'] },
  ],
  // 2.11.0: the SDK config of an app, decoded. The three platforms are three getConfig methods.
  firebase_get_sdk_config: [
    { args: { project_id: 'my-app-1234', app_id: '1:1234567890:android:9a1b2c3d' }, expect: ['firebase.projects.androidApps.getConfig'], respond: () => ({ configFilename: 'google-services.json', configFileContents: '' }) },
    { args: { project_id: 'my-app-1234', app_id: '1:1234567890:ios:aa11bb22' }, expect: ['firebase.projects.iosApps.getConfig'], respond: () => ({}) },
    { args: { project_id: 'my-app-1234', app_id: '1:1234567890:web:cc33dd44' }, expect: ['firebase.projects.webApps.getConfig'], respond: () => ({ projectId: 'my-app-1234' }) },
    // With no app id the app list picks one first.
    {
      args: { project_id: 'my-app-1234', platform: 'ios' },
      expect: ['firebase.projects.iosApps.list', 'firebase.projects.iosApps.getConfig'],
      respond: (call) => (call.url.endsWith('/iosApps') ? { apps: [{ appId: '1:1234567890:ios:aa11bb22' }] } : {}),
    },
  ],

  // gai (1.21.0)
  vertex_generate_content: [
    {
      args: {
        project_id: 'my-project-123',
        model: 'gemini-2.5-flash',
        prompt: 'Hello',
        system_instruction: 'Be brief.',
        generation_config: { temperature: 0.2, maxOutputTokens: 256 },
        safety_settings: [{ category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' }],
        tools: [{ functionDeclarations: [{ name: 'lookup', description: 'Look up a word.' }] }],
        tool_config: { functionCallingConfig: { mode: 'AUTO' } },
        labels: { team: 'search' },
      },
      expect: ['aiplatform.projects.locations.publishers.models.generateContent'],
    },
    // A region's own host, and a model deployed to an endpoint.
    {
      args: { project_id: 'my-project-123', region: 'us-central1', model: 'endpoints/1234567890', contents: [{ role: 'user', parts: [{ text: 'Hi' }] }], cached_content: 'projects/my-project-123/locations/us-central1/cachedContents/c1' },
      expect: ['aiplatform.projects.locations.endpoints.generateContent'],
    },
    {
      args: {
        project_id: 'my-project-123',
        model: 'gemini-2.5-flash',
        prompt: 'Screen this',
        model_armor_config: {
          promptTemplateName: 'projects/my-project-123/locations/global/templates/prompt-t',
          responseTemplateName: 'projects/my-project-123/locations/global/templates/response-t',
        },
      },
      expect: ['aiplatform.projects.locations.publishers.models.generateContent'],
    },
  ],
  vertex_count_tokens: [
    { args: { project_id: 'my-project-123', region: 'europe-west4', model: 'publishers/google/models/gemini-2.5-pro', prompt: 'Hello', system_instruction: 'Be brief.', generation_config: { temperature: 0 } }, expect: ['aiplatform.projects.locations.publishers.models.countTokens'] },
    { args: { project_id: 'my-project-123', model: 'endpoints/1234567890', contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] }, expect: ['aiplatform.projects.locations.endpoints.countTokens'] },
    { args: { project_id: 'my-project-123', region: 'us-central1', model: 'publishers/google/models/gemini-2.5-pro', prompt: 'Hello', instances: [{ prompt: 'Hello' }] }, expect: ['aiplatform.projects.locations.publishers.models.countTokens'] },
    { args: { project_id: 'my-project-123', model: 'endpoints/1234567890', instances: [{ prompt: 'Hi' }] }, expect: ['aiplatform.projects.locations.endpoints.countTokens'] },
  ],
  vertex_embed_content: [
    {
      args: { project_id: 'my-project-123', region: 'us-central1', model: 'gemini-embedding-001', text: 'A sentence.', task_type: 'RETRIEVAL_DOCUMENT', title: 'Doc', output_dimensionality: 256, auto_truncate: false },
      expect: ['aiplatform.projects.locations.publishers.models.embedContent'],
    },
    {
      args: {
        project_id: 'my-project-123',
        region: 'us-central1',
        model: 'publishers/google/models/multimodalembedding',
        content: { parts: [{ fileData: { mimeType: 'video/mp4', fileUri: 'gs://bucket/clip.mp4' } }] },
        document_ocr: false,
        audio_track_extraction: true,
      },
      expect: ['aiplatform.projects.locations.publishers.models.embedContent'],
    },
  ],

  // gmaps (1.22.0), with the API key
  maps_compute_routes: [
    {
      args: {
        origin: 'Brandenburger Tor, Berlin',
        destination: { latitude: 52.5251, longitude: 13.3694 },
        intermediates: [{ place_id: 'ChIJ2V-Mo_l1nkcRfZixfUq4DAE' }],
        travel_mode: 'DRIVE',
        routing_preference: 'TRAFFIC_AWARE',
        departure_time: '2026-11-02T08:00:00+01:00',
        compute_alternative_routes: false,
        include_polyline: true,
        language_code: 'de-DE',
        region_code: 'de',
        units: 'METRIC',
      },
      expect: ['routes.computeRoutes'],
    },
    { args: { origin: 'A', destination: 'B', intermediates: ['C'], pass_through_intermediates: true, travel_mode: 'TRANSIT', arrival_time: '2026-11-02T09:00:00Z', field_mask: ['routes.duration'] }, expect: ['routes.computeRoutes'] },
  ],
  maps_lookup_weather: [
    { args: { latitude: 48.85, longitude: 2.35, units_system: 'IMPERIAL', language_code: 'fr' }, expect: ['weather.currentConditions.lookup'] },
    { args: { latitude: 48.85, longitude: 2.35, forecast: 'hourly', hours: 12, page_size: 6, page_token: 'p1' }, expect: ['weather.forecast.hours.lookup'] },
    { args: { latitude: 48.85, longitude: 2.35, forecast: 'daily', days: 3, page_size: 3 }, expect: ['weather.forecast.days.lookup'] },
  ],
  maps_weather_history: [
    { args: { latitude: 48.85, longitude: 2.35, hours: 12, units_system: 'METRIC', language_code: 'en', page_size: 10, page_token: 'p1' }, expect: ['weather.history.hours.lookup'] },
  ],
  maps_weather_alerts: [
    { args: { latitude: 48.85, longitude: 2.35, language_code: 'en', page_size: 5, page_token: 'p1' }, expect: ['weather.publicAlerts.lookup'] },
  ],
  maps_weather_minutes: [
    { args: { latitude: 48.85, longitude: 2.35, units_system: 'METRIC', page_size: 20, page_token: 'p1' }, expect: ['weather.forecast.minutes.lookup'] },
  ],
  maps_weather_tile: [
    { args: { map_type: 'PRECIPITATION', zoom: 5, x: 16, y: 11 }, expect: ['weather.mapTypes.mapTiles.lookupMapTile'] },
  ],

  // gsearch (2.13.0 / OD13d), with the API key
  psi_run: [
    { args: { url: 'https://example.com/' }, expect: ['pagespeedonline.pagespeedapi.runpagespeed'], sends: { url: 'https://example.com/', category: 'performance' } },
    { args: { url: 'https://example.com/', strategy: 'mobile', categories: ['performance', 'seo', 'accessibility', 'best-practices'], locale: 'fr', include_raw: true }, expect: ['pagespeedonline.pagespeedapi.runpagespeed'] },
  ],
  crux_record: [
    { args: { url: 'https://example.com/' }, expect: ['chromeuxreport.records.queryRecord'], assertBody: (body) => assert.deepEqual(body, { url: 'https://example.com/' }) },
    {
      args: { origin: 'https://example.com', metrics: ['largest_contentful_paint', 'experimental_interaction_to_next_paint'], formFactor: 'PHONE' },
      expect: ['chromeuxreport.records.queryRecord'],
      assertBody: (body) => assert.deepEqual(body, { origin: 'https://example.com', metrics: ['largest_contentful_paint', 'experimental_interaction_to_next_paint'], formFactor: 'PHONE' }),
    },
  ],
  crux_history: [
    { args: { url: 'https://example.com/', collectionPeriodCount: 12 }, expect: ['chromeuxreport.records.queryHistoryRecord'], assertBody: (body) => assert.deepEqual(body, { url: 'https://example.com/', collectionPeriodCount: 12 }) },
  ],

  // gtm (2.14.0)
  gtm_publish_version: [
    {
      args: { container: 'accounts/1/containers/2', version: '7' },
      // The reads the approval needs (container, version, live), then the publish itself.
      expect: ['tagmanager.accounts.containers.get', 'tagmanager.accounts.containers.versions.get', 'tagmanager.accounts.containers.versions.live', 'tagmanager.accounts.containers.versions.publish'],
      prepare: true,
      respond: (call) =>
        call.url.endsWith('/versions:live')
          ? { containerVersionId: '6', tag: [{ tagId: '1', name: 'Live only', type: 'gaawe' }], trigger: [], variable: [] }
          : call.url.endsWith('/versions/7')
            ? { containerVersionId: '7', fingerprint: 'fp-7', tag: [{ tagId: '1', name: 'Changed', type: 'gaawe' }, { tagId: '2', name: 'New', type: 'html' }], trigger: [], variable: [] }
            : call.url.endsWith('/containers/2')
              ? { name: 'Shop', publicId: 'GTM-ABCDEF', path: 'accounts/1/containers/2' }
              : { containerVersionId: '7', name: 'Release 7', path: 'accounts/1/containers/2/versions/7' },
    },
    { args: { container: 'accounts/1/containers/2', version: 'accounts/1/containers/2/versions/9', fingerprint: 'given' }, expect: ['tagmanager.accounts.containers.get', 'tagmanager.accounts.containers.versions.get', 'tagmanager.accounts.containers.versions.live', 'tagmanager.accounts.containers.versions.publish'] },
  ],

  // gplay (1.24.0), with the service account key
  androidmgmt_list_enterprises: [{ args: { project_id: 'my-emm-project', view: 'BASIC', page_size: 10, page_token: 'p1' }, expect: ['androidmanagement.enterprises.list'] }],
  androidmgmt_get_enterprise: [{ args: { enterprise: 'LC0123abcd' }, expect: ['androidmanagement.enterprises.get'] }],
  androidmgmt_get_application: [{ args: { enterprise: 'enterprises/LC0123abcd', package_name: 'com.google.android.gm', language_code: 'de' }, expect: ['androidmanagement.enterprises.applications.get'] }],
  androidmgmt_list_devices: [{ args: { enterprise: 'LC0123abcd', page_size: 5, page_token: 'p1' }, expect: ['androidmanagement.enterprises.devices.list'] }],
  androidmgmt_get_device: [
    { args: { enterprise: 'LC0123abcd', device: '3a1b' }, expect: ['androidmanagement.enterprises.devices.get'] },
    { args: { device: 'enterprises/LC0123abcd/devices/3a1b' }, expect: ['androidmanagement.enterprises.devices.get'] },
  ],
  androidmgmt_list_policies: [{ args: { enterprise: 'LC0123abcd', page_size: 5 }, expect: ['androidmanagement.enterprises.policies.list'] }],
  androidmgmt_get_policy: [{ args: { enterprise: 'LC0123abcd', policy: 'default' }, expect: ['androidmanagement.enterprises.policies.get'] }],
  androidmgmt_list_web_apps: [{ args: { enterprise: 'LC0123abcd', page_token: 'p1' }, expect: ['androidmanagement.enterprises.webApps.list'] }],
  androidmgmt_get_web_app: [{ args: { enterprise: 'LC0123abcd', web_app: 'w1' }, expect: ['androidmanagement.enterprises.webApps.get'] }],
  // 2.12.0: the build upload, which the per-method tools leave out (a media upload).
  androidpub_upload_bundle: [
    {
      args: { package_name: 'com.example.app', bundle_path: AAB_FILE, edit_id: 'edit-1', track: 'beta', release_name: '1.4.0' },
      expect: ['androidpublisher.edits.tracks.get', 'androidpublisher.edits.bundles.upload', 'androidpublisher.edits.tracks.update'],
      respond: (call) => {
        if (call.method === 'GET') return { track: 'beta', releases: [{ versionCodes: ['41'], status: 'completed' }] };
        if (call.url.includes('/upload/')) return { versionCode: 42 };
        return {};
      },
    },
    // A new edit, and the commit at the end.
    {
      args: { package_name: 'com.example.app', bundle_path: AAB_FILE, track: 'production', release_status: 'inProgress', user_fraction: 0.2, commit: true },
      expect: ['androidpublisher.edits.insert', 'androidpublisher.edits.bundles.upload', 'androidpublisher.edits.tracks.get', 'androidpublisher.edits.tracks.update', 'androidpublisher.edits.commit'],
      respond: (call) => {
        if (call.method === 'POST' && call.url.endsWith('/edits')) return { id: 'edit-2' };
        if (call.url.includes('/upload/')) return { versionCode: 43 };
        return {};
      },
    },
  ],

  // OD13g: the four read-only My Business API v4 tools of gbusiness.
  mbreviews_list: [
    {
      args: { parent: 'accounts/123/locations/456' },
      expect: ['mybusiness.accounts.locations.reviews.list'],
      assertQuery: (q) => assert.deepEqual(q, {}, 'only the documented query parameters are sent when given'),
    },
    {
      args: { parent: 'accounts/123/locations/456', page_size: 50, page_token: 'p1', order_by: 'rating desc' },
      expect: ['mybusiness.accounts.locations.reviews.list'],
      sends: { pageSize: '50', pageToken: 'p1', orderBy: 'rating desc' },
    },
  ],
  mbreviews_get: [
    {
      args: { name: 'accounts/123/locations/456/reviews/789' },
      expect: ['mybusiness.accounts.locations.reviews.get'],
      assertQuery: (q) => assert.deepEqual(q, {}, 'the get tool sends only the name path parameter'),
    },
  ],
  mblocalposts_list: [
    {
      args: { parent: 'accounts/123/locations/456' },
      expect: ['mybusiness.accounts.locations.localPosts.list'],
      assertQuery: (q) => assert.deepEqual(q, {}, 'only the documented query parameters are sent when given'),
    },
    {
      args: { parent: 'accounts/123/locations/456', page_size: 100, page_token: 'p2' },
      expect: ['mybusiness.accounts.locations.localPosts.list'],
      sends: { pageSize: '100', pageToken: 'p2' },
    },
  ],
  mblocalposts_get: [
    {
      args: { name: 'accounts/123/locations/456/localPosts/789' },
      expect: ['mybusiness.accounts.locations.localPosts.get'],
      assertQuery: (q) => assert.deepEqual(q, {}, 'the get tool sends only the name path parameter'),
    },
  ],

  // Q038: curated gapps project content reader with file_name, include_source=false, and offset/max_chars paging.
  appsscript_get_content: [
    {
      args: { script_id: 'script-123' },
      expect: ['script.projects.getContent'],
      respond: () => ({ scriptId: 'script-123', files: [{ name: 'Code', type: 'SERVER_JS', source: 'function hi() {}' }] }),
    },
    {
      args: { script_id: 'script-123', version_number: 3, file_name: 'Code', offset: 0, max_chars: 10 },
      expect: ['script.projects.getContent'],
      sends: { versionNumber: '3' },
      respond: () => ({ scriptId: 'script-123', files: [{ name: 'Code', type: 'SERVER_JS', source: 'function hi() {}' }] }),
    },
  ],

  // Step 4 (gtasks & gyoutube curated modules):
  tasks_list_all: [
    { args: {}, expect: ['tasks.tasklists.list', 'tasks.tasks.list'], respond: () => ({ items: [{ id: 'list-1', title: 'Main' }] }) },
    { args: { tasklist_id: 'list-1', include_completed: true }, expect: ['tasks.tasks.list'] },
  ],
  tasks_complete: [{ args: { task_id: 't1', tasklist_id: 'list-1' }, prepare: true, expect: ['tasks.tasks.get', 'tasks.tasks.patch'] }],
  keep_list_notes: [{ args: { page_size: 10 }, expect: ['keep.notes.list'] }],
  youtube_search_videos: [{ args: { query: 'typescript mcp', max_results: 5 }, expect: ['youtube.search.list'] }],
  youtube_get_video: [{ args: { video_ids: ['vid1', 'vid2'] }, expect: ['youtube.videos.list'] }],
  youtube_upload_video: [{ args: { video_path: VIDEO_FILE, title: 'Demo Clip', privacy_status: 'private' }, prepare: true, expect: ['youtube.videos.insert'] }],
  youtube_set_thumbnail: [{ args: { video_id: 'vid1', image_path: THUMB_FILE }, prepare: true, expect: ['youtube.thumbnails.set'] }],
};

/** Tools that cannot run here, with the reason. Counted. */
const SKIPPED = {};

/** Real mismatches found in a curated tool: skipped with the defect named, until the tool is fixed in its own change. */
const KNOWN_DEFECTS = {};

test('every curated tool has a contract row, a skip reason or a known defect, and nothing else is listed', () => {
  const listed = new Set([...Object.keys(CASES), ...Object.keys(SKIPPED), ...Object.keys(KNOWN_DEFECTS)]);
  assert.deepEqual([...tools.keys()].filter((name) => !listed.has(name)), [], 'curated tools without a row');
  assert.deepEqual([...listed].filter((name) => !tools.has(name)), [], 'rows for tools that do not exist');
  assert.equal(tools.size, 215, 'the curated tool count; update the table when it changes');
});

for (const [name, cases] of Object.entries(CASES)) {
  test(`contract: ${name}`, { skip: KNOWN_DEFECTS[name] ?? SKIPPED[name] ?? false }, async () => {
    const tool = tools.get(name);
    for (const c of cases) {
      calls = [];
      respond = c.respond ?? generic;
      if (c.preview && tool.preview) await tool.preview(c.args);
      if (c.prepare && tool.prepare) await tool.prepare(c.args, ctx);
      await tool.handler(c.args, ctx);
      assert.ok(calls.length > 0, `${name}: the handler sent a request`);
      const seen = [];
      for (const call of calls) {
        const { id, problems } = problemsOf(call);
        assert.deepEqual(problems, [], `${name}: ${call.method} ${call.url}`);
        if (!seen.includes(id)) seen.push(id);
      }
      assert.deepEqual(seen, c.expect, `${name}: the Discovery methods it calls`);
      // A row may pin query values Google's text spells out (sends): each is checked on the first request.
      for (const [key, value] of Object.entries(c.sends ?? {})) assert.equal(calls[0].query[key], value, `${name}: ${key}`);
      c.assertQuery?.(calls[0].query);
      c.assertBody?.(calls[0].body);
    }
  });
}
