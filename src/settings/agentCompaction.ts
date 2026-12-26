/**
 * When a computer's long chats are compacted, as Settings › Agents shows it (`/api/readClaudeCompaction`): the sizes
 * shared by every agent and each agent's own switch and size. The user's decisions on these rows are in
 * screens/settings/AgentCompactionRows.tsx.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineRecord } from '../machines/store';

const CALL_TIMEOUT_MS = 15_000;

/** The desktop's "Compact chats above" choices (`CLAUDE_IDLE_COMPACT_MIN_TOKENS_OPTIONS`). */
export const ONLY_ABOVE_OPTIONS = [
  { value: '100000', label: '100K' },
  { value: '200000', label: '200K' },
  { value: '300000', label: '300K' },
  { value: '400000', label: '400K' },
  { value: '500000', label: '500K' },
] as const;

/** The desktop's "Offer to compact before sending" choices, with Never (`offerCompactBeforeSending` off). */
export const SEND_ABOVE_OPTIONS = [
  { value: 'auto', label: 'Automatic' },
  { value: '200000', label: '200K' },
  { value: '300000', label: '300K' },
  { value: '400000', label: '400K' },
  { value: '500000', label: '500K' },
  { value: 'never', label: 'Never' },
] as const;

export type SendAbove = Exclude<(typeof SEND_ABOVE_OPTIONS)[number]['value'], 'never'>;

export type OnlyAbove = (typeof ONLY_ABOVE_OPTIONS)[number]['value'];

/** An agent's own size: the shared one, or one of the sizes. */
export type OwnAbove = 'inherit' | OnlyAbove;

export type CompactionValues = {
  claudeIdleCompaction: boolean;
  claudeIdleCompactAbove: OnlyAbove;
  /** Null: the computer's Ghostex predates the switch, so the row is not shown. */
  offerCompactBeforeSending: boolean | null;
  /** When the card before sending asks. Null: the computer's Ghostex has no Automatic, so its switch shows instead. */
  compactBeforeSendingAbove: SendAbove | null;
  claudeOneHourPromptCache: boolean;
  /** False: Claude is on a subscription there, which has the 1-hour cache, so its row is not shown. */
  paysByToken: boolean;
  /** Null: the computer's Ghostex predates the switch, so the row is not shown. */
  compactWorkersBeforeReturn: boolean | null;
  /** Null: the computer's Ghostex predates the switch, so the row is not shown. */
  antigravityIdleCompaction: boolean | null;
  opencodeIdleCompaction: boolean | null;
  grokIdleCompaction: boolean | null;
  /** Null: the computer's Ghostex predates the agent's own size, so the row is not shown. */
  claudeCodeIdleCompactAbove: OwnAbove | null;
  /** Suggested prompts (`claudePromptSuggestions`). Null: the computer's Ghostex predates it, so the row is not shown. */
  claudePromptSuggestions: boolean | null;
  antigravityIdleCompactAbove: OwnAbove | null;
  opencodeIdleCompactAbove: OwnAbove | null;
  grokIdleCompactAbove: OwnAbove | null;
};

export type ReadCompaction =
  | { kind: 'values'; values: CompactionValues }
  | { kind: 'outdated' }
  | { kind: 'failed'; message: string };

function onlyAbove(value: unknown): OnlyAbove {
  return ONLY_ABOVE_OPTIONS.find((option) => option.value === String(value))?.value ?? '200000';
}

/** An agent's own size as the computer returns it; null when it returns none. */
function ownAbove(value: unknown): OwnAbove | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  return ONLY_ABOVE_OPTIONS.find((option) => option.value === String(value))?.value ?? 'inherit';
}

/** When the card before sending asks, as the computer returns it; null when it returns none. */
function sendAbove(value: unknown): SendAbove | null {
  if (typeof value !== 'string') return null;
  const option = SEND_ABOVE_OPTIONS.find((entry) => entry.value === value)?.value ?? 'auto';
  return option === 'never' ? 'auto' : option;
}

export async function readCompaction(machine: MachineRecord): Promise<ReadCompaction> {
  const answer = await chatMachineLink(machine).rpc('readClaudeCompaction', {}, CALL_TIMEOUT_MS);
  if (answer.error !== null) {
    // A computer whose Ghostex predates these settings: an update card, not a read error (Try again can't help).
    if (answer.error.code === 'notFound') return { kind: 'outdated' };
    return { kind: 'failed', message: answer.error.message };
  }
  const result = (answer.result ?? {}) as Record<string, unknown>;
  return {
    kind: 'values',
    values: {
      claudeIdleCompaction: result.idleCompaction !== false,
      claudeIdleCompactAbove: onlyAbove(result.idleCompactAbove),
      offerCompactBeforeSending:
        typeof result.offerCompactBeforeSending === 'boolean' ? result.offerCompactBeforeSending : null,
      compactBeforeSendingAbove: sendAbove(result.compactBeforeSendingAbove),
      claudeOneHourPromptCache: result.oneHourPromptCache === true,
      // CDXC:Settings 2026-12-24 DECISION in server/src/agents/claude_rows_shown.rs; an older computer doesn't say.
      paysByToken: result.paysByToken !== false,
      compactWorkersBeforeReturn:
        typeof result.compactWorkersBeforeReturn === 'boolean' ? result.compactWorkersBeforeReturn : null,
      antigravityIdleCompaction:
        typeof result.antigravityIdleCompaction === 'boolean' ? result.antigravityIdleCompaction : null,
      opencodeIdleCompaction:
        typeof result.opencodeIdleCompaction === 'boolean' ? result.opencodeIdleCompaction : null,
      grokIdleCompaction: typeof result.grokIdleCompaction === 'boolean' ? result.grokIdleCompaction : null,
      claudeCodeIdleCompactAbove: ownAbove(result.claudeCodeIdleCompactAbove),
      claudePromptSuggestions: typeof result.promptSuggestions === 'boolean' ? result.promptSuggestions : null,
      antigravityIdleCompactAbove: ownAbove(result.antigravityIdleCompactAbove),
      opencodeIdleCompactAbove: ownAbove(result.opencodeIdleCompactAbove),
      grokIdleCompactAbove: ownAbove(result.grokIdleCompactAbove),
    },
  };
}
