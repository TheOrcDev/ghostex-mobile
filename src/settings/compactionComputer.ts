/**
 * Which computer Settings › Chat › Claude Code opens on when a chat sends someone there: the chat's
 * own, since each computer keeps its own compaction settings (`ClaudeCompactionRows.tsx`).
 */

let picked: string | null = null;

/** A chat on `machineId` is about to open the page. */
export function pickCompactionComputer(machineId: string): void {
  picked = machineId;
}

/** The computer the page was opened for, once: opened any other way, it shows the selected computer. */
export function takeCompactionComputer(): string | null {
  const machineId = picked;
  picked = null;
  return machineId;
}
