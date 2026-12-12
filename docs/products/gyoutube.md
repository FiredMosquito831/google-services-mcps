# YouTube and Blogger (`gyoutube`)

Install with the simplest command: `npx google-services-mcps install --agent claude --plugin <id>` (see docs/TUTORIAL.md).

YouTube Data API, YouTube Analytics API, YouTube Reporting API and Blogger. It searches and reads videos, channels, playlists and comments, lists caption tracks, handles live chat moderation, and reads or publishes blog posts. It has 132 tools and no gateway. It cannot upload: video, thumbnail and caption uploads are media uploads, which the per-method tools and the gateway both leave out (see Caveats).

## When to install it

- You look up videos, channels or comments, or read video statistics.
- You manage playlists, captions or comments on your channel.
- You need YouTube Analytics or Reporting data for a channel you own.
- You write, publish or edit Blogger posts.
- Wrong choice: heavy search or bulk upload work. The daily quota is small.

## Install and set up

```
claude plugin install gyoutube@google-services-mcps --scope user
node <plugin>/bin/gsm.mjs setup-client <client_secret.json>
node <plugin>/bin/gsm.mjs login business --profile readonly
node <plugin>/bin/gsm.mjs status
```

`<plugin>` is the plugin folder (in this repo, `plugins/gyoutube`).

1. In a Google Cloud project, enable the YouTube Data API v3, and the YouTube Analytics, YouTube Reporting and Blogger APIs if you use them.
2. Set up the OAuth consent screen. Use Internal for a Workspace domain. Create an OAuth client ID of type Desktop app and download the JSON file.
3. Run `setup-client`, then `login business`. Restart the MCP server (`/mcp`) after login.

Start with `--profile readonly`. Insert, update and delete always need user authorization. Changes also need a `readwrite` login and the plugin option `allow_writes`.

A `readonly` login asks for `youtube.readonly`, which Google does not list for comment threads or caption tracks (they need `youtube.force-ssl`), so those reads need a `readwrite` login.

**Revenue metrics: the optional part `monetary` (since 1.35.0).** YouTube Analytics and Reporting return revenue and ad metrics only with `yt-analytics-monetary.readonly` ("View monetary and non-monetary YouTube Analytics reports for your YouTube content"); no profile asked for it before, and none does unless you name the part:

```
node <plugin>/bin/gsm.mjs login business --profile readonly --with monetary
```

In the chat: `auth_login` with `"with": ["monetary"]`. The analytics and reporting tools load either way (`yt-analytics.readonly` covers them); the part adds the scope that lets them return revenue. The login and `gsm scopes` name the part in a `Held back:` line. A token that already holds the scope keeps it when you sign in again naming the account (`--account <email>`).

## What it can do

| Area | Tools | Safety | What it does |
|---|---|---|---|
| Hand-written search & uploads | `youtube_search_videos`, `youtube_get_video`, `youtube_set_thumbnail` (write), `youtube_upload_video` (destructive) | read, write, destructive | Search concisely, read video stats/details, set PNG/JPEG thumbnail (<= 2 MB), or upload a local video with SHA-256 preview & protected-path check (`private` default) |
| Search and read | `youtube_search_list`, `youtube_videos_batch_get_stats`, comment threads and comments list, playlists list | read | Search videos, read video statistics, read comments and playlists |
| Write | `youtube_playlists_insert`, `youtube_playlists_update`, `youtube_comments_insert`, `youtube_comments_update`, `youtube_comment_threads_insert` | write | Create or change playlists, reply to or edit comments |
| | `youtube_comments_mark_as_spam`, and the comment moderation tool | write | Mark a comment as spam or set its moderation status |
| Delete | `youtube_comments_delete`, `youtube_playlists_delete`, captions, channel sections, live broadcasts, live chat messages, bans and moderators | destructive | Remove comments, playlists, captions and other items |
| Blogger | posts, pages and comments: list, get, insert, update, publish, revert | read, write | Read, write and publish blog posts and pages |
| Blogger delete | posts, pages, comments | destructive | Delete blog items |
| YouTube Analytics (8) and Reporting (8) | reports and report jobs | read | Channel analytics and bulk reports |
| Gateway | none | | No gateway tools. All methods are per-method tools. |

The full list is in `docs/capabilities/gyoutube.md`.

Google has no official MCP server for YouTube. With the plugin option `toolset: google`, the server lists a small set chosen here: search, channels, videos, playlists, playlist items, comment threads, caption tracks, YouTube Analytics reports, a video update and a comment reply, plus `health` and the sign-in tools. Blogger stays in the `all` toolset.

## Example requests

- "Show the top 10 comments on my last video." Claude runs a comment threads read. No prompt under a `readwrite` login; a `readonly` login cannot read comment threads (see the login note above), and the `Not covered:` line says so.
- "Find videos about home solar from the last month." Claude runs `youtube_search_list`. No prompt. Search is limited to 100 calls per day.
- "Publish my draft blog post Spring recap." Claude runs the Blogger publish tool. It asks first, and the post goes live.
- "Mark the spam comment as spam." Claude runs `youtube_comments_mark_as_spam`. It asks first.
- "Delete that comment." Claude runs `youtube_comments_delete`. It asks twice.

## Safety

- Reads never ask. Writes ask first. Deletes ask twice, and since 1.26.3 so do a video update (Google deletes a value the request leaves out) and a live broadcast transition (it can start or end the broadcast).
- Blogger publish makes a post public.
- Abuse report submissions are write calls. Check the report before you approve it.
- The `confirmation` option defaults to `every-change`. Change it with `printf '%s' '{"confirmation":"destructive-only"}' | claude plugin configure gyoutube@google-services-mcps --values-stdin` (JSON on stdin), or `/plugin configure gyoutube@google-services-mcps` in Claude Code.

## Costs and limits

The fee is UNVERIFIED. The default is 10,000 units per day for all endpoints, except search.list and videos.insert, which each have their own daily bucket of 100 calls ("The search.list and videos.insert methods have their own quota buckets", "Each of these methods has a default daily limit of 100 per day", "The quota cost is 1 per call" — https://developers.google.com/youtube/v3/determine_quota_cost, checked 2026-11-01). videos.update, comments.insert and captions.list cost 50 units each, liveChatMessages.list 5. More quota needs a compliance audit first. See `docs/LIMITS-AND-COSTS.md` and `docs/limits/ads-business-youtube-play.md`, section 6.

## Caveats

- Caption tracks (`captions.insert`, `captions.update`, `captions.download`), `channelBanners.insert`, `watermarks.set` and playlist image uploads remain unexposed (use YouTube Studio); use `youtube_upload_video` and `youtube_set_thumbnail` for video and thumbnail uploads with local-path safety checks. `youtube_captions_list` lists the tracks and their metadata; it does not return the caption text.
- The error code for the daily cap is UNVERIFIED, and a `quotaExceeded` 403 is the daily cap, not a burst limit: retrying it the same day cannot succeed.
- Report jobs expire after 60 days. Download each report once and keep it.
- The daily download limits for Reporting are UNVERIFIED.
