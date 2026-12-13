// PR-3 (2.20.0): scopeOverrides for the four OAuth/admin Discovery APIs whose snapshots omit `scopes`:
// gadmin (cloudidentity.userinvitations), gyoutube (youtube.thirdPartyLinks), gfirebase (firebasehosting.operations),
// and gcontacts (health.shl). Verifies readonly / non-`--with health` logins never expose them, while readwrite /
// `--with health` logins still cover them. Fake tokens in isolated temp folders only; zero live Google calls.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = (rel) => pathToFileURL(join(REPO, 'dist', rel)).href;

const { loadConfig } = await import(DIST('core/config.js'));
const { loadRegistry, serverByName } = await import(DIST('core/registry.js'));
const { requirementsFor, resolveScopes } = await import(DIST('core/scopes.js'));
const { buildServerTools } = await import(DIST('servers/index.js'));
const { isGranted } = await import(DIST('core/tools.js'));

const temps = [];
const tempDir = (prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
};
after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const reg = () => loadRegistry(DIST('core/registry.js'));
const cfg = loadConfig({ GSM_TOKEN_DIR: tempDir('gsm-unguard-cfg-'), GSM_ALLOW_WRITES: 'true' });

async function stdioTools(serverId, setupTokenDir) {
  const dir = tempDir(`gsm-unguard-${serverId}-`);
  const tokenDir = join(dir, 'tokens');
  mkdirSync(tokenDir, { recursive: true });
  writeFileSync(join(tokenDir, 'client_secret.json'), JSON.stringify({ installed: { client_id: 'test-client', client_secret: 'test-secret' } }));
  setupTokenDir(tokenDir, dir);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GSM_') && !k.startsWith('CLAUDE_PLUGIN_OPTION_') && k !== 'GOOGLE_APPLICATION_CREDENTIALS'),
  );
  Object.assign(env, { GSM_TOKEN_DIR: tokenDir, GSM_ALLOW_WRITES: 'true', APPDATA: join(dir, 'appdata'), CLOUDSDK_CONFIG: join(dir, 'gcloud') });
  const { Client } = await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/index.js')).href);
  const { StdioClientTransport } = await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/stdio.js')).href);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(REPO, 'plugins', serverId, 'servers', `${serverId}.mjs`)],
    env,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'gsm-unguard-test', version: '0.0.0' });
  await client.connect(transport);
  try {
    return (await client.listTools()).tools.map((t) => t.name);
  } finally {
    await client.close();
  }
}

test('gadmin: cloudidentity.userinvitations declares scopes and is hidden under readonly DWD setup', async () => {
  const reqs = await requirementsFor(['gadmin'], cfg, { warn: () => {} });
  const ro = resolveScopes(reqs, 'readonly');
  const rw = resolveScopes(reqs, 'readwrite');
  const tools = await buildServerTools(serverByName(reg(), 'gadmin'), cfg);

  const guarded = [
    'cloudid_userinvitations_send',
    'cloudid_userinvitations_cancel',
    'cloudid_customers_userinvitations_get',
    'cloudid_is_invitable_user',
    'cloudid_userinvitations_list',
  ];
  for (const name of guarded) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.ok(tool.scopes.length > 0, `${name} declares scopes`);
    assert.equal(isGranted(tool, ro.scopes), false, `${name} is NOT granted under readonly`);
    assert.equal(isGranted(tool, rw.scopes), true, `${name} IS granted under readwrite`);
  }

  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const listedRo = await stdioTools('gadmin', (tokenDir, dir) => {
    const keyFile = join(dir, 'sa.json');
    writeFileSync(keyFile, JSON.stringify({ type: 'service_account', client_email: 'sa@example.iam.gserviceaccount.com', private_key: privateKey }));
    writeFileSync(join(tokenDir, 'workspace-admin.scopes.json'), JSON.stringify({ subject: 'admin@example.com', scopes: ro.scopes, profile: 'readonly', keyFile }));
  });
  for (const name of guarded) assert.equal(listedRo.includes(name), false, `stdio readonly hides ${name}`);
});

test('gyoutube: youtube.thirdPartyLinks declares non-readonly scopes and is hidden under readonly login', async () => {
  const reqs = await requirementsFor(['gyoutube'], cfg, { warn: () => {} });
  const ro = resolveScopes(reqs, 'readonly');
  const rw = resolveScopes(reqs, 'readwrite');
  const tools = await buildServerTools(serverByName(reg(), 'gyoutube'), cfg);

  const guarded = ['youtube_third_party_links_delete', 'youtube_third_party_links_insert', 'youtube_third_party_links_update', 'youtube_third_party_links_list'];
  for (const name of guarded) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.scopes, ['https://www.googleapis.com/auth/youtube', 'https://www.googleapis.com/auth/youtube.force-ssl']);
    assert.equal(isGranted(tool, ro.scopes), false, `${name} hidden under readonly`);
    assert.equal(isGranted(tool, rw.scopes), true, `${name} covered under readwrite`);
  }

  const listedRo = await stdioTools('gyoutube', (tokenDir) => {
    writeFileSync(join(tokenDir, 'business.token.json'), JSON.stringify({ access_token: 'a', refresh_token: 'r', scope: ro.scopes.join(' ') }));
  });
  for (const name of guarded) assert.equal(listedRo.includes(name), false, `stdio readonly hides ${name}`);
});

test('gfirebase: firebasehosting.operations declares non-readonly scopes and is hidden under readonly login', async () => {
  const reqs = await requirementsFor(['gfirebase'], cfg, { warn: () => {} });
  const ro = resolveScopes(reqs, 'readonly');
  const rw = resolveScopes(reqs, 'readwrite');
  const tools = await buildServerTools(serverByName(reg(), 'gfirebase'), cfg);

  const guarded = ['firebaseho_operations_cancel', 'firebaseho_operations_delete', 'firebaseho_operations_list'];
  for (const name of guarded) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.scopes, ['https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/firebase']);
    assert.equal(isGranted(tool, ro.scopes), false, `${name} hidden under readonly`);
    assert.equal(isGranted(tool, rw.scopes), true, `${name} covered under readwrite`);
  }

  const listedRo = await stdioTools('gfirebase', (tokenDir) => {
    writeFileSync(join(tokenDir, 'developer.token.json'), JSON.stringify({ access_token: 'a', refresh_token: 'r', scope: ro.scopes.join(' ') }));
  });
  for (const name of guarded) assert.equal(listedRo.includes(name), false, `stdio readonly hides ${name}`);
});

test('gcontacts: health.shl declares googlehealth scope and stays hidden unless --with health is granted', async () => {
  const reqs = await requirementsFor(['gcontacts'], cfg, { warn: () => {} });
  const withoutHealth = resolveScopes(reqs, 'readwrite');
  const withHealth = resolveScopes(reqs, 'readonly', ['health']);
  const tools = await buildServerTools(serverByName(reg(), 'gcontacts'), cfg);

  const guarded = ['health_shl_m_get_shl_manifest', 'health_shl_r_get'];
  for (const name of guarded) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.scopes, ['https://www.googleapis.com/auth/googlehealth.profile.readonly']);
    assert.equal(isGranted(tool, withoutHealth.scopes), false, `${name} hidden without --with health`);
    assert.equal(isGranted(tool, withHealth.scopes), true, `${name} covered with --with health`);
  }

  const listedNoHealth = await stdioTools('gcontacts', (tokenDir) => {
    writeFileSync(join(tokenDir, 'workspace-user.token.json'), JSON.stringify({ access_token: 'a', refresh_token: 'r', scope: withoutHealth.scopes.join(' ') }));
  });
  for (const name of guarded) assert.equal(listedNoHealth.includes(name), false, `stdio without --with health hides ${name}`);

  const listedWithHealth = await stdioTools('gcontacts', (tokenDir) => {
    writeFileSync(join(tokenDir, 'workspace-user.token.json'), JSON.stringify({ access_token: 'a', refresh_token: 'r', scope: withHealth.scopes.join(' ') }));
  });
  for (const name of guarded) assert.equal(listedWithHealth.includes(name), true, `stdio with --with health exposes ${name}`);
});

test('config/servers.json and plugin servers.json carry the four new scopeOverrides', () => {
  const products = JSON.parse(readFileSync(join(REPO, 'config', 'products.json'), 'utf8')).products;
  for (const id of ['gadmin', 'gyoutube', 'gfirebase', 'gcontacts']) {
    const pluginServer = JSON.parse(readFileSync(join(REPO, 'plugins', id, 'servers.json'), 'utf8')).servers[0];
    assert.deepEqual(pluginServer.scopeOverrides, products[id].scopeOverrides, id);
  }
});
