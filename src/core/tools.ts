import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z, type ZodRawShape } from 'zod';
import { loadConfig, verboseOn, type RuntimeConfig } from './config.js';
import {
  AccountChoiceError,
  AuthRequiredError,
  GrantExpiredError,
  LOGIN_LIFETIME_NOTE,
  UnknownAccountError,
  forgetAdcClients,
  forgetAdminClients,
  forgetServiceAccountClients,
  forgetUserClients,
  grantedScopes,
  isLoggedIn,
  loadUserTokens,
  loginSourceOf,
  readAdminScopeFile,
  removeUserTokens,
  tokenStatus,
  type AuthKind,
} from './auth.js';
import { existsSync } from 'node:fs';
import { accountEmailOf, accountNames, defaultAccount, listAccounts, otherGroupsWithAccount, setDefaultAccount } from './accounts.js';
import { requestedAccount, withAccount } from './account-context.js';
import { revokeGrant, withIdentityScope } from './grant-check.js';
import { createGate, createRuntimeGate, type GateFn } from './approval.js';
import { setToolAliasLookup } from './policy.js';
import { aliasTransport } from './alias-transport.js';
import { toolAliasesFrom, type ToolAliases } from './tool-aliases.js';
import { renamesForServer } from './discovery/tool-names.js';
import { toolMapFromDefs } from './dump.js';
import { serverHealth } from './health.js';
import { createSignIn, runGsmCommand, type SignInMethod, type SignInProfile } from './inchat-login.js';
import { streetViewOverride } from './credential-route.js';
import { findGcloud } from './adc.js';
import { apiOfMethod, notCoveredBy, notCoveredLine, policyFields, resolveScopes, serverPreferFields, type Requirement } from './scopes.js';
import { fileURLToPath } from 'node:url';
import { loadRegistry, serverByName, type AuthGroup, type ScopePolicy } from './registry.js';
import { invocation, invocationFor, setInvocation } from './invocation.js';
import { selectToolset, type ServerToolsets, type ToolOrigin, type Toolset, type ToolsetSelection } from './toolset.js';
import { settleWithin, TARGET_PREVIEW_KEY, TARGET_READ_TIMEOUT_MS } from './target-preview.js';
import { pageSizeArgOf, shapeResult, type ShapeOptions } from './result-shape.js';
import { serverInstructions } from './instructions.js';
import { decide, loadPolicyFile, riskFromKind, type Policy } from './policy.js';
import { customerIdOf } from './ads.js';
import { guidePrompts, guideResources } from './server-guides.js';

/**
 * The arguments shown in a static write approval. A generated Ads tool that takes a per-call manager shows its
 * normalized digits; every other tool, and any call that omits the argument, shows exactly the original arguments.
 */
export function approvalArgsWithManager(tool: Pick<ToolDef, 'loginCustomerArg'>, rawArgs: Record<string, unknown>, shown: unknown): unknown {
  const arg = tool.loginCustomerArg;
  if (arg === undefined || rawArgs[arg] === undefined) return shown;
  return { ...(shown as Record<string, unknown>), [arg]: customerIdOf(rawArgs[arg] as string | number, arg) };
}

/** A read-only MCP reference resource mounted by a server regardless of login or toolset. */
export interface ResourceDef {
  name: string;
  uri: string;
  title: string;
  description: string;
  mimeType: string;
  read: () => Promise<string> | string;
}

/** An MCP workflow prompt mounted by a server regardless of login or toolset. */
export interface PromptDef {
  name: string;
  title: string;
  description: string;
  argsSchema?: Record<string, z.ZodType<string | undefined>>;
  messages: (args: Record<string, string | undefined>) => Promise<string> | string;
}

/**
 * Exact argv `auth_setup_admin` passes to the plugin CLI. Pure: absent or unknown profile keeps the readonly default.
 */
export function setupAdminArgs(rawArgs: Record<string, unknown>, serverName: string, toolset: Toolset): string[] {
  const profile = rawArgs.profile === 'readwrite' || rawArgs.profile === 'full' ? rawArgs.profile : 'readonly';
  const args = ['setup-admin', '--subject', String(rawArgs.subject), '--key-file', String(rawArgs.key_file), '--profile', profile, '--servers', serverName];
  if (rawArgs.replace === true) args.push('--replace');
  if (toolset !== 'all') args.push(`--toolset=${toolset}`);
  return args;
}

/**
 * Offline admin readiness mirroring getAuthClient: stored setup wins field by field (no fallback from stored key path
 * to env key path); a setup whose key file is gone is not ready. Key contents are never read.
 */
export function adminReady(cfg: RuntimeConfig): boolean {
  const stored = readAdminScopeFile(cfg);
  const keyFile = stored?.keyFile ?? cfg.serviceAccountKeyFile;
  const subject = stored?.subject ?? cfg.adminSubject;
  return (
    typeof keyFile === 'string' &&
    keyFile.trim() !== '' &&
    typeof subject === 'string' &&
    subject.trim() !== '' &&
    existsSync(keyFile)
  );
}

const ADMIN_SETUP_TOOLS: ReadonlySet<string> = new Set(['health', 'auth_setup_admin']);

/**
 * read        : safe, always registered and never gated.
 * write       : creates or changes data. Registered only when GSM_ALLOW_WRITES=true.
 *               runServer asks the gate before the handler runs.
 * destructive : deletes, disables or sends. Registered like write, and gated like write.
 *               The gate asks the user in every case, even when the hook is active.
 * dynamic     : always registered. The handler calls ctx.gate for each concrete action
 *               (the gateway's api_call). runServer does not gate it beforehand.
 */
export type ActionKind = 'read' | 'write' | 'destructive';
export type ToolKind = ActionKind | 'dynamic';

/** One action a handler wants to run. The gate decides whether it may run, and asks the user when needed. */
export interface GateInput {
  kind: ActionKind;
  /** What the action acts on: the tool name, or the method id for the gateway. */
  target: string;
  /** The API method id, when there is one. Policy rules match it as well as the target. */
  methodId?: string;
  /** The arguments of the action. Secrets are redacted before they are shown or logged. */
  args?: unknown;
}

export interface ToolContext {
  /** Asks for approval of one action. Resolves when it may run; throws DeniedError or ApprovalUnavailableError otherwise. */
  gate(input: GateInput): Promise<void>;
  /** The scopes the stored login holds, read at each access. null when not logged in or unknown. */
  readonly grantedScopes: string[] | null;
  /** True when the stored grant holds at least one of these scopes. An empty list is always true, and so is an unknown grant. */
  hasScope(anyOf: string[]): boolean;
}

/** What a tool's prepare step worked out: the exact action, and what the approval shows of it. */
export interface PreparedAction {
  /** Shown in the approval in place of the raw arguments (and hashed into the audit line). */
  preview: unknown;
}

export interface ToolDef<A extends ZodRawShape = ZodRawShape> {
  name: string;
  title: string;
  description: string;
  kind: ToolKind;
  inputSchema: A;
  /**
   * OAuth scopes that grant this tool. Any one of them is enough (any-of). A tool
   * with no scope requirement leaves this undefined, and is always registered.
   */
  scopes?: string[];
  /** The API method id, when the tool runs one generated method. Used by policy rules and tool-map validation. */
  methodId?: string;
  /** Optional API name (e.g. 'keep') for scopePolicy attribution on curated tools that have no generated methodId. */
  api?: string;
  /**
   * Runs the action. Throw to report an error to the model. `prepared` is the result of prepare, when the tool has one
   * and runServer ran it; a handler called without it works the action out itself.
   */
  handler(args: z.infer<z.ZodObject<A>>, ctx: ToolContext, prepared?: PreparedAction): Promise<unknown>;
  /**
   * Optional, for a write or destructive tool whose exact effect takes reads to show: the recipients of a reply, the
   * names and sizes of attached files. runServer calls it with the call's account before the gate, shows its preview in
   * the approval in place of the raw arguments, and hands the result to the handler, so the action that runs is the one
   * that was approved. It must change nothing. It never replaces the gate: the gate still runs before the handler.
   */
  prepare?(args: z.infer<z.ZodObject<A>>, ctx: ToolContext): Promise<PreparedAction>;
  /**
   * Optional, for a write tool whose arguments decide whether one call meets the destructive rule (docs/SECURITY.md): it
   * sends a message, invitation or notification to other people, or replaces a whole object. True for such a call, and
   * runServer gates that call as destructive, so it asks even under confirmation destructive-only. It only raises a write
   * to destructive and never lowers a kind. The tool map, the hook and the annotations keep the tool's own kind.
   */
  destructiveWhen?(args: z.infer<z.ZodObject<A>>): boolean;
  /**
   * Optional, for a generated write or destructive tool whose method names one resource that a GET of the same API reads
   * (src/core/target-preview.ts): reads that resource with the call's account and returns a few fields that name it.
   * runServer adds them to the approval's arguments under TARGET_PREVIEW_KEY, when the server's form may be shown for the
   * call. It is a read and changes nothing; the handler and what it sends are not changed. When it returns nothing, fails
   * or is slow, the approval shows the raw arguments, as before.
   */
  describeTarget?(args: z.infer<z.ZodObject<A>>, ctx: ToolContext): Promise<Record<string, string> | undefined>;
  /** Optional metadata: what a destructive action would do, for describe output. The gate does not use it. */
  preview?(args: z.infer<z.ZodObject<A>>): Promise<unknown> | unknown;
  /**
   * The name of a synthetic, per-call manager argument shown (normalized) in the approval of a generated Ads write.
   * Set only on generated Ads tools; runServer's static write gate uses it before the handler runs. Dynamic Ads writes
   * put the same value in their handler's ctx.gate call instead.
   */
  loginCustomerArg?: string;
  /**
   * Where the tool comes from (curated module, Discovery document or gateway), set where a server's tools are assembled
   * (withOrigin in toolset.ts). The curated toolset reads it. Never shown to the client.
   */
  origin?: ToolOrigin;
  /**
   * The idempotentHint annotation: true when a second call with the same arguments has no further effect on Google's
   * data. Unset, it is true for a read and false otherwise. A hint for the client only; the gate never reads it.
   */
  idempotent?: boolean;
  /**
   * The openWorldHint annotation: false for a tool that reads only local data and sends nothing to Google. Unset, it is
   * true: the tool calls a Google API. A hint for the client only; the gate never reads it.
   */
  openWorld?: boolean;
}

/** The four MCP tool annotation hints (schema 2025-11-25): readOnlyHint, destructiveHint, idempotentHint, openWorldHint. */
export interface ToolHints {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

/**
 * The annotations of a tool from a server's buildTools. readOnlyHint and destructiveHint follow the kind, as before
 * 1.24.3 (a dynamic tool may delete, so it is marked destructive); idempotentHint and openWorldHint come from the tool's
 * declaration, else from its kind (see ToolDef). The kind alone decides what the gate does; these are hints.
 */
export function toolAnnotations(tool: Pick<ToolDef, 'kind' | 'idempotent' | 'openWorld'>): ToolHints {
  return {
    readOnlyHint: tool.kind === 'read',
    destructiveHint: tool.kind === 'destructive' || tool.kind === 'dynamic',
    idempotentHint: tool.idempotent ?? tool.kind === 'read',
    openWorldHint: tool.openWorld ?? true,
  };
}

/**
 * The annotations of the runtime tools runServer adds. Each one manages this machine's sign-in. openWorldHint is true
 * for the three that can send a request to Google: health (with live: true it asks Google whether the login works),
 * auth_login (the sign-in at Google) and account_remove (the revoke at Google). destructiveHint is true where a call can
 * remove or replace what is stored here: a saved client (force), an admin setup (replace), a service account setup
 * (remove), an account.
 */
export const RUNTIME_TOOL_HINTS: Readonly<Record<string, ToolHints>> = {
  health: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  auth_status: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  accounts_list: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  auth_setup_client: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  auth_login: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  account_set_default: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  account_remove: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  auth_setup_admin: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  auth_setup_service_account: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
};

/**
 * Claude Code's tools/list marker for a tool whose permission prompt must reach a person on every call: "Claude Code
 * shows that tool's permission prompt on every call, even in acceptEdits, auto, and bypassPermissions permission modes,
 * and doesn't offer a "don't ask again" option for it. Allow rules that match the tool don't skip the prompt either"
 * (code.claude.com/docs/en/mcp, "Require approval for a specific tool"). Other clients ignore it.
 */
export const REQUIRES_USER_INTERACTION = 'anthropic/requiresUserInteraction';

/**
 * True for a destructive tool that this server's gate would ask about by default: decide() with the policy file and the
 * confirmation setting, as createGate decides (approval.ts), says ask. Its tools/list entry then carries
 * REQUIRES_USER_INTERACTION, so Claude Code's own prompt cannot be skipped by a mode, an allow rule or a hook that timed
 * out, and the call still reaches the person. Under confirmation off, or with a policy rule that allows (or denies) the
 * tool, it is false, so nothing new asks. policy undefined: the policy file could not be read, and the gate asks then.
 * The marker never changes what the gate or the hook decide; it is a hint for the client.
 */
export function requiresUserInteraction(
  tool: Pick<ToolDef, 'name' | 'kind' | 'methodId'>,
  policy: Policy | undefined,
  cfg: Pick<RuntimeConfig, 'confirmation' | 'confirmationFromEnv'>,
): boolean {
  if (tool.kind !== 'destructive') return false;
  if (policy === undefined) return true;
  const verdict = decide({
    toolName: tool.name,
    methodId: tool.methodId,
    risk: riskFromKind('destructive'),
    policy,
    confirmationEnvOverride: cfg.confirmationFromEnv ? cfg.confirmation : undefined,
  });
  return verdict.decision === 'ask';
}

/** The hints of one runtime tool. A name missing from the table is a programming error, so it throws at start. */
function runtimeHints(name: string): ToolHints {
  const hints = RUNTIME_TOOL_HINTS[name];
  if (!hints) throw new Error(`No annotation hints for the runtime tool ${name}`);
  return { ...hints };
}

/**
 * The kind the gate uses for one call of a write or destructive tool: destructive when the tool is a write whose
 * destructiveWhen says so for these arguments (the account argument already taken out), else the tool's own kind.
 */
export function callKind(tool: Pick<ToolDef, 'kind' | 'destructiveWhen'>, args: Record<string, unknown>): ActionKind {
  if (tool.kind === 'write' && tool.destructiveWhen?.(args as never) === true) return 'destructive';
  return tool.kind as ActionKind;
}

/**
 * False when the server's approval form cannot be shown for a call of this kind: a change while the plugin's hook is
 * active (the hook asks about changes), and the settings that never ask (confirmation off; a change under
 * destructive-only). Used only to skip a target preview read that nobody would see. The gate decides as before.
 */
export function formMayShow(kind: ActionKind, cfg: Pick<RuntimeConfig, 'hookActive' | 'confirmation' | 'confirmationFromEnv'>): boolean {
  if (kind === 'write' && cfg.hookActive) return false;
  if (cfg.confirmationFromEnv && cfg.confirmation === 'off') return false;
  if (cfg.confirmationFromEnv && cfg.confirmation === 'destructive-only' && kind === 'write') return false;
  return true;
}

/** Wraps a tool definition as the model should see it: a typed schema and the same descriptions. */
export function defineTool<A extends ZodRawShape>(def: ToolDef<A>): ToolDef<A> {
  return def;
}

/**
 * A tool result as text: compact JSON within maxChars characters (GSM_MAX_RESULT_CHARS), paging and count fields first,
 * cut at whole items with a truncated object when it is longer (src/core/result-shape.ts). Always valid JSON.
 */
export function asJson(data: unknown, maxChars: number, opts: ShapeOptions = {}): CallToolResult {
  return { content: [{ type: 'text', text: shapeResult(data, maxChars, opts) }] };
}

/** The hint added to a missing-scope error. The admin group is set up with gsm setup-admin, not a login. */
export function scopeHint(group?: string): string {
  if (group === 'workspace-admin') {
    return `The token lacks a scope for this tool. Re-run ${invocation()} setup-admin with a broader profile: ${invocation()} setup-admin --subject <email> --key-file <file> --profile readwrite.`;
  }
  if (group === 'service-account') {
    return `The service account lacks a scope for this tool, or it is not added to the service in use. Check it in Play Console (Users and permissions) or Merchant Center (Users), then set the key up again: ${invocation()} setup-service-account --key-file <file>.`;
  }
  return `The token lacks a scope for this tool. Log in again with a broader profile: ${invocation()} login ${group ?? '<group>'} --profile readwrite.`;
}

/** A 403 that says the token lacks a scope: reason insufficientPermissions, or a message about insufficient scopes. */
function lacksScope(status: unknown, reason: string | undefined, message: string, err: { response?: { data?: unknown } }): boolean {
  if (String(status) !== '403') return false;
  if (reason === 'insufficientPermissions') return true;
  if (/insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(message)) return true;
  return /ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(JSON.stringify(err.response?.data ?? ''));
}

/**
 * The cause of an error, as " | cause: ..." in verbose mode (GSM_VERBOSE=1) and empty otherwise. A gsm message
 * such as "Not logged in" hides Google's own text, which is kept as the cause for the user who asks for it.
 */
function causeSuffix(err: unknown): string {
  if (!verboseOn()) return '';
  const cause = (err as { cause?: unknown } | null)?.cause;
  const text = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  return text ? ` | cause: ${text}` : '';
}

export function describeError(err: unknown, group?: string): string {
  if (
    err instanceof AuthRequiredError ||
    err instanceof GrantExpiredError ||
    err instanceof UnknownAccountError ||
    err instanceof AccountChoiceError
  ) {
    return err.message + causeSuffix(err);
  }
  // googleapis errors carry status code and a Google-formatted message.
  const e = err as { code?: number; status?: number; message?: string; errors?: Array<{ reason?: string }>; response?: { data?: unknown } };
  const status = e?.code ?? e?.status;
  const reason = e?.errors?.[0]?.reason;
  const base = e?.message ?? String(err);
  const parts = [status ? `HTTP ${status}` : null, reason ? `reason=${reason}` : null, base];
  if (lacksScope(status, reason, base, e ?? {})) parts.push(scopeHint(group));
  return parts.filter(Boolean).join(' | ') + causeSuffix(err);
}

/**
 * Runtime gating. A tool is registered when it has no scopes, when the grant is
 * unknown (null: not logged in), or when the grant holds at least one of its scopes.
 */
export function isGranted(tool: { scopes?: readonly string[] }, granted: readonly string[] | null): boolean {
  if (granted === null || !tool.scopes || tool.scopes.length === 0) return true;
  return tool.scopes.some((scope) => granted.includes(scope));
}

/** The scope policy of a server, from the server map. Undefined when it has none or the map cannot be read. */
function scopePolicyOf(serverName: string): ScopePolicy | undefined {
  try {
    return serverByName(loadRegistry(), serverName).scopePolicy;
  } catch {
    // groupOf reports an unreadable map already.
    return undefined;
  }
}

/** The listed toolsets of a server, from the server map. Undefined when it lists none or the map cannot be read. */
function toolsetsOf(serverName: string): ServerToolsets | undefined {
  try {
    return serverByName(loadRegistry(), serverName).toolsets;
  } catch {
    // groupOf reports an unreadable map already.
    return undefined;
  }
}

/** The toolset part of the health report: only when a toolset other than all was asked for, so the default report is unchanged. */
function toolsetReport(selection: ToolsetSelection<unknown>): Record<string, unknown> | undefined {
  if (selection.requested === 'all') return undefined;
  return {
    requested: selection.requested,
    effective: selection.effective,
    outsideToolset: selection.outside,
    ...(selection.note !== undefined ? { note: selection.note } : {}),
  };
}

/** What the server's product covers: its plugin's description in the server map. Undefined when the map cannot be read. */
function productDescriptionOf(serverName: string): string | undefined {
  try {
    const reg = loadRegistry();
    return reg.plugins[serverByName(reg, serverName).plugin];
  } catch {
    // groupOf reports an unreadable map already.
    return undefined;
  }
}

/** The auth group of a server, from the server map. Undefined (no scope filtering) when the map cannot be read. */
function groupOf(serverName: string): AuthGroup | undefined {
  try {
    return serverByName(loadRegistry(), serverName).group;
  } catch (err) {
    process.stderr.write(`[${serverName}] tool scopes are not checked: ${(err as Error).message}\n`);
    return undefined;
  }
}

/**
 * Prints the tool map as JSON and exits 0. No transport is connected. Writes are
 * included, so the hook can classify every tool the server could register.
 */
async function dumpTools(buildTools: (cfg: RuntimeConfig) => Promise<ToolDef[]> | ToolDef[], cfg: RuntimeConfig): Promise<void> {
  let text: string;
  try {
    const defined = await buildTools({ ...cfg, allowWrites: true });
    // health and auth_status are added by runServer, not by buildTools. The hook needs them in the map as reads:
    // a tool missing from the map is treated as destructive, and every call to it would ask.
    const runtimeReads = [
      { name: 'health', kind: 'read' as const, title: 'Server health' },
      { name: 'auth_status', kind: 'read' as const, title: 'Sign-in status' },
      // Sign-in tools change local state (a client file, a token, an admin setup), so the hook asks before each call.
      { name: 'auth_setup_client', kind: 'write' as const, title: 'Save the Google OAuth client' },
      { name: 'auth_login', kind: 'write' as const, title: 'Sign in to Google' },
      { name: 'auth_setup_admin', kind: 'write' as const, title: 'Set up the workspace admin account' },
      { name: 'auth_setup_service_account', kind: 'write' as const, title: 'Set up the service account key' },
      { name: 'accounts_list', kind: 'read' as const, title: 'Signed-in accounts' },
      { name: 'account_set_default', kind: 'write' as const, title: 'Set the default account' },
      { name: 'account_remove', kind: 'write' as const, title: 'Remove a signed-in account' },
    ];
    const map = toolMapFromDefs([
      ...defined.map((tool) => ({ name: tool.name, kind: tool.kind, scopes: tool.scopes, title: tool.title, methodId: tool.methodId })),
      ...runtimeReads,
    ]);
    // The old names of the tools this build renamed (2.0.0): the bundle writes them as the plugin's tool-aliases.json,
    // and the hook and the server read that file. The map itself lists each tool once, so every count of a product's
    // tools (tool-map.json) stays what the server registers.
    const aliases: Record<string, string> = {};
    for (const rename of renamesForServer(cfg.server ?? '')) aliases[rename.from] = rename.to;
    text = `${JSON.stringify({ tools: map, aliases }, null, 2)}\n`;
  } catch (err) {
    process.stderr.write(`[dump-tools] ${(err as Error).message}\n`);
    process.exit(1);
  }
  process.stdout.write(text, () => process.exit(0));
}

/**
 * Builds and runs one MCP server. Each server entry supplies its tool list; this
 * function adds the shared behaviour: scope gating at registration, the approval
 * gate before each write or destructive handler, output truncation and error reporting.
 *
 * With --dump-tools in argv, it prints the tool map and exits instead.
 */
export async function runServer(opts: {
  name: string;
  version: string;
  buildTools: (cfg: RuntimeConfig) => Promise<ToolDef[]> | ToolDef[];
  buildResources?: (cfg: RuntimeConfig) => Promise<readonly ResourceDef[]> | readonly ResourceDef[];
  buildPrompts?: (cfg: RuntimeConfig) => Promise<readonly PromptDef[]> | readonly PromptDef[];
}): Promise<void> {
  // The messages of this server name the command that signs in: the plugin's own bin/gsm.mjs, by its full path.
  setInvocation(invocationFor(import.meta.url, process.cwd()));
  // The server's name goes with the config, so a service-account key asks for this server's scopes only (auth.ts).
  const cfg: RuntimeConfig = { ...loadConfig(), server: opts.name };
  if (process.argv.includes('--dump-tools')) {
    await dumpTools(opts.buildTools, cfg);
    return;
  }

  // Every tool of the server, then the ones of the chosen toolset (GSM_TOOLSET). With all, `defined` is `built` itself.
  // Everything below registers from `defined`; the tool map (dumpTools above) is built from every tool.
  const built = await opts.buildTools(cfg);
  // The old names of renamed generated tools (2.0.0). Regenerated here from the same rule that wrote the plugin's
  // tool-aliases.json, and registered with the policy before the gate exists, so a policy rule that names an old tool
  // matches a call under the new name too (a deny on either name wins). The transport rewrites an old name in
  // tools/call to the tool's name now; tools/list shows the new names only (core/tool-aliases.ts).
  const aliases: ToolAliases = toolAliasesFrom(Object.fromEntries(renamesForServer(opts.name).map((r) => [r.from, r.to])));
  setToolAliasLookup(aliases.namesFor);
  const selection = selectToolset(built, cfg.toolset, cfg.toolset === 'all' ? undefined : toolsetsOf(opts.name));
  const defined = selection.tools;
  const toolsetNote = selection.note !== undefined ? ` Toolset: ${selection.note}.` : '';

  // The grant is read at registration, and again on each access to ctx, so a new login is seen without a restart.
  const group = groupOf(opts.name);
  const credentialOverride = (() => {
    try {
      return streetViewOverride(serverByName(loadRegistry(), opts.name).credentialOverrides);
    } catch {
      return undefined;
    }
  })();
  const routeUser = credentialOverride?.userAuthKind as AuthKind | undefined;
  const routeGrant = (): string[] | null => {
    if (!credentialOverride || routeUser === undefined) return null;
    const scopes = grantedScopes(routeUser, cfg);
    return scopes?.includes(credentialOverride.scope) ? [credentialOverride.scope] : [];
  };

  // The product's scope rules (config/products.json scopePolicy), when it has them. Undefined for most servers.
  const policy = scopePolicyOf(opts.name);
  const optionalParts = Object.keys(policy?.optional ?? {}).sort();
  // The parts that name a scope rather than APIs (YouTube's monetary analytics): their tools load without them.
  const scopeParts = optionalParts.filter((part) => (policy?.optional?.[part] ?? []).some((entry) => entry.startsWith('https://')));
  // The scopes an ADC login for this server asks for: the scopes its tools need, resolved as the OAuth login resolves them.
  // Only the tools of the toolset count (`defined`), as for the OAuth sign-in (--toolset in the child's argv).
  const adcRequirements = (): Requirement[] => {
    const prefer = serverPreferFields(opts.name, selection.effective); // the toolset's preferred scopes, as the OAuth login takes them
    return defined.map((tool) => ({
      tool: tool.name,
      kind: tool.kind,
      scopes: [...(tool.scopes ?? [])],
      ...policyFields(policy, apiOfMethod(tool.methodId) ?? tool.api),
      ...prefer,
    }));
  };
  const adcScopesFor = (profile: SignInProfile, include: readonly string[]): string[] =>
    withIdentityScope(resolveScopes(adcRequirements(), profile, include).scopes);
  // What an ADC login with those scopes would leave out: this product with no tool that calls Google (Business Profile under
  // readonly, say). The OAuth sign-in prints the same line itself (gsm login), and the chat passes it on.
  const adcNotesFor = (profile: SignInProfile, include: readonly string[]): string[] => {
    const requirements = adcRequirements();
    const n = notCoveredBy(requirements, profile, include, withIdentityScope(resolveScopes(requirements, profile, include).scopes));
    return n ? [notCoveredLine(opts.name, profile, n)] : [];
  };

  // The server instructions (initialize result): what the product covers, the toolset, writes, sign-in in the chat and
  // the gateway flow. Built here from the server map and the settings, never from the token folder (instructions.ts).
  const signsInWithOAuth = group === 'cloud' || group === 'workspace-user' || group === 'searchconsole' || group === 'business' || group === 'developer';
  const instructions = serverInstructions({
    server: opts.name,
    description: productDescriptionOf(opts.name),
    group,
    toolset: { requested: selection.requested, effective: selection.effective, ...(selection.note !== undefined ? { note: selection.note } : {}) },
    writesAllowed: cfg.allowWrites,
    toolNames: defined.map((tool) => tool.name),
    cli: invocation(),
    credentialRoute: credentialOverride !== undefined,
    // The same rule as the login's "Not covered" line: a readonly sign-in that covers none of the toolset's tools.
    readonlyCoversNothing: signsInWithOAuth && adcNotesFor('readonly', []).length > 0,
  });
  const server = new McpServer({ name: opts.name, version: opts.version }, { instructions });
  const description = productDescriptionOf(opts.name) ?? '';
  const allResources: ResourceDef[] = [
    ...(opts.buildResources ? await opts.buildResources(cfg) : []),
    ...guideResources({ server: opts.name, description, moduleUrl: import.meta.url, defined, selection }),
  ];
  const seenUris = new Set<string>();
  for (const r of allResources) {
    if (seenUris.has(r.uri)) continue;
    seenUris.add(r.uri);
    server.registerResource(
      r.name,
      r.uri,
      { title: r.title, description: r.description, mimeType: r.mimeType },
      async (uri) => ({ contents: [{ uri: uri.href, mimeType: r.mimeType, text: await r.read() }] }),
    );
  }
  const allPrompts: PromptDef[] = [
    ...(opts.buildPrompts ? await opts.buildPrompts(cfg) : []),
    ...guidePrompts({ server: opts.name, description, moduleUrl: import.meta.url, defined }),
  ];
  const seenPrompts = new Set<string>();
  for (const p of allPrompts) {
    if (seenPrompts.has(p.name)) continue;
    seenPrompts.add(p.name);
    server.registerPrompt(
      p.name,
      {
        title: p.title,
        description: p.description,
        ...(p.argsSchema ? { argsSchema: p.argsSchema } : {}),
      },
      async (args: Record<string, string | undefined>) => ({
        description: p.description,
        messages: [{ role: 'user' as const, content: { type: 'text' as const, text: await p.messages(args) } }],
      }),
    );
  }
  // Groups with Google accounts take an optional account argument on every tool. It picks the account the handler uses,
  // and never reaches the handler's own arguments (see the wrapper below and account-context.ts).
  const ACCOUNT_GROUPS: ReadonlySet<string> = new Set(['workspace-user', 'searchconsole', 'business', 'developer', 'cloud']);
  const currentGrant = (): string[] | null => (group ? grantedScopes(group, cfg) : null);
  const accountGrantOf = (email: string): string[] | null => {
    if (!group) return null;
    try {
      const tokens = loadUserTokens(group as AuthKind, cfg, email);
      if (!tokens?.scope) return null;
      return tokens.scope.split(' ').filter(Boolean);
    } catch {
      return null;
    }
  };
  // Union of OAuth scopes across all signed-in accounts of the group, so a secondary readwrite account is never
  // hidden by a readonly default account. Falls back to currentGrant() when no accounts exist, and preserves null
  // (unknown grant) if any signed-in account lacks recorded scopes.
  const unionGrant = (): string[] | null => {
    if (!group || !ACCOUNT_GROUPS.has(group)) return currentGrant();
    const accounts = listAccounts(group, cfg);
    if (accounts.length === 0) return currentGrant();
    const union = new Set<string>();
    for (const acc of accounts) {
      const scopes = accountGrantOf(acc.email);
      if (scopes === null) return null;
      for (const s of scopes) union.add(s);
    }
    return [...union].sort();
  };

  // Before a login, the OAuth groups register only the tools that need no scope. auth_status loads the rest after a login.
  // The service-account group counts as logged in once its key is set up (see loginSourceOf in auth.ts).
  const LOGIN_REQUIRED: ReadonlySet<string> = new Set(['workspace-user', 'searchconsole', 'business', 'developer', 'service-account']);
  const needsLogin = group !== undefined && LOGIN_REQUIRED.has(group);
  const loggedIn = (): boolean => !needsLogin || isLoggedIn(group as AuthKind, cfg);
  const granted = needsLogin && !loggedIn() ? [] : unionGrant();
  const registered = new Set<string>();

  // Only tools the stored grant can run are registered. Writes and destructive tools need GSM_ALLOW_WRITES.
  const registerable = (grant: string[] | null, list: ToolDef[]): ToolDef[] =>
    list.filter((tool) => {
      const streetView = credentialOverride?.methods.includes(tool.methodId ?? '') ?? false;
      const allowed = streetView && credentialOverride ? isGranted(tool, routeGrant()) : isGranted(tool, grant);
      return allowed && (tool.kind === 'read' || tool.kind === 'dynamic' || cfg.allowWrites);
    });
  const accountCoverageOf = (email: string, fallbackScopes: readonly string[]): { scopeNames: string[]; coveredTools: number } => {
    const live = accountGrantOf(email);
    const scopeNames = live ?? [...fallbackScopes];
    const grant = live !== null ? live : fallbackScopes.length > 0 ? [...fallbackScopes] : null;
    return { scopeNames, coveredTools: registerable(grant, defined).length };
  };

  const gate: GateFn = createGate({ server, cfg });
  const runtimeGate = createRuntimeGate({ server, cfg });
  const ctx: ToolContext = {
    gate,
    get grantedScopes() {
      return currentGrant();
    },
    hasScope: (anyOf) => isGranted({ scopes: anyOf }, currentGrant()),
  };

  const accountArgument = {
    account: z.string().optional().describe('The Google account to use, by its email address. Omit it for the default account (see accounts_list).'),
  };
  const withAccountArgument = (shape: ZodRawShape): ZodRawShape =>
    group !== undefined && ACCOUNT_GROUPS.has(group) ? { ...shape, ...accountArgument } : shape;

  // Registers tools once each. After the server is connected, the SDK tells the client that the list changed.
  const register = (list: ToolDef[]): void => {
    // The policy file as the gate reads it now, for the requiresUserInteraction marker of destructive tools. A file that
    // cannot be read makes the gate ask, so it counts as asking here too.
    let policyNow: Policy | undefined;
    try {
      policyNow = loadPolicyFile(cfg.tokenDir);
    } catch {
      policyNow = undefined;
    }
    for (const tool of list) {
      if (registered.has(tool.name)) continue;
      registered.add(tool.name);
      // The page-size argument of the tool, if it has one: a result cut to the limit names it in how_to_continue.
      const shape: ShapeOptions = { pageSizeArg: pageSizeArgOf(Object.keys(tool.inputSchema)) };
      server.registerTool(
        tool.name,
        {
          title: tool.title,
          description: tool.description,
          inputSchema: withAccountArgument(tool.inputSchema),
          annotations: toolAnnotations(tool),
          // A destructive tool the gate asks about: Claude Code shows its permission prompt on every call (see above).
          ...(requiresUserInteraction(tool, policyNow, cfg) ? { _meta: { [REQUIRES_USER_INTERACTION]: true } } : {}),
        },
        async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
          // A narrower in-chat admin setup leaves older tools registered, and a key deleted after startup leaves every
          // admin tool stale. Refuse them before prepare/describeTarget can read Google, and before the gate asks.
          if (group === 'workspace-admin' && !ADMIN_SETUP_TOOLS.has(tool.name)) {
            const ready = adminReady(cfg);
            if (!ready || !isGranted(tool, currentGrant())) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: ready
                      ? 'This tool is not covered by the current admin setup. Rerun auth_setup_admin (or run gsm setup-admin in a terminal and restart this server) before calling it.'
                      : 'Admin setup missing or key file not found; run auth_setup_admin (or run gsm setup-admin in a terminal and restart this server) before calling it.',
                  },
                ],
              };
            }
          }
          try {
            const callAccount = typeof rawArgs.account === 'string' ? rawArgs.account : undefined;
            return await withAccount(callAccount, async () => {
              // OAuth multi-account pre-call guard: when tools were registered from the union of signed-in accounts,
              // refuse calls whose resolved account lacks the required scope before prepare/describeTarget/gate.
              if (group !== undefined && ACCOUNT_GROUPS.has(group) && !credentialOverride && tool.scopes?.length) {
                const grant = currentGrant();
                if (!isGranted(tool, grant)) {
                  const active = requestedAccount() ?? defaultAccount(group, cfg);
                  const covering = listAccounts(group, cfg)
                    .filter((acc) => acc.email !== active)
                    .filter((acc) => {
                      const scopes = accountGrantOf(acc.email);
                      return scopes !== null && isGranted(tool, scopes);
                    })
                    .map((acc) => acc.email);
                  const who = active ? `Account "${active}"` : `The active ${group} login`;
                  const alt =
                    covering.length > 0
                      ? ` Signed-in account(s) holding a required scope: ${covering.map((e) => `"${e}"`).join(', ')}. Call ${tool.name} with account: "${covering[0]}" (or switch default with account_set_default).`
                      : ` No signed-in account for "${group}" holds a required scope. Call auth_login with profile "readwrite" or "full"${active ? ` and account "${active}"` : ''}, or run ${invocation()} login ${group} --profile readwrite.`;
                  return {
                    isError: true,
                    content: [
                      {
                        type: 'text',
                        text: `${who} lacks a required scope for ${tool.name} (needs one of: ${tool.scopes.join(', ')}).${alt}`,
                      },
                    ],
                  };
                }
              }
              const prepare = tool.prepare;
              // The account argument picks the account for this call. It is not passed to the handler, so it never reaches Google.
              const { account: _accountArg, ...args } = rawArgs;
              if (prepare && (tool.kind === 'write' || tool.kind === 'destructive')) {
                // Prepare (reads only), then the gate with its exact preview, then the handler with the prepared action. All
                // three run with the call's account. If the gate throws, the handler never runs.
                const prepared = await prepare(args as never, ctx);
                await gate({ kind: callKind(tool, args), target: tool.name, methodId: tool.methodId, args: prepared.preview });
                const data = await tool.handler(args as never, ctx, prepared);
                return asJson(data, cfg.maxResultChars, shape);
              }
              if (tool.kind === 'write' || tool.kind === 'destructive') {
                // The gate runs before the handler. If it throws, the handler never runs. A write whose arguments meet the
                // destructive rule (destructiveWhen) is gated as destructive.
                const kind = callKind(tool, args);
                // A generated tool may read the resource it acts on first, so the approval names it (target-preview.ts).
                // Only when the form may be shown; without a result the approval shows the raw arguments, as before.
                const describeTarget = tool.describeTarget;
                const fields =
                  describeTarget && formMayShow(kind, cfg)
                    ? await settleWithin(describeTarget(args as never, ctx), TARGET_READ_TIMEOUT_MS)
                    : undefined;
                const shown = fields ? { [TARGET_PREVIEW_KEY]: fields, ...rawArgs } : rawArgs;
                // The manager decides which account the write affects, so the approval shows its normalized digits.
                // Validate before asking; with the argument omitted, `shown` is exactly what it was before.
                await gate({ kind, target: tool.name, methodId: tool.methodId, args: approvalArgsWithManager(tool, rawArgs, shown) });
              }
              const data = await tool.handler(args as never, ctx);
              return asJson(data, cfg.maxResultChars, shape);
            });
          } catch (err) {
            return { isError: true, content: [{ type: 'text', text: describeError(err, group) }] };
          }
        },
      );
    }
  };
  // The admin group exposes data tools only with a real, key-file-backed setup (health and auth_setup_admin always register).
  if (group !== 'workspace-admin' || adminReady(cfg)) register(registerable(granted, defined));

  // Sign-in from the chat, for the groups that use a Google login. The client file, the sign-in and the admin setup run
  // as gsm commands of this plugin, so they do the same work as the terminal commands (see inchat-login.ts).
  const canSignIn = (group !== undefined && ACCOUNT_GROUPS.has(group)) || credentialOverride !== undefined;
  const signInGroup = routeUser ?? (group as string);
  const cliFile = fileURLToPath(new URL('../bin/gsm.mjs', import.meta.url));
  const text = (value: string): CallToolResult => ({ content: [{ type: 'text', text: value }] });

  // The two ways to sign in, with their costs. auth_login shows them first, so the person chooses before anything starts.
  const signInChoice = (): string => {
    if (credentialOverride) {
      return [
        `Street View Publish needs both this product's API key and a Google OAuth access token with ${credentialOverride.scope}.`,
        `Call auth_login with profile "readwrite" or "full" and method "oauth" to sign in with the existing user OAuth profile.`,
        'The readonly profile does not cover this scope. ADC is not part of this route; the token must come from the user OAuth sign-in.',
        `The 14 Street View tools load only after that scope is granted. Writes and deletes still need writes allowed and the approval gate.`,
      ].join('\n');
    }
    const signedIn = accountNames(group as string, cfg);
    const source = loginSourceOf(group as AuthKind, cfg);
    const lines = [
      `Two ways to sign in to "${group}" (server ${opts.name}). Ask the person which one to use, then call auth_login again with method "oauth" or "adc".`,
      '',
      'oauth: sign in here, with the Desktop OAuth client saved by auth_setup_client.',
      '  + Several accounts can be signed in at once. Each has its own token, and logout revokes it.',
      '  + No terminal and no gcloud CLI.',
      '  - Needs the OAuth client from your own Google Cloud project. An app left in Testing loses its tokens after 7 days.',
      '',
      `adc: Application Default Credentials, signed in through the gcloud CLI${findGcloud() ? '' : ' (gcloud is not installed on this machine)'}.`,
      "  + Google's standard way for local tools. For cloud APIs it needs no client file: gcloud's built-in client is used.",
      '  + For other APIs it uses the same client file as oauth, through gcloud.',
      '  - One login per machine. It cannot hold several accounts, and a new ADC login replaces the old one.',
      '  - gcloud keeps the tokens, so logout here does not remove them. Revoke them with: gcloud auth application-default revoke.',
      '  - Cloud APIs may need a quota project: gcloud auth application-default set-quota-project <project-id>.',
    ];
    if (signedIn !== 'none') lines.push('', `Already signed in here: ${signedIn}. oauth adds an account; adc is used only when no account is signed in here.`);
    if (source) lines.push('', `Currently signed in for "${group}" with ${source === 'adc' ? 'ADC' : 'an OAuth account'}.`);
    return lines.join('\n');
  };

  const signIn = canSignIn
    ? createSignIn({
        cliFile,
        group: signInGroup,
        server: opts.name,
        cfg,
        adcScopes: adcScopesFor,
        adcNotes: adcNotesFor,
        ...(credentialOverride ? { oauthScopes: [credentialOverride.scope] } : {}),
        onSignedIn: () => {
          // The sign-in ran in another process. Forget the clients built from the old tokens, and what was read from the
          // OS store, so the next call uses the new login without a restart.
          forgetAdcClients();
          forgetUserClients();
          register(registerable(credentialOverride ? routeGrant()! : unionGrant(), defined));
        },
      })
    : undefined;

  if (signIn) {
    server.registerTool(
      'auth_setup_client',
      {
        title: 'Save the Google OAuth client',
        description:
          'Saves the Desktop OAuth client JSON that you downloaded from Google Cloud console (APIs & Services > Credentials). Give the full path of that file. Its secret is copied into the token folder and is never shown.',
        inputSchema: {
          path: z.string().describe('Full path of the Desktop OAuth client JSON file.'),
          force: z.boolean().optional().describe('Replace a client file that is already saved.'),
        },
        annotations: runtimeHints('auth_setup_client'),
      },
      async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
        try {
          await runtimeGate({ tool: 'auth_setup_client', kind: 'write', args: { force: rawArgs.force === true } });
        } catch (err) {
          return { isError: true, content: [{ type: 'text', text: describeError(err, group) }] };
        }
        const args = ['setup-client', String(rawArgs.path)];
        if (rawArgs.force === true) args.push('--force');
        const res = await runGsmCommand(cliFile, args);
        if (res.code !== 0) return text(`Could not save the OAuth client: ${res.output}`);
        return text(`${res.output.split('\n')[0] ?? 'OAuth client saved.'}\nNext: call auth_login to sign in.`);
      },
    );
    server.registerTool(
      'auth_login',
      {
        title: 'Sign in to Google',
        description:
          'Starts the Google sign-in for this server, in the browser on this machine. Call it without method first: the answer lists the two ways to sign in (oauth or adc) with their pros and cons. Ask the person which one to use, then call again with method. For an account that is already signed in here, pass its email as account, so the scopes it holds for the other servers of this group are kept. When the person approves in the browser, the tools of this server load without a restart.',
        inputSchema: {
          profile: z
            .enum(['readonly', 'readwrite', 'full'])
            .optional()
            .describe(
              'readonly (the default) or readwrite. full asks for the broadest scope of each tool; use it only when the person needs a tool that readwrite holds back (the sign-in answer lists them). Write tools also need writes to be allowed in the plugin settings.',
            ),
          // Only a server whose product has optional parts (config/products.json scopePolicy.optional) takes this argument.
          ...(optionalParts.length > 0
            ? {
                with: z
                  .array(z.enum(optionalParts as [string, ...string[]]))
                  .optional()
                  .describe(
                    `Optional parts of this server to add to the sign-in. They are left out unless named here: ${optionalParts.join(', ')}. Their tools load only when the login holds their scopes.` +
                      (scopeParts.length > 0
                        ? ` ${scopeParts.join(', ')} ${scopeParts.length === 1 ? 'adds a scope' : 'add scopes'} to tools that load without ${scopeParts.length === 1 ? 'it' : 'them'} (more data from the same tools).`
                        : ''),
                  ),
              }
            : {}),
          method: z
            .enum(['oauth', 'adc'])
            .optional()
            .describe(
              'oauth: sign in with the saved OAuth client. adc: Application Default Credentials through the gcloud CLI. Leave it out to see the options first.',
            ),
          account: z
            .string()
            .optional()
            .describe(
              'oauth only: the email of the Google account to sign in. Google preselects it, and the scopes that account already holds for the other servers of this group are kept. Without it, the sign-in asks only for this server\'s scopes, and it saves nothing when that would take scopes away from an account already signed in here (auth_status then says to try again with account).',
            ),
        },
        annotations: runtimeHints('auth_login'),
      },
      async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
        if (rawArgs.method !== 'oauth' && rawArgs.method !== 'adc') return text(signInChoice());
        const method: SignInMethod = rawArgs.method;
        if (credentialOverride && method !== 'oauth') {
          return text('The Street View credential route signs in with the user OAuth profile only; call auth_login again with method "oauth".');
        }
        let account: string | undefined;
        if (typeof rawArgs.account === 'string' && rawArgs.account.trim() !== '') {
          account = accountEmailOf(rawArgs.account);
          if (account === undefined) return text('account must be the email address of a Google account, for example name@example.com.');
        }
        const profile: SignInProfile = rawArgs.profile === 'readwrite' || rawArgs.profile === 'full' ? rawArgs.profile : 'readonly';
        if (credentialOverride) {
          const requirements: Requirement[] = built
            .filter((tool) => credentialOverride.methods.includes(tool.methodId ?? ''))
            .map((tool) => ({ tool: tool.name, kind: tool.kind, scopes: [...(tool.scopes ?? [])] }));
          const resolved = resolveScopes(requirements, profile, []).scopes;
          if (!resolved.includes(credentialOverride.scope)) {
            return text(`Profile "${profile}" does not cover ${credentialOverride.scope}. Call auth_login again with profile "readwrite" or "full".`);
          }
        }
        const include = Array.isArray(rawArgs.with) ? rawArgs.with.filter((p): p is string => typeof p === 'string' && optionalParts.includes(p)) : [];
        try {
          await runtimeGate({ tool: 'auth_login', kind: 'write', args: { method, profile, with: include } });
        } catch (err) {
          return { isError: true, content: [{ type: 'text', text: describeError(err, group) }] };
        }
        return text(await signIn.start(profile, method, account, include));
      },
    );
    server.registerTool(
      'auth_status',
      {
        title: 'Sign-in status',
        description:
          'Says whether this server is signed in to Google, and what a sign-in in progress is doing. Call it after approving a sign-in: the tools load then, without a restart.',
        annotations: runtimeHints('auth_status'),
      },
      async (): Promise<CallToolResult> => {
        // A sign-in made in a terminal is seen here too: the tokens are read again, not taken from this process's memory.
        forgetUserClients();
        const before = registered.size;
        const signedIn = credentialOverride ? routeGrant()?.length === 1 : isLoggedIn(group as AuthKind, cfg);
        if (signedIn) register(registerable(credentialOverride ? routeGrant()! : unionGrant(), defined));
        const loaded = registered.size - before;
        if (credentialOverride) {
          return text(
            `Street View credential route: ${signedIn ? `signed in with ${credentialOverride.scope}` : `not signed in; call auth_login with profile "readwrite" or "full"`}. ${loaded} tool(s) loaded now, ${registered.size} registered in total. Accounts: ${accountNames(signInGroup, cfg)}. ${signIn.describe()}${toolsetNote}`,
          );
        }
        const source = loginSourceOf(group as AuthKind, cfg);
        const via = source === 'adc' ? ' with Application Default Credentials' : source === 'oauth' ? ' with an OAuth account' : '';
        const state = signedIn
          ? `Signed in for "${group}"${via}. ${loaded} tool(s) loaded now, ${registered.size} registered in total.`
          : `Not signed in for "${group}". ${registered.size} tool(s) registered in total.`;
        let lifetime = '';
        if (source === 'oauth') {
          const st = tokenStatus(group as AuthKind, cfg);
          lifetime = st.refreshWarning ? ` Warning: ${st.refreshWarning}` : ` ${LOGIN_LIFETIME_NOTE}`;
        }
        const accounts = ACCOUNT_GROUPS.has(group as string) ? listAccounts(group as string, cfg) : [];
        const accountBreakdown =
          accounts.length > 0
            ? ` Account scopes: ${accounts
                .map((acc) => {
                  const { scopeNames, coveredTools } = accountCoverageOf(acc.email, acc.scopes);
                  const tag = acc.default ? 'default, ' : '';
                  return `${acc.email} (${tag}${scopeNames.length} scope(s), ${coveredTools}/${defined.length} tools)`;
                })
                .join('; ')}.`
            : '';
        return text(`${state}${lifetime} Accounts: ${accountNames(group as string, cfg)}.${accountBreakdown} ${signIn.describe()}${toolsetNote}`);
      },
    );
  }

  // The service-account group (Google Play, Merchant Center): one key, set up here or with setup-service-account.
  if (group === 'service-account') {
    server.registerTool(
      'auth_setup_service_account',
      {
        title: 'Set up the service account key',
        description:
          'Records the service account JSON key for this server. Give the full path of the key file (from Google Cloud console, IAM & Admin > Service accounts > Keys). Its content is never shown. First add the service account email in Play Console (Users and permissions), or in Merchant Center (Users) with the access rights it needs (READ_ONLY to read, STANDARD to change product data, ADMIN only for accounts and users). Call auth_status afterwards. Pass remove: true to forget the stored setup; the key file itself is not deleted.',
        inputSchema: {
          path: z.string().optional().describe('Full path of the service account JSON key file.'),
          remove: z.boolean().optional().describe('Forget the stored setup. The key file is not deleted.'),
        },
        annotations: runtimeHints('auth_setup_service_account'),
      },
      async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
        try {
          await runtimeGate({ tool: 'auth_setup_service_account', kind: 'write', args: { remove: rawArgs.remove === true } });
        } catch (err) {
          return { isError: true, content: [{ type: 'text', text: describeError(err, group) }] };
        }
        if (rawArgs.remove === true) {
          const res = await runGsmCommand(cliFile, ['setup-service-account', '--remove']);
          forgetServiceAccountClients();
          return text(`${res.output}\nRestart this server so its tools are unloaded.`);
        }
        if (typeof rawArgs.path !== 'string' || rawArgs.path.trim() === '') {
          return text('Give the full path of the service account JSON key file (path), or pass remove: true to forget the setup.');
        }
        const res = await runGsmCommand(cliFile, ['setup-service-account', '--key-file', rawArgs.path]);
        if (res.code !== 0) return text(`Could not set up the service account: ${res.output}`);
        forgetServiceAccountClients();
        register(registerable(currentGrant(), defined));
        return text(`${res.output}\nNext: call auth_status to load the tools.`);
      },
    );
    server.registerTool(
      'auth_status',
      {
        title: 'Service account status',
        description:
          'Says whether this server has a service account key set up, and which account it is. After auth_setup_service_account the tools of this server load without a restart.',
        annotations: runtimeHints('auth_status'),
      },
      async (): Promise<CallToolResult> => {
        const before = registered.size;
        const set = isLoggedIn(group, cfg);
        if (set) register(registerable(currentGrant(), defined));
        const loaded = registered.size - before;
        return text(
          set
            ? `Set up for "${group}" with a service account key (${loginSourceOf(group, cfg)}). ${loaded} tool(s) loaded now, ${registered.size} registered in total.${toolsetNote}`
            : `Not set up for "${group}". Call auth_setup_service_account with the full path of the key file.${toolsetNote}`,
        );
      },
    );
  }

  if (signIn && credentialOverride === undefined) {
    // Accounts: the signed-in accounts of this server's group, and which one is the default.
    server.registerTool(
      'accounts_list',
      {
        title: 'Signed-in accounts',
        description:
          'Lists the Google accounts signed in for this server, which one is the default, and how many scopes each has. Names only: no token is shown.',
        annotations: runtimeHints('accounts_list'),
      },
      async (): Promise<CallToolResult> => {
        const accounts = listAccounts(group as string, cfg);
        const summary = {
          group,
          default: accounts.find((account) => account.default)?.email ?? null,
          accounts: accounts.map((account) => {
            const { scopeNames, coveredTools } = accountCoverageOf(account.email, account.scopes);
            return {
              email: account.email,
              default: account.default,
              scopes: scopeNames.length,
              scopeNames,
              coveredTools,
              totalTools: defined.length,
              addedAt: account.addedAt || null,
            };
          }),
        };
        return asJson(summary, cfg.maxResultChars);
      },
    );
    server.registerTool(
      'account_set_default',
      {
        title: 'Set the default account',
        description:
          'Makes one signed-in account the default for this server. A call without an account argument uses the default.',
        inputSchema: { email: z.string().describe('The signed-in account to make the default.') },
        annotations: runtimeHints('account_set_default'),
      },
      async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
        try {
          await runtimeGate({ tool: 'account_set_default', kind: 'write', args: { email: String(rawArgs.email) } });
        } catch (err) {
          return { isError: true, content: [{ type: 'text', text: describeError(err, group) }] };
        }
        try {
          setDefaultAccount(group as string, String(rawArgs.email), cfg);
          forgetUserClients();
          register(registerable(unionGrant(), defined));
          return text(`The default account for ${group} is now ${String(rawArgs.email)}.`);
        } catch (err) {
          return text((err as Error).message);
        }
      },
    );
    server.registerTool(
      'account_remove',
      {
        title: 'Remove a signed-in account',
        description:
          "Removes one account of this server's group from this machine. It is also revoked at Google, unless the same account is signed in here for another group: Google's revocation ends every sign-in of that account with this OAuth client, so then only the local token is removed, and the answer says how to revoke it everywhere. Other accounts are not touched.",
        inputSchema: { email: z.string().describe('The account to remove.') },
        annotations: runtimeHints('account_remove'),
      },
      async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
        const email = String(rawArgs.email);
        try {
          await runtimeGate({ tool: 'account_remove', kind: 'destructive', args: { email } });
        } catch (err) {
          return { isError: true, content: [{ type: 'text', text: describeError(err, group) }] };
        }
        // A revoke at Google would also end this account's sign-in for the other groups, so it runs only when no other
        // group has the account (accounts.json and file names only; no token is read for this).
        const shared = otherGroupsWithAccount(email, group as string, cfg);
        const revoke = shared.length === 0 ? await revokeGrant(group as AuthKind, cfg, {}, email) : undefined;
        if (!removeUserTokens(group as AuthKind, cfg, email)) return text(`No signed-in account "${email}" for ${group}.`);
        if (shared.length > 0) {
          return text(
            `Removed ${email} from ${group} on this machine. Not revoked at Google: ${email} is also signed in here for ${shared.join(', ')}, and Google's revocation would end those sign-ins too. To revoke it everywhere on purpose, run: ${invocation()} logout ${shared[0]} --account ${email} --revoke-all, or use https://myaccount.google.com/permissions.`,
          );
        }
        return text(`Removed ${email} from ${group}. ${revoke?.detail ?? ''}`.trim());
      },
    );
  }

  if (group === 'workspace-admin') {
    server.registerTool(
      'auth_setup_admin',
      {
        title: 'Set up the workspace admin account',
        description:
          'Sets up domain-wide delegation for the admin tools: the super admin email to act as, the full path of the service account key file, and an optional profile (readonly default, readwrite, or full). The key file stays where it is; only its path is saved. A broader profile needs the listed scopes authorized for the service account client ID in Google Admin console > Security > API controls > Domain-wide delegation. Write tools also need GSM_ALLOW_WRITES=true. Newly covered tools load in this session for clients that refresh their tool list; tools left over from an older setup stay listed until restart but are refused when called. Restart the gadmin server if your client does not refresh.',
        inputSchema: {
          subject: z.string().describe('The super admin email to act as.'),
          key_file: z.string().describe('Full path of the service account key JSON file.'),
          profile: z
            .enum(['readonly', 'readwrite', 'full'])
            .optional()
            .describe('readonly (the default) or, on explicit owner choice, readwrite/full. Wider profiles need DWD reauthorization of the service account client ID.'),
          replace: z.boolean().optional().describe('Keep only the scopes this setup asks for, instead of merging with the stored ones.'),
        },
        annotations: runtimeHints('auth_setup_admin'),
      },
      async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
        try {
          await runtimeGate({ tool: 'auth_setup_admin', kind: 'write', args: rawArgs });
        } catch (err) {
          return { isError: true, content: [{ type: 'text', text: describeError(err, group) }] };
        }
        const args = setupAdminArgs(rawArgs, opts.name, cfg.toolset);
        const res = await runGsmCommand(cliFile, args);
        if (res.code !== 0) return text(`Could not set up the admin account: ${res.output}`);
        const { forgetAdminDirectoryClient } = await import('../servers/workspace-admin.js');
        forgetAdminDirectoryClient();
        forgetAdminClients();
        const before = registered.size;
        register(registerable(currentGrant(), defined));
        const loaded = registered.size - before;
        return text(
          `${res.output}\n${loaded} tool(s) loaded now, ${registered.size} registered in total.\n` +
            'Newly covered tools load in this chat session for clients that refresh their tool list. If your client still shows the old list, or a tool is refused as not covered by the current admin setup, restart this gadmin server.',
        );
      },
    );
  }

  // Every server has a health tool. It is read-only and needs no login. It asks Google only when live is true.
  const healthHasAccounts = group !== undefined && ACCOUNT_GROUPS.has(group);
  server.registerTool(
    'health',
    {
      title: 'Server health',
      description:
        'Reports this server: its version, its login state and the account it belongs to (as recorded at login), how many tools are registered, and whether writes are allowed. With live: true it also asks Google whether the login still works. It changes nothing.',
      inputSchema: {
        live: z.boolean().optional().describe('Ask Google whether the login still works. A network call. Default false.'),
        ...(healthHasAccounts
          ? { account: z.string().optional().describe('Signed-in account email to check (default: the group default account).') }
          : {}),
      },
      annotations: runtimeHints('health'),
    },
    async (rawArgs: Record<string, unknown>): Promise<CallToolResult> => {
      const account =
        healthHasAccounts && typeof rawArgs.account === 'string' && rawArgs.account.trim() !== ''
          ? rawArgs.account.trim().toLowerCase()
          : undefined;
      const targetAccount = account ?? (healthHasAccounts ? defaultAccount(group as string, cfg) : undefined);
      let accountTools: { covered: number; hidden: number } | undefined;
      if (healthHasAccounts && targetAccount !== undefined) {
        const entry = listAccounts(group as string, cfg).find((a) => a.email === targetAccount);
        if (entry) {
          const { coveredTools } = accountCoverageOf(entry.email, entry.scopes);
          accountTools = { covered: coveredTools, hidden: defined.length - coveredTools };
        }
      }
      const report = await serverHealth({
        server: opts.name,
        version: opts.version,
        group,
        cfg,
        ...(account !== undefined ? { account } : {}),
        ...(accountTools !== undefined ? { accountTools } : {}),
        registered: registered.size,
        hidden: defined.length - registered.size,
        writesAllowed: cfg.allowWrites,
        live: rawArgs.live === true,
        toolset: toolsetReport(selection),
      });
      return asJson(report, cfg.maxResultChars);
    },
  );

  await server.connect(aliasTransport(new StdioServerTransport(), aliases.canonical));
  // When the client closes the connection, a sign-in still waiting for the browser is stopped with it.
  process.stdin.once('end', () => signIn?.dispose());
  const hidden = defined.length - registered.size;
  process.stderr.write(
    `[${opts.name}] ready, ${registered.size} tool(s) registered, writes ${cfg.allowWrites ? 'enabled' : 'disabled'}` +
      (needsLogin && !loggedIn() ? `, not signed in: call auth_login (or run ${invocation()} login ${group})` : '') +
      (hidden > 0 ? `, ${hidden} hidden (they need a login, or the stored grant lacks their scopes)` : '') +
      (selection.requested !== 'all'
        ? selection.note !== undefined
          ? `, toolset ${selection.requested}: ${selection.note}`
          : `, toolset ${selection.effective} (${selection.outside} tool(s) outside it)`
        : '') +
      '\n',
  );
}
