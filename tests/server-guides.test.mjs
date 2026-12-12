// Universal MCP Resources & Prompts tests across bundled servers (Step 1: Upgrade-1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

async function inspectServer(plugin) {
  const dir = mkdtempSync(join(tmpdir(), `gsm-guides-${plugin}-`));
  const client = new Client({ name: 'test', version: '0.0.1' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(REPO, 'plugins', plugin, 'servers', `${plugin}.mjs`)],
    env: { ...process.env, GSM_TOKEN_DIR: dir, GSM_TOOLSET: 'google', GOOGLE_APPLICATION_CREDENTIALS: '' },
    stderr: 'pipe',
  });
  await client.connect(transport);
  try {
    const resources = await client.listResources();
    const prompts = await client.listPrompts();
    const guide = await client.readResource({ uri: `resource://${plugin}/guide` });
    const index = await client.readResource({ uri: `resource://${plugin}/tools-index` });
    const quick = await client.getPrompt({ name: `${plugin}_quickstart`, arguments: { goal: 'Check health and summarize latest items' } });
    return { resources, prompts, guide, index, quick };
  } finally {
    await transport.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('built MCP servers expose guide + tools-index resources and quickstart + task workflow prompts', async () => {
  for (const plugin of ['gmail', 'gcloud', 'gsearch']) {
    const out = await inspectServer(plugin);
    const uris = out.resources.resources.map((r) => r.uri);
    assert.ok(uris.includes(`resource://${plugin}/guide`), `${plugin}: missing guide resource`);
    assert.ok(uris.includes(`resource://${plugin}/tools-index`), `${plugin}: missing tools-index resource`);
    assert.equal(out.guide.contents[0].mimeType, 'text/markdown');
    assert.ok(out.guide.contents[0].text.length > 100);
    assert.equal(out.index.contents[0].mimeType, 'application/json');
    const parsedIndex = JSON.parse(out.index.contents[0].text);
    assert.equal(parsedIndex.server, plugin);
    assert.equal(parsedIndex.toolset, 'google');
    assert.ok(Array.isArray(parsedIndex.tools) && parsedIndex.tools.length > 0);

    const promptNames = out.prompts.prompts.map((p) => p.name);
    assert.ok(promptNames.includes(`${plugin}_quickstart`), `${plugin}: missing quickstart prompt`);
    assert.ok(promptNames.length >= 3, `${plugin}: expected skill workflow prompts too`);
    assert.match(out.quick.messages[0].content.text, /Check health and summarize latest items/);
  }
});
