import { existsSync } from 'node:fs';
import { loadUserTokens, loginSourceOf, readAdminScopeFile, readServiceAccountFile, refreshExpiryInfo, type AuthKind, type StoredCredentials } from './auth.js';
import { readAdcState } from './adc.js';
import type { RuntimeConfig } from './config.js';
import { secretFileExists } from './secret-files.js';
import { checkAdminDwdGrant, checkGrant, checkServiceAccountGrant, type GrantDeps, type GrantState } from './grant-check.js';
import { invocation } from './invocation.js';

/**
 * Health of a server: what it runs with, and whether its login works. The offline view reads the token file and the
 * setup files only. The live view asks Google, and runs only when the caller asks for it (`live: true` in the tool,
 * `--check` in the CLI). Nothing here changes a file or a Google account.
 */

export type LoginKind = 'oauth' | 'oauth-or-adc' | 'api-key' | 'service-account';

export interface LoginHealth {
  kind: LoginKind;
  loggedIn: boolean;
  /** The account the login belongs to, as recorded at login. Undefined when none was recorded. */
  account?: string;
  detail: string;
  /** The tool that moves a server that is not signed in forward. Undefined when signed in. */
  next?: string;
  /** Stored refresh-token expiry (when Google issued one, e.g. Testing apps). */
  refreshTokenExpiresAt?: string;
  refreshWarning?: string;
  /** Non-secret OAuth scopes recorded on the checked account's token, when known. */
  scopes?: string[];
  /** Non-runtime tools covered vs hidden for the checked OAuth account under the active toolset/writes setting. */
  accountTools?: { covered: number; hidden: number };
}

export interface LiveHealth {
  state: GrantState | 'not-applicable';
  detail: string;
  account?: string;
  /** The access token's remaining life, in seconds (at most an hour). Kept under its first name for existing readers. */
  expiresInSeconds?: number;
  /** The same value, named for what it is. */
  accessTokenExpiresInSeconds?: number;
  /** What the two fields above mean. Present when they are. */
  expiresNote?: string;
  missingScopes: string[];
}

/** The access token lasts about an hour and is renewed on its own; this is not how long the login lasts. */
export const ACCESS_TOKEN_NOTE =
  'expiresInSeconds and accessTokenExpiresInSeconds are the remaining life of the current access token (at most about an hour). It is renewed on its own while the login is valid. They do not say how long the login itself lasts.';

/** The next tool for a server without a Google sign-in: save the client first if it is missing, then sign in. */
function nextSignIn(cfg: RuntimeConfig): string {
  return secretFileExists(cfg, cfg.clientSecretFile) ? 'auth_login' : 'auth_setup_client';
}

/** The account recorded in a group's token file at login. */
export function storedAccount(group: AuthKind, cfg: RuntimeConfig, account?: string): string | undefined {
  try {
    const tokens = loadUserTokens(group, cfg, account) as { account?: unknown } | null;
    return typeof tokens?.account === 'string' ? tokens.account : undefined;
  } catch {
    return undefined;
  }
}

function oauthAccountScopes(group: AuthKind, cfg: RuntimeConfig, account?: string): string[] | undefined {
  try {
    const tokens = loadUserTokens(group, cfg, account);
    if (typeof tokens?.scope !== 'string') return undefined;
    const list = tokens.scope.split(' ').filter(Boolean);
    return list.length > 0 ? list : undefined;
  } catch {
    return undefined;
  }
}

function refreshFields(group: AuthKind, cfg: RuntimeConfig, account?: string): { refreshTokenExpiresAt?: string; refreshWarning?: string } {
  try {
    const tokens = loadUserTokens(group, cfg, account) as StoredCredentials | null;
    const { refreshTokenExpiresAt, refreshWarning } = refreshExpiryInfo(tokens);
    return {
      ...(refreshTokenExpiresAt ? { refreshTokenExpiresAt } : {}),
      ...(refreshWarning ? { refreshWarning } : {}),
    };
  } catch {
    return {};
  }
}

/** The offline login state of a group (or named account of that group). Never calls Google. */
export function loginHealth(group: string, cfg: RuntimeConfig, account?: string): LoginHealth {
  if (group === 'apikey') {
    const set = Boolean(cfg.apiKey);
    return {
      kind: 'api-key',
      loggedIn: set,
      detail: set ? 'API key set' : `no API key: run ${invocation()} setup-apikey`,
      // A key is never sent through the chat, so there is no tool to set it.
      next: set ? undefined : 'set GSM_API_KEY, or run setup-apikey in a terminal',
    };
  }
  if (group === 'workspace-admin') {
    // Stored setup wins field by field, matching getAuthClient; key contents are never read and no network call is made.
    const stored = readAdminScopeFile(cfg);
    const keyFile = stored?.keyFile ?? cfg.serviceAccountKeyFile;
    const subject = stored?.subject ?? cfg.adminSubject;
    const configured = typeof keyFile === 'string' && keyFile.trim() !== '' && typeof subject === 'string' && subject.trim() !== '';
    const keyExists = configured && typeof keyFile === 'string' && existsSync(keyFile);
    return {
      kind: 'service-account',
      loggedIn: keyExists,
      detail: keyExists
        ? 'service account set up'
        : configured
          ? `key file missing at ${keyFile}`
          : `not set up: run ${invocation()} setup-admin`,
      next: keyExists ? undefined : 'auth_setup_admin',
    };
  }
  if (group === 'service-account') {
    const source = loginSourceOf('service-account', cfg);
    const stored = readServiceAccountFile(cfg);
    return {
      kind: 'service-account',
      loggedIn: source !== undefined,
      account: source ? stored?.clientEmail : undefined,
      next: source ? undefined : 'auth_setup_service_account',
      detail: source
        ? 'service account key set up (Play Console or Merchant Center must list the account)'
        : `not set up: run ${invocation()} setup-service-account --key-file <file>`,
    };
  }
  const source = loginSourceOf(group as AuthKind, cfg, account);
  const missing =
    account !== undefined
      ? `account "${account}" is not signed in for ${group}: run ${invocation()} login ${group} --account ${account}`
      : group === 'cloud'
        ? `no login: run ${invocation()} login cloud, or sign in with ADC (auth_login, method "adc")`
        : `not logged in: run ${invocation()} login ${group}`;
  const kind: LoginKind = group === 'cloud' ? 'oauth-or-adc' : 'oauth';
  const scopes = source === 'oauth' ? oauthAccountScopes(group as AuthKind, cfg, account) : undefined;
  return {
    kind,
    loggedIn: source !== undefined,
    account: source === 'oauth' ? (storedAccount(group as AuthKind, cfg, account) ?? account) : undefined,
    next: source ? undefined : nextSignIn(cfg),
    detail: sourceDetail(source, cfg, missing),
    ...(scopes ? { scopes } : {}),
    ...(source === 'oauth' ? refreshFields(group as AuthKind, cfg, account) : {}),
  };
}

/**
 * What a login's source means for the health line. An ADC login made by hand, with gcloud's built-in client, has no
 * quota project unless gcloud was given one. The line says so, because cloud APIs may then fail with a quota error.
 */
function sourceDetail(source: 'oauth' | 'adc' | 'service-account' | undefined, cfg: RuntimeConfig, missing: string): string {
  if (source === 'oauth') return 'logged in';
  if (source === 'service-account') return 'service account key set up';
  if (source === undefined) return missing;
  const state = readAdcState(cfg);
  const quotaNote =
    !state.recorded && !state.quotaProject
      ? ' No quota project is set for this ADC login. If a call fails with a quota error, run: gcloud auth application-default set-quota-project <project-id>.'
      : '';
  return `signed in with Application Default Credentials.${quotaNote}`;
}

/** Asks Google about a group's login (or a named account). Makes network calls, so it runs only when asked. */
export async function liveHealth(group: string, cfg: RuntimeConfig, deps: GrantDeps = {}, account?: string): Promise<LiveHealth> {
  if (group === 'apikey') {
    return { state: 'not-applicable', detail: 'nothing to ask Google about for this group', missingScopes: [] };
  }
  const check =
    group === 'workspace-admin'
      ? await checkAdminDwdGrant(cfg, deps)
      : group === 'service-account'
        ? await checkServiceAccountGrant(cfg, deps)
        : await checkGrant(group as AuthKind, cfg, deps, account);
  return {
    state: check.state,
    detail: check.detail,
    account: check.account,
    expiresInSeconds: check.expiresInSeconds,
    ...(check.expiresInSeconds === undefined
      ? {}
      : { accessTokenExpiresInSeconds: check.expiresInSeconds, expiresNote: ACCESS_TOKEN_NOTE }),
    missingScopes: check.missingScopes,
  };
}

export interface ServerHealthInput {
  server: string;
  version: string;
  group: string | undefined;
  cfg: RuntimeConfig;
  /** Optional named account for OAuth groups (`health` account selector). */
  account?: string;
  /** Tools registered right now. */
  registered: number;
  /** Tools defined but not registered: they need a login, a scope, or GSM_ALLOW_WRITES. */
  hidden: number;
  writesAllowed: boolean;
  live: boolean;
  /** Non-runtime tool coverage for the checked OAuth account (provided by runServer). */
  accountTools?: { covered: number; hidden: number };
  /**
   * The toolset in use (GSM_TOOLSET), with the number of tools outside it. Only given when a toolset other than all was
   * asked for, so the report of a server on the default toolset has no such field.
   */
  toolset?: Record<string, unknown>;
}

/** The report of one server. The JSON it returns is what the health tool and `gsm health --json` show. */
export async function serverHealth(input: ServerHealthInput): Promise<Record<string, unknown>> {
  const rawLogin = input.group ? loginHealth(input.group, input.cfg, input.account) : null;
  const login =
    rawLogin && rawLogin.loggedIn && input.accountTools
      ? { ...rawLogin, accountTools: input.accountTools }
      : rawLogin;
  const report: Record<string, unknown> = {
    server: input.server,
    version: input.version,
    group: input.group ?? null,
    tools: { registered: input.registered, hidden: input.hidden, writesAllowed: input.writesAllowed },
    ...(input.toolset !== undefined ? { toolset: input.toolset } : {}),
    login,
  };
  if (input.live && input.group) {
    report.live = await liveHealth(input.group, input.cfg, {}, input.account);
  } else {
    report.live = 'not checked (ask with live: true)';
  }
  return report;
}
