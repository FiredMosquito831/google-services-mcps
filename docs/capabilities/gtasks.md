# Tasks and Keep (`gtasks`)

Google Tasks task lists and tasks, plus Google Keep notes.

- Plugin: `gtasks`, MCP server: `gtasks`, login: Desktop OAuth client, then `login workspace-user`
- Install: `claude plugin install gtasks@google-services-mcps`
- Tools: 32 total. Curated 10, per-method 21, gateway 0. Read 13, write 13, destructive 6, dynamic 0.

Read tools never ask. Write, destructive and dynamic tools ask before they run, unless the plugin option `confirmation` is set to `off` or `destructive-only` (see docs/SECURITY.md).

Toolsets (the plugin option `toolset`, `GSM_TOOLSET`): all 32, google 18, curated 10 tools, each counting the 7 runtime tools this server registers (`account_remove`, `account_set_default`, `accounts_list`, `auth_login`, `auth_setup_client`, `auth_status`, `health`). "(all)" means the product has no such toolset yet, so it lists every tool.

## Not registered by this server (2)

The tool map (`plugins/<id>/tool-map.json`) also lists these, so the consent hook knows every name, but this server never registers them, and the counts above leave them out.

- Sign-in tools of other sign-in kinds: `auth_setup_admin`, `auth_setup_service_account`.

## Toolset google (11)

The tools that match Google's official MCP server for this product (https://developers.google.com/workspace/tasks/reference/mcp).

| Tool | Google's tool | Note |
|---|---|---|
| `tasks_tasklists_list` | `list_task_lists` | Matches list_task_lists in Google's Tasks MCP server (tasksmcp.googleapis.com/mcp/v1). Lists your task lists and their ids; @default is your first list. |
| `tasks_tasks_list` | `list_tasks` | Matches list_tasks in Google's Tasks MCP server. Completed tasks need showHidden true as well as showCompleted; dueMin and dueMax narrow by date. |
| `tasks_tasks_get` | `get_task` | Matches get_task in Google's Tasks MCP server: one task with its notes, due date, status and links. |
| `tasks_tasks_insert` | `create_task` | Matches create_task in Google's Tasks MCP server (also supports creating a subtask with parent). A write, so it asks first. |
| `tasks_tasks_patch` | `update_task` | Matches update_task in Google's Tasks MCP server: changes only the fields given (title, notes, due date, or status). A write, so it asks first. |
| `tasks_complete` | `complete_task`, `uncomplete_task` | Matches complete_task and uncomplete_task in Google's Tasks MCP server: marks a task completed (default) or reopens it as needsAction, reading its title before asking for approval. |
| `tasks_tasks_delete` | `delete_task` | Matches delete_task in Google's Tasks MCP server. Destructive, so it asks twice. |
| `tasks_tasks_move` | (none) | Not in Google's Tasks MCP server; kept so tasks can be reordered, nested under a parent, or moved into another list (destinationTasklist). A write, so it asks first. |
| `tasks_tasklists_insert` | (none) | Not in Google's Tasks MCP server; kept so a new task list can be created without leaving the google toolset. A write, so it asks first. |
| `keep_notes_list` | (none) | No official Google MCP server exists for Google Keep; kept (optional --with keep) for read-only Keep note listing. Google documents the Keep API for Google Workspace; whether a personal account can use it is not verified. |
| `keep_notes_get` | (none) | No official Google MCP server exists for Google Keep; kept (optional --with keep) to read one Keep note with its text or list items. |

## Curated tools (10)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `account_remove` | write | Remove a signed-in account | (none) |
| `account_set_default` | write | Set the default account | (none) |
| `accounts_list` | read | Signed-in accounts | (none) |
| `auth_login` | write | Sign in to Google | (none) |
| `auth_setup_client` | write | Save the Google OAuth client | (none) |
| `auth_status` | read | Sign-in status | (none) |
| `health` | read | Server health | (none) |
| `keep_list_notes` | read | List Google Keep notes cleanly | keep, keep.readonly |
| `tasks_complete` | write | Complete or reopen a Google Task | tasks |
| `tasks_list_all` | read | List Google Task lists and tasks | tasks, tasks.readonly |

## Per-method tools (21)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `keep_media_download` | read | keep.media.download | keep, keep.readonly |
| `keep_notes_create` | write | keep.notes.create | keep |
| `keep_notes_delete` | destructive | keep.notes.delete | keep |
| `keep_notes_get` | read | keep.notes.get | keep, keep.readonly |
| `keep_notes_list` | read | keep.notes.list | keep, keep.readonly |
| `keep_notes_permissions_batch_create` | destructive | keep.notes.permissions.batchCreate | keep |
| `keep_notes_permissions_batch_delete` | destructive | keep.notes.permissions.batchDelete | keep |
| `tasks_tasklists_delete` | destructive | tasks.tasklists.delete | tasks |
| `tasks_tasklists_get` | read | tasks.tasklists.get | tasks, tasks.readonly |
| `tasks_tasklists_insert` | write | tasks.tasklists.insert | tasks |
| `tasks_tasklists_list` | read | tasks.tasklists.list | tasks, tasks.readonly |
| `tasks_tasklists_patch` | write | tasks.tasklists.patch | tasks |
| `tasks_tasklists_update` | write | tasks.tasklists.update | tasks |
| `tasks_tasks_clear` | destructive | tasks.tasks.clear | tasks |
| `tasks_tasks_delete` | destructive | tasks.tasks.delete | tasks |
| `tasks_tasks_get` | read | tasks.tasks.get | tasks, tasks.readonly |
| `tasks_tasks_insert` | write | tasks.tasks.insert | tasks |
| `tasks_tasks_list` | read | tasks.tasks.list | tasks, tasks.readonly |
| `tasks_tasks_move` | write | tasks.tasks.move | tasks |
| `tasks_tasks_patch` | write | tasks.tasks.patch | tasks |
| `tasks_tasks_update` | write | tasks.tasks.update | tasks |

## Listing tool (1)

| Tool | Safety | Method or purpose | Scopes |
|---|---|---|---|
| `api_methods` | read | gtasks: API methods | (none) |

## Generated APIs

Each API links to Google's documentation for it, as Google's Discovery directory names it (`documentationLink`, kept in `data/catalog.json`). The link is the API's documentation home, not a page per method: the directory gives no link per method, and Google's REST reference pages are laid out differently from product to product.

- Google Tasks API (`tasks/v1`), 14 methods in the catalog. Documentation: <https://developers.google.com/workspace/tasks/>
- Google Keep API (`keep/v1`), 7 methods in the catalog. Documentation: <https://developers.google.com/workspace/keep/api>

## Gateway APIs (reached through api_search, api_describe, api_call)

None.

