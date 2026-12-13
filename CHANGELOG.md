# Changelog

All notable changes to the npm package `google-services-mcps`. Each release has a matching GitHub release (`vX.Y.Z`), whose notes are the entry below. Versions 0.1.0 to 0.1.2 are listed on the GitHub releases page.

## 2.20.0 - 2026-12-13

### Added & Fixed: Curated `gmail_get_draft` / `gmail_forward` + unscoped Discovery `scopeOverrides`
- **`gmail` (`src/servers/gmail.ts`, `src/servers/gmail-mime.ts`, `config/products.json`, `docs/products/gmail.md`):** Added `gmail_get_draft` (`read`, matching `get_draft` in Google's Gmail MCP server, returning decoded text/HTML bodies with charset decoding, `max_body_chars`, `include_html`, and attachment metadata) and `gmail_forward` (`destructive`, matching `forward`, reading the original message and attachments before `ctx.gate()`, formatting `Fwd:` subject and forwarded headers/body without threading, and supporting optional note, `include_attachments`, and local attachments). Added both to `gmail.toolsets.google` (17 tools) and added a `gmail.users.drafts.get` method note.
- **Unscoped Discovery `scopeOverrides` (`config/products.json`):** Added `scopeOverrides` for the four OAuth/admin Discovery APIs whose snapshots omit `scopes`:
  - `gadmin` (`cloudidentity.userinvitations`): `cloud-identity.userinvitations`, `cloud-platform` (keeps `userinvitations.send`/`cancel` out of `readonly` DWD setups while `readwrite`/`full` still cover all 5 methods).
  - `gyoutube` (`youtube.thirdPartyLinks`): `youtube`, `youtube.force-ssl` (keeps `thirdPartyLinks.insert`/`update`/`delete`/`list` out of `readonly` logins while `readwrite`/`full` still cover all 4 methods).
  - `gfirebase` (`firebasehosting.operations`): `cloud-platform`, `firebase` (keeps `operations.cancel`/`delete`/`list` out of `readonly` logins while `readwrite`/`full` still cover all 3 methods).
  - `gcontacts` (`health.shl`): `googlehealth.profile.readonly` (ensures `health_shl_m_get_shl_manifest` and `health_shl_r_get` stay gated behind `--with health` via `scopePolicy.optional.health`).

## 2.19.3 - 2026-12-13

### Changed: Official Google MCP parity for `gmail`, `gtasks`, and `gads` `toolset: google`
- **`gmail` (`config/products.json`, `src/servers/gmail.ts`, `docs/products/gmail.md`):** Added `gmail_send` (`matches: ["send_message"]`) and `gmail_reply` (`matches: ["reply"]`) to `toolsets.google` (15 tools), keeping `gmail_send_draft` for sending existing drafts, and removed stale `"Google's Gmail MCP server has no send tool"` claims from `gmail_send`/`gmail_reply` descriptions and `gmail_send_draft` notes.
- **`gtasks` (`config/products.json`, `docs/products/gtasks.md`):** Replaced the stale `"No official Google MCP server for Google Tasks or Google Keep was found"` claim with Google's official `tasksmcp.googleapis.com/mcp/v1` reference (`https://developers.google.com/workspace/tasks/reference/mcp`), added `tasks_complete` (`matches: ["complete_task", "uncomplete_task"]`), and populated official `matches` and notes across the 11 `toolsets.google` tools.
- **`gads` (`config/products.json`, `src/servers/gads.ts`, `docs/products/gads.md`):** Added narrow mutation wrappers `ads_create_label` (`matches: ["labels_manage_labels"]`) and `ads_create_text_asset` (`matches: ["assets_create_asset"]`)—both defaulting `validate_only: true` and gated by `allow_writes`—to `toolsets.google` (6 tools) and updated `resource://release-notes` `tools.googleToolset`.

## 2.19.2 - 2026-12-13

### Fixed: Multi-account union tool registration, pre-call scope guard, scope visibility, and upload discovery hints
- **Multi-Account Union Registration & Pre-Call Scope Guard (`src/core/tools.ts`):** OAuth servers (`ACCOUNT_GROUPS`) now compute `unionGrant()` across all signed-in accounts at startup, `onSignedIn`, `auth_status`, and `account_set_default` (which also calls `forgetUserClients()`), so a `readonly` default account never hides write/send tools covered by a secondary `readwrite` account. Added an OAuth pre-call `isGranted` guard inside `withAccount(...)` before `prepare`, `describeTarget`, `gate`, and `handler` that immediately refuses calls when the resolved active account lacks the required scope, naming the active account, required scopes, and any other signed-in accounts that satisfy the scope.
- **Per-Account Scope & Tool-Coverage Visibility (`src/core/tools.ts`, `src/core/health.ts`):** Added non-secret `scopeNames` and `coveredTools`/`totalTools` to `accounts_list` (preserving numeric `scopes`), appended per-account scope counts and tool coverage to `auth_status` (preserving the exact `"0 tool(s) loaded now, N registered in total."` prefix), and added optional `scopes` and `accountTools` (`{ covered, hidden }`) to `loginHealth`/`serverHealth` (preserving `report.tools`) so `health(account: "...")` distinguishes `readonly` from `readwrite` accounts.
- **Gateway & `api_methods` Discovery Hints (`src/core/gateway.ts`, `src/core/discovery/tools.ts`):** Expanded `CURATED_METHOD_HINTS` to cover all 34 skipped `mediaUpload` methods across all 23 servers (naming curated wrappers where present or noting when Discovery leaves a `mediaUpload` method without a curated wrapper), enriched `scopeRefusal` with the active account and covering signed-in accounts, and returned a structured zero-match hint in `api_methods(contains: ...)` pointing to `resource://<server>/tools-index`, matching skipped uploads, and `api_search` when present.

## 2.19.1 - 2026-12-12

### Added & Fixed: Gmail draft update/scope/curated hints and Google Chat attachment upload
- **`gmail` (`src/servers/gmail.ts`):** Added curated `gmail_update_draft` (`drafts.update` with shared draft composer helper) alongside `gmail_create_draft` and `gmail_send_draft`, and added `https://www.googleapis.com/auth/gmail.send` to `gmail_send`'s accepted scopes so send-only grants also register cleanly.
- **`gateway` & `api_methods` UX Hints (`src/core/gateway.ts`, `src/core/discovery/tools.ts`):** Removed misleading `gmail.users.messages.send` / `gmail` examples from `api_search` / `api_describe` / `api_call` schemas, clarified that `api_methods` excludes curated/upload tools, and added targeted curated-tool hints (e.g. `gmail_send`, `gmail_reply`, `gmail_create_draft`, `gmail_update_draft`, `gmail_send_draft`, `chat_upload_attachment`, `drive_create_file`, `youtube_upload_video`) in `resolveMethod` when gateway `api_call` rejects a non-gateway method.
- **`gchat` Attachment Upload (`src/servers/gchat.ts`, `src/servers/local-files.ts`):** Extracted shared `multipartRelatedStream`, added curated `chat_upload_attachment` (`chat.media.upload` up to 200 MB with protected-path check & SHA-256 preview), and added optional `attachments` (`attachment_data_ref`) support to `chat_send_message`.
- **Live Probe Script (`scripts/verify-live.mjs`):** Read package version dynamically, respect `--account <email>` via `health.login.loggedIn`, and added the `gadmin` read probe.

## 2.19.0 - 2026-12-12

### Added: Full MCP resources, workflow prompts, live probe runner, and curated E2E upgrades across MCPs
- **Universal MCP Resources & Prompts + Live E2E Probe Script (`core`):** Mounted `resource://<server>/guide`, `resource://<server>/tools-index`, `<server>_quickstart`, and `SKILL.md`-derived workflow MCP prompts on all 23 servers (`src/core/server-guides.ts`, `src/core/tools.ts`, `scripts/bundle.mjs`), and added opt-in read-only `scripts/verify-live.mjs` for live Google API checks.
- **`gdrive` Task Parity (`drive_copy_file`, `drive_list_permissions`, `docs_get_document`, `sheets_get_spreadsheet`, `slides_get_presentation`, `slides_get_page`):** Replaced the 6 raw generated tools in `toolset: google` with task-shaped wrappers returning extracted text/metadata and supporting native `comments_included` (`commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED`, with required Docs tabs/inline suggestions flags), plus flat `prepare`-previewed file copy and compact permission summaries.
- **`gcloud` Curated Infrastructure Reads:** Added 8 read wrappers (`cloudrun_services_list`, `cloudrun_service_get`, `compute_instances_list`, `compute_instance_get`, `sql_instances_list`, `sql_instance_get`, `gke_clusters_list`, `gke_cluster_get`) to `src/servers/cloud-ops.ts` and `toolset: google` (bringing `google` to 74 configured / 81 registered tools, well within Antigravity's limit).
- **`gyoutube` & `gtasks` Curated Modules:** Added `src/servers/gyoutube.ts` (`youtube_search_videos`, `youtube_get_video`, `youtube_upload_video` destructive multipart upload with SHA-256 preview and `checkLocalFile` path guard, and `youtube_set_thumbnail`) and `src/servers/gtasks.ts` (`tasks_list_all`, `tasks_complete` with title `prepare` preview, and `keep_list_notes` scoped via `keep.notes.list` optional part).
- **`gcontacts`, `gcalendar` & `gads` Parity:** Added `contacts_search_other` and `contacts_list_groups` to `gcontacts`; added `guests_can_modify`, `guests_can_invite_others`, and `guests_can_see_other_guests` to `calendar_create_event` / `calendar_update_event` / `calendar_get_event` (`Q046`); and added task-shaped `ads_create_label` & `ads_create_text_asset` (defaulting `validate_only: true`, supporting `login_customer_id`) to `gads`.

## 2.18.0 - 2026-11-20

### Added & Fixed across the 23 MCP servers and core runtime
- **Auth, multi-account health, CLI & installers (PR-01):** Added per-call `account` selection to `health` (`accounts_list` / named account grant & expiry reporting), persisted `refresh_token_expires_in` expiry metadata, serialized concurrent token refreshes per token file (single-flight lock/dedup), normalized `gsm doctor` tool-alias checks to short names, added `--token-dir` to `install`, added read-only `gsm audit`, narrowed non-Claude installer safety notes, and revealed all any-of scopes with `+N more` in `gen-capabilities`.
- **Discovery, schemas & approvals (PR-02):** Stripped `readOnly: true` fields from generated Discovery request schemas (`schemaToZod`), and added People `targetQueryDefaults` approval previews.
- **gadmin (PR-03):** Suppressed `gadmin` tools until a DWD key exists, cached DWD admin JWT assertions per setup/subject with clock skew, reloaded tools/curated client immediately after in-chat `auth_setup_admin`, and pinned in-chat admin profile guidance.
- **gdrive (PR-04):** Added Sheets scope guard to `drive_read_text`, `scopeOverrides` for `drivelabels.v2`, `corpora=allDrives` with 400 fallback + `incomplete_search` on `drive_search`, temp-cached export pagination for `drive_download`, and read-only `prepare` preview on `drive_update_file`.
- **gmaps (PR-05):** Added Street View Publish dual API-key + OAuth bearer route + standalone `gsm login` / `groupScopes` support, plus 4 curated Weather v1 reads (`maps_weather_history`, `maps_weather_alerts`, `maps_weather_minutes`, `maps_weather_tile`).
- **gads (PR-06):** Added curated `ads_search_stream` (`SearchStream`) read to `toolset: google`, per-call `login_customer_id` header support on generated and gateway Ads tools, and 4 read-only MCP reference resources (`resource://discovery-document`, `metrics`, `segments`, `release-notes`).
- **gai (PR-07):** Added `document_ocr` & `audio_track_extraction` (`embedContentConfig`), `instances` on `vertex_count_tokens`, and `model_armor_config` on `vertex_generate_content` (with UNVERIFIED live REST caveats noted).
- **gbusiness (PR-08):** Added Business Information `v1alpha` `getExtended` tools, 4 curated v4 reads (`mbreviews_list`, `mbreviews_get`, `mblocalposts_list`, `mblocalposts_get`), and regression coverage for narrow `mbinfo_locations_patch` bodies.
- **gcloud (PR-09):** Added call-time & PreToolUse-hook SQL DDL/DML destructive escalation for `bigquery.jobs.query` (preserving `kind: write` in `tool-map.json`), moved `bq_query_read` dry runs to `jobs.query`, and added 7 curated Logging and Cloud Billing read wrappers.
- **gmeet & gclassroom (PR-10):** Fixed `meet_get_transcript` meeting-code filter (`space.meeting_code = ...` vs `space.name`), classified Meet/Classroom direct member-adds as `destructive`, and added call-time & PreToolUse-hook destructive escalation for `meet.spaces.patch` with `config.accessType: OPEN`.
- **gapps (PR-11):** Added opt-in read-only `previewProjectId` code-version preview on `appsscript_scripts_run`, curated paginated/file-filtered `appsscript_get_content` (`file_name`, `include_source`, `offset`, `max_chars`), dashboard grant setup docs, and accurate tool counts.
- **ganalytics (PR-12):** Added curated `ga_custom_dimension_create` and `ga_key_event_create` (`prepare` previews, `analytics.edit`) plus `gaadmin_props_key_events_list` to `toolset: google` (12 tools matching all 13 `google-analytics-mcp` README tools).
- **gplay, gsearch, gcalendar, gfirebase, gmerchant (PR-13):** Trimmed unsafe write/edit-id tools from `gplay`'s `google` toolset and added 4 Developer Reporting reads, added curated `crux_record` and `crux_history` reads to `gsearch`, pinned `send_updates=none` default & Calendar Developer Preview notes, and updated Firebase Hosting / Merchant parity caveats.

## 2.17.0 - 2026-11-01

### Added: `ga_get_metadata`, which answers a metadata question instead of returning the catalogue
- The generated `gadata_props_get_meta` returned Google's whole field catalogue - every standard and custom dimension and metric, each with a long description - and cut it off at the result limit, so the custom fields, the answer to "what can I report on", were lost (adversarial review of ganalytics, F2). The new hand-written `ga_get_metadata` takes the property id, answers the custom dimensions and metrics by default (the API name a report takes, the display name, the category and a short description, 300 characters), and takes `search`, `category`, `limit` (25 by default) and `offset`. `custom_only: false` asks for Google's whole catalogue; fields that do not fit the result limit are left out of the larger list, and `next_offset` counts only the fields shown.
- The generated tool keeps its own name in `all` and `curated`; in the `google` toolset the new tool takes its place, as it does the same method better. `ga_run_report` and the structured query fields now point at `ga_get_metadata`.

### Fixed (docs): the counts and the tool descriptions
- The page said 75 tools; the server registers 83. It said "five hand-written tools", and its counts disagreeing with the skill and the capability page (the review saw 82 against 84). All say what the server registers, and the page names the new tool.

### Not changed
- No tool's kind, scope, name or request: every existing tool's map entry is byte-identical, `ga_get_metadata` is the one addition, a read with the `analytics` and `analytics.readonly` scopes the generated tool already listed, so `gsm scopes` asks for the same scopes in every case (compared across the business group: no scope URL added or removed). `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- Verified and left as they are: a large report no longer loses its `row_count` and `next_offset`, which `reportAnswer` puts first and sizes with the result limit since 1.28.0/1.29.0, and a test pins it (review F1).
- Reported, not changed: `ga_get_metadata` was not run against live Google; its request shape comes from Discovery (`analyticsdata.properties.getMetadata`) and its answer shape from the response schema.

### Tests
- tests/analytics-parity.test.mjs: the custom-only answer (the standard field absent, a long description cut, whitespace folded), the whole catalogue with `custom_only: false`, search and category, paging with `limit` and `offset` and `next_offset`, the notes for no match and for the property having no custom fields, and the tool's scopes. tests/curated-contract.test.mjs: two `ga_get_metadata` rows against `analyticsdata.properties.getMetadata` (165 curated tools). tests/toolset.test.mjs and tests/curated.test.mjs follow the new list and count.

## 2.16.1 - 2026-11-01

### Fixed: the YouTube quota note, which was off by a factor of 100
- The `google` toolset's search note said "Each call costs 100 units of the project's daily YouTube quota", and the plugin's skill said the same. Google's quota page says the opposite: "The search.list and videos.insert methods have their own quota buckets", "Each of these methods has a default daily limit of 100 per day", and "The quota cost is 1 per call" (https://developers.google.com/youtube/v3/determine_quota_cost, checked 2026-11-01). Both now say that, and the page adds the costs of the calls that are expensive (videos.update, comments.insert and captions.list 50, liveChatMessages.list 5).

### Fixed (docs): what cannot be done here, and the comments example
- The page said the plugin "manages captions" and that 125 tools were registered; captions are listed only (their text is a download, which is a media method), 132 tools register, and neither videos, thumbnails nor caption tracks can be uploaded, because those are media uploads the per-method tools and the gateway both skip. The page now says so, names the methods, and points to a hand-written upload tool as its own change.
- Its example "Show the top 10 comments on my last video. No prompt" contradicted its own login note: a `readonly` login cannot read comment threads (`youtube.force-ssl` has no read-only form). The example says which login it needs.

### Not changed
- No tool's kind, scope, name, request or toolset list: the `google` list is still 17 tools and `gsm scopes` asks for the same scopes in every case. `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- Verified and left as they are: `videos.update` has been destructive since 1.26.3 and the note tells a caller to send the whole part (F1); `liveStreams.list` never returns the stream key, which `src/core/credential-fields.ts` redacts (`IngestionInfo.streamName`, F2); the four `reports.query` parameters Discovery marks "required: true" are required in the tool since 1.30.1 (`requiredByText`), and the parameter descriptions are no longer clipped, so `channel==CHANNEL_ID` and `channel==MINE` are in them (F6).
- Reported, not changed: video, thumbnail and caption uploads (F4) want a hand-written tool with a local path and a gate, like Play's bundle upload, and that is its own change; the `all` toolset still lists the junk methods the review named (`youtube_tests_insert`, the server-streamed live chat method, four unscoped `third_party_links` writes), because removing them is narrowing.

### Tests
- No test change: the suite pins the lists, the kinds and the counts, and all of them are unchanged (npm test 1482 tests, 1479 pass, 3 skipped).

## 2.16.0 - 2026-11-01

### Added: the reads a Business Profile change needs, in the `google` toolset
- The list could not complete its own documented example. Changing a location's primary category needs the category id, and a location's attribute values, what Google has changed and whether the profile is verified are the questions a listing owner asks most (adversarial review of gbusiness, C). Five reads join the list, and the noisy single-metric performance tool leaves it: `mbinfo_categories_list`, `mbinfo_attributes_list`, `mbinfo_locations_get_attributes`, `mbinfo_get_google_updated` and `mbveri_locations_merchant_state` (getVoiceOfMerchantState), plus `mbaccount_accounts_admins_list`. The list is 13 tools.
- `bpperf_loc_get_dai_met_tim_seri` leaves the list because its 15-argument shape (six date parts and five `dailySubEntityType` fields, which Google's own text calls unsupported) is covered by `bpperf_locations_time_series`, which takes one metric or several and was already in the list. The generated tool stays in `all` and `curated`, so nothing is removed from the product.
- The plugin's skill now walks the category change (list the categories, read the location, patch `categories.primaryCategory`) and names `getGoogleUpdated` and the Voice of Merchant state.

### Fixed (docs): what the plugin does not cover, and why
- The page said 52 tools; the server registers 59. It now says plainly that reviews, local posts and media are not covered, and why: they live in the older My Business API v4, which Google does not list in its Discovery directory, and its direct Discovery URL (`https://mybusiness.googleapis.com/$discovery/rest?version=v4`) answered 404 on 2026-11-01, so no snapshot can be made here; adding v4 also needs an `include` list and a decision on where those tools belong. It also says why the flat performance call left the `google` list and that the 15-argument form stays in `all`.

### Not changed
- No tool's kind, scope, name or request: the map is byte-identical, `gsm scopes` for the business group asks for the same scopes in every case (compared: no scope URL added or removed), and `tool-aliases.json` is untouched. The frozen files and the goldens have no diff.
- Verified and left as they are: `admins.create`, `admins.patch`, `locations.transfer` and admin deletes have been destructive since 1.26.3, so they ask twice (review F6). Parameters Google's text marks "Required." — `readMask` and the masks on the Business Information reads — are required in the tools since 1.30.1 (`requiredByText`), checked on the snapshot's own text. `business.manage` and the `Not covered:` line came with 1.24.1 and 1.32.0.
- Reported, not changed: a body object still strips fields the snapshot does not know (review F11), which could matter for a newer Location field named in `updateMask`; nothing was run against live Google.

### Tests
- tests/toolset.test.mjs (the 13-tool `google` list and every one of their kinds), tests/toolset-scopes.test.mjs (13 requirements, a readonly login covers none of them), tests/not-covered.test.mjs (the `Not covered:` line now says 13 tools).

## 2.15.0 - 2026-11-01

### Added: a manager account per call, and customer ids as the Ads UI shows them
- The manager account Google Ads calls act through was one setting for the whole session (`GSM_ADS_LOGIN_CUSTOMER_ID`), so reaching a direct account and a manager's client, or two managers, needed a config change and a restart (adversarial review of gads, G3). `ads_search`, `ads_resource_metadata` and `ads_mutate` now take `login_customer_id`, sent as Google's `login-customer-id` header for that call only; without it the configured account applies, as before.
- `customer_id` and `login_customer_id` are taken with or without dashes, and as a number: the Ads UI shows `123-456-7890` and Google's own tools strip the dashes, where this suite refused them (G9). A value that is not digits is still refused before any request, with a message that says dashes are allowed.

### Added: an `ads_mutate` approval that lists every operation
- The approval for a big mutate batch was the raw arguments as pretty-printed JSON, cut at 2,000 characters, so about 14 removals filled it and later operations went unseen (G5). The approval the server shows now lists one line per operation - the verb, the resource key and the target, with the update mask for an update - removals first, then the remaining count, then a per-operation tally. The request sent is the body built from the same operations, unchanged.
- A dynamic tool's approval is built in the handler (`ctx.gate`), because `prepare` runs only for a write or destructive tool; the consent hook's own line is built from the raw arguments and is still cut at 2,000 characters, so the improvement is in the server's form and in the audit line. The page says so.

### Fixed (docs): what the `google` list says, and the count
- Its `ads_search` note said "The manager account is GSM_ADS_LOGIN_CUSTOMER_ID, not a per-call login_customer_id", which this release makes false. The page said 331 tools; the server registers 338. Both are corrected, and the page documents `login_customer_id` and what the approve step shows.

### Not changed
- No tool's kind, scope, name or toolset list: the map is byte-identical and the generated and gateway Ads tools still send the configured manager account (a per-call id there is a separate change). `gsm scopes` asks for the same scopes in every case (`adwords` only, in every profile and toolset). `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- Reported, not changed: `ads_search` paging (`page_token` and `next_page_token`) was already added in 1.41.4, and the row cap of 500 is documented. Nothing here was run against live Google Ads; the header and the request shapes come from Google's tools and Discovery.

### Tests
- tests/ads.test.mjs: customer ids with dashes and as numbers, the exact path they build; `login_customer_id` on all three tools, its header, and the refusal before any request; `summariseOperations` (removals first, the update mask, the 15-line cap with the rest counted, and a malformed operation named rather than guessed at); the mutate approval's lines and tally; the mutation checks fail without the change. tests/ads-parity.test.mjs: the new argument on the three shapes.

## 2.14.0 - 2026-11-01

### Added: `gtm_publish_version`, whose approval says what goes live
- Publishing a container version is the one Tag Manager action that reaches every visitor of a site, and its approval showed one path (`{"path":"accounts/1/containers/2/versions/3"}`): no container name, no version name, no idea what the version changes (adversarial review of gtm, F1). The new hand-written `gtm_publish_version` reads the container, the version and the live version in `prepare` and puts what it found in the approval: the container's name and its GTM-XXXX public id, the version's id, name and notes, the tags, triggers and variables that are added, changed or removed against what is live now (by id, comparing the entities with the fields that carry no change left out), and the Custom HTML tags and Custom JavaScript variables it would put on the page.
- It takes `container` (`accounts/{account}/containers/{container}`), `version` (the id, such as 7, or the full path) and an optional `fingerprint`. Without one, the fingerprint comes from the version it read, so a version that changed after the approval is refused by Google instead of published unread. It publishes exactly the path it approved.
- A destructive call, so it asks twice, and it asks under `confirmation: destructive-only` too, where the generated tool's write ran with no prompt. A login that holds only `tagmanager.publish` can still use it: the reads that fail are listed in the approval as `unread` instead of failing the call, and the publish request stays exact.
- In the `google` toolset it takes the place of the generated publish tool, which stays in `all` and `curated`.

### Added: the Tag Manager reads a publish needs, in the `google` toolset
- It could not inspect the version it publishes, find a container from a GTM-XXXX id, or see a workspace's status (review C): `tagmgr_accounts_containers_versions_get`, `tagmgr_accounts_containers_lookup`, `tagmgr_accounts_containers_workspaces_get` and `tagmgr_accts_ctrs_ws_get_status` join it, 17 tools in all.

### Fixed (docs and wording): what a version does, and what set-latest does not
- The `create_version` note said "nothing goes live" and left out the rest: Discovery says it "Creates a Container Version from the entities present in the workspace, deletes the workspace", so the note now says the workspace goes (review F2). The product page said "setting the latest version also changes what is live"; Google's text is "Sets the latest version used for synchronization of workspaces when detecting conflicts and errors", so it does not. The page's counts, its publish row (destructive since 1.26.3) and its `google` list description are corrected.

### Not changed
- No tool's kind or request: the map gains one entry (`gtm_publish_version`, destructive, `tagmanager.publish`) and the generated publish tool keeps its own. `gsm scopes` asks for the same scopes in every case — the `google` list already held a publish tool, so the readwrite login asked for `tagmanager.publish` before this change too (compared for the whole business group: no scope URL added or removed, only counts move). `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- One "Not covered:" line appears: `gtm readonly curated`. The `curated` toolset is now the hand-written publish and the gateway, and `tagmanager.publish` has no read-only form, so a `readonly` login covers none of that product's tools. The `google` and `all` toolsets still cover their reads.
- Reported, not changed: whether Google still serves Tag Manager API v1, which the gateway reaches, is UNVERIFIED (its reference pages answered 404 on 2026-10-30, and data/discovery holds only v2); the page now says so. `gtm_publish_version` was not run against live Google.

### Tests
- tests/gtm-parity.test.mjs: the path checks and their refusals, `diffVersions` (added, removed, changed, counts, and the fields a diff ignores), `customCode`, the prepare preview (container, version, live, changes, custom code and the fingerprint from the version), the handler publishing exactly the approved path with the approved fingerprint, a caller fingerprint, and the `unread` case where every read is refused. tests/curated-contract.test.mjs: two `gtm_publish_version` rows against the container, version, live and publish methods, with `tagmanager.v2` added to its documents (164 curated tools). tests/toolset.test.mjs, tests/toolset-scopes.test.mjs, tests/not-covered.test.mjs and tests/curated.test.mjs follow the new list and the new not-covered line.

## 2.13.0 - 2026-11-01

### Added: `psi_run`, which answers a page-speed question instead of returning Lighthouse
- The generated `pagespeed_pagespeedapi_runpagespeed` returned Google's whole Lighthouse report: about 150 audits come before `lighthouseResult.categories`, so the runtime's result limit cut the category scores off, and the answer to "how fast is this page" was lost (adversarial review of gsearch, F1). The new hand-written `psi_run` runs one PageSpeed Insights analysis and leads with what a caller asks for: the category scores as 0 to 100 (`performance`, `accessibility`, `best_practices`, `seo`, null for a category that did not run), the field data Google has from real visitors (Core Web Vitals at the 75th percentile and their rating), the six lab metrics with Lighthouse's display text and number, and the worst opportunities with the time or bytes each would save. `include_raw` adds Google's whole report as `raw`, which the runtime shapes as before.
- Its arguments are the URL, `strategy` (mobile or desktop, Google's default), `categories` (Performance only by default, as Google does), `locale`, `top_opportunities` (5 by default, 0 for none) and `include_raw`. It sends only parameters Discovery lists, with `category` repeated once per category. A Lighthouse `runtimeError` is an error with Google's message, not an empty answer, and an answer without field data says why (too little traffic for CrUX).
- It matches no tool of Google's Developer Knowledge MCP server and the note says so; in the `google` toolset it takes the place of the generated PageSpeed tool, which stays in `all` and `curated`.

### Fixed: the `curated` toolset of gsearch reaches all 15 APIs
- gsearch has no place for gateway tools beyond the two its `gateway` list held (Developer Knowledge v1alpha and the legacy Safe Browsing v4), so the `curated` toolset could not reach PageSpeed, CrUX, Web Risk, Knowledge Graph, Custom Search, Fact Check, Civic Information, Digital Asset Links, Version History or the other report APIs (review F2). The `gateway` list now names every API the product generates, at the version it generates, so `api_search`, `api_describe` and `api_call` reach all of them.

### Fixed: `project_readiness` covers the APIs gsearch calls
- The apikey group's list held six services, so the readiness check said nothing about Custom Search, Developer Knowledge, Fact Check Tools, Civic Information, Digital Asset Links, Web Fonts, Version History, the two experience reports or the Accelerated Mobile Pages URL API (review F9). It now lists all sixteen.

### Fixed (docs): the gsearch page's claims
- It said the answer tool asks first; `answerQuery` is a read since 1.24.2, and the toolset note that leaked the internal label "D2" now says why it does not ask. It said the plugin has no hand-written tools (it has `psi_run` since this release) and that the gateway holds 2 APIs (now all 15). docs/USING.md carried the same "still asks first" sentence.

### Not changed
- No other tool's kind, scope, name, request or toolset list: every existing tool's map entry is byte-identical (`psi_run` is the one addition, a read with the `openid` scope Discovery lists), and the generated tool is untouched in `all` and `curated`. `gsm scopes` is byte-identical for every group, profile and toolset: gsearch is in the apikey group, which has no profiles. `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- Reported, not changed: the generated tools of this product still return raw JSON (only `psi_run` projects its answer); `psi_run` was not run against live Google, so its request shape comes from Discovery and its answer shape from Google's response schemas.

### Tests
- tests/search-parity.test.mjs: the summary (scores, field data, lab metrics, opportunities in order, the note for the default category, no raw report, the key only in the query and never in the answer), the arguments sent (categories repeated, strategy, locale, `top_opportunities`), `include_raw` adding the report with the same summary, no field data, a Lighthouse runtime error, and the refusals before any request. tests/curated-contract.test.mjs: two `psi_run` rows against `pagespeedonline.pagespeedapi.runpagespeed` with `pagespeedonline.v5` added to the documents it checks (163 curated tools). tests/curated.test.mjs, tests/toolset.test.mjs (the `google` list and the runServer check), tests/method-notes.test.mjs, tests/gateway.test.mjs (411 gateway APIs), tests/kinds-destructive.test.mjs (the gateway now carries `bulkCheck`).

## 2.12.1 - 2026-11-01

### Fixed: every Street View Publish tool says it cannot work here
- gmaps is in the API key group: it holds an API key and has no Google sign-in. Google's Street View Publish API needs an API key **and** an OAuth 2.0 access token (https://developers.google.com/streetview/publish/first-app: "After you have your API key and access token", and its samples send both `?key=YOUR_API_KEY` and `authorization: Bearer YOUR_ACCESS_TOKEN`), and every method of the API lists the OAuth scope `streetviewpublish` in Discovery. So all 14 Street View Publish tools are expected to be refused, and nothing said so (adversarial review of gmaps, F2). Each of their descriptions now carries the fact, through the product's `methodNotes` in config/products.json, and the product page has a "Street View Publish" section that says it plainly, including that uploading imagery needs a media upload the suite does not offer either.
- No tool was removed and no kind, scope or name changed: the 14 tools stay listed and keep their kinds, and only their descriptions grow.

### Fixed (docs): what Google publishes for `resolve_names` and `resolve_maps_urls`
- Four places said those two tools of Google's Maps Grounding Lite server "have no public API". Google does publish a REST surface (`POST https://mapstools.googleapis.com/v1:resolveNames`, the review cites its REST reference), but its Discovery document is not public — it answered 403 on 2026-11-01 — and the only documented authorization is the OAuth scope `maps-platform.mapstools`, which this API-key product cannot ask for. The product page, docs/USING.md, the `google` toolset note and the module comment now say that instead. The tools are still not built: a snapshot needs the document, and the group has no OAuth.

### Fixed (docs): the gmaps product page
- It said Street View uploads and place autocomplete need `allow_writes`; autocomplete has been a read since 1.24.2. It also offered "upload Street View imagery" as a reason to install, which cannot work. Both are corrected.

### Not changed
- No tool's kind, scope, name, request or toolset list. `plugins/gmaps/tool-map.json`, every other plugin's `tool-map.json` and `tool-aliases.json` are byte-identical, the frozen files and the goldens have no diff, and `gsm scopes` asks for the same scopes in every case. tools/list changes only in the descriptions of the 14 Street View tools and of the four `places_places_get` texts that carry the note.
- Reported, not changed: the Weather API's Discovery document (public; checked 2026-11-01) has no address, place id, date or hour parameter, so `maps_lookup_weather` is not missing them; the official `lookup_weather` does the geocoding on its own server. The same document lists four methods the tool does not cover (`history.hours.lookup`, `publicAlerts.lookup`, `forecast.minutes.lookup`, `mapTypes.mapTiles.lookupMapTile`), which want their own change. The five Places/area POST reads the review asked for are already reads since 1.26.3 and the Places field masks since 1.30.0.

### Tests
- tests/method-notes.test.mjs: all 14 Street View Publish methods carry the note in their tool descriptions (each under the 2,048-character limit), no other gmaps tool carries it, and the plugin's servers.json holds exactly the same notes. tests/maps-parity.test.mjs: the `google` list's note now names the REST surface and its OAuth scope instead of saying "no public API".

## 2.12.0 - 2026-11-01

### Added: `androidpub_upload_bundle`, so a new build can be released
- The per-method tools leave out every media-upload method (`src/core/discovery/tools.ts` skips them, and `api_call` refuses them), and Play's `edits.bundles.upload` is one of them: a new Android App Bundle could not reach a track by any route, so "release a build" was impossible from here (adversarial review of gplay, F3). The new hand-written tool does that one step: it takes a package name, the full path of an `.aab` and, optionally, an `edit_id`, a `track`, the release's status, `user_fraction`, a name and release notes, and `commit`.
  - It creates an edit when none is given (or uses the one given), uploads the file as a stream through the media-upload endpoint (`uploadType=media`, `Content-Type: application/octet-stream`), reads the track, writes the new version code at the front of the track's releases (the releases already there are kept, never cleared), and commits the edit only when `commit` is true. Without it the edit stays open and the answer says how to finish it: `androidpub_edits_commit` publishes, `androidpub_edits_delete` drops it, and Google discards an edit nobody commits.
  - A staged rollout is `release_status: "inProgress"` with `user_fraction` (0 to 1); a call with one and not the other is refused before any request, as is a file that is not `.aab` and a path in the folder that holds the Google sign-in data.
  - It works its approval out in `prepare`: the file (path, size, SHA-256), the track and the releases it holds right now, the release that would be added, and what committing does. The SHA-256 is of the local file, read in chunks. A write: it asks first, and a call with `commit: true` is gated as destructive (publishing is), so it asks twice.

### Fixed (docs): the build upload, the zero-touch tools and a stale kind
- The product page said nothing about uploading, so `androidpub_edits_commit` could never be reached with a build of your own. It now describes the new tool, names the classic flow it completes, and gives an example.
- The page listed `androidpub_edits_commit` as a plain write; it has been destructive since 1.26.3.
- The 27 `androiddeviceprovisioning` tools are described: Google's Discovery document for that API lists no scope, so they load at any profile and with any key, but the key's token does not ask for `androidworkzerotouchemm` or `androidworkprovisioning`, and Google answers 403 (review F4). Making them work needs a `scopeOverrides` entry that would add those scopes to the key's single token request, where one refused scope fails every request of the product; that is reported for the owner and not done.

### Not changed
- No tool's kind, scope, name or request: the tool map gains one entry (`androidpub_upload_bundle`, a write, with `androidpublisher`), and every other entry is byte-identical. The `google` toolset still lists its 16 tools. `gsm scopes` asks for the same scopes in every case but one: with the `curated` toolset, `readwrite` and `full` now list `androidpublisher`, because the new tool needs it — the same scope the key already asks for, so no login asks Google for anything new, and the generated service-account scope list is unchanged (`node scripts/gen-service-account-scopes.mjs --check`: 13 scopes). Only the counts move (`curated` 9 → 10 tools). `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- `src/servers/cloud-http.ts` takes `PUT` among the methods a curated tool may send: the track update is a PUT, as Discovery says. Nothing else in that module changed.

### Reported, not changed
- The review's F1 (Vitals `query` reads) was fixed in 1.26.3, and F2 (`getServiceAccount` as a write) in 1.26.2. F5's kinds are the decision of 1.26.3: `edits.commit`, `orders.refund`, the external-transaction refund, `basePlans.migratePrices` (and `batchMigratePrices`) and `androidmanagement.devices.issueCommand` all ask twice; the AMAPI command is destructive for every command type, so the per-type rule the review suggested is not needed. F6's paging is already solved by the shaping of 1.28.0, which moves `next_page_token` to the front of a result; a test now proves it for these answers. Still open and reported: the `google` list's Publishing half (the review would drop `androidpub_edits_tracks_list` and `androidpub_reviews_reply` and add the Vitals reads), the Reporting limits in the reviews and vitals descriptions (F8), the service-account key's 12 fixed scopes (F9, touches `auth.ts`), and whether the Games and Smart Device Management tools can work with a service account at all (F11, UNVERIFIED).

### Tests
- tests/play-parity.test.mjs: the upload end to end (the edit, the streamed upload, the track read and its merged body with the existing release kept, the open-edit note), the commit case with a staged rollout and release notes, the no-track case, the approval preview (nothing read for a new edit, the track read for a given one, the refusal cases before any request), and the page-token order through `shapeResult`. tests/curated-contract.test.mjs: two rows against `edits.bundles.upload`, `edits.insert`, `edits.tracks.get`, `edits.tracks.update` and `edits.commit`, with `androidpublisher.v3` added to the documents it checks (162 curated tools). tests/curated.test.mjs: the gplay module count.

## 2.11.1 - 2026-11-01

### Fixed (docs and wording): the Merchant Center access rights the key needs
- Every place that set a service account up (the `setup-service-account` output, `gsm login`, the guided flow, `gsm explain`, the chat tool `auth_setup_service_account`, the readiness console steps and the product page) said to add the account "as an Admin user of Merchant Center" (adversarial review of gmerchant, F10). Admin can change anything, including accounts and users, and Google asks for "the most restrictive access rights possible". They now name the access rights that match what the tools do: `READ_ONLY` when they only read ("Has access to the same read-only methods as STANDARD, but no access to any mutating methods"), `STANDARD` to change product data, and `ADMIN` only for accounts and users. The rights are Discovery's `User.accessRights` (`STANDARD`, `READ_ONLY`, `ADMIN`, `PERFORMANCE_REPORTING`, `API_DEVELOPER`, in data/discovery/merchantapi.accounts_v1.json).
- docs/SETUP.md keeps the Merchant API quickstart's own wording, which says Admin, and says why we suggest less.

### Fixed (docs): what the key's one scope reaches, and the counts
- The product page now says which APIs the key's `content` scope reaches (the 13 Merchant API v1 resource APIs, Reviews v1alpha and the CSS API) and that Manufacturer Center, which declares only `manufacturercenter`, is the one it does not. The tool counts are what the server registers, with the read/write/destructive/dynamic split; the old page gave a writes-off total that no longer matched.
- The `google` toolset's source URL answers 200 (checked 2026-11-01), and the page names no discontinued version.

### Not changed
- No tool's kind, scope, name or request, no toolset list, and no scope a login asks for: `gsm scopes` for every group, profile and toolset is byte-identical, the tool maps are unchanged, and `tool-aliases.json` is untouched. tools/list changes only for `auth_setup_service_account` on the two service-account servers, in its description.
- Reported, not changed (the frozen kind file): the review's two candidates are already the decision of 1.26.3, and this release adds the evidence. `merchantapi.issueresolution.renderaccountissues` and `renderproductissues` are reads (their output is "meant to be rendered and shown in third-party applications"); `merchantapi.accounts.developerRegistration.unregisterGcp` and `merchantapi.accounts.homepage.unclaim` are destructive, so they ask twice, because unregistering cuts API access and unclaiming drops the website claim.

### Tests
- No test changes: the wording is not pinned, and the scopes, kinds and tool maps the suite checks are unchanged (npm test 1458 tests, 1455 pass, 3 skipped).

## 2.11.0 - 2026-11-01

### Added: `firebase_get_sdk_config` hands back the configuration file, decoded
- The Firebase Management API returns an Android or iOS app's configuration as base64 (`AndroidAppConfig.configFileContents`), and the three generated `*_get_config` tools returned it that way, where Google's own `get_sdk_config` decodes it (adversarial review of gfirebase, F2). The new hand-written `firebase_get_sdk_config` takes a project and an app id (its platform decides which configuration is read) or a `platform`, picks the first app of that platform when no id is given (web, then Android, then iOS otherwise), and answers `sdk_config` as the text of `google-services.json` or `GoogleService-Info.plist` with its file name. A web app's configuration is the object Google returns, which has no file to decode. Base64 that is not text comes back as `sdk_config_base64` with a note saying so.
- It matches Google's `get_sdk_config`, so in the `google` toolset it takes the place of the three generated per-platform tools. They stay in `all` and `curated`, so nothing is lost there.

### Added: the operation poller and the rules release lookup in the `google` toolset
- `firebase_operations_get` and `firebaser_projects_releases_get` join it (review F3): a create in this product returns a long-running Operation, and without the poller a caller had to reach for `api_call`, which the `google` toolset does not have. Neither has a Google equivalent, and each note says so. The list still holds 38 tools.

### Fixed (docs): what can and cannot be deployed from here
- The product page and the plugin's skill said "deploy hosting and backends", and the safety section said Hosting deploys ask first (review F8). A classic Hosting deploy cannot be finished here: a version's files go through `versions.populateFiles`, a media upload, and this suite's per-method tools and `api_call` both refuse media uploads. The page now says so and points to the Firebase CLI; the five Hosting operation tools stay, to follow or cancel an operation someone else started. App Hosting (backends, builds, rollouts, domains, traffic) is real and is described as it is.
- The page also says what a `readonly` login covers (the project, app and rule reads) and that Firestore, Remote Config, Authentication users, Crashlytics and Data Connect need `readwrite` (F12), states the real tool count, and names the new tools.

### Not changed
- No tool's kind, scope or request. Every existing tool's map entry is byte-identical; the map gains one read (`firebase_get_sdk_config`), and `gsm scopes` for gfirebase asks for the same scopes in every profile and toolset. `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- One not-covered line goes: with the new tool declaring `firebase.readonly`, a `readonly` login of the `curated` toolset covers one of gfirebase's tools, so the "Not covered:" line for `gfirebase readonly curated` (1.32.0) no longer applies. Every other not-covered case is unchanged (tests/not-covered.test.mjs).
- The other findings of the review were already fixed and are left as they are: the Identity Toolkit password hashes, salts and OOB codes are writes or are redacted since 1.26.2 (F1); the readable names came with 2.0.0 (F4); `firestore_query_collection` asks for 10 by default and `auth_get_users` for 100 since 1.29.0, with `offset` and `next_offset` (F6, F13); results are compact and budgeted since 1.28.0 (F6); `firebaseru_projects_test` and the Data Connect queries no longer ask (F11); the product description names Firestore, Remote Config and Authentication users (F10).
- Reported, not changed: the readiness list still holds only `firebase.googleapis.com` for the developer group, though the tools call a dozen Firebase APIs (F5); `curated` still reaches only the gateway's APIs (F9); the Firestore writes, Realtime Database, Remote Config updates and `auth_update_user` of Google's server have no tool here (F7). Each wants its own change; the first is a one-line-per-API list for every group, not only this one.

### Tests
- tests/firebase-parity.test.mjs: `firebase_get_sdk_config` for an Android app by id (the decoded text), an iOS app, a web app (the object), the app picked per platform (one list call with `pageSize=1`, then the config), the web-then-Android-then-iOS order, a project with no app, and the two refusals before any request. tests/curated-contract.test.mjs adds rows for the three `getConfig` methods and the app list, and `firebase.v1beta1` joins the documents it checks against (161 curated tools). tests/toolset.test.mjs: the 38-tool list.

## 2.10.0 - 2026-11-01

### Fixed: `vertex_generate_content` no longer drops the images a model returns
- The answer kept only the text parts and the function calls, so an image (or any other inline data) the model returned disappeared without a word, and asking again cost another billed call (adversarial review of gai, F4). It now reports every part: `images` lists each image with its index, type and size, and the bytes of the one at the new `image_index` argument (0 by default) come back as `image` in the part form of 1.31.0 (`mime_type`, `size_bytes`, `offset`, `bytes_read`, `next_offset`, `data_base64`), so a large image is read in as many calls as it needs with the new `offset` argument, and the note says where to continue. A file reference Google returns instead of bytes (`fileData`) is listed in `files`, and any other kind of part in `other_parts`. A text-only answer is byte-identical to before.

### Fixed: `vertex_embed_content` no longer overflows the result limit
- A 3,072-value vector is about 60,000 characters, and the answer was cut by the runtime in the middle of the numbers, so the values a caller saw had no marker and no way to continue (F5). The tool now returns as many values as fit this server's result limit (GSM_MAX_RESULT_CHARS, 25,000 characters by default) and, when the vector is longer, `next_offset` and `values_omitted` with a note that says how many values are left and how to read them. A new `offset` argument continues the vector, and the parts join in order. No value is ever rounded or cut: a number is either whole or not shown.

### Added: the model ids and multi-regions Google documents
- `modelResource` refused the full resource name Google prints (`projects/<p>/locations/<l>/publishers/google/models/<id>`), which Google's own reference and MCP examples use, and the region check needed a hyphen, so the multi-regions `us` and `eu` could not be used (F6). The new `modelTarget` accepts a full name, takes its location as the one that picks the host, and refuses a name whose location or project disagrees with `region` and `project_id` instead of silently calling somewhere else. `us` and `eu` ask for `aiplatform.us.rep.googleapis.com` and `aiplatform.eu.rep.googleapis.com`, the hosts Discovery lists in the document's `endpoints` (not `<location>-aiplatform.googleapis.com`, which is for regions).

### Fixed: `project_readiness` covers the APIs gai needs
- The cloud group's list held only gcloud's services, so the readiness check said nothing about the APIs gai's tools call (F7). It now lists Vertex AI (`aiplatform`, which the three hand-written tools call directly), Discovery Engine, Vision, Speech, Text-to-Speech, Natural Language and Video Intelligence. `project_enable_missing` enables them in the same batches of 20.

### Not changed
- No tool's kind, scope, name or request when the new arguments are not used: the three tools send the same request as before, the `google` toolset still lists its six tools, and `gsm scopes` for gai asks for the same scopes in every profile and toolset. `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- Not checked against live Google. The multi-region hosts are the ones the Discovery document lists, the image part sizes follow 1.31.0's and the vector sizes are measured on the JSON.
- The other findings of the gai review were already fixed and are left as they are: the compute-only POSTs are reads since 1.26.3 (F3); the readable names came with 2.0.0, so Discovery Engine's tools read `discoverye_engines_serving_configs_search` and its neighbours instead of hashed names, and the `google` note says "match" rather than "parity" (F8, and section C); the sign-in advice is `readwrite` since 1.32.0 and the docs say why (F2); the tools' descriptions are whole since 1.29.1 and results compact and budgeted since 1.28.0 (F8); `docs/USING.md` no longer says the answer tool asks first (F11); the gateway reaches the AI APIs, which the product page names (F12); `input` regions go to their own host since 1.31.1 (F1).
- Reported, not changed: `modelArmorConfig` is a field of the v1 request that the tool does not expose, and no `x-goog-user-project` header is sent, so a `project_id` other than the quota project is untested (F13). The gateway refuses upload methods, so the Gemini file upload reads that the `all` toolset lists `devstorage.read_only` for stay out of reach there (F14). Both want their own change.

### Tests
- tests/ai-parity.test.mjs: `hostOf` for `global`, a region and the two multi-regions; `modelTarget` for ids, publisher models, endpoints and full resource names, with the two refusals and the bad inputs; an image answer (the part of its bytes, the second part with `offset`, `image_index` past the last, `files` and `other_parts`, a text-only answer unchanged); a 3,072-value vector read in parts that join into the whole vector, with `values_omitted` and the offset past the end refused; and the cloud readiness group listing gai's APIs. tests/readiness.test.mjs is unchanged (it checks product membership and well-formedness).

## 2.9.0 - 2026-11-01

### Added: two hand-written coursework writes in place of three raw generated tools
- `classroom_create_coursework` makes an assignment, a question or a quiz in one call: a title, a type and its choices, instructions, up to 20 links and Drive files, a topic, points, a due date given as `YYYY-MM-DD` and `HH:MM` read in a time zone (Classroom keeps the pair in UTC), a schedule, individual students and the submission mode. It is a draft unless `publish` is true or `scheduled_time` is set, as Google's own tool is, and both of those ask as destructive calls, because they show the work to the students.
- `classroom_update_coursework` changes only the fields you pass (they build Google's `updateMask`), takes a field away with `clear`, and sets the students through `courseWork.modifyAssignees` (the adds and removes worked out from a read of the item). Both work their approval out in `prepare`, so the form names the course, or the item as it is now and the fields that change, instead of a course id and a raw body.
- They take the place of the generated `classroom_courses_work_create`, `classroom_courses_work_patch` and `classr_work_modify_assignees` in the `google` toolset, which now holds 19 tools: those three took a raw `CourseWork` body or a raw `updateMask`, with a description that had lost the field list and Google's project rule. Both tools match Google's `create_course_work` and `update_course_work` in part, which their notes say: Google's tool has its own date form, and no tool can add or remove a material on an item that exists, because Google's update mask has no such field.
- Both need `classroom.coursework.students`, the one scope Discovery lists for `courseWork.create`, `patch` and `modifyAssignees`, so no login's scopes change: `gsm scopes` for gclassroom is identical in every profile and toolset, and only the tool and covered counts move.

### Added: the same-project rule in the one generated tool that lacked it
- Google allows only the Google Cloud project that made a coursework item or material to change, grade or delete it. Discovery states that in the text of `courseWork.create`, `patch`, `delete`, `studentSubmissions.patch` and `courseWorkMaterials.delete`, and those tools have carried it whole since 1.29.1 raised the description limit; `courseWorkMaterials.patch` leaves it out, so its tool carries a `methodNote` (config/products.json) that says it, with Google's guide (adversarial review of gclassroom, F3). The two new curated tools say it in their own descriptions.

### Fixed (docs): the gclassroom page's counts, and its "no hand-written tools"
- `docs/products/gclassroom.md` said the plugin has 119 tools, that the plugin option `google` lists 20, and that "there are no hand-written tools" (there have been 14 since 1.14.0, and 16 now). The page and the plugin's skill say what the server registers, what the two new tools do, and that the client-side filters look at one page.

### Not changed
- No tool's kind and no other product's tool map, scopes or `tools/list`. `classroom_materials_create` and `classroom_materials_patch` keep their generated form, so a material can still be made and changed with a raw body. `tool-aliases.json` is untouched (no generated tool was renamed), and the frozen files and the goldens have no diff.
- The client-side filters of `classroom_list_courses` (`name_contains`), `classroom_list_coursework` (`types`, `topic_ids`, `title_contains`) and `classroom_list_announcements` (`text_contains`) still look at one page. Each description says so, since the honest and cheap option is to name the limit: reaching a match on a later page is what `next_page_token` is for, and looping would spend a caller's quota on pages nobody asked for (review F4).
- Reported, not changed (owner decision needed): the destructive rule (docs/SECURITY.md, (b) sharing and permissions) may also cover `classroom.courses.students.create` and `classroom.courses.teachers.create`, which add a person to a course; `classroom.courses.students.delete` and both invitation creates already ask twice, and an announcement that publishes does too (1.26.3). Raising the two creates means entries in `config/tool-kinds.json`, which is frozen.
- Reported, not changed: student answers, announcement text and coursework instructions come back as data with no note that they are untrusted text (review F10); the submission overview still calls a one-submission list "your_submission" (F7); `classwork_link` uses the raw course id (F12, UNVERIFIED); `checkRubric` does not check Google's "levels in the same order" rule (F13). Each wants its own change.

### Tests
- tests/classroom-parity.test.mjs: `dueFields` (UTC, a zone, an impossible date); `create_coursework` (a draft by default, the published quiz with its choices, materials, assignees, `destructiveWhen`, the five refusals that send nothing, and the `prepare` that names the course); `update_coursework` (the mask from the fields passed, `clear`, the `modifyAssignees` add and remove, three refusals, `destructiveWhen`, and the `prepare` that names the item); and the same-project text. tests/curated-contract.test.mjs: rows for both, against `courseWork.create`, `courseWork.patch` and `courseWork.modifyAssignees` (160 curated tools). tests/curated.test.mjs and tests/toolset.test.mjs: the 16 curated tools and the 19-tool `google` list.

## 2.8.0 - 2026-11-01

### Added: `contacts_list` pages through every contact
- Google's People MCP server has three tools and no way to walk the contact list; its two searches find a person from the start of a name, email, phone or organization, and the generated `people_people_connections_list` wants a raw readMask, a sort order and a page size from the caller. `contacts_list` sets the readMask (names, email addresses, phone numbers, organizations; `fields` picks others), takes Google's own page size (up to 1,000, 100 by default) and sort order, and answers short entries with the total when Google sends it (adversarial review of gcontacts, F4).
- A read, with the scopes of `people.connections.list` (`contacts`, `contacts.readonly`), so a `readonly` login lists it.

### Added: a contact delete whose approval names the contact
- A generated write or destructive tool reads its target first and adds a few naming fields to the approval (1.27.0), but a Person has no top-level title, display name or subject, so the approval of `people.deleteContact` showed `people/c123...` and nothing else (review F5). `contacts_delete` works the read out in `prepare` instead: the approval names the contact with its email addresses and phones, and the handler sends the same DELETE the generated tool sends.
- It is destructive, so it asks twice, and it needs the `contacts` write scope. `src/servers/cloud-http.ts` takes `DELETE` for it (no curated tool sent one before).

### Fixed (docs and wording): the warm-up search does not promise a new contact
- `contacts_search`'s description and `docs/USING.md` said the warm-up search means "new contacts are found". Google only says "Before searching, clients should send a warmup request with an empty query to update the cache" (Discovery's `searchContacts` text), so both now say that the warm-up refreshes the cache and that a contact added a moment before can still take a moment to appear. It also no longer claims to be what makes a search work.

### Not changed
- No tool's kind and no other product's tool map, scopes or `tools/list`. The gcontacts `google` toolset is still Google's three reads: the two new tools are not in it. `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- The other findings of the gcontacts review were already fixed and are left as they are: `health.*.rollUp` and `dailyRollUp` are reads (1.26.3, F1); Health webhooks and Data Portability are optional parts, so a contacts login no longer asks for `cloud-platform` or a Data Portability scope (1.35.0, F2); the clipped readMask lists are whole since 1.29.1 (F3); results are compact, budgeted and keep their page token since 1.28.0 (F4); `userinfo.profile` is preferred by every profile since 1.35.1, so `profile_me` returns the name (F6); the docs' counts follow the server since 1.38.3 (F9).
- Reported, not changed (owner decision needed): a Person-shaped target would name a contact in a search result or an update's approval too if the generic target preview looked one level into `names[0].displayName` and `emailAddresses[0].value`. That is `src/core/target-preview.ts`, a rule for every product's approvals, so it is not here.
- Reported, not changed: `personSummary` still returns emails and phones as plain values, without the type label Google gives each (review F11). Adding the label changes the shape of an answer that callers may already parse, so it wants its own change. `people.people.batchDeleteContacts` and `people.contactGroups.delete` keep their generated form: the group delete already names the group from its target read.

### Tests
- tests/contacts-parity.test.mjs: `contacts_list` (the connections list for `people/me`, the readMask, the page size, the sort order, the page token, the total, the schema limits), `contacts_delete` (the `prepare` read and the names it shows, the DELETE alone, and the same request when called without `prepare`), and the corrected warm-up wording. tests/curated-contract.test.mjs: rows for both (158 curated tools). tests/curated.test.mjs: the gcontacts count, and the `meet` module of 2.6.0 joins the module list it was missing from.

## 2.7.0 - 2026-11-01

### Added: the move and the list create in the gtasks `google` toolset
- `tasks_tasks_move` and `tasks_tasklists_insert` join the list, which now holds 10 tools (adversarial review of gtasks, section C). Both already existed in the `all` toolset: without the move a model could not reorder a task, make it a subtask or move it to another list, and without the insert it could not make a list. Both need only the `tasks` scope the list already asks for, so `gsm scopes` for gtasks is identical in every profile and toolset; only the covered counts and the `google` tool count move.

### Added: what `completed` and `due` are, in the two tools that write a task
- The generated schema types `completed` as a string, so a call cannot send null, and the tool said nothing about it; `due` keeps the date only, and the tool did not say that either (review F6). The Tasks reference states both (https://developers.google.com/workspace/tasks/reference/rest/v1/tasks, read 2026-11-01), so `tasks.tasks.update` and `tasks.tasks.patch` carry a `methodNote` (config/products.json): mark a task completed or not with `status` (`completed` or `needsAction`), because `completed` is a timestamp and takes no null; `due` keeps the date only. The update's note adds that it is a PUT which sends the whole task, so read the task first or patch one field.
- The schema is unchanged: Google's Discovery document and its reference page type `completed` as a string and say nothing about null, so the tool does not accept one (the review asked for a check first, not a widening).

### Fixed (docs): Keep sharing is destructive, and the tool count was stale
- `docs/products/gtasks.md` listed `keep_notes_permissions_batch_create` as a write; it has been destructive since 1.26.3, since it shows a private note to other people. The page also said the plugin has 22 tools (it registers 29), and did not say that a task's due date keeps the date only. All three are fixed, and the page says how `keep_media_download` returns an attachment's file (`alt: "media"`, since 1.31.0).
- The plugin's skill gains a reorder and move flow and the due-date note.

### Not changed
- No tool's kind and no other product's tool map, scopes or `tools/list`. `tool-aliases.json` is untouched, and the frozen files and the goldens have no diff.
- The other findings of the gtasks review were already fixed by earlier releases and are left as they are: Keep is an optional part (1.34.0) so a personal-account sign-in no longer asks for a Keep scope (F1); a delete's approval names the task, its list and its ids from a read of it (1.27.0 target preview, F2, pinned by tests/approval-previews.test.mjs); the clipped descriptions are whole since 1.29.1 (F3); `keep_media_download` takes `alt` and `offset` since 1.31.0 (F4); results are compact, budgeted and keep their page token since 1.28.0 (F5); the docs' counts follow the server since 1.38.3 (F8); and Keep sharing is destructive since 1.26.3 (F9).
- Reported, not changed (owner decision needed): the generated body schema still carries read-only properties (`position`, `parent`, `links`, `webViewLink`, `assignmentInfo`) because `src/core/discovery/schema.ts` ignores Discovery's `readOnly`, so a caller can send them and Google ignores them. Dropping them is a change to the shared schema derivation, for its own release.

### Tests
- tests/method-notes.test.mjs: the two gtasks notes reach exactly the update and patch tools, state each fact, stay under the description limit, and are carried by the plugin's servers.json. tests/toolset.test.mjs and tests/toolset-scopes.test.mjs: the 10-tool `google` list and the scopes it resolves to. tests/approval-previews.test.mjs already pins the delete approval's target read and is unchanged.

## 2.6.0 - 2026-11-01

### Added: two hand-written Meet tools that answer the questions the generated ones left open
- `meet_find_conference` finds meetings by a meeting code, a space or a time range, and answers each conference record with its starting and ending time, whether it is still running, when Google deletes it, the meeting code and meeting link of its space (one `spaces.get` per space, not per record), and the people who joined with the times they did. Before, that took the record list, one space read per record, and a participants list per record, and the record named `spaces/AAA` rather than the code people know.
- `meet_get_transcript` reads the spoken text of a conference, entry by entry, with the speaker's name and the time. A transcript entry names its speaker only by a participant resource, so the names come from the conference's participants (a signed-in user, an anonymous guest or a phone number, whichever the call has); an entry whose speaker has no name keeps the participant id. It also gives the transcript's Google Doc id and export link, for the gdrive plugin. Both paginate, and the transcript page size times its per-entry character cap is kept under the result limit by default (20 entries of 800 characters).
- Both are reads with the two Meet scopes (`meetings.space.created`, `meetings.space.readonly`), so a login of either profile registers them. They take the finding of the adversarial review of gmeet (F3).

### Changed: the gmeet `google` toolset holds 11 tools
- It loses `meet_conference_records_smart_notes_get` (the smart notes list returns the same fields, and transcripts and recordings have no get, so the set was uneven) and gains the two hand-written tools. The server still registers every generated tool in `all`, so nothing is lost there. `gmeet` has a real `curated` toolset now (the two tools) instead of falling back to `all`.

### Changed: a curated Meet login asks for the read scope only
- With the `curated` toolset, a `readwrite` or `full` login used to ask for `meetings.space.created` as well, because the toolset fell back to every tool of the product and the writes need it. The two curated tools are reads, so that toolset's login now asks for `meetings.space.readonly` alone. The `all` and `google` toolsets are unchanged (both still ask for `meetings.space.created` and `meetings.space.readonly`), and the scope stays in the group's universe, so an account that already holds it keeps it on a sign-in that names the account.

### Fixed (docs): what the Meet limits are, and where a recording and a transcript go
- `docs/products/gmeet.md` said the recording and transcript limits were UNVERIFIED and gave no route to their content. Google's limits page (https://developers.google.com/workspace/meet/api/guides/limits, read 2026-11-01) gives 6,000 reads per minute per project and 600 per user, 1,000 writes per project and 100 per user, and 100/10 for `spaces.create`; its artifacts guide (https://developers.google.com/workspace/meet/api/guides/artifacts, read 2026-11-01) says transcript entries are deleted 30 days after the conference ends and that recordings, transcripts and notes are saved to the organizer's Drive. The page and the plugin's skill now say both, and point at the gdrive plugin for the file itself.
- The page also listed `meet_spaces_end_active_conference` as a plain write; it has been destructive since 1.26.3.

### Not changed
- No tool's kind and no other product's tool map, scopes or `tools/list`. `meet_conference_records_smart_notes_get` keeps its kind and stays in `all`; `meet_spaces_end_active_conference` and `meet_spaces_members_delete` stay destructive; `tool-aliases.json` is untouched (no generated tool was renamed).
- The filter syntax the review found clipped (F2) is whole since 1.29.1: `meet.conferenceRecords.list` documents `space.meeting_code`, `space.name`, `start_time` and `end_time` in the snapshot, and `meet_find_conference` builds exactly that syntax. Nothing was needed beyond the new tool.
- Reported, not changed (owner decision needed): `meet.spaces.members.create`, `meet.spaces.members.batchUpdate` and `meet.spaces.members.patch` grant access to a meeting space, and `meet.spaces.patch` can set `accessType: OPEN`; the destructive rule (docs/SECURITY.md, (b) sharing and permissions) may cover all four, and none is listed. Raising them means entries in `config/tool-kinds.json`, which is frozen.

### Tests
- tests/meet-tools.test.mjs: both tools are reads with the two scopes; the filter builder (meeting code, space id, space name, time bounds, AND-joined); the space name a code resolves to; participant names from the three ways of joining; the entry text cut and its truncation fields; the record list with one space read per distinct space, the participants, a space that cannot be read, an ongoing meeting, a zone; the transcript path from a record, a bare id, a space or a code, with a page token, without a transcript, with an unknown transcript; the page and character caps; and the bundled plugin's tool map, `servers.json` and 11-tool `google` list.
- tests/toolset.test.mjs: the 11-tool `google` list, the `google` and `curated` sets a running server lists, and the gmeet case moved out of the generated-entry loop (it has hand-written tools now). tests/toolset-scopes.test.mjs: 11 tools in the list, same scopes. tests/scope-policy-prefer.test.mjs: the `curated` toolset's readwrite and full resolve to the read scope alone. tests/curated-contract.test.mjs: rows for both tools against `meet.conferenceRecords.list`, `meet.spaces.get`, the participants list, the transcripts list and the entries list (156 curated tools).

## 2.5.0 - 2026-11-01

### Added: what `scripts.run` needs before it works, in the tool that runs it
- Discovery gives `scripts.run` an empty description, so the generated tool said only that it calls the method, and the `scriptId` text Google ships does not say what the call needs. Google's guide, "Execute functions with the Google Apps Script API" (https://developers.google.com/apps-script/api/how-tos/execute, read 2026-11-01), states it: the script project is deployed as an API executable and the call passes the DEPLOYMENT id, not the script id; the script and the calling OAuth client share a **standard** Google Cloud project with the Apps Script API enabled (a default Apps Script project is not enough); the sign-in holds every scope the script uses, not only the called function's; a run may take six minutes, passes and returns basic types only, and the Apps Script API does not work with service accounts. That text is a `methodNote` (config/products.json), so it reaches the one tool it describes and no other, after the API's own note (adversarial review of gapps, F1 and F9).

### Added: redeploying and listing versions in the gapps `google` toolset
- `appsscript_projects_deployments_update` (a write) and `appsscript_projects_versions_list` (a read) join the `google` toolset, which now holds 10 tools (review F8). Redeploying needs the update: `deployments.create` makes a new deployment each time, with a new id and a new web-app URL, while `deployments.update` keeps the deployment id and its URL and points it at another version. Both tools already existed in the `all` toolset and need no new scope (`script.deployments` and `script.projects.readonly` are already in the cover), so `gsm scopes` for gapps is identical in every profile and toolset; the covered counts move (google `readonly` 4 → 5 of 10, `readwrite` and `full` 8 → 10 of 10).

### Fixed (docs): how to set up a script for `scripts.run`
- `docs/products/gapps.md` said the setup `scripts.run` needs was UNVERIFIED. Google states it, so the page now lists it and cites the page above, and the plugin's skill names the deployment id and the standard Cloud project in its run flow.

### Not changed
- No tool's kind, scope or request: the tool map of gapps is byte-identical (the two tools were already there), `tool-aliases.json` is untouched, and every other product is unchanged. `gsm scopes` for gapps: the same scope lists in all nine profile and toolset cases.
- Reported, not changed (owner decision needed): a script error comes back as HTTP 200 with an `error` on the Operation, so `isError` is false and the model sees a normal result; and a 503 on the POST is retried, which could run a function twice if Google answered after dispatch (the same `requestId` reasoning as Chat does not exist here).

### Tests
- tests/method-notes.test.mjs: the `script.scripts.run` note reaches that tool and only that tool, after the API note from config/tool-kinds.json, and the plugin's servers.json carries it unchanged. tests/toolset.test.mjs: the 10-tool list, its notes and the kinds (the update is a write, the versions list a read).

## 2.4.0 - 2026-11-01

### Added: two reads in the gadmin `google` toolset
- `admin_group_get` and `admin_orgunit_get` join the `google` toolset, which now holds 12 tools (adversarial review of gadmin, section C). Both were already curated tools (Directory API `groups.get` and `orgunits.get`): the lists let you find a group or an org unit, and nothing let you read one. They need no new scope: `admin.directory.group.readonly` and `admin.directory.orgunit.readonly` were already in the `readonly` cover and in the `readwrite` preference, so `gsm scopes` for gadmin is identical in every profile and toolset; only the covered counts move (google `readonly` 7 → 9 of 12, `readwrite` and `full` 10 → 12 of 12).

### Fixed: `admin_user_get` declares the scopes its second call needs
- The tool reads the user (`users.get`, a user scope) and then the groups the user belongs to (`groups.list`, a group scope, which Discovery lists only under `admin.directory.group` and `.readonly`). It declared the user scopes only, so a sign-in with those alone registered the tool and then failed the whole call (review G9). It now declares both families, and a 403 on the groups call no longer loses the user: `groups` comes back `null` with a note naming the missing scope. Any other failure still fails the call.
- It is the only tool map entry that changes: the same kind, the same four scopes on no other tool, and no rename (`tool-aliases.json` untouched).

### Fixed: the four curated admin deletes show what they delete
- `admin_user_delete`, `admin_group_delete`, `admin_member_remove` and `admin_orgunit_delete` had a `preview` that the gate never showed (only `prepare` reaches the approval; learning of 2026-10-31), so the form showed the raw key you passed. Each now works the same read out in `prepare`, so the approval names the user and their org unit, the group and its member count, the member, or the org unit with its children and users. Nothing else moves: the request the gate approves and the request the handler sends are the same as before, and `prepare` only reads.

### Fixed (docs): a doubled period on eight capability pages
- `scripts/gen-capabilities.mjs` adds a period after a `source` that is a sentence, and eight products' sources already end with one, so their `docs/capabilities/<id>.md` read "…a lean set chosen here..". The generator strips a trailing period now; the eight pages (gadmin, gapps, gbusiness, gmeet, gsc, gtasks, gtm, gyoutube) read "…chosen here." A source that is a URL is unchanged.

### Not changed
- No tool's kind and no other tool's scopes. The gadmin tool map gains the two group scopes on `admin_user_get` and nothing else; the gapps, gchat and every other product's tool map, `tools/list` and scopes are byte-identical to 2.3.0. `gsm scopes` for gadmin, every profile and toolset: the same scope lists in all nine cases.
- Reported, not changed (owner decision needed): a generated tool of the admin group mints a new JWT and a fresh access token on every call, because `getAuthClient('workspace-admin')` builds a client per call and caches nothing (the service-account group caches per key file and scope set); the fix belongs in `src/core/auth.ts`, which is frozen. The curated tools keep the SDK client they build once, so the two paths differ. And domain-wide delegation cannot be checked without a live call: `gsm doctor` can only see that the setup file, key and subject exist.

### Tests
- tests/admin-tools.test.mjs: the four deletes' `prepare` (reads only, names the resource, and the handler sends the same DELETE), `admin_user_get`'s declared scopes, its answer with and without a group scope (a 403 leaves the user and a note; a 500 still fails), and the two tools the `google` list gains.
- tests/curated-contract.test.mjs: the four rows run `prepare` instead of `preview` (155 tests, 154 curated tools). tests/toolset.test.mjs: the 12-tool list, its notes and matches, and still no delete.

## 2.3.0 - 2026-11-01

### Added: the two notification-setting tools of Google's Chat MCP server, as curated tools
- `chat_get_notification_settings` and `chat_update_notification_settings` replace the generated `chat_spaces_space_notif_setting_get` and `chat_spaces_space_notif_setting_patch` in the `google` toolset, which now holds all nine tools of Google's Chat MCP server (adversarial review of gchat, F6). Like Google's tools they take a conversation id and two enums (`ALL`, `MAIN_CONVERSATIONS`, `FOR_YOU`, `OFF`; `MUTED`, `UNMUTED`), not a raw resource name, `updateMask` and body, and they return the setting. The update builds `updateMask` from what the call passes, refuses a call with neither field before any request, and is a `write` that asks once: it changes your own setting and can be changed back at once, so it is not destructive. Google marks `update_notification_settings` idempotent and so does ours. `FOR_YOU` is refused by Google in a 1:1 direct message, and the tool says so.
- Both need `https://www.googleapis.com/auth/chat.users.spacesettings`, for reading too: Google's `get_notification_settings` asks for it and the Chat API has no read-only scope for it (`spaceNotificationSetting.get` lists only that scope), so a `readonly` login does not list the read.

### Changed: a readonly Chat login asks for the read-state scope, so `unread_only` works
- `chat_search_messages` takes `unread_only`, which sends `is_unread()`; Google's message-search page gives that filter `chat.users.readstate` or `.readonly`. The `google` toolset's `readonly` profile asked for neither, so the search was refused at Google. The tool now declares `chat.users.readstate.readonly` as well, and gchat's `scopePolicy.prefer` names it for `readonly`, so a `readonly` login of the `google` or `curated` toolset asks for it. Readwrite is unchanged: the greedy cover still takes `chat.messages`, which covers the search.

### Changed: a login no longer asks a person for the Chat app scopes
- The generated Chat tools list the Chat **app** scopes `chat.bot` and `chat.import` next to the user scopes, so a `readwrite` or `full` login of the default `all` toolset asked a person to grant an app's scope (`gsm scopes` printed `chat.bot` and `chat.import`). gchat's `scopePolicy.onlyIn` now lists both with an empty profile list, as Gmail does for `gmail.settings.sharing`: no login of any profile asks for them. The three generated tools that accept only them (`chat_spaces_messages_attachments_get`, `chat_spaces_messages_replace_cards`, `chat_spaces_complete_import`) are app-only and stay uncovered; the space delete now resolves to `chat.delete`, the shortest scope it accepts.
- An account that already holds `chat.bot` or `chat.import` keeps them: both stay in the group's scope universe, so the stored-scope merge keeps them and its tools load. Only a login that would ask for them anew no longer does.

### Changed: `chat_send_message` sends a `requestId` and names Google's mention syntax
- Every send now carries a `requestId` (`spaces.messages.create`: "Specifying a request ID makes the request idempotent"), one random UUID per call, so a retry after an answer was lost posts one message, not two; the answer names the id it sent. A new `request_id` argument passes your own, for a client that retries itself. The text argument now lists the formatting Google documents for `messageText`: mentions as `<chat-user data-email="ana@example.com"></chat-user>` or `<chat-user data-user="users/111"></chat-user>` (never `@name`, with Google's limit of 10 a message and no `@all`), custom emoji, strikethrough, quotes, code, lists and links (review of gchat, F8).

### Fixed: the gchat `google` toolset's `source` URL
- `https://developers.google.com/workspace/chat/api/reference/mcp/tools_list` answers 404; the parent page `.../workspace/chat/api/reference/mcp` answers 200 and carries the tool table (curl, 2026-11-01), as for Gmail, Calendar and Drive.

### Not changed
- No other tool's kind, scope or request. `chat_send_message` stays destructive, `chat_mark_read` and `chat_mark_unread` stay writes, and the four reads stay reads. The generated notification tools stay in the `all` toolset (a write and a read), so their names, kinds and scopes are unchanged; only the `google` list names the curated ones. `tool-aliases.json` is untouched. Every other product's tool map, scopes and `tools/list` are identical.
- `gsm scopes` for gchat, every profile and toolset: `google` `readonly` gains `chat.users.readstate.readonly` (3 → 4 scopes, the same tools covered), `curated` `readonly` the same, `curated` `readwrite` and `full` gain `chat.users.spacesettings` (the two new tools), and `all` `readwrite` and `full` lose `chat.bot` and `chat.import` and gain `chat.delete` (69 → 68 tools covered, the three app-only tools uncovered). No other case moves.

### Tests
- tests/chat-parity.test.mjs: the two notification tools (the GET, the PATCH with `updateMask` built from what was passed, the refusal with neither field, the enums, null for a value Google did not answer), the `request_id` (a given one is sent trimmed and named in the answer; two calls without one get two ids), and the scopes of the search and the notification tools.
- tests/curated-contract.test.mjs: rows for the two tools against `chat.users.spaces.spaceNotificationSetting.get` and `.patch`, including the `updateMask` a call sends (154 curated tools).
- tests/toolset-scopes.test.mjs: the `google` readonly scopes and the uncovered notification read; the `all` readwrite resolution without the app scopes, with `chat.delete` and the three uncovered app-only tools. tests/toolset.test.mjs, tests/gmail-scopes.test.mjs, tests/curated.test.mjs, tests/annotations.test.mjs: the new list, the server with a policy, the tool count and the idempotent write.

## 2.2.0 - 2026-11-01

### Fixed: the project IAM policy is read in version 3, so IAM conditions come back
- `cloud_project_iam_policy` sent an empty `GetIamPolicyRequest`, so IAM answered in policy version 1: a role binding that carries an IAM condition lost its condition and had its role renamed `_withcond_<hash>`, which hides who has conditional access (review of gcloud, F5). It now sends `options.requestedPolicyVersion: 3`, the field Discovery's `GetPolicyOptions` documents ("Requests for policies with any conditional role bindings must specify version 3"). The answer is the same Policy object as before: a policy with no conditions still comes back as version 1, unchanged.
- The six `google` toolset `source` URLs under `docs.cloud.google.com` that ended in `/tools_list` answered 404; they are now the parent reference pages, which answer 200 and carry the tool table for API Keys, BigQuery, Cloud Billing, IAM, Logging and Monitoring (checked with curl, 2026-11-01). Resource Manager, Storage and the two `.../tools_list/<tool>` pages already answered 200 and are unchanged.

### Reported, not changed (owner decision needed)
- `bigquery_jobs_query` (method `bigquery.jobs.query`) is a plain `write`, so under `confirmation: destructive-only` a `DROP TABLE`, `DELETE`, `MERGE` or script runs without a prompt: a write runs unasked in that mode and only `destructive` asks (src/core/policy.ts, `defaultDecision`). The 12 `setIamPolicy` tools of this server already ask twice since 1.26.3, and the gateway's `api_call` asks for a write method through the hook, so the hole is this one per-method tool. Raising it means `"bigquery.jobs.query": "destructive"` in config/tool-kinds.json (frozen, a double prompt for every query through that tool, SELECTs included) or a curated write tool that decides by the statement, neither of which this release does.
- `bq_query_read`'s dry run calls `bigquery.jobs.insert`, whose Discovery scopes are `bigquery`, `cloud-platform` and `devstorage.*` only: a `readonly` login holds `cloud-platform.read-only`, which that method does not accept, while `bigquery.jobs.query` does list `cloud-platform.read-only` (data/discovery/bigquery.v2.json, checked 2026-11-01). So the dry run may be refused with a readonly login (NOT checked live). The fix would move the dry run to `jobs.query` with `dryRun`, or change the tool's scopes; both change behaviour, so neither is here.
- Google's `google` toolset parity: 21 official tools (5 Logging, 12 Cloud Billing, 4 IAM role) have no tool here and are reachable only through `api_call`; a toolset list can name only tools the server defines. The 16 tools the review calls noise (10 Cloud Billing A2A agent methods, 2 write-only Cloud Trace methods, 4 Cloud Profiler methods) sit in the 350-tool generated budget, not in the `google` list, and only the Profiler four have no gateway route, so dropping them would lose coverage unless the profiler API joins the gateway. Proposal in the product page.

### Not changed
- No tool's kind, scopes or request other than the IAM policy body; the gcloud tool map, the gateway method kinds and `gsm scopes` are byte-identical, and the frozen files and goldens are untouched.

### Tests
- tests/cloud-parity.test.mjs: `cloud_project_iam_policy` sends `{ options: { requestedPolicyVersion: 3 } }` to `projects/{id}:getIamPolicy`, answers the conditional Policy unchanged, and answers a version 1 policy unchanged too.

## 2.1.0 - 2026-11-01

### Added: rename, move and restore a Drive file
- `drive_update_file` renames a file (`name`), moves it (`parent_id`, or `add_parent_id` and `remove_parent_id` one folder at a time), stars or unstars it and sets its description. Google's Drive MCP server has no such tool, so it is not in the `google` toolset. It sends Drive's `files.update`, which is a PATCH: only the fields given change, and every other field keeps its value. `parent_id` reads the file's folders first, adds the new one and takes out the others (the new one stays if the file is there already). The tool takes no `mime_type`, because Drive converts a Google file when that field changes (review of gdrive, G2).
- `drive_untrash_file` restores a file from the trash, the inverse of `drive_trash_file`, with its folder and sharing kept. Both work their approval out in `prepare`, so the form names the file from a read of it: `drive_trash_file`'s preview was never shown before (a preview alone does not reach the gate; learning of 2026-10-31).

### Added: the text types and the sheets of `drive_read_text`
- `drive_read_text` reads JSON, XML (SVG included), YAML, TOML, CSV and source-code types as text, as it read `text/*`: the check is `isTextMime`, so `application/json` no longer falls through to the refusal. It still refuses a PDF or an image rather than return nonsense, and the refusal now says why and names `drive_download`.
- A spreadsheet is read one sheet deep, which is all Drive's CSV export gives. The answer now names the sheet it read (`sheet`), lists the others (`sheets`), and says so in `sheet_note` when there is more than one. A new `sheet` argument reads a named sheet through `spreadsheets.values.get` and renders it as the same CSV text, in parts like any other text (`offset`, `next_offset`). When the sheet list cannot be read (the Sheets API is off, say), the export is returned as before, without those fields.

### Changed: Books and Drive Labels are optional parts of a gdrive login
- The `all` toolset carries Google Books (51 tools) and the Drive Labels API (25 tools and 25 gateway methods), so an `all` login used to ask for `books`, `drive.labels` and `drive.labels.readonly` (review of gdrive, G8). They are now optional parts (`scopePolicy.optional` in config/products.json), like Gmail's `postmaster`: no profile asks for their scopes unless the login names them with `--with books,labels` (in the chat, `auth_login` with `"with"`). An `all` `readwrite` or `full` login now asks for `drive`, `drive.activity` and `drive.apps.readonly`; a `readonly` one for `drive.readonly`, `drive.activity.readonly`, `drive.apps.readonly` and `forms.responses.readonly`.
- Named, a login asks exactly what it asked before: `gsm scopes` for gdrive over three profiles and three toolsets is identical with `--with books,labels`, so no tool is lost for someone who wants them. An account that already holds those scopes keeps them (the stored-scope merge), and the tools load for it; a login that names no account and would drop them saves nothing and says so. The `google` and `curated` toolsets list no Books or Labels tool and resolve exactly as before.
- The `google` toolset's `source` was a documentation URL that answers 404 (`.../workspace/drive/api/reference/mcp/tools_list`). It is now `.../workspace/drive/api/reference/mcp`, which answers 200 and carries the tool table (checked with curl, 2026-11-01). The same URL shape on Chat and Classroom is also 404; those products are not in this change.

### Not changed
- `drive_download` already reads a file in parts (`offset`, `next_offset`, 1.28.0), so the 36 KB problem the review names (G4) has no code change; it needed no `save_to_path` and got none.
- No other tool's kind, scopes or request. The tool map of gdrive gains exactly the two new tools (both `write`); every other entry is byte-identical. The curated toolset counts 14 tools instead of 12, and the server registers 200 instead of 198 (the two new tools).

### Tests
- tests/drive-update.test.mjs (14): `isTextMime` and the CSV renderer; `drive_update_file` (a rename and a star in one PATCH with no read, a move that reads the folders then sends `addParents`/`removeParents`, a move to the folder the file is already in, one folder at a time, an empty description, and the three refusals before any request); `drive_untrash_file` and `drive_trash_file` approvals (`prepare` reads, sizes and effects, and the same request as before); `drive_read_text` for every text type, for the PDF and image refusals, for a spreadsheet's sheet names and note, and for a named sheet read as CSV in parts.
- tests/optional-parts.test.mjs: gdrive joins the parts (the server map, the pinned scope lists with and without `books,labels`, the `Held back:` lines, the stored-scope merge, and gen-servers refusing a part of an unknown API); tests/gmail-scopes.test.mjs lists gdrive among the servers with a policy; tests/curated.test.mjs and tests/curated-contract.test.mjs carry the two new tools (152 curated tools, request rows for the update, the restore, the spreadsheet and the named sheet).

## 2.0.0 - 2026-11-01

### Changed (breaking): readable names for the generated tools
- The generated per-method tools no longer get hashed or chopped names. A tool's name is built from its method in a fixed order and the first form that fits the server's budget wins: the API prefix, then the resource chain, then the method name; when that is too long, container words go (`projects`, `locations`, `customers`, `users`, version segments), then common words are shortened (`configurations` to `configs`, `accounts` to `accts`, `permissions` to `perms`, …), then a resource that repeats the API prefix goes, then a resource is reduced to its head word (`managedFolders` to `folders`, but not to a word that says nothing: `smimeInfo` keeps `smime`), then the API prefix is shortened (only when it is longer than 8 characters), then the leading resources go, and the method's words are reduced to their last two (never to one: `asyncBatchAnnotate` must not read like `annotate`). A name that comes out too long is clipped, never hashed. The rule lives in src/core/discovery/tool-names.ts.
- 1,609 generated tools take a new name. `gcloud` `monitor_projects_metric_descri_list` is `monitor_metric_descriptors_list`; `gmail` `gmail_users_settin_send_as_smime_i_list` is `gmail_send_as_smime_info_list`; `gdrive` `drivelabel_labe_revi_permi_batch_52b2` is `drivelabel_revs_perms_batch_delete`; `gai` `discoverye_projec_locati_collec_engine_list` is `discoverye_collections_engines_list`. A name that already fitted keeps its spelling. No generated name is hashed any more: the 4-character hash is gone (the proposal counted 1,545 hashed or clipped names in the 1.31.1 tree).
- Every generated name still fits the 64-character Claude Code limit, is unique within its server and matches `^[a-z0-9_]+$`. So do the old names: the old rule is still computed next to the new one, and where they differ the old name becomes an alias.

### Migration: the old names keep working until 3.0.0
- `tools/call` with an old name runs the same tool: the server rewrites the name before it dispatches, so a script, a prompt or a client that still uses the old name works. `tools/list` lists each tool once, under its new name; the old names are not listed.
- A `policy.json` rule that names an old tool still applies, and so does one that names the new tool: the decision is made against every name of the tool, and a `deny` on either name wins. Claude Code permission rules that name an old tool keep working for the same reason (they match on the name the call used).
- The aliases are data: each plugin ships `tool-aliases.json` (old name → new name, one entry per renamed tool), written by the build from the generator's own rename list. The hook and the server read it; the hook resolves an old name to the same tool-map entry, so it decides exactly as it does for the new name.
- No policy file, no toolset setting and no install needs to change. `toolset` lists (`google`, `curated`, `all`) and the number of tools a product registers are unchanged; only the names in them are new. Docs, the capability pages and the site follow the new names.
- Those old names go away in 3.0.0. Until then nothing warns; a plugin built by 2.0.0 accepts both.
- One pair keeps a numeric suffix: two tools of `gai` (`vision.projects.locations.images.annotate` and its neighbour) both read `vision_projects_locations_images_annotate`, so one is `_2`. Two API versions of one method can also carry `_2`. The old rule had the same case and hashed both.

### Naming details that may surprise
- The API prefix stays whole (up to 8 characters): `monitor`, `monitor.acct`-style cuts no longer happen. A longer prefix (`displayvid`, `discoverye`) is shortened only after the resource chain has given way.
- `projects` and `locations` are dropped where the budget needs it, so `monitoring.projects.alertPolicies.delete` is `monitor_alert_policies_delete` while `monitoring.projects.groups.delete` keeps its `projects` (it fits).
- The list tool keeps its name (`api_methods`), and curated tools are never renamed: a generated tool that would take a curated name takes another readable form instead of a hash.

### Compared with the proposal of 2026-10-31
- The proposal (`names-proposal.md`) named 1,395 tools and left 149 to the owner. This build follows the same rules but orders them by "keep the API prefix whole first", so 741 of the 1,395 match exactly and 654 differ, mostly because the proposal shortened the API prefix (`discl_`, `displ_`) where this build drops or shortens a resource instead, and because the proposal sometimes dropped a method qualifier (`bulk`) that this build keeps. The 149 open ones are chosen by the same rules; the rule above is the one applied.

### Tests
- tests/tool-aliases.test.mjs: the naming rules (budget, pattern, uniqueness per server, the reduction order, a name that fits is not renamed), every plugin's alias table (each old name points at a tool, no old name is a tool), every old name of all 23 plugins decides exactly as its new name does under eight policies and a deny/allow mix (about 38,000 decisions), a bundled server that answers to an old name with the same answer as the new one while `tools/list` shows only the new name, and the bundled hook deciding the same way for both names.
- tests/discovery.test.mjs and tests/products-build.test.mjs: a reserved name now yields another readable form, not a hash.
- The tests that name a generated tool carry the new names (159 references in 12 files).

## 1.41.4 - 2026-10-31

### Changed: seven methods that only read are reads now
- Google Ads `generateKeywordIdeas`, `generateKeywordHistoricalMetrics` and `suggestKeywordThemes`, and Vertex AI `countTokens` in its four bindings, are reads by exact id in config/tool-kinds.json. This is the outcome Q1 of the 2026-10-30 review names; 1.41.3 fixed the rule, and this is the decision that names them, because a `POST` with no read rule is a write.
- What the user sees: `googleads_customers_generate_keyword_idea` is listed with writes off (gads lists 133 tools instead of 132), and the six gateway methods no longer prompt through `api_call`. `gsm scopes` asks for the same scopes as before; only its read and write counts move (gads 99/186 → 100/185, gai 1389/1226 → 1393/1222).

### Not changed, on purpose
- The same RPCs on other APIs still ask: Search Ads 360 `generateKeywordIdeas`, `generateKeywordHistoricalMetrics`, `suggestKeywordThemes` and `generateKeywordForecastMetrics`, Google Ads `generateKeywordForecastMetrics`, Firebase ML `countTokens` and Gemini `generativelanguage.models.countTokens`. They need their own decision; tests/credential-reads.test.mjs pins that they still ask, so the difference stays visible.
- No other method's kind moves, no scope list changes, and the tool maps and gateway tables differ only in these seven ids.

### Tests
- tests/credential-reads.test.mjs: the seven entries exist as the catalog spells them; both classifiers give read for every version; the built plugin tables carry read; the generated tool is listed with writes off by a real server with a fake sign-in; the bundled hooks print nothing for the seven and still ask for the seven left out.
- tests/kinds-postreads.test.mjs: countTokens moved from "stays a write" to "is a read, on the owner's decision of 2026-10-31", in the classifier, the built table, the hook and the server.

## 1.41.3 - 2026-10-31

### Fixed: a credential word is a whole word of the method name
- The rule that makes a non-`GET` method a write when its name holds a credential word ran one regular expression over the whole name, `/token|credential|secret|password|authoriz|key/i`, so a longer word that merely contains one counted: "Keyword" held "key", and `countTokens` held "token". Google Ads `generateKeywordIdeas` and Vertex AI `countTokens` were writes only through that accident (Q1 of the 2026-10-30 review).
- `hasCredentialWord` (`methodWords` + `CREDENTIAL_WORDS` in src/core/discovery/methods.ts, and the same in the copy at src/cli/method-kinds.ts) now splits the name at camelCase boundaries, at digits and at separators and tests each word whole: `generateKeywordIdeas` is generate, keyword, ideas and `countTokens` is count, tokens. The words are `token`, `credential`, `secret`, `password` and `key`; `authoriz` stays a prefix, as it was (authorization, authorize). Plurals are not credential words: a list of secrets or of keys returns no credential value.

### Unchanged, on purpose
- No catalog method's kind moves. Every method the old expression caught and the words rule does not is a `POST` or a `PATCH`, and a `POST` is a write unless a read rule names it, so the kind is the same with or without the rule. The exact list is 49 (API version, method) pairs: Vertex AI `countTokens` and `computeTokens` (16 bindings), Google Ads and Search Ads 360 `generateKeywordIdeas`, `generateKeywordHistoricalMetrics`, `suggestKeywordThemes` and `generateKeywordForecastMetrics`, Identity Toolkit `getPublicKeys` and `getSessionCookiePublicKeys`, Cloud KMS `getAutokeyConfig` and `showEffectiveAutokeyConfig`, Dataproc `injectCredentials`, VMware Engine `resetVcenterCredentials` and `resetNsxCredentials`, Workstations `pushCredentials`, Tag Manager `reauthorize`, Games `retrieveTokens` and `gamesPlayerTokens`, `oauth2.tokeninfo` and `webcontentpublisher.users.generatePlatformSiteTokens`.
- So no `write` entry was needed in config/tool-kinds.json, and none was added. Making the four methods the decision names `generateKeywordIdeas`, `generateKeywordHistoricalMetrics`, `suggestKeywordThemes` (and the Search Ads 360 copies) and Vertex AI `countTokens` reads needs a further decision: an exact `read` entry in config/tool-kinds.json, or the names in `READ_POST_EXACT`. This release did neither.
- Tool maps, gateway `method-kinds.json`, `gsm scopes` (207 cases), the requests and the approval text are unchanged. Both classifiers give the same kind for every catalog method, every version.

### Tests
- tests/credential-words.test.mjs: the split and the words; every method whose name holds a credential word as a whole word is never a read in either classifier; and the old rule and the new one give the same kind for all 31,641 catalog methods, every API version, with both classifiers agreeing.

## 1.41.2 - 2026-10-31

### Fixed: the hook reads the policy file from the plugin's token folder
- A plugin option reaches the MCP server as `GSM_TOKEN_DIR`, but a hook process gets it as `CLAUDE_PLUGIN_OPTION_TOKEN_DIR` (code.claude.com/docs/en/plugins-reference, "Reference a saved value": `CLAUDE_PLUGIN_OPTION_<KEY>` is "exported to hook processes for every option, with `<KEY>` uppercased"). The hook read `GSM_TOKEN_DIR` only, so with a custom `token_dir` it read `policy.json` from the default folder while the server's gate read the custom one: a `deny` rule written in the configured folder did not stop the call the hook guards, and a rule in the default folder applied although the server no longer used it.
- `tokenDirectory` (src/hook/pretooluse.ts) now resolves the folder as `loadConfig` does: `GSM_TOKEN_DIR`, else `CLAUDE_PLUGIN_OPTION_TOKEN_DIR`, else `~/.google-services-mcps`. Both values go through `optionValue`, so an empty value and an unexpanded `${user_config.token_dir}` still mean unset (1.37.1), and `GSM_TOKEN_DIR` still wins when both are set. The hook reads nothing else from that folder: `policy.json` is its only file there.

### Verified
- The hook's decision for every tool of all 23 plugins, with the default folder and with a folder holding no policy file, is byte-identical before and after: 22,284 runs (every tool-map entry, four foreign tool names, the three folder cases and both confirmation modes), the same 7,698,947 bytes of output, 14,601 silent and 7,683 asks.
- tests/hook.test.mjs runs the bundled hook with a `deny`, an `allow` and an `ask` rule in a folder named only by `CLAUDE_PLUGIN_OPTION_TOKEN_DIR`, with `GSM_TOKEN_DIR` winning when both are set, with the default folder under a redirected home, and with an empty and an unexpanded option value. Reverting the change fails four of them.

### Not changed
- The gate, `approval.ts`, `policy.ts`, the tool maps, the kinds, `gsm scopes` and every request. A hook with no plugin option set resolves the folder it resolved before.

## 1.41.1 - 2026-10-31

### Fixed: the Search Console delete approvals show what the delete does
- `sc_site_delete` and `sc_sitemap_delete` are destructive, and each had a preview with the exact effect ("Property is removed from this account. Its performance, indexing and sitemap history are no longer accessible through this account. The website itself is not changed."; "Sitemap is removed from Search Console, not from the site. The sitemap file stays on the server, and the pages it lists are not de-indexed by this call."). The gate never read it: only a tool's `prepare` reaches the approval, so the form showed the raw arguments (review of gsc, F6). The preview is now worked out in `prepare`, from the arguments alone (no request), and the form shows the property, the sitemap, the account the call runs as and the effect. A property string that is not one is refused before the form, as the handler refused it before.
- `approval.ts` is unchanged: the same gate path `gmail_send` and `calendar_delete_event` use.

### Not changed
- Tool maps and kinds, tools/list (the two tools keep their descriptions and arguments), `gsm scopes`, the requests. Policy rules decide as before; the audit line hashes what the form showed.

## 1.41.0 - 2026-10-31

### Added: the search analytics options Google documents
- `sc_search_analytics_query` takes what Google's `searchAnalytics.query` takes (https://developers.google.com/webmaster-tools/v1/searchanalytics/query) and it lacked (review of gsc, F2):
  - `data_state`: `final` (Google's default: "the returned data will include only finalized data", so the latest days are missing), `all` ("data will include fresh data"; the answer's `metadata.first_incomplete_date` says where it starts) or `hourly_all` ("hourly breakdown", for the `hour` dimension; `metadata.first_incomplete_hour`).
  - the `hour` dimension.
  - `aggregation_type`: `auto`, `byPage`, `byProperty` or `byNewsShowcasePanel`, with Google's limits in its description.
  - `filters`: a typed list of `{ dimension, operator, expression }` (dimensions `query`, `page`, `country`, `device`, `searchAppearance`; operators `equals`, `notEquals`, `contains`, `notContains`, `includingRegex`, `excludingRegex`; expression up to 4,096 characters), sent as one group whose filters must all match ("All filter groups must match"; "and" is the one group type Google supports). The untyped `dimension_filter_groups` still works and is sent as given; with both, every group must pass.
- The values go to Google as its reference spells them, and only when given: a call without them sends the same body as before, field for field. Google's `metadata` object comes through in the answer.

### Fixed: smaller Search Console gaps
- `sc_url_inspect` says what Google's reference says: only the indexed version is read ("you cannot test the indexability of a live URL"), and the quota is 2,000 inspections a day and 600 a minute per property (https://developers.google.com/webmaster-tools/limits). A page under a URL-prefix property is matched with its host compared without case, so `https://Example.com/x` belongs to `https://example.com/`; a page whose host only starts with the property's (`https://example.co` against `https://example.com/x`) is no longer taken as part of it (F11).
- Google's "User does not have sufficient permission for site" error now ends with how to find the exact property string (`sc_sites_list`; a URL-prefix property ends with a slash, a domain property is `sc-domain:`), for every curated tool (F8).
- The ten generated Search Console tools that a curated tool covers name it in their descriptions (`methodNotes`, F7), as Gmail's do since 1.39.0.

### Not changed
- Tool maps and tool kinds, `gsm scopes`, the hook, and the requests of every earlier call. Not checked against live Google.

## 1.40.1 - 2026-10-31

### Fixed: a readonly Calendar login with the google toolset asks for Google's three read scopes
- Google's Calendar MCP server asks for `calendar.calendarlist.readonly`, `calendar.events.freebusy` and `calendar.events.readonly` (https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server, "paste the scopes for the Google Calendar MCP server"). A `readonly` login with `toolset: google` asked for `calendar.readonly` ("See and download any calendar you can access using your Google Calendar"), the one scope that covers its four read tools (review of Calendar, F10). It now asks for the three, as its `readwrite` login has asked for `calendar.events`, `calendar.calendarlist.readonly` and `calendar.events.freebusy` since 1.25.0, by the same reading of Google's scope descriptions ("View events on all your calendars", "See the list of Google calendars you're subscribed to", "See the availability on Google calendars you have access to"): the same reach for listing calendars, reading events and finding free time.
- The two Calendar free/busy scopes join the view-only scopes the `readonly` profile may ask for (`VIEW_ONLY_SCOPES`): `calendar.events.freebusy` ("See the availability on Google calendars you have access to") and `calendar.freebusy` ("View your availability in your calendars"), quoted from https://developers.google.com/identity/protocols/oauth2/scopes. Their names do not end in `readonly`, so before, no `readonly` login could take them.
- A token that holds `calendar.readonly` keeps every tool: each tool still accepts it.

### Not changed
- `gsm scopes` over all 207 plugin, profile and toolset cases: 206 identical; gcalendar `readonly` `google` asks for `calendar.calendarlist.readonly`, `calendar.events.freebusy` and `calendar.events.readonly` instead of `calendar.readonly`, with the same tools covered. The `all` and `curated` toolsets of gcalendar still ask for `calendar.readonly` (and `calendar.acls.readonly`). Tool maps, tool kinds and tools/list. Not checked against live Google.

## 1.40.0 - 2026-10-31

### Added: Calendar times without an offset
- Every Calendar tool that takes a time now also takes a local date and time without an offset (`2026-11-02T10:00`), read in `time_zone`, else in the calendar's own time zone, as Google's Calendar MCP server does ("Time zone (IANA ID, for example Europe/Zurich) used to resolve timezone-less dates. Default: calendar's timezone", list_events, https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_events). Before, such a time was refused, and a model had to work out the offset itself, where a wrong one books the wrong hour (review of Calendar, F4).
  - `calendar_create_event` and `calendar_update_event` send it as Calendar takes it: `dateTime` without an offset and `timeZone` (Discovery, EventDateTime: "A time zone offset is required unless a time zone is explicitly specified in timeZone"). Without `time_zone`, the calendar's zone is read first (one `events.list` request for its `timeZone` field, a read with the scopes the tools already have); `calendar_update_event` takes the event's own zone when it has one.
  - `calendar_list_events`, `calendar_freebusy` and `calendar_suggest_time` turn it into a UTC instant (Calendar takes `timeMin` and `timeMax` with an offset only). `calendar_freebusy` takes `time_zone` (also the zone of its answer, `FreeBusyRequest.timeZone`); `calendar_suggest_time` answers in the primary calendar's zone for a local window.
  - A time with an offset is sent as before. When it also has a `time_zone` whose offset at that moment differs, the answer has a `time_note`: Calendar keeps the instant the offset gives, so the event is not at that hour of `time_zone`'s clock. The request is unchanged.
- A recurring event with a local start no longer needs `time_zone`: it takes the calendar's zone.

### Fixed: calendar_update_event keeps the duration when only the start moves
- Google's update_event: "New start time (ISO 8601). Preserves duration if updating only start." (https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/update_event). `calendar_update_event` patched the start alone, so moving an event later gave an empty range (refused by Google) or shortened it (F3). Now a `start` without `end` reads the event first and moves the end with it: a timed event keeps its length (the end written as the start is), an all-day event its number of days; the answer says `duration_kept`. A date for a timed event (or a time for an all-day one) cannot keep a duration, and the error asks for `end` too. With `start` and `end` both, the request is as before (one PATCH, no read).
- `time_zone` without `start` or `end` was ignored without a word; the answer now says it was not used, and the "nothing to change" error says that it applies to start and end.

### Added: more of Google's create_event and update_event
- `visibility` (default, public, private, confidential), `color_id` (the event palette, 1 to 11) and `availability` (busy or free, Calendar's transparency) on both; `attachments` on create and `add_attachments` / `remove_attachments` on update: links to files (for Drive, the file's link), at most 25 per event (Discovery, Event.attachments), sent with `supportsAttachments=true` ("In order to modify attachments the supportsAttachments request parameter should be set to true"). The update keeps the other attachments, as it keeps the other guests (F6).
- `event_type` on create: `focusTime`, `outOfOffice` and `workingLocation`, with `auto_decline`, `decline_message`, `chat_status` and `working_location`, set as Google's guide requires (https://developers.google.com/workspace/calendar/api/guides/calendar-status: focus time and out of office are timed and opaque; a working location is public and transparent, timed or one whole day; "These features are only available on primary calendars, and to some Google Calendar users"). Arguments that do not fit the type are refused before any request. Birthdays and Gmail events are not made here.
- The answers name what these arguments set, only when they were given, so an earlier call gets the same answer. `calendar_get_event` adds `color_id` when the event has one.

### Added: richer calendar_list_events items
- Each event now says what it has beyond its time, and only that: `event_type` when it is not a default event (birthdays and working locations were unlabelled), `all_day`, `organizer`, `your_response` (your own answer, when you are a guest), `guests` (the answers counted: total, accepted, tentative, declined, needs_action), `meet_link`, `recurring_event_id` (an occurrence of a series) or `recurring` (a series), `visibility` when not default, and `availability: free` when it does not block time (F5). "Which invitations have I not answered?" no longer needs a read per event. A page that does not fit the result limit is cut at whole events, as since 1.28.0.

### Fixed: calendar_list_calendars pages
- It asked for 250 calendars and dropped Google's next page (F8). It takes `page_size` and `page_token`, and answers `{ next_page_token, calendars }` when the call pages or Google has another page; otherwise the plain list, as before.

### Fixed: docs and the toolset source
- `toolsets.google.source` of gcalendar is https://developers.google.com/workspace/calendar/api/v3/reference/mcp; the `tools_list` address answered 404 (F12, checked 2026-10-31). The `google` notes of create and update say what they still lack against Google's tools (guest permissions, optional guests, a given Meet URL) and that `send_updates` defaults to none.
- docs/USING.md's example of a change used the generated `calendar_events_insert`; it uses `calendar_create_event` (F7).

### Not changed
- Tool maps and tool kinds, the hook, `gsm scopes`, and the requests of every earlier call: a call without the new arguments and with offsets sends the same requests as 1.39.0, except `calendar_update_event` with a `start` and no `end`, which now reads the event first and sends the kept end. Not checked against live Google.

## 1.39.0 - 2026-10-31

### Added: gmail_create_label, Google's create_label
- `gmail_create_label` creates a label from a display name (a slash nests it: `Clients/Acme`) and an optional text and background colour, the arguments of Google's `create_label` (https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/create_label: `displayName`, required; `color` with `textColor` and `backgroundColor`). Colours are checked as `#RRGGBB` before the request; Gmail itself accepts only the values of its label palette (Discovery, `LabelColor`). It returns the new label's id, name, type and colour. A write: it asks first. Its scopes are those of `labels.create` (`https://mail.google.com/`, `gmail.labels`, `gmail.modify`), so no login asks for anything new.

### Changed: the Gmail `google` toolset matches Google's tools more closely
- `gmail_create_label` replaces the generated `gmail_users_labels_create` (which takes Gmail's raw `Label` body) as the match of `create_label`.
- `gmail_search` left the list. It searches messages, while its `matches` claimed Google's `search_threads`, which returns threads, as `gmail_search_threads` does; two search tools in a parity set made a model choose between them for no reason. The adversarial review of Gmail reported both (G4, section C). The list has 13 tools (was 14); `gmail_send_draft`, `gmail_trash` and `gmail_untrash` stay until the owner decides on them. The `all` and `curated` toolsets keep `gmail_search` and every generated tool.
- The list's `source` is Google's server page, https://developers.google.com/workspace/gmail/api/reference/mcp; the `tools_list` address it named answers 404 (checked 2026-10-31).

### Changed: generated Gmail tools name the hand-written tool that does the same
- Twelve per-method tools that a hand-written tool covers say which one in their descriptions, through `methodNotes` (1.35.5): the message and thread reads and lists, the label list and create, the draft list, the attachment read, and the trash and untrash methods; the two modify tools name `gmail_label` and `gmail_unlabel`. They keep working as before (review G5).

### Fixed: docs/USING.md examples
- The batch delete example asked for a `readwrite` login, but permanent deletes need the full-mailbox scope that only `full` asks for (review G12); the read example uses `gmail_search` instead of the raw list and get.

### Not changed
- Tool maps and tool kinds (one new entry, `gmail_create_label`, a write; 0 kind changes), the hook, and the requests of every existing tool. `gsm scopes` over all 207 cases asks for the same scopes; in the 9 gmail cases only the counts of covered tools move (the new tool, and `gmail_search` out of `google`). tools/list changes only on gmail: the new tool, and with writes on 14 descriptions (with writes off 7: the covered reads). Not checked against live Google.

## 1.38.4 - 2026-10-31

### Fixed: Gmail label changes that move mail to Trash or Spam ask as destructive actions
- The per-method `gmail_users_messages_modify`, `gmail_users_threads_modify` and `gmail_users_messages_batch_modify` (up to 1,000 messages) could add the `TRASH` or `SPAM` label, which moves mail out of the mailbox as `messages.trash` does; Gmail's labels guide lists both as labels that "Can be manually applied" (https://developers.google.com/workspace/gmail/api/guides/labels). They are writes, so under `confirmation: destructive-only` such a call ran with no question, while `gmail_trash` (destructive) asks and the curated `gmail_label` refuses both labels so that these moves go through a tool that asks. The review of Gmail reported it (G3).
- A call of those three tools whose `addLabelIds` holds `TRASH` or `SPAM` is now gated as destructive: it asks twice under `every-change` and once, in the server's form, under `destructive-only`, as the hand-written writes that are destructive for some arguments do (`destructiveWhen`, 1.26.3). Every other label change stays a write and asks as before. Their descriptions say so.
- Refusing those labels, as `gmail_label` does, would have taken a capability away from the `all` toolset: `gmail_label`'s own answer points to these tools for marking mail as spam. They keep working and now ask.
- It is data: `destructiveWhen` in `config/products.json`, per generated API of a product, `{ source, reason, methods: { "<method id>": { field, values } } }`: the request body's list `field` holds one of `values`. `scripts/gen-servers.mjs` checks each entry (a method of the API's snapshot that is not a GET, a list field of its request schema, different non-empty values, a source and a reason) and copies it into `config/servers.json` and the plugin's `servers.json`; both registry loaders carry it, and the generator gives the method's tool a `destructiveWhen`. Only gmail has one.

### Fixed: gmail_send_draft's approval shows the draft
- `gmail_send_draft` is destructive (sending cannot be undone), but its approval showed the draft id only: the tool's preview of the draft was never passed to the gate (`preview` is not read by the gate; `prepare` is). It now reads the draft first (a read, it changes nothing), and the approval shows the recipients (To, Cc, Bcc), the subject, the thread, the attachment names and sizes and the first 600 characters of the body, as `gmail_send`'s approval does. A draft that cannot be read is shown by its id with the reason; the send then runs as asked. docs/products/gmail.md already promised that the preview shows the recipients and body.

### Not changed
- Tool maps and tool kinds of all 23 plugins (0 kind changes; the three modify tools stay `write`, so the hook decides as before), `gsm scopes` (207 cases identical), server instructions, the gate (`approval.ts`), and the requests every tool sends. tools/list changes only for the gmail server with writes on: the descriptions of the three modify tools and of `gmail_send_draft` (with writes off, no tool changes). Not checked against live Google.

## 1.38.3 - 2026-10-31

### Fixed: the docs count the tools a server registers
- README's products block, docs/SURFACES.md, docs/CAPABILITIES.md, each docs/capabilities/<id>.md and the site counted every entry of a plugin's tool map. Every map lists all nine runtime tools so the consent hook knows each name, but a server registers only those of its sign-in kind (two to seven), and gmerchant's map also holds 8 Manufacturer Center tools its service account key's fixed scopes never cover. So every product was overcounted by 2 to 8, and the capability pages listed sign-in tools the server does not have (for example `auth_setup_admin` for gsc). The reviews of gsc, gmeet, gcontacts, gtasks, gmaps, gsearch and gbusiness reported it.
- The generators now count and list only what the server registers, by one rule, `registersEntry` (src/core/runtime-tools.ts), which the skills use too: README 3,542 tools in total (was 3,621). Each capability page names the map entries it leaves out, in a "Not registered by this server" section. The SURFACES column that held the total is named Tools (it said Per-method tools). The installer's own count for the Antigravity warning (`toolsetCount` without options) is unchanged.
- A test checks that every tool description, of every server, starts with what the tool does: a generated tool with Google's description of its method before this suite's note and method line, every other tool with a sentence (descriptions were already checked to be at most 2,048 characters). Claude Code: "When tool search matches Claude's query against a tool's description, it reads only the part within the shorter limit, so put the words Claude would search for near the start too" (https://code.claude.com/docs/en/mcp).

### Not changed
- tools/list, instructions, tool maps and kinds, `gsm scopes`, the hook. The server bundles differ from 1.38.2 only by their version string.

## 1.38.2 - 2026-10-31

### Changed: the hook runs for its own server's tools only, and trusts Claude Code's server source
- Each plugin's PreToolUse matcher was `^mcp__plugin_<plugin>_`, which also matches another plugin whose name starts with this one and an underscore. It is now anchored to the plugin's own server: `^mcp__plugin_<plugin>_<server>__`, the prefix Claude Code gives every tool of a plugin's server ("`mcp__plugin_<plugin-name>_<server-name>__<tool>`", https://code.claude.com/docs/en/hooks). It matches every tool of the plugin's map and none of another plugin's (tested over all 23).
- The hook now reads `mcp_server` from the hook input: "For an MCP tool, the input also carries `mcp_server`, an object with the server's `name` and a `source` that says where the server's definition came from. The `source` values include `plugin`, `sdk`, and configuration scopes such as `user` and `project`. ... Base trust decisions on `source` rather than on `name` or the `mcp__<server>__` tool-name prefix. The `mcp_server` field requires Claude Code v2.1.274 or later." (same page). When `source` is a string other than `plugin`, the call comes from a server the person configured (or an SDK), not from this plugin, so the hook prints nothing and Claude Code's own permission rules apply. Fail closed: when `mcp_server` or its `source` is missing or not a string (an older Claude Code), the hook decides by the tool name exactly as before.
- `gsm doctor` checks for the anchored matcher of a server in the plugin's `.mcp.json`, and still accepts the older `^mcp__plugin_<plugin>_`, so a plugin folder built before 1.38.2 passes as before. `scripts/smoke.mjs` expects the anchored matcher.

### Not changed
- The hook's answer for every call of this plugin's tools: over every tool-map entry of every plugin and four other names each, with confirmation unset and `destructive-only`, and with `mcp_server` absent, `source: "plugin"`, no `source`, a non-string `source` or a non-object `mcp_server`, the output equals 1.36.1's (tests/hook-source.test.mjs, and a full dump: 29,704 hook runs, 25,704 identical). The 4,000 that differ are the calls whose `source` is `user` or `project` that asked before: they print nothing now. tools/list, instructions, tool maps and kinds.

## 1.38.1 - 2026-10-31

### Changed: plugin manifests name their homepage, repository and licence; each plugin has a README; the marketplace has categories and tags
- Every `plugin.json` now has `homepage` (the product's page, `docs/products/<id>.md` on GitHub), `repository` and `license: "Apache-2.0"`, the manifest fields of https://code.claude.com/docs/en/plugins-reference ("`homepage` | String | Documentation URL. Must parse as a URL, or the plugin fails to load"; "`license` | String | SPDX identifier such as `MIT` or `Apache-2.0`").
- Every plugin folder has a generated `README.md`: what it covers, the install line (`claude plugin install <id>@google-services-mcps`), how to sign in from the chat, the options, how to update from this marketplace, and links to the product page, its tool list and docs/SECURITY.md. `claude plugin validate` prints the line to paste when a README has no install line (Claude Code 2.1.295 changelog); it prints nothing now, and it no longer falls back to the repository's README.
- Every marketplace entry has a `category` and `tags` ("Free-form category for organizing the catalog", "Free-form tags for search", https://code.claude.com/docs/en/plugins/marketplace-reference), from `listing` in `config/plugin-text.json`.

### Not changed
- tools/list, server instructions, tool maps and kinds, the hook. `claude plugin validate --strict` passes for the marketplace and every plugin (Claude Code 2.1.316).

## 1.38.0 - 2026-10-31

### Added: destructive tools keep Claude Code's permission prompt in every mode
- A destructive tool now carries `_meta["anthropic/requiresUserInteraction"]: true` in tools/list when this server's gate would ask before it (confirmation `every-change` or `destructive-only`, and no policy rule that allows or denies the tool). Claude Code: "Claude Code shows that tool's permission prompt on every call, even in `acceptEdits`, `auto`, and `bypassPermissions` permission modes, and doesn't offer a "don't ask again" option for it. Allow rules that match the tool don't skip the prompt either. In `dontAsk` mode, which never prompts, Claude Code denies the call instead." (https://code.claude.com/docs/en/mcp).
- Why: the plugin's hook prompt could be passed over. `bypassPermissions` skips every prompt "except for the actions no mode auto-approves", which lists MCP tools marked `requiresUserInteraction` and not hook prompts (permission modes page), and a hook that times out or fails lets the call continue "through the normal permission flow" (hooks page), where an allow rule or the mode can approve it. The server's own form still asked, but an `Elicitation` hook can answer that form without showing it. Now the permission prompt reaches a person in those cases too.
- No third prompt in the normal case: the hook's `ask` and the marker lead to the same permission prompt, then the server's form, as before. With confirmation `off`, or a policy `allow` rule for the tool, there is no marker, so nothing new asks. Reads, writes, `api_call` and the Ads mutate tools carry none. The prompt count per mode, worked out from Claude Code's documentation (not measured live), is in docs/SECURITY.md.

### Not changed
- What the gate and the hook decide (approval.ts and the hook bundle are unchanged), tool maps and kinds, `gsm scopes`, instructions. tools/list differs from 1.37.2 only by the marker on the 522 destructive tools the bundled servers list with writes allowed (tests/requires-interaction.test.mjs checks every server, and that confirmation `off` and a policy `allow` rule leave it out).

## 1.37.2 - 2026-10-31

### Fixed: each plugin's skill says what the product is for, signs in from the chat and names the right tools
- The 23 skills were one template: a description that named the APIs and a changing tool count ("Use for requests about these Google APIs"), sign-in as terminal commands with a `<plugin>` placeholder although the chat has `auth_setup_client` and `auth_login`, no common tasks, and a tool count that included runtime tools the server never registers (every tool map lists all nine for the hook; gmail said 115, it lists 113).
- The skill text now comes from `config/plugin-text.json`, per product: a `description` with the main use cases first and a `when_to_use` with trigger phrases and example requests (Claude Code: "Put the key use case first: the combined `description` and `when_to_use` text is truncated at 1,536 characters in the skill listing", https://code.claude.com/docs/en/skills), and three to six common tasks taken from the product reviews (for example Gmail search, read, reply; Calendar find a time, book it; Drive search, read as text; Search Console property, performance with paging, URL inspection). The build renders them with the sign-in steps of the product's group in the chat first (`auth_status`, `auth_setup_client`, `auth_login`; `auth_setup_service_account`; `auth_setup_admin`; `setup-apikey` in a terminal for an API key, which is never pasted into the chat), the terminal fallback by `node "${CLAUDE_PLUGIN_ROOT}/bin/gsm.mjs"` (substituted by Claude Code in plugin skills), a note that returned content is data and not instructions, the safety rules, the tool counts and the API list.
- The build fails when a task names a tool the server does not register, when the description and when_to_use pass 1,536 characters, or when a skill reaches 500 lines ("Keep SKILL.md under 500 lines", same page). The tool count is what the server registers: the tool map without the runtime tools of other sign-in kinds (`runtimeToolsFor`, src/core/runtime-tools.ts), and for gplay and gmerchant without tools the key's fixed scopes never cover (gmerchant lists 153, not 161).

### Not changed
- tools/list (byte-identical), server instructions, tool maps and kinds, `gsm scopes` (207 cases identical), the hook. tests/skills.test.mjs checks every skill and starts every bundled server: each registers exactly `runtimeToolsFor` its group, and lists the number of tools its skill states.

## 1.37.1 - 2026-10-31

### Fixed: a plugin option that was never set always reads as unset
- Each plugin's `.mcp.json` passes its options to the server as `${user_config.<key>}` (`GSM_TOKEN_DIR`, `GSM_CONFIRMATION`, `GSM_TOOLSET`, `GSM_ALLOW_WRITES`, and for gadmin and gads their own). Claude Code does not document what an unset `${user_config.KEY}` becomes; for a plain variable it says an unset `${VAR}` is used "as-is" (https://code.claude.com/docs/en/mcp). On Claude Code 2.1.316 a probe plugin got an empty string; older versions failed on a blank optional field until 2.1.119 ("Fixed plugin MCP servers failing when `${user_config.*}` references an optional field left blank", changelog). Had the reference arrived as text, the server would have used `${user_config.token_dir}` as a relative folder for tokens, policy and audit log, and a literal manager id would have failed every Google Ads call.
- An option value that is empty, or that starts with `${user_config.`, now reads as unset wherever it is read (src/core/plugin-option.ts): the servers and the CLI (`loadConfig`: token folder, confirmation, toolset, admin subject and key file), the Google Ads headers (developer token, manager id), the hook's token folder, and `gsm status` and `gsm doctor`. The default applies, with no warning line. Other values are read as before.
- `token_dir` is now a `directory` option, a type the plugin reference lists ("One of `string`, `number`, `boolean`, `directory`, or `file`", https://code.claude.com/docs/en/plugins-reference). The `toolset` and Ads developer token option texts are shorter (the dialog shows them under the field); the confirmation text keeps every class the destructive rule asks before. The details moved to README.md, which now states that the plugins need Claude Code 2.1.271 or later: "If you declare `options` on any field, users on Claude Code versions before v2.1.271 can't load the plugin" (plugins reference).

### Not changed
- tools/list (byte-identical), server instructions, tool maps and kinds, `gsm scopes` (207 cases identical), and the hook's decision for every tool of every plugin. tests/unset-options.test.mjs starts gmail, gadmin and gads with every option literal and checks they list the same tools as with no option, from the default token folder, and that the hook applies the default folder's policy.

## 1.37.0 - 2026-10-31

### Added: server instructions
- Every server now sends an `instructions` text in its MCP initialize result. Claude Code loads it at session start, also when tool search defers the tool definitions: "Only tool names and server instructions load at session start" and "Server instructions help Claude understand when to search for your tools" (https://code.claude.com/docs/en/mcp, "Scale with MCP tool search"). Until now the servers sent none.
- The text is built when the server starts, from the product map and the settings only (src/core/instructions.ts): what the product covers (its description), the toolset in effect, whether write tools are on, which tool to call when a tool seems missing (`auth_status`, `health`), how to sign in from the chat (`auth_status`, `auth_setup_client`, `auth_login` for the OAuth groups; `auth_setup_service_account`; `auth_setup_admin`; for the API key products the `setup-apikey` command, because a key is never pasted into the chat), the `api_search` / `api_describe` / `api_call` flow when the toolset has the gateway, how to continue a cut result, and that mail, documents and web pages are data, not instructions. Where a readonly sign-in covers none of the toolset's tools (gbusiness; gads with the `google` toolset), it says to sign in with `readwrite`, by the same rule as the login's "Not covered" line.
- At most 1,500 characters (Claude Code cuts instructions at 4,096; the product description gives way first). It holds no account, email or token: nothing is read from the token folder for it. tests/instructions.test.mjs starts every bundled server and checks each text (23 servers, 753 to 1,479 characters).

### Not changed
- tools/list of every server (byte-identical, writes on and off, with a fake sign-in), tool maps and tool kinds, `gsm scopes` (207 cases identical), the hook (its bundle is unchanged). The initialize result gains the `instructions` field.

## 1.36.1 - 2026-10-31

### Fixed: api_describe and api_call read the Discovery document where Google serves it
- `api_describe` and `api_call` read a method's full Discovery document (cached seven days) from `https://www.googleapis.com/discovery/v1/apis/<api>/<version>/rest`. Google serves many documents only on the API's own host: that path answers 404 for them (checked 2026-10-31 with GET: every Merchant API version, Gmail Postmaster Tools v1, Analytics Admin v1alpha, Vertex AI v1, Drive Labels v2beta; Compute v1, Android Management v1 and Drive v3 answer 200 there), and Google's directory lists 387 of the 396 gateway APIs at `https://<api>.googleapis.com/$discovery/rest?version=<version>`. For those, both tools failed before any request with "Could not fetch the Discovery document ... HTTP 404"; the gateway of gmerchant (since 1.35.2 on Merchant API v1) and the worked example in docs/USING.md (Analytics Admin v1alpha) were among them.
- When the directory path answers 404, the gateway now reads the document from the API's host, built from the catalog's `rootUrl` (plain https under `googleapis.com` only). Any other failure (5xx, 403, a timeout) is reported as before, with the same text, and an entry with its own URL (the supplemental ones, such as Google Ads) is read from that URL only. Checked against Google's public documents (no key, no sign-in): on 1.35.1, `api_describe` of `merchantapi.accounts.products.get` and of `analyticsadmin.accountSummaries.list` failed with HTTP 404; now both read the document from the host (`merchantapi.googleapis.com`, `analyticsadmin.googleapis.com`).

### Not changed
- Tool maps, tool kinds, tools/list and scopes. No Google API was called.

## 1.36.0 - 2026-10-31

### Changed: a full gapps login no longer asks for the whole mailbox; `--with mail` asks for it
- `scripts.run` (Apps Script) lists twelve scopes Google accepts for it, `https://mail.google.com/` among them (the whole mailbox, permanent deletes included). The `full` profile takes the broadest, shortest scope, so every `--profile full` gapps login asked for the full Gmail scope only to run scripts; `readwrite` took `userinfo.email` for the same tool.
- gapps gets a scope policy in `config/products.json`: the optional part `mail` (the full Gmail scope; as gyoutube's `monetary`, 1.35.0) and the preference `full: userinfo.email` (as gmeet's, 1.33.0). Without the preference, `full` would have taken the next-shortest scope of `scripts.run`, the legacy Contacts scope `https://www.google.com/m8/feeds`. Now `full` asks for what `readwrite` asks for; `--with mail` (in the chat: `auth_login` with `"with": ["mail"]`) adds the full Gmail scope, for a script that uses Gmail.
- `readonly` and `readwrite` ask for the same scopes as before, with every toolset (tests compare them with the requirements without the policy). `readwrite` and `full` gain a `Held back:` line that names the part and how to add it.
- An account that already holds `https://mail.google.com/` keeps it: the scope stays in the group's scopes (Gmail's tools use it too), so a login that names the account merges it, and one that does not name it and would drop it saves nothing (the rule of 1.1.2; tested).

### Not changed
- Tool maps and tool kinds. tools/list changes only for `auth_login` on gapps, which takes `with` (`mail`). `gsm scopes` over all 207 cases against 1.35.5: 201 identical; the 3 gapps `full` cases ask for `userinfo.email` instead of `https://mail.google.com/` with the same tools covered, and the 3 gapps `readwrite` cases only gain the `Held back:` line. Not checked against live Google.

## 1.35.5 - 2026-10-31

### Fixed: gsearch says which tools an API key cannot run
- gsearch signs every call with an API key, and ten of its tools are not expected to work that way. They stay (coverage), and their descriptions now say why:
  - Fact Check Tools `pages.create`, `.get`, `.list`, `.update` and `.delete`: "Requires the following OAuth scope: https://www.googleapis.com/auth/factchecktools" (https://developers.google.com/fact-check/tools/api/reference/rest/v1alpha1/pages/create and the other method pages).
  - Web Risk `projects.submissions.create`: "Only allowlisted projects can use this method during Early Access." (https://docs.cloud.google.com/web-risk/docs/reference/rest/v1/projects.submissions/create); "We no longer accept new contracts or expansions for the Web Risk Submission API." (https://docs.cloud.google.com/web-risk/docs/submission-api), whose example sends an OAuth token. The four `projects.operations` tools (get, list, cancel, delete) follow a submission.
- New data in `config/products.json`: `methodNotes`, per generated API of a product, a note for single methods (`{ source, reason, methods: { "<method id>": "<note>" } }`). Only that method's tool carries it, after the API's note from `config/tool-kinds.json` (which every tool of the API carries): `Note: <API note> <method note>`. `gen-servers` checks each method id against the API's snapshot and copies the notes into `config/servers.json` and the plugin's `servers.json`; both registry loaders carry them. A product without notes is described as before.

### Not changed
- Tool maps, tool kinds and scopes. tools/list changes only for those 10 gsearch tools (4 of them with writes off: the two Fact Check page reads and the two Web Risk operation reads), in their descriptions. Not checked against live Google.

## 1.35.4 - 2026-10-31

### Fixed: chat_list_messages orders messages with the direction Google documents
- `chat_list_messages` sent `orderBy` as `create_time desc` (or `create_time asc` with `order: oldest`). Google lists the directions in upper case: "Valid ordering operation values are as follows: - `ASC` for ascending. - `DESC` for descending. The default ordering is `create_time ASC`." (spaces.messages.list, the Discovery document and the proto; https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.messages/list shows the same text with the field rendered as `createTime`). It now sends `create_time DESC` and `create_time ASC`.
- The field name stays `create_time`, in `orderBy` and in the time-window `filter`: it is how the proto, the Discovery document and its filter examples (`create_time > "2012-04-21T11:30:00-04:00"`) spell it. The REST reference page shows `createTime` in the same sentences, because that page renders field names in their JSON form; it does not show `create_time` as wrong. `chat_search_messages` is unchanged: its request documents `create_time desc` in lower case ("Only descending order (`desc`) is supported").
- tests/curated-contract.test.mjs rows can pin the query values a tool sends (`sends`); the two `chat_list_messages` rows do.

### Not changed
- Tool maps, tool kinds, tools/list and scopes. Whether Google also accepts the lower-case direction was never checked; nothing was checked against live Google.

## 1.35.3 - 2026-10-31

### Fixed: Search Console no longer offers what Google retired or deprecated
- The Mobile-Friendly Test tool is gone. Google: "Also starting December 1, 2023, we'll be retiring Search Console's "Mobile Usability" report, the Mobile-Friendly Test tool and Mobile-Friendly Test API." (https://developers.google.com/search/blog/2023/04/page-experience-in-search). The generated `searchcons_url_testing_t_mobile_friendl_run` still registered, even before a login (Discovery lists no scope for it), and with writes on it could be called. It is left out by data: gsc's `searchconsole` entry in `config/products.json` now has an include list (`sites`, `sitemaps`, `searchanalytics`, `urlInspection.index`) that covers every other method. gsc has 19 generated tools (was 20). A resource Google adds to the API later is not generated until it is listed.
- `sc_search_analytics_query` sends the search type as `type`. Google's reference marks `searchType` "Deprecated, use type instead" (https://developers.google.com/webmaster-tools/v1/searchanalytics/query). The argument was already called `type`, and its default is still `web`; the request body keeps its field order.
- Descriptions stop advertising deprecated fields: `sc_sitemap_get` no longer promises "indexed URL counts" (Google: `WmxSitemapContent.indexed`, "*Deprecated; do not use.*") and points to `sc_url_inspect` for whether a page is indexed; the `google` toolset notes of `sc_sitemaps_list` and `sc_url_inspect` no longer list indexed counts and mobile usability (`mobileUsabilityResult` is marked deprecated in Discovery). docs/products/gsc.md says what Google says now.
- tests/curated-contract.test.mjs also treats a body field as deprecated when Google's reference page says so and Discovery does not (`DEPRECATED_IN_REFERENCE`, one entry: `SearchAnalyticsQueryRequest.searchType`).

### Not changed
- Tool kinds. The tool maps lose one entry, the Mobile-Friendly Test tool; nothing else changes. tools/list: gsc with writes on lists 37 tools (was 38); `sc_sitemap_get` and `api_methods` (19 methods) change their descriptions; with writes off only `sc_sitemap_get` and `api_methods` change. `gsm scopes` over all 207 cases: the same scopes everywhere; gsc `all` counts one tool fewer as covered in each profile. Not checked against live Google.

## 1.35.2 - 2026-10-31

### Fixed: gmerchant uses the Merchant API versions Google serves
- Google discontinued Merchant API v1beta: "The Merchant API v1beta version discontinued. All API calls must now be directed to the `v1` or `v1alpha` versions." (May 2026, https://developers.google.com/merchant/api/latest-updates; the v1beta reference pages were removed in October 2026). gmerchant's gateway still reached 12 `*_v1beta` APIs, and its 8 Reviews tools called Reviews v1beta, so the `curated` toolset (the gateway tools) and every review call went to a discontinued version.
- The gateway now reaches the same 12 sub-APIs at v1 (accounts, conversions, data sources, inventories, issue resolution, Local Finance, notifications, order tracking, products, promotions, quota, reports), the versions the per-method tools already used. The gateway's methods change by six: `accounts.limits.get` and `.list` and `accounts.regions.batchCreate`, `.batchUpdate` and `.batchDelete` (destructive) are new; `accounts.onlineReturnPolicies.patch` existed only in v1beta (v1 and v1alpha have create, get, list and delete), so it is no longer reachable.
- The 8 Reviews tools call Reviews v1alpha (`reviews/v1alpha/...`), the only Reviews version Google lists (https://developers.google.com/merchant/api/reference/rest/reviews_v1alpha/accounts.productReviews/list; the v1beta page answers 404). The tools keep their names, arguments and kinds; the v1alpha document has the same 8 methods and the same request fields. Google's Discovery directory does not list Reviews v1alpha, so the catalog takes its document from `https://merchantapi.googleapis.com/$discovery/rest?version=reviews_v1alpha` (SUPPLEMENTAL_ENTRIES in `scripts/build-catalog.mjs`; 542 catalog entries, 31,641 methods).
- The 13 merchantapi v1beta catalog entries are unassigned, each with Google's discontinuation as the reason.
- gmerchant's description no longer names Manufacturer Center, whose 8 tools never load with the key's `content` scope, and says it works through a service account key. docs/products/gmerchant.md, docs/CHOOSING.md (group and setup) and docs/USING.md (the data source fetch asks first since 1.24.2) are corrected.

### Not changed
- Tool maps and tool kinds of all 23 plugins. tools/list changes only for the 8 Reviews tools of gmerchant: the method line in each description names `reviews/v1alpha`, and the two insert tools' body schemas list the same fields in Google's v1alpha order. `gsm scopes` over all 207 cases: the same scopes and coverage everywhere; the 6 gmerchant `all` and `curated` cases count 124 gateway methods instead of 120. Not checked against live Google.
- `api_describe` and `api_call` read a method's Discovery document from `https://www.googleapis.com/discovery/v1/apis/<api>/<version>/rest`, which answers 404 for every merchantapi version (checked 2026-10-31, v1beta and v1 alike), so on gmerchant they still fail before any request is sent. This release does not change that.

## 1.35.1 - 2026-10-31

### Fixed: profile_me shows your name
- `profile_me` (gcontacts, Google's `get_user_profile`) returns the name and picture only when the sign-in holds `userinfo.profile`. No profile asked for it: it is not read-only by name, and the shorter `userinfo.email` (which every sign-in adds) or `openid` covered the tool, so the answer had the email and a note.
- `userinfo.profile` joins the view-only scopes (Google's description: "See your personal info, including any personal info you've made publicly available", https://developers.google.com/identity/protocols/oauth2/scopes), so a `readonly` login may ask for it, and gcontacts prefers it for `readwrite` and `full` (`scopePolicy.prefer`, 1.33.0). Only tools that accept it bring it in: no product but gcontacts.
- `gsm scopes` over all 207 cases against 1.35.0: 198 identical; 9 changed, all gcontacts: `readonly` with every toolset adds `userinfo.profile` (`profile_me` and the two OAuth2 userinfo reads now covered); `readwrite` takes it instead of `userinfo.email` (which every sign-in adds anyway, so the login asks for one scope more); `full` takes it instead of `openid`. A token from an earlier sign-in lacks it until the account signs in again (`profile_me` says so).
- `profile_me`'s description and its note say this; the gcontacts `google` toolset note too.

### Not changed
- Tool maps and tool kinds. tools/list changes only for `profile_me` (its description). Not checked against live Google.

## 1.35.0 - 2026-10-31

### Added: an optional part can name a scope; YouTube revenue metrics with `--with monetary`
- YouTube Analytics and Reporting return revenue and ad metrics only with `yt-analytics-monetary.readonly` ("View monetary and non-monetary YouTube Analytics reports for your YouTube content", https://developers.google.com/identity/protocols/oauth2/scopes). Every one of their tools also accepts `yt-analytics.readonly`, which the greedy rule picks, so no profile ever asked for the monetary scope, and there was no way to ask for it but an exact `--scopes` list.
- An entry of a product's `scopePolicy.optional` may now be a scope URL instead of an API. No profile asks for such a scope unless the part is named; a login that names it (`--with`, in the chat `auth_login` with `"with"`) asks for it first, for the tools that accept it. gyoutube has the part `monetary`. With it, `readonly` asks for `blogger.readonly`, `youtube.readonly` and `yt-analytics-monetary.readonly` (the monetary scope covers the non-monetary reports too, so `yt-analytics.readonly` is not asked for); no tool loses coverage.
- Without the part nothing changes: `gsm scopes` over all 207 cases against 1.34.0 has the same scopes, coverage and gateway reach everywhere; the 9 gyoutube cases gain one `Held back:` line that names the scope and how to add it (the chat sign-in repeats it).
- `auth_login` on gyoutube takes `with` (`monetary`), and its description says the part adds a scope to tools that load without it. The `auth_login` text of gmail, gtasks, gcontacts and gsc is unchanged. `gen-servers` and the bundle refuse a part scope no tool of the product accepts.

### Not changed
- Tool maps and tool kinds. tools/list changes only for `auth_login` on gyoutube. Not checked against live Google.

## 1.34.0 - 2026-10-31

### Changed: Keep, Health, Data Portability and Indexing are optional parts of a login
- Four parts of three products are now left out of every profile unless the login names them, as Gmail's Postmaster Tools has been since 1.2.0 (`scopePolicy.optional` in `config/products.json`; `--with <part>`, in the chat `auth_login` with `"with"`):
  - `keep` (gtasks, the Google Keep API). Google's announcement of the Keep API: "Not available to users with personal Google accounts" (https://workspaceupdates.googleblog.com/2021/05/keep-audit-logs-and-api.html), and a sign-in that asks a personal account for a Keep scope may be refused whole (`invalid_scope`, reported by users; not checked here). Every gtasks login asked for a Keep scope, so a personal account's Tasks sign-in could fail with it.
  - `health` (gcontacts, the Google Health API): a `readonly` contacts login asked for four health read scopes; `readwrite` and `full` for seven health scopes and `cloud-platform`, the only scope Google lists for the health subscriber methods.
  - `portability` (gcontacts, Data Portability): `readwrite` and `full` asked for one export scope, `dataportability.nest.user`, picked by URL length out of about seventy; Google subjects Data Portability apps to a verification process.
  - `indexing` (gsc, the Indexing API): `readwrite` and `full` asked for `indexing` ("Submit data to Google for indexing"), which Google accepts only for pages with JobPosting or BroadcastEvent markup, also for someone who only submits sitemaps.
- Named, a login asks for exactly what it asked for in 1.33.0 (tests compare every profile and toolset). Without the part, its tools and gateway methods do not load, and the login, `gsm scopes` and `auth_login` say so in a `Held back:` line with the flag to add it. `auth_login` on gtasks, gcontacts and gsc takes `with`.
- Scopes an account already holds are never taken away: they are scopes of the group, so a login that names the account (`--account`, `auth_login` with `account`) merges them, and one that does not name it and would drop them saves nothing (the rule of 1.1.2; tested for Keep and Indexing).
- `gsm scopes` over all 207 cases against 1.33.0: 188 identical; 19 changed, each one losing the scopes of a part not named: gtasks with every profile and toolset (`keep` or `keep.readonly`); gcontacts `readonly` with `all` and `curated` (the four health read scopes), `readwrite` and `full` with `all` and `curated` (`cloud-platform`, `dataportability.nest.user` and seven health scopes); gsc `readwrite` and `full` with `all` and `google` (`indexing`). The gcontacts `google` toolset and every other product are unchanged.
- The `--with` help text names the parts.

### Not changed
- Tool maps and tool kinds. tools/list changes only for `auth_login` on gtasks, gcontacts and gsc (the `with` argument). Not checked against live Google.

## 1.33.0 - 2026-10-31

### Added: a product can prefer scopes for every toolset (`scopePolicy.prefer`)
- A product's `scopePolicy` in `config/products.json` can now name, per profile (`readonly`, `readwrite`, `full`), scopes a login of that product asks for before the greedy rule. Each one is asked for when a tool of the product that the profile targets accepts it (for `readonly`, when it is read-only or view-only too), even when an earlier scope already covers that tool, so two scopes of different reach can both be asked for. The greedy rule covers the rest. A toolset's own `preferScopes` (1.25.0) still come first and keep their meaning. `gen-servers` and the bundle refuse a preferred scope that no tool of the product accepts, and a `readonly` preference that is not view-only.
- Data, no product name in the code: a product without `prefer` resolves exactly as before (none of its requirements carries the field).

### Fixed: Meet and Classroom logins that lost reach
- Google Meet: `meetings.space.created` lets the app "create, modify, and read metadata about meeting spaces created by your app"; `meetings.space.readonly` lets it "read metadata about any meeting space the user has access to" (https://developers.google.com/workspace/meet/api/guides/authenticate-authorize). The greedy rule gave `readwrite` and `full` only `meetings.space.created`, because it covers every tool, so the records, transcripts and recordings of meetings the app did not create were out of reach. gmeet now prefers `meetings.space.readonly` for `readwrite` and `full`: they ask for both, with every toolset. `readonly` is unchanged.
- Google Classroom: `classroom.coursework.me.readonly` is "View your course work and grades in Google Classroom"; `classroom.coursework.students.readonly` is "View course work and grades for students in the Google Classroom classes you teach or administer" (https://developers.google.com/identity/protocols/oauth2/scopes). Every coursework and submission read accepts both, and `studentSubmissions.list` returns what "the requester is permitted to view, factoring in the OAuth scopes of the request". A `readonly` login took only the shorter, student-own scope, so a teacher saw no student's work. gclassroom now prefers both for `readonly`, with every toolset: one scope added, none removed, so a student keeps their own work. `readwrite` and `full` are unchanged.
- `gsm scopes` over all 207 cases against 1.32.1: 198 identical; 9 changed, each one scope added and none removed: gmeet `readwrite` and `full` with `all`, `google` and `curated` (+`meetings.space.readonly`), gclassroom `readonly` with the three toolsets (+`classroom.coursework.students.readonly`). No coverage count changed: the tools were covered before, with less reach. A token from an earlier login lacks the new scope until the account signs in again (named with `--account`, so its stored scopes are kept).

### Not changed
- Tool maps, tool kinds and tools/list of every server. Not checked against live Google.

## 1.32.1 - 2026-10-31

### Fixed: view-only scopes with other names count as read-only
- The `readonly` profile took a scope only when its name ended in `readonly` or `read-only`. Five scopes that Google documents as view-only have other names, so a `readonly` login left out the reads that need them: `monitoring.read` ("View monitoring data for all of your Google Cloud and third-party projects"), `logging.read` ("View log data for your projects"), `devstorage.read_only` ("View your data in Google Cloud Storage"), `script.processes` ("View Google Apps Script processes") and `script.metrics` ("View Google Apps Script project's metrics"); quoted from Google's scope table, https://developers.google.com/identity/protocols/oauth2/scopes.
- They are data now, `VIEW_ONLY_SCOPES` in `src/core/scopes.ts` beside the name rule, used by the profiles, the held-back and Not covered lines, the readwrite tie-break and the read-only posture line. The name rule itself (`isReadonlyScope`) is unchanged.
- What changes, of all 207 plugin, profile and toolset cases of `gsm scopes` (every change is a `readonly` login gaining one of these scopes; nothing else moved): gcloud `readonly` adds `monitoring.read` with every toolset, so the Monitoring reads load (9 more tools with `google`: the PromQL query, dashboards, alert policies, alerts, metric descriptors and time series; 31 more tools and 12 more gateway methods with `all`, 3 more tools with `curated`); gapps `readonly` adds `script.processes` (1 more tool with `google`, the recent runs) and, with `all` and `curated`, `script.metrics` too (3 more tools: the two process lists and the project metrics); gai `readonly` with `all` and `curated` adds `devstorage.read_only`, the only read scope Google lists for the Gemini API's file and cached-content reads (5 gateway reads; the scope was already in `readwrite` and `full`). `logging.read` changes no case: `cloud-platform.read-only` covers the same tools.

### Not changed
- Tool maps, tool kinds and tools/list of every server, and every `readwrite` and `full` resolution. Not checked against live Google.

## 1.32.0 - 2026-10-31

### Added: a login that covers no tool of a product says so
- Business Profile's only scope, `business.manage`, has no read-only form, and neither has Google Ads' `adwords`. A `readonly` login, the default, then loaded none of their tools, and nothing said why. Now `gsm login`, `gsm scopes` and the chat sign-in (`auth_login`, oauth and adc) print a `Not covered:` line for each product the scopes leave with no tool that needs a Google scope: how many tools, whether none of them offers a read-only scope, how many gateway methods `api_call` still reaches, and the first broader profile that covers them, with the flag and the chat argument. The terminal login prints it before the browser opens; the chat sign-in returns it with the sign-in address. The login goes on as asked: nothing is blocked and no scope changes.
- The rule is one check on the requirements the login already counts (`notCoveredBy` in `src/core/scopes.ts`), never a product name. Counted against the scopes the login asks for, merged ones included, so an account that already holds the scope gets no line. A tool that needs no scope (`api_methods`) does not count as covered. The service-account group signs in with a key, not a profile, so `gsm scopes service-account` names none.
- Where it appears (every plugin, profile and toolset of the login groups): gbusiness `readonly` with every toolset, gads `readonly` with `google` and `curated`, gfirebase `readonly` with `curated` (`api_call` still reaches 33 gateway methods). gads with `all` is not named: a `readonly` login covers 6 AdSense and AdMob reads there, and none of the Google Ads tools.
- `gsm scopes --json` adds a `notCovered` list to a profile only when it has a line, so every other answer is unchanged.

### Fixed: sign-in text that sent people to a login with no tools
- The gbusiness skill now says `login business --profile readwrite`, and the gads and gfirebase skills say which toolsets need it. Derived at build time from the same check, so only these three skills changed.
- `docs/products/gads.md` and `docs/products/gai.md` said to start with `--profile readonly`; they say `readwrite` now, with the reason (gai: a `readonly` login covers two of its tools that call Google). `docs/products/gbusiness.md` no longer says the `google` toolset's tools declare no scope (they declare `business.manage` since 1.24.1). `docs/TUTORIAL.md` section 8 listed gmerchant under `business`, gplay and gmaps under `developer`; they use a service account key and the API key.

### Not changed
- Tool maps, tool kinds, tools/list of every server and `gsm scopes` scopes for all 207 cases are the same as in 1.31.1. Not checked against live Google.

## 1.31.1 - 2026-10-31

### Fixed: regional resources go to their region's host
- The per-method tools and `api_call` always used an API's global host. Some APIs serve a location's resources only, or for data residency, from that location's host: Vertex AI regions, Document AI `us` and `eu`, Discovery Engine `us` (the `us.rep` host), Speech, Cloud Run and more. Their Discovery documents list these hosts (`endpoints`). A call whose path names a location (`.../locations/us-central1/...`) that the document lists now goes to that host. Every other call goes where it went before.
- Data from the documents, no per-API rule: the snapshots keep each document's hosts (location and URL); `api_call` reads them from the document it already loads. Where a document lists two hosts for one location, the first is used; only `https` hosts under `googleapis.com` are used and never a pre-production host (Vertex AI lists `aiplatform-preprod.us.rep.googleapis.com` beside its `us` host). A location the document does not list stays on the global host: Discovery Engine's document lists `us` but not `eu`.
- The approval preview of a destructive per-method call and the target read of a write use the same host as the call.

### Not changed
- tools/list is byte-identical to 1.31.0 for every server. Tool maps and gateway kinds of all 23 plugins (0 kind changes) and `gsm scopes` for every plugin, profile and toolset (207 cases) are the same. Five snapshots gained their hosts (BigQuery, Cloud Trace, Discovery Engine, Speech, Cloud Storage); only Discovery Engine and Speech have paths that name a location. Not checked against live Google.

## 1.31.0 - 2026-10-31

### Added: files from the per-method tools and the gateway
- The 11 per-method tools whose method Google marks as a media download take `alt` and `offset`. With `alt: "media"` they return the content instead of the metadata: a Keep attachment (`keep_media_download`, which never sent `alt=media` before, so it could only return metadata), a Cloud Storage object, a Drive file, revision or export, a Chat attachment, a YouTube caption track or report, a Play APK, a Health export. The 9 GETs whose answer is a file (Solar GeoTIFF, Air Quality and Pollen heatmap tiles, and others) take `offset`.
- A file comes back one part at a time, as much as fits the result limit (about 18,000 bytes by default): `{ mime_type, size_bytes, offset, bytes_read, next_offset, note, data_base64 }`. Call again with `offset` set to `next_offset`; the base64 parts join into the base64 of the file. A text file comes back as `text`, cut at a whole character and where its escaped text fits. A media download asks Google for that part only (a `Range` header).
- `api_call` does the same for the gateway's APIs: query `alt: "media"`, and a new `offset` argument. A file's base64 is not passed through the gateway's secret-text patterns, which can match base64 by chance and would corrupt it; a text file still is.

### Fixed: binary answers are no longer lost
- An answer that is neither JSON nor text came back as `{}` through an OAuth client (the HTTP library reads it as a Blob) and as its bytes read as text through the API key client (gmaps, gsearch): the Solar GeoTIFF, the heatmap tiles, a Places photo behind its redirect, a Drive export to PDF. They now come back as the parts above. `places_places_photos_get_media` has no `offset`: a photo larger than one part returns its first part and says to ask for a smaller one, or for its link with `skipHttpRedirect`.
- JSON and text answers are parsed as before, and requests of methods that cannot answer a file are sent exactly as before.

### Changed
- tools/list: 20 per-method tools gained `alt` and `offset` or `offset` alone, and `api_call` gained `offset` and one sentence of description; nothing else changed (+0.1 % writes on). Tool maps and gateway kinds of all 23 plugins (0 kind changes) and `gsm scopes` for every plugin, profile and toolset (207 cases) are the same as in 1.30.1.
- Nothing here was checked against live Google: the Range answers, the content types and the redirect follow Google's documentation and the HTTP standard.

## 1.30.1 - 2026-10-31

### Fixed: required parameters are required
- A query parameter whose Google description starts with "Required." was optional in its per-method tool, because Discovery marks few parameters required; a call without it went to Google and failed there. It is now required in the tool's schema, so the call is refused before any request with the argument named: 270 arguments of 224 tools (284 parameters in the snapshots; the others belong to methods with no tool). The YouTube Analytics document says `required: true` in the text instead; its `ids`, `metrics`, `startDate` and `endDate` count too.
- Two stay optional, because their own description says what happens without them: `people.people.createContact` `personFields` ("Defaults to all fields if not set") and `streetviewpublish.photo.update` `updateMask` ("If not present, the old Photo metadata is entirely replaced").
- Request body fields are unchanged.

### Fixed: default pages that cannot fit
- Twelve list methods whose Google default page is far over the 25,000-character result limit now ask for a smaller page when the call gives no size: Admin Reports `activities.list` 25 (Google 1,000), `userUsageReport.get` and `entityUsageReports.get` 10 (1,000), Cloud Search `settings.datasources.list` 25 (1,000), Calendar `events.list` 25 (250), Cloud Storage `objects.list` and `buckets.list` 25 (1,000), YouTube `liveChatMessages.list` 25 (500), Display & Video 360 `bulkListAssignedTargetingOptions` for line items and ad groups 50 (5,000), Merchant `regionalInventories.list` and `localInventories.list` 50 (25,000). Before, the answer was cut by the runtime and Google's page token skipped what was cut. A size the call gives is sent as it is, and the argument's description now names both defaults.
- They are data, `pageSizeDefaults` in `config/products.json`, each with Google's default and the reason; the item sizes behind them are estimates from Google's schemas, not measured live. `gen-servers` checks that each names an integer query parameter of a method in the snapshot, below Google's default.

### Not changed
- No tool's kind, scopes or name: tool maps and gateway kinds of all 23 plugins (0 kind changes) and `gsm scopes` for every plugin, profile and toolset (207 cases) are the same as in 1.30.0. tools/list: 224 tools gained required arguments and 12 tools a page size description (two of them both), nothing else.

## 1.30.0 - 2026-10-31

### Added: `fields` on every per-method read
- Every generated read tool (1,419 of them) takes an optional `fields`: Google's partial response, such as `id,name` or `files(id,name),nextPageToken`. A smaller answer fits the result limit with more items. Without it, the request is as before.
- Writes do not take it: on every generated tool it grew tools/list by 5.7 % (writes on), over the 5 % this change allowed itself; on the reads alone it is +2.5 % (writes on) and +8.7 % (writes off, where only reads are listed). A write's answer is the resource it wrote.

### Fixed: methods that cannot work without `fields` or a field mask
- Drive's about, approvals, comments and replies methods (17 tools, deletes excepted) return no default fields; Google's guide: "For all methods of the about, approvals, comments (excluding delete), and replies (excluding delete) resources, you must set the fields parameter." Their tools now send `fields=*` when the call gives none (the reads take `fields` to narrow it). The read of a comment or approval that an approval form shows sends it too. Not checked live.
- Places API (New) text search, nearby search and place details fail without a response field mask (Google: "If you omit the field mask, the method returns an error"). `places_places_search_text`, `places_places_search_nearby` and `places_places_get` take `field_mask` instead of `fields` and send it in the `X-Goog-FieldMask` header; by default the id, display name, formatted address, location, types and Google Maps link, fields of the Essentials and Pro SKUs (plus `nextPageToken` for text search, which pages with it). Enterprise fields (rating, phone, opening hours, website) cost more and are asked for by name. Not checked live.
- Both are data in `config/products.json`, per API, with Google's text as the reason: `fieldsDefaults` (gdrive) and `fieldMaskDefaults` (gmaps). `gen-servers` checks every listed method against the product's snapshot and copies them; a test fails when a refreshed document says another method needs `fields`.

### Changed
- The snapshots keep the names of their document's system parameters (`systemParameters`); no other part of a snapshot changed.
- tools/list: 1,422 tools gained `fields` or `field_mask`, and nothing else changed in any tool (eight tools that had no argument now also say `additionalProperties: false`, as every tool with arguments does). Tool maps and gateway kinds of all 23 plugins (0 kind changes) and `gsm scopes` for every plugin, profile and toolset (207 cases) are the same as in 1.29.1.

## 1.29.1 - 2026-10-31

### Fixed: the per-method tools keep Google's whole descriptions
- The Discovery snapshots cut each method's description at 300 characters and each parameter's at 200, so a tool lost what it needed: a filter's syntax, the fields an `updateMask` takes (`merchantapi.accounts.omnichannelSettings.patch` lost `inventory_verification` and that a full replacement with the wildcard `*` is supported), a parameter's value format (`youtubeAnalytics.reports.query` `ids` lost `channel==CHANNEL_ID`), the `accounts/-` wildcard of a Business Profile location list. They now keep 1,500 and 1,000 characters: 99.4 % of the 3,458 methods and 99.0 % of the 7,891 parameters of the generated APIs fit whole.
- Every tool description stays within 2,048 characters (Claude Code cut longer ones before 2.1.296): a generated tool's method text is cut to fit, and its note and method line are kept whole. The longest now is 1,888 (`googleads_customers_google_ads_mutate`). A test checks every tool of every bundled server.
- Size of tools/list, every server with writes on: 10,469,270 to 10,970,986 characters (+4.8 %); with writes off (the default): 2,939,815 to 3,210,407 (+9.2 %). The largest growth is gchat with writes off (+51 %: Chat's filter and update-mask texts are long). 1,371 tools changed, in their description or their parameter descriptions only.
- `api_methods` rows keep a 200-character description, as before. Body field descriptions (160) are unchanged.

### Changed: scripts
- `node scripts/snapshot-discovery.mjs --offline` rebuilds the snapshots from the raw documents `scripts/build-catalog.mjs` keeps in `data/cache-discovery` (or `--cache <dir>`), with no request. A cached document with the recorded revision keeps its record; another takes the cache's revision and file time.
- A refresh keeps the key order of the snapshot it replaces, so its diff shows only what changed. With the old limits, an offline refresh rewrote no snapshot except `analyticsadmin.v1beta`, whose cached revision (20261028) is a day newer than the one recorded and has one shorter schema description (`ProvisionAccountTicketRequest.redirectUri`); that is the one change in a body schema in this release. The records of `cloudidentity.v1`, `drivelabels.v2` and `speech.v1` now name the revision of the cached document they were rebuilt from; their trimmed content was the same.

### Not changed
- No tool's kind, scopes, name or arguments: the tool maps and gateway kinds of all 23 plugins (3,622 tools, 14,156 gateway methods) and `gsm scopes` for every plugin, profile and toolset (207 cases) are the same as in 1.29.0.

## 1.29.0 - 2026-10-31

### Changed: hand-written tools page properly and ask for pages that fit
- Smaller default pages, where the old default cost quota or filled the result limit for nothing (a larger page can still be asked for, and is shown as far as it fits):
  - `gmail_search` and `gmail_search_threads`: 10 (was 20). Each message or thread found is one more Gmail read, so the default search costs half.
  - `sc_search_analytics_query`: 100 rows (was 1000, Google's default). About 100 rows with the query and page dimensions fit the limit, so a page is read once; Google's usage guide asks clients not to query the same data again.
  - `ga_run_report`: 100 rows (was none sent, so Google's 10,000). Google charges more quota tokens for more rows.
  - `firestore_query_collection`: 10 (was none: every match) and `auth_get_users`: 100 (was Google's 500), as in Google's Firebase MCP server.
  - `chat_list_messages` and `chat_list_members` read at most 50 a call, as Google's Chat MCP server does. A `page_size` up to 1000 is still accepted; `next_page_token` gives the rest.
- Rows fitted to the limit, with an exact continuation: `sc_search_analytics_query` returns `row_count` and `next_start_row`; `ga_run_report` keeps `row_count` and `next_offset`, now first; `firestore_query_collection` and `auth_get_users` take `offset` and return `next_offset` on a full page; `bq_query_read` and `bq_job_get` return `next_start_index`. When rows do not fit, the answer keeps the first ones, and the offset counts only the rows shown, so nothing is skipped. Before, a long answer was cut by the runtime and Google's offset skipped the rows that were cut.
- `gmail_get_thread` keeps the newest messages of a long thread whole: older messages are shown without their bodies (`body_omitted`), then the oldest are left out, with a `truncated` note. Before, the end of the thread, its newest messages, was cut.
- `drive_read_text` takes `offset` and returns `next_offset`; the text stops where the answer, escapes counted, would pass the limit. `gcs_read_text` sizes each part with its JSON escapes counted, so a part full of quotes or newlines is no longer cut after `next_offset` had counted it.

### Added: page tokens where they were dropped
- `cloud_services_list` takes `page_size` and `page_token`, and returns `{ next_page_token, services }` when Google has another page (every available service is several pages; before, the list ended at 200 without a word). Without another page it is the plain list, as before.
- `cloud_projects_search` and `cloud_apikeys_list` take `page_size` and `page_token`; Google's `nextPageToken` was already in their answers.
- `bq_dataset_list` and `bq_table_list` take `page_token` and return `next_page_token` (with `has_more`, as before); `bq_job_get` takes `page_token` and `start_index`, and `bq_query_read` returns `next_page_token`.
- `ads_search` takes `page_token` and returns `next_page_token`. Google Ads sets the page size and has no row offset, so rows left out of a page (the 500-row cap or the result limit) are reached by narrowing the query, and the note says so.

### Not changed
- Every parameter that existed keeps working, with the same range. What each tool sends is the same except the default page sizes above and the new parameters when given.
- `admin_activities_list` (a generated tool) still asks Google for its default 1000 records; its answer is cut by the runtime at whole records, with the page size to repeat the call with. Changing a generated tool's request is generator work (review item 5).

## 1.28.0 - 2026-10-31

### Changed: results are compact, at most 25,000 characters, and cut at whole items
- Every tool result is compact JSON (no indentation). Before, results were indented JSON, which cost about a fifth to a third more tokens for the same content (measured on real-shaped results).
- The result limit (`GSM_MAX_RESULT_CHARS`) is 25,000 characters by default (before: 50,000). Claude Code warns above 10,000 tokens and saves a result over 25,000 tokens or 50,000 characters to a file. Measured with Anthropic's public tokenizer, compact JSON of real-shaped results is 2.7 to 4.9 characters per token (median 3.4), so 25,000 characters stays under the warning for every shape measured; 30,000 would not for id-heavy lists (Drive, Calendar, Admin reports, BigQuery rows). Newer Claude models may count more tokens (UNVERIFIED). `GSM_MAX_RESULT_CHARS` still sets any other limit.
- Paging and count fields (`nextPageToken`, `next_page_token`, `next_offset`, `row_count`, `totalSize`, `resultSizeEstimate` and the others) come first, in the result and in the `data` of `api_call`, and are never cut.
- A longer result is no longer cut in the middle of the text. The largest list keeps its first whole items, as many as fit; a long text keeps its start and ends with `[... N more characters cut]`; the result stays valid JSON. A `truncated` object says what was left out and how to read on (`shown`, `omitted`, `items`, `how_to_continue`). When the list came with a Google page token, it says that the token skips the items that were cut, and names the page size that shows them. Before, a long result lost its end, often the page token itself, and was not valid JSON.
- `gmail_get_attachment` and `drive_download` take `offset`: a file over the result limit comes in parts of about 18,000 bytes (`next_offset`; the `data_base64` parts join in order). Without `offset` they answer as before: the file, or its size and a note, which now also says how to read it in parts. The lower default limit would otherwise have refused files of 18 KB to 36 KB that came in one piece before.

### Not changed
- A result within the limit has the same content as before: a JSON deep-equal of the old and new text holds for every result the test suite produced (see the commit message). Only the formatting, and the place of the paging fields, differ.
- What every tool sends to Google, the tool maps, kinds and scopes. Schemas and descriptions are the same except the new `offset` of the two download tools and the limit that their descriptions, and those of `gcs_read_text` and `gcs_read_object`, name (now 25,000 characters).
- `_meta["anthropic/maxResultSizeChars"]` is not set: it only raises Claude Code's 50,000-character threshold, and the limit is below it.

## 1.27.0 - 2026-10-31

### Added: approvals name what they act on
- `calendar_delete_event` reads the event before it asks. The approval shows its title, start and end, organizer, number of guests, whether the ID deletes one event, one occurrence of a recurring event or the whole series, and whether guests are emailed a cancellation. An event that cannot be read is shown by its ids, with the reason.
- `chat_send_message` names the people of a direct message or an unnamed group chat, and shows up to 1,500 characters of the text (before: 500) with its full length. The text comes last, so a long message cannot hide the other lines.
- Per-method tools: a write or destructive tool whose method acts on one resource, where the same API has a `get` for it, reads that resource first and shows up to four fields that name it (title, display name, summary, subject, name or email, each cut at 200 characters) under `target (read from Google now, not sent)`. 777 of the 1,756 generated write and destructive tools have such a read, among them the Tasks, Keep, Meet, Drive permission, Calendar, Classroom, Admin and Cloud deletes. The `get` must be a read, so a credential reveal is never used, and its result passes the credential list first.
- These reads change nothing and never ask. They change only the approval text: the request each tool sends is the same, and a declined approval sends nothing.

### Not changed
- A tool without such a read, a read that fails or takes more than 5 seconds: the approval text is exactly as before. No read is made when the server's form is not shown for the call (a change while the plugin's hook asks, in Claude Code; changes under `destructive-only`; anything under `off`).
- Policy rules and the confirmation setting decide as before; they never read argument values. The tool maps and the tools' kinds, names, schemas and descriptions (except `calendar_delete_event`'s) are the same as 1.26.3.

## 1.26.3 - 2026-10-31

### Fixed: sends, shares, publishes and the other irreversible actions ask twice, also under `destructive-only`
- A written rule decides what is destructive (docs/SECURITY.md, "The destructive rule"): a method or tool that (a) sends a message, invitation or notification to other people, (b) grants or changes sharing, permissions, roles, ownership or admin privilege, (c) disables a security control (2-step verification, SSO, keys), (d) wipes, resets or issues a command to a device, (e) publishes, deploys, commits a release or ends a live session, (f) moves money, (g) replaces or deletes whole content, or (h) permanently destroys key material or held data. A destructive call asks twice, and it asks even with `confirmation` set to `destructive-only`, whose text promised a question "before deleting or sending". Many such methods were plain writes, so under `destructive-only` they ran with no question.
- Now destructive, by exact id in `config/tool-kinds.json`: Chat `messages.create`; Gmail forwarding addresses, auto-forwarding, delegates and the permanent deletion of a client-side encryption key pair; Classroom course and guardian invitations and returning student work; Drive permission create and update (and the v2 insert, patch and update in the gateway); Calendar ACL insert, patch and update and calendar ownership transfer; Keep note sharing; Tag Manager user permissions (v2, and v1 in the gateway), container version publish and saving a workspace as a version (Google deletes the workspace); Business Profile admin invitations and role changes and location transfers; Admin SDK make-admin, role assignments, custom roles, turning off 2-Step Verification, mobile and ChromeOS device actions and commands, data transfers, reseller seat changes and new subscriptions; Cloud Identity SSO profiles, IdP credentials and SSO assignments; Vault removal of accounts from a hold; Android Management device commands; Play edit commit, order and external transaction refunds and price migrations; YouTube video update (Google clears what the request leaves out) and live broadcast transitions; Meet end of an active conference; Apps Script project content update (it clears every file); Docs, Sheets and Slides batch updates (they can delete content); Merchant Cloud project unregistration and homepage unclaim; Site Verification owner changes; and every IAM `setIamPolicy` method of every API a plugin reaches (275 ids). 117 per-method tools change kind; the others are reached through `api_call`.
- Hand-written tools: `chat_send_message` is destructive, like `gmail_send`. `calendar_create_event` (with attendees), `calendar_update_event` and `calendar_respond` ask as destructive when `send_updates` is `all` or `externalOnly`, `classroom_create_announcement` when it publishes (now or at `scheduled_time`), and `gcs_write_text` with `overwrite: true`. These stay writes in the tool map: in Claude Code the hook asks about them as a change, and the server's approval form asks as destructive, also under `destructive-only`.
- The `confirmation` option, the approval footer and the docs say what `destructive-only` asks before.

### Fixed: reads that were writes, and one write that was a read
- 45 `POST` methods only read or compute, but their names made them writes, so they asked first and were hidden while writes were off: Play Vitals `query` (10 metric sets); Google Ads `generateReachForecast` and the `suggest` methods; AdMob report `generate` (network, mediation, campaign); Drive Activity `query`; Places Aggregate `computeInsights` and the four Travel Impact Model `compute` methods; Health `rollUp` and `dailyRollUp`; Safe Browsing v4 `threatMatches.find` and `fullHashes.find`; Digital Asset Links `bulkCheck`; Tag Manager `folders.entities`; Merchant `renderaccountissues` and `renderproductissues`; Natural Language `annotateText`, `classifyText` and `moderateText`; the synchronous Vision `annotate` (images and files, three bindings each), Speech `recognize` and Text-to-Speech `synthesize`. They are reads now. The asynchronous Vision, Speech and Text-to-Speech methods, which write to Cloud Storage or start an operation, stay writes.
- Discovery Engine `userEvents.collect` (three bindings) and Recommendations AI `userEvents.collect` are `GET` methods that record an event ("Writes a single user event from the browser"). They were reads; they are writes now.
- Held back: Google Ads `generateKeywordIdeas`, `generateKeywordHistoricalMetrics` and `suggestKeywordThemes` only read, but their names hold "Keyword", which holds the credential word "key". A credential name is always a write, so they stay writes.

### Not changed
- Every other method's and tool's kind. The built tool maps and gateway tables of the 23 plugins differ from 1.26.2 only in the methods above (443 kind changes, nothing else).
- The scopes a login asks for (see the commit message for the comparison over every product, profile and toolset).
- Methods the rule may also cover that the review did not name keep their kind until they are decided (docs/SECURITY.md, Known limits).

## 1.26.2 - 2026-10-31

### Fixed: reads no longer hand the model a credential without a question
- Seventeen methods that exist to return a credential were reads, so they ran with no prompt: Secret Manager `versions.access` (both bindings), Apigee app `keys.get` (developer and AppGroup apps), Application Integration `authConfigs.get` (both bindings, "the decrypted auth config"), Analytics `measurementProtocolSecrets.get`, Android Enterprise `enterprises.getServiceAccount` (private key data, new credentials each call), Android Management `enrollmentTokens.get` and `migrationTokens.get`, Identity Toolkit v3 `getOobConfirmationCode`, Admin SDK `verificationCodes.list` (2-Step Verification backup codes), Memorystore `instances.getAuthString`, Compute `interconnects.getMacsecConfig`, Vertex AI `vertexExpress.retrieveExpressProject` (the Express mode API key), and Parameter Manager `render` (parameter and template versions, which put Secret Manager values in). They are writes now: they ask first, and they are hidden while writes are off. Per-method tools that change kind: `gaadmin_prope_data_measur_get` (ganalytics), `androident_enterprises_get_service_acco` (gplay), `identityto_relyingpa_get_oob_co` (gfirebase), `admin_verification_codes_list` (gadmin); the others are reached through `api_call`.
- Reads that return a credential among other fields keep working, and the credential field is replaced in their result: the YouTube stream key in `liveStreams.list`; Identity Toolkit password hashes and salts in account lookups, `batchGet`, `query`, `getAccountInfo` and `downloadAccount`, the IdP client secret and the password hash signer key in project config; Measurement Protocol secret values in their list; Application Integration decrypted credentials in `authConfigs.list` and client certificate keys; Android Management enrollment and migration tokens in their lists and sign-in tokens in `enterprises.get`; and a few more stored secrets and tokens (docs/SECURITY.md lists them all). The text names the write that shows the value, when there is one, for example `[redacted: Measurement Protocol secret; to see it, call analyticsadmin.properties.dataStreams.measurementProtocolSecrets.get, which asks first]`.
- The list is one entry per Discovery schema property (`src/core/credential-fields.ts`), applied to the result of every read of a per-method tool and of `api_call`. A write's result is not changed. `api_call` keeps its own name-based redaction as before.
- A new contract test walks every Discovery snapshot from each read's response schema and scans the catalog by method id: a credential field or method that appears after a Discovery refresh fails the test until it is listed, made a write, or reviewed as not a credential.

### Not changed
- Every other tool's kind, scopes and `tools/list` entry. Only the seventeen methods above change kind in the tool maps and the gateway kinds.
- Hand-written tools: `auth_get_users` (gfirebase) already drops password hashes and salts. `androidmgmt_get_enterprise` and `ads_search` return what Google sends (see Known limits in docs/SECURITY.md).

## 1.26.1 - 2026-10-30

### Fixed: the terminal sign-in and `gsm scopes` count every tool, as the sign-in from the chat does
- `npx google-services-mcps login <group>`, `scopes <group>` and `setup-admin` (and `node gsm.mjs ...` in a clone) built each server from `config/products.json` without its hand-written tools and its gateway APIs. In a clone, Gmail counted 88 of its 103 tools and none of its 4 gateway methods, and a `google` toolset made of hand-written tools (Calendar, Chat) counted every tool instead; 49 of the 66 product, toolset and `--with` cases outside the `apikey` group differed from the plugin's own CLI.
- The npm package was worse: it ships no `data/` folder, so the command found no Discovery snapshot and no API catalog and counted 0 tools for every product. A terminal login from npm asked Google for the email scope only, and `setup-admin` saved 4 of the 34 admin scopes of a `readwrite` setup.
- Now each server is built from its own plugin folder (`plugins/<id>`: its `servers.json` entry, Discovery snapshots, catalog and tool kinds), the files the plugin's own CLI reads. For every product, toolset (`all`, `google`, `curated`), profile and `--with`, `gsm scopes --json` prints exactly what `plugins/<id>/bin/gsm.mjs scopes` prints, from a clone and from the installed package; `setup-admin` saves the same scopes as the gadmin plugin's CLI.
- `gsm scopes apikey --json` printed invalid JSON when run from another folder: the command it names (`node "<path>\gsm.mjs"`) was put into the text after the JSON was made, so its quotes and backslashes were not escaped. The command is now part of the text before the JSON is made.

### Not changed
- What the sign-in from the chat asks for: each plugin's own CLI prints the same `gsm scopes` output as 1.26.0 for every group, toolset and profile (the `apikey` note is now escaped).
- Every server's tools: `tools/list` of all 23 servers is the same as 1.26.0, and every tool map is unchanged.
- Product names, groups and labels in `products`, `install` and the other commands.

## 1.26.0 - 2026-10-30

### Changed: Discovery snapshots and the API catalog refreshed from Google (2026-10-30)
- All 143 snapshots in `data/discovery/` were fetched again (`data/discovery/_revisions.json` now records each document's revision and fetch time), and `data/catalog.json` was rebuilt: 541 API versions (was 536) and 31,633 methods (was 29,205).
- New per-method tools, from methods Google added: `chat_spaces_messages_replace_cards` (gchat, a write), `classroom_cou_cou_add_stu_lis` (gclassroom, add-on attachment student submissions, a read) and `firebasecr_project_apps_generat` (gfirebase, Crashlytics `generateAlertPolicy`, a write by the POST rule). Three Chat methods now also list `chat.bot`.
- gcloud keeps its 350 per-method tools: Cloud Resource Manager v3 gained 14 methods (boundaries and boundary configs of organizations and folders), which would pass the 350 cap, so its generated entry now lists its previous methods (`include`), and the whole API is also a gateway API of gcloud, so the 14 new methods are reachable with `api_search`, `api_describe` and `api_call`.
- New catalog versions are reached through the gateway, beside the versions already used: Compute Engine `2026-11-01` and `2026-12-01-preview` (gcloud), Display & Video 360 `v5` (gads), Device Run `v1` (gfirebase). The per-method tools keep their versions (Display & Video 360 `v4`, Device Run `v1alpha`).
- The gateway lost 35 methods that Google removed (Vertex AI v1beta1 evaluation-task operations, Contact Center AI Insights assistant sessions, BeyondCorp connector and gateway create, patch and status methods, SaaS Runtime v1beta1 releases and unit groups, Compute Engine preview `instances.troubleshoot`); calling them would fail at Google. No per-method tool was removed or renamed, no tool's kind changed, and no method lost a scope.
- `rapidmigrationassessment v1`, a gcloud gateway API, answers HTTP 502 at Google's Discovery URLs today; its catalog entry is kept as it was (built from the copy of 2026-10-15).

### Not changed
- The scopes of every login: each plugin's `gsm scopes`, every toolset and profile, gives the same lists as 1.25.0.
- Deep Review API (`deepreview v1`, new in Google's directory) is listed as unassigned, with a reason: which product it belongs to is the owner's decision.

## 1.25.0 - 2026-10-30

### Added: narrower scopes for the google toolset, with the same reach
- A product's listed toolset can name the scopes its login takes first, per profile (`preferScopes` under `toolsets.google` in `config/products.json`; `scripts/gen-servers.mjs` copies it into the server map as `toolsetScopes`). The login takes those first, then the usual rule covers what is left. A scope is preferred only where Google's scope documentation gives the toolset's tools the same reach as the broader scope the login took before, so no tool of the list loses data or actions.
- With `toolset: google`, a `readwrite` login now asks for:
  - Calendar: `calendar.events`, `calendar.calendarlist.readonly`, `calendar.events.freebusy` (was `calendar`, which also changes calendars and their sharing).
  - Chat: `chat.spaces.readonly`, `chat.memberships.readonly`, `chat.messages.readonly`, `chat.messages.create`, `chat.users.readstate`, `chat.users.spacesettings` (was `chat.spaces`, `chat.memberships`, `chat.messages`, which also edit and delete).
  - Contacts: `contacts.readonly` (was `contacts`), with `directory.readonly` and `userinfo.email`.
  - Tasks and Keep: `keep.readonly` (was `keep`), with `tasks`.
  - Classroom: the read-only scopes of courses, rosters and guardian links (were their read-write scopes); announcements, coursework, materials and topics unchanged.
  - Tag Manager: `tagmanager.readonly` (was `tagmanager.edit.containers`), with `tagmanager.edit.containerversions` and `tagmanager.publish`.
  - Workspace admin (`setup-admin --toolset google`): `admin.directory.group.readonly`, `admin.directory.group.member`, `admin.directory.orgunit.readonly`, `admin.directory.domain.readonly` (were the group, org unit and domain write scopes), with `admin.directory.user`, the audit scope and `apps.alerts`.
- The terminal login, `gsm scopes`, `setup-admin`, the sign-in from the chat and the ADC sign-in from the chat all use the same preference.
- `scripts/gen-servers.mjs` refuses a preference that names a profile other than `readonly` or `readwrite`, a scope twice, a scope that is not read-only for `readonly`, or a scope no tool of the toolset accepts; `scripts/bundle.mjs` checks the last again against the tools it builds.

### Not changed
- Drive keeps `drive` (`drive_files_copy` copies any of your files, which `drive.file` cannot reach), Gmail keeps `gmail.modify`, Cloud keeps `cloud-platform` (and `bigquery`, which `cloud-platform` already covers), and the other products' `google` lists ask for what they asked before: a narrower scope with the same reach does not exist there.
- The `all` and `curated` toolsets, every `readonly` and `full` login, and the scopes a tool needs to register. A token that holds the old, broader scopes keeps working: each tool still registers when the token holds any scope it accepts.
- Not tested against Google: the scopes were compared in the suite, and the sign-ins stopped at the URL (OAuth) or ran a stand-in gcloud (ADC).

## 1.24.5 - 2026-10-30

### Fixed: seventeen more POST queries are reads
- These `POST` methods only read, but their names made them writes, so they asked first and were hidden with writes off: Search Console `searchanalytics.query`; the Monitoring v1 Prometheus queries `query`, `query_range`, `query_exemplars`, `series` and `labels`, and Monitoring v3 `timeSeries.query`; Postmaster Tools v2 `domains.domainStats.query` and `domainStats.batchQuery`; Vertex AI `generateContent` (publisher models and endpoints, with and without a project and location) and `embedContent`; Identity Toolkit `accounts.query` (project and tenant); Firestore `documents.runQuery`. Each is now a read in `config/tool-kinds.json`, for every version the catalog carries.
- What moves: four generated tools (`searchcons_searchanalytics_query` in gsc, `monitor_projects_time_series_query` in gcloud, `gmailpostm_domains_domain_stats_query` and `gmailpostm_domain_stats_batch_query` in gmail) and thirteen gateway methods (gai 5, gcloud 6, gfirebase 2). The curated tools that call these methods (`sc_search_analytics_query`, `monitoring_query_promql`, `vertex_generate_content`, `vertex_embed_content`, `firestore_query_collection`, `auth_get_users`) were reads already; their generated and gateway copies now agree with them.

### Not changed
- BigQuery `jobs.query` stays a write (it runs any SQL, DML and DDL included).
- Vertex AI `countTokens` stays a write: its name holds "token", one of the credential words, and that rule is not overridden. The curated `vertex_count_tokens` is a read, as before.
- The scopes every login asks for: `gsm scopes` gives the same lists before and after for every group, profile and toolset, and for every server alone.
- The write gate, the hook and every other kind.

## 1.24.4 - 2026-10-30

### Fixed: each service-account plugin asks for its own scopes only
- Since 1.23.1 every token of the service-account key asked for 13 scopes, the same for gplay and gmerchant. If Google refused one of gplay's scopes for the key, every token request failed, Merchant Center's included.
- Now each server asks only for its own product's scopes: gmerchant for `content`, gplay for its 12 (the scopes its methods declare). The lists are generated, as before: `scripts/gen-service-account-scopes.mjs` also writes `SERVICE_ACCOUNT_SCOPES_BY_SERVER` into `src/core/service-account-scopes.ts`, and `serviceAccountScopesFor` (src/core/auth.ts) picks the server's list. The server's name goes with its configuration (runServer sets it). A command for the whole group with no server keeps the union.
- One client per key file and scope set, so gplay and gmerchant in one process each keep their own token.
- `gsm status --check` checks the key once per server, each with its own scopes (`service-account (gmerchant): ...`, `service-account (gplay): ...`), and `gsm status` prints each server's list. `gsm health --check` and the `health` tool with `live: true` check the key with the scopes of the server they report.

### Not changed
- The tools gplay and gmerchant list with a key set up (each server's own list covers exactly the tools it registered before), the tool maps, every other group's login and scopes, the write gate and the hook.
- Not tested against Google with a real key: the token requests were answered by a stub, which also played Google refusing a gplay scope.

## 1.24.3 - 2026-10-30

### Fixed: every tool lists all four MCP annotation hints
- Tools listed only `readOnlyHint` and `destructiveHint`, and the sign-in tools only `readOnlyHint`. Every tool now lists the four hints of the MCP schema (2025-11-25), as Google's own MCP servers do: `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint`.
- `readOnlyHint` and `destructiveHint` keep their values. `idempotentHint` is true for every read; for a generated tool that changes something it follows the HTTP verb (`GET`, `PUT` and `DELETE` yes; `POST` and `PATCH` no); a hand-written tool says it only when it calls one `PUT`, `DELETE` or `GET` method, or when the Google tool it matches is marked idempotent. Nineteen hand-written changes are idempotent: the deletes of Calendar, Search Console, Cloud projects and API keys and the admin tools, `sc_site_add`, `sc_sitemap_submit`, `sheets_write_values`, `cloud_apikey_reveal`, `gmail_label`, `gmail_unlabel`, `chat_mark_read`, `chat_mark_unread`, `calendar_update_event` and `calendar_respond`.
- `openWorldHint` is true for every tool that calls a Google API, and false for the tools that read or change only local data: `api_methods`, `api_search`, `auth_status`, `accounts_list`, `account_set_default`, `auth_setup_client`, `auth_setup_admin` and `auth_setup_service_account`. `health` (with `live: true`), `auth_login` and `account_remove` contact Google's sign-in service, so they are true.
- The sign-in tools also list `destructiveHint` now: true for `auth_setup_client`, `auth_setup_admin`, `auth_setup_service_account` and `account_remove` (each can replace or remove what is stored here), false for `auth_login` and `account_set_default`.

### Not changed
- Tool names, titles, descriptions and input schemas of every tool on every server (tools/list of all 23 servers compared before and after, with every annotation left out: identical), the existing `readOnlyHint` and `destructiveHint` values, the tool maps, the write gate and the hook. The hints are not read by the gate.

## 1.24.2 - 2026-10-30

### Fixed: the kinds of thirteen methods match what Google says they do
- Twelve `POST` methods that Google marks read-only, and that change nothing, were writes here by their names, so they asked first and were hidden with writes off. They are reads now: Data Connect `executeGraphqlRead`, `generateQuery` and `generateSchema`; Firebase Rules `projects.test`; Discovery Engine `servingConfigs.answer` (the method of Google's Agent Search `conversational_search`; all three of its bindings: engines, collection data stores and data stores); Developer Knowledge `answerQuery`; Places `autocomplete`; Analytics Data `batchRunPivotReports` and `audienceExports.query`; Calendar `freebusy.query`. Each id covers every version the catalog carries (Data Connect v1 and v1beta, Discovery Engine v1, v1alpha and v1beta, Developer Knowledge v1 and v1alpha).
- Merchant API `accounts.dataSources.fetch` was a read by its name (`fetch`), so it ran without a prompt. Google says it fetches and processes the data source's file at once. It is a write now: it asks first, and it is hidden with writes off.
- The change is data in `config/tool-kinds.json`. The classifier code and the credential rule are not changed: a method with a token, credential, secret, password, authorization or key in its name is still a write, and `getKeyString` stays a write.
- Tools affected: gfirebase `firebaseda_pro_loc_ser_exe_3072`, `firebaseda_pro_loc_ser_gen_8f53`, `firebaseda_pro_loc_ser_gen_cf40`, `firebaseru_projects_test`; gai `discoverye_proj_loca_coll_engin_servi_answe`, `discoverye_proj_loca_colle_data_servi_answe`, `discoverye_proje_locat_data_s_servin_answer`; gsearch `developerk_v1_answer_query`; gmaps `places_places_autocomplete`; ganalytics `gadata_properties_batch_run_p`, `gadata_propert_audience_query`; gcalendar `calendar_freebusy_query` (now in step with the curated `calendar_freebusy`); gmerchant `merchantap_accoun_data_so_fetch` (write). Through `api_call`, the same methods in the gateway APIs of gai, gfirebase, gsearch and gmerchant.

### Not changed
- The kind of every other tool and gateway method (all 23 tool maps and gateway tables compared), the scopes of every login profile and toolset, the write gate and the hook. Left as they are, for a later decision: Search Console `searchanalytics.query`, the Monitoring Prometheus queries, BigQuery `jobs.query` and the Postmaster `domainStats` queries.

## 1.24.1 - 2026-10-30

### Fixed: gbusiness tools ask for business.manage
- Google's Business Profile Discovery documents list no OAuth scope, so no gbusiness tool declared one: the tools registered before any login, and no `login business` profile asked for `business.manage`, Google's documented scope for these APIs. A call worked only when the login held that scope for another reason.
- `config/products.json` now declares it as data: `scopeOverrides` gives, per generated API of a product, the scopes a method asks for when its Discovery document lists none. gbusiness declares `business.manage` for its seven APIs. A method that lists its own scopes keeps them; no other product has overrides, so no other tool changes.
- So every gbusiness tool (51 generated ones) declares `business.manage`: a `readwrite` (or `full`) business login asks for it, gbusiness registers its tools only once the login holds it, and before that it lists only `health`, the sign-in tools and `api_methods`. `business.manage` has no read-only form, so a `readonly` login covers no gbusiness tool, as with Google Ads.
- A terminal `login business --profile readwrite` without `--servers` covers every server of the group, so it now asks for `business.manage` too; the chat sign-in of another business plugin asks only for its own server's scopes.

### Not changed
- The tools any server lists with a login that holds the scopes, every other product's tools, scopes and requirements, the write gate and the hook. The tool maps change only in gbusiness (the scopes of its 51 generated tools); the business plugins' servers.json carry `business.manage` in the group's scope list.

## 1.24.0 - 2026-10-30

### New: Android Management tools that match Google's Android Device Management MCP server, and a google toolset for gplay
Each description names the Google tool it matches. All nine are reads, with the service account key.
- `androidmgmt_list_enterprises` (`list_enterprises`), `androidmgmt_get_enterprise` (`get_enterprise`), `androidmgmt_get_application` (`get_application`), `androidmgmt_list_devices` (`list_devices`), `androidmgmt_get_device` (`get_device`), `androidmgmt_list_policies` (`list_policies`), `androidmgmt_get_policy` (`get_policy`), `androidmgmt_list_web_apps` (`list_web_apps`) and `androidmgmt_get_web_app` (`get_web_app`). The Android Management API is a gateway API of gplay (its per-method tools would pass the 350 generated tools of a server), so these call it directly. The key asks for its scope since 1.23.1; Google answers only for an enterprise the key's project manages.
- The `google` toolset of gplay: these nine and a small Play publishing set chosen here (Google has no official MCP server for Play publishing): reviews list and reply (a write), a track's releases, an edit's tracks, a subscription purchase, the subscription products and an order. 16 tools. Every product now has a `google` list.

### Not changed
- The tools every other plugin lists, their schemas, the tool maps outside gplay, the service account key's scopes, the write gate and the hook.
- Not tested against the live Android Management API (Google's HTTP layer stubbed; the requests are checked against Google's Discovery document).

## 1.23.1 - 2026-10-30

### Fixed: the service account key asks for the scopes of every API gplay carries
- The service-account key (gplay, gmerchant) asked only for `androidpublisher` and `content`, while gplay carries 17 APIs. With a key set up, gplay registered 189 of its tools; Android Enterprise, Play Games Services and Games Management, Play Developer Reporting, Play Integrity, the Chrome Web Store and Smart Device Management registered none, and the gateway's Android Management, Home Graph and Wallet calls had no scope.
- The key now asks for every scope gplay's methods declare (`androidenterprise`, `androidmanagement`, `androidpublisher`, `chromewebstore`, `chromewebstore.readonly`, `drive.appdata`, `games`, `homegraph`, `playdeveloperreporting`, `playintegrity`, `sdm.service`, `wallet_object.issuer`) and `content` for Merchant Center: 13 scopes. With a key set up, gplay lists 356 tools (167 more). gmerchant is unchanged (Manufacturer Center is not added).
- The list is derived, not written by hand: each product of the group declares `serviceAccountScopes` in `config/products.json` (`"methods"` for gplay, `["…/auth/content"]` for gmerchant), and `scripts/gen-service-account-scopes.mjs` writes `src/core/service-account-scopes.ts`, which `src/core/auth.ts` reads. A test runs the generator's check.
- A scope only lets the key ask. Android Management, Android Enterprise, the Chrome Web Store, Google Wallet, Home Graph and Smart Device Management each accept the service account only once it is set up on their side; docs/SETUP.md says how. docs/products/gplay.md now describes the service-account setup (it described an OAuth login).

### Not changed
- The tools every plugin lists without a service-account setup, the tool maps, the login scopes of every OAuth group, the write gate and the hook.
- Not tested against Google with a real key.

## 1.23.0 - 2026-10-30

### New: google toolsets for gsearch and gadmin
- gsearch (8): `developerk_documents_search_documen`, `developerk_documents_batch_get` and `developerk_v1_answer_query`, which match Google's Developer Knowledge MCP server (`search_documents`, `get_documents`, `answer_query`), and a small set chosen here for the APIs no official server covers: PageSpeed Insights, the Chrome UX Report record query, Knowledge Graph search, Fact Check claims search and Web Risk URL search. The answer tool keeps today's write kind (it asks first), though Google marks it read-only; reviewing that kind is a separate change.
- gadmin (10): Google has no official MCP server for Workspace administration, so a small set chosen here: users list and get, groups list, group members, org units, domains, audit activity, alerts, and two writes (`admin_user_set_suspended`, `admin_group_member_add`). No delete. `readonly`: the read-only Directory scopes and `admin.reports.audit.readonly`; `readwrite`: the Directory write scopes, the audit scope and `apps.alerts`.
- Data only: no tool is added or changed.

### Not changed
- The tools every plugin lists with `all`, their schemas, the tool maps, scopes of the `all` toolset (every server's requirements are byte-identical), the write gate and the hook.

## 1.22.0 - 2026-10-30

### New: route and weather tools that match Google's Maps Grounding Lite MCP server
Each description names the Google tool it matches. Both are reads, and both use the gmaps API key (`setup-apikey`).
- `maps_compute_routes` (`compute_routes`): a route between an origin and a destination (an address, a latitude and longitude, or a place id), with up to 25 stops, for driving, cycling, walking, two-wheelers or transit, with a traffic preference, a departure or arrival time, alternatives and the polyline on request. Routes API v2 computeRoutes. Google requires a response field mask; the tool always sends one: a short summary by default, or the fields named in `field_mask` (no wildcard).
- `maps_lookup_weather` (`lookup_weather`): the current conditions, an hourly forecast (up to 240 hours) or a daily forecast (up to 10 days) at a latitude and longitude. Weather API v1.
- The key goes in the `X-Goog-Api-Key` header, never in a URL, and is removed from every answer and error. The API key client sends it that way only when a request asks for it (`keyInHeader`); every other gmaps and gsearch call sends it as before.
- The `google` toolset of gmaps: these two, `places_places_search_text` (Google's `search_places`) and `places_places_get` (place details). Google's `resolve_names` and `resolve_maps_urls` have no public API, so they have no tool here.
- docs/products/gmaps.md now describes the API key setup (gmaps is in the API key group); it described an OAuth login before.

### Not changed
- The tools every other plugin lists, their schemas, the tool maps outside gmaps, scopes of the `all` toolset (gmaps' resolve the same), the write gate and the hook.
- Not tested against the live Routes and Weather APIs (fetch stubbed; the Weather request is checked against Google's public Discovery document, the Routes request against a contract written from Google's REST reference, because the Routes Discovery document needs an API key).

## 1.21.0 - 2026-10-30

### New: Vertex AI tools that match Google's Agent Platform MCP server
Each description names the Google tool it matches. All three are reads.
- `vertex_generate_content` (`generate_content`): a prompt, or a conversation as Vertex `contents`, to a Gemini or other Vertex AI model, with a system instruction, a generation config, safety settings, tools and labels. Returns the text, why it stopped, any function calls, the token usage and the model version; `raw: true` returns Google's whole response.
- `vertex_count_tokens` (`count_tokens`): the tokens and billable characters of a prompt.
- `vertex_embed_content` (`embed_content`): an embedding vector for a text (or a multimodal content), with a task type and a dimension count.
- Each takes the project, the model (an id such as `gemini-2.5-flash`, `publishers/<publisher>/models/<id>`, or `endpoints/<id>`) and the region (`global` by default; another region uses that region's host). They compute and change nothing, so they are declared reads, as Google's server marks them: they do not ask, though Google bills them per token.
- The `google` toolset of gai: these three and the generated Discovery Engine search, answer and engine list tools, which match Google's Agent Search tools (6 tools). Google's other 53 Agent Platform tools have no tool here; full Agent Platform parity is out of scope. A `readonly` login with it asks for `cloud-platform.read-only`; a `readwrite` login for `cloud-platform`. The Discovery Engine answer tool keeps today's write kind (it asks first), though Google marks it read-only; reviewing that kind is a separate change.

### Not changed
- Scopes of the `all` toolset (gai's resolve the same; its login requirements grow by the three tools), the gateway, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against the live Vertex AI API (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery document, regional hosts included).

## 1.20.0 - 2026-10-30

### New: Firebase tools that match Google's Firebase MCP server
Each description names the Google tool it matches. All five are reads.
- `firestore_get_document` (`firestore_get_document`), `firestore_list_documents` (`firestore_list_documents`) and `firestore_query_collection` (`firestore_query_collection`): read a document by its path, list a collection a page at a time, or find documents by field conditions joined with AND, with an order and a limit. Fields come back as plain JSON (integers as numbers, or as strings when too large to be exact); `raw_values: true` gives Firestore's typed values. Firestore is a gcloud API in this suite, so gfirebase calls it directly.
- `remoteconfig_get_template` (`remoteconfig_get_template`): the active Remote Config template or a given version. Remote Config is in no API list here.
- `auth_get_users` (`auth_get_users`): Firebase Authentication users by uid, email or phone number (Identity Toolkit accounts.lookup), or a page of users (accounts.query). Password hashes and salts are left out of the answer.
- The `google` toolset of gfirebase: these five and the generated tools that match Google's other Firebase tools that call an API (projects, apps, SDK configs, project and app creation, Android SHA certificates, security rules, App Hosting backends, Crashlytics, Data Connect, Cloud Messaging), 38 tools. Google's tools that drive the local Firebase CLI (init, deploy, the emulators) are not copied. A `readonly` login with it asks for `firebase.readonly`; a `readwrite` login for `cloud-platform`.
- The rules test and the Data Connect GraphQL read, query generation and schema generation stay writes (they ask first), though Google marks them read-only; reviewing those kinds is a separate change.

### Not changed
- Scopes of the `all` toolset (gfirebase's resolve the same; its login requirements grow by the five tools), the gateway, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Tests that need a product without a google list strip gfirebase's list from a copy (a copy of the built plugin, or its server entry) instead of using a real product.
- Not tested against the live Firebase APIs (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery documents).

## 1.19.0 - 2026-10-30

### New: lean google toolsets for Tag Manager, YouTube and Business Profile
- Google has no official MCP server for these products (none was found on 2026-10-29), so their `google` toolset is a small set of existing tools chosen here. Each tool has a note in `config/products.json`. No tool is added or changed.
- gtm (13): accounts, containers and workspaces; tags, triggers and variables, list and get; the live version and the version headers; `tagmgr_accounts_containe_workspac_create_ve` and `tagmgr_accounts_containers_versions_publish` (writes). `readonly`: `tagmanager.readonly`; `readwrite`: `tagmanager.edit.containers`, `tagmanager.edit.containerversions`, `tagmanager.publish`.
- gyoutube (10): search, channels, videos, playlists, playlist items, comment threads, captions, `ytanalyt_reports_query`, and `youtube_videos_update` and `youtube_comments_insert` (writes). `readonly`: `youtube.readonly` (comment threads and captions need `youtube.force-ssl`, which has no read-only form); `readwrite`: `youtube`, `youtube.force-ssl`.
- gbusiness (8): accounts, locations list and get, daily metrics (one or several), search keyword impressions, verifications, and `mbinfo_locations_patch` (write). Google's Business Profile Discovery documents list no OAuth scope, so these tools declare none, here as in `all`.

### Not changed
- The tools these plugins list with `all`, their schemas, scopes of the `all` toolset (every server's requirements are byte-identical), the write gate and the hook.
- Tests that need a product without a google list use gfirebase now.

## 1.18.0 - 2026-10-30

### New: a google toolset for Merchant Center that matches Google's Merchant API MCP server
- The 13 tools of Google's Merchant API MCP server (alpha) are generated tools here already; the `google` toolset of gmerchant lists them: accounts, account issues, programs, automatic improvements, products list and get, aggregate product statuses, report search, data sources list, get, create (a write) and fetch, and the latest file upload. Data only: no tool is added or changed.
- Google says a data source fetch triggers processing. It is classified as a read here and does not ask; reviewing that kind is a separate change.
- The service account key's scopes are fixed, so the toolset changes no scope.

### Not changed
- The tools gmerchant lists with `all`, their schemas, scopes of the `all` toolset (every server's requirements are byte-identical), the write gate and the hook.

## 1.17.0 - 2026-10-30

### New: Google Analytics tools that match Google's Google Analytics MCP server
Each description names the Google tool it matches.
- `ga_run_report` (`run_report`, and `run_conversions_report` with `conversion_spec`): metrics by dimensions over date ranges, with the Data API's filters and orders, `limit`, `offset`, a currency and the property's quota on request. Rows come back as objects keyed by the dimension and metric names, with `row_count` and `next_offset`. The conversions report runs on the Data API v1alpha.
- `ga_run_realtime_report` (`run_realtime_report`): the last 30 minutes, rows keyed by name. No offset: the Data API has none for realtime reports.
- `ga_run_funnel_report` (`run_funnel_report`): Data API v1alpha, which nothing in the plugin reached before. Steps as event names or filter expressions; open or closed, breakdown, next action, trended; the funnel table and visualization.
- `ga_annotations_list` (`list_property_annotations`) and `ga_annotation_create` (`create_property_annotation`): Admin API v1alpha. The create is a write: it checks the dates first, asks, and the approval shows the exact annotation.
- The reports are declared reads, as Google's server marks them. The kinds of the generated and gateway methods are not changed (`batchRunPivotReports` and `audienceExports.query` stay writes until their own change).
- The `google` toolset of ganalytics: these five and the generated account summaries, property details, Google Ads links and metadata tools (9 tools for Google's 10). A `readonly` login with it asks for `analytics.readonly`; a `readwrite` login for `analytics.readonly` and `analytics.edit`.

### Not changed
- Scopes of the `all` toolset (ganalytics' resolve the same; its login requirements grow by the five tools), the gateway, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against the live Google Analytics APIs (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery documents).

## 1.16.0 - 2026-10-30

### New: Google Ads tools that match Google's Google Ads MCP server
- `ads_search` (`search`) also takes the query as parts, as Google's server does: `fields`, `resource`, `conditions` (joined with AND), `orderings` and `limit`. The tool writes the SELECT, with `PARAMETERS omit_unselected_resource_names=true`, and returns it with the rows. Field and resource names must be plain GAQL names, and a condition may not hold SELECT, FROM, WHERE, ORDER, LIMIT, PARAMETERS or a semicolon outside a quoted value; both are checked before anything is sent. A query given as text works as before, and `pageSize` is still never sent.
- `ads_resource_metadata` (`get_resource_metadata`): the fields a resource can select, filter by and sort by, from the two field queries Google's tool runs (the resource's attributes, then every field selectable with it). A read.
- The `google` toolset of gads: `ads_list_customers`, `ads_search` and `ads_resource_metadata`. Google's server is read-only, so `ads_mutate` is not in it (it stays in `all` and `curated`). Google Ads has no read-only scope: a `readwrite` login with it asks for `adwords`; a `readonly` login covers none of the three, as with `all`.

### Not changed
- `ads_list_customers` and `ads_mutate`, scopes of the `all` toolset (gads' resolve the same; its login requirements grow by one tool), the gateway, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against the live Google Ads API (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery document).

## 1.15.0 - 2026-10-30

### New: lean google toolsets for Meet, Tasks and Keep, and Apps Script
- Google has no official MCP server for these products (none was found on 2026-10-29), so their `google` toolset is a small set of existing tools chosen here, as for Search Console. Each tool has a note in `config/products.json`. No tool is added or changed.
- gmeet (10): `meet_spaces_create` (write), `meet_spaces_get`, the conference record list and get, participants, transcripts and transcript entries, recordings, smart notes list and get. `readonly`: `meetings.space.readonly`; `readwrite`: `meetings.space.created`.
- gtasks (8): `tasks_tasklists_list`, `tasks_tasks_list`, `tasks_tasks_get`, `tasks_tasks_insert` and `tasks_tasks_patch` (writes), `tasks_tasks_delete` (destructive), `keep_notes_list`, `keep_notes_get`. `readonly`: `tasks.readonly`, `keep.readonly`; `readwrite`: `tasks`, `keep`.
- gapps (8): `appsscript_projects_get`, `appsscript_projects_get_content`, `appsscript_projects_update_content`, `appsscript_projects_versions_create` and `appsscript_projects_deployments_create` (writes), `appsscript_projects_deployments_list`, `appsscript_processes_list`, `appsscript_scripts_run` (destructive). `readonly`: `script.projects.readonly`, `script.deployments.readonly`; `readwrite`: `script.projects`, `script.deployments`, `script.processes`, `userinfo.email`.

### Not changed
- The tools these plugins list with `all`, their schemas, scopes of the `all` toolset (every server's requirements are byte-identical), the write gate and the hook.
- Tests that need a product without a google list use gyoutube now.

## 1.14.0 - 2026-10-30

### New: readable Classroom tools that match Google's Classroom MCP server
The generated Classroom tools have hashed names (the 64-character budget). These have readable ones, each naming the Google tool it matches, and their answers carry the Classroom web links (stream `https://classroom.google.com/c/{course_id}`, Classwork, People, and each item's link). Dates are UTC unless `time_zone` (an IANA name) is given.
- Reads: `classroom_list_courses` (`list_courses`; active by default, `role` for courses you teach or take), `classroom_get_course`, `classroom_list_topics` (`list_topics`), `classroom_list_coursework` (`list_course_work_summaries`: assignments, questions and materials in one list, newest change first, published unless `include_drafts`, filters by type, topic and title; `include_submission_overview` adds counts by state, late and graded, or a student's own submission; one page token covers both lists; materials without their scope give a note instead of an error), `classroom_get_coursework` (`get_course_work`; up to 50 ids, each tried as coursework then as a material), `classroom_get_roster` (`get_course_roster`; teachers and students), `classroom_list_announcements` (`list_announcement_summaries`; text cut at 300 characters), `classroom_get_announcements` (`get_announcements`; up to 50 ids), `classroom_list_submissions` (`list_course_work_submissions`; student names from the roster, grade and percentage, the student's attachments, answer and rubric grades on request), `classroom_get_rubric` (`get_course_work_rubric`) and `classroom_get_guardians` (`get_guardian_info`; up to 50 students).
- Writes, each asking first: `classroom_create_topic` (`create_topic`), `classroom_create_announcement` (`create_announcement`; a draft unless `publish: true` or `scheduled_time`; links and Drive files, at most 20 materials; some students only), `classroom_create_rubric` (`create_course_work_rubric`; Classroom's rubric rules checked before the request).
- Google's `search_course_standards` has no public REST method; no tool matches it.
- The `google` toolset of gclassroom: these 14 and the generated coursework create, patch, assignee and materials-list tools (20). A `readonly` login with it asks for the read-only scopes of announcements, courses, coursework (`coursework.me.readonly`), coursework materials, guardian links of students, rosters and topics; a `readwrite` login for the read-write scopes of the same areas.

### Not changed
- Scopes of the `all` toolset (gclassroom's resolve the same; its login requirements grow by the 14 tools), the generated tool names, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against the live Classroom API (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery document).

## 1.13.0 - 2026-10-30

### New: Contacts and profile tools that match Google's People MCP server
Each description names the Google tool it matches. All three are reads.
- `contacts_search_directory` (`search_directory_people`): your organization's Workspace directory by name or email prefix; domain profiles by default, `sources` adds the domain shared contacts; 10 a page (at most 500).
- `contacts_search` (`search_contacts`): your contacts by the start of a name, email, phone or organization, at most 30. It sends the empty warm-up search Google asks for before each search, so new contacts are found.
- Both set the person fields (names, email addresses, phone numbers, organizations; `fields` picks others) that the generated tools need from the caller, return short entries (primary name and email first), and carry Google's caution: show the people found and let the person confirm before a result goes into another tool.
- `profile_me` (`get_user_profile`): your email, and your name and picture when the sign-in holds `userinfo.profile`; the answer says when it does not.
- The `google` toolset of gcontacts: these three. A `readonly` login with it asks for `contacts.readonly` and `directory.readonly`; a `readwrite` login for `contacts`, `directory.readonly` and `userinfo.email`. No profile asks for `userinfo.profile`, so the name needs an explicit scope list.

### Not changed
- Scopes of the `all` toolset (gcontacts' resolve the same; its login requirements grow by the three tools), the gateway, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against the live People API (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery documents).

## 1.12.0 - 2026-10-30

### New: Google Chat tools that match Google's Chat MCP server
Each description names the Google tool it matches. Reads never ask; the three writes ask first.
- `chat_search_conversations` (read; `search_conversations`): find a conversation id by a word of its name (case-insensitive), by one person (your direct message with them, `spaces.findDirectMessage`) or by several people (your group chats with exactly them, `spaces.findGroupChats`, at most 30 a page), or list every conversation you are in. Group chats by people need a `chat.memberships` scope.
- `chat_list_messages` (read; `list_messages`): one conversation, newest first (or `order: oldest`), in Markdown (`format: chat` for Chat's own syntax), narrowed by `thread_id` and `start_time` / `end_time`. Messages only one person can see are left out, as in Google's tool.
- `chat_search_messages` (read; `search_messages`): words and filters (conversations, senders, mentions of you, unread, links, attachments, time, kind of conversation, or extra conditions in the API's syntax) across your conversations; refused before any request when there is nothing to search for or the query is over Google's 1,000 characters.
- `chat_list_members` (read; `list_memberships`): who is in a conversation, with role and state; invited people, Google Groups and managers only on request. It stands in for the generated `chat_spaces_members_list` in the `google` toolset, whose scope list names the Chat app scopes `chat.bot` and `chat.import`.
- `chat_send_message` (write; `send_message`): post as you, in Markdown, as a new thread or a reply in `thread_id` (a reply fails rather than starting a new thread). Its prepare step reads the conversation's name, so the approval shows where the message goes and its first 500 characters. Over Google's 32,000 bytes, empty text, or a thread of another conversation are refused before any request. Cards and citations, which only Chat apps can post, are not offered.
- `chat_mark_read` (write; `mark_as_read`): up to 10 conversations a call, each its own request; one that fails is listed with Google's reason and does not stop the others. `chat_mark_unread` (write; `mark_as_unread`): one conversation from a given time on. Threads cannot be marked: the Chat API has no public method for a thread's read state.
- Each message's text is cut at `max_chars` (default 2,000, at most 20,000) and marked `text_truncated`.
- The `google` toolset of gchat: these seven and the generated notification-setting tools, for the nine tools of Google's Chat MCP server. A `readonly` login with it asks for `chat.spaces.readonly`, `chat.messages.readonly` and `chat.memberships.readonly`; a `readwrite` login for `chat.spaces`, `chat.messages`, `chat.memberships`, `chat.users.readstate` and `chat.users.spacesettings`.

### Not changed
- Scopes of the `all` toolset (gchat's resolve the same, including `chat.bot` and `chat.import` from its generated tools; its login requirements grow by the seven tools), the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against the live Chat API (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery document).

## 1.11.0 - 2026-10-30

### New: a lean google toolset for Search Console
- Google has no official MCP server for Search Console (none was found on 2026-10-29), so the `google` toolset of gsc is a small set chosen here, as the owner decided for products without one: `sc_sites_list`, `sc_site_get`, `sc_search_analytics_query`, `sc_url_inspect`, `sc_sitemaps_list`, `sc_sitemap_get`, `sc_sitemap_submit` (write), `indexing_url_notifications_get_metadata` and `indexing_url_notifications_publish` (write; Google takes it only for JobPosting or BroadcastEvent pages). Each tool has a note in `config/products.json`. No tool is added or changed.
- A `readonly` login with it asks for `webmasters.readonly`; a `readwrite` login for `webmasters` and `indexing` (the `all` toolset adds `siteverification`).
- The help text and the plugin option say that `google` is Google's set, or a small set chosen here where Google has no server.

### Not changed
- The tools gsc lists with `all`, their schemas, scopes of the `all` toolset, the write gate and the hook. Every other plugin lists the same tools.

## 1.10.0 - 2026-10-30

### New: Google Cloud tools that match Google's Cloud MCP servers
Each description names the Google tool it matches. All are reads except `gcs_write_text`.
- `logging_entries_list` (`list_log_entries`): Cloud Logging entries of a project, or of folders, organizations, billing accounts or log views. Narrow with a Logging query, `severity` (that level and above), `resource_type` (for example `cloud_run_revision`, `cloud_function`) and a window (`start_time`/`end_time` or `freshness` such as `6h`). Without any time limit it searches the last day, as `gcloud logging read` does, and says so. Newest first; short rows by default, `view: full` for Google's entries.
- `monitoring_query_promql` (`query_range`): a PromQL range query (`start_time`, `end_time`, `step`) or instant query on Cloud Monitoring (the Managed Service for Prometheus query API). It is a read: it only evaluates the query, as Google marks it. The gateway still classifies the two Prometheus POST methods as writes by their names.
- `monitoring_dashboards_list` and `monitoring_dashboard_get` (`list_dashboards`, `get_dashboard`).
- `iam_roles_list` and `iam_role_get` (`list_roles`, `get_role`): predefined roles, or a project's or organization's custom roles, with their permissions. IAM lists only `cloud-platform` for these methods, so a `readonly` login cannot run them.
- `billing_price_lookup` (`list_prices`, `get_price`, `list_billing_account_prices`, `get_billing_account_price`): the latest price of one SKU (Cloud Billing v1beta), or the SKUs of a service found by words and region with their list prices (v1), and with `billing_account` that account's own price for each SKU.
- `gcs_read_text` and `gcs_read_object` (`read_text`, `read_object`): a Cloud Storage object's content as text (decoded with its charset; binary refused) or as base64. At most `max_bytes` (default 8 MiB, at most 64 MiB) and at most what fits the result limit (`GSM_MAX_RESULT_CHARS`); `next_offset` continues. The content is read at the generation the metadata names.
- `gcs_write_text` (write; `write_text`): text or a local file to an object in one upload (`uploadType=media`). It sends `ifGenerationMatch=0` unless `overwrite` is true, so an existing object is reported and left as it is. The approval shows the destination, the size, the content type and the overwrite choice. `local_path` goes through the same guard as Gmail attachments and Drive uploads.
- The `google` toolset of gcloud: 59 tools for the tools of Google's Resource Manager, API Keys, BigQuery, Cloud Billing, IAM, Logging, Monitoring and Cloud Storage MCP servers. Google's `run_gcloud_command` and `run_bq_command` are not copied (a shell command would bypass the approval of each change). A `readonly` login with it asks for `cloud-platform.read-only` and `cloud-billing.readonly`, a `readwrite` login for `cloud-platform` and `bigquery`.

### Changed
- `config/products.json`: a toolset's `source` may be a list of pages (gcloud is made of several of Google's servers). `scripts/gen-servers.mjs` checks it.

### Not changed
- Scopes of the `all` toolset (gcloud's resolve the same; its login requirements grow by the ten tools), the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against live Google Cloud APIs (Google's HTTP layer stubbed; the request shapes are checked against Google's Discovery documents).

## 1.9.0 - 2026-10-30

### New: Drive and Sheets tools that match Google's Drive, Docs, Sheets and Slides MCP servers
Each description names the Google tool it matches.
- `drive_list_recent` (read; `list_recent_files`): newest files first, by `recency` (default), `lastModified`, `lastModifiedByMe` or `viewedByMe`; 10 a page by default; folders and trashed files left out. The scopes of `drive_search`.
- `drive_download` (read; `download_file_content`): a file's bytes as base64. Google Docs, Sheets, Slides and Drawings are exported to `export_mime_type` (default text/plain, text/csv for Sheets, image/png for Drawings). The base64 text must fit the result limit (`GSM_MAX_RESULT_CHARS`); a larger file returns its size and a note, and is not downloaded at all when Drive reports its size.
- `drive_create_file` (write; `create_file`): a blank Google Doc, Sheet, Slides or folder (`google_type`), or a file from `text_content`, `base64_content` or `local_path`, uploaded in one multipart request to Drive's upload endpoint. With `google_type` and content, Drive converts the content to that Google type; without it the file keeps its type (Google's server converts by default). `local_path` must be a full path to a file outside the token folder, gcloud's folder and the key files named in the environment, the same rule as Gmail attachments (now shared in `src/servers/local-files.ts`).
- `sheets_get_values` (read; `get_values`), `sheets_write_values` (write; `update_values` and `update_formulas`) and `sheets_insert_rows` (write; `insert_dimension`). `sheets_write_values` needs `value_input`: `data` sends `valueInputOption=RAW` (values stored as given), `formulas` sends `USER_ENTERED` (parsed as if typed). Kinds as `classifyMethod` classifies `values.update` and `batchUpdate`.

### Changed
- `drive_read_text` (`read_file_content`) reads Word, Excel and PowerPoint (docx, xlsx, pptx) and OpenDocument (odt, ods, odp) files up to 20 MB. Drive exports only Google files, and a conversion would create a new file, so the file is downloaded and its text taken here (`src/servers/office-text.ts`, node:zlib only; each part inflates to at most 64 MB). Old binary formats (doc, xls, ppt), PDF and images are not read; the error points to `drive_download`. `include_comments` adds the comment threads (at most 1,000). A call without the new options sends the same requests and gets the same fields as before.
- `drive_get_file` (`get_file_metadata`) also returns `description`, `file_extension`, `viewed_by_me_time`, `shared_with_me_time` and `can_add_children`. Drive's API has no content snippet.
- The description of `drive_search` names `search_files` and says it takes Drive's own query syntax.
- The `google` toolset of gdrive: 19 tools covering Google's 20 (Drive 8, Docs 2, Sheets 6, Slides 4), the new curated tools plus the generated `drive_permissions_list`, `drive_files_copy`, `docs_documents_get`, `docs_documents_batch_update`, `sheets_spreadsheets_get`, `sheets_spreadsheets_batch_update` and the four Slides tools. A `readonly` login asks for `drive.readonly`, a `readwrite` login for `drive`.

### Not changed
- Gmail: the attachment guard moved to `src/servers/local-files.ts` with the same messages; gmail lists the same tools with the same schemas.
- Scopes of the `all` toolset, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against a live Google Drive (Google's HTTP layer stubbed).

## 1.8.0 - 2026-10-30

### New: Calendar tools that match Google's Calendar MCP server
Each description names the Google tool it matches.
- `calendar_suggest_time` (read; `suggest_time`): free meeting times for the people named (`attendees`, emails or calendar ids, at most 50 calendars; your primary calendar is counted unless `include_primary` is false). One free/busy request (`freebusy.query`), then the free periods long enough for `duration_minutes` (default 30), with one suggested time per free period, starting on a quarter hour (`max_suggestions`, default 5). `working_hours` (`HH:MM` to `HH:MM`) and `weekdays_only` limit the search, in `time_zone` (default: the offset of `start_time`). A calendar Google cannot show is listed under `unavailable`, and its busy time is not counted. A read, with the scopes of `calendar_freebusy`.
- `calendar_respond` (write; `respond_to_event`): accepted, declined or tentative, with an optional `comment`. It reads the event to find your guest entry, then sends only that entry with `attendeesOmitted`, so the other guests are not sent back. Not a guest of the event: an error, nothing is changed.

### Changed
- `calendar_create_event` takes `add_meet` (a Google Meet link: `conferenceData.createRequest` with `hangoutsMeet` and a new request id, `conferenceDataVersion=1`), `recurrence` (RRULE, EXRULE, RDATE and EXDATE lines; a timed recurring event needs `time_zone`) and `reminders` (at most 5, in place of the calendar's defaults; an empty list turns them off).
- `calendar_update_event` takes `add_attendees` and `remove_attendees`: it reads the event and patches the merged list, so the other guests keep their entries and answers. `attendees` still replaces the whole list, with no read, as before; giving both is refused. `add_meet` adds a Meet link when the event has none. `recurrence` and `reminders` as for create.
- `calendar_list_events` takes `include_past` (no lower time bound when `time_min` is not given, as Google's `list_events` does; without it the list still starts now), `event_types` (each event then carries `event_type`), `time_zone` and `order_by` (`startTime` or `updated`).
- `calendar_get_event` also returns `event_type`, `meet_link`, `creator`, `visibility`, `availability`, `reminders`, `attachments` and `recurring_event_id`. The fields it returned before are unchanged.
- The descriptions of `calendar_list_calendars`, `calendar_list_events`, `calendar_get_event`, `calendar_create_event`, `calendar_update_event` and `calendar_delete_event` name the Google tool they match.
- The `google` toolset of gcalendar: `calendar_list_calendars`, `calendar_list_events`, `calendar_get_event`, `calendar_suggest_time`, `calendar_create_event`, `calendar_update_event`, `calendar_delete_event`, `calendar_respond`. They cover Google's 9 tools; `search_events` (a semantic search with no public API) maps to the keyword search of `calendar_list_events`. A `readonly` login asks for `calendar.readonly`, a `readwrite` login for `calendar`.

### Not changed
- A call without the new options sends the same request and gets the same answer as in 1.7.0 (`calendar_get_event` and the descriptions aside).
- Scopes of the `all` toolset, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against a live Google Calendar (Google's HTTP layer stubbed).

## 1.7.0 - 2026-10-30

### New: Gmail tools that match Google's Gmail MCP server
Each description names the Google tool it matches.
- `gmail_search_threads` (read; `search_threads`): Gmail search syntax, thread-level results. View `detailed` (default) summarises each message of each thread (from, to, cc, date, subject, snippet, labels); `concise` gives one line per thread. 20 threads a page by default, at most 50. `include_trash` also searches Trash and Spam (Gmail's `includeSpamTrash`).
- `gmail_get_thread` (read; `get_thread`): every message of a thread, decoded as `gmail_get_message` does (charsets, blank lines, large parts, attachment ids). `concise` gives headers and snippets only. Each body is capped at 4,000 characters by default (`max_body_chars`).
- `gmail_label` and `gmail_unlabel` (write; `label_thread`, `label_message`, `unlabel_thread`, `unlabel_message`): a thread or a message, labels by id or by name (names are looked up in the label list, in any case). Adding TRASH or SPAM, and removing TRASH, is refused with the tool to use; nothing is changed then. Both are writes, as `classifyMethod` classifies `modify`.
- `gmail_trash` (destructive, as `classifyMethod` classifies `trash`) and `gmail_untrash` (write): a thread or a message. Before the approval, `gmail_trash` reads what it moves, and the approval shows the subject, the senders and the number of messages.

### Changed
- `gmail_list_labels` takes `user_only` (only the labels the user made) and `page_size` / `page_token` (Gmail returns every label at once; this server pages them). Without `page_size` and `page_token` the answer is the plain list, as before. Its description lists the system label ids.
- `gmail_list_drafts` takes `query` (Gmail search syntax, sent as `q`).
- The `google` toolset of gmail uses the new tools: `gmail_search_threads`, `gmail_get_thread`, `gmail_label`, `gmail_unlabel`, `gmail_trash`, `gmail_untrash` and `gmail_get_attachment` replace `gmail_users_threads_list`, `gmail_users_threads_get`, `gmail_users_threads_modify` and `gmail_users_messages_modify`. It still asks for `gmail.readonly` (`readonly`) or `gmail.modify` (`readwrite`) only.

### Not changed
- The generated per-method tools are all still there in the `all` toolset, with the same kinds.
- Scopes, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- Not tested against a live Gmail account (Google's HTTP layer stubbed).

## 1.6.0 - 2026-10-29

### New: send and reply in Gmail
- `gmail_send` sends a new message: `to`, `cc`, `bcc`, `subject`, `body_text` and/or `body_html`, and `attachments` (full paths of local files).
- `gmail_reply` answers one message in its thread: to its sender (its Reply-To when set), or with `reply_all` also to its To and Cc, never to the signed-in account. The subject gets one "Re: ". `threadId`, `In-Reply-To` and `References` are set, so Gmail and other mail programs keep the thread. `quote_original` quotes the original under the reply.
- Both are destructive, like `gmail_send_draft`: they ask twice. The second prompt shows the exact message, worked out before it asks: recipients, subject, the thread a reply joins, attachment names and sizes, the size of the message and the start of the text. The message sent is the one the prompt described. A declined prompt sends nothing. `confirmation: destructive-only` still asks before them.
- Messages are built as RFC 5322 MIME: UTF-8, RFC 2047 headers (long ones folded), multipart/alternative for text with HTML, multipart/mixed with base64 attachments in 76-character lines. Date, From and Message-ID are left to Gmail. Up to 5 MB a message goes in the `raw` field; above that, through Gmail's upload endpoint (`uploadType=multipart`). Over Gmail's 35 MB limit it is refused before any file is read.
- An attachment must be a full path to a file. A file in the token folder, in gcloud's folder, or a key file named by `GOOGLE_APPLICATION_CREDENTIALS` or `GSM_SERVICE_ACCOUNT_KEY_FILE` is refused, so a mail cannot carry a sign-in secret out.
- `gmail_get_attachment` (read) downloads one attachment as base64, when it fits the server's result limit (`GSM_MAX_RESULT_CHARS`); a larger file returns its size and a note that says how far to raise the limit.

### Changed: drafts and reading
- `gmail_create_draft` takes `body_html`, `attachments`, `reply_to_message_id` (a reply draft in the thread; `to` then defaults to who a reply goes to and `subject` to "Re: " plus the original) and `quote_original`. `to`, `subject` and `body` are optional in the schema now; a draft without `reply_to_message_id` still needs `to` and `subject`. A 1.5.0 call sends the same bytes as before, except that header lines over 78 characters are now folded (the same value once unfolded).
- `gmail_get_message` returns the `snippet`, decodes each text part with its own charset (UTF-8, ISO-8859-1 and -2, windows-1250 and -1252, US-ASCII and the other WHATWG encodings; an unknown charset is read as UTF-8 and `charset_note` says so), fetches a large body Gmail keeps apart (only an attachment id), and removes blank lines at the start and end of the body (at most one blank line in a row). `include_html` adds the HTML body. Each attachment has its `attachment_id` and `part_id`.
- A long subject that is not ASCII is split into encoded words of at most 39 bytes, and folded, so every header line stays within 78 characters.

### Not changed
- Scopes: no new scope. Send and reply ride on `gmail.modify` (`readwrite`), `gmail.compose` or `https://mail.google.com/`; `gmail_get_attachment` on `gmail.readonly`.
- Tool kinds, the write gate and the hook. Every other plugin lists the same tools with the same schemas.
- The `google` toolset: Google's Gmail MCP server has no send tool, so `gmail_send` and `gmail_reply` are in `all` and `curated` only.
- Not tested against a live Gmail account. Sending mail is an outward action; it was tested with Google's HTTP layer stubbed.

## 1.5.0 - 2026-10-29

### New: the toolset in every agent
- `gsm install --toolset all|google|curated`. For Codex, OpenCode and Antigravity it writes `GSM_TOOLSET` into each server's environment. For Claude Code it sets the plugin option `toolset` (`claude plugin install --config toolset=<value>`). Only when given: without the flag the config files are byte-for-byte what 1.4.0 writes.
- The guided install asks which tools each server lists (default: every tool, which adds no flag).
- `gsm status` (the security line) names the toolset when `GSM_TOOLSET` is set, and says when the value is unknown.
- `gsm install --agent agy` warns for each product that can list more than 100 tools under the chosen toolset, with the counts of the other toolsets. Antigravity is reported to refuse a server with more tools ("enabled tools would exceed max limit of 100"). gsm did not confirm the limit: `agy mcp list` reads its config without starting the servers. It is a warning only; nothing is refused, and the default stays `all`.
- `docs/CAPABILITIES.md` has a Toolsets column (all / google / curated tool counts), and each product's page lists its toolsets; Gmail's page lists the `google` tools with the Google tool each one matches.

## 1.4.0 - 2026-10-29

### New: login scopes follow the toolset
- A login counts only the tools of the toolset: Gmail with `google` asks for `gmail.readonly` (`readonly`) or `gmail.modify` (`readwrite`), where `all` asks for `gmail.readonly`, or `gmail.modify` and `gmail.settings.basic`.
- Gateway methods count only when the toolset holds `api_call`. `curated` does; Gmail's `google` list does not, so its login asks for no Postmaster scope even with `--with postmaster`.
- `--toolset all|google|curated` for `gsm login`, `gsm scopes` and `gsm setup-admin`. Without it, `GSM_TOOLSET` applies, else `all`. An unknown value is a usage error. `gsm scopes --json` adds `"toolset"` when it is not `all`.
- The sign-in from the chat (`auth_login`, `auth_setup_admin`) passes the server's toolset to the login (`--toolset`), and an ADC sign-in asks for the scopes of the toolset's tools.
- A product without the toolset counts every tool, and the login says so.

### Not changed
- With no toolset, or `all`, every server's requirement list and the scopes of every profile are the same as 1.2.0.
- A login that names its account (`--account`, or `account` in the chat) keeps the scopes that account holds for the other products of the group. A toolset never drops them.

## 1.3.0 - 2026-10-29

### New: the `toolset` option
- Every plugin has a new option, **Toolset** (`toolset`, environment variable `GSM_TOOLSET`): `all` (the default), `google` or `curated`. It decides which tools a server lists.
- `all` lists every tool, as before. With the option unset or `all`, every server lists the same tools with the same schemas as 1.2.0.
- `google` lists the tools that match Google's official MCP server for the product. Gmail is the only product with this list so far: `gmail_search`, `gmail_users_threads_list`, `gmail_users_threads_get`, `gmail_get_message`, `gmail_list_drafts`, `gmail_create_draft`, `gmail_send_draft`, `gmail_list_labels`, `gmail_users_labels_create`, `gmail_users_threads_modify` and `gmail_users_messages_modify`. `config/products.json` names the official tool each one matches. Other products list all their tools, and `health` and `auth_status` say "toolset google is not defined for this product yet; showing all tools".
- `curated` lists the hand-written tools and the gateway tools (`api_search`, `api_describe`, `api_call`). A product with neither lists all its tools, and says so.
- The sign-in tools, the account tools and `health` are listed in every toolset.
- `health` reports the toolset and how many tools are outside it, when a toolset other than `all` is set.
- An unknown value means `all`, with one line on stderr.

### Not changed
- The hook's tool map (`tool-map.json`) still lists every tool, so a tool outside the toolset is still classified. Tool kinds, the write gate and the scope check are the same.
- What a login asks Google for. Login scopes do not follow the toolset yet.
- Codex, OpenCode and Antigravity: set `GSM_TOOLSET` in the server environment by hand for now. `gsm install` does not write it yet.

## 1.2.0 - 2026-10-29

### Changed: what a Gmail login asks Google for
- `readonly` asks for `gmail.readonly` only (before: also `postmaster.readonly` and `postmaster.traffic.readonly`).
- `readwrite` asks for `gmail.modify` and `gmail.settings.basic` (before: `https://mail.google.com/`, `gmail.settings.basic`, `gmail.settings.sharing`, `postmaster` and `postmaster.readonly`). `gmail.modify` covers search, read, send, drafts, labels and trash; `gmail.settings.basic` keeps the filter, vacation, IMAP and POP tools.
- Only `full` asks for `https://mail.google.com/`. Permanent delete (`gmail_users_messages_delete`, `gmail_users_messages_batch_delete`, `gmail_users_threads_delete`) needs it, so these three tools need `--profile full` now.
- No profile asks for `gmail.settings.sharing`. Google allows its methods (delegates, forwarding addresses, send-as create and delete, send-as verify, auto-forwarding) only for a service account with domain-wide delegation. An exact `--scopes` list can still ask for it.
- Gmail Postmaster Tools is left out of every Gmail login unless you add it: `--with postmaster` for `gsm login`, `"with": ["postmaster"]` for the chat tool `auth_login`.
- Every other product asks for the same scopes as before.

### New
- `scopePolicy` in `config/products.json`: per product, the profiles that may request a scope (`onlyIn`) and the optional parts left out unless named (`optional`). Gmail is the only product with one.
- `--with <part,...>` for `gsm login` and `gsm scopes`. An unknown part is a usage error that lists the parts.
- `gsm login` and `gsm scopes` print a `Held back:` line for each group of tools a product's rules leave out of the profile, with what they need. The chat sign-in repeats these lines.
- The chat tool `auth_login` accepts `profile: "full"`. On the gmail server it takes `with`.

### Not changed
- Tool kinds, the write gate and the scope check at startup. A token that already holds `https://mail.google.com/` or the Postmaster scopes keeps those tools, and a login that names its account with `--account` keeps those scopes (merge). `--replace` drops them.

## 1.1.4 - 2026-10-29

### Fixes: signing out one group no longer signs the account out of the others
- Google's revocation removes every grant an account gave the OAuth client's project, for all its clients. Every login group uses the same client, so `gsm logout` and the chat tool `account_remove` ended the account's login in every group, not just the one being signed out.
- Now, when the same account is signed in here for another group, they remove only the local token, do not revoke, and say why. The check reads `accounts.json` and file names only, never a token. A group whose account was not recorded, or that still has a token file from before accounts existed, counts as possibly the same account.
- New `gsm logout --revoke-all`: revoke anyway, and list the other groups whose login stops working (their local tokens are kept). It cannot be combined with `--local-only`.
- An account that no other group uses is revoked as before. `--local-only` is unchanged.
- The `account_remove` description no longer says "The other accounts stay signed in"; it says when the revoke runs and when it does not.

## 1.1.3 - 2026-10-29

### Fixes: when Google refuses a login
- A login that Google refuses for reauthentication (`invalid_grant` with `invalid_rapt` or `rapt_required`) now says: "Your Google Workspace requires signing in to Google Cloud again (an admin session policy; Google's default is 16 hours). Call auth_login to sign in again." This is Workspace's Google Cloud session control, which ends logins with Cloud scopes after a set time.
- Any other refusal shows Google's `error` and `error_subtype` (short codes, never a token). The 7-day Testing limit is named as one possibility, not as the cause. The messages name `auth_login` first and the terminal command second. This applies to tool errors, `gsm status --check`, `gsm doctor` and `health` with `live: true`, for OAuth and ADC logins.

### Fixes: a new sign-in is used at once
- After a sign-in in the chat, the server forgets its OAuth clients and what it read from the OS secret store, so the new login is used without a restart. A client is also rebuilt when its token file holds another refresh token (a sign-in in a terminal). Only a hash of the refresh token is kept.
- `auth_status` reads the tokens again, and says how many tools are registered in total as well as how many it loaded now.
- With the OS secret store (`gsm protect`), a token that is not found is no longer remembered as missing, so a token stored by the sign-in process is seen.

### Fixes: token files
- With plain files (the default), a secret file is written to a temporary file and then renamed over the old one, so a reader never sees half a file. If the rename fails, the file is written directly, as before.
- A token refresh no longer creates the token file again after a sign-out, and no longer overwrites a newer sign-in's token with an older client's answer.

### Health
- `health` with `live: true` adds `accessTokenExpiresInSeconds` and a note: the value is the current access token's remaining life (at most about an hour, renewed on its own), not how long the login lasts. `expiresInSeconds` is kept. `gsm status --check` says the same next to "access token expires in".

## 1.1.2 - 2026-10-29

### Fixes: what a sign-in asks Google for
- The sign-in no longer sends `include_granted_scopes`. With it, Google returned every scope the account had granted the project, and the token was saved with all of them, so a Gmail token could carry Cloud and Search Console scopes. Google says incremental authorization is not supported for installed apps.
- The merge no longer takes the default account's stored scopes for whichever account signs in. It reads the stored scopes of the account you name, and keeps only the scopes a server of the group uses. A scope that came from another group's sign-in is listed as "Not requested again".
- New `--account <email>` for `gsm login`, and `account` for the chat tool `auth_login`. Google preselects that account (login hint), and its stored scopes are merged. Without an account, nothing is merged, and the output says so.
- A save never takes scopes away from an account that is already signed in, unless that account was named (and you unticked scopes on Google's consent screen) or you pass `--replace`. When you name one account and pick another in the browser, or name none and pick one that holds more scopes, the login saves nothing, leaves the token as it was, and prints the command (and the chat call) to try again. `auth_status` repeats that message.
- The "This token runs ..." line counts the scopes Google granted. Before the browser step, the login says what the token would run if every scope asked for is granted.

### Notes
- Each plugin's `servers.json` now lists every scope its login group uses (`groupScopes`), because a plugin knows only its own server.
- Existing tokens keep their scopes until the next sign-in. To clean a token that holds scopes from another group, sign in again naming the account; `cloud-platform` is also a workspace-user scope (the gcontacts plugin's `health_*` tools use it), so drop it with `--replace`.

## 1.1.1 - 2026-10-29

### Fixes
- `ads_search` (gads) no longer sends `pageSize`. Google's v26 reference says the API answers `PAGE_SIZE_NOT_SUPPORTED` when the field is set, and the tool always set it, so its calls would fail (found in the reference, not reproduced against a live account). Google sets the page size itself. The `page_size` input is removed; a caller that still passes it gets the same request, because unknown inputs are dropped. The tool still returns one page, at most 500 rows.

## 1.1.0 - 2026-10-18

### Project readiness (gcloud server)
- `project_readiness` (read): checks a Google Cloud project against what each login group needs. It lists the APIs that are enabled and the ones that are missing, shows whether each group is signed in here, and lists the console steps that have no API: the consent screen, publishing, the Desktop client, test users, and Basic API Access. Pass `groups` to check some groups only.
- `project_enable_missing` (write, asks for approval): enables the missing APIs for the chosen groups, in batches of at most 20 services. It runs in the background, so run `project_readiness` again to confirm.
- The service lists are checked by tests against `config/products.json`, so they follow the product map.

### Notes
- Google offers no API we can use for the consent screen, publishing, test users or the Desktop OAuth client. The checklist links to the console pages for them.
- The old IAP OAuth brand and client API is shut down, so it is not used.

## 1.0.1 - 2026-10-17

### Fixes
- The live checks read the granted scopes and the time left from Google's token info in the shape google-auth-library returns (`scopes` as a list, `expiry_date` in milliseconds). Before, the granted scopes were read as empty, so a valid login could show its stored scopes as no longer granted. This affected every OAuth login and the ADC login, in `status --check`, `doctor`, and the health tool with `live: true`.

## 1.0.0 - 2026-10-17

This is a major version: two products change how they sign in, so people must act once.

### Action needed
- **gplay and gmerchant use a service account key now.** Their OAuth logins are not used any more. To set up: add the service account's email in Play Console (Users and permissions) and as an Admin user of Merchant Center, then run `node gsm.mjs setup-service-account --key-file <service account JSON>`, or call `auth_setup_service_account` in the chat. `gsm login gplay` or `gsm login gmerchant` explains the steps.
- **gmaps uses an API key now.** Save a key restricted to the Maps APIs with `node gsm.mjs setup-apikey` (or GSM_API_KEY). The OAuth login for gmaps is not used any more. The key is shared with gsearch.

### Secret storage (opt-in)
- `node gsm.mjs protect` moves the saved secrets (OAuth tokens, the client secret and its backups, the API key, the Ads developer token) into the operating system's store. Windows uses DPAPI, which encrypts for your user on this machine. `node gsm.mjs protect --off` moves them back to plain files.
- Every value is read back from the store before its plain copy is removed. If one value fails, nothing is changed.
- The store choice is kept in `store.json`. The names of the stored secrets are kept in `secrets.json`, with no content. `GSM_TOKEN_STORE` overrides the choice.
- macOS (Keychain) and Linux (libsecret) are implemented. They are not run in this release: only Windows (DPAPI) was tested.
- The default is still plain files with mode 0600, so nothing changes until you run `protect`.

### Service accounts
- New login group `service-account` for gplay and gmerchant (scope https://www.googleapis.com/auth/androidpublisher and https://www.googleapis.com/auth/content). The key is referenced by path, never copied, and never printed.
- `status --check` and `health --check` ask Google whether the key is accepted. They do not check Play or Merchant access, which Play Console and Merchant Center decide.
- `setup-service-account --remove` forgets the setup. The key file is not deleted.
- If GOOGLE_APPLICATION_CREDENTIALS points to a service account key, the group uses it, without a setup step.

### Changes
- `doctor` checks the service account, the secret store and that every stored name is present in the store.
- `status` reports the secret store and the service account.
- Setup prompts and install steps only ask for the admin setup when it is missing.

## 0.6.0 - 2026-10-17

### Application Default Credentials as a sign-in option
- Every Google server offers ADC next to the saved OAuth client. `auth_login` lists both ways first, with their pros and cons, and runs the one you choose (`method: "oauth"` or `"adc"`).
- ADC uses the gcloud CLI. For the cloud servers it uses gcloud's built-in client, so no client file is needed. For other APIs it uses your saved OAuth client through gcloud, with the group's scopes.
- A group with no account of its own uses the ADC login. A group with accounts uses those accounts. ADC holds one login per machine. The suite records which group and scopes that login holds, as a hash of its token, never the token.
- `health`, `auth_status`, `status` and the live check count an ADC login as a login. When the login has no quota project, `health` says so and gives the command that sets one.
- `logout` says when a group is on ADC. It does not remove that login. The message names `gcloud auth application-default revoke`.
- Cloud tools and generated tools share one login path. A new login is used without a restart.

### Fixes
- `health` reported "not logged in" for cloud while its calls worked through ADC.

### Notes
- ADC for the Workspace groups needs your own OAuth client. gcloud's built-in client cannot grant those scopes.
- The gcloud CLI must be installed for the ADC route. The suite does not install it.

## 0.5.0 - 2026-10-17

### Several accounts per Google group
- Each Google group can have several accounts, for example two Gmail accounts or two Drive accounts. Signing in again adds the account it signs in with. Google's account chooser opens, so you pick the one to add.
- New agent tools: `accounts_list` (the signed-in accounts and the default), `account_set_default` (makes one account the default), and `account_remove` (revokes one account and removes its token from this machine).
- Every Google tool takes an optional `account` argument, the account's email address. Without it, the default account is used. The argument never reaches Google.
- A token file from before this release is the default account of its group. Nothing has to be signed in again.
- New commands: `gsm accounts` lists the accounts of each group, `gsm accounts default <group> <email>` sets the default, and `gsm logout <group> --account <email>` removes one account. `status` and `status --check` list every account.

### Notes
- The scopes of an account are checked when the tools load, for the default account. A call for another account that lacks a scope gets Google's scope error.

## 0.4.0 - 2026-10-16

### Sign-in from the chat
- Google servers sign in from Claude Code. `auth_setup_client` saves the Desktop OAuth client from a file path, `auth_login` returns the Google address to approve, and `auth_status` loads the tools once the sign-in finishes. No terminal is needed.
- The sign-in runs the same `gsm login` as the terminal, so the scopes, PKCE, the recorded account and the token file are the same.
- `auth_setup_admin` sets up the admin server's service account from a key file path.
- The health report names the next tool to call for a server that is not signed in (`auth_setup_client`, then `auth_login`).
- The sign-in and setup tools are writes in the plugin map, so the hook asks before each call. API keys are never sent through the chat.

## 0.3.0 - 2026-10-16

### Health and identity
- Every server has a read-only `health` tool. It reports the server version, the login kind and whether it is logged in, the account the login belongs to, how many tools are registered and hidden, and whether writes are allowed. It works before a login. `live: true` also asks Google whether the login still works.
- New command `gsm health`: one row per server, with its login, account and tool count. `--check` asks Google once per group, `--plugin <id>` narrows it to one server, and `--json` prints the rows. It exits 1 when a plugin folder is missing or a check fails.
- Logins request the email scope (`userinfo.email`), which grants no tool access, and record the account they belong to. `status` shows it offline, and `status --check` shows it live.

### Credentials
- `status --check` asks Google whether each login is valid, expired or revoked, which scopes it grants, and whether the API key is restricted. It exits 1 when a check needs attention. Plain `status` still makes no network call.
- `logout` revokes the login at Google before it removes the token file. `logout --local-only` removes the file only.
- Logins use PKCE (S256).
- An expired or revoked login gives one message, with the command that logs in again.
- The saved API key records when it was saved. `status` shows its age and warns after 90 days.
- On Windows the token folder's access list is limited to your user, SYSTEM and Administrators. `doctor` checks it.

### Tools
- Before a login, the OAuth servers list only the tools that need no scope, plus `auth_status`. After a login, `auth_status` loads the rest, without a restart.
- `cloud_apikey_reveal` (gcloud) returns a secret, so it is a write now. The billing account move (`cloudbilling.organizations.billingAccounts.move`) changes state, so it is a write too. Both stay hidden unless writes are allowed.
- Login hints print the command you ran, not a generic `gsm login`.

### Consent change
- A login now asks for one more permission: the email scope. Logins made before this release do not have it, and their account shows as not recorded until you log in again.

### Note
- 0.2.0 was never released. Its changes are part of this release.

## 0.1.4 - 2026-10-16

- The package is `google-services-mcps`. The installer is the package itself, and the wrapper package is gone.
- The scoped name `@firedmosquito831/google-services-mcps` is deprecated. Its versions still install.
- The docs and the printed commands use `npx google-services-mcps`.
- One npm workflow publishes the package, from a GitHub release. `scripts/bump.mjs` moves the version in one step.

## 0.1.3 - 2026-10-16

- Interactive menu: run `npx google-services-mcps` with no arguments in a terminal.
- `--install-missing` installs what gsm can install: Claude Code, Codex and OpenCode through npm, and git through winget or Homebrew.
- Claude Code: the marketplace is declared in the same scope as the plugin, and `--allow-writes` and `--confirmation` are passed to the plugin as its options.
- Install guide and one-line installers.
