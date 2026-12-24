/**
 * A computer's activity log (`/api/securityLog`, server/src/audit/): what paired, what was shared and the other
 * sensitive actions there, newest first. The phone only reads it.
 */
import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';

const METHOD = 'securityLog';
const TIMEOUT_MS = 20_000;
const LIMIT = 100;

export type ActivityEntry = {
  key: string;
  atMs: number;
  summary: string;
  outcome: string;
  /** Null on a request's own outcome line: who asked is on the request's line. */
  askedBy: string | null;
  target: string | null;
  reason: string | null;
};

export type ActivityLog =
  /** `changed`: the file was edited after Ghostex wrote it. */
  { kind: 'read'; entries: ActivityEntry[]; changed: boolean } | { kind: 'older' } | { kind: 'failed' };

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function activityLogOf(answer: unknown): ActivityLog {
  const log = answer as { entries?: unknown; check?: { intact?: unknown } } | null;
  if (!Array.isArray(log?.entries)) return { kind: 'failed' };
  const entries = log.entries.map((entry, index): ActivityEntry => {
    const outcomeLine = text(entry?.action)?.startsWith('approval.') === true;
    return {
      key: `${entry?.seq ?? ''}:${index}`,
      atMs: typeof entry?.atMs === 'number' ? entry.atMs : 0,
      summary: text(entry?.summary) ?? '',
      outcome: text(entry?.outcome) ?? '',
      askedBy: outcomeLine ? null : text(entry?.actor?.label),
      target: text(entry?.target),
      reason: text(entry?.reason),
    };
  });
  return { kind: 'read', entries, changed: log.check?.intact === false };
}

export async function readActivityLog(machine: MachineConnectionTarget): Promise<ActivityLog> {
  const link = chatMachineLink(machine);
  const route = await link.routeOrRepair();
  if (route === 'legacy') return { kind: 'older' };
  if (route !== 'socket') return { kind: 'failed' };
  const answer = await link.rpc(METHOD, { limit: LIMIT }, TIMEOUT_MS);
  if (answer.error === null) return activityLogOf(answer.result);
  return { kind: answer.error.code === 'notFound' ? 'older' : 'failed' };
}
