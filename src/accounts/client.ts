/**
 * A computer's Claude and Codex accounts and their sign-ins, for the phone's Accounts screen: gxserver's
 * `agentAccounts` on that computer, through the chat's own route (`sessionChatRpc`), as the usage pane reads it.
 *
 * A sign-in runs on the computer that keeps the account (`setupStart`), never on the phone: the phone only shows its
 * page link, its code box and its progress (`setupStatus`, polled), and types the code the browser shows into it
 * (`setupInput`). Every start says `fromAnotherDevice`, so the computer opens no browser of its own and a Codex
 * sign-in uses a one-time code (`userCode`) instead of a browser on that computer (server/src/accounts/setup.rs).
 *
 * CDXC:AgentProviders 2026-11-13 DECISION: User (Q2779 B, Q2780): another computer's accounts are managed from the
 * device the user holds; the phone gets the same flow as desktop Settings › Accounts with a computer switch, and the
 * chat panel's Reconnect opens it on the session's computer. A computer that can't be reached shows an honest line
 * instead of buttons that can't work (Q2781).
 *
 * SEE-ALSO: src/usage/client.ts, apps/desktop/src/app/window/settings_modal/tabs/accounts/connect.rs.
 */

import { sessionChatRpc } from '../chat/rust/transport';
import { wasmCoreBridge } from '../chat/rust/wasm-core/bridge';
import { arr, isTrue, obj, str } from '../chat/native/composer/json';
import type { MachineConnectionTarget } from '../machines/credentials';
import {
  buildUsageMeters,
  isSignInIgnored,
  isSignedOut,
  resetCount,
  usageDetails,
  usageProviderLabel,
  withUsageAccounts,
  type UsageAccount,
} from '../usage/usageMeters';

/** This phone's sign-ins on a computer: gxserver shows and lets change only the jobs of the owner that started them. */
export const MOBILE_ACCOUNTS_OWNER = 'ghostex-mobile-accounts';
/** Reading every account's usage afresh can take a while (it asks Claude and Codex). */
const LIST_TIMEOUT_MS = 60_000;
const JOB_TIMEOUT_MS = 30_000;

export type AccountProvider = 'claude' | 'codex';
export const ACCOUNT_PROVIDERS: readonly AccountProvider[] = ['claude', 'codex'];

export function isManagedProvider(provider: string): provider is AccountProvider {
  return provider === 'claude' || provider === 'codex';
}

/** What a request to the computer came back with: its answer, or why not (`unreachable`: it didn't get there). */
export type AccountsAnswer<T> = { ok: true; value: T } | { ok: false; unreachable: boolean; message: string };

/** One saved account on the computer (managed Claude/Codex or usage-only Cursor/Copilot). */
export type ManagedAccount = UsageAccount & {
  /** gxserver's state: `ready`, `loginRequired`, `identityChanged`, `unavailable`, `disabled`… */
  readonly status: string;
  /** The saved login needs a new sign-in (anything but ready, except turned off), as desktop's `needs_sign_in`. */
  readonly needsSignIn: boolean;
  readonly chatCount?: number;
  readonly stale?: boolean;
  readonly automatic?: boolean;
  readonly startsHere?: boolean;
  readonly defaultLabel?: string;
  readonly badgeColor?: string;
  readonly shown?: boolean;
  readonly disabled: boolean;
  /**
   * The computer takes this phone's Sign in for this usage-only entry (gxserver's `signInFromPhone`, the Antigravity
   * entry since 2026-12-01). An older computer doesn't send it, and the row keeps "Sign in again in Ghostex on …".
   */
  readonly signInFromPhone: boolean;
  /**
   * RFC 3339: when this Claude sign-in ends and needs a new one (gxserver's `signInEndsAt`), or '' when it is not
   * known: an older computer or Claude Swap doesn't say.
   */
  readonly signInEndsAt: string;
  /** It ends within a week (`signInEndsSoon`): the row offers Sign in again before it does. */
  readonly signInEndsSoon: boolean;
};

/**
 * The computer's one Antigravity sign-in as Settings > Accounts shows it (gxserver's `antigravitySignIn`,
 * server/src/agent_sign_in.rs `antigravity_settings_state`): a chat's, setup's or Settings' alike.
 */
export type AntigravitySignIn = {
  /** `waiting`, `checking`, `failed` or `idle`. */
  readonly state: string;
  /** The sign-in page (https only), once agy printed it. */
  readonly url: string;
  /** The sign-in a pasted code is for. */
  readonly signInId: string;
  /** The sign-in that ended signed in a moment ago. */
  readonly signedInId: string;
  /**
   * Switch Google account, started on the computer. It stays there from start to finish: the phone gets no page or
   * id for it (gxserver's `hide_switch_from_phone`) and only says it is happening on the computer.
   */
  readonly switching: boolean;
  /** gxserver's fixed sentence when it failed. */
  readonly error: string;
  /** `refused` when the code was wrong or spent. */
  readonly codeFailure: string;
};

/** A sign-in as gxserver reports it (`setupJobs`). */
export type SignInJob = {
  readonly id: string;
  readonly provider: AccountProvider;
  /** `signingIn`, `saving`, `complete` or `failed`. */
  readonly status: string;
  readonly url: string;
  readonly output: string;
  /** A Codex device-code sign-in's one-time code. */
  readonly userCode: string;
  /**
   * The usual Codex sign-in (after Sign in another way): its last page can't load on the phone, so its address is
   * pasted (`setupInput`) and the computer hands it to the login. False from a gxserver older than 2026-12-12.
   */
  readonly takesAddress: boolean;
  readonly error: string;
  /** The account it reconnects, or the account it added once complete. */
  readonly accountId: string;
  readonly reconnect?: boolean;
  readonly alreadySaved?: boolean;
  readonly acknowledged: boolean;
};

async function call(machine: MachineConnectionTarget, params: Record<string, unknown>, timeoutMs: number) {
  const answer = await sessionChatRpc(machine, 'agentAccounts', params, timeoutMs);
  if (answer.error !== null) {
    const code = answer.error.code;
    return {
      ok: false as const,
      unreachable: code === 'unreachable' || code === 'cloudBoxUnavailable' || code === 'cloudBoxAsleep',
      message: answer.error.message,
    };
  }
  return { ok: true as const, value: answer.result };
}

/** What the computer's `list` answers: its accounts, and what its own Add account offers of the usage-only kinds. */
export type ManagedAccounts = {
  readonly accounts: ManagedAccount[];
  /**
   * The usage-only kinds the computer's Settings › Accounts › Add account offers (gxserver's `usageProvidersOffered`,
   * server/src/accounts/usage_only/mod.rs `offered_here`), or null from a computer too old to say.
   */
  readonly usageProvidersOffered: readonly string[] | null;
};

/** The computer's saved accounts (managed Claude/Codex and usage-only accounts) with their meters, turned-off ones last per group. */
export async function readManagedAccounts(
  machine: MachineConnectionTarget,
  refresh: boolean,
): Promise<AccountsAnswer<ManagedAccounts>> {
  const answer = await call(machine, { operation: 'list', ...(refresh ? { refresh: true } : {}) }, LIST_TIMEOUT_MS);
  if (!answer.ok) return answer;
  const offered = obj(answer.value)?.usageProvidersOffered;
  const usageProvidersOffered = Array.isArray(offered)
    ? offered.filter((provider): provider is string => typeof provider === 'string')
    : null;
  const managedRows = arr(obj(answer.value)?.accounts).filter(
    (row) => isManagedProvider(str(row, 'provider')) && isTrue(row, 'registered'),
  );
  // Usage-only accounts (Antigravity, Cursor, Copilot, etc.) arrive under `usageAccounts`; older computers omit it.
  const normalizedUsage = withUsageAccounts({ accounts: [], usageAccounts: arr(obj(answer.value)?.usageAccounts) });
  const usageRows = arr(obj(normalizedUsage)?.accounts).filter((row) => isTrue(row, 'registered'));
  const rows = [...managedRows, ...usageRows];
  // The core projects the meters as the chat panel and the usage pane draw them; without it managed rows keep their
  // names and usage-only rows fall back to local concise window formatting.
  const nowMs = Date.now();
  let columns: unknown = [];
  if (rows.length > 0) {
    try {
      columns = await wasmCoreBridge.call({
        op: 'accountUsageColumns',
        args: [JSON.stringify({ accounts: rows }), nowMs],
      });
    } catch {
      // No chat core yet: names and states (plus local fallback bars for usage-only rows).
    }
  }
  const meters = new Map(
    buildUsageMeters({ accounts: rows }, columns, nowMs).map((account) => [
      `${account.provider}:${account.id}`,
      account,
    ]),
  );
  const toManaged = (row: unknown): ManagedAccount => {
    const id = str(row, 'id');
    const provider = str(row, 'provider').trim().toLowerCase();
    const usageOnly = isTrue(row, 'usageOnly');
    const name = str(row, 'name') || (usageOnly ? usageProviderLabel(provider) : '');
    const email = str(row, 'email');
    const status = str(row, 'status');
    const disabled = isTrue(row, 'userDisabled') || status === 'disabled';
    const rule = obj(obj(obj(answer.value)?.newSessionAccounts)?.[provider]);
    const pinned = str(rule, 'rule') === 'pinned' ? str(rule, 'id') : '';
    const target = managedRows.find((other) => str(other, 'id') === pinned);
    const projected = meters.get(`${provider}:${id}`);
    const rowMeters = projected?.meters ?? [];
    return {
      id,
      provider,
      name,
      email: email === name ? '' : email,
      chatCount: Number(obj(row)?.sessionCount ?? 0),
      stale: isTrue(row, 'usageStale'),
      automatic: isTrue(row, 'eligible'),
      startsHere: pinned === id,
      defaultLabel: pinned
        ? isTrue(target, 'userDisabled') || str(target, 'status') === 'disabled'
          ? `Auto while ${str(target, 'name') || 'the selected account'} is paused`
          : str(target, 'name') || 'Pinned'
        : str(rule, 'rule') === 'auto' || !str(rule, 'rule')
          ? 'Auto'
          : 'Custom rule',
      badgeColor: str(row, 'color') || 'neutral',
      shown: isTrue(row, 'showInTitlebar'),
      usageError: str(row, 'usageError'),
      meters: rowMeters,
      unavailable: rowMeters.length === 0,
      hub: '',
      signedOut: isSignedOut(row),
      signInIgnored: usageOnly ? false : isSignInIgnored(row),
      resets: usageOnly ? null : resetCount(row),
      usageOnly,
      status,
      plan: usageOnly ? str(row, 'plan').trim() : '',
      details: usageOnly ? (projected?.details ?? usageDetails(row)) : [],
      disabled,
      needsSignIn: usageOnly
        ? !disabled && status === 'loginRequired'
        : !disabled && status !== 'ready' && status !== 'loading' && status.length > 0,
      signInFromPhone: usageOnly && provider === 'antigravity' && isTrue(row, 'signInFromPhone'),
      signInEndsAt: !usageOnly && !disabled && status === 'ready' ? str(row, 'signInEndsAt') : '',
      signInEndsSoon: !usageOnly && !disabled && status === 'ready' && isTrue(row, 'signInEndsSoon'),
    };
  };
  const managed = managedRows.map(toManaged);
  const usageOnlyAccounts = usageRows.map(toManaged);
  return {
    ok: true,
    value: {
      accounts: [
        ...managed.filter((a) => !a.disabled),
        ...managed.filter((a) => a.disabled),
        ...usageOnlyAccounts.filter((a) => !a.disabled),
        ...usageOnlyAccounts.filter((a) => a.disabled),
      ],
      usageProvidersOffered,
    },
  };
}

function jobs(value: unknown): SignInJob[] {
  return arr(obj(value)?.setupJobs).map((job) => ({
    id: str(job, 'id'),
    provider: (str(job, 'provider') === 'codex' ? 'codex' : 'claude') as AccountProvider,
    status: str(job, 'status'),
    url: str(job, 'url'),
    output: str(job, 'output'),
    userCode: str(job, 'userCode'),
    takesAddress: isTrue(job, 'takesAddress'),
    error: str(job, 'error'),
    accountId: str(job, 'accountId'),
    alreadySaved: isTrue(job, 'alreadySaved'),
    reconnect: isTrue(job, 'reconnect'),
    acknowledged: isTrue(job, 'acknowledged'),
  }));
}

async function jobCall(machine: MachineConnectionTarget, params: Record<string, unknown>) {
  const answer = await call(machine, { owner: MOBILE_ACCOUNTS_OWNER, ...params }, JOB_TIMEOUT_MS);
  return answer.ok ? { ok: true as const, value: jobs(answer.value) } : answer;
}

/**
 * Starts a sign-in on the computer: a new account of `provider`, or again for saved account `accountId`. `codexBrowser`
 * runs Codex's usual sign-in instead of the one-time code (Sign in another way; CDXC:AgentProviders 2026-12-12 in
 * gxserver's agent_sign_in_address.rs). An older gxserver ignores it and shows a code again.
 */
export function startSignIn(
  machine: MachineConnectionTarget,
  provider: AccountProvider,
  accountId: string | null,
  codexBrowser = false,
) {
  return jobCall(machine, {
    operation: 'setupStart',
    provider,
    shareHistory: true,
    fromAnotherDevice: true,
    ...(accountId !== null ? { accountId } : {}),
    ...(codexBrowser ? { codexBrowser: true } : {}),
  });
}

export const readSignIns = (machine: MachineConnectionTarget) => jobCall(machine, { operation: 'setupStatus' });
/**
 * The code the sign-in page showed, over the chat link only: with the link down the answer says to reconnect and press
 * Send again (src/chat/rust/transport.ts `linkOnlyButton`).
 */
export const sendSignInCode = (machine: MachineConnectionTarget, jobId: string, input: string) =>
  jobCall(machine, { operation: 'setupInput', jobId, input });
export const cancelSignIn = (machine: MachineConnectionTarget, jobId: string) =>
  jobCall(machine, { operation: 'setupCancel', jobId });
export const acknowledgeSignIn = (machine: MachineConnectionTarget, jobId: string) =>
  jobCall(machine, { operation: 'setupAcknowledge', jobId });

function antigravitySignIn(value: unknown): AntigravitySignIn {
  const state = obj(obj(value)?.antigravitySignIn);
  const url = str(state, 'url');
  return {
    state: str(state, 'state'),
    // Only a web page: the card's button never opens another kind of address.
    url: url.startsWith('https://') ? url : '',
    signInId: str(state, 'signInId'),
    signedInId: str(state, 'signedInId'),
    switching: isTrue(state, 'switching'),
    error: str(state, 'error'),
    codeFailure: str(state, 'codeFailure'),
  };
}

async function antigravityCall(
  machine: MachineConnectionTarget,
  params: Record<string, unknown>,
): Promise<AccountsAnswer<AntigravitySignIn>> {
  const answer = await call(machine, params, JOB_TIMEOUT_MS);
  return answer.ok ? { ok: true, value: antigravitySignIn(answer.value) } : answer;
}

/**
 * Antigravity's Sign in on the computer, from this phone (`signInAntigravity`; gxserver lets the owner's paired phones
 * start it since 2026-12-01, Q230). It reuses a sign-in a chat or Settings already runs there. Switch Google account
 * stays on the computer.
 */
export const startAntigravitySignIn = (machine: MachineConnectionTarget, accountId: string) =>
  antigravityCall(machine, { operation: 'signInAntigravity', id: accountId });
export const readAntigravitySignIn = (machine: MachineConnectionTarget) =>
  antigravityCall(machine, { operation: 'antigravitySignInStatus' });
export const cancelAntigravitySignIn = (machine: MachineConnectionTarget) =>
  antigravityCall(machine, { operation: 'cancelAntigravitySignIn' });

/**
 * The code the sign-in page showed, for sign-in `signInId`, over the chat link only (`agentSignInCode`, the chat
 * card's call): with the link down it is not sent another way and the answer says to reconnect and press Finish
 * again (src/chat/rust/transport.ts `linkOnlyButton`).
 */
export async function sendAntigravityCode(
  machine: MachineConnectionTarget,
  signInId: string,
  code: string,
): Promise<AccountsAnswer<null>> {
  const answer = await sessionChatRpc(
    machine,
    'agentSignInCode',
    { agentId: 'antigravity', signInId, code },
    JOB_TIMEOUT_MS,
  );
  if (answer.error === null) return { ok: true, value: null };
  const failure = answer.error.code;
  // A dropped link (a Cloud Box's too): the box keeps the code for Finish again.
  return {
    ok: false,
    unreachable: failure === 'unreachable' || failure === 'cloudBoxUnavailable' || failure === 'cloudBoxAsleep',
    message: answer.error.message,
  };
}

/** The login is asking for the code the browser shows (Claude's "Paste code here if prompted"), as desktop reads it. */
export function asksForCode(output: string): boolean {
  const text = output.toLowerCase();
  return (
    text.includes('paste code') ||
    text.includes('enter code') ||
    text.includes('authorization code') ||
    text.includes('paste the code')
  );
}

export function signInRunning(job: SignInJob): boolean {
  return job.status !== 'complete' && job.status !== 'failed';
}

/** Same saved-account operations as the computer. No changes to the paired-device protocol. */
export type Preference = 'default' | 'autoDefault' | 'sidebar' | 'pause' | 'automatic' | 'manual' | 'remove';
export function changeAccount(machine: MachineConnectionTarget, account: ManagedAccount, preference: Preference) {
  const { id, provider } = account;
  const params =
    preference === 'default' || preference === 'autoDefault'
      ? {
          operation: 'defaultAccount',
          provider,
          choice: preference === 'default' ? { rule: 'pinned', id } : { rule: 'auto' },
        }
      : preference === 'sidebar'
        ? { operation: 'setTitlebar', id, shown: !account.shown }
        : preference === 'remove'
          ? { operation: 'remove', id }
          : preference === 'pause'
            ? { operation: 'setEnabled', id, enabled: account.disabled }
            : {
                operation: 'update',
                id,
                name: account.name,
                color: account.badgeColor,
                eligible: preference === 'automatic',
              };
  return call(machine, params, LIST_TIMEOUT_MS);
}
