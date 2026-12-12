/**
 * Curated Google Tasks and Google Keep tools of the gtasks server.
 *
 *   tasks_list_all   read   Tasks v1 tasklists.list (+ tasks.list per list or single list) concisely formatted.
 *   tasks_complete   write  Tasks v1 tasks.patch marking a task completed/needsAction, reading task title in prepare.
 *   keep_list_notes  read   Keep v1 notes.list (optional part "keep": methodId keep.notes.list scopes it cleanly).
 *
 * Auth: OAuth user token from `gsm login workspace-user`.
 */
import { z } from 'zod';
import type { RuntimeConfig } from '../core/config.js';
import { getAuthClient, googleScopes } from '../core/auth.js';
import { fitItems } from '../core/result-shape.js';
import { defineTool, type PreparedAction, type ToolDef } from '../core/tools.js';
import { makeCloudCall } from './cloud-http.js';

const TASKS = 'https://tasks.googleapis.com/tasks/v1';
const KEEP = 'https://keep.googleapis.com/v1';
const TASKS_READ_SCOPES = googleScopes('tasks', 'tasks.readonly');
const TASKS_WRITE_SCOPES = googleScopes('tasks');
const KEEP_READ_SCOPES = googleScopes('keep', 'keep.readonly');

interface GoogleTask {
  id?: string;
  title?: string;
  notes?: string;
  status?: string;
  due?: string;
  completed?: string;
  updated?: string;
  parent?: string;
  position?: string;
  webViewLink?: string;
}

interface KeepNote {
  name?: string;
  title?: string;
  trashed?: boolean;
  createTime?: string;
  updateTime?: string;
  body?: {
    text?: { text?: string };
    list?: { listItems?: Array<{ text?: { text?: string }; checked?: boolean }> };
  };
  attachments?: Array<{ name?: string; mimeType?: string[] }>;
}

function summarizeTask(t: GoogleTask) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    ...(t.due ? { due: t.due } : {}),
    ...(t.completed ? { completed: t.completed } : {}),
    ...(t.notes ? { notes: t.notes } : {}),
    ...(t.parent ? { parent: t.parent } : {}),
    ...(t.webViewLink ? { link: t.webViewLink } : {}),
  };
}

export async function buildTools(cfg: RuntimeConfig): Promise<ToolDef[]> {
  const call = makeCloudCall(() => getAuthClient('workspace-user', cfg));

  return [
    defineTool({
      name: 'tasks_list_all',
      title: 'List Google Task lists and tasks',
      description:
        'List Google Tasks concisely: give tasklist_id to read one list (e.g. "@default"), or omit it to list all task lists and optionally fetch their open tasks in one summary.',
      kind: 'read',
      methodId: 'tasks.tasks.list',
      scopes: TASKS_READ_SCOPES,
      inputSchema: {
        tasklist_id: z.string().min(1).optional().describe('Specific task list ID (or "@default"). Omit to fetch all task lists.'),
        include_tasks: z.boolean().optional().describe('When omitting tasklist_id, also list tasks for each task list (default true, first 10 lists).'),
        include_completed: z.boolean().optional().describe('Include completed and hidden tasks (default false).'),
        max_results: z.number().int().min(1).max(100).optional().describe('Maximum items per request (1-100; default 50).'),
        page_token: z.string().optional().describe('next_page_token for pagination.'),
      },
      async handler({ tasklist_id, include_tasks, include_completed, max_results, page_token }) {
        const showCompleted = include_completed === true;
        const limit = max_results ?? 50;
        if (tasklist_id) {
          const res = await call<{ items?: GoogleTask[]; nextPageToken?: string }>({
            url: `${TASKS}/lists/${encodeURIComponent(tasklist_id)}/tasks`,
            query: { maxResults: limit, pageToken: page_token, showCompleted, showHidden: showCompleted },
          });
          const tasks = (res.data.items ?? []).map(summarizeTask);
          return fitItems(
            { tasklist_id, count: tasks.length, tasks, ...(res.data.nextPageToken ? { next_page_token: res.data.nextPageToken } : {}) },
            'tasks',
            cfg.maxResultChars,
            (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} tasks; lower max_results or use page_token.` }),
          );
        }
        const listsRes = await call<{ items?: Array<{ id?: string; title?: string; updated?: string }>; nextPageToken?: string }>({
          url: `${TASKS}/users/@me/lists`,
          query: { maxResults: limit, pageToken: page_token },
        });
        const lists = listsRes.data.items ?? [];
        const withTasks = include_tasks !== false;
        const summaries = [];
        for (const l of lists.slice(0, withTasks ? 10 : lists.length)) {
          let tasks: ReturnType<typeof summarizeTask>[] | undefined;
          if (withTasks && l.id) {
            const tRes = await call<{ items?: GoogleTask[] }>({
              url: `${TASKS}/lists/${encodeURIComponent(l.id)}/tasks`,
              query: { maxResults: limit, showCompleted, showHidden: showCompleted },
            });
            tasks = (tRes.data.items ?? []).map(summarizeTask);
          }
          summaries.push({
            id: l.id,
            title: l.title,
            ...(l.updated ? { updated: l.updated } : {}),
            ...(tasks ? { task_count: tasks.length, tasks } : {}),
          });
        }
        return fitItems(
          { list_count: lists.length, lists: summaries, ...(listsRes.data.nextPageToken ? { next_page_token: listsRes.data.nextPageToken } : {}) },
          'lists',
          cfg.maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} lists; call with tasklist_id for a single list.` }),
        );
      },
    }),
    defineTool({
      name: 'tasks_complete',
      title: 'Complete or reopen a Google Task',
      description:
        'Mark a Google Task completed (default) or reopen it as needsAction in one call. Reads the task title before asking for approval.',
      kind: 'write',
      methodId: 'tasks.tasks.patch',
      scopes: TASKS_WRITE_SCOPES,
      inputSchema: {
        task_id: z.string().min(1).describe('Task ID to update.'),
        tasklist_id: z.string().min(1).optional().describe('Task list ID (defaults to "@default").'),
        completed: z.boolean().optional().describe('true to mark completed (default), false to reopen as needsAction.'),
      },
      async prepare({ task_id, tasklist_id, completed }): Promise<PreparedAction> {
        const listId = tasklist_id ?? '@default';
        const done = completed !== false;
        const current = await call<GoogleTask>({ url: `${TASKS}/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(task_id)}` });
        return {
          preview: {
            tasklist_id: listId,
            task_id,
            title: current.data.title ?? '(untitled)',
            current_status: current.data.status,
            new_status: done ? 'completed' : 'needsAction',
          },
        };
      },
      async handler({ task_id, tasklist_id, completed }) {
        const listId = tasklist_id ?? '@default';
        const done = completed !== false;
        const body = done ? { status: 'completed' } : { status: 'needsAction', completed: null };
        const res = await call<GoogleTask>({
          url: `${TASKS}/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(task_id)}`,
          method: 'PATCH',
          body,
        });
        return summarizeTask(res.data);
      },
    }),
    defineTool({
      name: 'keep_list_notes',
      title: 'List Google Keep notes cleanly',
      description:
        'List Google Keep notes (optional Keep part `--with keep`): returns compact note titles, plain body text or checklist items, trashed flag, and attachment counts.',
      kind: 'read',
      methodId: 'keep.notes.list',
      scopes: KEEP_READ_SCOPES,
      inputSchema: {
        filter: z.string().min(1).optional().describe('Keep filter expression (e.g. "trashed=false").'),
        page_size: z.number().int().min(1).max(100).optional().describe('Maximum notes per page (1-100; default 25).'),
        page_token: z.string().optional().describe('next_page_token from previous call.'),
      },
      async handler({ filter, page_size, page_token }) {
        const res = await call<{ notes?: KeepNote[]; nextPageToken?: string }>({
          url: `${KEEP}/notes`,
          query: { filter, pageSize: page_size ?? 25, pageToken: page_token },
        });
        const notes = (res.data.notes ?? []).map((n) => ({
          name: n.name,
          title: n.title,
          trashed: n.trashed ?? false,
          ...(n.updateTime ? { update_time: n.updateTime } : {}),
          ...(n.body?.text?.text !== undefined ? { text: n.body.text.text } : {}),
          ...(n.body?.list?.listItems?.length
            ? { list_items: n.body.list.listItems.map((i) => ({ text: i.text?.text ?? '', checked: i.checked === true })) }
            : {}),
          attachment_count: n.attachments?.length ?? 0,
        }));
        return fitItems(
          { count: notes.length, notes, ...(res.data.nextPageToken ? { next_page_token: res.data.nextPageToken } : {}) },
          'notes',
          cfg.maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} Keep notes; lower page_size or pass filter.` }),
        );
      },
    }),
  ];
}
