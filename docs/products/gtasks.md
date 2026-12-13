# Tasks and Keep (`gtasks`)

Install with the simplest command: `npx google-services-mcps install --agent claude --plugin <id>` (see docs/TUTORIAL.md).

Google Tasks task lists and tasks, plus Google Keep notes. It lists, creates, moves, completes and deletes tasks, and it creates, reads, shares and deletes Keep notes. It has no gateway.

## When to install it

- You read or add items to a Google Tasks list.
- You move tasks between lists, or mark them done from a conversation.
- You create Keep notes or read existing ones.
- Wrong choice: you need calendar events or reminders with times. Use `gcalendar`.

## Install and set up

```
claude plugin install gtasks@google-services-mcps --scope user
node <plugin>/bin/gsm.mjs setup-client <client_secret.json>
node <plugin>/bin/gsm.mjs login workspace-user --profile readonly
node <plugin>/bin/gsm.mjs status
```

`<plugin>` is the plugin folder (in this repo, `plugins/gtasks`).

1. In a Google Cloud project, enable the Google Tasks API. Enable the Google Keep API if you use notes.
2. Set up the OAuth consent screen. Use Internal for a Workspace domain. Create an OAuth client ID of type Desktop app and download the JSON file.
3. Run `setup-client`, then `login workspace-user`. Restart the MCP server (`/mcp`) after login.

Start with `--profile readonly`. Changes need a `readwrite` login and the plugin option `allow_writes`.

**Google Keep is an optional part (since 1.34.0).** Google offers the Keep API to Google Workspace accounts: its announcement says "Not available to users with personal Google accounts" (Workspace Updates, 2021-05, https://workspaceupdates.googleblog.com/2021/05/keep-audit-logs-and-api.html), and a sign-in that asks a personal account for a Keep scope may be refused as a whole (`invalid_scope`; reported by users, not checked here). So a login leaves Keep out unless you name it, and asks only for the Tasks scopes:

```
node <plugin>/bin/gsm.mjs login workspace-user --profile readonly --with keep
```

In the chat: `auth_login` with `"with": ["keep"]`. Without it, the Keep tools do not load, and the login says so in a `Held back:` line. A token that already holds a Keep scope keeps it when you sign in again naming the account (`--account <email>`, in the chat `auth_login` with `account`).

## What it can do

| Area | Tools | Safety | What it does |
|---|---|---|---|
| Hand-written tasks & Keep | `tasks_list_all` (read), `tasks_complete` (write), `keep_list_notes` (read, optional `--with keep`) | read, write | Summarize all lists & open tasks, complete/reopen a task with title preview, or read compact Keep note summaries |
| Task lists and tasks (read) | `tasks_tasklists_list`, `tasks_tasklists_get`, `tasks_tasks_list`, `tasks_tasks_get` | read | List and read lists and tasks |
| Tasks (write) | `tasks_tasks_insert`, `tasks_tasks_update`, `tasks_tasks_patch`, `tasks_tasks_move` | write | Add, change, complete and move tasks |
| | `tasks_tasklists_insert`, `tasks_tasklists_update`, `tasks_tasklists_patch` | write | Create and change lists |
| Tasks (destructive) | `tasks_tasks_delete`, `tasks_tasks_clear`, `tasks_tasklists_delete` | destructive | Delete a task, clear completed tasks from a list, delete a list |
| Keep (read) | `keep_notes_list`, `keep_notes_get`, `keep_media_download` | read | List and read notes, download attached media (`alt: "media"`) |
| Keep (write) | `keep_notes_create` | write | Create a note |
| Keep (destructive) | `keep_notes_delete`, `keep_notes_permissions_batch_create`, `keep_notes_permissions_batch_delete` | destructive | Delete a note, share it with other people, remove sharing |
| Gateway | none | | No gateway tools. All methods are per-method tools. |

The full list is in `docs/capabilities/gtasks.md`.

`keep_media_download` returns an attachment's metadata by default. With `alt: "media"` and the attachment's `mimeType` it returns the file itself, one part at a time (`offset`, `next_offset`, base64 or text; since 1.31.0, see USING.md "Files"). Before 1.31.0 it could not return the file. Not checked live.

With the plugin option `toolset: google`, the server lists 11 tools matching Google's official Tasks MCP server (`tasksmcp.googleapis.com/mcp/v1`, https://developers.google.com/workspace/tasks/reference/mcp) plus lean extras: `tasks_tasklists_list`, `tasks_tasks_list`, `tasks_tasks_get`, `tasks_tasks_insert`, `tasks_tasks_patch`, `tasks_complete` (complete or reopen a task with title preview), `tasks_tasks_delete` (asks twice), `tasks_tasks_move`, `tasks_tasklists_insert`, `keep_notes_list` and `keep_notes_get` (Keep has no official Google MCP server; both load only with `--with keep`), plus `health` and the sign-in tools. Clearing completed tasks and the Keep writes stay in the `all` toolset. A `readonly` login with that toolset asks for `tasks.readonly`, and with `--with keep` also `keep.readonly`; a `readwrite` login for `tasks`, and with `--with keep` also (since 1.25.0, as the list only reads Keep) `keep.readonly`.

## Example requests

- "What is on my Groceries list?" Claude runs `tasks_tasks_list`. No prompt.
- "Add 'renew passport' to my Errands list, due Friday." Claude runs `tasks_tasks_insert`. It asks first.
- "Mark the dentist task done." Claude runs a task update tool. It asks first.
- "Clear the completed items from Groceries." Claude runs `tasks_tasks_clear`. It asks twice.
- "Make a Keep note with today's meeting agenda." Claude runs `keep_notes_create`. It asks first.

## Safety

- Reads never ask. Writes ask first. Deletes, clear, and adding (since 1.26.3) or removing Keep sharing ask twice.
- Deletes and clears are hard to undo.
- Sharing a Keep note with `keep_notes_permissions_batch_create` gives other people access to it.
- The `confirmation` option defaults to `every-change`. Change it with `printf '%s' '{"confirmation":"destructive-only"}' | claude plugin configure gtasks@google-services-mcps --values-stdin` (JSON on stdin), or `/plugin configure gtasks@google-services-mcps` in Claude Code.

## Costs and limits

The Tasks API has a courtesy limit of 50,000 queries per day and no per-minute figure. Increases are requested in the console and are not guaranteed. The fee and the Keep quotas are UNVERIFIED. See `docs/LIMITS-AND-COSTS.md` and `docs/limits/workspace-cloud-search-ai.md`, section 8.

## Caveats

- Keep API quotas, access rules and scope classification are UNVERIFIED. Keep calls to a minimum until they are confirmed. Whether a personal account's sign-in fails when it asks for a Keep scope is not checked live; that is why Keep is an optional part.
- Task list and note size limits are UNVERIFIED.
- A task's due date keeps the date only: Google discards the time of day (Task.due in the reference). `completed` is a timestamp string; the tool takes no null, so mark a task completed or not with `status` (`completed` or `needsAction`). Both are in the `tasks_tasks_update` and `tasks_tasks_patch` descriptions.
- The plugin has 29 tools. There is no gateway, so an API outside the list is not reachable.
