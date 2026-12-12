/**
 * Curated gcloud tools for Cloud Logging, Cloud Monitoring (PromQL and dashboards), IAM roles and Cloud Billing prices.
 * Each one matches a tool of Google's hosted Cloud MCP servers and names it in its description. All of them are reads:
 * logging_entries_list (entries.list, a POST list), monitoring_query_promql (the Prometheus query endpoints, which only
 * evaluate a query), the dashboard and role reads (GET) and billing_price_lookup (GET).
 *
 * These APIs have no client library in this package, so the calls go through the auth client (cloud-http.ts).
 * buildTools in cloud.ts adds these tools after its own.
 */
import { z } from 'zod';
import { googleScopes } from '../core/auth.js';
import { fitItems } from '../core/result-shape.js';
import { defineTool, type ToolDef } from '../core/tools.js';
import type { CloudCall } from './cloud-http.js';

const LOGGING = 'https://logging.googleapis.com/v2';
const MONITORING = 'https://monitoring.googleapis.com/v1';
const IAM = 'https://iam.googleapis.com/v1';
const BILLING_V1 = 'https://cloudbilling.googleapis.com/v1';
const BILLING_V1BETA = 'https://cloudbilling.googleapis.com/v1beta';
const RUN_V2 = 'https://run.googleapis.com/v2';
const COMPUTE_V1 = 'https://compute.googleapis.com/compute/v1';
const SQLADMIN_V1 = 'https://sqladmin.googleapis.com/v1';
const CONTAINER_V1 = 'https://container.googleapis.com/v1';

// The scopes Discovery lists for each method, narrowest first. Any one of them grants the tool.
const LOGGING_READ_SCOPES = googleScopes('logging.read', 'cloud-platform.read-only', 'logging.admin', 'cloud-platform');
const MONITORING_READ_SCOPES = googleScopes('monitoring.read', 'monitoring', 'cloud-platform');
// IAM v1 and SQL Admin v1 list only write/admin/cloud-platform scopes, so a readonly login cannot run them.
const IAM_ROLE_SCOPES = googleScopes('cloud-platform');
const BILLING_READ_SCOPES = googleScopes('cloud-billing.readonly', 'cloud-billing', 'cloud-platform');
const RUN_READ_SCOPES = googleScopes('run.readonly', 'cloud-platform.read-only', 'run', 'cloud-platform');
const COMPUTE_READ_SCOPES = googleScopes('compute.readonly', 'cloud-platform.read-only', 'compute', 'cloud-platform');
const SQL_READ_SCOPES = googleScopes('sqlservice.admin', 'cloud-platform');
const GKE_READ_SCOPES = googleScopes('container.read-only', 'cloud-platform.read-only', 'container', 'cloud-platform');

const projectId = z.string().min(6).max(30).describe('Project ID, for example my-project-123 (not the project number).');
const pageToken = z.string().min(1).optional().describe('next_page_token from the previous answer, for the next page.');

// ---------- Logging ----------

/** Logging severities in order (LogSeverity). */
export const SEVERITIES = ['DEFAULT', 'DEBUG', 'INFO', 'NOTICE', 'WARNING', 'ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY'] as const;

/**
 * The window logging_entries_list uses when neither the filter nor the arguments limit the time: the last day, the
 * default of `gcloud logging read --freshness`. Without any time limit, entries.list searches the whole retention period.
 */
export const DEFAULT_FRESHNESS = '1d';

/** A duration such as 90s, 30m, 6h, 2d or 1w, in milliseconds. Undefined when it is not one. */
export function parseDuration(text: string): number | undefined {
  const m = /^(\d+)\s*(s|m|h|d|w)$/.exec(text.trim());
  if (!m) return undefined;
  const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }[m[2] as 's' | 'm' | 'h' | 'd' | 'w'];
  return Number(m[1]) * unit;
}

/** True when a Logging query restricts the timestamp field itself. */
export function filterHasTime(filter: string | undefined): boolean {
  return filter !== undefined && /(^|[^.\w])timestamp\s*(>=|<=|>|<|=)/.test(filter);
}

export interface LogFilterInput {
  filter?: string;
  severity?: (typeof SEVERITIES)[number];
  resource_type?: string;
  start_time?: string;
  end_time?: string;
  freshness?: string;
}

/**
 * The Logging query sent to entries.list: the caller's filter in brackets, then one clause per argument, joined with
 * AND. When nothing limits the time, the window starts DEFAULT_FRESHNESS before `now`; `windowDefaulted` says so.
 */
export function buildLogFilter(input: LogFilterInput, now: Date): { filter: string; windowDefaulted: boolean } {
  const parts: string[] = [];
  if (input.filter?.trim()) parts.push(`(${input.filter.trim()})`);
  if (input.severity) parts.push(`severity>=${input.severity}`);
  if (input.resource_type) parts.push(`resource.type="${input.resource_type.replace(/["\\]/g, '\\$&')}"`);
  let start = input.start_time;
  let windowDefaulted = false;
  if (start === undefined && input.freshness !== undefined) {
    const ms = parseDuration(input.freshness);
    if (ms === undefined) throw new Error(`freshness "${input.freshness}" is not a duration such as 30m, 6h, 1d or 1w.`);
    start = new Date(now.getTime() - ms).toISOString();
  }
  if (start === undefined && input.end_time === undefined && !filterHasTime(input.filter)) {
    start = new Date(now.getTime() - (parseDuration(DEFAULT_FRESHNESS) as number)).toISOString();
    windowDefaulted = true;
  }
  for (const [name, value] of [['start_time', start], ['end_time', input.end_time]] as const) {
    if (value !== undefined && Number.isNaN(Date.parse(value))) throw new Error(`${name} "${value}" is not an RFC 3339 time, for example 2026-10-30T08:00:00Z.`);
  }
  if (start !== undefined) parts.push(`timestamp>="${start}"`);
  if (input.end_time !== undefined) parts.push(`timestamp<"${input.end_time}"`);
  return { filter: parts.join(' AND '), windowDefaulted };
}

interface LogEntry {
  timestamp?: string;
  receiveTimestamp?: string;
  severity?: string;
  logName?: string;
  insertId?: string;
  resource?: { type?: string; labels?: Record<string, string> };
  labels?: Record<string, string>;
  textPayload?: string;
  jsonPayload?: Record<string, unknown>;
  protoPayload?: Record<string, unknown>;
  httpRequest?: { requestMethod?: string; requestUrl?: string; status?: number; latency?: string };
  trace?: string;
  spanId?: string;
}

/** The text of a log entry: textPayload, the message of a JSON payload (or the payload), or an audit log's summary. */
export function entryMessage(e: LogEntry): string | undefined {
  if (typeof e.textPayload === 'string') return e.textPayload;
  if (e.jsonPayload) {
    for (const key of ['message', 'msg', 'textPayload']) {
      const v = e.jsonPayload[key];
      if (typeof v === 'string') return v;
    }
    return JSON.stringify(e.jsonPayload);
  }
  if (e.protoPayload) {
    const p = e.protoPayload as {
      methodName?: string;
      resourceName?: string;
      authenticationInfo?: { principalEmail?: string };
      status?: { code?: number; message?: string };
    };
    const text = [p.methodName, p.resourceName, p.authenticationInfo?.principalEmail ? `by ${p.authenticationInfo.principalEmail}` : undefined]
      .filter(Boolean)
      .join(' ');
    const status = p.status?.code ? ` (status ${p.status.code}${p.status.message ? `: ${p.status.message}` : ''})` : '';
    return text ? `${text}${status}` : undefined;
  }
  return undefined;
}

/** One log entry as a short row: time, severity, log, resource, message, HTTP request and trace. */
export function compactEntry(e: LogEntry): Record<string, unknown> {
  const logId = e.logName ? decodeURIComponent(e.logName.replace(/^.*\/logs\//, '')) : undefined;
  const http = e.httpRequest
    ? [e.httpRequest.requestMethod, e.httpRequest.status, e.httpRequest.requestUrl, e.httpRequest.latency].filter((v) => v !== undefined && v !== '').join(' ')
    : undefined;
  return {
    timestamp: e.timestamp,
    severity: e.severity ?? 'DEFAULT',
    log: logId,
    resource: e.resource?.type,
    ...(e.resource?.labels && Object.keys(e.resource.labels).length > 0 ? { resource_labels: e.resource.labels } : {}),
    message: entryMessage(e),
    ...(http ? { http } : {}),
    ...(e.trace ? { trace: e.trace } : {}),
    insert_id: e.insertId,
  };
}

// ---------- Monitoring (PromQL) ----------

/** The Prometheus answer of the query endpoints: raw JSON, or an HttpBody with base64 data. */
export function promAnswer(raw: unknown): { status?: string; data?: { resultType?: string; result?: unknown[] }; error?: string; errorType?: string; warnings?: string[] } {
  let value = raw;
  if (typeof value === 'string') value = JSON.parse(value);
  const body = value as { contentType?: string; data?: unknown };
  if (body && typeof body.data === 'string' && typeof body.contentType === 'string') {
    value = JSON.parse(Buffer.from(body.data, 'base64').toString('utf8'));
  }
  return (value ?? {}) as ReturnType<typeof promAnswer>;
}

// ---------- Billing ----------

/** A google.type.Money as a decimal string, for example { units: "0", nanos: 31611000 } is "0.031611". */
export function moneyText(m: { units?: string | number; nanos?: number } | undefined): string | undefined {
  if (!m) return undefined;
  const units = BigInt(String(m.units ?? '0'));
  const nanos = Number(m.nanos ?? 0);
  const negative = units < 0n || nanos < 0;
  const whole = (units < 0n ? -units : units).toString();
  const frac = String(Math.abs(nanos)).padStart(9, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

const SERVICE_ID_RE = /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/i;
const SKU_ID_RE = /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/i;
const BILLING_ACCOUNT_RE = /^(billingAccounts\/)?([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})$/i;
/** Loop guard for the paged Billing lists: at most this many pages of 5000 are read. */
const BILLING_PAGES = 50;

// Path shapes of the Logging resources the read-family wrappers name. A path segment is encoded separately, so the
// slashes that separate parent, location, bucket and view stay in the URL as Discovery's {+name}/{+parent} expects.
const PARENT_RE = /^(projects|folders|organizations|billingAccounts)\/[^/]+$/;
const LOCATION_PARENT_RE = /^(projects|folders|organizations|billingAccounts)\/[^/]+\/locations\/[^/]+$/;
const BUCKET_RE = /^(projects|folders|organizations|billingAccounts)\/[^/]+\/locations\/[^/]+\/buckets\/[^/]+$/;
const VIEW_RE = /^(projects|folders|organizations|billingAccounts)\/[^/]+\/locations\/[^/]+\/buckets\/[^/]+\/views\/[^/]+$/;
const PATH_PART = z.string().min(1).regex(/^[^/]+$/, 'Give one path segment, not a resource name.');
const resourcePath = (base: string, name: string): string => `${base}/${name.split('/').map(encodeURIComponent).join('/')}`;
const lastPart = (name: string | undefined): string | undefined => (name ? decodeURIComponent(name.split('/').pop() ?? name) : undefined);

interface BillingSku {
  skuId?: string;
  description?: string;
  category?: { serviceDisplayName?: string; resourceFamily?: string; resourceGroup?: string; usageType?: string };
  serviceRegions?: string[];
  pricingInfo?: Array<{
    effectiveTime?: string;
    summary?: string;
    pricingExpression?: {
      usageUnit?: string;
      usageUnitDescription?: string;
      displayQuantity?: number;
      tieredRates?: Array<{ startUsageAmount?: number; unitPrice?: { units?: string; nanos?: number; currencyCode?: string } }>;
    };
  }>;
}

interface BetaPrice {
  name?: string;
  currencyCode?: string;
  valueType?: string;
  rate?: {
    unitInfo?: { unit?: string; unitDescription?: string; unitQuantity?: { value?: string } };
    tiers?: Array<{ startAmount?: { value?: string }; listPrice?: { units?: string; nanos?: number } }>;
  };
  priceReason?: { type?: string };
}

/** The latest list price of a v1 SKU (the last entry of its pricing timeline). */
export function skuPrice(sku: BillingSku): Record<string, unknown> | undefined {
  const info = sku.pricingInfo?.[sku.pricingInfo.length - 1];
  const expr = info?.pricingExpression;
  if (!expr) return undefined;
  const rates = expr.tieredRates ?? [];
  return {
    currency: rates.find((r) => r.unitPrice?.currencyCode)?.unitPrice?.currencyCode,
    unit: expr.usageUnit,
    unit_description: expr.usageUnitDescription,
    ...(expr.displayQuantity !== undefined && expr.displayQuantity !== 1 ? { display_quantity: expr.displayQuantity } : {}),
    tiers: rates.map((r) => ({ start_amount: r.startUsageAmount ?? 0, unit_price: moneyText(r.unitPrice) })),
    effective_time: info?.effectiveTime,
    ...(info?.summary ? { summary: info.summary } : {}),
  };
}

/** A v1beta price (a SKU's price, or a billing account's price) as a short object. */
export function betaPrice(p: BetaPrice): Record<string, unknown> {
  return {
    currency: p.currencyCode,
    value_type: p.valueType,
    unit: p.rate?.unitInfo?.unit,
    unit_description: p.rate?.unitInfo?.unitDescription,
    ...(p.rate?.unitInfo?.unitQuantity?.value !== undefined ? { unit_quantity: p.rate.unitInfo.unitQuantity.value } : {}),
    tiers: (p.rate?.tiers ?? []).map((t) => ({ start_amount: t.startAmount?.value ?? '0', list_price: moneyText(t.listPrice) })),
    ...(p.priceReason?.type ? { price_reason: p.priceReason.type } : {}),
  };
}

/** True when every word of the query is in the SKU's description or id (case is ignored). */
export function skuMatches(sku: BillingSku, query: string | undefined, region: string | undefined): boolean {
  if (region !== undefined && !(sku.serviceRegions ?? []).some((r) => r.toLowerCase() === region.toLowerCase())) return false;
  if (!query?.trim()) return true;
  const text = `${sku.description ?? ''} ${sku.skuId ?? ''}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

// ---------- the tools ----------

export function opsTools(call: CloudCall): ToolDef[] {
  const enc = encodeURIComponent;

  return [
    defineTool({
      name: 'logging_entries_list',
      title: 'List log entries',
      description: `Search Cloud Logging entries (matches list_log_entries in Google's Logging MCP server). Give project_id (or resource_names for folders, organizations, billing accounts or log views) and narrow with filter (the Logging query language), severity (that level and above), resource_type (for example cloud_run_revision, cloud_run_job, cloud_function, gce_instance, k8s_container) and a time window: start_time and end_time, or freshness (30m, 6h, 1d). Without any time limit the last ${DEFAULT_FRESHNESS} is searched, as gcloud logging read does. Newest first by default. view compact (the default) returns one short row per entry (time, severity, log, resource, message, HTTP request, trace); full returns Google's entries. Page with next_page_token.`,
      kind: 'read',
      scopes: LOGGING_READ_SCOPES,
      inputSchema: {
        project_id: projectId.optional().describe('The project whose logs to search. Give this or resource_names.'),
        resource_names: z
          .array(z.string().min(1))
          .min(1)
          .max(100)
          .optional()
          .describe('Parents to search instead of one project: projects/P, folders/F, organizations/O, billingAccounts/B, or a log view (.../locations/L/buckets/B/views/V).'),
        filter: z.string().max(20000).optional().describe('A Logging query, for example resource.labels.service_name="api" AND textPayload:"timeout".'),
        severity: z.enum(SEVERITIES).optional().describe('Entries at this severity and above.'),
        resource_type: z.string().min(1).max(200).optional().describe('The monitored resource type, for example cloud_run_revision or cloud_function.'),
        start_time: z.string().optional().describe('RFC 3339 start of the window (inclusive), for example 2026-10-30T08:00:00Z.'),
        end_time: z.string().optional().describe('RFC 3339 end of the window (exclusive).'),
        freshness: z.string().optional().describe(`How far back to search when start_time is not given: 30m, 6h, 1d, 1w. Default ${DEFAULT_FRESHNESS} when nothing else limits the time.`),
        order: z.enum(['newest', 'oldest']).optional().describe('newest (the default) or oldest first.'),
        page_size: z.number().int().min(1).optional().describe('Entries per page. Default 50, as Google.'),
        page_token: pageToken,
        view: z.enum(['compact', 'full']).optional().describe('compact (the default) or full.'),
      },
      async handler(args) {
        if (!args.project_id && !args.resource_names?.length) throw new Error('logging_entries_list needs project_id or resource_names.');
        if (args.project_id && args.resource_names?.length) throw new Error('Give project_id or resource_names, not both.');
        const resourceNames = args.resource_names ?? [`projects/${args.project_id}`];
        const { filter, windowDefaulted } = buildLogFilter(args, new Date());
        const res = await call<{ entries?: LogEntry[]; nextPageToken?: string }>({
          url: `${LOGGING}/entries:list`,
          method: 'POST',
          body: {
            resourceNames,
            ...(filter ? { filter } : {}),
            orderBy: args.order === 'oldest' ? 'timestamp asc' : 'timestamp desc',
            ...(args.page_size !== undefined ? { pageSize: args.page_size } : {}),
            ...(args.page_token ? { pageToken: args.page_token } : {}),
          },
        });
        const entries = res.data.entries ?? [];
        return {
          resource_names: resourceNames,
          filter,
          ...(windowDefaulted ? { window_note: `No time limit was given, so only the last ${DEFAULT_FRESHNESS} was searched. Give start_time or freshness for another window.` } : {}),
          count: entries.length,
          entries: args.view === 'full' ? entries : entries.map(compactEntry),
          ...(res.data.nextPageToken ? { next_page_token: res.data.nextPageToken } : {}),
        };
      },
    }),
    defineTool({
      name: 'monitoring_query_promql',
      title: 'Query Cloud Monitoring with PromQL',
      description:
        "Evaluate a PromQL query on Cloud Monitoring metrics (matches query_range in Google's Monitoring MCP server; the Managed Service for Prometheus query API). With start_time, end_time and step it is a range query (a series of points per time series); without them an instant query at time (default now). Times are RFC 3339 or UNIX seconds; step and timeout are Prometheus durations such as 60s or 5m. Cloud metrics use names such as run_googleapis_com:request_count. It only reads.",
      kind: 'read',
      scopes: MONITORING_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        query: z.string().min(1).max(100000).describe('A PromQL query, for example sum(rate(run_googleapis_com:request_count[5m])) by (service_name).'),
        start_time: z.string().optional().describe('Range query: the start time.'),
        end_time: z.string().optional().describe('Range query: the end time. Default now.'),
        step: z.string().optional().describe('Range query: the resolution, for example 60s. Required with start_time.'),
        time: z.string().optional().describe('Instant query: the time to evaluate at. Default now.'),
        timeout: z.string().optional().describe('An upper bound for the evaluation, for example 30s.'),
      },
      async handler({ project_id, query, start_time, end_time, step, time, timeout }) {
        const range = start_time !== undefined || end_time !== undefined || step !== undefined;
        if (range && time !== undefined) throw new Error('Give time for an instant query, or start_time, end_time and step for a range query, not both.');
        if (range && start_time === undefined) throw new Error('A range query needs start_time (and step).');
        if (range && step === undefined) throw new Error('A range query needs step, for example 60s.');
        const base = `${MONITORING}/projects/${enc(project_id)}/location/global/prometheus/api/v1`;
        const res = await call<unknown>({
          url: `${base}/${range ? 'query_range' : 'query'}`,
          method: 'POST',
          body: range
            ? { query, start: start_time, end: end_time ?? new Date().toISOString(), step, ...(timeout ? { timeout } : {}) }
            : { query, ...(time ? { time } : {}), ...(timeout ? { timeout } : {}) },
        });
        const answer = promAnswer(res.data);
        if (answer.status === 'error') throw new Error(`PromQL ${answer.errorType ?? 'error'}: ${answer.error ?? 'the query failed'}`);
        const result = answer.data?.result ?? [];
        return {
          query,
          kind: range ? 'range' : 'instant',
          result_type: answer.data?.resultType,
          series: Array.isArray(result) ? result.length : 0,
          result,
          ...(answer.warnings?.length ? { warnings: answer.warnings } : {}),
        };
      },
    }),
    defineTool({
      name: 'monitoring_dashboards_list',
      title: 'List monitoring dashboards',
      description:
        "List the custom Cloud Monitoring dashboards of a project (matches list_dashboards in Google's Monitoring MCP server): name, display name, layout and number of widgets. Read one with monitoring_dashboard_get.",
      kind: 'read',
      scopes: MONITORING_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        page_size: z.number().int().min(1).optional().describe('Dashboards per page. Google returns up to 1000 by default.'),
        page_token: pageToken,
      },
      async handler({ project_id, page_size, page_token }) {
        const res = await call<{ dashboards?: Array<Record<string, unknown>>; nextPageToken?: string }>({
          url: `${MONITORING}/projects/${enc(project_id)}/dashboards`,
          query: { pageSize: page_size, pageToken: page_token },
        });
        const layouts = ['gridLayout', 'mosaicLayout', 'rowLayout', 'columnLayout'];
        return {
          dashboards: (res.data.dashboards ?? []).map((d) => {
            const layout = layouts.find((l) => d[l] !== undefined);
            const body = (layout ? d[layout] : undefined) as { widgets?: unknown[]; tiles?: unknown[]; rows?: Array<{ widgets?: unknown[] }>; columns?: Array<{ widgets?: unknown[] }> } | undefined;
            const widgets =
              (body?.widgets?.length ?? 0) +
              (body?.tiles?.length ?? 0) +
              (body?.rows ?? []).reduce((n, r) => n + (r.widgets?.length ?? 0), 0) +
              (body?.columns ?? []).reduce((n, c) => n + (c.widgets?.length ?? 0), 0);
            return {
              name: d.name,
              display_name: d.displayName,
              layout: layout?.replace(/Layout$/, ''),
              widgets,
              ...(d.labels ? { labels: d.labels } : {}),
            };
          }),
          ...(res.data.nextPageToken ? { next_page_token: res.data.nextPageToken } : {}),
        };
      },
    }),
    defineTool({
      name: 'monitoring_dashboard_get',
      title: 'Get a monitoring dashboard',
      description:
        "Read one Cloud Monitoring dashboard with its widgets and queries (matches get_dashboard in Google's Monitoring MCP server). Give name (projects/P/dashboards/D, from monitoring_dashboards_list) or project_id and dashboard_id.",
      kind: 'read',
      scopes: MONITORING_READ_SCOPES,
      inputSchema: {
        name: z.string().optional().describe('The dashboard resource name: projects/P/dashboards/D, or dashboards/D for a system dashboard.'),
        project_id: projectId.optional(),
        dashboard_id: z.string().min(1).optional(),
      },
      async handler({ name, project_id, dashboard_id }) {
        let resource = name;
        if (!resource) {
          if (!project_id || !dashboard_id) throw new Error('monitoring_dashboard_get needs name, or project_id and dashboard_id.');
          resource = `projects/${project_id}/dashboards/${dashboard_id}`;
        }
        if (!/^(projects\/[^/]+\/)?dashboards\/[^/]+$/.test(resource)) throw new Error(`"${resource}" is not a dashboard name (projects/P/dashboards/D).`);
        const res = await call<unknown>({ url: `${MONITORING}/${resource.split('/').map(enc).join('/')}` });
        return res.data;
      },
    }),
    defineTool({
      name: 'iam_roles_list',
      title: 'List IAM roles',
      description:
        "List IAM roles (matches list_roles in Google's IAM MCP server): the custom roles of a project (project_id) or an organization (organization_id), or without either every predefined role. view full adds the permissions of each role. A readonly login cannot run it: IAM lists only the cloud-platform scope for role reads. Google's create, update, delete and undelete role tools are not here (they are reached with the gateway in the all toolset).",
      kind: 'read',
      scopes: IAM_ROLE_SCOPES,
      inputSchema: {
        project_id: projectId.optional().describe("The project whose custom roles to list."),
        organization_id: z.string().regex(/^\d+$/, 'organization_id is the numeric organization ID.').optional().describe('The organization whose custom roles to list.'),
        view: z.enum(['basic', 'full']).optional().describe('basic (the default) or full (with the permissions).'),
        show_deleted: z.boolean().optional().describe('Include deleted custom roles.'),
        page_size: z.number().int().min(1).max(1000).optional().describe('Roles per page: 1 to 1000. Google returns 300 by default.'),
        page_token: pageToken,
      },
      async handler({ project_id, organization_id, view, show_deleted, page_size, page_token }) {
        if (project_id && organization_id) throw new Error('Give project_id or organization_id, not both.');
        const parent = project_id ? `projects/${enc(project_id)}/` : organization_id ? `organizations/${enc(organization_id)}/` : '';
        const res = await call<{ roles?: Array<{ name?: string; title?: string; description?: string; stage?: string; deleted?: boolean; includedPermissions?: string[] }>; nextPageToken?: string }>({
          url: `${IAM}/${parent}roles`,
          query: { view: view === 'full' ? 'FULL' : undefined, showDeleted: show_deleted, pageSize: page_size, pageToken: page_token },
        });
        return {
          scope: project_id ? `projects/${project_id}` : organization_id ? `organizations/${organization_id}` : 'predefined',
          roles: (res.data.roles ?? []).map((r) => ({
            name: r.name,
            title: r.title,
            description: r.description,
            stage: r.stage,
            ...(r.deleted ? { deleted: true } : {}),
            ...(r.includedPermissions ? { permissions: r.includedPermissions } : {}),
          })),
          ...(res.data.nextPageToken ? { next_page_token: res.data.nextPageToken } : {}),
        };
      },
    }),
    defineTool({
      name: 'iam_role_get',
      title: 'Get an IAM role',
      description:
        "Read one IAM role with its permissions (matches get_role in Google's IAM MCP server): a predefined role (roles/viewer), a project's custom role (projects/P/roles/R) or an organization's (organizations/O/roles/R). A readonly login cannot run it (IAM lists only cloud-platform).",
      kind: 'read',
      scopes: IAM_ROLE_SCOPES,
      inputSchema: { name: z.string().describe('roles/NAME, projects/P/roles/R or organizations/O/roles/R.') },
      async handler({ name }) {
        if (!/^(roles\/[^/]+|projects\/[^/]+\/roles\/[^/]+|organizations\/\d+\/roles\/[^/]+)$/.test(name)) {
          throw new Error(`"${name}" is not a role name: roles/NAME, projects/P/roles/R or organizations/O/roles/R.`);
        }
        const res = await call<{ name?: string; title?: string; description?: string; stage?: string; deleted?: boolean; etag?: string; includedPermissions?: string[] }>({
          url: `${IAM}/${name.split('/').map(enc).join('/')}`,
        });
        const r = res.data;
        return { name: r.name, title: r.title, description: r.description, stage: r.stage, ...(r.deleted ? { deleted: true } : {}), permissions: r.includedPermissions ?? [] };
      },
    }),
    defineTool({
      name: 'billing_price_lookup',
      title: 'Look up Google Cloud prices',
      description:
        "Look up Google Cloud SKU prices (matches list_prices, get_price, list_billing_account_prices and get_billing_account_price in Google's Cloud Billing MCP server, and list_services and list_skus). Give sku_id for one SKU's latest price, or service (a display name such as Compute Engine, or a service ID such as 6F81-5844-456A) with query (words that must all be in the SKU description, for example N2 core) and region (for example us-central1) to find SKUs and their list prices. billing_account adds the account's own price for each SKU found (its contract or discounted price). currency_code sets the currency (ISO 4217; default USD, or the account's currency).",
      kind: 'read',
      scopes: BILLING_READ_SCOPES,
      inputSchema: {
        sku_id: z.string().regex(SKU_ID_RE, 'sku_id looks like D041-B8A1-6E0B.').optional().describe('One SKU: its latest price.'),
        service: z.string().min(1).max(200).optional().describe('The service to search: a display name (Compute Engine, Cloud Storage, BigQuery) or a service ID.'),
        query: z.string().max(500).optional().describe('Words that must all be in the SKU description.'),
        region: z.string().max(64).optional().describe('Only SKUs offered in this region, for example us-central1 or global.'),
        currency_code: z.string().regex(/^[A-Za-z]{3}$/, 'currency_code is three letters, for example EUR.').optional(),
        billing_account: z.string().regex(BILLING_ACCOUNT_RE, 'billing_account looks like 012345-6789AB-CDEF01.').optional().describe("Also return this billing account's price for each SKU."),
        max_skus: z.number().int().min(1).max(100).optional().describe('At most this many SKUs are returned (1 to 100). Default 20.'),
      },
      async handler(args) {
        const currency = args.currency_code?.toUpperCase();
        const account = args.billing_account ? (BILLING_ACCOUNT_RE.exec(args.billing_account) as RegExpExecArray)[2] : undefined;
        const accountPrice = async (skuId: string): Promise<Record<string, unknown>> => {
          try {
            const res = await call<BetaPrice>({ url: `${BILLING_V1BETA}/billingAccounts/${enc(account as string)}/skus/${enc(skuId)}/price`, query: { currencyCode: currency } });
            return { account_price: betaPrice(res.data) };
          } catch (err) {
            return { account_price_error: (err as Error).message };
          }
        };

        if (args.sku_id) {
          if (args.service || args.query || args.region) throw new Error('Give sku_id alone, or service with query and region to search.');
          const res = await call<BetaPrice>({ url: `${BILLING_V1BETA}/skus/${enc(args.sku_id)}/price`, query: { currencyCode: currency } });
          return { sku_id: args.sku_id, price: betaPrice(res.data), ...(account ? await accountPrice(args.sku_id) : {}) };
        }
        if (!args.service) throw new Error('billing_price_lookup needs sku_id, or service (with query and region to narrow it).');

        // The service: its ID as given, or the one whose display name is the given name.
        let serviceId = SERVICE_ID_RE.test(args.service) ? args.service.toUpperCase() : undefined;
        let serviceName = serviceId;
        if (!serviceId) {
          const wanted = args.service.trim().toLowerCase();
          const all: Array<{ serviceId?: string; displayName?: string }> = [];
          let token: string | undefined;
          for (let page = 0; page < BILLING_PAGES; page++) {
            const res = await call<{ services?: Array<{ serviceId?: string; displayName?: string }>; nextPageToken?: string }>({
              url: `${BILLING_V1}/services`,
              query: { pageSize: 5000, pageToken: token },
            });
            all.push(...(res.data.services ?? []));
            token = res.data.nextPageToken || undefined;
            if (!token) break;
          }
          const exact = all.filter((s) => s.displayName?.toLowerCase() === wanted);
          const close = exact.length ? exact : all.filter((s) => s.displayName?.toLowerCase().includes(wanted));
          if (close.length !== 1) {
            const names = close.slice(0, 10).map((s) => `${s.displayName} (${s.serviceId})`);
            throw new Error(
              close.length === 0
                ? `No Google Cloud service is called "${args.service}". Give its display name as the Cloud Billing catalog lists it, or its service ID.`
                : `"${args.service}" matches ${close.length} services: ${names.join('; ')}${close.length > 10 ? '; ...' : ''}. Give the exact name or the service ID.`,
            );
          }
          serviceId = close[0]?.serviceId;
          serviceName = close[0]?.displayName;
        }
        const max = args.max_skus ?? 20;
        const found: BillingSku[] = [];
        let matched = 0;
        let token: string | undefined;
        let pages = 0;
        for (; pages < BILLING_PAGES; pages++) {
          const res = await call<{ skus?: BillingSku[]; nextPageToken?: string }>({
            url: `${BILLING_V1}/services/${enc(serviceId as string)}/skus`,
            query: { currencyCode: currency, pageSize: 5000, pageToken: token },
          });
          for (const sku of res.data.skus ?? []) {
            if (!skuMatches(sku, args.query, args.region)) continue;
            matched += 1;
            if (found.length < max) found.push(sku);
          }
          token = res.data.nextPageToken || undefined;
          if (!token) break;
        }
        const skus: Array<Record<string, unknown>> = [];
        for (const sku of found) {
          skus.push({
            sku_id: sku.skuId,
            description: sku.description,
            category: { resource_family: sku.category?.resourceFamily, resource_group: sku.category?.resourceGroup, usage_type: sku.category?.usageType },
            regions: sku.serviceRegions ?? [],
            price: skuPrice(sku),
            ...(account && sku.skuId ? await accountPrice(sku.skuId) : {}),
          });
        }
        return {
          service: { id: serviceId, name: found[0]?.category?.serviceDisplayName ?? serviceName },
          matched,
          shown: skus.length,
          ...(matched > skus.length ? { note: `${matched} SKUs match; the first ${skus.length} are shown. Narrow with query or region, or raise max_skus (at most 100).` } : {}),
          ...(token ? { incomplete: `Only the first ${BILLING_PAGES} pages of SKUs were read.` } : {}),
          skus,
        };
      },
    }),
  ];
}

/**
 * Read wrappers for the 17 official Cloud MCP read names that have no named tool of their own (five Logging and twelve
 * Cloud Billing). All use the read scopes Discovery lists for the underlying GET methods.
 */
export function cloudReadFamilyTools(call: CloudCall, maxResultChars = 25_000): ToolDef[] {
  const enc = encodeURIComponent;
  const accountId = z.string().regex(BILLING_ACCOUNT_RE, 'billing_account looks like 012345-6789AB-CDEF01.');
  const accountOf = (value: string): string => (BILLING_ACCOUNT_RE.exec(value) as RegExpExecArray)[2] as string;
  const next = (token: string | undefined): Record<string, string> => (token ? { next_page_token: token } : {});
  const tokenQuery = (token: string | undefined): { pageToken: string | undefined } => ({ pageToken: token });

  const bucketRow = (b: { name?: string; description?: string; location?: string; retentionDays?: number; locked?: boolean }) => ({
    name: b.name,
    id: lastPart(b.name),
    description: b.description,
    location: b.location,
    ...(b.retentionDays !== undefined ? { retention_days: b.retentionDays } : {}),
    ...(b.locked ? { locked: true } : {}),
  });
  const viewRow = (v: { name?: string; description?: string }) => ({ name: v.name, id: lastPart(v.name), description: v.description });
  const serviceRow = (s: { serviceId?: string; displayName?: string }) => ({ service_id: s.serviceId, display_name: s.displayName });
  const groupRow = (g: { name?: string; displayName?: string; description?: string }) => ({
    name: g.name,
    id: lastPart(g.name),
    display_name: g.displayName,
    description: g.description,
  });
  const skuRow = (s: { skuId?: string; description?: string; category?: { resourceFamily?: string; resourceGroup?: string; usageType?: string } }) => ({
    sku_id: s.skuId,
    description: s.description,
    resource_family: s.category?.resourceFamily,
    resource_group: s.category?.resourceGroup,
    usage_type: s.category?.usageType,
  });

  return [
    defineTool({
      name: 'logging_log_names_list',
      title: 'List Cloud Logging log names',
      description: `List the log names of a Logging parent (matches list_log_names in Google's Logging MCP server). Give parent as projects/P, folders/F, organizations/O or billingAccounts/B. Returns one compact log_name row per name and next_page_token; page_token continues where Google left off. No page_size is offered because no source available here documents a maximum: Google's server default is used.`,
      kind: 'read',
      scopes: LOGGING_READ_SCOPES,
      inputSchema: {
        parent: z.string().regex(PARENT_RE, 'parent looks like projects/P, folders/F, organizations/O or billingAccounts/B.').describe('The container whose log names to list.'),
        page_token: pageToken,
      },
      async handler({ parent, page_token }) {
        const res = await call<{ logNames?: string[]; nextPageToken?: string }>({
          url: `${resourcePath(LOGGING, parent)}/logs`,
          query: tokenQuery(page_token),
        });
        const names = res.data.logNames ?? [];
        return {
          parent,
          count: names.length,
          log_names: names.map((n) => ({ log_name: n, id: lastPart(n) })),
          ...next(res.data.nextPageToken),
        };
      },
    }),
    defineTool({
      name: 'logging_buckets',
      title: 'List or read Cloud Logging buckets',
      description: `List the log buckets of a project and location, or read one bucket (matches list_buckets and get_bucket in Google's Logging MCP server). Give parent such as projects/P/locations/global and bucket_id, or name for a full projects/P/locations/L/buckets/B resource. Lists return compact bucket rows and next_page_token; page_token continues where Google left off. No page_size is offered because no source available here documents a maximum: Google's server default is used.`,
      kind: 'read',
      scopes: LOGGING_READ_SCOPES,
      inputSchema: {
        parent: z.string().regex(LOCATION_PARENT_RE, 'parent looks like projects/P/locations/L.').optional().describe('The location whose buckets to list, or the parent of bucket_id.'),
        bucket_id: PATH_PART.optional().describe('One bucket in parent, to get instead of listing.'),
        name: z.string().regex(BUCKET_RE, 'name looks like projects/P/locations/L/buckets/B.').optional().describe('A full bucket resource name, instead of parent and bucket_id.'),
        page_token: pageToken,
      },
      async handler({ parent, bucket_id, name, page_token }) {
        if (name && (parent || bucket_id || page_token)) throw new Error('Give name, or parent with bucket_id or page_token, not both.');
        if (!name && !parent) throw new Error('logging_buckets needs parent (projects/P/locations/L), or name.');
        if (page_token && bucket_id) throw new Error('page_token continues a list; remove bucket_id to list buckets.');
        if (name || bucket_id) {
          const resource = name ?? `${parent}/buckets/${bucket_id}`;
          const res = await call<{ name?: string; description?: string; location?: string; retentionDays?: number; locked?: boolean }>({ url: resourcePath(LOGGING, resource) });
          return { bucket: bucketRow(res.data) };
        }
        const res = await call<{ buckets?: Array<{ name?: string; description?: string; location?: string; retentionDays?: number; locked?: boolean }>; nextPageToken?: string }>({
          url: `${resourcePath(LOGGING, parent as string)}/buckets`,
          query: tokenQuery(page_token),
        });
        const buckets = res.data.buckets ?? [];
        return {
          parent,
          count: buckets.length,
          buckets: buckets.map(bucketRow),
          ...next(res.data.nextPageToken),
        };
      },
    }),
    defineTool({
      name: 'logging_views',
      title: 'List or read Cloud Logging bucket views',
      description: `List the views of a log bucket, or read one view (matches list_views and get_view in Google's Logging MCP server). Give parent as projects/P/locations/L/buckets/B, with view_id for one view, or name for a full bucket view resource. Lists return compact view rows and next_page_token; page_token continues where Google left off. No page_size is offered because no source available here documents a maximum: Google's server default is used.`,
      kind: 'read',
      scopes: LOGGING_READ_SCOPES,
      inputSchema: {
        parent: z.string().regex(BUCKET_RE, 'parent looks like projects/P/locations/L/buckets/B.').optional().describe('The bucket whose views to list, or the parent of view_id.'),
        view_id: PATH_PART.optional().describe('One view in parent, to get instead of listing.'),
        name: z.string().regex(VIEW_RE, 'name looks like projects/P/locations/L/buckets/B/views/V.').optional().describe('A full view resource name, instead of parent and view_id.'),
        page_token: pageToken,
      },
      async handler({ parent, view_id, name, page_token }) {
        if (name && (parent || view_id || page_token)) throw new Error('Give name, or parent with view_id or page_token, not both.');
        if (!name && !parent) throw new Error('logging_views needs parent (projects/P/locations/L/buckets/B), or name.');
        if (page_token && view_id) throw new Error('page_token continues a list; remove view_id to list views.');
        if (name || view_id) {
          const resource = name ?? `${parent}/views/${view_id}`;
          const res = await call<{ name?: string; description?: string }>({ url: resourcePath(LOGGING, resource) });
          return { view: viewRow(res.data) };
        }
        const res = await call<{ views?: Array<{ name?: string; description?: string }>; nextPageToken?: string }>({
          url: `${resourcePath(LOGGING, parent as string)}/views`,
          query: tokenQuery(page_token),
        });
        const views = res.data.views ?? [];
        return {
          parent,
          count: views.length,
          views: views.map(viewRow),
          ...next(res.data.nextPageToken),
        };
      },
    }),
    defineTool({
      name: 'billing_account_services',
      title: 'List or read billing-account services',
      description: `List the services of a Cloud Billing account, or read one service (matches list_billing_account_services and get_billing_account_service in Google's Cloud Billing MCP server). Uses Cloud Billing v1beta. Lists return compact service rows and next_page_token; page_token continues where Google left off. No page_size is offered because no source available here documents a maximum: Google's server default is used.`,
      kind: 'read',
      scopes: BILLING_READ_SCOPES,
      inputSchema: {
        billing_account: accountId.describe('The billing account, for example 012345-6789AB-CDEF01.'),
        service: PATH_PART.optional().describe('One service id or resource name, to get instead of listing.'),
        page_token: pageToken,
      },
      async handler({ billing_account, service, page_token }) {
        if (service && page_token) throw new Error('page_token continues a list; remove service to list services.');
        const account = accountOf(billing_account);
        const base = `${BILLING_V1BETA}/billingAccounts/${enc(account)}/services`;
        if (service) {
          const res = await call<{ serviceId?: string; displayName?: string }>({ url: `${base}/${enc(service)}` });
          return { billing_account: account, service: serviceRow(res.data) };
        }
        const res = await call<{ services?: Array<{ serviceId?: string; displayName?: string }>; nextPageToken?: string }>({ url: base, query: tokenQuery(page_token) });
        const services = res.data.services ?? [];
        return {
          billing_account: account,
          count: services.length,
          services: services.map(serviceRow),
          ...next(res.data.nextPageToken),
        };
      },
    }),
    defineTool({
      name: 'billing_account_sku_groups',
      title: 'List or read billing-account SKU groups',
      description: `List the SKU groups of a Cloud Billing account, read one group, list the SKUs in a group, or read one of those SKUs (matches list_billing_account_sku_groups, get_billing_account_sku_group, list_billing_account_sku_group_skus and get_billing_account_sku_group_sku in Google's Cloud Billing MCP server). Uses Cloud Billing v1beta. Give group_id for a group; add list_skus to list its SKUs, or sku_id to read one. Lists return compact rows and next_page_token; page_token continues where Google left off. No page_size is offered because no source available here documents a maximum: Google's server default is used.`,
      kind: 'read',
      scopes: BILLING_READ_SCOPES,
      inputSchema: {
        billing_account: accountId,
        group_id: PATH_PART.optional().describe('One SKU group, to get it or its SKUs.'),
        sku_id: PATH_PART.optional().describe('One SKU in group_id, to get instead of listing.'),
        list_skus: z.boolean().optional().describe('List the SKUs of group_id instead of the groups.'),
        page_token: pageToken,
      },
      async handler({ billing_account, group_id, sku_id, list_skus, page_token }) {
        if (sku_id && !group_id) throw new Error('billing_account_sku_groups needs group_id with sku_id.');
        if (sku_id && list_skus) throw new Error('Give sku_id or list_skus, not both.');
        if (page_token && (group_id || sku_id) && !list_skus) throw new Error('page_token continues a list; remove group_id and sku_id when listing groups.');
        const account = accountOf(billing_account);
        const groups = `${BILLING_V1BETA}/billingAccounts/${enc(account)}/skuGroups`;
        if (sku_id) {
          const res = await call<{ skuId?: string; description?: string; category?: { resourceFamily?: string; resourceGroup?: string; usageType?: string } }>({
            url: `${groups}/${enc(group_id as string)}/skus/${enc(sku_id)}`,
          });
          return { billing_account: account, group_id, sku: skuRow(res.data) };
        }
        if (group_id && !list_skus) {
          const res = await call<{ name?: string; displayName?: string; description?: string }>({ url: `${groups}/${enc(group_id)}` });
          return { billing_account: account, group: groupRow(res.data) };
        }
        const url = group_id ? `${groups}/${enc(group_id)}/skus` : groups;
        const res = await call<{ skuGroups?: Array<{ name?: string; displayName?: string; description?: string }>; skus?: Array<{ skuId?: string; description?: string; category?: { resourceFamily?: string; resourceGroup?: string; usageType?: string } }>; nextPageToken?: string }>({
          url,
          query: tokenQuery(page_token),
        });
        if (group_id) {
          const skus = res.data.skus ?? [];
          return { billing_account: account, group_id, count: skus.length, skus: skus.map(skuRow), ...next(res.data.nextPageToken) };
        }
        const rows = res.data.skuGroups ?? [];
        return { billing_account: account, count: rows.length, sku_groups: rows.map(groupRow), ...next(res.data.nextPageToken) };
      },
    }),
    defineTool({
      name: 'billing_account_skus',
      title: 'List or read billing-account SKUs',
      description: `List the SKUs of a Cloud Billing account, or read one SKU (matches list_billing_account_skus and get_billing_account_sku in Google's Cloud Billing MCP server). Uses Cloud Billing v1beta; filter narrows a list. Returns compact SKU rows and next_page_token; page_token continues where Google left off. No page_size is offered because no source available here documents a maximum: Google's server default is used.`,
      kind: 'read',
      scopes: BILLING_READ_SCOPES,
      inputSchema: {
        billing_account: accountId,
        sku_id: z.string().regex(SKU_ID_RE, 'sku_id looks like D041-B8A1-6E0B.').optional().describe('One SKU, to get instead of listing.'),
        filter: z.string().min(1).optional().describe('A v1beta filter for the list, for example service="6F81-5844-456A".'),
        page_token: pageToken,
      },
      async handler({ billing_account, sku_id, filter, page_token }) {
        if (sku_id && (filter || page_token)) throw new Error('Give sku_id alone, or filter and page_token to list SKUs.');
        const account = accountOf(billing_account);
        const base = `${BILLING_V1BETA}/billingAccounts/${enc(account)}/skus`;
        if (sku_id) {
          const res = await call<{ skuId?: string; description?: string; category?: { resourceFamily?: string; resourceGroup?: string; usageType?: string } }>({ url: `${base}/${enc(sku_id)}` });
          return { billing_account: account, sku: skuRow(res.data) };
        }
        const res = await call<{ skus?: Array<{ skuId?: string; description?: string; category?: { resourceFamily?: string; resourceGroup?: string; usageType?: string } }>; nextPageToken?: string }>({
          url: base,
          query: { filter, ...tokenQuery(page_token) },
        });
        const skus = res.data.skus ?? [];
        return {
          billing_account: account,
          count: skus.length,
          skus: skus.map(skuRow),
          ...next(res.data.nextPageToken),
        };
      },
    }),
    defineTool({
      name: 'billing_sku_groups',
      title: 'List or read public SKU groups',
      description: `List publicly listed Cloud Billing SKU groups, read one group, list the SKUs in a group, or read one of those SKUs (matches list_sku_groups, get_sku_group, list_sku_group_skus and get_sku_group_sku in Google's Cloud Billing MCP server). Uses Cloud Billing v1beta. Give group_id for a group; add list_skus to list its SKUs, or sku_id to read one. Lists return compact rows and next_page_token; page_token continues where Google left off. No page_size is offered because no source available here documents a maximum: Google's server default is used.`,
      kind: 'read',
      scopes: BILLING_READ_SCOPES,
      inputSchema: {
        group_id: PATH_PART.optional().describe('One public SKU group, to get it or its SKUs.'),
        sku_id: PATH_PART.optional().describe('One SKU in group_id, to get instead of listing.'),
        list_skus: z.boolean().optional().describe('List the SKUs of group_id instead of the groups.'),
        page_token: pageToken,
      },
      async handler({ group_id, sku_id, list_skus, page_token }) {
        if (sku_id && !group_id) throw new Error('billing_sku_groups needs group_id with sku_id.');
        if (sku_id && list_skus) throw new Error('Give sku_id or list_skus, not both.');
        if (page_token && group_id && !list_skus) throw new Error('page_token continues a list; remove group_id when listing groups.');
        const groups = `${BILLING_V1BETA}/skuGroups`;
        if (sku_id) {
          const res = await call<{ skuId?: string; description?: string; category?: { resourceFamily?: string; resourceGroup?: string; usageType?: string } }>({
            url: `${groups}/${enc(group_id as string)}/skus/${enc(sku_id)}`,
          });
          return { group_id, sku: skuRow(res.data) };
        }
        if (group_id && !list_skus) {
          const res = await call<{ name?: string; displayName?: string; description?: string }>({ url: `${groups}/${enc(group_id)}` });
          return { group: groupRow(res.data) };
        }
        const res = await call<{ skuGroups?: Array<{ name?: string; displayName?: string; description?: string }>; skus?: Array<{ skuId?: string; description?: string; category?: { resourceFamily?: string; resourceGroup?: string; usageType?: string } }>; nextPageToken?: string }>({
          url: group_id ? `${groups}/${enc(group_id)}/skus` : groups,
          query: tokenQuery(page_token),
        });
        if (group_id) {
          const skus = res.data.skus ?? [];
          return { group_id, count: skus.length, skus: skus.map(skuRow), ...next(res.data.nextPageToken) };
        }
        const rows = res.data.skuGroups ?? [];
        return { count: rows.length, sku_groups: rows.map(groupRow), ...next(res.data.nextPageToken) };
      },
    }),

    // ---- Cloud Run v2, Compute Engine v1, Cloud SQL v1, GKE v1 curated read wrappers ----
    defineTool({
      name: 'cloudrun_services_list',
      title: 'List Cloud Run services',
      description:
        'List Cloud Run v2 services in a project across all locations (location "-") or one region: compact service names, URLs, ingress, latest ready revision and update times.',
      kind: 'read',
      scopes: RUN_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        location: z.string().min(1).optional().describe('Region such as us-central1, or omit ("-") for all locations.'),
        page_size: z.number().int().min(1).max(100).optional().describe('Maximum services per page (1-100).'),
        page_token: pageToken,
      },
      async handler({ project_id, location, page_size, page_token }) {
        const loc = location ?? '-';
        const res = await call<{
          services?: Array<{
            name?: string;
            uri?: string;
            ingress?: string;
            latestReadyRevision?: string;
            creator?: string;
            updateTime?: string;
          }>;
          nextPageToken?: string;
        }>({
          url: `${RUN_V2}/projects/${enc(project_id)}/locations/${enc(loc)}/services`,
          query: { pageSize: page_size, pageToken: page_token },
        });
        const services = (res.data.services ?? []).map((s) => ({
          name: s.name,
          id: lastPart(s.name),
          uri: s.uri,
          ingress: s.ingress,
          latest_ready_revision: lastPart(s.latestReadyRevision),
          update_time: s.updateTime,
        }));
        return fitItems(
          { project_id, location: loc, count: services.length, services, ...next(res.data.nextPageToken) },
          'services',
          maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} services; lower page_size or specify a location.` }),
        );
      },
    }),
    defineTool({
      name: 'cloudrun_service_get',
      title: 'Get Cloud Run service details',
      description:
        'Read one Cloud Run v2 service by full resource name (projects/P/locations/L/services/S) or project_id + location + service_id: URL, ingress, traffic targets, container images and conditions.',
      kind: 'read',
      scopes: RUN_READ_SCOPES,
      inputSchema: {
        name: z.string().regex(/^projects\/[^/]+\/locations\/[^/]+\/services\/[^/]+$/, 'name looks like projects/P/locations/L/services/S.').optional(),
        project_id: projectId.optional(),
        location: z.string().min(1).optional(),
        service_id: PATH_PART.optional(),
      },
      async handler({ name, project_id, location, service_id }) {
        if (name && (project_id || location || service_id)) throw new Error('Give name alone, or project_id, location and service_id.');
        const path = name ?? (project_id && location && service_id ? `projects/${enc(project_id)}/locations/${enc(location)}/services/${enc(service_id)}` : undefined);
        if (!path) throw new Error('cloudrun_service_get needs name, or project_id + location + service_id.');
        const s = (
          await call<{
            name?: string;
            uri?: string;
            ingress?: string;
            launchStage?: string;
            latestReadyRevision?: string;
            trafficStatuses?: Array<{ type?: string; revision?: string; percent?: number; tag?: string }>;
            template?: { containers?: Array<{ image?: string; ports?: Array<{ containerPort?: number }> }>; scaling?: { minInstanceCount?: number; maxInstanceCount?: number } };
            terminalCondition?: { type?: string; state?: string; message?: string };
            updateTime?: string;
          }>({ url: `${RUN_V2}/${path}` })
        ).data;
        return {
          name: s.name,
          uri: s.uri,
          ingress: s.ingress,
          launch_stage: s.launchStage,
          latest_ready_revision: s.latestReadyRevision,
          traffic: (s.trafficStatuses ?? []).map((t) => ({ revision: lastPart(t.revision), percent: t.percent, type: t.type, ...(t.tag ? { tag: t.tag } : {}) })),
          containers: (s.template?.containers ?? []).map((c) => ({ image: c.image, ports: (c.ports ?? []).map((p) => p.containerPort) })),
          scaling: s.template?.scaling,
          terminal_condition: s.terminalCondition,
          update_time: s.updateTime,
        };
      },
    }),
    defineTool({
      name: 'compute_instances_list',
      title: 'List Compute Engine VM instances',
      description:
        'List Compute Engine v1 VM instances across all zones (omit zone) or inside one zone: compact name, zone, machineType, status, internal/external IPs and creationTimestamp.',
      kind: 'read',
      scopes: COMPUTE_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        zone: z.string().min(1).optional().describe('Zone such as us-central1-a. Omit to aggregate across all zones.'),
        filter: z.string().min(1).optional().describe('Compute API filter expression, such as status="RUNNING".'),
        max_results: z.number().int().min(1).max(500).optional().describe('Maximum items per page (1-500).'),
        page_token: pageToken,
      },
      async handler({ project_id, zone, filter, max_results, page_token }) {
        type Vm = {
          id?: string;
          name?: string;
          zone?: string;
          machineType?: string;
          status?: string;
          networkInterfaces?: Array<{ networkIP?: string; accessConfigs?: Array<{ natIP?: string }> }>;
          creationTimestamp?: string;
        };
        const summarizeVm = (v: Vm) => ({
          id: v.id,
          name: v.name,
          zone: lastPart(v.zone),
          machine_type: lastPart(v.machineType),
          status: v.status,
          internal_ips: (v.networkInterfaces ?? []).map((n) => n.networkIP).filter(Boolean),
          external_ips: (v.networkInterfaces ?? []).flatMap((n) => (n.accessConfigs ?? []).map((a) => a.natIP)).filter(Boolean),
          creation_timestamp: v.creationTimestamp,
        });
        if (zone) {
          const res = await call<{ items?: Vm[]; nextPageToken?: string }>({
            url: `${COMPUTE_V1}/projects/${enc(project_id)}/zones/${enc(zone)}/instances`,
            query: { filter, maxResults: max_results, pageToken: page_token },
          });
          const instances = (res.data.items ?? []).map(summarizeVm);
          return fitItems(
            { project_id, zone, count: instances.length, instances, ...next(res.data.nextPageToken) },
            'instances',
            maxResultChars,
            (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} instances; lower max_results or filter.` }),
          );
        }
        const res = await call<{ items?: Record<string, { instances?: Vm[] }>; nextPageToken?: string }>({
          url: `${COMPUTE_V1}/projects/${enc(project_id)}/aggregated/instances`,
          query: { filter, maxResults: max_results, pageToken: page_token },
        });
        const instances = Object.values(res.data.items ?? {}).flatMap((scope) => (scope.instances ?? []).map(summarizeVm));
        return fitItems(
          { project_id, count: instances.length, instances, ...next(res.data.nextPageToken) },
          'instances',
          maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} instances; pass zone or filter.` }),
        );
      },
    }),
    defineTool({
      name: 'compute_instance_get',
      title: 'Get Compute Engine VM details',
      description: 'Read one Compute Engine v1 VM instance: machine type, status, IPs, attached disks, service accounts and labels.',
      kind: 'read',
      scopes: COMPUTE_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        zone: z.string().min(1).describe('Compute zone such as us-central1-a.'),
        instance: PATH_PART.describe('VM instance name.'),
      },
      async handler({ project_id, zone, instance }) {
        const v = (
          await call<{
            id?: string;
            name?: string;
            zone?: string;
            machineType?: string;
            status?: string;
            networkInterfaces?: Array<{ network?: string; subnetwork?: string; networkIP?: string; accessConfigs?: Array<{ natIP?: string; type?: string }> }>;
            disks?: Array<{ deviceName?: string; boot?: boolean; diskSizeGb?: string; mode?: string }>;
            serviceAccounts?: Array<{ email?: string; scopes?: string[] }>;
            labels?: Record<string, string>;
            creationTimestamp?: string;
          }>({ url: `${COMPUTE_V1}/projects/${enc(project_id)}/zones/${enc(zone)}/instances/${enc(instance)}` })
        ).data;
        return {
          id: v.id,
          name: v.name,
          zone: lastPart(v.zone),
          machine_type: lastPart(v.machineType),
          status: v.status,
          network_interfaces: (v.networkInterfaces ?? []).map((n) => ({
            network: lastPart(n.network),
            subnetwork: lastPart(n.subnetwork),
            internal_ip: n.networkIP,
            external_ips: (n.accessConfigs ?? []).map((a) => a.natIP).filter(Boolean),
          })),
          disks: (v.disks ?? []).map((d) => ({ device_name: d.deviceName, boot: d.boot ?? false, size_gb: d.diskSizeGb, mode: d.mode })),
          service_accounts: (v.serviceAccounts ?? []).map((s) => s.email),
          labels: v.labels,
          creation_timestamp: v.creationTimestamp,
        };
      },
    }),
    defineTool({
      name: 'sql_instances_list',
      title: 'List Cloud SQL instances',
      description:
        'List Cloud SQL Admin v1 database instances in a project: compact name, databaseVersion, region, tier, state, connectionName and IP addresses. Requires sqlservice.admin or cloud-platform (not covered by readonly login).',
      kind: 'read',
      scopes: SQL_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        filter: z.string().min(1).optional().describe('Optional filter expression, e.g. state:RUNNABLE.'),
        max_results: z.number().int().min(1).max(1000).optional(),
        page_token: pageToken,
      },
      async handler({ project_id, filter, max_results, page_token }) {
        const res = await call<{
          items?: Array<{
            name?: string;
            databaseVersion?: string;
            region?: string;
            gceZone?: string;
            state?: string;
            connectionName?: string;
            settings?: { tier?: string };
            ipAddresses?: Array<{ type?: string; ipAddress?: string }>;
          }>;
          nextPageToken?: string;
        }>({
          url: `${SQLADMIN_V1}/projects/${enc(project_id)}/instances`,
          query: { filter, maxResults: max_results, pageToken: page_token },
        });
        const instances = (res.data.items ?? []).map((i) => ({
          name: i.name,
          database_version: i.databaseVersion,
          region: i.region,
          zone: i.gceZone,
          tier: i.settings?.tier,
          state: i.state,
          connection_name: i.connectionName,
          ip_addresses: i.ipAddresses,
        }));
        return fitItems(
          { project_id, count: instances.length, instances, ...next(res.data.nextPageToken) },
          'instances',
          maxResultChars,
          (shown, total) => ({ how_to_continue: `Showing ${shown} of ${total} SQL instances; lower max_results or pass filter.` }),
        );
      },
    }),
    defineTool({
      name: 'sql_instance_get',
      title: 'Get Cloud SQL instance details',
      description:
        'Read one Cloud SQL Admin v1 instance: databaseVersion, region, state, connectionName, IP addresses, tier, availabilityType and backup status. Requires sqlservice.admin or cloud-platform.',
      kind: 'read',
      scopes: SQL_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        instance: PATH_PART.describe('Cloud SQL instance ID.'),
      },
      async handler({ project_id, instance }) {
        const i = (
          await call<{
            name?: string;
            databaseVersion?: string;
            region?: string;
            gceZone?: string;
            state?: string;
            connectionName?: string;
            createTime?: string;
            ipAddresses?: Array<{ type?: string; ipAddress?: string }>;
            settings?: { tier?: string; availabilityType?: string; backupConfiguration?: { enabled?: boolean } };
          }>({ url: `${SQLADMIN_V1}/projects/${enc(project_id)}/instances/${enc(instance)}` })
        ).data;
        return {
          name: i.name,
          database_version: i.databaseVersion,
          region: i.region,
          zone: i.gceZone,
          state: i.state,
          connection_name: i.connectionName,
          ip_addresses: i.ipAddresses,
          settings: {
            tier: i.settings?.tier,
            availability_type: i.settings?.availabilityType,
            backup_enabled: i.settings?.backupConfiguration?.enabled,
          },
          create_time: i.createTime,
        };
      },
    }),
    defineTool({
      name: 'gke_clusters_list',
      title: 'List GKE Kubernetes clusters',
      description:
        'List GKE clusters in a project across all locations (location "-") or one region/zone: compact name, location, status, endpoint, Kubernetes version, node count and Autopilot status.',
      kind: 'read',
      scopes: GKE_READ_SCOPES,
      inputSchema: {
        project_id: projectId,
        location: z.string().min(1).optional().describe('Region or zone, or omit ("-") for all locations.'),
      },
      async handler({ project_id, location }) {
        const loc = location ?? '-';
        const res = await call<{
          clusters?: Array<{
            name?: string;
            location?: string;
            status?: string;
            endpoint?: string;
            currentMasterVersion?: string;
            currentNodeCount?: number;
            autopilot?: { enabled?: boolean };
            network?: string;
            subnetwork?: string;
          }>;
          missingZones?: string[];
        }>({ url: `${CONTAINER_V1}/projects/${enc(project_id)}/locations/${enc(loc)}/clusters` });
        const clusters = (res.data.clusters ?? []).map((c) => ({
          name: c.name,
          location: c.location,
          status: c.status,
          endpoint: c.endpoint,
          master_version: c.currentMasterVersion,
          node_count: c.currentNodeCount,
          autopilot: c.autopilot?.enabled ?? false,
          network: c.network,
          subnetwork: c.subnetwork,
        }));
        return {
          project_id,
          location: loc,
          count: clusters.length,
          clusters,
          ...(res.data.missingZones?.length ? { missing_zones: res.data.missingZones } : {}),
        };
      },
    }),
    defineTool({
      name: 'gke_cluster_get',
      title: 'Get GKE Kubernetes cluster details',
      description:
        'Read one GKE v1 cluster by full resource name (projects/P/locations/L/clusters/C) or project_id + location + cluster_id: status, endpoint, version, Autopilot and node pools.',
      kind: 'read',
      scopes: GKE_READ_SCOPES,
      inputSchema: {
        name: z.string().regex(/^projects\/[^/]+\/locations\/[^/]+\/clusters\/[^/]+$/, 'name looks like projects/P/locations/L/clusters/C.').optional(),
        project_id: projectId.optional(),
        location: z.string().min(1).optional(),
        cluster_id: PATH_PART.optional(),
      },
      async handler({ name, project_id, location, cluster_id }) {
        if (name && (project_id || location || cluster_id)) throw new Error('Give name alone, or project_id, location and cluster_id.');
        const path = name ?? (project_id && location && cluster_id ? `projects/${enc(project_id)}/locations/${enc(location)}/clusters/${enc(cluster_id)}` : undefined);
        if (!path) throw new Error('gke_cluster_get needs name, or project_id + location + cluster_id.');
        const c = (
          await call<{
            name?: string;
            location?: string;
            status?: string;
            endpoint?: string;
            currentMasterVersion?: string;
            currentNodeCount?: number;
            autopilot?: { enabled?: boolean };
            nodePools?: Array<{ name?: string; version?: string; status?: string; initialNodeCount?: number; config?: { machineType?: string } }>;
            createTime?: string;
          }>({ url: `${CONTAINER_V1}/${path}` })
        ).data;
        return {
          name: c.name,
          location: c.location,
          status: c.status,
          endpoint: c.endpoint,
          master_version: c.currentMasterVersion,
          node_count: c.currentNodeCount,
          autopilot: c.autopilot?.enabled ?? false,
          node_pools: (c.nodePools ?? []).map((np) => ({
            name: np.name,
            version: np.version,
            status: np.status,
            initial_node_count: np.initialNodeCount,
            machine_type: np.config?.machineType,
          })),
          create_time: c.createTime,
        };
      },
    }),
  ];
}
