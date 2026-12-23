/**
 * What Export asks and remembers on the phone, and the line a chat move shows when the branches differ.
 *
 * A port of packages/gx-core/src/handoff_prefs.rs and handoff_target.rs (gx-core runs on neither the phone nor its
 * WebAssembly chat core), held to them by `handoffFixture.json`, which packages/gx-core/src/handoff_fixture_tests.rs
 * writes from the Rust functions.
 */

/** The first line of the branch notice, or null when there is nothing to warn about. */
export function branchDifferenceLine(
  sourceBranch: string | null,
  targetBranch: string | null,
  targetLabel: string,
): string | null {
  const source = sourceBranch?.trim() ?? '';
  const target = targetBranch?.trim() ?? '';
  if (source.length === 0 || target.length === 0 || source === target) return null;
  return `This chat is on ${source}; the project on ${targetLabel} is on ${target}.`;
}

/** What the file holds beyond its messages. All off until the user changes them. */
export type HandoffInclude = { commands: boolean; patches: boolean; reasoning: boolean };

/**
 * How much of the conversation the file holds: the "Whole conversation" switch, and while it is off
 * the slider's last 1 to 100 turns (handoff_prefs.rs, CDXC:TranscriptExport 2026-11-03).
 */
export type HandoffHistory = { all: boolean; turns: number };

/** The slider's stops. */
export const HANDOFF_HISTORY_STOPS: readonly number[] = [1, 2, 3, 5, 10, 20, 50, 100];
export const HANDOFF_HISTORY_DEFAULT_TURNS = 20;

/** The stop nearest `turns`, the lower one on a tie. */
export function handoffHistoryStop(turns: number): number {
  let nearest = HANDOFF_HISTORY_STOPS[0] ?? HANDOFF_HISTORY_DEFAULT_TURNS;
  for (const stop of HANDOFF_HISTORY_STOPS) {
    if (Math.abs(stop - turns) < Math.abs(nearest - turns)) nearest = stop;
  }
  return nearest;
}

/** The stop's index on the slider. */
export function handoffHistoryStopIndex(turns: number): number {
  return Math.max(0, HANDOFF_HISTORY_STOPS.indexOf(handoffHistoryStop(turns)));
}

/** The computer's `--last-turns`: null for the whole conversation. */
export function handoffLastTurns(history: HandoffHistory): number | null {
  return history.all ? null : history.turns;
}

/** The slider's value and the Include heading's first half: "Last 20 turns", "Last turn", "Whole conversation". */
export function handoffHistoryLabel(history: HandoffHistory): string {
  if (history.all) return 'Whole conversation';
  return history.turns === 1 ? 'Last turn' : `Last ${history.turns} turns`;
}

/** The Include heading, e.g. "Last 10 turns · Messages only". */
export function handoffIncludeSummary(history: HandoffHistory, include: string): string {
  return `${handoffHistoryLabel(history)} · ${include}`;
}

/** About how many tokens `bytes` of the file are: "900", "9k", "1.2M". A token is about four bytes. */
export function handoffTokensText(bytes: number): string {
  const tokens = Math.ceil(bytes / 4);
  if (tokens < 1_000) return String(Math.max(10, Math.ceil(tokens / 10) * 10));
  if (tokens < 999_500) return `${Math.floor((tokens + 500) / 1_000)}k`;
  const tenths = Math.floor((tokens + 50_000) / 100_000);
  return tenths % 10 === 0 ? `${tenths / 10}M` : `${Math.floor(tenths / 10)}.${tenths % 10}M`;
}

/**
 * The slider's hint from the computer's count (`ghostex count-transcript-turns`): "10 of 120 turns ·
 * about 9k tokens (the whole is 87k)". `lastTurnsBytes[i]` is the size of the last `i + 1` turns.
 */
export function handoffHistoryEstimate(
  history: HandoffHistory,
  turns: number,
  wholeBytes: number,
  lastTurnsBytes: readonly number[],
): string {
  if (history.all || history.turns >= turns) {
    const allOfIt = turns === 1 ? 'The one turn' : `All ${turns} turns`;
    return `${allOfIt} · about ${handoffTokensText(wholeBytes)} tokens`;
  }
  const kept = lastTurnsBytes[history.turns - 1] ?? wholeBytes;
  return `${history.turns} of ${turns} turns · about ${handoffTokensText(kept)} tokens (the whole is ${handoffTokensText(wholeBytes)})`;
}

export type HandoffPrefs = {
  include: HandoffInclude;
  includeOpen: boolean;
  history: HandoffHistory;
};

const PREFS_VERSION = 2;

/**
 * Reads a saved value, of this shape or an older one. A value from before this shape carries switches
 * the old dialog defaulted on, so they can't tell a choice from a default: everyone starts at the new
 * default.
 */
export function parseHandoffPrefs(value: unknown): HandoffPrefs {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const current = saved.version === PREFS_VERSION;
  return {
    include: {
      commands: current && saved.includeCommands === true,
      patches: current && saved.includePatches === true,
      reasoning: current && saved.includeReasoning === true,
    },
    includeOpen: current && saved.includeOpen === true,
    // Saved before the slider: its default.
    history: {
      all: current && saved.historyAll === true,
      turns:
        current && typeof saved.historyTurns === 'number' && Number.isFinite(saved.historyTurns) && saved.historyTurns >= 0
          ? handoffHistoryStop(Math.floor(saved.historyTurns))
          : HANDOFF_HISTORY_DEFAULT_TURNS,
    },
  };
}

/** The value to save, in this shape. */
export function handoffPrefsJson(prefs: HandoffPrefs): Record<string, unknown> {
  return {
    version: PREFS_VERSION,
    includeCommands: prefs.include.commands,
    includePatches: prefs.include.patches,
    includeReasoning: prefs.include.reasoning,
    includeOpen: prefs.includeOpen,
    historyAll: prefs.history.all,
    historyTurns: prefs.history.turns,
  };
}
