/**
 * The card a voice call puts up when the voice agent isn't sure which chat to stop: gxserver's `confirm` frame
 * `{id, action: "stopSession", title, choices: [{session, title, detail}]}`, taken down by `confirmDone` `{id}`.
 * SEE-ALSO: server/src/voice_agent/control.rs in the Ghostex repo (`confirm_frame`).
 */

export type VoiceStopChoice = {
  /** `P..:G..` on the call's own computer, `S..:P..:G..` on another one. */
  session: string;
  title: string;
  /** The project and what the chat is doing: "Ghostex · working". */
  detail: string;
};

export type VoiceStopCard = {
  id: string;
  choices: VoiceStopChoice[];
  /** The choice whose Stop is under way. */
  stopping: string | null;
  /** The last press didn't reach the chat: the card says so. */
  failed: boolean;
};

/** The card of a `confirm` frame; null for a card about anything but stopping chats, which this phone can't answer. */
export function parseStopCard(frame: Record<string, unknown>): VoiceStopCard | null {
  if (typeof frame.id !== 'string' || frame.action !== 'stopSession' || !Array.isArray(frame.choices)) return null;
  const choices = frame.choices.flatMap((value): VoiceStopChoice[] => {
    const { session, title, detail } = (value ?? {}) as Record<string, unknown>;
    if (typeof session !== 'string' || session.length === 0 || typeof title !== 'string') return [];
    return [{ session, title, detail: typeof detail === 'string' ? detail : '' }];
  });
  return choices.length > 0 ? { id: frame.id, choices, stopping: null, failed: false } : null;
}

/** The project and chat ids of a choice, and whether they name a chat on another computer than the call's. */
export function stopChoiceIds(session: string): { projectId: string; sessionId: string; elsewhere: boolean } | null {
  const parts = session.split(':');
  if (parts.some((part) => part.length === 0)) return null;
  if (parts.length === 2) return { projectId: parts[0]!, sessionId: parts[1]!, elsewhere: false };
  if (parts.length === 3) return { projectId: parts[1]!, sessionId: parts[2]!, elsewhere: true };
  return null;
}
