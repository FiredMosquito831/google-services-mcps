// PR-1 tests: multi-account union registration, OAuth pre-call scope guard before prepare/describeTarget/gate,
// account_set_default tool refresh, accounts_list/auth_status/health per-account scope visibility,
// gateway scopeRefusal multi-account hints, all 34 skipped mediaUpload hints, and api_methods zero-hit guidance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = (rel) => pathToFileURL(join(REPO, 'dist', rel)).href;

const { loadConfig } = await import(DIST('core/config.js'));
const { saveAccount } = await import(DIST('core/accounts.js'));
const { runServer } = await import(DIST('core/tools.js'));
const { loadRegistry } = await import(DIST('core/registry.js'));
const { discoveryToolsFor, generateDiscoveryTools, loadToolKinds, resolveDataDir } = await import(DIST('core/discovery/tools.js'));
const gw = await import(DIST('core/gateway.js'));
const { resolveScopes } = await import(DIST('core/scopes.js'));

const GMAIL_READONLY = 'https://www.googleapis.com/auth/gmail.readonly';
const GMAIL_MODIFY = 'https://www.googleapis.com/auth/gmail.modify';
const GMAIL_SETTINGS = 'https://www.googleapis.com/auth/gmail.settings.basic';
const POSTMASTER_RO = 'https://www.googleapis.com/auth/postmaster.readonly';
const POSTMASTER_TRAFFIC = 'https://www.googleapis.com/auth/postmaster.traffic.readonly';
const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';

function tempDir(prefix = 'gsm-ma-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  writeFileSync(join(dir, 'client_secret.json'), JSON.stringify({ installed: { client_id: 'cid', client_secret: 'csec' } }));
  return dir;
}

async function withMcpServer(serverFile, envOverrides, fn) {
  const env = { ...process.env, GSM_NO_BROWSER: '1', ...envOverrides };
  delete env.GSM_API_KEY;
  const child = spawn(process.execPath, [serverFile], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && waiting.has(msg.id)) {
        waiting.get(msg.id)(msg);
        waiting.delete(msg.id);
      }
    } catch {
      // ignore non-JSON lines
    }
  });
  let nextId = 1;
  const request = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`timeout on ${method}`)), 60000);
      waiting.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    return await fn({ request });
  } finally {
    child.stdin.end();
    child.kill();
    await new Promise((resolve) => (child.exitCode !== null ? resolve() : child.once('exit', resolve)));
  }
}

test('union registration: readonly default + readwrite secondary registers write/send tools and surfaces per-account coverage', async () => {
  const dir = tempDir();
  try {
    const cfg = loadConfig({ GSM_TOKEN_DIR: dir });
    saveAccount(
      'workspace-user',
      'readonly@danubelabs.net',
      { refresh_token: 'rt-ro', scope: `${GMAIL_READONLY} ${POSTMASTER_RO} ${POSTMASTER_TRAFFIC}`, account: 'readonly@danubelabs.net' },
      cfg,
    );
    saveAccount(
      'workspace-user',
      'readwrite@gmail.com',
      { refresh_token: 'rt-rw', scope: `${GMAIL_MODIFY} ${GMAIL_SETTINGS}`, account: 'readwrite@gmail.com' },
      cfg,
    );

    await withMcpServer(
      join(REPO, 'plugins', 'gmail', 'servers', 'gmail.mjs'),
      { GSM_TOKEN_DIR: dir, GSM_ALLOW_WRITES: 'true' },
      async ({ request }) => {
        const listed = (await request('tools/list', {})).result.tools.map((t) => t.name);
        for (const expected of ['gmail_send', 'gmail_reply', 'gmail_forward', 'gmail_get_draft', 'gmail_create_draft', 'gmail_send_draft', 'gmail_trash']) {
          assert.ok(listed.includes(expected), `${expected} is registered from secondary readwrite account union`);
        }

        // Default health check (readonly default) keeps exact tools shape and reports default account coverage
        const hDef = JSON.parse((await request('tools/call', { name: 'health', arguments: {} })).result.content[0].text);
        assert.deepEqual(hDef.tools, { registered: 88, hidden: 22, writesAllowed: true });
        assert.equal(hDef.login.account, 'readonly@danubelabs.net');
        assert.deepEqual(hDef.login.scopes, [GMAIL_READONLY, POSTMASTER_RO, POSTMASTER_TRAFFIC]);
        assert.deepEqual(hDef.login.accountTools, { covered: 47, hidden: 63 });

        // Named health check (readwrite secondary) clearly distinguishes scope & covered tools
        const hSec = JSON.parse((await request('tools/call', { name: 'health', arguments: { account: 'readwrite@gmail.com' } })).result.content[0].text);
        assert.deepEqual(hSec.tools, { registered: 88, hidden: 22, writesAllowed: true });
        assert.equal(hSec.login.account, 'readwrite@gmail.com');
        assert.deepEqual(hSec.login.scopes, [GMAIL_MODIFY, GMAIL_SETTINGS]);
        assert.deepEqual(hSec.login.accountTools, { covered: 85, hidden: 25 });

        // accounts_list preserves integer scopes and adds scopeNames + coveredTools
        const accs = JSON.parse((await request('tools/call', { name: 'accounts_list', arguments: {} })).result.content[0].text);
        assert.equal(accs.default, 'readonly@danubelabs.net');
        const roEntry = accs.accounts.find((a) => a.email === 'readonly@danubelabs.net');
        const rwEntry = accs.accounts.find((a) => a.email === 'readwrite@gmail.com');
        assert.equal(roEntry.scopes, 3);
        assert.deepEqual(roEntry.scopeNames, [GMAIL_READONLY, POSTMASTER_RO, POSTMASTER_TRAFFIC]);
        assert.equal(roEntry.coveredTools, 47);
        assert.equal(roEntry.totalTools, 110);
        assert.equal(rwEntry.scopes, 2);
        assert.deepEqual(rwEntry.scopeNames, [GMAIL_MODIFY, GMAIL_SETTINGS]);
        assert.equal(rwEntry.coveredTools, 85);
        assert.equal(rwEntry.totalTools, 110);

        // auth_status preserves exact prefix and appends per-account breakdown
        const status = (await request('tools/call', { name: 'auth_status', arguments: {} })).result.content[0].text;
        assert.match(status, /0 tool\(s\) loaded now, 88 registered in total\./);
        assert.match(status, /readonly@danubelabs\.net \(default, 3 scope\(s\), 47\/110 tools\)/);
        assert.match(status, /readwrite@gmail\.com \(2 scope\(s\), 85\/110 tools\)/);

        // Calling gmail_send without account (resolving to readonly default) is refused pre-call with actionable hint
        const blocked = await request('tools/call', { name: 'gmail_send', arguments: { to: ['a@b.com'], subject: 'hi', body: 'test' } });
        assert.equal(blocked.result.isError, true);
        const msg = blocked.result.content[0].text;
        assert.match(msg, /readonly@danubelabs\.net/);
        assert.match(msg, /gmail\.send|gmail\.modify/);
        assert.match(msg, /readwrite@gmail\.com/);
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pre-call scope guard runs before prepare, describeTarget, gate, and handler, and allows valid secondary account', async () => {
  const dir = tempDir('gsm-guard-');
  try {
    const cfg = loadConfig({ GSM_TOKEN_DIR: dir });
    saveAccount('workspace-user', 'ro@example.com', { refresh_token: 'rt-ro', scope: GMAIL_READONLY, account: 'ro@example.com' }, cfg);
    saveAccount('workspace-user', 'rw@example.com', { refresh_token: 'rt-rw', scope: GMAIL_MODIFY, account: 'rw@example.com' }, cfg);

    // Harness server using runServer with prepare + describeTarget spy tools and GSM_CONFIRMATION=off
    const spyLog = join(dir, 'spy.json');
    const entry = join(dir, 'entry.mjs');
    writeFileSync(
      entry,
      [
        `import { appendFileSync } from 'node:fs';`,
        `import { z } from '${pathToFileURL(join(REPO, 'node_modules', 'zod', 'index.js')).href}';`,
        `import { runServer } from '${DIST('core/tools.js')}';`,
        `const log = (ev) => appendFileSync(${JSON.stringify(spyLog)}, JSON.stringify(ev) + '\\n');`,
        `await runServer({`,
        `  name: 'gmail',`,
        `  version: '0.0.0',`,
        `  buildTools: () => [`,
        `    {`,
        `      name: 'spy_prepare_write',`,
        `      title: 'Spy prepare',`,
        `      description: 'Write tool with prepare',`,
        `      kind: 'write',`,
        `      scopes: [${JSON.stringify(GMAIL_MODIFY)}],`,
        `      inputSchema: { text: z.string() },`,
        `      prepare: async (args) => { log({ step: 'prepare', text: args.text }); return { preview: args }; },`,
        `      handler: async (args) => { log({ step: 'handler_prepare', text: args.text }); return { ok: true }; },`,
        `    },`,
        `    {`,
        `      name: 'spy_target_write',`,
        `      title: 'Spy target',`,
        `      description: 'Write tool with describeTarget',`,
        `      kind: 'write',`,
        `      scopes: [${JSON.stringify(GMAIL_MODIFY)}],`,
        `      inputSchema: { id: z.string() },`,
        `      describeTarget: async (args) => { log({ step: 'describeTarget', id: args.id }); return { id: args.id }; },`,
        `      handler: async (args) => { log({ step: 'handler_target', id: args.id }); return { ok: true }; },`,
        `    },`,
        `    {`,
        `      name: 'spy_drive_write',`,
        `      title: 'Spy drive',`,
        `      description: 'Write tool needing uncovered scope',`,
        `      kind: 'write',`,
        `      scopes: [${JSON.stringify(DRIVE_FILE)}],`,
        `      inputSchema: { id: z.string() },`,
        `      handler: async () => { log({ step: 'handler_drive' }); return { ok: true }; },`,
        `    },`,
        `  ],`,
        `});`,
        '',
      ].join('\n'),
    );

    await withMcpServer(
      entry,
      { GSM_TOKEN_DIR: dir, GSM_ALLOW_WRITES: 'true', GSM_CONFIRMATION: 'off' },
      async ({ request }) => {
        // Default account (ro@example.com) lacks gmail.modify -> refused before prepare or handler
        const res1 = await request('tools/call', { name: 'spy_prepare_write', arguments: { text: 'hello' } });
        assert.equal(res1.result.isError, true);
        assert.match(res1.result.content[0].text, /ro@example\.com/);
        assert.match(res1.result.content[0].text, /rw@example\.com/);
        assert.equal(existsSync(spyLog), false, 'prepare and handler never ran on blocked call');

        // Also blocked for describeTarget write tool
        const res2 = await request('tools/call', { name: 'spy_target_write', arguments: { id: 'm1' } });
        assert.equal(res2.result.isError, true);
        assert.equal(existsSync(spyLog), false, 'describeTarget and handler never ran on blocked call');

        // Explicit secondary account (rw@example.com) passes guard and runs prepare + handler
        const res3 = await request('tools/call', { name: 'spy_prepare_write', arguments: { text: 'ok', account: 'rw@example.com' } });
        assert.notEqual(res3.result.isError, true);
        const events = readFileSync(spyLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        assert.deepEqual(events.map((e) => e.step), ['prepare', 'handler_prepare']);
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('account_set_default refreshes registered tools when a newly added readwrite account becomes default', async () => {
  const dir = tempDir('gsm-default-');
  try {
    const cfg = loadConfig({ GSM_TOKEN_DIR: dir });
    saveAccount('workspace-user', 'ro@example.com', { refresh_token: 'rt-ro', scope: GMAIL_READONLY, account: 'ro@example.com' }, cfg);

    await withMcpServer(
      join(REPO, 'plugins', 'gmail', 'servers', 'gmail.mjs'),
      { GSM_TOKEN_DIR: dir, GSM_ALLOW_WRITES: 'true' },
      async ({ request }) => {
        const before = (await request('tools/list', {})).result.tools.map((t) => t.name);
        assert.equal(before.includes('gmail_send'), false);

        // Simulate another account signed in via CLI/external store while this server is running
        saveAccount('workspace-user', 'rw@example.com', { refresh_token: 'rt-rw', scope: GMAIL_MODIFY, account: 'rw@example.com' }, cfg);
        const setRes = await request('tools/call', { name: 'account_set_default', arguments: { email: 'rw@example.com' } });
        assert.match(setRes.result.content[0].text, /is now rw@example\.com/);

        const after = (await request('tools/list', {})).result.tools.map((t) => t.name);
        assert.equal(after.includes('gmail_send'), true, 'account_set_default refreshes registered tools without auth_status');
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unionGrant preserves unknown-grant (null) when any signed-in account lacks recorded scopes', async () => {
  const dir = tempDir('gsm-unknown-');
  try {
    const cfg = loadConfig({ GSM_TOKEN_DIR: dir });
    saveAccount('workspace-user', 'ro@example.com', { refresh_token: 'rt-ro', scope: GMAIL_READONLY, account: 'ro@example.com' }, cfg);
    saveAccount('workspace-user', 'legacy@example.com', { refresh_token: 'rt-leg', account: 'legacy@example.com' }, cfg);

    await withMcpServer(
      join(REPO, 'plugins', 'gmail', 'servers', 'gmail.mjs'),
      { GSM_TOKEN_DIR: dir, GSM_ALLOW_WRITES: 'true' },
      async ({ request }) => {
        const listed = (await request('tools/list', {})).result.tools.map((t) => t.name);
        assert.ok(listed.includes('gmail_send'), 'unknown grant (null) preserves registering all tools');
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CURATED_METHOD_HINTS covers all 34 skipped mediaUpload methods across all 23 servers', () => {
  const reg = loadRegistry();
  const dataDir = resolveDataDir();
  const kinds = loadToolKinds(reg.dataRoot);
  const cfg = { ...loadConfig(), allowWrites: true };

  const allSkipped = [];
  for (const spec of reg.servers) {
    if (!spec.apis?.length) continue;
    const sources = spec.apis.map((a) => ({
      apiName: a.api,
      apiVersion: a.version,
      include: a.include,
      doc: JSON.parse(readFileSync(join(dataDir, 'discovery', `${a.api}.${a.version}.json`), 'utf8')),
    }));
    const res = generateDiscoveryTools(spec.name, spec.group, sources, kinds, cfg);
    allSkipped.push(...res.skippedUploads);
  }
  assert.equal(allSkipped.length, 34, 'exactly 34 skipped mediaUpload methods across all 23 servers');
  for (const id of allSkipped) {
    assert.equal(Object.hasOwn(gw.CURATED_METHOD_HINTS, id), true, `CURATED_METHOD_HINTS covers ${id}`);
  }
});

test('gateway api_call gives curated or no-wrapper hints for skipped upload methods and multi-account scopeRefusal', async () => {
  const dir = tempDir('gsm-gw-hints-');
  const dataDir = join(dir, 'data');
  mkdirSync(join(dir, 'discovery-cache'), { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  const prevDataDir = process.env.GSM_DATA_DIR;
  try {
    const catalog = {
      apis: [
        {
          name: 'demoapi',
          version: 'v1',
          title: 'Demo API',
          description: '',
          rootUrl: 'https://demo.example.googleapis.com/',
          servicePath: '',
          methods: [
            ['demoapi.items.create', 'POST', 'v1/items', [GMAIL_MODIFY], ''],
          ],
        },
      ],
    };
    writeFileSync(join(dataDir, 'catalog.json'), JSON.stringify(catalog));
    process.env.GSM_DATA_DIR = dataDir;
    const cfg = loadConfig({ GSM_TOKEN_DIR: dir });
    saveAccount('workspace-user', 'ro@example.com', { refresh_token: 'rt-ro', scope: GMAIL_READONLY, account: 'ro@example.com' }, cfg);
    saveAccount('workspace-user', 'rw@example.com', { refresh_token: 'rt-rw', scope: GMAIL_MODIFY, account: 'rw@example.com' }, cfg);

    const apiCall = gw
      .gatewayTools({ product: 'gmail', group: 'workspace-user', apis: [{ api: 'demoapi', version: 'v1' }], cfg })
      .find((t) => t.name === 'api_call');

    await assert.rejects(apiCall.handler({ method: 'gmail.users.drafts.update' }, { gate: async () => {} }), /gmail_update_draft/);
    await assert.rejects(apiCall.handler({ method: 'bigquery.jobs.insert' }, { gate: async () => {} }), /bq_query_read/);
    await assert.rejects(apiCall.handler({ method: 'youtube.captions.insert' }, { gate: async () => {} }), /no curated wrapper/);
    await assert.rejects(apiCall.handler({ method: 'displayvideo.advertisers.adAssets.upload' }, { gate: async () => {} }), /no curated wrapper/);
    await assert.rejects(apiCall.handler({ method: 'chromewebstore.media.upload' }, { gate: async () => {} }), /no curated wrapper/);

    const ctx = {
      gate: async () => {},
      grantedScopes: [GMAIL_READONLY],
      hasScope: (anyOf) => anyOf.includes(GMAIL_READONLY),
    };
    await assert.rejects(apiCall.handler({ method: 'demoapi.items.create' }, ctx), (err) => {
      assert.match(err.message, /account "ro@example\.com"/);
      assert.match(err.message, /holds none of the scopes demoapi\.items\.create needs/);
      assert.match(err.message, /"rw@example\.com"/);
      return true;
    });
  } finally {
    if (prevDataDir === undefined) delete process.env.GSM_DATA_DIR;
    else process.env.GSM_DATA_DIR = prevDataDir;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('api_methods returns Array on matches and returns structured guidance on zero hits (Q7)', async () => {
  const dir = tempDir('gsm-apimethods-');
  try {
    const cfg = loadConfig({ GSM_TOKEN_DIR: dir, GSM_ALLOW_WRITES: 'true' });
    const tools = await discoveryToolsFor('gmail', cfg);
    const list = tools.find((t) => t.name === 'api_methods');
    const matched = await list.handler({ contains: 'messages.list' });
    assert.ok(Array.isArray(matched) && matched.length > 0, 'non-empty search preserves Array return');

    const missedUpload = await list.handler({ contains: 'messages.send' });
    assert.equal(Array.isArray(missedUpload), false);
    assert.deepEqual(missedUpload.methods, []);
    assert.deepEqual(missedUpload.skippedUploads, ['gmail.users.messages.send']);
    assert.match(missedUpload.note, /resource:\/\/gmail\/tools-index/);
    assert.match(missedUpload.note, /api_search/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
