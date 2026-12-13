// The toolset option (GSM_TOOLSET, the plugin option "toolset"): all (default), google and curated.
// Run after compiling (npm test does). The runtime tests start a real server over stdio with a temp token folder that
// holds a fake token (fake values only). No network call is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dist = (p) => new URL(`../dist/${p}`, import.meta.url).href;
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJson = (...parts) => JSON.parse(readFileSync(join(ROOT, ...parts), 'utf8'));

const { readToolset, selectToolset, withOrigin, fallbackNote, TOOLSETS, LIST_METHODS_SUFFIX } = await import(dist('core/toolset.js'));
const discovery = await import(dist('core/discovery/tools.js'));
const { loadConfig } = await import(dist('core/config.js'));
const { registryFromProducts, loadRegistryFile } = await import(dist('cli/products.js'));

const temps = [];
const tempDir = (prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
};
test.after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A tool definition for the selection tests. */
const tool = (name, origin, extra = {}) => ({ name, title: name, description: `${name}.`, kind: 'read', inputSchema: {}, handler: async () => name, ...(origin ? { origin } : {}), ...extra });

// 1.39.0: gmail_create_label in place of the generated gmail_users_labels_create, and no gmail_search (a message search;
// Google's search_threads is gmail_search_threads). 2.19.3: gmail_send and gmail_reply join. 2.20.0: gmail_get_draft and gmail_forward join.
const GMAIL_GOOGLE = [
  'gmail_search_threads',
  'gmail_get_thread',
  'gmail_get_message',
  'gmail_get_attachment',
  'gmail_list_drafts',
  'gmail_get_draft',
  'gmail_create_draft',
  'gmail_send_draft',
  'gmail_send',
  'gmail_reply',
  'gmail_forward',
  'gmail_list_labels',
  'gmail_create_label',
  'gmail_label',
  'gmail_unlabel',
  'gmail_trash',
  'gmail_untrash',
];
/** The lean gsc list (no official Google MCP server for Search Console, 1.11.0). */
const GSC_GOOGLE = [
  'sc_sites_list',
  'sc_site_get',
  'sc_search_analytics_query',
  'sc_url_inspect',
  'sc_sitemaps_list',
  'sc_sitemap_get',
  'sc_sitemap_submit',
  'indexing_url_notifications_get_metadata',
  'indexing_url_notifications_publish',
];
/** The gchat list (1.12.0): Google's 9 Chat MCP tools, all through curated tools since 2.3.0. */
const CHAT_GOOGLE = [
  'chat_search_conversations',
  'chat_list_messages',
  'chat_search_messages',
  'chat_list_members',
  'chat_send_message',
  'chat_mark_read',
  'chat_mark_unread',
  'chat_get_notification_settings',
  'chat_update_notification_settings',
];
/** The gcontacts list (1.13.0): Google's 3 People MCP tools. */
const CONTACTS_GOOGLE = ['contacts_search_directory', 'contacts_search', 'profile_me'];
/** The gclassroom list (1.14.0): curated tools for 15 of Google's 16 Classroom MCP tools, generated ones for the rest. */
const CLASSROOM_GOOGLE = [
  'classroom_list_courses',
  'classroom_get_course',
  'classroom_list_topics',
  'classroom_create_topic',
  'classroom_list_coursework',
  'classroom_get_coursework',
  'classroom_materials_list',
  // 2.9.0: the two hand-written coursework writes replace the generated create, patch and assignee tools.
  'classroom_create_coursework',
  'classroom_materials_create',
  'classroom_update_coursework',
  'classroom_materials_patch',
  'classroom_list_submissions',
  'classroom_get_rubric',
  'classroom_create_rubric',
  'classroom_get_roster',
  'classroom_list_announcements',
  'classroom_get_announcements',
  'classroom_create_announcement',
  'classroom_get_guardians',
];
/** The lean lists of the products with no official Google MCP server (1.15.0; gtasks moved to TASKS_GOOGLE in 2.19.3). */
const LEAN_GOOGLE = {
  gmeet: [
    'meet_spaces_create',
    'meet_spaces_get',
    // 2.6.0: the two hand-written tools (a find and a transcript read) replace a run of generated calls, and the smart
    // notes get left the list (the list returns the same fields).
    'meet_find_conference',
    'meet_get_transcript',
    'meet_conference_records_list',
    'meet_conference_records_get',
    'meet_records_participants_list',
    'meet_records_transcripts_list',
    'meet_records_transcripts_entries_list',
    'meet_conference_records_recordings_list',
    'meet_records_smart_notes_list',
  ],
  gapps: [
    'appsscript_projects_get',
    'appsscript_get_content',
    'appsscript_projects_update_content',
    'appsscript_projects_versions_create',
    // 2.5.0: the versions list and the redeploy (deployments.update keeps the id and the URL; create makes a new one).
    'appsscript_projects_versions_list',
    'appsscript_projects_deployments_list',
    'appsscript_projects_deployments_create',
    'appsscript_projects_deployments_update',
    'appsscript_processes_list',
    'appsscript_scripts_run',
  ],
};
/** The gtasks list (2.19.3): Google's official tasksmcp.googleapis.com tools plus lean move, list-create and Keep reads. */
const TASKS_GOOGLE = [
  'tasks_tasklists_list',
  'tasks_tasks_list',
  'tasks_tasks_get',
  'tasks_tasks_insert',
  'tasks_tasks_patch',
  'tasks_complete',
  'tasks_tasks_delete',
  'tasks_tasks_move',
  'tasks_tasklists_insert',
  'keep_notes_list',
  'keep_notes_get',
];
/** The gads list (2.19.3): Google's official reads, curated SearchStream read, and narrow label/text-asset creation. */
const ADS_GOOGLE = ['ads_list_customers', 'ads_search', 'ads_resource_metadata', 'ads_search_stream', 'ads_create_label', 'ads_create_text_asset'];
/** The ganalytics list: Google's 13 Google Analytics MCP tools (Q027), through four generated and eight curated tools. */
const ANALYTICS_GOOGLE = [
  'gaadmin_acct_summaries_list',
  'gaadmin_properties_get',
  'gaadmin_pro_goo_ads_link_list',
  'gaadmin_props_key_events_list',
  // 2.17.0: the hand-written metadata tool takes the place of the generated gadata_props_get_meta.
  'ga_get_metadata',
  'ga_run_report',
  'ga_run_realtime_report',
  'ga_run_funnel_report',
  'ga_annotations_list',
  'ga_annotation_create',
  'ga_custom_dimension_create',
  'ga_key_event_create',
];
/** The gmerchant list (1.18.0): Google's 13 Merchant API MCP tools, all generated tools already. */
const MERCHANT_GOOGLE = [
  'merchantap_accounts_list',
  'merchantap_accounts_issues_list',
  'merchantap_accts_programs_list',
  'merc_get_automatic_improvements',
  'merchantap_accts_products_list',
  'merchanta_accounts_products_get',
  'merchantap_accts_statuses_list',
  'merchantap_accts_reports_search',
  'merc_accounts_data_sources_list',
  'merch_accounts_data_sources_get',
  'merch_accts_data_sources_create',
  'merchantap_accts_sources_fetch',
  'merchantap_sources_uploads_get',
];
/** The lean lists of the business products with no official Google MCP server (1.19.0). */
const BUSINESS_LEAN = {
  gtm: [
    'tagmgr_accounts_list',
    'tagmgr_accounts_containers_list',
    // 2.14.0: the container behind a GTM-XXXX id, and the workspace and version reads the publish needs.
    'tagmgr_accounts_containers_lookup',
    'tagmgr_accounts_containers_workspaces_list',
    'tagmgr_accounts_containers_workspaces_get',
    'tagmgr_accts_ctrs_ws_get_status',
    'tagmgr_accts_ctrs_ws_tags_list',
    'tagmgr_accts_ctrs_ws_tags_get',
    'tagmgr_accts_ctrs_ws_triggers_list',
    'tagmgr_accts_ctrs_ws_triggers_get',
    'tagmgr_accts_ctrs_ws_variables_list',
    'tagmgr_accts_ctrs_ws_variables_get',
    'tagmgr_accounts_containers_versions_live',
    'tagmgr_accounts_containers_versions_get',
    'tagmgr_accts_ctrs_ver_headers_list',
    'tagmgr_accts_ctrs_ws_create_ver',
    // 2.14.0: the hand-written publish, in place of the generated tagmgr_accounts_containers_versions_publish.
    'gtm_publish_version',
  ],
  gyoutube: [
    'youtube_search_list',
    'youtube_channels_list',
    'youtube_videos_list',
    'youtube_playlists_list',
    'youtube_playlist_items_list',
    'youtube_comment_threads_list',
    'youtube_captions_list',
    'ytanalyt_reports_query',
    'youtube_videos_update',
    'youtube_comments_insert',
  ],
  gbusiness: [
    'mbaccount_accounts_list',
    // 2.16.0: the admins list, so the list can complete its own category example.
    'mbaccount_accounts_admins_list',
    'mbinfo_accounts_locations_list',
    'mbinfo_locations_get',
    'bpperf_locations_time_series',
    'bpperf_impressions_monthly_list',
    'mbverify_verifications_list',
    'mbinfo_locations_patch',
    // 2.16.0: the reads a category or attribute change needs, and what Google has changed on a location.
    'mbinfo_categories_list',
    'mbinfo_attributes_list',
    'mbinfo_locations_get_attributes',
    'mbinfo_get_google_updated',
    'mbveri_locations_merchant_state',
  ],
};
/** OD13g: the four curated My Business API v4 reads. */
const GBUSINESS_READS = ['mbreviews_list', 'mbreviews_get', 'mblocalposts_list', 'mblocalposts_get'];
/**
 * The gfirebase list (1.20.0): Google's Firebase MCP tools that call an API, through generated tools and six curated
 * ones (Firestore, Remote Config, Authentication users, the SDK config). Since 2.11.0 one curated SDK-config tool takes
 * the place of the three generated per-platform ones, and the operation poller and the rules release get joined.
 */
const FIREBASE_GOOGLE = [
  'firebase_projects_list',
  'firebase_projects_get',
  'firebase_projects_search_apps',
  'firebase_get_sdk_config',
  'firebase_projects_add_firebase',
  'firebase_web_apps_create',
  'firebase_android_apps_create',
  'firebase_ios_apps_create',
  'firebase_apps_sha_create',
  'firebaseru_releases_list',
  'firebaser_projects_releases_get',
  'firebaser_projects_rulesets_get',
  'firebaseru_projects_test',
  'firebaseap_backends_list',
  'firebaseap_backends_get',
  'firebase_operations_get',
  'firebasecr_apps_issues_get',
  'firebasecr_apps_issues_patch',
  'firebasecr_apps_events_list',
  'firebasec_apps_events_batch_get',
  'firebasecr_apps_reports_get',
  'firebasecr_issues_notes_list',
  'firebasecr_issues_notes_create',
  'firebasecr_issues_notes_delete',
  'firebaseda_list',
  'firebaseda_services_list',
  'firebased_services_schemas_list',
  'firebaseda_connectors_list',
  'firebaseda_execute_graphql',
  'firebaseda_execute_graphql_read',
  'firebaseda_generate_query',
  'firebaseda_generate_schema',
  'fcm_projects_messages_send',
  'firestore_get_document',
  'firestore_list_documents',
  'firestore_query_collection',
  'remoteconfig_get_template',
  'auth_get_users',
];
/** The gai list (1.21.0): the three Vertex basics (curated) and Google's three Agent Search tools (generated). */
const AI_GOOGLE = [
  'vertex_generate_content',
  'vertex_count_tokens',
  'vertex_embed_content',
  'discoverye_engines_serving_configs_search',
  'discoverye_engines_serving_configs_answer',
  'discoverye_collections_engines_list',
];
/** The gmaps list (1.22.0): Google's Maps Grounding Lite tools that have a public API, and place details. */
const MAPS_GOOGLE = ['places_places_search_text', 'places_places_get', 'maps_compute_routes', 'maps_lookup_weather'];
/** The gsearch list (1.23.0): Google's 3 Developer Knowledge MCP tools and a lean set of the other APIs (no official server). */
const SEARCH_GOOGLE = [
  'developerk_docs_search_doc_chunks',
  'developerk_documents_batch_get',
  'developerk_v1_answer_query',
  // 2.13.0: the curated psi_run takes the place of the generated pagespeed_pagespeedapi_runpagespeed.
  'psi_run',
  'chromeuxre_records_query_record',
  'kgsearch_entities_search',
  'factcheckt_claims_search',
  'webrisk_uris_search',
];
/** The gadmin list (1.23.0): a lean set (no official Google MCP server for Workspace administration). */
const ADMIN_GOOGLE = [
  'admin_users_list',
  'admin_user_get',
  'admin_groups_list',
  // 2.4.0: one group and one org unit by key, as the lists already allow (Directory API groups.get, orgunits.get).
  'admin_group_get',
  'admin_group_members_list',
  'admin_orgunits_list',
  'admin_orgunit_get',
  'admin_domains_list',
  'admin_activities_list',
  'alerts_alerts_list',
  'admin_user_set_suspended',
  'admin_group_member_add',
];
/** The gplay list (OD13j): Google's 9 Android Management MCP tools, five lean Play reads and four Developer Reporting reads. */
const PLAY_GOOGLE = [
  'androidmgmt_list_enterprises',
  'androidmgmt_get_enterprise',
  'androidmgmt_get_application',
  'androidmgmt_list_devices',
  'androidmgmt_get_device',
  'androidmgmt_list_policies',
  'androidmgmt_get_policy',
  'androidmgmt_list_web_apps',
  'androidmgmt_get_web_app',
  'androidpub_reviews_list',
  'androidpub_tracks_releases_list',
  'androidpu_purchases_subscriptionsv2_get',
  'androidpub_monetization_subs_list',
  'androidpub_orders_get',
  'playdevelo_vitals_crashrate_query',
  'playdevelo_vitals_anrrate_query',
  'playdevelo_anomalies_list',
  'playdevelo_vitals_errors_issues_search',
];
/** The tools runServer adds for a server of an OAuth group. No toolset removes them. */
const RUNTIME_OAUTH = ['account_remove', 'account_set_default', 'accounts_list', 'auth_login', 'auth_setup_client', 'auth_status', 'health'];

// ---------------------------------------------------------------------------
// Reading the setting

test('config: GSM_TOOLSET unset or empty is all; a toolset is read case-insensitively; an unknown value is all with one note', () => {
  const lines = [];
  const warn = (line) => lines.push(line);
  assert.deepEqual(TOOLSETS, ['all', 'google', 'curated']);
  assert.equal(readToolset(undefined, warn), 'all');
  assert.equal(readToolset('  ', warn), 'all');
  assert.equal(readToolset(' Google ', warn), 'google');
  assert.equal(readToolset('curated', warn), 'curated');
  assert.equal(lines.length, 0);
  assert.equal(readToolset('everything', warn), 'all');
  assert.deepEqual(lines, ['[config] GSM_TOOLSET "everything" is not a toolset (all, google, curated); using all.']);
  const dir = tempDir('gsm-toolset-cfg-');
  assert.equal(loadConfig({ GSM_TOKEN_DIR: dir }).toolset, 'all');
  assert.equal(loadConfig({ GSM_TOKEN_DIR: dir, GSM_TOOLSET: 'google' }).toolset, 'google');
});

test('the list tool name in toolset.ts is the one the generator uses', () => {
  assert.equal(LIST_METHODS_SUFFIX, discovery.LIST_METHODS_SUFFIX);
});

// ---------------------------------------------------------------------------
// The selection rule

test('all returns the same array, with nothing outside it and no note', () => {
  const tools = [tool('a', 'curated'), tool('b', 'generated'), tool('api_call', 'gateway')];
  for (const lists of [undefined, { google: ['a'] }]) {
    const s = selectToolset(tools, 'all', lists);
    assert.equal(s.tools, tools, 'the input array itself');
    assert.equal(s.effective, 'all');
    assert.equal(s.outside, 0);
    assert.equal('note' in s, false);
  }
});

test('google keeps exactly the listed tools; a product without a list falls back to all with a note', () => {
  const tools = [tool('a', 'curated'), tool('b', 'generated'), tool('c', 'generated'), tool('api_call', 'gateway')];
  const s = selectToolset(tools, 'google', { google: ['c', 'a', 'not_a_tool'] });
  assert.deepEqual(s.tools.map((t) => t.name), ['a', 'c']);
  assert.equal(s.effective, 'google');
  assert.equal(s.outside, 2);
  assert.equal('note' in s, false);
  for (const lists of [undefined, {}, { google: [] }]) {
    const none = selectToolset(tools, 'google', lists);
    assert.equal(none.tools, tools);
    assert.equal(none.effective, 'all');
    assert.equal(none.note, 'toolset google is not defined for this product yet; showing all tools');
  }
  assert.equal(fallbackNote('google', 'undefined'), 'toolset google is not defined for this product yet; showing all tools');
});

test('curated keeps the curated and gateway tools (and untagged ones), drops generated tools and api_methods; none falls back', () => {
  const tools = [tool('a', 'curated'), tool('b', 'generated'), tool('api_methods', 'generated'), tool('api_search', 'gateway'), tool('api_call', 'gateway'), tool('plain')];
  const s = selectToolset(tools, 'curated', undefined);
  assert.deepEqual(s.tools.map((t) => t.name), ['a', 'api_search', 'api_call', 'plain']);
  assert.equal(s.outside, 2);
  const generatedOnly = [tool('b', 'generated'), tool('api_methods', 'generated')];
  const none = selectToolset(generatedOnly, 'curated', undefined);
  assert.equal(none.tools, generatedOnly);
  assert.equal(none.effective, 'all');
  assert.equal(none.note, 'toolset curated has no tools for this product (it has no hand-written or gateway tools); showing all tools');
});

test('api_methods inside a toolset lists only the methods whose tools are in it', async () => {
  const rows = [
    { method: 'x.a', tool: 'a', httpMethod: 'GET', kind: 'read', description: '' },
    { method: 'x.b', tool: 'b', httpMethod: 'GET', kind: 'read', description: '' },
  ];
  const list = tool('api_methods', 'generated', { handler: async () => rows });
  const tools = [tool('a', 'generated'), tool('b', 'generated'), list];
  const s = selectToolset(tools, 'google', { google: ['a', 'api_methods'] });
  const narrowed = s.tools.find((t) => t.name === 'api_methods');
  assert.notEqual(narrowed, list, 'a new tool; the original is not changed');
  assert.deepEqual(await narrowed.handler({}, {}), [rows[0]]);
  assert.match(narrowed.description, /In the toolset "google" it lists only the methods whose tools are in that toolset\.$/);
  assert.deepEqual(await list.handler({}, {}), rows);
});

test('withOrigin tags copies and leaves the input tools unchanged', () => {
  const input = [tool('a'), tool('b')];
  const tagged = withOrigin('generated', input);
  assert.deepEqual(tagged.map((t) => t.origin), ['generated', 'generated']);
  assert.equal(input.some((t) => 'origin' in t), false);
  assert.equal(tagged[0].handler, input[0].handler);
});

// ---------------------------------------------------------------------------
// The data: config/products.json, config/servers.json and the plugin files

test('every tool a listed toolset names exists in the plugin tool map, and the three copies of the list agree', () => {
  const products = readJson('config', 'products.json').products;
  const servers = readJson('config', 'servers.json').servers;
  let listed = 0;
  for (const [id, product] of Object.entries(products)) {
    const server = servers.find((s) => s.plugin === id);
    const fromProducts = Object.fromEntries(Object.entries(product.toolsets ?? {}).map(([k, v]) => [k, v.tools]));
    assert.deepEqual(server.toolsets ?? {}, fromProducts, `${id}: config/servers.json is stale (node scripts/gen-servers.mjs)`);
    const plugin = readJson('plugins', id, 'servers.json').servers[0];
    assert.deepEqual(plugin.toolsets ?? {}, fromProducts, `${id}: plugins/${id}/servers.json is stale (npm run build)`);
    const names = new Set(readJson('plugins', id, 'tool-map.json').map((t) => t.name.slice(`mcp__plugin_${id}_${server.name}__`.length)));
    for (const [toolset, list] of Object.entries(fromProducts)) {
      for (const name of list) {
        assert.ok(names.has(name), `${id}: toolset ${toolset} names ${name}, which is not in plugins/${id}/tool-map.json`);
        listed += 1;
      }
    }
  }
  assert.ok(listed >= GMAIL_GOOGLE.length);
  assert.deepEqual(products.gmail.toolsets.google.tools, GMAIL_GOOGLE);
});

test('the gmail google list names the official Google tool each one matches (or says why it is kept)', () => {
  const google = readJson('config', 'products.json').products.gmail.toolsets.google;
  const official = new Set(Object.values(google.matches).flat());
  // Google's Gmail MCP server (developers.google.com/workspace/gmail/api/reference/mcp) plus send_message, reply (2.19.3), get_draft and forward (2.20.0).
  for (const name of ['search_threads', 'get_thread', 'get_message', 'list_drafts', 'get_draft', 'create_draft', 'send_message', 'reply', 'forward', 'list_labels', 'create_label', 'label_thread', 'unlabel_thread', 'label_message', 'unlabel_message']) {
    assert.ok(official.has(name), `no tool of ours matches ${name}`);
  }
  assert.equal(google.source, 'https://developers.google.com/workspace/gmail/api/reference/mcp', 'the tools_list address answers 404 (checked 2026-10-31)');
  assert.deepEqual(google.matches.gmail_get_draft, ['get_draft']);
  assert.deepEqual(google.matches.gmail_send, ['send_message']);
  assert.deepEqual(google.matches.gmail_reply, ['reply']);
  assert.deepEqual(google.matches.gmail_forward, ['forward']);
  assert.deepEqual(google.matches.gmail_send_draft, []);
  assert.doesNotMatch(google.notes.gmail_send_draft, /no send tool/i);
  assert.match(google.notes.gmail_send_draft, /send_message/);
  // 1.39.0: create_label is the curated gmail_create_label; search_threads only gmail_search_threads (gmail_search searches
  // messages, so it is no longer in the list; the all and curated toolsets keep it).
  assert.deepEqual(google.matches.gmail_create_label, ['create_label']);
  assert.deepEqual(Object.entries(google.matches).filter(([, m]) => m.includes('search_threads')).map(([t]) => t), ['gmail_search_threads']);
  assert.ok(!google.tools.includes('gmail_search') && !google.tools.includes('gmail_users_labels_create'));
});

test('the gcalendar google list covers the 9 tools of Google\'s Calendar MCP server, and search_events says why it is a keyword search', () => {
  const google = readJson('config', 'products.json').products.gcalendar.toolsets.google;
  assert.deepEqual(google.tools, [
    'calendar_list_calendars',
    'calendar_list_events',
    'calendar_get_event',
    'calendar_suggest_time',
    'calendar_create_event',
    'calendar_update_event',
    'calendar_delete_event',
    'calendar_respond',
  ]);
  const official = new Set(Object.values(google.matches).flat());
  // developers.google.com/workspace/calendar/api/v3/reference/mcp (its toolset table; the tools_list address answers 404,
  // checked 2026-10-31).
  assert.equal(google.source, 'https://developers.google.com/workspace/calendar/api/v3/reference/mcp');
  for (const name of ['list_events', 'get_event', 'list_calendars', 'suggest_time', 'create_event', 'update_event', 'delete_event', 'respond_to_event', 'search_events']) {
    assert.ok(official.has(name), `no tool of ours matches ${name}`);
  }
  assert.equal(official.size, 9);
  assert.match(google.notes.calendar_list_events, /semantic search of the primary calendar with no public API/);
  // 1.40.0: the notes say what create and update still lack against Google's tools.
  assert.match(google.notes.calendar_create_event, /guest permissions/);
  assert.match(google.notes.calendar_update_event, /Keeps the duration when only start moves/);
});

test('the gdrive google list covers the 20 tools of Google\'s Drive, Docs, Sheets and Slides MCP servers', () => {
  const google = readJson('config', 'products.json').products.gdrive.toolsets.google;
  assert.equal(google.tools.length, 19);
  const official = new Set(Object.values(google.matches).flat());
  const expected = [
    // Drive (developers.google.com/workspace/drive/api/reference/mcp/tools_list)
    'search_files', 'list_recent_files', 'get_file_metadata', 'get_file_permissions', 'read_file_content', 'download_file_content', 'create_file', 'copy_file',
    // Docs, Sheets, Slides
    'read_doc', 'update_doc',
    'get_values', 'get_spreadsheet', 'update_spreadsheet', 'update_values', 'update_formulas', 'insert_dimension',
    'read_presentation', 'read_slide_page', 'read_slide_page_thumbnail', 'update_presentation',
  ];
  for (const name of expected) assert.ok(official.has(name), `no tool of ours matches ${name}`);
  assert.equal(official.size, 20);
  assert.deepEqual(google.matches.sheets_write_values, ['update_values', 'update_formulas']);
  assert.match(google.notes.drive_read_text, /PDF and image text is not read/);
  for (const curatedTool of ['drive_list_permissions', 'drive_copy_file', 'docs_get_document', 'sheets_get_spreadsheet', 'slides_get_presentation', 'slides_get_page']) {
    assert.ok(google.tools.includes(curatedTool), `${curatedTool} is in gdrive google list`);
  }
  for (const commentTool of ['docs_get_document', 'sheets_get_spreadsheet', 'slides_get_presentation', 'slides_get_page']) {
    assert.match(google.notes[commentTool], /commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED/);
  }
});

test("the gcloud google list covers the tools of Google's Cloud MCP servers for its APIs, without a shell command", () => {
  const google = readJson('config', 'products.json').products.gcloud.toolsets.google;
  assert.equal(google.tools.length, 74);
  assert.equal(google.source.length, 8);
  const official = new Set(Object.values(google.matches).flat());
  const expected = {
    resourcemanager: ['search_projects'],
    apikeys: ['apikeys_list_keys', 'apikeys_get_key', 'apikeys_get_key_string', 'apikeys_create_key', 'apikeys_update_key', 'apikeys_delete_key', 'apikeys_undelete_key', 'apikeys_lookup_key'],
    bigquery: ['list_dataset_ids', 'get_dataset_info', 'list_table_ids', 'get_table_info', 'execute_sql_readonly', 'execute_sql', 'get_query_results', 'cancel_job', 'get_job'],
    billing: [
      'get_billing_account', 'list_billing_accounts', 'create_billing_account', 'move_billing_account', 'get_iam_policy', 'set_iam_policy', 'test_iam_permissions',
      'get_project_billing_info', 'list_project_billing_info', 'list_prices', 'get_price', 'list_billing_account_prices', 'get_billing_account_price',
      'list_services', 'get_service', 'list_skus', 'get_sku',
      'list_billing_account_services', 'get_billing_account_service',
      'list_billing_account_sku_groups', 'get_billing_account_sku_group', 'list_billing_account_sku_group_skus', 'get_billing_account_sku_group_sku',
      'list_billing_account_skus', 'get_billing_account_sku',
      'list_sku_groups', 'get_sku_group', 'list_sku_group_skus', 'get_sku_group_sku',
    ],
    iam: ['list_deny_policies', 'get_deny_policy', 'create_deny_policy', 'update_deny_policy', 'delete_deny_policy', 'get_deny_policy_status', 'list_roles', 'get_role'],
    logging: ['list_log_entries', 'list_log_names', 'get_bucket', 'list_buckets', 'get_view', 'list_views'],
    monitoring: ['list_timeseries', 'query_range', 'get_alert_policy', 'list_alert_policies', 'get_alert', 'list_alerts', 'list_metric_descriptors', 'list_dashboards', 'get_dashboard'],
    storage: ['list_buckets', 'list_objects', 'create_bucket', 'delete_bucket', 'read_text', 'read_object', 'write_text', 'delete_object', 'get_object_metadata'],
  };
  for (const [area, names] of Object.entries(expected)) for (const name of names) assert.ok(official.has(name), `${area}: no tool of ours matches ${name}`);
  const expectedNames = Object.values(expected).flat();
  assert.equal(expectedNames.length - new Set(expectedNames).size, 1);
  assert.equal(official.size, 78);
  // Not copied: Google's shell-command tools would bypass the approval gate.
  assert.equal(google.tools.some((t) => /gcloud_command|bq_command/.test(t)), false);
  assert.equal(official.has('run_gcloud_command'), false);
  for (const name of ['cloud_project_iam_policy', 'bq_table_preview']) assert.deepEqual(google.matches[name], [], name);
  assert.match(google.notes.gcs_write_text, /does not replace an existing object unless overwrite is true/);
  assert.match(google.notes.iam_roles_list, /readonly login cannot run it/);
  assert.match(google.notes.billing_price_lookup, /billing_account_services, billing_account_sku_groups, billing_account_skus and billing_sku_groups/);
  assert.match(google.notes.logging_entries_list, /logging_log_names_list, logging_buckets and logging_views/);
  for (const tool of ['logging_log_names_list', 'logging_buckets', 'logging_views', 'billing_account_services', 'billing_account_sku_groups', 'billing_account_skus', 'billing_sku_groups']) {
    assert.match(google.notes[tool], /next_page_token/);
    assert.match(google.notes[tool], /no source here reports a pageSize maximum/);
  }
});

test('the gsc google list is a lean set: no official server, so every tool says why it is kept', () => {
  const google = readJson('config', 'products.json').products.gsc.toolsets.google;
  assert.deepEqual(google.tools, GSC_GOOGLE);
  assert.match(google.source, /^No official Google MCP server for Search Console was found/);
  for (const tool of google.tools) {
    assert.deepEqual(google.matches[tool], [], tool);
    assert.ok(typeof google.notes[tool] === 'string' && google.notes[tool].length > 10, `${tool} has a note`);
  }
  // The deletes, the property add and the generated duplicates stay in the all toolset.
  for (const name of ['sc_site_delete', 'sc_sitemap_delete', 'sc_site_add', 'searchcons_searchanalytics_query']) assert.equal(google.tools.includes(name), false, name);
  assert.match(google.notes.indexing_url_notifications_publish, /JobPosting or BroadcastEvent/);
});

test("the gchat google list covers the 9 tools of Google's Chat MCP server, with chat_list_members for list_memberships", () => {
  const google = readJson('config', 'products.json').products.gchat.toolsets.google;
  assert.deepEqual(google.tools, CHAT_GOOGLE);
  // Since 2.3.0 the parent page, which answers 200 and carries the tool table; .../mcp/tools_list answers 404 (curl,
  // 2026-11-01), as it does for Gmail and Calendar (2.2.0).
  assert.equal(google.source, 'https://developers.google.com/workspace/chat/api/reference/mcp');
  const official = new Set(Object.values(google.matches).flat());
  // developers.google.com/workspace/chat/api/reference/mcp
  for (const name of ['search_conversations', 'list_messages', 'search_messages', 'send_message', 'list_memberships', 'mark_as_read', 'mark_as_unread', 'get_notification_settings', 'update_notification_settings']) {
    assert.ok(official.has(name), `no tool of ours matches ${name}`);
  }
  assert.equal(official.size, 9);
  // The generated members list names the Chat app scopes (chat.bot, chat.import); the curated one stands in for it.
  assert.equal(google.tools.includes('chat_spaces_members_list'), false);
  assert.match(google.notes.chat_list_members, /chat\.bot/);
  assert.match(google.notes.chat_mark_read, /no public REST method/);
  // Since 2.3.0 the notification settings are curated too: Google's tool takes a conversation id and two enums, and so
  // does ours, where the generated tools took the raw name, updateMask and body.
  assert.match(google.notes.chat_get_notification_settings, /chat\.users\.spacesettings/);
  assert.equal(google.tools.includes('chat_spaces_space_notif_setting_get'), false);
  assert.equal(google.tools.includes('chat_spaces_space_notif_setting_patch'), false);
});

test("the gcontacts google list covers the 3 tools of Google's People MCP server, and leaves out the gateway", () => {
  const google = readJson('config', 'products.json').products.gcontacts.toolsets.google;
  assert.deepEqual(google.tools, CONTACTS_GOOGLE);
  assert.equal(google.source, 'https://developers.google.com/people/api/mcp/tools_list');
  assert.deepEqual(google.matches, { contacts_search_directory: ['search_directory_people'], contacts_search: ['search_contacts'], profile_me: ['get_user_profile'] });
  assert.equal(google.tools.includes('api_call'), false, 'no gateway method counts toward its scopes');
  assert.match(google.notes.contacts_search, /warm-up/);
});

test("the gclassroom google list covers 15 of the 16 tools of Google's Classroom MCP server; search_course_standards has no public method", () => {
  const google = readJson('config', 'products.json').products.gclassroom.toolsets.google;
  assert.deepEqual(google.tools, CLASSROOM_GOOGLE);
  assert.equal(google.source, 'https://developers.google.com/workspace/classroom/reference/mcp/tools_list');
  const official = new Set(Object.values(google.matches).flat());
  const expected = [
    'list_courses', 'list_course_work_summaries', 'get_course_work', 'create_course_work', 'update_course_work', 'list_course_work_submissions',
    'list_topics', 'create_topic', 'list_announcement_summaries', 'get_announcements', 'create_announcement',
    'get_course_work_rubric', 'create_course_work_rubric', 'get_course_roster', 'get_guardian_info',
  ];
  for (const name of expected) assert.ok(official.has(name), `no tool of ours matches ${name}`);
  assert.equal(official.size, 15);
  assert.equal(official.has('search_course_standards'), false);
  assert.match(google.notes.classroom_create_rubric, /search_course_standards, which has no public REST method/);
  assert.deepEqual(google.matches.classroom_get_course, []);
});

test('the gmeet and gapps google lists are lean sets: no official server, every tool says why it is kept', () => {
  const products = readJson('config', 'products.json').products;
  const names = { gmeet: 'Google Meet', gapps: 'Apps Script' };
  for (const [id, tools] of Object.entries(LEAN_GOOGLE)) {
    const google = products[id].toolsets.google;
    assert.deepEqual(google.tools, tools, id);
    assert.ok(google.source.startsWith(`No official Google MCP server for ${names[id]} was found`), id);
    for (const tool of tools) {
      assert.deepEqual(google.matches[tool], [], `${id}/${tool}`);
      assert.ok(typeof google.notes[tool] === 'string' && google.notes[tool].length > 10, `${id}/${tool} has a note`);
    }
  }
  // Kept out: the member and space deletes of Meet, the Apps Script deployment delete and the Marketplace licence reads.
  for (const name of ['meet_spaces_members_delete', 'meet_spaces_end_active_conference']) assert.equal(LEAN_GOOGLE.gmeet.includes(name), false, name);
  for (const name of ['appsscript_projects_deployments_delete', 'appsmarket_user_license_get', 'appsscript_projects_create']) assert.equal(LEAN_GOOGLE.gapps.includes(name), false, name);
  // Since 2.5.0 the redeploy is in it, and the create says why it is not the way to ship a new version.
  assert.equal(LEAN_GOOGLE.gapps.length, 10);
  assert.match(products.gapps.toolsets.google.notes.appsscript_projects_deployments_create, /NEW deployment/);
  // The kinds in the plugin tool maps: scripts.run is destructive, the rest as classified.
  const kindOf = (id, tool) => readJson('plugins', id, 'tool-map.json').find((t) => t.name === `mcp__plugin_${id}_${id}__${tool}`).kind;
  assert.equal(kindOf('gapps', 'appsscript_scripts_run'), 'destructive');
  assert.equal(kindOf('gmeet', 'meet_spaces_create'), 'write');
  assert.match(products.gapps.toolsets.google.notes.appsscript_scripts_run, /asks twice/);
});

test("the gtasks google list matches Google's Tasks MCP server and keeps lean extras", () => {
  const google = readJson('config', 'products.json').products.gtasks.toolsets.google;
  assert.deepEqual(google.tools, TASKS_GOOGLE);
  assert.equal(google.source, 'https://developers.google.com/workspace/tasks/reference/mcp');
  const official = new Set(Object.values(google.matches).flat());
  for (const name of ['list_task_lists', 'list_tasks', 'get_task', 'create_task', 'update_task', 'complete_task', 'uncomplete_task', 'delete_task']) {
    assert.ok(official.has(name), `no tool of ours matches ${name}`);
  }
  assert.deepEqual(google.matches.tasks_complete, ['complete_task', 'uncomplete_task']);
  for (const extra of ['tasks_tasks_move', 'tasks_tasklists_insert', 'keep_notes_list', 'keep_notes_get']) {
    assert.deepEqual(google.matches[extra], [], extra);
    assert.ok(typeof google.notes[extra] === 'string' && google.notes[extra].length > 10, `${extra} has a note`);
  }
  for (const name of ['tasks_tasklists_delete', 'tasks_tasks_clear', 'keep_notes_create', 'keep_notes_delete']) {
    assert.equal(TASKS_GOOGLE.includes(name), false, name);
  }
  const kindOf = (tool) => readJson('plugins', 'gtasks', 'tool-map.json').find((t) => t.name === `mcp__plugin_gtasks_gtasks__${tool}`).kind;
  assert.equal(kindOf('tasks_tasks_delete'), 'destructive');
  assert.equal(kindOf('tasks_complete'), 'write');
});

test('both registry loaders carry the toolsets: the CLI conversion of config/products.json and a plugin servers.json', () => {
  const reg = registryFromProducts(readJson('config', 'products.json'), ROOT);
  assert.deepEqual(reg.servers.find((s) => s.name === 'gmail').toolsets, { google: GMAIL_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gsc').toolsets, { google: GSC_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gchat').toolsets, { google: CHAT_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gcontacts').toolsets, { google: CONTACTS_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gclassroom').toolsets, { google: CLASSROOM_GOOGLE });
  for (const [id, tools] of Object.entries(LEAN_GOOGLE)) assert.deepEqual(reg.servers.find((s) => s.name === id).toolsets, { google: tools }, id);
  assert.deepEqual(reg.servers.find((s) => s.name === 'gtasks').toolsets, { google: TASKS_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gads').toolsets, { google: ADS_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'ganalytics').toolsets, { google: ANALYTICS_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gmerchant').toolsets, { google: MERCHANT_GOOGLE });
  for (const [id, tools] of Object.entries(BUSINESS_LEAN)) assert.deepEqual(reg.servers.find((s) => s.name === id).toolsets, { google: tools }, id);
  assert.deepEqual(reg.servers.find((s) => s.name === 'gfirebase').toolsets, { google: FIREBASE_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gai').toolsets, { google: AI_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gmaps').toolsets, { google: MAPS_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gsearch').toolsets, { google: SEARCH_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gadmin').toolsets, { google: ADMIN_GOOGLE });
  assert.deepEqual(reg.servers.find((s) => s.name === 'gplay').toolsets, { google: PLAY_GOOGLE });
  // Since 1.24.0 every product has a google list.
  assert.deepEqual(reg.servers.filter((s) => s.toolsets?.google === undefined).map((s) => s.name), []);
  // A product without toolsets gets no key (the same products.json, gfirebase's toolsets left out).
  const products = readJson('config', 'products.json');
  const { toolsets: _dropped, ...bare } = products.products.gfirebase;
  const without = registryFromProducts({ ...products, products: { ...products.products, gfirebase: bare } }, ROOT);
  assert.equal(without.servers.find((s) => s.name === 'gfirebase').toolsets, undefined);
  const plugin = loadRegistryFile(join(ROOT, 'plugins', 'gmail', 'servers.json'));
  assert.deepEqual(plugin.servers[0].toolsets, { google: GMAIL_GOOGLE });
});

/** Runs a copy of scripts/gen-servers.mjs on a products.json with one product, in a temp root. */
function genServers(product) {
  const root = tempDir('gsm-gen-servers-');
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'config'));
  cpSync(join(ROOT, 'scripts', 'gen-servers.mjs'), join(root, 'scripts', 'gen-servers.mjs'));
  const base = { title: 'X', description: 'X.', group: 'workspace-user', server: { name: 'gx', curated: null }, generated: [{ api: 'gmail', version: 'v1' }] };
  writeFileSync(join(root, 'config', 'products.json'), JSON.stringify({ products: { gx: { ...base, ...product } } }));
  const res = spawnSync(process.execPath, [join(root, 'scripts', 'gen-servers.mjs')], { encoding: 'utf8' });
  const out = join(root, 'config', 'servers.json');
  return { status: res.status, stderr: res.stderr, map: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : undefined };
}

test('gen-servers copies a valid toolset and rejects unknown or implicit names, unmatched tools and duplicates', () => {
  const ok = genServers({ toolsets: { google: { tools: ['a_b', 'c'], matches: { a_b: ['official_a'], c: [] }, notes: { c: 'why' } } } });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(ok.map.servers[0].toolsets, { google: ['a_b', 'c'] });
  const none = genServers({});
  assert.equal(none.status, 0, none.stderr);
  assert.equal('toolsets' in none.map.servers[0], false, 'a product without toolsets gets no key');

  const refused = [
    [{ lean: { tools: ['a'], matches: { a: ['x'] } } }, /unknown toolset "lean"/],
    [{ all: { tools: ['a'], matches: { a: ['x'] } } }, /"all" is implicit/],
    [{ curated: { tools: ['a'], matches: { a: ['x'] } } }, /"curated" is implicit/],
    [{ google: { tools: ['a'], matches: {} } }, /matches\["a"\] must list/],
    [{ google: { tools: ['a'], matches: { a: [] } } }, /needs a note/],
    [{ google: { tools: ['a', 'a'], matches: { a: ['x'] } } }, /lists a tool twice/],
    [{ google: { tools: [], matches: {} } }, /non-empty list/],
    [{ google: ['a'] }, /must be an object with tools and matches/],
    // source: a URL or a list of URLs; text only when no tool matches an official one.
    [{ google: { tools: ['a'], matches: { a: ['x'] }, source: 'Google has none' } }, /source must be a URL or a list of URLs$/m],
    [{ google: { tools: ['a'], matches: { a: ['x'] }, source: [] } }, /source must be a URL or a list of URLs/],
    [{ google: { tools: ['a'], matches: { a: ['x'] }, source: ['https://a', 'b'] } }, /source must be a URL or a list of URLs/],
    [{ google: { tools: ['a'], matches: { a: [] }, notes: { a: 'n' }, source: '  ' } }, /or text that says there is no official server/],
  ];
  for (const source of ['https://a.example/tools', ['https://a.example', 'https://b.example']]) {
    const res = genServers({ toolsets: { google: { tools: ['a'], matches: { a: ['x'] }, source } } });
    assert.equal(res.status, 0, res.stderr);
  }
  const lean = genServers({ toolsets: { google: { tools: ['a'], matches: { a: [] }, notes: { a: 'n' }, source: 'No official Google MCP server; a lean set chosen here.' } } });
  assert.equal(lean.status, 0, lean.stderr);
  assert.deepEqual(lean.map.servers[0].toolsets, { google: ['a'] }, 'the source stays in config/products.json');
  for (const [toolsets, message] of refused) {
    const res = genServers({ toolsets });
    assert.notEqual(res.status, 0, JSON.stringify(toolsets));
    assert.match(res.stderr, message);
    assert.equal(res.map, undefined, 'nothing is written');
  }
});

test('plugin manifests: every .mcp.json passes GSM_TOOLSET from the toolset option, which defaults to all', () => {
  const products = readJson('config', 'products.json').products;
  for (const id of Object.keys(products)) {
    const servers = readJson('plugins', id, '.mcp.json').mcpServers;
    for (const server of Object.values(servers)) assert.equal(server.env.GSM_TOOLSET, '${user_config.toolset}', id);
    const manifest = readJson('plugins', id, '.claude-plugin', 'plugin.json');
    assert.deepEqual(Object.keys(manifest.userConfig.toolset).sort(), ['default', 'description', 'options', 'title', 'type']);
    assert.equal(manifest.userConfig.toolset.type, 'string');
    assert.equal(manifest.userConfig.toolset.title, 'Toolset');
    assert.deepEqual(manifest.userConfig.toolset.options, ['all', 'google', 'curated']);
    assert.equal(manifest.userConfig.toolset.default, 'all');
    assert.match(manifest.userConfig.toolset.description, /^Which tools this server lists\. all: every tool \(the default\)\./);
  }
});

// ---------------------------------------------------------------------------
// The real server

/** The entry scripts/bundle.mjs writes for the gmail product: curated, generated and gateway tools, each tagged. */
function gmailEntry(dir) {
  const entry = join(dir, 'gmail-entry.mjs');
  const gateway = readJson('config', 'servers.json').servers.find((s) => s.name === 'gmail').gatewayApis;
  writeFileSync(
    entry,
    [
      `import { withOrigin } from '${dist('core/toolset.js')}';`,
      `import { buildTools as curatedTools } from '${dist('servers/gmail.js')}';`,
      `import { discoveryToolsFor, toolNamesOf } from '${dist('core/discovery/tools.js')}';`,
      `import { gatewayTools } from '${dist('core/gateway.js')}';`,
      `import { runServer } from '${dist('core/tools.js')}';`,
      `await runServer({ name: 'gmail', version: '0.0.0', buildTools: async (cfg) => {`,
      `  const curated = await curatedTools(cfg);`,
      `  return [`,
      `    ...withOrigin('curated', curated),`,
      `    ...withOrigin('generated', await discoveryToolsFor('gmail', cfg, toolNamesOf(curated))),`,
      `    ...withOrigin('gateway', gatewayTools({ product: 'gmail', group: 'workspace-user', apis: ${JSON.stringify(gateway)}, cfg })),`,
      `  ];`,
      `} });`,
      '',
    ].join('\n'),
  );
  return entry;
}

/**
 * A copy of the built gfirebase plugin whose servers.json lists no toolset, as a plugin of a product without a google
 * list is built (developer group). The bundled server reads the servers.json of its own plugin folder. Since 1.20.0
 * gfirebase has a list, so the test that needs a product without one strips it from a copy.
 */
function pluginWithoutList(dir, id) {
  const copy = join(dir, id);
  cpSync(join(ROOT, 'plugins', id), copy, { recursive: true });
  const file = join(copy, 'servers.json');
  const map = JSON.parse(readFileSync(file, 'utf8'));
  for (const server of map.servers) delete server.toolsets;
  writeFileSync(file, JSON.stringify(map, null, 2));
  return join(copy, 'servers', `${id}.mjs`);
}

/** The search console server (curated and generated; its google toolset is the lean list). */
function gscEntry(dir) {
  const entry = join(dir, 'gsc-entry.mjs');
  writeFileSync(
    entry,
    [
      `import { withOrigin } from '${dist('core/toolset.js')}';`,
      `import { buildTools as curatedTools } from '${dist('servers/searchconsole.js')}';`,
      `import { discoveryToolsFor, toolNamesOf } from '${dist('core/discovery/tools.js')}';`,
      `import { runServer } from '${dist('core/tools.js')}';`,
      `await runServer({ name: 'gsc', version: '0.0.0', buildTools: async (cfg) => {`,
      `  const curated = await curatedTools(cfg);`,
      `  return [...withOrigin('curated', curated), ...withOrigin('generated', await discoveryToolsFor('gsc', cfg, toolNamesOf(curated)))];`,
      `} });`,
      '',
    ].join('\n'),
  );
  return entry;
}

/** A server of curated and generated tools, as scripts/bundle.mjs writes its entry (no gateway). */
function curatedEntry(dir, name, module) {
  const entry = join(dir, `${name}-entry.mjs`);
  writeFileSync(
    entry,
    [
      `import { withOrigin } from '${dist('core/toolset.js')}';`,
      `import { buildTools as curatedTools } from '${dist(`servers/${module}.js`)}';`,
      `import { discoveryToolsFor, toolNamesOf } from '${dist('core/discovery/tools.js')}';`,
      `import { runServer } from '${dist('core/tools.js')}';`,
      `await runServer({ name: '${name}', version: '0.0.0', buildTools: async (cfg) => {`,
      `  const curated = await curatedTools(cfg);`,
      `  return [...withOrigin('curated', curated), ...withOrigin('generated', await discoveryToolsFor('${name}', cfg, toolNamesOf(curated)))];`,
      `} });`,
      '',
    ].join('\n'),
  );
  return entry;
}

/** A temp token folder with a fake token for the group that holds every scope the plugin's tools list. Fake values only. */
function fakeLogin(dir, plugin, group) {
  const tokenDir = join(dir, 'tokens');
  mkdirSync(tokenDir, { recursive: true });
  const scopes = [...new Set(readJson('plugins', plugin, 'tool-map.json').flatMap((t) => t.scopes ?? []))].sort();
  writeFileSync(join(tokenDir, `${group}.token.json`), JSON.stringify({ access_token: 'fake', refresh_token: 'fake', scope: scopes.join(' ') }));
  return tokenDir;
}

function childEnv(dir, tokenDir, extra = {}) {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GSM_') && k !== 'GOOGLE_APPLICATION_CREDENTIALS'));
  return { ...base, GSM_TOKEN_DIR: tokenDir, GSM_ALLOW_WRITES: 'true', APPDATA: join(dir, 'appdata'), CLOUDSDK_CONFIG: join(dir, 'gcloud'), ...extra };
}

async function withClient(entry, env, run) {
  const { Client } = await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/index.js')).href);
  const { StdioClientTransport } = await import(pathToFileURL(require.resolve('@modelcontextprotocol/sdk/client/stdio.js')).href);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry], env, stderr: 'pipe' });
  const client = new Client({ name: 'gsm-toolset-test', version: '0.0.0' });
  await client.connect(transport);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

const listTools = (client) => client.listTools().then((r) => r.tools.sort((a, b) => (a.name < b.name ? -1 : 1)));
const health = async (client) => JSON.parse((await client.callTool({ name: 'health', arguments: {} })).content[0].text);
const dumpCount = (entry, env) => {
  const res = spawnSync(process.execPath, [entry, '--dump-tools'], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout).tools;
};

test('runServer: unset and all list the same tools; google lists the gmail list and the runtime tools; health reports it', async () => {
  const dir = tempDir('gsm-toolset-run-');
  const entry = gmailEntry(dir);
  const tokenDir = fakeLogin(dir, 'gmail', 'workspace-user');

  const unset = await withClient(entry, childEnv(dir, tokenDir), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  const all = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'all' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(all.tools, unset.tools, 'all is the same list, names and schemas');
  assert.ok(unset.tools.length > 90, `${unset.tools.length} tools`);
  assert.equal('toolset' in unset.health, false, 'the default report has no toolset field');
  assert.equal('toolset' in all.health, false);

  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...GMAIL_GOOGLE, ...RUNTIME_OAUTH].sort());
  // The kept tools are the same tools: same schemas, descriptions and annotations.
  for (const t of google.tools) assert.deepEqual(t, unset.tools.find((u) => u.name === t.name), t.name);
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.tools.length - google.tools.length });

  const curated = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'curated' }), listTools);
  const curatedNames = curated.map((t) => t.name);
  for (const name of ['gmail_search', 'gmail_get_message', 'gmail_send_draft', 'api_search', 'api_describe', 'api_call', ...RUNTIME_OAUTH]) assert.ok(curatedNames.includes(name), name);
  assert.equal(curatedNames.some((n) => n.startsWith('gmail_users_') || n.startsWith('gmailpostm_') || n === 'api_methods'), false, curatedNames.join(', '));

  // The hook's tool map is built from every tool, whatever the toolset.
  const full = dumpCount(entry, childEnv(dir, tokenDir));
  assert.deepEqual(dumpCount(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' })), full);
  assert.deepEqual(dumpCount(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'curated' })), full);
  assert.ok(full.length > unset.tools.length - RUNTIME_OAUTH.length);
});

test('runServer: google on a product without a list shows every tool, and health and auth_status say why', async () => {
  const dir = tempDir('gsm-toolset-fallback-');
  const entry = pluginWithoutList(dir, 'gfirebase');
  const tokenDir = fakeLogin(dir, 'gfirebase', 'developer');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  assert.ok(unset.length > FIREBASE_GOOGLE.length + RUNTIME_OAUTH.length, `${unset.length} tools`);
  await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => {
    assert.deepEqual(await listTools(c), unset);
    const report = await health(c);
    assert.deepEqual(report.toolset, { requested: 'google', effective: 'all', outsideToolset: 0, note: 'toolset google is not defined for this product yet; showing all tools' });
    const status = (await c.callTool({ name: 'auth_status', arguments: {} })).content[0].text;
    assert.match(status, /Toolset: toolset google is not defined for this product yet; showing all tools\.$/);
  });
  const statusAll = await withClient(entry, childEnv(dir, tokenDir), async (c) => (await c.callTool({ name: 'auth_status', arguments: {} })).content[0].text);
  assert.equal(statusAll.includes('Toolset'), false, 'the default status line is unchanged');
});

test('runServer: google on gsc lists the lean list and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gsc-');
  const entry = gscEntry(dir);
  const tokenDir = fakeLogin(dir, 'gsc', 'searchconsole');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...GSC_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length });
});

test('runServer: google on gchat lists its 9 tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gchat-');
  const entry = curatedEntry(dir, 'gchat', 'gchat');
  const tokenDir = fakeLogin(dir, 'gchat', 'workspace-user');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...CHAT_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length });
});

test('runServer: google on gcontacts lists its 3 tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gcontacts-');
  const entry = curatedEntry(dir, 'gcontacts', 'gcontacts');
  const tokenDir = fakeLogin(dir, 'gcontacts', 'workspace-user');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), listTools);
  assert.deepEqual(google.map((t) => t.name), [...CONTACTS_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  for (const name of CONTACTS_GOOGLE) assert.equal(google.find((t) => t.name === name).annotations.readOnlyHint, true, name);
});

test('runServer: google on gclassroom lists its 19 tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gclassroom-');
  const entry = curatedEntry(dir, 'gclassroom', 'gclassroom');
  const tokenDir = fakeLogin(dir, 'gclassroom', 'workspace-user');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), listTools);
  assert.deepEqual(google.map((t) => t.name), [...CLASSROOM_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
});

test('runServer: google on gads lists its 4 reads, 2 narrow mutations, and the runtime tools, with the same schemas as all; ads_mutate is hidden', async () => {
  const dir = tempDir('gsm-toolset-gads-');
  const entry = curatedEntry(dir, 'gads', 'gads');
  const tokenDir = fakeLogin(dir, 'gads', 'business');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  assert.ok(unset.some((t) => t.name === 'ads_mutate'));
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...ADS_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  for (const name of ['ads_list_customers', 'ads_search', 'ads_resource_metadata', 'ads_search_stream']) {
    assert.equal(google.tools.find((t) => t.name === name).annotations.readOnlyHint, true, name);
  }
  for (const name of ['ads_create_label', 'ads_create_text_asset']) {
    assert.equal(google.tools.find((t) => t.name === name).annotations.readOnlyHint, false, name);
  }
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length });
});

test('runServer: google on ganalytics lists its 12 tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-ganalytics-');
  const entry = curatedEntry(dir, 'ganalytics', 'ganalytics');
  const tokenDir = fakeLogin(dir, 'ganalytics', 'business');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...ANALYTICS_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  for (const w of ['ga_annotation_create', 'ga_custom_dimension_create', 'ga_key_event_create']) {
    assert.equal(google.tools.find((t) => t.name === w).annotations.readOnlyHint, false, w);
  }
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length });
});

test('runServer: google on gfirebase lists its 38 tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gfirebase-');
  const entry = curatedEntry(dir, 'gfirebase', 'gfirebase');
  const tokenDir = fakeLogin(dir, 'gfirebase', 'developer');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...FIREBASE_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  for (const name of ['firestore_get_document', 'firestore_list_documents', 'firestore_query_collection', 'remoteconfig_get_template', 'auth_get_users']) {
    assert.equal(google.tools.find((t) => t.name === name).annotations.readOnlyHint, true, name);
  }
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length });
});

test('runServer: google on gai lists its 6 tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gai-');
  const entry = curatedEntry(dir, 'gai', 'gai');
  const tokenDir = fakeLogin(dir, 'gai', 'cloud');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...AI_GOOGLE, ...RUNTIME_OAUTH].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  for (const name of ['vertex_generate_content', 'vertex_count_tokens', 'vertex_embed_content']) assert.equal(google.tools.find((t) => t.name === name).annotations.readOnlyHint, true, name);
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length });
});

test('runServer: google on gmaps (API key) lists its 4 tools and health, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gmaps-');
  const entry = curatedEntry(dir, 'gmaps', 'gmaps');
  const tokenDir = join(dir, 'tokens');
  mkdirSync(tokenDir, { recursive: true });
  // A fake key (never sent: tools/list and health only).
  const env = (extra = {}) => childEnv(dir, tokenDir, { GSM_API_KEY: 'fake-key-for-tools-list', ...extra });
  const unset = await withClient(entry, env(), listTools);
  const google = await withClient(entry, env({ GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  const MAPS_RUNTIME = ['auth_login', 'auth_setup_client', 'auth_status', 'health'];
  assert.deepEqual(google.tools.map((t) => t.name), [...MAPS_GOOGLE, ...MAPS_RUNTIME].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  for (const name of MAPS_GOOGLE) assert.equal(google.tools.find((t) => t.name === name).annotations.readOnlyHint, true, name);
  const hidden = readJson('config', 'products.json').products.gmaps.credentialOverrides.streetviewpublish.methods.length;
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length + hidden - google.tools.length });
  assert.equal(JSON.stringify(google.health).includes('fake-key-for-tools-list'), false, 'health never shows the key');
});

test("the gsearch google list: Google's three Developer Knowledge tools, and a lean set for the APIs no official server covers", () => {
  const google = readJson('config', 'products.json').products.gsearch.toolsets.google;
  assert.deepEqual(google.tools, SEARCH_GOOGLE);
  assert.equal(google.source, 'https://developerknowledge.googleapis.com/mcp');
  assert.deepEqual([...new Set(Object.values(google.matches).flat())].sort(), ['answer_query', 'get_documents', 'search_documents']);
  for (const tool of SEARCH_GOOGLE.slice(3)) {
    assert.deepEqual(google.matches[tool], [], tool);
    assert.match(google.notes[tool], /^No official Google MCP server covers/, tool);
  }
  const kindOf = (tool) => readJson('plugins', 'gsearch', 'tool-map.json').find((t) => t.name === `mcp__plugin_gsearch_gsearch__${tool}`).kind;
  // answerQuery is a POST that Google marks read-only, and a read here since D2 (1.24.2): every tool of the list is a read.
  for (const tool of SEARCH_GOOGLE) assert.equal(kindOf(tool), 'read', tool);
  assert.match(google.notes.developerk_v1_answer_query, /read-only/);
});

test('the gadmin google list is a lean set: no official server, every tool says why it is kept; two writes, no delete', () => {
  const google = readJson('config', 'products.json').products.gadmin.toolsets.google;
  assert.deepEqual(google.tools, ADMIN_GOOGLE);
  assert.equal(ADMIN_GOOGLE.length, 12, '10 since 1.23.0, plus admin_group_get and admin_orgunit_get since 2.4.0');
  assert.ok(google.source.startsWith('No official Google MCP server for Google Workspace administration'));
  for (const tool of ADMIN_GOOGLE) {
    assert.deepEqual(google.matches[tool], [], tool);
    assert.ok(typeof google.notes[tool] === 'string' && google.notes[tool].length > 10, tool);
  }
  const kindOf = (tool) => readJson('plugins', 'gadmin', 'tool-map.json').find((t) => t.name === `mcp__plugin_gadmin_gadmin__${tool}`).kind;
  for (const tool of ADMIN_GOOGLE) assert.equal(kindOf(tool), ['admin_user_set_suspended', 'admin_group_member_add'].includes(tool) ? 'write' : 'read', tool);
  for (const name of ['admin_user_delete', 'admin_group_delete', 'admin_member_remove', 'admin_orgunit_delete']) assert.equal(ADMIN_GOOGLE.includes(name), false, name);
});

/** A server of generated tools only, as scripts/bundle.mjs writes its entry. */
function generatedEntry(dir, name) {
  const entry = join(dir, `${name}-entry.mjs`);
  writeFileSync(
    entry,
    [
      `import { withOrigin } from '${dist('core/toolset.js')}';`,
      `import { discoveryToolsFor } from '${dist('core/discovery/tools.js')}';`,
      `import { runServer } from '${dist('core/tools.js')}';`,
      `await runServer({ name: '${name}', version: '0.0.0', buildTools: async (cfg) => withOrigin('generated', await discoveryToolsFor('${name}', cfg, [])) });`,
      '',
    ].join('\n'),
  );
  return entry;
}

test('the gtm, gyoutube and gbusiness google lists are lean sets: no official server, every tool says why it is kept', () => {
  const products = readJson('config', 'products.json').products;
  const names = { gtm: 'Google Tag Manager', gyoutube: 'YouTube', gbusiness: 'Google Business Profile' };
  for (const [id, tools] of Object.entries(BUSINESS_LEAN)) {
    const google = products[id].toolsets.google;
    assert.deepEqual(google.tools, tools, id);
    assert.ok(google.source.startsWith(`No official Google MCP server for ${names[id]} was found`), id);
    for (const tool of tools) {
      assert.deepEqual(google.matches[tool], [], `${id}/${tool}`);
      assert.ok(typeof google.notes[tool] === 'string' && google.notes[tool].length > 10, `${id}/${tool} has a note`);
    }
  }
  const kindOf = (id, tool) => readJson('plugins', id, 'tool-map.json').find((t) => t.name === `mcp__plugin_${id}_${id}__${tool}`).kind;
  // The writes of the lists, and every other tool a read; no delete is in any of them. Since 1.26.3 (the destructive
  // rule) publishing, the workspace-consuming version and the whole-video update are destructive: they ask twice.
  const writes = ['youtube_comments_insert', 'mbinfo_locations_patch'];
  const destructive = ['tagmgr_accts_ctrs_ws_create_ver', 'gtm_publish_version', 'youtube_videos_update'];
  for (const [id, tools] of Object.entries(BUSINESS_LEAN)) {
    for (const tool of tools) assert.equal(kindOf(id, tool), destructive.includes(tool) ? 'destructive' : writes.includes(tool) ? 'write' : 'read', `${id}/${tool}`);
  }
  for (const name of ['tagmgr_accts_ctrs_ws_tags_delete', 'youtube_videos_delete', 'mbinfo_locations_delete']) {
    assert.equal(Object.values(BUSINESS_LEAN).flat().includes(name), false, name);
  }
  assert.match(products.gtm.toolsets.google.notes.gtm_publish_version, /runs it/);
  assert.match(products.gbusiness.toolsets.google.notes.mbaccount_accounts_list, /declares business\.manage/);
});

test('runServer: google on gtm, gyoutube and gbusiness lists the lean list and the runtime tools, with the same schemas as all', async () => {
  for (const [id, tools] of Object.entries(BUSINESS_LEAN)) {
    const dir = tempDir(`gsm-toolset-${id}-`);
    // gtm has a hand-written tool since 2.14.0, so its entry carries the curated module as well.
    const entry = id === 'gtm' || id === 'gyoutube' ? curatedEntry(dir, id, id) : generatedEntry(dir, id);
    const tokenDir = fakeLogin(dir, id, 'business');
    const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
    const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
    assert.deepEqual(google.tools.map((t) => t.name), [...tools, ...RUNTIME_OAUTH].sort(), id);
    for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), `${id}/${t.name}`);
    assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length }, id);
  }
});

test("the gmerchant google list covers the 13 tools of Google's Merchant API MCP server; fetch_data_source is a write (D2)", () => {
  const google = readJson('config', 'products.json').products.gmerchant.toolsets.google;
  assert.deepEqual(google.tools, MERCHANT_GOOGLE);
  assert.equal(google.source, 'https://developers.google.com/merchant/api/guides/agentic-tools/merchant-data-mcp');
  const official = new Set(Object.values(google.matches).flat());
  for (const name of [
    'get_product_by_name', 'list_products', 'report_search', 'list_data_sources', 'get_data_source', 'create_data_source', 'fetch_data_source',
    'get_file_upload', 'list_accounts', 'list_account_issues', 'list_programs', 'list_aggregate_product_statuses', 'get_automatic_improvements',
  ]) {
    assert.ok(official.has(name), `no tool of ours matches ${name}`);
  }
  assert.equal(official.size, 13);
  const kindOf = (tool) => readJson('plugins', 'gmerchant', 'tool-map.json').find((t) => t.name === `mcp__plugin_gmerchant_gmerchant__${tool}`).kind;
  assert.equal(kindOf('merch_accts_data_sources_create'), 'write');
  // Google says fetch triggers processing, so it is a write here since D2 (1.24.2), and it asks first.
  assert.equal(kindOf('merchantap_accts_sources_fetch'), 'write');
  assert.match(google.notes.merchantap_accts_sources_fetch, /triggers processing/);
  assert.match(google.notes.merchantap_accts_sources_fetch, /D2/);
  const writes = ['merch_accts_data_sources_create', 'merchantap_accts_sources_fetch'];
  for (const tool of MERCHANT_GOOGLE.filter((t) => !writes.includes(t))) assert.equal(kindOf(tool), 'read', tool);
});

test('runServer: google on gmerchant (service account key) lists its 13 tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gmerchant-');
  const entry = generatedEntry(dir, 'gmerchant');
  const { generateKeyPairSync } = await import('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const tokenDir = join(dir, 'tokens');
  mkdirSync(tokenDir, { recursive: true });
  const keyFile = join(dir, 'key.json');
  writeFileSync(keyFile, JSON.stringify({ type: 'service_account', client_email: 'sa@test-project.iam.gserviceaccount.com', private_key: privateKey, private_key_id: 'k1' }));
  // What `gsm setup-service-account` stores: the key's path (a throwaway key in the temp folder).
  writeFileSync(join(tokenDir, 'service-account.json'), JSON.stringify({ keyFile, clientEmail: 'sa@test-project.iam.gserviceaccount.com', savedAt: '2026-10-30T00:00:00Z' }));
  const env = (extra = {}) => childEnv(dir, tokenDir, extra);
  const unset = await withClient(entry, env(), listTools);
  const google = await withClient(entry, env({ GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  const runtime = google.tools.map((t) => t.name).filter((n) => !MERCHANT_GOOGLE.includes(n));
  assert.deepEqual(google.tools.map((t) => t.name).filter((n) => MERCHANT_GOOGLE.includes(n)).sort(), [...MERCHANT_GOOGLE].sort());
  for (const name of runtime) assert.ok(name === 'health' || name.startsWith('auth_'), `only runtime tools besides the list: ${name}`);
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  // outsideToolset counts every defined tool outside the list, also those the key's fixed scopes never register (the
  // Manufacturer Center and CSS tools), so it is more than the difference of the two lists.
  assert.equal(google.health.toolset.requested, 'google');
  assert.equal(google.health.toolset.effective, 'google');
  assert.ok(google.health.toolset.outsideToolset >= unset.length - google.tools.length);
});

test('runServer: google on gsearch (API key) and gadmin lists the list and the runtime tools, with the same schemas as all', async () => {
  // gsearch: the curated psi_run and the generated tools, the apikey group (a fake key, never sent: tools/list and
  // health only). Since 2.13.0 the product has a hand-written tool, so the entry carries both parts.
  const sdir = tempDir('gsm-toolset-gsearch-');
  const sentry = curatedEntry(sdir, 'gsearch', 'gsearch');
  const stokens = join(sdir, 'tokens');
  mkdirSync(stokens, { recursive: true });
  const senv = (extra = {}) => childEnv(sdir, stokens, { GSM_API_KEY: 'fake-key-for-tools-list', ...extra });
  const sall = await withClient(sentry, senv(), listTools);
  const sgoogle = await withClient(sentry, senv({ GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(sgoogle.tools.map((t) => t.name).filter((n) => SEARCH_GOOGLE.includes(n)).sort(), [...SEARCH_GOOGLE].sort());
  for (const t of sgoogle.tools) assert.deepEqual(t, sall.find((u) => u.name === t.name), t.name);
  for (const t of sgoogle.tools) assert.ok(SEARCH_GOOGLE.includes(t.name) || t.name === 'health' || t.name.startsWith('auth_') || t.name.startsWith('account'), `only runtime tools besides the list: ${t.name}`);
  assert.equal(sgoogle.health.toolset.effective, 'google');

  // gadmin: the curated Workspace admin tools and the generated ones, the admin group.
  const adir = tempDir('gsm-toolset-gadmin-');
  const aentry = curatedEntry(adir, 'gadmin', 'workspace-admin');
  const atokens = join(adir, 'tokens');
  mkdirSync(atokens, { recursive: true });
  // What setup-admin stores, with every scope the plugin's tools list (fake values; the key file is never read here, only its existence checked).
  const adminScopes = [...new Set(readJson('plugins', 'gadmin', 'tool-map.json').flatMap((t) => t.scopes ?? []))].sort();
  const akey = join(adir, 'admin-key.json');
  writeFileSync(akey, JSON.stringify({ type: 'service_account', client_email: 'sa@test-project.iam.gserviceaccount.com' }));
  writeFileSync(join(atokens, 'workspace-admin.scopes.json'), JSON.stringify({ subject: 'admin@example.com', scopes: adminScopes, profile: 'custom', keyFile: akey }));
  const aall = await withClient(aentry, childEnv(adir, atokens), listTools);
  const agoogle = await withClient(aentry, childEnv(adir, atokens, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  const listed = agoogle.tools.map((t) => t.name).filter((n) => ADMIN_GOOGLE.includes(n)).sort();
  assert.deepEqual(listed, [...ADMIN_GOOGLE].sort());
  for (const t of agoogle.tools) assert.deepEqual(t, aall.find((u) => u.name === t.name), t.name);
  for (const t of agoogle.tools) assert.ok(ADMIN_GOOGLE.includes(t.name) || t.name === 'health' || t.name.startsWith('auth_') || t.name.startsWith('account'), `only runtime tools besides the list: ${t.name}`);
  assert.equal(agoogle.health.toolset.effective, 'google');
});

test('runServer: google on gplay (service account key) lists its 18 configured tools and the runtime tools, with the same schemas as all', async () => {
  const dir = tempDir('gsm-toolset-gplay-');
  const entry = curatedEntry(dir, 'gplay', 'gplay');
  const { generateKeyPairSync } = await import('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const tokenDir = join(dir, 'tokens');
  mkdirSync(tokenDir, { recursive: true });
  const keyFile = join(dir, 'key.json');
  writeFileSync(keyFile, JSON.stringify({ type: 'service_account', client_email: 'sa@test-project.iam.gserviceaccount.com', private_key: privateKey, private_key_id: 'k1' }));
  writeFileSync(join(tokenDir, 'service-account.json'), JSON.stringify({ keyFile, clientEmail: 'sa@test-project.iam.gserviceaccount.com', savedAt: '2026-10-30T00:00:00Z' }));
  const env = (extra = {}) => childEnv(dir, tokenDir, extra);
  const unset = await withClient(entry, env(), listTools);
  const google = await withClient(entry, env({ GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name).filter((n) => PLAY_GOOGLE.includes(n)).sort(), [...PLAY_GOOGLE].sort());
  for (const name of google.tools.map((t) => t.name).filter((n) => !PLAY_GOOGLE.includes(n))) assert.ok(name === 'health' || name.startsWith('auth_'), `only runtime tools besides the list: ${name}`);
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  assert.equal(google.health.toolset.effective, 'google');
});

test('runServer: google on gtasks and gapps lists the configured google list and the runtime tools, with the same schemas as all', async () => {
  // gmeet left the pure-generated path in 2.6.0; gapps gained curated appsscript_get_content for Q038; gtasks gained tasks_complete in 2.19.3.
  const entries = [
    ['gtasks', TASKS_GOOGLE, (dir) => curatedEntry(dir, 'gtasks', 'gtasks')],
    ['gapps', LEAN_GOOGLE.gapps, (dir) => curatedEntry(dir, 'gapps', 'gapps')],
  ];
  for (const [id, tools, makeEntry] of entries) {
    const dir = tempDir(`gsm-toolset-${id}-`);
    const entry = makeEntry(dir);
    const tokenDir = fakeLogin(dir, id, 'workspace-user');
    const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
    const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
    assert.deepEqual(google.tools.map((t) => t.name), [...tools, ...RUNTIME_OAUTH].sort(), id);
    for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), `${id}/${t.name}`);
    assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length }, id);
  }
});

test('runServer: google on gmeet lists its 11 tools and the runtime tools (2.6.0)', async () => {
  const dir = tempDir('gsm-toolset-gmeet-');
  const entry = curatedEntry(dir, 'gmeet', 'meet');
  const tokenDir = fakeLogin(dir, 'gmeet', 'workspace-user');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...LEAN_GOOGLE.gmeet, ...RUNTIME_OAUTH].sort());
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), t.name);
  for (const name of ['meet_find_conference', 'meet_get_transcript']) assert.equal(google.tools.find((t) => t.name === name).annotations.readOnlyHint, true, name);
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: unset.length - google.tools.length });
  // The curated toolset holds the two hand-written tools and nothing else.
  const curated = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'curated' }), listTools);
  assert.deepEqual(curated.map((t) => t.name), ['meet_find_conference', 'meet_get_transcript', ...RUNTIME_OAUTH].sort());
});

test('runServer: gbusiness gains four v4 reads and two v1alpha reads (all 59 -> 65, google stays 20, curated 11)', async () => {
  const dir = tempDir('gsm-toolset-gbusiness-');
  const entry = curatedEntry(dir, 'gbusiness', 'gbusiness');
  const tokenDir = fakeLogin(dir, 'gbusiness', 'business');
  const unset = await withClient(entry, childEnv(dir, tokenDir), listTools);
  assert.equal(unset.length, 65, 'all: 59 baseline + 4 curated v4 reads + 2 v1alpha edit-status reads');
  for (const name of GBUSINESS_READS) assert.ok(unset.some((t) => t.name === name), `${name} is in all`);
  const expectedOutside = unset.length - (4 + RUNTIME_OAUTH.length); // 53 generated methods and api_methods

  const google = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(google.tools.map((t) => t.name), [...BUSINESS_LEAN.gbusiness, ...RUNTIME_OAUTH].sort(), 'the 13 names stay pinned and google stays 20');
  for (const t of google.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), `${t.name}: unchanged in all and google`);
  assert.deepEqual(google.health.toolset, { requested: 'google', effective: 'google', outsideToolset: 65 - 20 });

  const curated = await withClient(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'curated' }), async (c) => ({ tools: await listTools(c), health: await health(c) }));
  assert.deepEqual(curated.tools.map((t) => t.name), [...GBUSINESS_READS, ...RUNTIME_OAUTH].sort(), 'curated: four reads and seven runtime tools');
  for (const t of curated.tools) assert.deepEqual(t, unset.find((u) => u.name === t.name), `${t.name}: unchanged in all and curated`);
  assert.equal(curated.health.toolset.effective, 'curated', 'no fallback to all now that the product has curated tools');
  assert.equal('note' in curated.health.toolset, false, 'the old curated fallback note is no longer emitted');
  assert.deepEqual(curated.health.toolset, { requested: 'curated', effective: 'curated', outsideToolset: expectedOutside });
  assert.equal(expectedOutside, 54, 'the 53 generated per-method tools and api_methods are outside curated');
  const toolMap = readJson('plugins', 'gbusiness', 'tool-map.json');
  for (const t of unset.filter((u) => !curated.tools.some((c) => c.name === u.name))) {
    const row = toolMap.find((r) => r.name === `mcp__plugin_gbusiness_gbusiness__${t.name}`);
    assert.ok(row && (row.methodId || t.name === 'api_methods'), `${t.name} is a generated tool or api_methods`);
  }

  // The hook's tool map still classifies every tool whatever the toolset.
  const full = dumpCount(entry, childEnv(dir, tokenDir));
  assert.equal(full.length, 67, 'the tool map holds the 65 registered tools and two unregistered setup tools');
  for (const t of unset) assert.ok(full.some((r) => r.name === t.name || r.name.endsWith(`__${t.name}`)), `${t.name} is classified by the hook`);
  assert.deepEqual(dumpCount(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'google' })), full);
  assert.deepEqual(dumpCount(entry, childEnv(dir, tokenDir, { GSM_TOOLSET: 'curated' })), full);
});
