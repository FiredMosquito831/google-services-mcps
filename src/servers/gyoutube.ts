/**
 * Curated YouTube Data v3 tools of the gyoutube server.
 *
 *   youtube_search_videos  read         youtube.search.list shaped concisely without thumbnail/raw snippet bloat.
 *   youtube_get_video      read         youtube.videos.list with snippet, contentDetails, statistics and status.
 *   youtube_upload_video   destructive  youtube.videos.insert multipart upload with checkLocalFile guard & SHA-256 preview.
 *   youtube_set_thumbnail  write        youtube.thumbnails.set PNG/JPEG upload <= 2MB with checkLocalFile guard & preview.
 *
 * Auth: OAuth user token from `gsm login business`.
 */
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { z } from 'zod';
import type { RuntimeConfig } from '../core/config.js';
import { getAuthClient, googleScopes } from '../core/auth.js';
import { fitItems } from '../core/result-shape.js';
import { defineTool, type PreparedAction, type ToolDef } from '../core/tools.js';
import { makeCloudCall } from './cloud-http.js';
import { checkLocalFile, mimeTypeOf, protectedPaths, sha256Of } from './local-files.js';

const YT = 'https://youtube.googleapis.com/youtube/v3';
const YT_UPLOAD = 'https://youtube.googleapis.com/upload/youtube/v3';
const YT_READ_SCOPES = googleScopes('youtube.readonly', 'youtube', 'youtube.force-ssl', 'youtubepartner');
const YT_UPLOAD_SCOPES = googleScopes('youtube.upload', 'youtube', 'youtube.force-ssl', 'youtubepartner');
export const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;

interface VideoUploadPlan extends PreparedAction {
  localPath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  notifySubscribers: boolean;
  metadata: {
    snippet: {
      title: string;
      description?: string;
      tags?: string[];
      categoryId?: string;
    };
    status: {
      privacyStatus: 'private' | 'unlisted' | 'public';
      selfDeclaredMadeForKids?: boolean;
    };
  };
}

interface ThumbnailPlan extends PreparedAction {
  videoId: string;
  localPath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

function multipartVideoStream(metadata: VideoUploadPlan['metadata'], filePath: string, mimeType: string, boundary: string): Readable {
  return Readable.from(
    (async function* () {
      yield Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
          `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        'utf8',
      );
      for await (const chunk of createReadStream(filePath)) yield chunk;
      yield Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    })(),
  );
}

export async function buildTools(cfg: RuntimeConfig): Promise<ToolDef[]> {
  const ytCall = makeCloudCall(() => getAuthClient('business', cfg));

  async function buildVideoUploadPlan(args: {
    video_path: string;
    title: string;
    description?: string;
    privacy_status?: 'private' | 'unlisted' | 'public';
    tags?: string[];
    category_id?: string;
    notify_subscribers?: boolean;
    made_for_kids?: boolean;
  }): Promise<VideoUploadPlan> {
    const file = checkLocalFile(args.video_path, protectedPaths(cfg), 'Video');
    const sha256 = await sha256Of(file.path);
    const mimeType = mimeTypeOf(file.path);
    const privacyStatus = args.privacy_status ?? 'private';
    const notifySubscribers = args.notify_subscribers ?? true;
    const metadata: VideoUploadPlan['metadata'] = {
      snippet: {
        title: args.title.trim(),
        ...(args.description !== undefined ? { description: args.description } : {}),
        ...(args.tags?.length ? { tags: args.tags } : {}),
        ...(args.category_id ? { categoryId: args.category_id } : {}),
      },
      status: {
        privacyStatus,
        ...(args.made_for_kids !== undefined ? { selfDeclaredMadeForKids: args.made_for_kids } : {}),
      },
    };
    return {
      localPath: file.path,
      mimeType,
      sizeBytes: file.size,
      sha256,
      notifySubscribers,
      metadata,
      preview: {
        video_path: file.path,
        mime_type: mimeType,
        size_bytes: file.size,
        sha256,
        title: metadata.snippet.title,
        privacy_status: privacyStatus,
        notify_subscribers: notifySubscribers,
        effect: privacyStatus === 'public' ? 'Uploads and publishes a public YouTube video to your channel.' : `Uploads a ${privacyStatus} YouTube video to your channel.`,
      },
    };
  }

  async function buildThumbnailPlan(args: { video_id: string; image_path: string }): Promise<ThumbnailPlan> {
    const file = checkLocalFile(args.image_path, protectedPaths(cfg), 'Thumbnail');
    const mimeType = mimeTypeOf(file.path);
    if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') {
      throw new Error(`Thumbnail "${args.image_path}" must be a PNG or JPEG image (detected ${mimeType}).`);
    }
    if (file.size > THUMBNAIL_MAX_BYTES) {
      throw new Error(`Thumbnail "${args.image_path}" is ${file.size} bytes, exceeding YouTube's ${THUMBNAIL_MAX_BYTES}-byte limit.`);
    }
    const sha256 = await sha256Of(file.path);
    return {
      videoId: args.video_id,
      localPath: file.path,
      mimeType,
      sizeBytes: file.size,
      sha256,
      preview: {
        video_id: args.video_id,
        image_path: file.path,
        mime_type: mimeType,
        size_bytes: file.size,
        sha256,
      },
    };
  }

  return [
    defineTool({
      name: 'youtube_search_videos',
      title: 'Search YouTube videos',
      description:
        'Search YouTube videos, channels or playlists concisely via search.list: returns clean IDs, titles, channel titles, published dates and URLs without raw thumbnail bloat. Note: YouTube search.list uses its separate 100-calls/day bucket.',
      kind: 'read',
      methodId: 'youtube.search.list',
      scopes: YT_READ_SCOPES,
      inputSchema: {
        query: z.string().min(1).describe('Search query terms.'),
        type: z.enum(['video', 'channel', 'playlist']).optional().describe('Resource kind (default video).'),
        channel_id: z.string().min(1).optional().describe('Restrict search to one YouTube channel ID.'),
        order: z.enum(['relevance', 'date', 'viewCount', 'rating', 'title']).optional().describe('Sort order (default relevance).'),
        published_after: z.string().optional().describe('RFC 3339 lower bound, e.g. 2026-01-01T00:00:00Z.'),
        max_results: z.number().int().min(1).max(50).optional().describe('Maximum results per page (1-50; default 10).'),
        page_token: z.string().optional().describe('next_page_token from previous answer.'),
      },
      async handler({ query, type, channel_id, order, published_after, max_results, page_token }) {
        const res = await ytCall<{
          pageInfo?: { totalResults?: number };
          nextPageToken?: string;
          items?: Array<{
            id?: { kind?: string; videoId?: string; channelId?: string; playlistId?: string };
            snippet?: { title?: string; description?: string; channelId?: string; channelTitle?: string; publishedAt?: string };
          }>;
        }>({
          url: `${YT}/search`,
          query: {
            part: 'snippet',
            q: query,
            type: type ?? 'video',
            channelId: channel_id,
            order,
            publishedAfter: published_after,
            maxResults: max_results ?? 10,
            pageToken: page_token,
          },
        });
        const results = (res.data.items ?? []).map((item) => {
          const videoId = item.id?.videoId;
          const channelId = item.id?.channelId ?? item.snippet?.channelId;
          const playlistId = item.id?.playlistId;
          return {
            ...(videoId ? { video_id: videoId, url: `https://www.youtube.com/watch?v=${videoId}` } : {}),
            ...(playlistId ? { playlist_id: playlistId, url: `https://www.youtube.com/playlist?list=${playlistId}` } : {}),
            channel_id: channelId,
            channel_title: item.snippet?.channelTitle,
            title: item.snippet?.title,
            published_at: item.snippet?.publishedAt,
            description: item.snippet?.description,
          };
        });
        return fitItems(
          {
            query,
            total_results: res.data.pageInfo?.totalResults,
            results,
            ...(res.data.nextPageToken ? { next_page_token: res.data.nextPageToken } : {}),
          },
          'results',
          cfg.maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} search hits; lower max_results or refine query.` }),
        );
      },
    }),
    defineTool({
      name: 'youtube_get_video',
      title: 'Get YouTube video details and stats',
      description:
        'Read one or more YouTube videos (up to 50 video IDs) with snippet metadata, duration, privacyStatus, tags and view/like/comment counts in one compact response.',
      kind: 'read',
      methodId: 'youtube.videos.list',
      scopes: YT_READ_SCOPES,
      inputSchema: {
        video_ids: z.array(z.string().min(1)).min(1).max(50).describe('YouTube video IDs (up to 50).'),
      },
      async handler({ video_ids }) {
        const res = await ytCall<{
          items?: Array<{
            id?: string;
            snippet?: { title?: string; description?: string; channelId?: string; channelTitle?: string; publishedAt?: string; tags?: string[]; categoryId?: string };
            contentDetails?: { duration?: string; definition?: string; caption?: string };
            status?: { privacyStatus?: string; uploadStatus?: string; madeForKids?: boolean };
            statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
          }>;
        }>({
          url: `${YT}/videos`,
          query: { part: 'snippet,contentDetails,status,statistics', id: video_ids.join(',') },
        });
        const videos = (res.data.items ?? []).map((v) => ({
          id: v.id,
          url: v.id ? `https://www.youtube.com/watch?v=${v.id}` : undefined,
          title: v.snippet?.title,
          channel_id: v.snippet?.channelId,
          channel_title: v.snippet?.channelTitle,
          published_at: v.snippet?.publishedAt,
          duration: v.contentDetails?.duration,
          definition: v.contentDetails?.definition,
          has_captions: v.contentDetails?.caption,
          privacy_status: v.status?.privacyStatus,
          upload_status: v.status?.uploadStatus,
          view_count: v.statistics?.viewCount,
          like_count: v.statistics?.likeCount,
          comment_count: v.statistics?.commentCount,
          tags: v.snippet?.tags,
          description: v.snippet?.description,
        }));
        return { count: videos.length, videos };
      },
    }),
    defineTool({
      name: 'youtube_upload_video',
      title: 'Upload a video to YouTube',
      description:
        'Upload a local video file to your YouTube channel via videos.insert (multipart upload). Validates the path against protected sign-in directories and computes SHA-256 and byte size before asking for confirmation (asks twice; defaults privacy_status to private).',
      kind: 'destructive',
      methodId: 'youtube.videos.insert',
      scopes: YT_UPLOAD_SCOPES,
      inputSchema: {
        video_path: z.string().min(1).describe('Full local path to the video file. Files inside the token folder are refused.'),
        title: z.string().trim().min(1).max(100).describe('Video title (max 100 chars).'),
        description: z.string().max(5000).optional().describe('Video description (max 5,000 chars).'),
        privacy_status: z.enum(['private', 'unlisted', 'public']).optional().describe('Visibility (default private).'),
        tags: z.array(z.string()).optional().describe('Video keyword tags.'),
        category_id: z.string().min(1).optional().describe('YouTube category ID (e.g. "22" or "28").'),
        notify_subscribers: z.boolean().optional().describe('Notify channel subscribers when public (default true).'),
        made_for_kids: z.boolean().optional().describe('COPPA self-declared made-for-kids flag.'),
      },
      prepare: (args) => buildVideoUploadPlan(args as Parameters<typeof buildVideoUploadPlan>[0]),
      async handler(args, _ctx, prepared) {
        const plan = (prepared as VideoUploadPlan | undefined) ?? (await buildVideoUploadPlan(args as Parameters<typeof buildVideoUploadPlan>[0]));
        const boundary = `gsm-yt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const body = multipartVideoStream(plan.metadata, plan.localPath, plan.mimeType, boundary);
        const res = await ytCall<{ id?: string; snippet?: { title?: string; channelId?: string }; status?: { privacyStatus?: string } }>({
          url: `${YT_UPLOAD}/videos`,
          method: 'POST',
          query: { uploadType: 'multipart', part: 'snippet,status', notifySubscribers: plan.notifySubscribers },
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body,
        });
        return {
          id: res.data.id,
          url: res.data.id ? `https://www.youtube.com/watch?v=${res.data.id}` : undefined,
          title: res.data.snippet?.title ?? plan.metadata.snippet.title,
          channel_id: res.data.snippet?.channelId,
          privacy_status: res.data.status?.privacyStatus ?? plan.metadata.status.privacyStatus,
          size_bytes: plan.sizeBytes,
          sha256: plan.sha256,
        };
      },
    }),
    defineTool({
      name: 'youtube_set_thumbnail',
      title: 'Set YouTube video custom thumbnail',
      description:
        'Upload a local PNG or JPEG image (max 2 MB) as the custom thumbnail for a YouTube video (thumbnails.set). Validates path safety and SHA-256 before asking approval.',
      kind: 'write',
      methodId: 'youtube.thumbnails.set',
      scopes: YT_UPLOAD_SCOPES,
      inputSchema: {
        video_id: z.string().min(1).describe('YouTube video ID.'),
        image_path: z.string().min(1).describe('Full local path to PNG or JPEG thumbnail (max 2 MB).'),
      },
      prepare: (args) => buildThumbnailPlan(args as Parameters<typeof buildThumbnailPlan>[0]),
      async handler(args, _ctx, prepared) {
        const plan = (prepared as ThumbnailPlan | undefined) ?? (await buildThumbnailPlan(args as Parameters<typeof buildThumbnailPlan>[0]));
        const res = await ytCall<{ items?: Array<{ default?: { url?: string }; high?: { url?: string } }> }>({
          url: `${YT_UPLOAD}/thumbnails/set`,
          method: 'POST',
          query: { videoId: plan.videoId },
          headers: { 'Content-Type': plan.mimeType },
          body: createReadStream(plan.localPath),
        });
        return {
          video_id: plan.videoId,
          size_bytes: plan.sizeBytes,
          sha256: plan.sha256,
          thumbnails: res.data.items ?? [],
        };
      },
    }),
  ];
}
