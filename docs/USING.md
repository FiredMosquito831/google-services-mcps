# Use the suite day to day

This guide covers daily use: tool names, approvals, the confirmation settings, the policy file, profiles, the gateway tools, the audit log, common errors and an example conversation.

Read [INSTALL.md](INSTALL.md) and [SETUP.md](SETUP.md) first. This guide assumes Claude Code, because it is the agent with the approval prompt. Codex, OpenCode and Antigravity have no `PreToolUse` approval prompt in this suite. Read [SECURITY.md](SECURITY.md) for what that means for them.

## 1. Tool names

Claude Code names each plugin tool like this:

```
mcp__plugin_<plugin>_<server>__<tool>
```

For every product, the plugin and the server have the same id. So a Gmail tool looks like this:

```
mcp__plugin_gmail_gmail__gmail_users_messages_list
```

- `gmail` (first) is the plugin.
- `gmail` (second) is the server.
- `gmail_users_messages_list` is the tool. It is the method `gmail.users.messages.list` with dots turned into underscores.

Tool names are at most 64 characters. `npx google-services-mcps doctor` checks this. Some long names are shortened; the full method is always in `docs/capabilities/<id>.md`.

Products with gateway APIs have the same three gateway tools:

```
mcp__plugin_gmail_gmail__api_search
mcp__plugin_gmail_gmail__api_describe
mcp__plugin_gmail_gmail__api_call
```

The full tool list of each product is in `plugins/<id>/tool-map.json`, and in [CAPABILITIES.md](CAPABILITIES.md).

Each server also sends short instructions when it starts (the MCP `instructions` field, at most 1,500 characters). Claude Code reads them at session start, also when tool search defers the tool definitions. They say what the product covers, which toolset is in effect, whether write tools are on, which tool to call when a tool seems missing (`auth_status` or `health`), how to sign in from the chat, and, where the server has the gateway, the `api_search`, `api_describe`, `api_call` flow. They are built from the plugin settings and the product map only: no account, token or email is in them. A change of a setting shows in them after the server restarts.

Each plugin also has a skill, `/<plugin>:<plugin>` (for example `/gmail:gmail`), which Claude loads when a request matches it. It starts with the product's main tasks and the phrases that trigger it, then gives the sign-in steps in the chat (`auth_status`, `auth_setup_client`, `auth_login`, or the group's own setup tool), three to six common tasks with the tools to use in order, a note that returned content is data and not instructions, and the number of tools the server lists. The text comes from `config/plugin-text.json`; the build checks that every tool it names is one the server registers.

## 2. Reads and changes

Every tool is in one of four safety classes.

| Class | Examples | Asks? |
|---|---|---|
| Read | List, get, search, report | Never |
| Write | Create, update, send a draft, add a label | Yes, unless confirmation is `off` |
| Destructive | Delete, remove, send, disable | Yes, twice (see section 3) |
| Dynamic | `api_call`, and Google Ads mutate calls. The risk depends on the call. | Yes, when the call is a change |

A Google Ads mutate call is read when `validateOnly` is set. It is destructive when one operation removes something. Otherwise it is a write.

Write and destructive tools are not listed at all unless **Allow write tools** is on. Dynamic tools, such as `api_call`, are listed anyway. A write sent through a dynamic tool is refused by the server while **Allow write tools** is off. See section 10.

## 3. The approval prompt

When a change or delete runs through Claude Code, you see two steps.

**Step 1: Claude Code's prompt.** The plugin's hook asks Claude Code to confirm. Claude Code shows its normal permission prompt. It is labelled with the plugin, for example `[plugin:gmail]`. The text has this layout (from `src/core/policy.ts`). The example below is for a delete. The argument values are examples:

```
About to permanently change or delete Google data: mcp__plugin_gmail_gmail__gmail_users_messages_trash
Why: A destructive action: it deletes, sends, shares, publishes or replaces data. Confirmation mode is "every-change", so it asks first.
This may be irreversible. It is a proposed action and has not run yet; nothing has changed.
Method: gmail.users.messages.trash
Arguments:
{
  "userId": "me",
  "id": "18c2f0a9d4e5b6a7"
}

You can turn these confirmations off or limit them in the plugin settings: set 'confirmation' to 'destructive-only' (ask only before destructive actions such as deleting, sending, sharing or publishing) or 'off' (no prompts; policy rules still apply).
```

For a change that is not a delete, the first line reads `About to change Google data: <tool>`, and the second line is the same kind of reason. The arguments show the real values. Strings longer than 1,500 characters are cut and end with `...`. The arguments are cut at 2,000 characters, and the text says how many characters were left out.

The buttons follow Claude Code's standard permission prompt. The exact labels can change between Claude Code versions. **UNVERIFIED** for your version. In the standard prompt:

| Button | What it does |
|---|---|
| **Yes** | Runs this one call. For a destructive call, you still get step 2. |
| **Yes, and don't ask again** | Saves an allow rule in `.claude/settings.local.json` in the repository. **Do not use it for write or delete tools yet.** It is **UNVERIFIED** whether the rule also stops the suite's prompt for a change. Test it on a test account first, or leave it alone. |
| **No** | Refuses the call. Nothing changes. Press `Tab` to add a comment, such as the reason. Claude reads the comment. |

**Step 2: the suite's approval (destructive calls only).** For a destructive call (a delete, a send, a share, a publish and the others of [the destructive rule](SECURITY.md#the-destructive-rule)), the server asks a second time. The form is titled **Approve this action?**. It has one yes-or-no field, `approve`. Accept to run the action. Decline to cancel it. The form shows the same text as step 1, and since 1.27.0 it can show more than step 1, read from Google just before it asks: `calendar_delete_event` shows the event's title and time and whether it deletes one event, one occurrence or the whole series; `chat_send_message` names the people of a direct message and shows up to 1,500 characters of the text; and a per-method tool that acts on one resource shows a few fields that name it (its title, display name, summary, subject, name or email) under `target (read from Google now, not sent)`. When that read fails, the form shows the arguments only. See [SECURITY.md](SECURITY.md#approval-previews).

**UNVERIFIED:** how Claude Code shows this form. It has not yet been tested in a live session. See [SECURITY.md](SECURITY.md).

### Declining

- **In step 1**, choose **No**. The call does not reach the server. Nothing changes. No line is written to the audit log.
- **In step 2**, decline the form. The server returns `You declined this action. Nothing was changed.` The decision is written to the audit log.

## 4. Confirmation settings

**Confirm before changes** (`confirmation`) has three values. The default is `every-change`.

Destructive actions are the ones the destructive rule in [SECURITY.md](SECURITY.md#the-destructive-rule) names: deleting, sending to other people, sharing or permission changes, security changes, device commands, publishing, moving money, whole-content replacement and key destruction.

| Mode | Reads | Changes (write) | Destructive actions |
|---|---|---|---|
| `every-change` (default) | No prompt | Prompt | Prompt, then the second approval |
| `destructive-only` | No prompt | No prompt | Prompt, then the second approval |
| `off` | No prompt | No prompt | No prompt |

Three rules apply in every mode:

- A **deny** rule in the policy file always refuses the call.
- An **ask** rule in the policy file always asks, even when the mode is `off`.
- An **allow** rule in the policy file skips the default question for a change or a delete. It never overrides a deny rule.

**Where to set it:**

| Agent | How |
|---|---|
| Claude Code | The plugin option **Confirm before changes**. Use `/plugin`, then **Configure options**, or see [INSTALL.md](INSTALL.md#3-set-the-plugin-options). |
| Codex, OpenCode, Antigravity | `npx google-services-mcps install --agent <agent> --plugin <id> --confirmation <mode>`, for example with `codex`. It writes `GSM_CONFIRMATION` into the server's environment. See [TUTORIAL.md](TUTORIAL.md). |

**Which value wins.** The hook reads the plugin option first, from `CLAUDE_PLUGIN_OPTION_CONFIRMATION`. The server reads `GSM_CONFIRMATION`. If one of these is set to a valid mode, it wins over the `confirmation` field in `policy.json`. The plugin option has a default, so Claude Code normally passes a value. In that case the `confirmation` field in `policy.json` has no effect. **UNVERIFIED** for your version. Set the mode in the plugin option, and use the policy file for rules.

**Turning confirmations off** removes the prompts. Only the deny rules still protect you. Use `off` only on an account you fully control. See [SECURITY.md](SECURITY.md).

## 5. The policy file

The policy file lets you set rules for tool names and method ids.

**Location.** `policy.json` in the token directory: `~/.google-services-mcps/policy.json`. On Windows, `C:\Users\<you>\.google-services-mcps\policy.json`. The suite never creates this file. You write it.

**Shape.** Two fields are allowed at the top level, and the rule fields are `match` and `action`. Any other field is an error.

```json
{
  "confirmation": "every-change",
  "rules": [
    { "match": "mcp__plugin_gmail_gmail__*_delete", "action": "deny" }
  ]
}
```

- `confirmation` is optional. It is one of `every-change`, `destructive-only` or `off`. See section 4 for when it is used.
- `action` is `allow`, `ask` or `deny`.

**Matching.** A rule is checked against the tool name and against the method id. The method id is shown in the approval text.

- A plain `match` is a glob. `*` matches any run of characters. `?` matches one character. Everything else is literal, and the whole name must match. For example, `mcp__plugin_gmail_gmail__*_delete` matches `mcp__plugin_gmail_gmail__gmail_users_messages_delete`.
- A `match` that starts with `re:` is a JavaScript regular expression. It is not anchored unless you anchor it with `^` or `$`.

**Method ids.** For a per-method tool, the method id is in `plugins/<id>/tool-map.json`, in the `methodId` field. For a gateway method, use `npx google-services-mcps methods <api> <version> --search <text>`. Method ids look like `gmail.users.messages.delete`.

**Order.** The checks run in this order:

1. Any matching `deny` rule: refused. The first one named is shown in the reason.
2. Any matching `ask` rule: asks.
3. Any matching `allow` rule: runs without asking, even where the default would ask.
4. Otherwise the default for the safety class and the mode.

**Reloading.** The hook reads the file on every call. The server reloads it when the file changes. You do not need to restart.

**A broken file.** If the file is not valid JSON, or a field is wrong, the suite asks before every change. It names the error:

```
Invalid policy file C:\Users\<you>\.google-services-mcps\policy.json: ...
```

Fix the file. The error names the field.

### Example 1: block all deletes in Gmail

Use one `deny` rule. It matches the tool name `..._delete` and the method id `gmail.users.messages.batchDelete`:

```json
{
  "rules": [
    { "match": "re:[_.](batch_?)?[dD]elete$", "action": "deny" }
  ]
}
```

With this rule:

- `gmail_users_messages_delete`, `gmail_users_messages_batch_delete` and `gmail_users_drafts_delete` are refused.
- `gmail_users_messages_trash` is not a delete. It still asks.
- A delete sent through `api_call` is refused too.
- Reads are not affected.

The hook shows the refusal to Claude as the reason, with the line `Why: Denied by policy rule "re:[_.](batch_?)?[dD]elete$".`. If a call reaches the server anyway, the server returns `Denied by policy rule "re:[_.](batch_?)?[dD]elete$". Nothing was changed.`

**Checked:** the rule was run through the suite's decision code (`dist/core/policy.js`) with the tool names from `plugins/gmail/tool-map.json`. It was not run inside Claude Code.

### Example 2: always ask before any Google Ads change

Use `ask` rules on the Ads mutate tools. An `ask` rule asks even when the confirmation mode is `off`:

```json
{
  "rules": [
    { "match": "mcp__plugin_gads_gads__*_mutate", "action": "ask" },
    { "match": "googleads.customers.*.mutate", "action": "ask" }
  ]
}
```

- The first rule covers the curated `ads_mutate` tool and the per-method mutate tools.
- The second rule covers a mutate sent through `api_call`, by method id.
- Reads that are not mutate calls are not matched, and they keep their normal behaviour.

**Limit.** These rules cover mutate calls only. Other Google Ads writes, and the Display & Video 360 and other `create` methods, are not matched. With the mode `off`, they run without asking. To ask before every gads tool, reads included, use one rule with `"match": "mcp__plugin_gads_gads__*"` and `"action": "ask"`.

**Checked:** the rules were run through the decision code. `ads_mutate` and the `api_call` mutate asked. The `admob` list read was allowed. It was not run inside Claude Code.

### Example 3: allow reads in gcloud

**Reads already run without asking.** The suite does not gate reads. You need no rule for reads. A rule with `allow` changes nothing for a read.

If you want the reads named explicitly, match only names that are reads. In `plugins/gcloud/tool-map.json`, every tool whose name ends in `_list`, `_get` or `_search` is a read (checked: 63, 60 and 5 tools). The rule is:

```json
{
  "rules": [
    { "match": "mcp__plugin_gcloud_gcloud__*_list", "action": "allow" },
    { "match": "mcp__plugin_gcloud_gcloud__*_get", "action": "allow" },
    { "match": "mcp__plugin_gcloud_gcloud__*_search", "action": "allow" }
  ]
}
```

**Do not write `mcp__plugin_gcloud_gcloud__*` with `allow`.** That rule would skip the prompt for every gcloud change and delete too. A key deletion, for example, would run without asking.

**Checked:** the three rules were run through the decision code. A gcloud read was allowed. A key create still asked, and a key delete still asked. With the broad rule, the key delete ran without asking. It was not run inside Claude Code.

## 6. Read-only and write profiles

A **profile** decides which Google scopes the login asks for. The token's scopes decide which tools are listed.

| Profile | What it covers | Use it when |
|---|---|---|
| `readonly` (default) | Read tools with read-only scopes: a scope whose name ends in `readonly` or `read-only`, or one that Google documents as view-only under another name (`monitoring.read`, `logging.read`, `devstorage.read_only`, `script.processes`, `script.metrics` since 1.32.1; `userinfo.profile` since 1.35.1). A read tool with no such scope is left out. | You start. Or you only read. |
| `readwrite` | Read, write and destructive tools, with the narrowest scopes that cover them. | You need changes for this product. |
| `full` | Every tool, with the broadest scope listed for each method. | You need every method, for example in an admin setup. Use rarely. |
| `--scopes <urls>` | Exactly the scopes you list. Nothing else is added. | You know the scopes you need. |

**A profile that covers no tool of a product.** Some products have no read-only scope at all: Business Profile (`business.manage`) and Google Ads (`adwords`). A `readonly` login then loads none of their tools. Since 1.32.0, `gsm login`, `gsm scopes` and the chat sign-in (`auth_login`) say so in a `Not covered:` line, before the browser opens, and name the profile that covers them, for example:

```
Not covered: the readonly profile covers none of the 51 tool(s) of gbusiness that need a Google scope (none of them offers a read-only scope). The readwrite profile covers all 51: --profile readwrite (in the chat: auth_login with profile "readwrite"). Its write tools stay hidden until writes are allowed in the plugin settings.
```

The login still runs as asked. With `readwrite`, the write tools stay hidden until **Allow write tools** is on, so a `readwrite` login of these products lists their reads only. The line appears only when none of a product's tools that call Google is covered: for gbusiness with every toolset, and for gads with the `google` and `curated` toolsets (with the `all` toolset a `readonly` login covers a few AdSense and AdMob reads, and none of the Google Ads tools). AI and ML (`gai`) is close: of its tools that call Google, a `readonly` login covers two (`vertex_generate_content` and `vertex_embed_content`), so its page says to sign in with `readwrite` too.

**Gmail.** A product can hold scopes back from a profile. For Gmail:

| Profile | Gmail scopes |
|---|---|
| `readonly` | `gmail.readonly` |
| `readwrite` | `gmail.modify` and `gmail.settings.basic`: search, read, send, drafts, labels, trash, and the filter, vacation, IMAP and POP settings. |
| `full` | `https://mail.google.com/` and `gmail.settings.basic`. Only `full` covers permanent delete (`messages.delete`, `messages.batchDelete`, `threads.delete`). |

No profile asks for `gmail.settings.sharing`. Google allows its methods (delegates, forwarding addresses, send-as create and delete, auto-forwarding) only for a service account with domain-wide delegation. Gmail Postmaster Tools is an optional part: add it with `--with postmaster` (in the chat: `auth_login` with `"with": ["postmaster"]`).

**Optional parts.** Since 1.34.0 four more parts are left out of every profile unless the login names them with `--with` (in the chat, `auth_login` with `"with"`): `keep` (Google Keep, in gtasks; Google offers the Keep API to Workspace accounts only, and a personal account's sign-in that asks for a Keep scope may be refused), `health` and `portability` (the Google Health API and Data Portability, in gcontacts; they brought health scopes, `cloud-platform` and an export scope into a contacts login), and `indexing` (the Indexing API, in gsc). Since 2.1.0 gdrive has two more: `books` (Google Books, 51 tools) and `labels` (the Drive Labels API, 25 tools and 25 gateway methods), which only the `all` toolset carries; without them an `all` `readwrite` login asks for `drive`, `drive.activity` and `drive.apps.readonly` instead of also `books`, `drive.labels`, and with `readonly` for `drive.readonly`, `drive.activity.readonly`, `drive.apps.readonly` and `forms.responses.readonly` instead of also `drive.labels.readonly`. Since 1.35.0 a part can name a scope instead of APIs: `monetary` (gyoutube) adds `yt-analytics-monetary.readonly`, which YouTube Analytics and Reporting need for revenue metrics; their tools load without it. `gsm scopes <group>` lists the parts of a group. Named, a login asks for exactly what it asked for before 1.34.0. An account that already holds their scopes keeps them when you sign in again naming it (`--account`); a login that does not name the account and would drop them saves nothing. In the chat, `auth_login` takes `profile: "full"` too. The login prints a `Held back:` line for each group of tools a profile leaves out, and the chat sign-in repeats them. A token that already holds `https://mail.google.com/` or the Postmaster scopes keeps those tools: the scope check at startup is unchanged.

**Gmail labels and sending.** `gmail_create_label` creates a label from a name (a slash nests it, `Clients/Acme`) and an optional text and background colour from Gmail's label palette, as Google's `create_label` does; `gmail_label` and `gmail_unlabel` then take its name. With `toolset: google`, the Gmail list has 15 tools (matching Google's `send_message`, `reply`, and the core read, draft and label tools, plus `gmail_get_attachment`, `gmail_send_draft`, `gmail_trash`, and `gmail_untrash`): `gmail_create_label` replaces the generated `gmail_users_labels_create`, and `gmail_search` (a message search) stays in the `all` and `curated` toolsets alongside `gmail_update_draft`. The scopes of every login are unchanged.

**Sending Gmail.** `gmail_send` sends a new message and `gmail_reply` answers one in its thread. Both are destructive, like `gmail_send_draft`: they ask twice, and the second prompt shows the exact message (recipients, subject, the thread a reply joins, attachment names and sizes, the size of the message and the start of the text). A declined prompt sends nothing. Both need a `readwrite` login (`gmail.modify`); no new scope is asked for. To review a message first, use `gmail_create_draft` (it takes `reply_to_message_id`, `body_html` and `attachments` too), then `gmail_send_draft`.

**Calendar.** `calendar_suggest_time` finds times when everyone is free: it reads the free/busy periods of the people you name (and yours), and returns free periods and one suggested meeting time per period, inside `working_hours` and on weekdays when you ask. It is a read and never asks. `calendar_respond` answers an invitation (accepted, declined or tentative, with a comment); only your own answer is sent. `calendar_create_event` and `calendar_update_event` take `add_meet` (a Google Meet link), `recurrence` (RRULE lines; a timed recurring event needs `time_zone`) and `reminders`; `calendar_update_event` takes `add_attendees` and `remove_attendees`, which keep the other guests and their answers (`attendees` still replaces the whole list). `calendar_list_events` still starts at the current time when no `time_min` is given; `include_past: true` lists without a lower bound, as Google's own Calendar MCP server does. Since 1.40.0 every Calendar time can be a local time without an offset (`2026-11-02T10:00`), read in `time_zone`, else in the calendar's own time zone, as Google's server reads it; a new `start` alone keeps the event's duration; create and update take `visibility`, `color_id`, `availability` and attachments (links to files); create makes focus time, out of office and working location events (`event_type`); each listed event says its type, organizer, your answer, the guests' answers, Meet link and series; and `calendar_list_calendars` pages beyond 250. With `toolset: google`, since 1.40.1 a `readonly` login asks for `calendar.events.readonly`, `calendar.calendarlist.readonly` and `calendar.events.freebusy` (three of the four scopes in Google's current Calendar MCP setup guide) instead of `calendar.readonly`, and since 1.25.0 a `readwrite` login asks for `calendar.events`, `calendar.calendarlist.readonly` and `calendar.events.freebusy` instead of `calendar`: the guide's fourth scope for write tools plus the same two read scopes, which reach the same events, calendar list and availability. No tool of the list changes a calendar or its sharing, which only `calendar` allows. The `all` toolset still asks for `calendar` (and `calendar.readonly` with `readonly`).

**Drive, Docs and Sheets.** `drive_list_recent` lists your newest files. `drive_read_text` reads Google Docs, Sheets and Slides, text files, and Word, Excel and PowerPoint (docx, xlsx, pptx) and OpenDocument (odt, ods, odp) files up to 20 MB; `include_comments` adds the comment threads. It does not read text out of PDFs or images: Drive has no public call for that. `drive_download` returns a file's bytes as base64 (Google files are exported, to text by default or to the type you name); a file too large for the result limit (`GSM_MAX_RESULT_CHARS`) returns its size and a note instead, and `offset` reads it in parts (see section 12). `drive_create_file` makes a blank Google Doc, Sheet, Slides or folder, or uploads text, base64 bytes or a local file (`local_path`, a full path; files in the folder that holds your Google sign-in data are refused, as for Gmail attachments); with `google_type` and content, Drive converts the content to that Google type. `sheets_get_values` reads a range; `sheets_write_values` writes one, and `value_input` must say how: `data` stores the values as given, `formulas` reads them as if typed, so `=A1+B1` becomes a formula; `sheets_insert_rows` inserts rows or columns. The writes ask first. With `toolset: google`, a `readonly` login asks for `drive.readonly` and a `readwrite` login for `drive`, the one scope that covers every tool of the list.

**Google Cloud.** `logging_entries_list` searches Cloud Logging: give a project (or folders, organizations or log views), and narrow with a Logging query, a severity (that level and above), a resource type (for example `cloud_run_revision` or `cloud_function`) and a time window (`start_time` and `end_time`, or `freshness` such as `6h`). With no time limit at all it searches the last day, as `gcloud logging read` does, and says so. Rows are short by default (`view: full` gives Google's entries). `monitoring_query_promql` runs a PromQL query on Cloud Monitoring metrics: a range query with `start_time`, `end_time` and `step`, or an instant query. `monitoring_dashboards_list` and `monitoring_dashboard_get` read dashboards; `iam_roles_list` and `iam_role_get` read predefined and custom roles. `billing_price_lookup` gives the latest price of a SKU, or finds the SKUs of a service by words and region with their list prices, and with `billing_account` that account's own prices. `gcs_read_text` and `gcs_read_object` read a Cloud Storage object as text or as base64, at most 8 MiB a call and at most what fits the result limit (`GSM_MAX_RESULT_CHARS`); `next_offset` continues. `gcs_write_text` writes text or a local file to an object; it asks first, and it does not replace an existing object unless you pass `overwrite: true`. With `toolset: google`, gcloud lists 59 tools that match Google's Cloud MCP servers; a `readonly` login asks for `cloud-platform.read-only`, `cloud-billing.readonly` and (since 1.32.1, so the Monitoring reads load) `monitoring.read`, and a `readwrite` login for `cloud-platform` and `bigquery`.

**Search Console.** Google has no official MCP server for Search Console, so `toolset: google` on gsc is a small set chosen here: the property, search analytics, URL inspection and sitemap tools, and the two Indexing API tools (nine tools). A `readonly` login with it asks for `webmasters.readonly`, a `readwrite` login for `webmasters`, and since 1.34.0 `indexing` only with `--with indexing` (the Indexing API is an optional part). The Indexing API takes only pages with JobPosting or BroadcastEvent markup. Since 1.41.0 `sc_search_analytics_query` takes typed `filters`, `data_state` (`final`, `all`, `hourly_all`: by default the latest days are missing), the `hour` dimension and `aggregation_type`, as Google's `searchAnalytics.query` does.

**Google Chat.** `chat_search_conversations` finds a conversation id: by a word of its name, by one person (your direct message with them) or by several people (your group chats with exactly them). `chat_list_messages` reads one conversation, newest first, in Markdown, narrowed to a thread or a time window; `chat_search_messages` finds messages by words, sender, mention, unread state, link, attachment and time, across your conversations or in some of them. Each message's text is cut at `max_chars` (2,000 by default) and marked when cut. `chat_list_members` lists who is in a conversation. `chat_send_message` posts a message as you, in Markdown, as a new thread or a reply; sending to other people is destructive (since 1.26.3), so it asks twice, also under `destructive-only`, and the approval shows the conversation's name and the start of the text. `chat_mark_read` (up to 10 conversations a call) and `chat_mark_unread` change your read state; threads cannot be marked, because the Chat API has no public method for a thread's read state. With `toolset: google`, gchat lists these seven and the two notification-setting tools, the nine tools of Google's Chat MCP server; a `readonly` login asks for `chat.spaces.readonly`, `chat.messages.readonly` and `chat.memberships.readonly`, and since 1.25.0 a `readwrite` login for those three, `chat.messages.create` (to send), `chat.users.readstate` and `chat.users.spacesettings`, the six scopes of Google's Chat MCP server; before, it asked for `chat.spaces`, `chat.messages` and `chat.memberships`, which also allow editing and deleting messages, spaces and members, which no tool of the list does (never the Chat app scopes `chat.bot` or `chat.import`, which the `all` toolset still asks for because its generated tools list them).

**Contacts and profile.** `contacts_search_directory` searches your organization's Workspace directory (domain profiles; `sources` adds the domain's shared contacts), and `contacts_search` searches your own contacts; both return names, email addresses, phone numbers and organizations unless `fields` names others, and `contacts_search` sends the empty warm-up search Google asks for first, which refreshes its search cache (a contact added a moment before can still take a moment to appear). As in Google's tools, the agent is told to show the people found and let you confirm the person before a result goes into an email, an invitation or a message. `profile_me` gives your own email, and your name when the sign-in holds `userinfo.profile`. With `toolset: google`, gcontacts lists these three, the tools of Google's People MCP server; a `readonly` login asks for `contacts.readonly` and `directory.readonly`, a `readwrite` login (since 1.25.0) for `contacts.readonly`, `directory.readonly` and `userinfo.email`: `contacts_search` only searches, so it needs no write scope (before 1.25.0 a `readwrite` login asked for `contacts`). Every sign-in adds `userinfo.email`. Since 1.35.1 every profile of a gcontacts sign-in also asks for `userinfo.profile` (Google: "See your personal info"; it counts as view-only, and `readwrite` and `full` prefer it), so `profile_me` shows your name; before, no profile asked for it, as the shorter `userinfo.email` covered `profile_me`. No other product asks for it.

**Google Classroom.** The generated Classroom tools have long names (`classroom_students_list`), so gclassroom has readable tools for the common tasks: `classroom_list_courses` (start here; `role` for courses you teach or take), `classroom_get_course`, `classroom_list_topics`, `classroom_list_coursework` (assignments, questions and materials in one list, published only unless `include_drafts`; `include_submission_overview` adds the submission counts, or a student's own state and grade), `classroom_get_coursework` (up to 50 ids: instructions, materials, assignees, due date), `classroom_get_roster` (teachers and students), `classroom_list_announcements` (text cut at 300 characters) and `classroom_get_announcements` (up to 50 ids, full text), `classroom_list_submissions` (state, late, grade and percentage, student names from the roster, the student's work on request), `classroom_get_rubric` and `classroom_get_guardians` (up to 50 students). Answers carry the Classroom web links: the stream `https://classroom.google.com/c/{course_id}`, the Classwork and People pages, and each item's own link. Dates are UTC unless you give `time_zone`. The writes ask first: `classroom_create_topic`, `classroom_create_announcement` (a draft that students do not see, unless `publish: true` or a `scheduled_time`) and `classroom_create_rubric` (Classroom's rubric rules are checked before the request; Google takes a rubric only for coursework made by the same Cloud project). With `toolset: google`, gclassroom lists these and the generated coursework create, patch and assignee tools, for 15 of the 16 tools of Google's Classroom MCP server (its `search_course_standards` has no public method); a `readonly` login asks for the read-only Classroom scopes, a `readwrite` login for the read-write ones where the list writes (announcements, coursework, materials, topics) and, since 1.25.0, the read-only ones for courses, rosters and guardians, which no tool of the list changes.

**Meet, Tasks and Keep, Apps Script.** Google has no official MCP server for Google Meet, Google Keep, or Apps Script (none was found on 2026-10-29), while Google Tasks has an official server (`tasksmcp.googleapis.com/mcp/v1`). gmeet (11 tools): create and read a meeting space, and read conference records, participants, transcripts and their entries, recordings and smart notes; a `readonly` login asks for `meetings.space.readonly`, a `readwrite` login for `meetings.space.created` and (since 1.33.0, with every toolset, so the reads still reach every meeting the user can see and not only the spaces this app made) `meetings.space.readonly`. gtasks (11): task lists, tasks list, get, add, change, `tasks_complete` (complete/reopen with title preview), delete (asks twice), move, and task list create (matching Google's Tasks MCP tools plus lean move/list-create extras), plus Keep notes list and get (read only); `readonly` asks for `tasks.readonly`, `readwrite` for `tasks`; Keep is an optional part since 1.34.0, so only with `--with keep` does `readonly` add `keep.readonly` and `readwrite` add (since 1.25.0, as the list only reads Keep) `keep.readonly`. gapps (10): a script project, its files (`appsscript_get_content` with `file_name`, `include_source=false` and `offset`/`max_chars` paging), replacing the files, saving a version, listing saved versions (`appsscript_projects_versions_list`), listing and creating deployments, updating an existing deployment to another version (`appsscript_projects_deployments_update`, which keeps its id and web-app URL), recent runs, and running a function (`appsscript_scripts_run`, destructive, so it asks twice; the script can do whatever its own scopes allow; its optional preview-only `previewProjectId` shows the entry point and last-modified time in the approval, and `devMode=true` runs the most recently saved version rather than the version deployed); `readonly` asks for `script.projects.readonly`, `script.deployments.readonly` and (since 1.32.1, so recent runs load) `script.processes`, `readwrite` for `script.projects`, `script.deployments`, `script.processes` and `userinfo.email`.

**Google Ads.** `ads_search` runs one page of GAQL (at most 500 rows, and at most what fits the result limit); `next_page_token`, passed back as `page_token`, reads the next page. Google Ads has no row offset, so rows left out of a page are reached by narrowing the query. Give the query as text, or as parts, as Google's own Google Ads MCP server takes them: `fields` (such as `campaign.name` and `metrics.clicks`), `resource` (the FROM resource, such as `campaign`), `conditions` (joined with AND), `orderings` (such as `metrics.clicks DESC`) and `limit`. The tool writes the SELECT, adds `PARAMETERS omit_unselected_resource_names=true` as Google's server does, and returns it with the rows. Field and resource names must be plain GAQL names, and a condition may not hold a clause word (SELECT, FROM, WHERE, ORDER, LIMIT, PARAMETERS) or a semicolon outside a quoted value, so the parts cannot change the shape of the query; these are checked before anything is sent. `ads_resource_metadata` lists the fields a resource can select, filter by and sort by (its own attributes, and the metrics, segments and other resources' fields that go with it), so the agent picks valid fields first. With `toolset: google`, gads lists the four reads (`ads_list_customers`, `ads_search`, `ads_resource_metadata`, `ads_search_stream`) plus the two narrow mutation wrappers `ads_create_label` and `ads_create_text_asset` (defaulting `validate_only: true`, gated by `allow_writes`); `ads_mutate` stays in the `all` and `curated` toolsets. Google Ads has no read-only scope, so a `readonly` login covers none of them (as with the `all` toolset); sign in with `readwrite` to get `adwords`.

**Google Analytics.** `ga_run_report` runs a report for a property: `metrics` by `dimensions` over `date_ranges` (`YYYY-MM-DD`, `today`, `yesterday` or `NdaysAgo`), with filters and orders in the Data API's own JSON form, `limit` (100 by default; Google's own default is 10,000, and more rows cost more quota tokens) and `offset`. Each row comes back as an object keyed by the dimension and metric names, with `row_count`, and `next_offset` when Google has more rows; values stay as Google sends them (strings). Rows that do not fit the result limit are left out at the end, and `next_offset` then starts at the first row not shown. `return_property_quota: true` adds the property's quota. With `conversion_spec` it runs the conversions report (Data API v1alpha, which only some properties have). `ga_run_realtime_report` reads the last 30 minutes (no date ranges, no offset). `ga_run_funnel_report` runs a funnel (Data API v1alpha): give the steps as event names (`page_view`, `add_to_cart`, `purchase`) or as filter expressions, with an optional breakdown, next action and trended view; it returns the funnel table and the funnel visualization. `ga_annotations_list` lists a property's annotations and `ga_annotation_create`, `ga_custom_dimension_create`, and `ga_key_event_create` add annotations, custom dimensions, and key events (each asks first, and the approval shows the exact payload). The reports are reads, as Google's server marks them. With `toolset: google`, ganalytics lists these eight and the generated account summaries, property details, Google Ads links, and key-events list tools (12 tools matching all 13 tools of Google's Analytics MCP server README, as `ga_run_report` covers both `run_report` and `run_conversions_report`); a `readonly` login asks for `analytics.readonly`, a `readwrite` login adds `analytics.edit`.

**Merchant Center.** With `toolset: google`, gmerchant lists the 13 generated tools that match the 13 tools of Google's Merchant API MCP server (alpha): accounts, account issues, programs, automatic improvements, products list and get, aggregate product statuses, report search, data sources list, get, create and fetch, and the latest file upload. The service account key's scopes are fixed (`content` for Merchant Center), so the toolset changes no scope. `merch_accts_data_sources_create` asks first. Google says a data source fetch (`merchantap_accts_sources_fetch`) triggers processing, so since 1.24.2 it is a write here and asks first too.

**Firebase.** `firestore_get_document` reads one Firestore document by its path (`users/alice`), `firestore_list_documents` lists a collection a page at a time (`users`, or a subcollection such as `users/alice/orders`), and `firestore_query_collection` finds documents by field conditions joined with AND (`EQUAL`, `LESS_THAN`, `IN`, `ARRAY_CONTAINS` and the others Firestore has, plus `IS_NULL` and `IS_NAN`), with an order, a `limit` (10 by default, as in Google's Firebase MCP server) and an `offset`; `next_offset`, on a full page, reads on (Firestore bills skipped documents as reads). Fields come back as plain JSON: integers as numbers (as strings when they are too large to be exact), timestamps and references as text, a geo point as `{latitude, longitude}`; `raw_values: true` gives Firestore's typed values. Filter values are plain JSON too; for a timestamp give `{"timestampValue": "2026-10-30T00:00:00Z"}`. `database` picks a database other than `(default)`. `remoteconfig_get_template` reads the project's Remote Config template (the active one, or a `version_number`). `auth_get_users` reads Firebase Authentication users by uid, email or phone number, or a page of users (`limit`, 100 by default as in Google's server, at most 500; `offset` and `next_offset` page on); it never returns password hashes or salts. `firebase_get_sdk_config` reads an app's SDK configuration (an app id, or a `platform` to take the first app of it): the text of `google-services.json` or `GoogleService-Info.plist`, decoded from the base64 the API sends, or, for a web app, the configuration object Google returns. All six are reads and match tools of Google's Firebase MCP server. With `toolset: google`, gfirebase lists them with the generated tools that match Google's other Firebase tools that call an API: projects and apps, project and app creation, security rules, App Hosting backends, Crashlytics, Data Connect and Cloud Messaging, plus `firebase_operations_get` and `firebaser_projects_releases_get` (neither has a Google equivalent; their notes say so); 38 tools. Google's tools that drive the local Firebase CLI (init, deploy, the emulators) are not copied. A `readonly` login with it asks for `firebase.readonly`, which covers the project, app and rules reads only (Firestore, Remote Config, Authentication, Crashlytics and Data Connect publish no read-only scope); a `readwrite` login asks for `cloud-platform`, as with the `all` toolset. The rules test and the Data Connect query, query generation and schema generation tools are POST calls that Google marks read-only, and since 1.24.2 they are reads here too, so they do not ask.

**Vertex AI.** `vertex_generate_content` sends a prompt (or a conversation as Vertex `contents`, plus optional `model_armor_config`) to a Gemini or other Vertex AI model and returns the text, why it stopped, any function calls and the token usage (`raw: true` gives Google's whole response). An image the model makes is not dropped: `images` lists each one with its type and size, and the bytes of the one at `image_index` come back as `image` in parts (`data_base64`, `offset`, `next_offset`), so a large image is read in as many calls as it needs. `vertex_count_tokens` counts a prompt's tokens before you send it (accepting `prompt`, `contents`, and/or `instances`), and `vertex_embed_content` turns text or multimodal content into an embedding vector (`task_type`, `output_dimensionality`, `document_ocr`, `audio_track_extraction`); a vector longer than the result limit comes in parts with `next_offset` and `values_omitted`, and no value is cut (live REST acceptance of `modelArmorConfig`, `instances`, `documentOcr`, and `audioTrackExtraction` is UNVERIFIED). Each takes the project, the model (`gemini-2.5-flash`, `publishers/<publisher>/models/<id>`, `endpoints/<id>` for a deployed model, or the full resource name `projects/<p>/locations/<l>/publishers/google/models/<id>`) and the region (`global` by default; a region such as `us-central1` uses that region's host, and the multi-regions `us` and `eu` their `aiplatform.<r>.rep.googleapis.com` host). They match Google's Agent Platform MCP server's `generate_content`, `count_tokens` and `embed_content`, and they are reads, as Google marks them: they do not ask, though Google bills them per token. With `toolset: google`, gai lists these three and the generated Discovery Engine search, answer and engine list tools (Google's Agent Search tools); all six are reads. Google's other 53 Agent Platform tools have no tool here. A `readonly` login with it asks for `cloud-platform.read-only`, a `readwrite` login for `cloud-platform`.

**Maps routes and weather.** `maps_compute_routes` computes a route between an origin and a destination (an address, `{latitude, longitude}` or `{place_id}`), with up to 25 stops (`pass_through_intermediates` makes them via points), for `DRIVE`, `BICYCLE`, `WALK`, `TWO_WHEELER` or `TRANSIT`, with a traffic preference, a departure or arrival time, alternatives, and the polyline on request. It returns the distance in meters and the durations in seconds (with and without traffic) and the display text; Google requires a response field mask, and the tool always sends one: a short summary, or the fields you name in `field_mask` (no wildcard). `maps_lookup_weather` gives the current conditions at a latitude and longitude, or an hourly forecast (`hours`, up to 240) or a daily one (`days`, up to 10), in metric or imperial units. Both are reads and match Google's Maps Grounding Lite tools `compute_routes` and `lookup_weather`. They use the gmaps API key (`setup-apikey`), sent in the `X-Goog-Api-Key` header, never in a URL; the key is removed from every answer and error. Enable the Routes API and the Weather API for the key's project. With `toolset: google`, gmaps lists these two, `places_places_search_text` and `places_places_get` (Google's `search_places`; its `resolve_names` and `resolve_maps_urls` are a REST surface whose Discovery document is not public and whose only documented authorization is the OAuth scope `maps-platform.mapstools`, so they have no tool here).

**Search tools and Workspace administration.** With `toolset: google`, gsearch lists Google's three Developer Knowledge MCP tools (`developerk_docs_search_doc_chunks`, `developerk_documents_batch_get`, `developerk_v1_answer_query`: search Google's developer documentation, read whole documents, and get a grounded answer) and a small set chosen here for the APIs no official server covers: `psi_run` (PageSpeed Insights: the scores, the field data from real visitors, the lab metrics and the worst opportunities, with Google's whole report on request), the Chrome UX Report, Knowledge Graph search, Fact Check claims search and Web Risk URL search (8 tools, all with the API key). Every one of them is a read, so none asks; the answer tool is a POST Google marks read-only, counted as a read since 1.24.2. gsearch's gateway reaches all 15 APIs, so its `curated` toolset (hand-written and gateway tools) covers the same surface. Google has no official MCP server for Workspace administration, so gadmin's `google` toolset is a small set chosen here (10 tools): users list and get, groups and their members, org units, domains, audit activity (Reports API) and alerts (Alert Center), and two writes, suspend or restore a user and add a group member, which ask first; no delete is in it. `setup-admin --toolset google` delegates the read-only Directory and audit scopes for `readonly`; for `readwrite`, since 1.25.0, `admin.directory.user` (to suspend), `admin.directory.group.member` (to add a member), the read-only group, org unit and domain scopes, the audit scope and `apps.alerts` (before, the write scopes of groups, org units and domains, which no tool of the list needs).

**Google Play and Android Management.** gplay has nine tools that match Google's Android Device Management MCP server: `androidmgmt_list_enterprises` (give the project id of the service account's project), `androidmgmt_get_enterprise`, `androidmgmt_get_application` (an app by package name), `androidmgmt_list_devices` and `androidmgmt_get_device`, `androidmgmt_list_policies` and `androidmgmt_get_policy`, `androidmgmt_list_web_apps` and `androidmgmt_get_web_app`. Give an enterprise as its id or `enterprises/<id>`, and a device, policy or web app as its id with the enterprise, or as its full name. All are reads, with the service account key; Google answers only for enterprises the key's project manages. `androidpub_upload_bundle` is the one Play upload the per-method tools leave out (they skip every media upload): give it a package name, the full path of an `.aab` and a track, and it uploads the bundle into a new or given edit, writes the new version code onto that track as a release (draft by default, `inProgress` with `user_fraction`), and commits the edit only when `commit` is true, which publishes and asks twice. Its approval names the file, its size and SHA-256, the track and the releases it holds. With `toolset: google`, gplay lists the nine and a small Play publishing set chosen here: reviews list and reply, a track's releases, an edit's tracks, a subscription purchase, the subscription products and an order (16 tools). The key's scopes are fixed, so the toolset changes no scope.

**Tag Manager, YouTube, Business Profile.** Google has no official MCP server for these products (none was found on 2026-10-29), so `toolset: google` on them is a small set chosen here, of existing tools. gtm (13): accounts, containers and workspaces; tags, triggers and variables (list and get); the live version and the version headers; saving a workspace as a version and publishing a version (destructive since 1.26.3, so they ask twice: Google deletes the saved workspace, and a published version goes live). `readonly` asks for `tagmanager.readonly`; `readwrite` (since 1.25.0) for `tagmanager.readonly`, `tagmanager.edit.containerversions` and `tagmanager.publish`: the list reads containers but does not edit them, so it no longer asks for `tagmanager.edit.containers`. gyoutube (10): search, channels, videos, playlists, playlist items, comment threads, caption tracks, YouTube Analytics reports, a video update (destructive since 1.26.3, so it asks twice: Google deletes a value the request leaves out) and a comment reply (a write). `readonly` asks for `youtube.readonly`, which does not cover comment threads or captions (Google lists only `youtube.force-ssl` for them); `readwrite` for `youtube` and `youtube.force-ssl`. gbusiness (8): accounts, locations list and get, daily metrics (one or several), search keyword impressions, verifications, and a location update (a write; the change is public); in `all`, it also includes the two Business Information `v1alpha` edit-status GETs and four curated v4 reads (`mbreviews_list`, `mbreviews_get`, `mblocalposts_list`, `mblocalposts_get`). Google's Business Profile Discovery documents list no OAuth scope; since 1.24.1 gbusiness declares Google's documented scope, `business.manage`, for every one of its tools (in all toolsets), so a `readwrite` login asks for it. It has no read-only form, so a `readonly` login covers no gbusiness tool, reads included: sign in with `readwrite` to use them. Before a business login holds `business.manage`, gbusiness lists only `health`, the sign-in tools and `api_methods`.

**Two switches for a change.** A write or delete needs both of these:

1. A token with the write scope. Log in again with `--profile readwrite`.
2. **Allow write tools** on (`GSM_ALLOW_WRITES=true`).

**To compare profiles** for a group, run this (**checked**):

```
npx google-services-mcps scopes workspace-user --servers gmail
```

It prints how many tools each profile covers, and the scopes it asks for.

**To switch to readwrite** for Gmail:

```
npx google-services-mcps login workspace-user --profile readwrite --servers gmail
```

A login merges with the scopes the same account already holds for its group, so logging in for one product keeps the others. Name the account with `--account <email>` (in the chat: `auth_login` with `account`): only that account's stored scopes are merged, and only the ones a server of the group uses. Without `--account`, nothing is merged, and a login that would take scopes away from an account already signed in saves nothing and says how to retry. Use `--replace` to drop the stored scopes and keep only what this login requests. A merge can leave write scopes from an earlier readwrite login in place: when you want a readonly token again, log in with `--replace`. Then restart the server: `/mcp` in Claude Code, or restart the agent.

## 7. The gateway workflow

Products with gateway APIs have three gateway tools. They reach those APIs, for methods that do not have a tool of their own. The workflow is always the same:

1. **Search** for a method with `api_search`.
2. **Describe** it with `api_describe`. This shows its HTTP verb, path, safety class, scopes, parameters and body fields.
3. **Call** it with `api_call`. The call checks the token's scopes first.

`api_call` takes the same safety rules as any other tool. A read runs without a prompt. A write or a delete asks, as described in section 3.

`api_describe` and `api_call` read the method's Discovery document from Google once and keep it for seven days (`discovery-cache` in the token folder). Google serves many documents only on the API's own host, so when its directory path answers 404 the gateway reads the document there (since 1.36.1; before, those methods could not be described or called).

### Worked example: list Google Analytics account summaries

This uses the `ganalytics` product. Its gateway API `analyticsadmin` (version `v1alpha`) has the method `analyticsadmin.accountSummaries.list`. It is a read. It needs a read-only Analytics scope (`analytics.readonly` or `analytics.edit`).

**Step 1: search.** Claude calls `mcp__plugin_ganalytics_ganalytics__api_search` with:

```json
{ "query": "accountSummaries", "api": "analyticsadmin", "limit": 5 }
```

**Step 2: describe.** Claude calls `mcp__plugin_ganalytics_ganalytics__api_describe` with:

```json
{ "method": "analyticsadmin.accountSummaries.list" }
```

**Step 3: call.** Claude calls `mcp__plugin_ganalytics_ganalytics__api_call` with:

```json
{ "method": "analyticsadmin.accountSummaries.list" }
```

This method has no path parameters, so the call needs no more fields. For a method with path values, the call needs `pathParams`. For a list method with optional query values, the call can add `query`, such as `{"pageSize": 10}`, if `api_describe` lists it as a parameter.

**Checked:** the method id, its verb (`GET`), its path (`v1alpha/accountSummaries`), its kind (read) and its scopes come from `plugins/ganalytics/catalog.json` and `npx google-services-mcps methods`. The three tool calls were not run inside Claude Code.

**Errors from the gateway** (from `src/core/gateway.ts`):

- `"<name>" is not a query parameter of this method. Allowed: ...` means the `query` field has a name the method does not declare. Use one of the allowed names.
- `<method> is a GET method, so it takes no body.` means you sent a `body` to a GET.
- `<method> takes no request body.` means you sent a `body` to a method that has none.

## 8. The audit log

The suite writes one line for each **gated** action to `audit.log` in the token directory. A gated action is a write, a delete or a send.

**Reads are not logged.** The gate skips reads before it writes anything.

**Fields** (from `src/core/approval.ts`):

| Field | Meaning |
|---|---|
| `time` | When the line was written, in ISO format |
| `tool` | The tool name |
| `methodId` | The method id, when there is one |
| `risk` | `modify` (a write) or `destructive` |
| `decision` | `allow`, `ask` or `deny`, from the policy and the mode |
| `outcome` | What happened. See the list below. |
| `argsSha256` | The first 16 hex characters of a SHA-256 hash of the arguments. The values are never written. |

**Outcomes:**

| Outcome | Meaning |
|---|---|
| `allowed` | The policy or mode allowed the call. It ran. |
| `hook` | The hook asked, and Claude Code's prompt was answered yes. The change ran. |
| `approved` | The second approval form was accepted. The action ran. |
| `declined` | The second approval form was declined. Nothing changed. |
| `denied` | A deny rule matched, or writes are off. Nothing changed. |
| `unavailable` | The client cannot ask, so the action did not run. |

**Example layout.** This line shows the fields. It is not a real record:

```json
{"time":"2026-10-15T09:30:00.000Z","tool":"mcp__plugin_gmail_gmail__gmail_users_messages_trash","methodId":"gmail.users.messages.trash","risk":"destructive","decision":"ask","outcome":"approved","argsSha256":"0123456789abcdef"}
```

**Notes:**

- A call you decline in Claude Code's prompt (step 1 in section 3) never reaches the server. So it writes no line. **UNVERIFIED** in a live session.
- A line is written only when the log can be written. A write failure is reported on stderr. It does not block the action.
- The log is plain text. It is not tamper-evident.

## 9. The approval step when Claude Code is not the client

Only Claude Code shows the hook's prompt. For other clients, the server asks through MCP elicitation. A client that cannot elicit gets an error, and the action does not run. Codex, OpenCode and Antigravity are in this group. **UNVERIFIED** in a live session for each of them.

## 10. Common errors

The messages below are the exact text from the code. The fix is what to do next. The suite retries rate-limit and unavailable responses up to 3 attempts in total, with backoff; after that the error reaches Claude.

| Message (or the start of it) | Meaning | What to do |
|---|---|---|
| `Writes are turned off for this server (GSM_ALLOW_WRITES is not "true"), so <tool> was not run.` | **Allow write tools** is off. | Turn it on in the plugin options. Restart the server. |
| The approval prompt shows, you approve, and the call still fails with the line above | Dynamic tools are listed while writes are off, and the server refuses the write. | Turn on **Allow write tools** if you need the change. Otherwise decline the prompt. |
| `Denied by policy rule "<match>". Nothing was changed.` | A `deny` rule matched. The hook shows the same reason as a `Why:` line. | Change or remove the rule in `policy.json`, if you meant to allow the call. |
| `Invalid policy file <path>: ...` | `policy.json` is not valid. Changes now ask. | Fix the JSON or the field named in the error. |
| `You declined this action. Nothing was changed.` | You declined the second approval. | Nothing to fix. Run the action again if you want it. |
| `This client cannot ask for confirmation, so the action was not run. ...` | The client has no approval step. | Use Claude Code for changes. Turning confirmation off to get past this is not recommended. See [SECURITY.md](SECURITY.md). |
| `Not logged in for "<group>". Run: node <plugin>/bin/gsm.mjs login <group> ...` | No token for the group. | Set up the client, then log in. See [SETUP.md](SETUP.md). |
| `HTTP 403 \| reason=insufficientPermissions \| ... \| The token lacks a scope for this tool. Log in again with a broader profile: ...` | The token does not have the scope for this tool. | Log in again with `--profile readwrite`, and restart the server. For `workspace-admin`, use `npx google-services-mcps setup-admin --profile readwrite`. |
| `HTTP 429 \| ...` or `HTTP 503 \| ...` | Google is throttling the call. The suite retried it, and it still failed. | Wait, then try again. Check the quota in the Cloud console. See [LIMITS-AND-COSTS.md](LIMITS-AND-COSTS.md). |
| A `truncated` object in a result, with `shown`, `omitted` and `how_to_continue` | The result was longer than the result limit (25,000 characters by default), so it was cut at whole items. | Follow `how_to_continue`: page on, use a smaller page size or a filter. See [section 12](#12-large-results-and-paging). The plugin does not set `GSM_MAX_RESULT_CHARS`. |
| `"<name>" is not a query parameter of this method. Allowed: ...` | `api_call` was given a query name the method does not declare. | Use one of the allowed names from `api_describe`. |
| `This plugin could not be identified (no readable plugin.json and no tool map), so asking to be safe.` | The hook cannot find its plugin files. | Reinstall the plugin. Run `npx google-services-mcps doctor --plugin <id>`. |
| `Unknown tool, asking to be safe.` | The tool is not in this plugin's tool map. | Reinstall or update the plugin. Run `npx google-services-mcps doctor --plugin <id>`. |
| `Could not check this action, so asking to be safe. ...` | The hook could not read its tool map or policy. | Read the error after the message. Fix the file it names. |
| `The method of this call is missing, is not known to this plugin, or has no dynamic rule, so asking to be safe.` | `api_call` named a method this plugin does not know. | Search for the method with `api_search`. Use only methods listed for this product. |

## 11. An example conversation

The three requests below show what Claude does, and what you see. This is an illustration. It is not a recorded session.

**Request 1: a read.**

> Show the subjects of my five most recent Gmail messages.

Claude calls `mcp__plugin_gmail_gmail__gmail_search` with `max_results: 5`, which returns each message's sender, subject and date. Reads never ask. You see the subjects. Nothing is changed.

**Request 2: a change, with approval.** This needs **Allow write tools** on, and a `readwrite` login for `gcalendar`.

> Add a 30-minute event called "Review with Anna" next Friday at 10:00 in my calendar.

Claude calls `mcp__plugin_gcalendar_gcalendar__calendar_create_event` with the title, a local start and end time (such as `2026-11-06T10:00` and `2026-11-06T10:30`) and your time zone. This is a write. Claude Code shows its prompt, labelled `[plugin:gcalendar]`. The text shows the arguments Claude sends, such as the start time and the title. You choose **Yes**. The event is created, and `audit.log` gets a line with the outcome `hook`.

If you choose **No**, Claude says that you refused, and no event is created.

**Request 3: a delete, with two approvals.** This needs **Allow write tools** on, and a `full` login for `gmail` (`--profile full`): permanent deletes need the full-mailbox scope `https://mail.google.com/`, which only `full` asks for (section 6); with a `readwrite` login the delete tools are not listed, and moving the mail to Trash with `gmail_trash` is the way. If you added the Gmail rule from section 5, Claude is refused at once.

> Delete all emails from newsletter@example.com that are older than a year.

Claude first searches with `mcp__plugin_gmail_gmail__gmail_search`, which is a read. Then it proposes `mcp__plugin_gmail_gmail__gmail_users_messages_batch_delete`, which is destructive. You see Claude Code's prompt, labelled `[plugin:gmail]`, with the message IDs in the arguments. You choose **Yes**. Then the second form, **Approve this action?**, appears. You accept it. The messages are deleted, and `audit.log` gets a line with the outcome `approved`.

If you decline either step, nothing is deleted. Claude reports that the action did not run.

## 12. Large results and paging

Every tool answers with compact JSON (no indentation), at most 25,000 characters long. That is the result limit. `GSM_MAX_RESULT_CHARS` changes it; the plugin does not set it. 25,000 characters stays under Claude Code's 10,000-token warning for the results we measured (2.7 to 4.9 characters per token for compact JSON), and well under the 50,000 characters at which Claude Code saves a result to a file instead of showing it.

**Paging fields come first.** `nextPageToken`, `next_page_token`, `next_offset`, `next_start_row`, `row_count`, `totalSize`, `resultSizeEstimate` and the other paging and count fields are moved to the front of the answer (and of the `data` object of `api_call`). They are never cut.

**A longer answer is cut at whole items.** The largest list keeps its first items, as many as fit; a long text keeps its start and ends with `[... N more characters cut]`. The answer stays valid JSON and gets a `truncated` object:

```json
{"nextPageToken":"AB12","truncated":{"limit_chars":25000,"shown":208,"omitted":792,"items":"files","how_to_continue":"Only the first 208 of the 1000 items in files fit the result limit (25000 characters). nextPageToken continues after all 1000, so it would skip the other 792: to see them, repeat this call with pageSize=208 and the same page token as this call, then follow the nextPageToken of that answer. ..."},"files":[...]}
```

Google's page token continues after the last item Google sent, not after the last item shown. To see the items that were cut, repeat the call with the page size `how_to_continue` names, and the same page token; then follow the new token.

**Tools that page by offset fit their own rows.** `sc_search_analytics_query` returns `row_count` and `next_start_row`, `ga_run_report` `row_count` and `next_offset`, `firestore_query_collection` and `auth_get_users` `next_offset`, and `bq_query_read` and `bq_job_get` `next_start_index`. When rows are left out to fit the limit, these count only the rows shown, so the next call starts at the first row you have not seen. `drive_read_text` and `gcs_read_text` read a long text in parts the same way (`offset`/`read_offset` and `next_offset`), and size each part with its JSON escapes counted.

**Default page sizes.** Where a default cost quota or filled the limit for nothing, it is smaller since 1.29.0: `gmail_search` and `gmail_search_threads` 10 (was 20; each message or thread found is one more Gmail read), `sc_search_analytics_query` 100 rows (was 1000, Google's default), `ga_run_report` 100 rows (was none, so Google's 10,000), `firestore_query_collection` 10 (was none: every match) and `auth_get_users` 100 (was Google's 500), the last two as in Google's Firebase MCP server. `chat_list_messages` and `chat_list_members` read at most 50 a call, as Google's Chat MCP server does; a larger `page_size` is still accepted, and `next_page_token` gives the rest. A larger page can always be asked for; it is shown as far as it fits. `gmail_get_thread` keeps the newest messages of a long thread whole, and shows older ones without their bodies, or leaves the oldest out, with a `truncated` note.

**Page tokens where they were missing.** `cloud_services_list` (an object with `next_page_token` when there is another page; the plain list otherwise, as before), `cloud_projects_search`, `cloud_apikeys_list`, `bq_dataset_list`, `bq_table_list`, `bq_job_get` and `ads_search` take `page_token` (and `page_size` where Google has one).

**Large files come in parts.** `gmail_get_attachment` and `drive_download` return a file up to about 18,000 bytes in one answer. For a larger file they return its size and a note; pass `offset: 0`, then each `next_offset`, to read it in parts, and join the `data_base64` parts in order. `gcs_read_object` and `gcs_read_text` always read in parts (`read_offset` and `next_offset`).

## 13. The per-method tools

The per-method tools (one per Google API method, such as `drive_comments_list` or `places_places_search_text`) take the method's own parameters, and a few more:

**`fields` on every read (since 1.30.0).** Google's partial response: the fields to return, for example `id,name` or `files(id,name),nextPageToken`. A smaller answer fits the result limit with more items in it. Without it, the method's default fields come back. Writes do not take it: their answer is the resource they wrote, and on every tool the argument would have grown the tool list by 5.7 %.

**Fields Google requires.** Drive's about, approvals, comments and replies methods (17 tools, deletes excepted) return no default fields: Google says the `fields` parameter must be set. Their tools send `fields=*` (every field) when the call gives none. The list is data, `fieldsDefaults` in `config/products.json`, with Google's text as its reason; a test checks that every method whose description says so is in it.

**The Places response field mask.** Places API (New) text search, nearby search and place details fail without a field mask ("If you omit the field mask, the method returns an error"), and the fields asked for set the price. `places_places_search_text`, `places_places_search_nearby` and `places_places_get` take `field_mask` and send it in the `X-Goog-FieldMask` header. The default asks for the id, display name, formatted address, location, types and Google Maps link (and `nextPageToken` for text search), all fields of the cheaper Essentials and Pro SKUs. Ask for ratings, phone numbers, opening hours or the website by name (`places.rating,places.websiteUri`; place details uses the names without `places.`): they are Enterprise fields and cost more. The defaults are data, `fieldMaskDefaults` in `config/products.json`.

**Required parameters (since 1.30.1).** A query parameter whose Google description starts with "Required." (or, in the YouTube Analytics document, says `required: true`) is required in its tool, so a call without it is refused before any request instead of failing at Google: 270 arguments of 224 tools, such as Business Profile's `readMask` and YouTube Analytics' `ids`, `metrics`, `startDate` and `endDate`. Two stay optional because their own text says what happens without them: `people.people.createContact`'s `personFields` ("Defaults to all fields if not set") and `streetviewpublish.photo.update`'s `updateMask` ("If not present, the old Photo metadata is entirely replaced").

**Default page sizes (since 1.30.1).** Where Google's default page is far over the result limit, the tool asks for a smaller page when the call gives no size, and the argument's description says so; a size you give is sent as it is. Admin Reports `activities.list` 25 (Google 1,000), `userUsageReport.get` and `entityUsageReports.get` 10 (1,000), Cloud Search `settings.datasources.list` 25 (1,000), Calendar `events.list` 25 (250), Cloud Storage `objects.list` and `buckets.list` 25 (1,000), YouTube `liveChatMessages.list` 25 (500), Display & Video 360 `bulkListAssignedTargetingOptions` (line items and ad groups) 50 (5,000), Merchant `regionalInventories.list` and `localInventories.list` 50 (25,000). Each is data, `pageSizeDefaults` in `config/products.json`, with Google's default and the reason (the sizes of the items are estimates, not measured live).

**Files: media downloads and binary answers (since 1.31.0).** A method Google marks as a media download takes `alt` and `offset`: with `alt: "media"` it returns the content instead of the metadata (a Keep attachment with `keep_media_download`, which also needs the attachment's `mimeType`; a Cloud Storage object with `storage_objects_get`; a Drive file, a revision, a Chat attachment, a YouTube caption track, a Play APK, a YouTube report; 11 tools). A GET that answers a file (the Solar GeoTIFF, the Air Quality and Pollen heatmap tiles; 9 tools) takes `offset`. The answer is one part of the file that fits the result limit, about 18,000 bytes with the default limit:

```json
{"mime_type":"image/png","size_bytes":40000,"offset":0,"bytes_read":18000,"next_offset":18000,"note":"One part of the content. Call again with offset 18000 ...","data_base64":"iVBORw0KGgo..."}
```

Call again with `offset` set to `next_offset` until there is none, and join the `data_base64` parts in order: the parts are a multiple of 3 bytes, so the joined text is the base64 of the whole file. A text file (`text/*`, JSON, XML, CSV) comes back as `text` instead, cut at a whole character and where its escaped text fits; `next_offset` counts bytes. A media download asks Google for the part only (a `Range` header); a server that sends the whole file anyway still gives one part. Any other answer that is not JSON or text, such as the photo `places_places_photos_get_media` gets when Google redirects to the image, comes back the same way; that tool has no `offset`, so a photo larger than one part says so (ask for a smaller `maxWidthPx`, or `skipHttpRedirect: true` for the photo's link). Before 1.31.0 a file came back as an empty object (OAuth APIs) or as its bytes read as text (API key APIs). `api_call` does the same for the gateway: query `alt: "media"`, and `offset` for the parts; a file's base64 is not passed through the gateway's secret-text patterns, which can match base64 by chance, while a text file is.

**Regional hosts (since 1.31.1).** Some APIs serve a location's resources from that location's own host, and their Discovery document lists those hosts. When a call's path names a location (`projects/p/locations/us-central1/...`) that the document has a host for, the per-method tool or `api_call` sends it there: Speech (`speech.us-central1.rep.googleapis.com`), Discovery Engine `us` (`discoveryengine.us.rep.googleapis.com`), and through the gateway Vertex AI (`us-central1-aiplatform.googleapis.com`), Document AI (`us`, `eu`), Cloud Run and the other APIs whose documents list hosts. Any other call goes to the API's usual host, as before. Where a document lists several hosts for one location, the first is used; only `https` hosts under `googleapis.com` are used, never a pre-production host. A location the document does not list stays on the usual host: Discovery Engine's document lists `us` but not `eu`, so an `eu` data store is still called on `discoveryengine.googleapis.com`. Not checked live.

## Related reading

- [SECURITY.md](SECURITY.md): the controls and their limits.
- [SETUP.md](SETUP.md): logins, the workspace admin and the API key.
- [LIMITS-AND-COSTS.md](LIMITS-AND-COSTS.md): quotas and costs.
