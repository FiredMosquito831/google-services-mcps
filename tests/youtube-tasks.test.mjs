// Behavior tests for gyoutube and gtasks curated modules (Step 4).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OAuth2Client } from 'google-auth-library';

delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = (rel) => pathToFileURL(join(REPO, 'dist', rel)).href;
const { loadConfig } = await import(DIST('core/config.js'));
const { buildTools: buildYt, THUMBNAIL_MAX_BYTES } = await import(DIST('servers/gyoutube.js'));
const { buildTools: buildTasks } = await import(DIST('servers/gtasks.js'));

const root = mkdtempSync(join(tmpdir(), 'gsm-yt-tasks-'));
after(() => rmSync(root, { recursive: true, force: true }));
const tokenDir = join(root, 'tokens');
mkdirSync(tokenDir);
writeFileSync(join(tokenDir, 'client_secret.json'), JSON.stringify({ installed: { client_id: 'c', client_secret: 's' } }));
for (const group of ['business', 'workspace-user']) {
  writeFileSync(
    join(tokenDir, `${group}.token.json`),
    JSON.stringify({ access_token: 'tok', refresh_token: 'ref', expiry_date: Date.now() + 3600_000, token_type: 'Bearer' }),
  );
}
const videoFile = join(root, 'demo.mp4');
writeFileSync(videoFile, Buffer.from('mp4-data'));
const thumbFile = join(root, 'thumb.png');
writeFileSync(thumbFile, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
const badThumb = join(root, 'thumb.txt');
writeFileSync(badThumb, 'not-an-image');

let calls = [];
let respond = () => ({});
OAuth2Client.prototype.request = async function fakeRequest(opts) {
  const url = new URL(opts.url);
  let body = opts.data;
  if (body && typeof body.pipe === 'function') {
    const chunks = [];
    for await (const c of body) chunks.push(Buffer.from(c));
    body = Buffer.concat(chunks).toString('utf8');
  }
  calls.push({ method: String(opts.method ?? 'GET').toUpperCase(), url: url.origin + url.pathname, query: Object.fromEntries(url.searchParams), body });
  return { data: await respond({ url: url.pathname, method: String(opts.method ?? 'GET').toUpperCase() }), status: 200, headers: new Headers(), config: opts };
};

const cfg = loadConfig({ GSM_TOKEN_DIR: tokenDir, GSM_ALLOW_WRITES: 'true' });
const ytTools = new Map((await buildYt(cfg)).map((t) => [t.name, t]));
const taskTools = new Map((await buildTasks(cfg)).map((t) => [t.name, t]));
const ctx = { gate: async () => undefined, grantedScopes: null, hasScope: () => true };

test('youtube_upload_video & youtube_set_thumbnail validate local files, hash SHA-256, and refuse protected paths', async () => {
  calls = [];
  const up = ytTools.get('youtube_upload_video');
  assert.equal(up.kind, 'destructive');
  const prep = await up.prepare({ video_path: videoFile, title: 'Launch Video' }, ctx);
  assert.equal(calls.length, 0, 'prepare makes no HTTP call');
  assert.equal(prep.preview.privacy_status, 'private');
  assert.match(prep.preview.sha256, /^[0-9a-f]{64}$/);
  respond = () => ({ id: 'yt-1', snippet: { title: 'Launch Video' }, status: { privacyStatus: 'private' } });
  const uploaded = await up.handler({ video_path: videoFile, title: 'Launch Video' }, ctx, prep);
  assert.equal(uploaded.url, 'https://www.youtube.com/watch?v=yt-1');
  assert.match(calls[0].body, /"privacyStatus":"private"/);

  await assert.rejects(() => up.prepare({ video_path: join(tokenDir, 'business.token.json'), title: 'x' }, ctx), /holds Google sign-in data/);

  const th = ytTools.get('youtube_set_thumbnail');
  assert.equal(th.kind, 'write');
  await assert.rejects(() => th.prepare({ video_id: 'yt-1', image_path: badThumb }, ctx), /must be a PNG or JPEG/);
  const bigPng = join(root, 'huge.png');
  writeFileSync(bigPng, Buffer.alloc(THUMBNAIL_MAX_BYTES + 1, 0));
  await assert.rejects(() => th.prepare({ video_id: 'yt-1', image_path: bigPng }, ctx), /exceeding YouTube/);
  const thPrep = await th.prepare({ video_id: 'yt-1', image_path: thumbFile }, ctx);
  assert.equal(thPrep.preview.mime_type, 'image/png');
});

test('youtube_search_videos & youtube_get_video return concise results with URLs and stats', async () => {
  calls = [];
  respond = () => ({ pageInfo: { totalResults: 1 }, items: [{ id: { videoId: 'v1' }, snippet: { title: 'Guide', channelTitle: 'Dev' } }] });
  const searchOut = await ytTools.get('youtube_search_videos').handler({ query: 'mcp' }, ctx);
  assert.equal(searchOut.results[0].url, 'https://www.youtube.com/watch?v=v1');

  respond = () => ({ items: [{ id: 'v1', snippet: { title: 'Guide' }, statistics: { viewCount: '123' }, contentDetails: { duration: 'PT3M' } }] });
  const getOut = await ytTools.get('youtube_get_video').handler({ video_ids: ['v1'] }, ctx);
  assert.equal(getOut.videos[0].view_count, '123');
});

test('gtasks: tasks_list_all, tasks_complete prepare preview, and keep_list_notes summary work cleanly', async () => {
  calls = [];
  respond = ({ url }) =>
    url.includes('/lists/l1/tasks')
      ? { items: [{ id: 't1', title: 'Renew passport', status: 'needsAction' }] }
      : { items: [{ id: 'l1', title: 'Errands' }] };
  const listed = await taskTools.get('tasks_list_all').handler({}, ctx);
  assert.equal(listed.lists[0].tasks[0].title, 'Renew passport');

  const comp = taskTools.get('tasks_complete');
  respond = () => ({ id: 't1', title: 'Renew passport', status: 'needsAction' });
  const prep = await comp.prepare({ task_id: 't1', tasklist_id: 'l1' }, ctx);
  assert.equal(prep.preview.title, 'Renew passport');
  assert.equal(prep.preview.new_status, 'completed');
  respond = () => ({ id: 't1', title: 'Renew passport', status: 'completed' });
  const done = await comp.handler({ task_id: 't1', tasklist_id: 'l1' }, ctx);
  assert.equal(done.status, 'completed');

  respond = () => ({ notes: [{ name: 'notes/n1', title: 'Packing', body: { list: { listItems: [{ text: { text: 'Passport' }, checked: true }] } } }] });
  const notes = await taskTools.get('keep_list_notes').handler({}, ctx);
  assert.deepEqual(notes.notes[0].list_items, [{ text: 'Passport', checked: true }]);
  assert.equal(taskTools.get('keep_list_notes').methodId, 'keep.notes.list');
});
