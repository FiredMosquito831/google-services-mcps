/**
 * Universal MCP Resources and Prompts mounted by every server (via runServer in core/tools.ts).
 *
 * - `resource://<server>/guide`: concise markdown quickstart & workflow steps (from skills/<id>/SKILL.md when present).
 * - `resource://<server>/tools-index`: JSON inventory of active tools (scoped to the active toolset, including kind & scopes).
 * - `<server>_quickstart` + per-flow workflow prompts parsed from SKILL.md `## Common tasks`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { PromptDef, ResourceDef, ToolDef } from './tools.js';
import type { ToolsetSelection } from './toolset.js';

interface SkillFlow {
  title: string;
  body: string;
}

/** Locates the plugin's SKILL.md whether running from dist/, plugins/<id>/servers/, or the repo root. */
export function findSkillFile(serverName: string, moduleUrl: string): string | undefined {
  let dir = dirname(fileURLToPath(moduleUrl));
  for (let i = 0; i < 6; i += 1) {
    for (const candidate of [
      join(dir, 'skills', serverName, 'SKILL.md'),
      join(dir, 'plugins', serverName, 'skills', serverName, 'SKILL.md'),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Strips YAML frontmatter from SKILL.md and extracts `### N. Title` workflow blocks under `## Common tasks`. */
export function parseSkillFlows(markdown: string): SkillFlow[] {
  const lines = markdown.replace(/\r/g, '').split('\n');
  let i = 0;
  if (lines[0] === '---') {
    i = lines.indexOf('---', 1);
    i = i === -1 ? 0 : i + 1;
  }
  const flows: SkillFlow[] = [];
  let inTasks = false;
  let currentTitle: string | undefined;
  let currentLines: string[] = [];
  const flush = () => {
    if (currentTitle && currentLines.join('\n').trim()) {
      flows.push({ title: currentTitle, body: currentLines.join('\n').trim() });
    }
    currentTitle = undefined;
    currentLines = [];
  };
  for (; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.startsWith('## ')) {
      flush();
      inTasks = line.trim() === '## Common tasks';
      continue;
    }
    if (!inTasks) continue;
    const h3 = /^###\s+(?:\d+\.\s+)?(.+?)\s*$/.exec(line);
    if (h3) {
      flush();
      currentTitle = h3[1]!;
      continue;
    }
    if (currentTitle) currentLines.push(line);
  }
  flush();
  return flows;
}

function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/** Builds the universal read-only MCP resources for one server. */
export function guideResources(opts: {
  server: string;
  description: string;
  moduleUrl: string;
  defined: readonly ToolDef[];
  selection: ToolsetSelection<ToolDef>;
}): ResourceDef[] {
  const { server, description, moduleUrl, defined, selection } = opts;
  const skillFile = findSkillFile(server, moduleUrl);

  return [
    {
      name: `${server}_guide`,
      uri: `resource://${server}/guide`,
      title: `${server}: Server Guide & Workflows`,
      description: `Quickstart workflows, tool preferences, authentication notes, and safety rules for ${server}.`,
      mimeType: 'text/markdown',
      read: () => {
        if (skillFile) {
          return readFileSync(skillFile, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
        }
        const top = defined.slice(0, 20).map((t) => `- \`${t.name}\` (${t.kind}): ${t.title ?? t.description.slice(0, 100)}`);
        return [
          `# ${server}`,
          '',
          description || `Google ${server} MCP server.`,
          '',
          `Active toolset: \`${selection.effective}\` (${defined.length} defined tools).`,
          '',
          '## Top tools',
          ...top,
        ].join('\n');
      },
    },
    {
      name: `${server}_tools_index`,
      uri: `resource://${server}/tools-index`,
      title: `${server}: Active Tool Inventory`,
      description: `JSON index of all ${defined.length} tools in ${server}'s active toolset (${selection.effective}), including safety kinds and scopes.`,
      mimeType: 'application/json',
      read: () =>
        JSON.stringify(
          {
            server,
            toolset: selection.effective,
            count: defined.length,
            tools: defined.map((t) => ({
              name: t.name,
              kind: t.kind,
              ...(t.origin ? { origin: t.origin } : {}),
              ...(t.methodId ? { methodId: t.methodId } : {}),
              title: t.title ?? t.name,
              scopes: t.scopes ?? [],
            })),
          },
          null,
          2,
        ),
    },
  ];
}

/** Builds universal workflow MCP prompts for one server from SKILL.md tasks plus a quickstart prompt. */
export function guidePrompts(opts: {
  server: string;
  description: string;
  moduleUrl: string;
  defined: readonly ToolDef[];
}): PromptDef[] {
  const { server, description, moduleUrl, defined } = opts;
  const skillFile = findSkillFile(server, moduleUrl);
  const flows = skillFile ? parseSkillFlows(readFileSync(skillFile, 'utf8')) : [];
  const curatedNames = defined.filter((t) => t.origin === 'curated').map((t) => t.name);

  const prompts: PromptDef[] = [
    {
      name: `${server}_quickstart`,
      title: `${server}: Quickstart & Workflow`,
      description: `Verify ${server} auth/health and accomplish a goal using the best task-shaped tools.`,
      argsSchema: {
        goal: z.string().optional().describe('What you want to inspect or accomplish (optional).'),
      },
      messages: ({ goal }) =>
        [
          `You are working with the "${server}" Google MCP server (${description}).`,
          `1. If tools are missing or auth is uncertain, call \`health\` (or \`auth_status\`) first; pass \`account\` explicitly when using multiple signed-in accounts.`,
          curatedNames.length
            ? `2. Prefer high-level curated tools first (${curatedNames.slice(0, 12).join(', ')}${curatedNames.length > 12 ? ', ...' : ''}) before falling back to raw per-method or \`api_call\` tools.`
            : `2. Check \`resource://${server}/guide\` and \`resource://${server}/tools-index\` for the exact tool names and required scopes.`,
          `3. Reads never ask. Respect write/destructive confirmation prompts and inspect previews carefully before approving.`,
          goal?.trim() ? `\nUser goal: ${goal.trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
    },
  ];

  const seen = new Set(prompts.map((p) => p.name));
  for (const flow of flows) {
    const name = `${server}_${slugOf(flow.title)}`;
    if (!name || seen.has(name)) continue;
    seen.add(name);
    prompts.push({
      name,
      title: `${server}: ${flow.title}`,
      description: `Guided "${flow.title}" workflow on ${server}.`,
      argsSchema: {
        context: z.string().optional().describe('IDs, filters, or parameters for this task (optional).'),
      },
      messages: ({ context }) =>
        [
          `Execute the "${flow.title}" workflow on the "${server}" MCP server:`,
          '',
          flow.body,
          context?.trim() ? `\nContext / parameters: ${context.trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
    });
  }

  return prompts;
}
