/**
 * Reads a computer's Claude and Codex accounts with their usage: gxserver's `agentAccounts` with `operation: "list"`,
 * the read behind Settings › Accounts on the computer, which needs no chat session (the chat's Accounts panel reads
 * the same answer with `operation: "session"`). It travels as the chat's own requests do (`sessionChatRpc`): over the
 * computer's warm link (`POST /api/agentAccounts`) or, on an older link, `ghostex session-chat-rpc agentAccounts`.
 * gxserver answers from its last reading while that is under two minutes old; `refresh` asks for a newer one, as the
 * Accounts panel's Refresh does.
 *
 * SEE-ALSO: server/src/accounts/endpoint.rs (`dispatch`, `state_value`), server/src/accounts/runtime.rs (`refresh`),
 * server/src/ghostex_cli/session_chat_rpc.rs (`SESSION_CHAT_RPC_METHODS`)
 */

import { sessionChatRpc } from '../chat/rust/transport';
import { wasmCoreBridge } from '../chat/rust/wasm-core/bridge';
import type { MachineConnectionTarget } from '../machines/credentials';
import {
  buildUsageMeters,
  orderByLimitsCards,
  savedAccountRows,
  savedLimitsOrder,
  withHubAccounts,
  withUsageAccounts,
  type LimitsAccount,
} from './usageMeters';

/** A computer reading every account's usage afresh can take a while (it asks Claude and Codex). */
const ACCOUNTS_TIMEOUT_MS = 60_000;

/** gxserver's `agentAccounts` answer as it came; throws the computer's or the route's sentence. */
export async function readAccountsAnswer(machine: MachineConnectionTarget, refresh: boolean): Promise<unknown> {
  const answer = await sessionChatRpc(
    machine,
    'agentAccounts',
    { operation: 'list', ...(refresh ? { refresh: true } : {}) },
    ACCOUNTS_TIMEOUT_MS,
  );
  if (answer.error !== null) throw new Error(answer.error.message);
  return answer.result;
}

/**
 * Reads one account's usage again now (`readUsageNow`): a Claude account off Claude Code's own usage screen on the
 * computer, a Codex account from its usage service; the next `list` then carries it. A computer whose gxserver
 * predates the operation refuses it, and the caller falls back to a fresh `list`.
 *
 * SEE-ALSO: server/src/accounts/usage_screen.rs (`read_now`)
 */
export async function readAccountUsageNow(machine: MachineConnectionTarget, accountId: string): Promise<void> {
  // The read starts Claude Code on the computer, so it gets longer than a list.
  const answer = await sessionChatRpc(machine, 'agentAccounts', { operation: 'readUsageNow', id: accountId }, 120_000);
  if (answer.error !== null) throw new Error(answer.error.message);
}

/**
 * Uses one of an account's limit resets (`redeemReset`, the one the computer's account pop-up and `ghostex accounts
 * use-reset` use), after the person confirmed it on its Limits card. `requestId` is kept for that reset's retries so a
 * retried claim never spends a second one. The computer reads the account's usage again before it answers.
 *
 * SEE-ALSO: server/src/accounts/reset_claim.rs (`redeem`), server/src/server/accounts_http.rs (who may use one)
 */
export async function redeemLimitReset(
  machine: MachineConnectionTarget,
  accountId: string,
  creditId: string,
  requestId: string,
): Promise<{ outcome: string; message: string }> {
  const answer = await sessionChatRpc(
    machine,
    'agentAccounts',
    { operation: 'redeemReset', id: accountId, creditId, requestId },
    90_000,
  );
  if (answer.error !== null) throw new Error(answer.error.message);
  const result = (answer.result ?? {}) as { outcome?: unknown; message?: unknown };
  return {
    outcome: typeof result.outcome === 'string' ? result.outcome : 'failed',
    message: typeof result.message === 'string' ? result.message : '',
  };
}

/**
 * "Don't use on <computer>" and its Undo (`setSignInIgnored`): the computer keeps it on the account, so its desktop
 * sidebar and this pane both stop warning that the account is signed out there, until it signs in there again.
 *
 * SEE-ALSO: server/src/accounts/model.rs (`SavedAccount::sign_in_ignored`)
 */
export async function setSignInIgnored(
  machine: MachineConnectionTarget,
  accountId: string,
  ignored: boolean,
): Promise<void> {
  const answer = await sessionChatRpc(
    machine,
    'agentAccounts',
    { operation: 'setSignInIgnored', id: accountId, ignored },
    30_000,
  );
  if (answer.error !== null) throw new Error(answer.error.message);
}

/** The Limits tab's reading: the cards' accounts, and the computer's saved order (null: it can't keep one). */
export type LimitsReading = { readonly accounts: LimitsAccount[]; readonly order: string[] | null };

/**
 * The accounts with core-projected meters at the time of the answer, for the usage pane's Limits: in the core's
 * `limitsCards` order (the user's saved order, then closest to a limit first), each with its limits.
 */
export async function readAccountUsage(machine: MachineConnectionTarget, refresh: boolean): Promise<LimitsReading> {
  // The computer's CLIProxyAPI hub accounts and usage-only accounts (Cursor, Copilot, etc.)
  // show under its Claude and Codex accounts (`withHubAccounts`, `withUsageAccounts`).
  const answer = withUsageAccounts(withHubAccounts(await readAccountsAnswer(machine, refresh)));
  return projectLimits(answer);
}

/** The accounts whose limits may come from another computer's reading. */
export const BORROWED_PROVIDERS: readonly string[] = ['claude', 'codex'];

/** The same visible meters the desktop gets from a connected computer. */
export async function readAccountMeters(machine: MachineConnectionTarget): Promise<LimitsAccount[]> {
  const reply = await sessionChatRpc(machine, 'agentAccounts', { operation: 'titlebar' }, ACCOUNTS_TIMEOUT_MS);
  if (reply.error !== null) throw new Error(reply.error.message);
  const rows = await projectLimits(reply.result);
  return rows.accounts.filter((row) =>
    BORROWED_PROVIDERS.includes(row.provider) && row.id.length > 0 && !row.hub && row.limits.length > 0
  );
}

async function projectLimits(answer: unknown): Promise<LimitsReading> {
  const nowMs = Date.now();
  const columns = await wasmCoreBridge.call({
    op: 'accountUsageColumns',
    args: [JSON.stringify(answer), nowMs],
  });
  const order = savedLimitsOrder(answer);
  const cards = await wasmCoreBridge.call({
    op: 'limitsCards',
    args: [JSON.stringify(savedAccountRows(answer)), nowMs, ...(order === null ? [] : [JSON.stringify(order)])],
  });
  return { accounts: orderByLimitsCards(buildUsageMeters(answer, columns, nowMs), cards), order };
}

/**
 * Saves the Limits cards' new order on the computer (`setLimitsOrder`, gxserver's accounts/limits_order.rs): `shown` is
 * the cards this tab shows, in their new order; the computer keeps the rest of its saved order after them, and every
 * client of the computer (its own app, other computers, the web build) shows the cards in it.
 */
export async function setLimitsOrder(machine: MachineConnectionTarget, shown: readonly string[]): Promise<void> {
  const answer = await sessionChatRpc(machine, 'agentAccounts', { operation: 'setLimitsOrder', order: shown }, 30_000);
  if (answer.error !== null) throw new Error(answer.error.message);
}
