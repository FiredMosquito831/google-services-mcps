# Contacts and Profile (`gcontacts`)

Google Contacts and People, personal health metrics, Data Portability, and the OAuth2 userinfo endpoints.

- Plugin: `gcontacts`, MCP server: `gcontacts`, login: Desktop OAuth client, then `login workspace-user`
- Install: `claude plugin install gcontacts@google-services-mcps`
- Tools: 77 total. Curated 14, per-method 59, gateway 3. Read 43, write 23, destructive 10, dynamic 1.

Read tools never ask. Write, destructive and dynamic tools ask before they run, unless the plugin option `confirmation` is set to `off` or `destructive-only` (see docs/SECURITY.md).

Toolsets (the plugin option `toolset`, `GSM_TOOLSET`): all 77, google 10, curated 17 tools, each counting the 7 runtime tools this server registers (`account_remove`, `account_set_default`, `accounts_list`, `auth_login`, `auth_setup_client`, `auth_status`, `health`). "(all)" means the product has no such toolset yet, so it lists every tool.

## Not registered by this server (2)

The tool map (`plugins/<id>/tool-map.json`) also lists these, so the consent hook knows every name, but this server never registers them, and the counts above leave them out.

- Sign-in tools of other sign-in kinds: `auth_setup_admin`, `auth_setup_service_account`.

## Toolset google (3)

The tools that match Google's official MCP server for this product (https://developers.google.com/people/api/mcp/tools_list).

| Tool | Google's tool | Note |
|---|---|---|
| `contacts_search_directory` | `search_directory_people` | Sets the readMask (names, email addresses, phone numbers, organizations) and the source (domain profiles) that the generated people_search_directory_people needs from the caller. Carries Google's caution: confirm the person before a result goes into another tool. |
| `contacts_search` | `search_contacts` | Sends the empty warm-up search Google asks for before each search, then the search, with a default readMask. Carries Google's caution. |
| `profile_me` | `get_user_profile` | From the OAuth2 userinfo endpoint. Every sign-in holds userinfo.email, so the email is always there; the name and picture need userinfo.profile, which every profile of a gcontacts login asks for since 1.35.1 (a view-only scope by Google's description; readwrite and full prefer it). |

## Curated tools (14)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `account_remove` | write | Remove a signed-in account | (none) |
| `account_set_default` | write | Set the default account | (none) |
| `accounts_list` | read | Signed-in accounts | (none) |
| `auth_login` | write | Sign in to Google | (none) |
| `auth_setup_client` | write | Save the Google OAuth client | (none) |
| `auth_status` | read | Sign-in status | (none) |
| `contacts_delete` | destructive | Delete a contact | contacts |
| `contacts_list` | read | List your contacts | contacts, contacts.readonly |
| `contacts_list_groups` | read | List Google Contact groups | contacts, contacts.readonly |
| `contacts_search` | read | Search your contacts | contacts, contacts.readonly |
| `contacts_search_directory` | read | Search the Workspace directory | directory.readonly |
| `contacts_search_other` | read | Search Google Other Contacts | contacts.other.readonly |
| `health` | read | Server health | (none) |
| `profile_me` | read | Your Google profile | openid, userinfo.email, +1 more |

## Per-method tools (59)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `data_archive_jobs_archive_state` | read | dataportability.archiveJobs.getPortabilityArchiveState | dataportability.alerts.subscriptions, dataportability.chrome.autofill, +71 more |
| `dataportab_access_type_check` | read | dataportability.accessType.check | dataportability.alerts.subscriptions, dataportability.chrome.autofill, +71 more |
| `dataportab_archive_initiate` | write | dataportability.portabilityArchive.initiate | dataportability.alerts.subscriptions, dataportability.chrome.autofill, +71 more |
| `dataportab_archive_jobs_cancel` | destructive | dataportability.archiveJobs.cancel | dataportability.alerts.subscriptions, dataportability.chrome.autofill, +71 more |
| `dataportab_archive_jobs_retry` | write | dataportability.archiveJobs.retry | dataportability.alerts.subscriptions, dataportability.chrome.autofill, +71 more |
| `dataportab_authorization_reset` | destructive | dataportability.authorization.reset | dataportability.alerts.subscriptions, dataportability.chrome.autofill, +71 more |
| `heal_points_export_exercise_tcx` | read | health.users.dataTypes.dataPoints.exportExerciseTcx | googlehealth.activity_and_fitness.readonly, googlehealth.location.readonly |
| `health_data_types_points_create` | write | health.users.dataTypes.dataPoints.create | googlehealth.activity_and_fitness.writeonly, googlehealth.health_metrics_and_measurements.writeonly, +5 more |
| `health_data_types_points_get` | read | health.users.dataTypes.dataPoints.get | googlehealth.activity_and_fitness.readonly, googlehealth.activity_and_fitness.writeonly, +14 more |
| `health_data_types_points_list` | read | health.users.dataTypes.dataPoints.list | googlehealth.activity_and_fitness.readonly, googlehealth.activity_and_fitness.writeonly, +14 more |
| `health_data_types_points_patch` | write | health.users.dataTypes.dataPoints.patch | googlehealth.activity_and_fitness.writeonly, googlehealth.health_metrics_and_measurements.writeonly, +5 more |
| `health_paired_devices_list` | read | health.users.pairedDevices.list | googlehealth.settings.readonly |
| `health_points_batch_delete` | destructive | health.users.dataTypes.dataPoints.batchDelete | googlehealth.activity_and_fitness.writeonly, googlehealth.health_metrics_and_measurements.writeonly, +5 more |
| `health_points_daily_roll_up` | read | health.users.dataTypes.dataPoints.dailyRollUp | googlehealth.activity_and_fitness.readonly, googlehealth.activity_and_fitness.writeonly, +14 more |
| `health_points_reconcile` | read | health.users.dataTypes.dataPoints.reconcile | googlehealth.activity_and_fitness.readonly, googlehealth.activity_and_fitness.writeonly, +14 more |
| `health_points_roll_up` | read | health.users.dataTypes.dataPoints.rollUp | googlehealth.activity_and_fitness.readonly, googlehealth.activity_and_fitness.writeonly, +14 more |
| `health_shl_m_get_shl_manifest` | read | health.shl.m.getShlManifest | googlehealth.profile.readonly |
| `health_shl_r_get` | read | health.shl.r.get | googlehealth.profile.readonly |
| `health_subscribers_create` | write | health.projects.subscribers.create | cloud-platform |
| `health_subscribers_delete` | destructive | health.projects.subscribers.delete | cloud-platform |
| `health_subscribers_list` | read | health.projects.subscribers.list | cloud-platform |
| `health_subscribers_patch` | write | health.projects.subscribers.patch | cloud-platform |
| `health_subscribers_subs_create` | write | health.projects.subscribers.subscriptions.create | cloud-platform |
| `health_subscribers_subs_delete` | destructive | health.projects.subscribers.subscriptions.delete | cloud-platform |
| `health_subscribers_subs_list` | read | health.projects.subscribers.subscriptions.list | cloud-platform |
| `health_subscribers_subs_patch` | write | health.projects.subscribers.subscriptions.patch | cloud-platform |
| `health_users_get_identity` | read | health.users.getIdentity | googlehealth.activity_and_fitness.readonly, googlehealth.ecg.readonly, +8 more |
| `health_users_get_irn_profile` | read | health.users.getIrnProfile | googlehealth.irn.readonly |
| `health_users_get_profile` | read | health.users.getProfile | googlehealth.profile.readonly |
| `health_users_get_settings` | read | health.users.getSettings | googlehealth.settings.readonly |
| `health_users_paired_devices_get` | read | health.users.pairedDevices.get | googlehealth.settings.readonly |
| `health_users_update_profile` | write | health.users.updateProfile | googlehealth.profile.writeonly |
| `health_users_update_settings` | write | health.users.updateSettings | googlehealth.settings.writeonly |
| `oauth2_userinfo_get` | read | oauth2.userinfo.get | openid, userinfo.email, +1 more |
| `oauth2_userinfo_v2_me_get` | read | oauth2.userinfo.v2.me.get | openid, userinfo.email, +1 more |
| `people_batch_create_contacts` | write | people.people.batchCreateContacts | contacts |
| `people_batch_delete_contacts` | destructive | people.people.batchDeleteContacts | contacts |
| `people_batch_update_contacts` | write | people.people.batchUpdateContacts | contacts |
| `people_contact_groups_batch_get` | read | people.contactGroups.batchGet | contacts, contacts.readonly |
| `people_contact_groups_create` | write | people.contactGroups.create | contacts |
| `people_contact_groups_delete` | destructive | people.contactGroups.delete | contacts |
| `people_contact_groups_get` | read | people.contactGroups.get | contacts, contacts.readonly |
| `people_contact_groups_list` | read | people.contactGroups.list | contacts, contacts.readonly |
| `people_contact_groups_update` | write | people.contactGroups.update | contacts |
| `people_contacts_contacts_group` | write | people.otherContacts.copyOtherContactToMyContactsGroup | contacts, contacts.other.readonly |
| `people_delete_contact_photo` | destructive | people.people.deleteContactPhoto | contacts |
| `people_groups_members_modify` | write | people.contactGroups.members.modify | contacts |
| `people_list_directory_people` | read | people.people.listDirectoryPeople | directory.readonly |
| `people_other_contacts_list` | read | people.otherContacts.list | contacts.other.readonly |
| `people_other_contacts_search` | read | people.otherContacts.search | contacts.other.readonly |
| `people_people_connections_list` | read | people.people.connections.list | contacts, contacts.readonly |
| `people_people_create_contact` | write | people.people.createContact | contacts |
| `people_people_delete_contact` | destructive | people.people.deleteContact | contacts |
| `people_people_get` | read | people.people.get | contacts, contacts.other.readonly, +10 more |
| `people_people_get_batch_get` | read | people.people.getBatchGet | contacts, contacts.other.readonly, +10 more |
| `people_people_search_contacts` | read | people.people.searchContacts | contacts, contacts.readonly |
| `people_people_update_contact` | write | people.people.updateContact | contacts |
| `people_search_directory_people` | read | people.people.searchDirectoryPeople | directory.readonly |
| `people_update_contact_photo` | write | people.people.updateContactPhoto | contacts |

## Gateway tools (3)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `api_call` | dynamic | Call an API method | (none) |
| `api_describe` | read | Describe an API method | (none) |
| `api_search` | read | Search API methods | (none) |

## Listing tool (1)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `api_methods` | read | gcontacts: API methods | (none) |

## Generated APIs

Each API links to Google's documentation for it, as Google's Discovery directory names it (`documentationLink`, kept in `data/catalog.json`). The link is the API's documentation home, not a page per method: the directory gives no link per method, and Google's REST reference pages are laid out differently from product to product.

- People API (`people/v1`), 24 methods in the catalog. Documentation: <https://developers.google.com/people/>
- Google Health API (`health/v4`), 27 methods in the catalog. Documentation: <https://developers.google.com/health>
- Data Portability API (`dataportability/v1`), 6 methods in the catalog. Documentation: <https://developers.google.com/data-portability>
- Google OAuth2 API (`oauth2/v2`), 3 methods in the catalog. Documentation: <https://developers.google.com/accounts/docs/OAuth2>

## Gateway APIs (reached through api_search, api_describe, api_call)

- Data Portability API (`dataportability/v1beta`), 6 methods. Documentation: <https://developers.google.com/data-portability>
- Google Health API (`health/v4beta`), 27 methods. Documentation: <https://developers.google.com/health>

