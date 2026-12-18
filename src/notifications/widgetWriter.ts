/**
 * Writes the widget snapshot (`widgetSnapshot.ts`) into the App Group container after a session refresh and asks
 * WidgetKit to reload the widgets' timelines, once per write. Without a background push the widgets show what the
 * app last wrote; their data time says how old that is.
 *
 * - A refresh that changes nothing the widgets show writes nothing: the snapshot is compared without the seconds
 *   of its data time, which the widgets show to the minute. While the poll runs, an unchanged state is written
 *   again once a minute, so the data time stays current.
 * - Before any summary was read nothing is written (the widgets keep what they have); with no computer saved any
 *   more the snapshot is deleted.
 * - "Show session names" switched off takes the names out of the widgets also when no summary is there to rebuild
 *   the rows from (the computers cannot be reached, or the app just started): a snapshot that may carry names is then
 *   deleted, and the next summary writes it again. The app cannot read the file back, so the host keeps a record of
 *   whether it may carry names, across launches; a snapshot written without names is never deleted for this. A
 *   record that could not be read is "unknown": it counts as "may carry names" for deleting, but not as stored, so
 *   a write with names still stores the record first and does not happen when that fails.
 * - Usage: the selected computer's accounts (`agentAccounts`, the usage pane's read) are read at most every 2 minutes
 *   per computer, also across switching computers, and only while the summary poll runs: the computer answers from a
 *   reading of up to 2 minutes anyway, so a faster read brings nothing new. A reading older than 5 minutes, or of
 *   another computer, is not written; the large widget then shows no bars.
 *
 * Kept free of React Native so the rules are testable under `bun test`; `widgets.ts` wires it to the stores.
 */

import type { UsageBar } from '../usage/usageMeters';
import { cutRowNames, genericRowNames, type ActivitySource } from './contentState';
import { buildSnapshot, type WidgetAgent } from './widgetSnapshot';

export const USAGE_READ_EVERY_MS = 120_000;
export const USAGE_MAX_AGE_MS = 300_000;

/**
 * What is known of the record, kept across launches, of whether the snapshot in the App Group may carry session
 * names: `names`, it is stored that it may; `none`, it is stored (or was never stored) that it carries none;
 * `unknown`, the record could not be read, so the file may carry names but nothing says so in storage.
 */
export type NamesRecord = 'names' | 'none' | 'unknown';

/** The App Group file and WidgetKit (`modules/ghostex-widgets`). */
export type WidgetHost = {
  write: (json: string) => Promise<void>;
  remove: () => Promise<void>;
  reloadTimelines: () => void;
  /** The record as it is known now. */
  namesRecord: () => NamesRecord;
  /** Stores the record; resolves once it is stored, after which `namesRecord` is `names` or `none`. */
  rememberNames: (mayHold: boolean) => Promise<void>;
};

export type WidgetInputs = {
  /** False once the last computer was removed. */
  computersSaved: boolean;
  /** The enabled computers' summaries that were read. */
  sources: readonly ActivitySource[];
  selectedMachineId: string | null;
  /** Whether the summary poll runs (the app in the foreground with a computer selected). */
  polling: boolean;
  /** The Settings switch (`liveActivitySessionNames`): the agents lead with their sessions' names. */
  showSessionNames: boolean;
  /** Broadcast mode (`screenshotMode`): the agents' names are masked before they are written (`maskNames`). */
  broadcastMode?: boolean;
  /** The masks' generation (`wasmMaskGeneration`): new private values mask the names again. */
  maskGeneration?: number;
};

export type WidgetWriterDeps = {
  host: WidgetHost;
  now: () => number;
  /** The selected computer's usage bars (`buildUsageBars` over its `agentAccounts` answer). */
  readUsageBars: (machineId: string) => Promise<readonly UsageBar[]>;
  onError: (message: string) => void;
  /**
   * Masks the agents' names while Broadcast mode is on (`broadcastRows.ts`); null when they could not be masked in
   * time, and the snapshot is then written with generic names (`genericRowNames`).
   */
  maskNames?: (agents: readonly WidgetAgent[]) => Promise<WidgetAgent[] | null>;
};

export type WidgetWriter = {
  /**
   * Brings the snapshot in line with `inputs`. Resolves once the write it queued is done and, when it started a
   * usage read, once that read and the write it leads to are done.
   */
  sync: (inputs: WidgetInputs) => Promise<void>;
  invalidateUsage: (machineId: string) => void;
};

/** The last write deleted the snapshot. */
const REMOVED = 'removed';

export function createWidgetWriter(deps: WidgetWriterDeps): WidgetWriter {
  /** The last written state (`REMOVED` after a delete); null before the first write or after a failed one. */
  let lastShown: string | null = null;
  /** The last state a native call finished writing (`REMOVED` after a delete); null before one or after a failure. */
  let lastCommitted: string | null = null;
  /** Native calls run one after another. */
  let queue: Promise<void> = Promise.resolve();
  /** Per computer: its last usage reading and its last read, so switching back within 2 minutes reads nothing. */
  const usage = new Map<string, { readAt: number; bars: readonly UsageBar[] }>();
  const usageReads = new Map<string, { startedAt: number; done: boolean }>();
  let lastInputs: WidgetInputs | null = null;
  /** The last call queued may put names into the file (a write with session names shown). */
  let namesQueued = false;

  /**
   * Queues one native call. `names`: the call writes a snapshot built with session names shown. Unless the record
   * is known to be stored as `names`, it is stored before such a write, also when it is `unknown`, and a failure
   * to store it stops the write; it is cleared only after a write or delete without names went through. So
   * whatever fails or is cut short, a file that carries names always has `names` in storage.
   */
  const run = (shown: string, names: boolean, call: () => Promise<void>): Promise<void> => {
    lastShown = shown;
    namesQueued = names;
    queue = queue
      .then(() => (names && deps.host.namesRecord() !== 'names' ? deps.host.rememberNames(true) : undefined))
      .then(call)
      .then(() => {
        lastCommitted = shown;
      })
      .then(() => deps.host.reloadTimelines())
      .then(() => (!names && deps.host.namesRecord() !== 'none' ? deps.host.rememberNames(false) : undefined))
      .catch((error: unknown) => {
        // The next refresh writes again.
        lastShown = null;
        lastCommitted = null;
        deps.onError(`widgets: ${error instanceof Error ? error.message : String(error)}`);
      });
    return queue;
  };

  const remove = (): Promise<void> =>
    lastShown === REMOVED ? queue : run(REMOVED, false, () => deps.host.remove());

  const write = (inputs: WidgetInputs): Promise<void> => {
    if (!inputs.computersSaved) return remove();
    if (inputs.sources.length === 0) {
      /*
       * No summary to build rows without names from: with names switched off, a file that may carry them goes,
       * also one whose record is unknown.
       * CDXC:ScreenshotMode 2026-12-19 WHY: with Broadcast mode on and no summary to write a masked snapshot from
       * (offline after a restart), the snapshot left from before could carry raw names and account emails (Astra
       * re-review). It goes unless this writer itself wrote it masked with the current private values (a snapshot
       * masked before a new computer's SSH user was known would still show it, Astra sixth check).
       */
      // A write still queued is not written yet, and one that failed left the file as it was (CodeRabbit review): only
      // what a native call finished writing counts.
      const writtenMasked =
        lastShown === lastCommitted &&
        lastCommitted !== null &&
        lastCommitted.endsWith(`"maskGeneration":${inputs.maskGeneration ?? 0},"broadcastMode":true}`);
      if (inputs.broadcastMode === true && !writtenMasked) return remove();
      return !inputs.showSessionNames && (namesQueued || deps.host.namesRecord() !== 'none') ? remove() : queue;
    }
    const now = deps.now();
    const reading = inputs.selectedMachineId === null ? undefined : usage.get(inputs.selectedMachineId);
    const fresh = reading !== undefined && now - reading.readAt <= USAGE_MAX_AGE_MS;
    const broadcastMode = inputs.broadcastMode === true;
    // Only the label the widget shows goes into the file: an account's slot while Broadcast mode is on.
    const bars = (fresh ? reading.bars : []).map(
      ({ label, broadcastLabel, ...bar }): UsageBar => ({
        ...bar,
        label: broadcastMode ? (broadcastLabel ?? label) : label,
      }),
    );
    const maskNames = deps.maskNames;
    // Broadcast mode: full names, masked and then cut (`cutRowNames`).
    const masking = broadcastMode && maskNames !== undefined;
    const snapshot = buildSnapshot(inputs.sources, now, bars, inputs.showSessionNames, !masking);
    // `broadcastMode` stays last: a snapshot written masked is told by how this ends (`writtenMasked`).
    const shown = JSON.stringify({
      ...snapshot,
      writtenAt: snapshot.writtenAt.slice(0, 16),
      maskGeneration: broadcastMode ? (inputs.maskGeneration ?? 0) : 0,
      broadcastMode,
    });
    if (shown === lastShown) return queue;
    if (!masking) {
      const json = JSON.stringify(snapshot);
      return run(shown, inputs.showSessionNames, () => deps.host.write(json));
    }
    return run(shown, inputs.showSessionNames, async () => {
      const agents = await maskNames(snapshot.agents);
      await deps.host.write(
        JSON.stringify({ ...snapshot, agents: cutRowNames(agents ?? genericRowNames(snapshot.agents)) }),
      );
    });
  };

  /** Starts the selected computer's usage read when one is due; resolves after it and the write it leads to. */
  const readUsage = (inputs: WidgetInputs): Promise<void> => {
    const machineId = inputs.selectedMachineId;
    if (!inputs.polling || machineId === null) return Promise.resolve();
    const now = deps.now();
    const last = usageReads.get(machineId);
    if (last !== undefined && (!last.done || now - last.startedAt < USAGE_READ_EVERY_MS)) {
      return Promise.resolve();
    }
    const read = { startedAt: now, done: false };
    usageReads.set(machineId, read);
    return deps.readUsageBars(machineId).then(
      (bars) => {
        read.done = true;
        if (usageReads.get(machineId) !== read) return;
        usage.set(machineId, { readAt: deps.now(), bars });
        return lastInputs === null ? Promise.resolve() : write(lastInputs);
      },
      (error: unknown) => {
        read.done = true;
        deps.onError(`widgets usage: ${error instanceof Error ? error.message : String(error)}`);
      },
    );
  };

  return {
    invalidateUsage(machineId) {
      usage.delete(machineId);
      usageReads.delete(machineId);
    },
    sync: (inputs) => {
      lastInputs = inputs;
      return Promise.all([write(inputs), readUsage(inputs)]).then(() => undefined);
    },
  };
}
