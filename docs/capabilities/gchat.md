# Google Chat (`gchat`)

Google Chat spaces, messages and members, plus Workspace Events subscriptions.

- Plugin: `gchat`, MCP server: `gchat`, login: Desktop OAuth client, then `login workspace-user`
- Install: `claude plugin install gchat@google-services-mcps`
- Tools: 79 total. Curated 17, per-method 61, gateway 0. Read 36, write 33, destructive 10, dynamic 0.

Read tools never ask. Write, destructive and dynamic tools ask before they run, unless the plugin option `confirmation` is set to `off` or `destructive-only` (see docs/SECURITY.md).

Toolsets (the plugin option `toolset`, `GSM_TOOLSET`): all 79, google 16, curated 17 tools, each counting the 7 runtime tools this server registers (`account_remove`, `account_set_default`, `accounts_list`, `auth_login`, `auth_setup_client`, `auth_status`, `health`). "(all)" means the product has no such toolset yet, so it lists every tool.

## Not registered by this server (2)

The tool map (`plugins/<id>/tool-map.json`) also lists these, so the consent hook knows every name, but this server never registers them, and the counts above leave them out.

- Sign-in tools of other sign-in kinds: `auth_setup_admin`, `auth_setup_service_account`.

## Toolset google (9)

The tools that match Google's official MCP server for this product (https://developers.google.com/workspace/chat/api/reference/mcp).

| Tool | Google's tool | Note |
|---|---|---|
| `chat_search_conversations` | `search_conversations` |  |
| `chat_list_messages` | `list_messages` |  |
| `chat_search_messages` | `search_messages` |  |
| `chat_list_members` | `list_memberships` | Curated in place of the generated chat_spaces_members_list, whose scope list also names the Chat app scopes chat.bot and chat.import; the greedy readwrite cover would ask a person to grant chat.bot. chat_list_members lists only chat.memberships and chat.memberships.readonly. |
| `chat_send_message` | `send_message` | Text in Markdown (or Chat's own syntax), as a new thread or a reply. Google's cards and citations are left out: only Chat apps can post them. |
| `chat_mark_read` | `mark_as_read` | Conversations only, up to 10 a call, each its own request with its own failure. Google's thread_ids have no public REST method (the Chat API has getThreadReadState only). |
| `chat_mark_unread` | `mark_as_unread` | Conversations only; a thread's read state has no public REST method. |
| `chat_get_notification_settings` | `get_notification_settings` | Curated in place of the generated chat_spaces_space_notif_setting_get, which took the raw resource name and a clipped description: this one takes a conversation id, as Google's tool does. Google asks chat.users.spacesettings for reading the setting too (there is no read-only scope), so a readonly sign-in does not cover it. |
| `chat_update_notification_settings` | `update_notification_settings` | Curated in place of the generated chat_spaces_space_notif_setting_patch, which took the raw resource name, updateMask and body: this one takes the conversation id and the two enums, as Google's tool does, and builds updateMask from what you pass. A write, so it asks first. |

## Curated tools (17)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `account_remove` | write | Remove a signed-in account | (none) |
| `account_set_default` | write | Set the default account | (none) |
| `accounts_list` | read | Signed-in accounts | (none) |
| `auth_login` | write | Sign in to Google | (none) |
| `auth_setup_client` | write | Save the Google OAuth client | (none) |
| `auth_status` | read | Sign-in status | (none) |
| `chat_get_notification_settings` | read | Get Chat notification settings | chat.users.spacesettings |
| `chat_list_members` | read | List Chat members | chat.memberships, chat.memberships.readonly |
| `chat_list_messages` | read | List Chat messages | chat.messages, chat.messages.readonly |
| `chat_mark_read` | write | Mark Chat conversations read | chat.users.readstate |
| `chat_mark_unread` | write | Mark a Chat conversation unread | chat.users.readstate |
| `chat_search_conversations` | read | Find Chat conversations | chat.spaces, chat.spaces.readonly |
| `chat_search_messages` | read | Search Chat messages | chat.messages, chat.messages.readonly, +1 more |
| `chat_send_message` | destructive | Send a Chat message | chat.messages, chat.messages.create |
| `chat_update_notification_settings` | write | Change Chat notification settings | chat.users.spacesettings |
| `chat_upload_attachment` | write | Upload a file attachment to Google Chat | chat.messages, chat.messages.create |
| `health` | read | Server health | (none) |

## Per-method tools (61)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `chat_custom_emojis_create` | write | chat.customEmojis.create | chat.customemojis |
| `chat_custom_emojis_delete` | destructive | chat.customEmojis.delete | chat.customemojis |
| `chat_custom_emojis_get` | read | chat.customEmojis.get | chat.customemojis, chat.customemojis.readonly |
| `chat_custom_emojis_list` | read | chat.customEmojis.list | chat.customemojis, chat.customemojis.readonly |
| `chat_mark_as_do_not_disturb` | write | chat.users.availability.markAsDoNotDisturb | chat.users.availability |
| `chat_media_download` | read | chat.media.download | chat.bot, chat.messages, +1 more |
| `chat_spaces_complete_import` | write | chat.spaces.completeImport | chat.import |
| `chat_spaces_create` | write | chat.spaces.create | chat.app.spaces, chat.app.spaces.create, +3 more |
| `chat_spaces_delete` | destructive | chat.spaces.delete | chat.admin.delete, chat.app.delete, +2 more |
| `chat_spaces_find_direct_message` | read | chat.spaces.findDirectMessage | chat.bot, chat.spaces, +1 more |
| `chat_spaces_find_group_chats` | read | chat.spaces.findGroupChats | chat.memberships, chat.memberships.readonly |
| `chat_spaces_get` | read | chat.spaces.get | chat.admin.spaces, chat.admin.spaces.readonly, +4 more |
| `chat_spaces_list` | read | chat.spaces.list | chat.bot, chat.spaces, +1 more |
| `chat_spaces_members_create` | write | chat.spaces.members.create | chat.admin.memberships, chat.app.memberships, +3 more |
| `chat_spaces_members_delete` | destructive | chat.spaces.members.delete | chat.admin.memberships, chat.app.memberships, +3 more |
| `chat_spaces_members_get` | read | chat.spaces.members.get | chat.admin.memberships, chat.admin.memberships.readonly, +4 more |
| `chat_spaces_members_list` | read | chat.spaces.members.list | chat.admin.memberships, chat.admin.memberships.readonly, +5 more |
| `chat_spaces_members_patch` | write | chat.spaces.members.patch | chat.admin.memberships, chat.app.memberships, +2 more |
| `chat_spaces_message_pins_create` | write | chat.spaces.messagePins.create | chat.spaces, chat.spaces.pins |
| `chat_spaces_message_pins_delete` | destructive | chat.spaces.messagePins.delete | chat.spaces, chat.spaces.pins |
| `chat_spaces_message_pins_list` | read | chat.spaces.messagePins.list | chat.spaces, chat.spaces.pins, +2 more |
| `chat_spaces_messages_attachments_get` | read | chat.spaces.messages.attachments.get | chat.bot |
| `chat_spaces_messages_create` | destructive | chat.spaces.messages.create | chat.bot, chat.import, +2 more |
| `chat_spaces_messages_delete` | destructive | chat.spaces.messages.delete | chat.bot, chat.import, +1 more |
| `chat_spaces_messages_get` | read | chat.spaces.messages.get | chat.app.messages.readonly, chat.bot, +2 more |
| `chat_spaces_messages_list` | read | chat.spaces.messages.list | chat.app.messages.readonly, chat.import, +2 more |
| `chat_spaces_messages_patch` | write | chat.spaces.messages.patch | chat.bot, chat.import, +1 more |
| `chat_spaces_messages_reactions_create` | write | chat.spaces.messages.reactions.create | chat.bot, chat.import, +3 more |
| `chat_spaces_messages_reactions_delete` | destructive | chat.spaces.messages.reactions.delete | chat.bot, chat.import, +2 more |
| `chat_spaces_messages_reactions_list` | read | chat.spaces.messages.reactions.list | chat.messages, chat.messages.reactions, +2 more |
| `chat_spaces_messages_replace_cards` | write | chat.spaces.messages.replaceCards | chat.bot |
| `chat_spaces_messages_search` | read | chat.spaces.messages.search | chat.messages, chat.messages.readonly |
| `chat_spaces_messages_update` | write | chat.spaces.messages.update | chat.bot, chat.import, +1 more |
| `chat_spaces_patch` | write | chat.spaces.patch | chat.admin.spaces, chat.app.spaces, +2 more |
| `chat_spaces_search` | read | chat.spaces.search | chat.admin.spaces, chat.admin.spaces.readonly, +2 more |
| `chat_spaces_setup` | write | chat.spaces.setup | chat.spaces, chat.spaces.create |
| `chat_spaces_space_events_get` | read | chat.spaces.spaceEvents.get | chat.app.all.memberships.readonly, chat.app.all.messages.readonly, +14 more |
| `chat_spaces_space_events_list` | read | chat.spaces.spaceEvents.list | chat.app.all.memberships.readonly, chat.app.all.messages.readonly, +14 more |
| `chat_spaces_space_notif_setting_get` | read | chat.users.spaces.spaceNotificationSetting.get | chat.users.spacesettings |
| `chat_spaces_space_notif_setting_patch` | write | chat.users.spaces.spaceNotificationSetting.patch | chat.users.spacesettings |
| `chat_spaces_update_space_read_state` | write | chat.users.spaces.updateSpaceReadState | chat.users.readstate |
| `chat_threads_get_thread_read_state` | read | chat.users.spaces.threads.getThreadReadState | chat.users.readstate, chat.users.readstate.readonly |
| `chat_users_availability_get` | read | chat.users.availability.get | chat.users.availability, chat.users.availability.readonly |
| `chat_users_availability_mark_as_active` | write | chat.users.availability.markAsActive | chat.users.availability |
| `chat_users_availability_mark_as_away` | write | chat.users.availability.markAsAway | chat.users.availability |
| `chat_users_availability_patch` | write | chat.users.availability.patch | chat.users.availability |
| `chat_users_sections_create` | write | chat.users.sections.create | chat.users.sections |
| `chat_users_sections_delete` | destructive | chat.users.sections.delete | chat.users.sections |
| `chat_users_sections_items_list` | read | chat.users.sections.items.list | chat.users.sections, chat.users.sections.readonly |
| `chat_users_sections_items_move` | write | chat.users.sections.items.move | chat.users.sections |
| `chat_users_sections_list` | read | chat.users.sections.list | chat.users.sections, chat.users.sections.readonly |
| `chat_users_sections_patch` | write | chat.users.sections.patch | chat.users.sections |
| `chat_users_sections_position` | write | chat.users.sections.position | chat.users.sections |
| `chat_users_spaces_get_space_read_state` | read | chat.users.spaces.getSpaceReadState | chat.users.readstate, chat.users.readstate.readonly |
| `workspacee_operations_get` | read | workspaceevents.operations.get | chat.bot, chat.memberships, +18 more |
| `workspacee_subscriptions_create` | write | workspaceevents.subscriptions.create | chat.app.all.memberships.readonly, chat.app.all.messages.readonly, +26 more |
| `workspacee_subscriptions_delete` | destructive | workspaceevents.subscriptions.delete | chat.bot, chat.memberships, +18 more |
| `workspacee_subscriptions_get` | read | workspaceevents.subscriptions.get | chat.bot, chat.memberships, +18 more |
| `workspacee_subscriptions_list` | read | workspaceevents.subscriptions.list | chat.bot, chat.memberships, +18 more |
| `workspacee_subscriptions_patch` | write | workspaceevents.subscriptions.patch | chat.app.all.memberships.readonly, chat.app.all.messages.readonly, +26 more |
| `workspacee_subscriptions_reactivate` | write | workspaceevents.subscriptions.reactivate | chat.app.all.memberships.readonly, chat.app.all.messages.readonly, +26 more |

## Listing tool (1)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `api_methods` | read | gchat: API methods | (none) |

## Generated APIs

Each API links to Google's documentation for it, as Google's Discovery directory names it (`documentationLink`, kept in `data/catalog.json`). The link is the API's documentation home, not a page per method: the directory gives no link per method, and Google's REST reference pages are laid out differently from product to product.

- Google Chat API (`chat/v1`), 55 methods in the catalog. Documentation: <https://developers.google.com/workspace/chat>
- Google Workspace Events API (`workspaceevents/v1`), 7 methods in the catalog. Documentation: <https://developers.google.com/workspace/events>

## Gateway APIs (reached through api_search, api_describe, api_call)

None.

