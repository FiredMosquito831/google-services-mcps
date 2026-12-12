#!/usr/bin/env node
/**
 * Opt-in read-only live E2E verification runner for Google-services-mcps.
 * Runs strictly read-only GET / dryRun probes using stored local credentials (or exits cleanly with SKIPs
 * when no credentials exist). Never runs automatically during `npm test`.
 *
 * Usage:
 *   node scripts/verify-live.mjs [--plugin <id>|all] [--token-dir <dir>] [--project <id>] [--account <email>] [--json]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = (rel) => pathToFileURL(join(ROOT, 'dist', rel)).href;

if (!existsSync(join(ROOT, 'dist', 'core', 'config.js'))) {
  console.error('Missing dist/. Run `npm run compile` first.');
  process.exit(2);
}

const { loadConfig } = await import(DIST('core/config.js'));
const { loadRegistry } = await import(DIST('core/registry.js'));
const { serverHealth } = await import(DIST('core/health.js'));
const { getAuthClient } = await import(DIST('core/auth.js'));
const { ApiKeyClient } = await import(DIST('core/discovery/apikey-client.js'));
const pkgVersion = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version ?? '0.0.0';

function parseArgs(argv) {
  const opts = { plugin: 'all', json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--plugin' && argv[i + 1]) opts.plugin = argv[++i];
    else if (a === '--token-dir' && argv[i + 1]) opts.tokenDir = argv[++i];
    else if (a === '--project' && argv[i + 1]) opts.project = argv[++i];
    else if (a === '--account' && argv[i + 1]) opts.account = argv[++i];
    else if (a === '--json') opts.json = true;
  }
  return opts;
}

const READ_PROBES = {
  gmail: { url: 'https://gmail.googleapis.com/gmail/v1/users/me/profile' },
  gcalendar: { url: 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1' },
  gdrive: { url: 'https://www.googleapis.com/drive/v3/about?fields=user,storageQuota' },
  gchat: { url: 'https://chat.googleapis.com/v1/spaces?pageSize=1' },
  gmeet: { url: 'https://meet.googleapis.com/v2/conferenceRecords?pageSize=1' },
  gcontacts: { url: 'https://people.googleapis.com/v1/people/me?personFields=names,emailAddresses' },
  gtasks: { url: 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=1' },
  gclassroom: { url: 'https://classroom.googleapis.com/v1/courses?pageSize=1' },
  gapps: { url: 'https://script.googleapis.com/v1/processes?userProcessFilter.pageSize=1' },
  gsc: { url: 'https://www.googleapis.com/webmasters/v3/sites' },
  ganalytics: { url: 'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=1' },
  gyoutube: { url: 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true' },
  gbusiness: { url: 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=1' },
  gtm: { url: 'https://tagmanager.googleapis.com/tagmanager/v2/accounts' },
  gfirebase: { url: 'https://firebase.googleapis.com/v1beta1/projects?pageSize=1' },
  gadmin: { url: 'https://admin.googleapis.com/admin/directory/v1/users?customer=my_customer&maxResults=1' },
  gcloud: { url: 'https://cloudresourcemanager.googleapis.com/v3/projects:search?pageSize=1' },
  gai: {
    needProject: true,
    url: (project) => `https://discoveryengine.googleapis.com/v1/projects/${encodeURIComponent(project)}/locations/global/collections/default_collection/engines?pageSize=1`,
  },
  gsearch: { url: 'https://developerknowledge.googleapis.com/v1/documents:searchDocumentChunks?query=oauth&pageSize=1' },
  gmaps: {
    method: 'POST',
    url: 'https://places.googleapis.com/v1/places:searchText',
    headers: { 'X-Goog-FieldMask': 'places.displayName' },
    data: { textQuery: 'Googleplex Mountain View', maxResultCount: 1 },
  },
};

const opts = parseArgs(process.argv.slice(2));
const cfgBase = loadConfig({ ...(opts.tokenDir ? { GSM_TOKEN_DIR: opts.tokenDir } : {}) });
const reg = loadRegistry();
const targets = reg.servers.filter((s) => opts.plugin === 'all' || s.name === opts.plugin);

if (targets.length === 0) {
  console.error(`Unknown plugin: ${opts.plugin}`);
  process.exit(2);
}

const results = [];
for (const spec of targets) {
  const cfg = { ...cfgBase, server: spec.name };
  const health = await serverHealth({
    server: spec.name,
    version: pkgVersion,
    group: spec.group,
    cfg,
    ...(opts.account ? { account: opts.account } : {}),
    registered: 0,
    hidden: 0,
    writesAllowed: cfg.allowWrites,
    live: true,
  });

  if (!health.login.loggedIn) {
    results.push({ server: spec.name, group: spec.group, status: 'SKIP', reason: health.login.detail ?? 'not logged in locally' });
    continue;
  }

  const probe = READ_PROBES[spec.name];
  if (!probe) {
    results.push({ server: spec.name, group: spec.group, status: health.live?.ok === false ? 'FAIL' : 'PASS', note: 'liveHealth only (no extra read probe defined)' });
    continue;
  }
  if (probe.needProject && !opts.project) {
    results.push({ server: spec.name, group: spec.group, status: 'SKIP', reason: 'pass --project <id> for probe' });
    continue;
  }

  try {
    const url = typeof probe.url === 'function' ? probe.url(opts.project) : probe.url;
    if (spec.group === 'apikey') {
      const client = new ApiKeyClient(cfg);
      await client.request({ method: probe.method ?? 'GET', url, ...(probe.headers ? { headers: probe.headers } : {}), ...(probe.data ? { data: probe.data } : {}) });
    } else {
      const auth = await getAuthClient(spec.group, cfg, opts.account);
      await auth.request({ method: probe.method ?? 'GET', url, ...(probe.headers ? { headers: probe.headers } : {}), ...(probe.data ? { data: probe.data } : {}) });
    }
    results.push({ server: spec.name, group: spec.group, status: 'PASS', url });
  } catch (err) {
    const status = err?.response?.status ?? err?.code ?? 'ERR';
    const message = err instanceof Error ? err.message : String(err);
    results.push({ server: spec.name, group: spec.group, status: 'FAIL', httpStatus: status, error: message.slice(0, 200) });
  }
}

if (opts.json) {
  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
} else {
  for (const r of results) {
    console.log(`[${r.status}] ${r.server} (${r.group}): ${r.reason ?? r.note ?? r.url ?? `${r.httpStatus} ${r.error}`}`);
  }
}

process.exit(results.some((r) => r.status === 'FAIL') ? 1 : 0);
