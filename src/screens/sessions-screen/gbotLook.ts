/**
 * A GBot's place in the GBots list and its main chat, through gxserver's `/api/gbots` on the computer's link (as the
 * voice screen saves a GBot's voice, voice/gbotVoice.ts): `setFace`, `pin`, `pause`, `openMain` (with `greet`, a
 * hello as its first message), `clearMain`, and the shared preferences every GBot reads (`prefsShow`, `prefsSet`).
 * A computer from before the GBots list answers these with its own "unknown op" sentence, which the caller shows.
 *
 * CDXC:GBots 2026-12-10 SEE-ALSO: server/src/gbots/look.rs, server/src/gbots/memory/prefs.rs, the DECISION in
 * contract/gbots.ts.
 */

import { chatMachineLink } from '../../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../../machines/credentials';

const OP_TIMEOUT_MS = 30_000;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Runs one `/api/gbots` op; throws the computer's own sentence when it refuses. */
export async function gbotsOp(
  machine: MachineConnectionTarget,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const answer = await chatMachineLink(machine).rpc('gbots', params, OP_TIMEOUT_MS);
  if (answer.error !== null) throw new Error(answer.error.message);
  return record(answer.result);
}

/** The chat `openMain` and `clearMain` answer (`chat`, server/src/gbots/session.rs `chat_summary`). */
export function chatOfAnswer(answer: Record<string, unknown>): { projectId: string; sessionId: string } | null {
  const chat = record(answer.chat);
  const sessionId = typeof chat.sessionId === 'string' ? chat.sessionId : '';
  const projectId = typeof chat.projectId === 'string' ? chat.projectId : '';
  return sessionId.length === 0 ? null : { projectId, sessionId };
}

/** Opens the bot's main chat (making it, with `greet` a hello first, when it has none). */
export async function openGbotMain(
  machine: MachineConnectionTarget,
  botId: string,
  greet = false,
): Promise<{ projectId: string; sessionId: string } | null> {
  return chatOfAnswer(await gbotsOp(machine, { op: 'openMain', bot: botId, greet }));
}

/** The shared preferences every GBot reads, as text. */
export async function readGbotsPrefs(machine: MachineConnectionTarget): Promise<string> {
  const answer = await gbotsOp(machine, { op: 'prefsShow' });
  const text = record(answer.preferences).text;
  return typeof text === 'string' ? text : '';
}

/** Saves the shared preferences; answers them as saved. */
export async function saveGbotsPrefs(machine: MachineConnectionTarget, text: string): Promise<string> {
  const answer = await gbotsOp(machine, { op: 'prefsSet', text });
  const saved = record(answer.preferences).text;
  return typeof saved === 'string' ? saved : text;
}
