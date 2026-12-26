/**
 * Hands what was typed before a chat existed (`startingChats.ts`) to that chat: into its box, and sent when Send was
 * tapped. The chat's host is held here meanwhile, so the message goes whether or not its screen is open.
 */

import { acquireRustChatHost } from '../rust/host';
import type { RustChatHost, RustChatTarget } from '../rust/host';
import { useStartingChats } from './startingChats';

/**
 * The new chat whose starting screen still had the keyboard as the chat took its place, until its box takes it over.
 *
 * CDXC:SessionChat 2026-12-26 WHY:
 * The starting screen's field asks for the keyboard and goes with that screen, and nothing gave the focus to the chat's
 * own box. On Android the keyboard stayed (or only came up then) with no field behind it, so everything typed was lost
 * until a tap on the box; on the iPhone it closed under the typing.
 */
let typingIn: { chat: string; until: number } | null = null;
/** A chat whose box shows later than this opens like any other, with no keyboard. */
const TAKE_OVER_MS = 10_000;

const chatKey = (machineId: string, sessionId: string): string => JSON.stringify([machineId, sessionId]);

/** The starting screen's field was being typed in: this chat's box goes on with the keyboard once it is there. */
export function handOverTyping(machineId: string, sessionId: string): void {
  typingIn = { chat: chatKey(machineId, sessionId), until: Date.now() + TAKE_OVER_MS };
}

/** Whether this chat's box takes the keyboard over; answers yes once. */
export function takeOverTyping(machineId: string, sessionId: string): boolean {
  if (typingIn?.chat !== chatKey(machineId, sessionId)) return false;
  const inTime = Date.now() <= typingIn.until;
  typingIn = null;
  return inTime;
}

/** How long the chat may take to be ready for text. */
const READY_WAIT_MS = 60_000;
/** Kept open after the hand-over, so the draft or the message reaches the computer with no screen on the chat. */
const SETTLE_MS = 20_000;
/** How long a starting screen that is being typed in waits for its chat before it makes way anyway. */
const TYPING_WAIT_MS = 10_000;
/** No key for this long is a pause in the typing, longer than the one between two words. */
const TYPING_PAUSE_MS = 1_500;

/**
 * Tells once the chat takes text and the typing in its starting screen pauses or was sent; with null when the chat was
 * not ready in time.
 *
 * CDXC:SessionChat 2026-12-26 WHY:
 * What was typed before the chat existed must be in its box before that box shows and takes the keyboard. Put in while
 * the person types, it was lost: a field that is being typed in keeps its own text over the one it is given. And keys
 * pressed while one screen takes the other's place reach neither field, so the change waits for a pause.
 */
export function whenChatTakesText(
  target: RustChatTarget,
  startingId: string,
  tell: (host: RustChatHost | null) => void,
): void {
  const { host, release } = acquireRustChatHost(target);
  const ready = (): boolean => host.getState()?.composer?.ready === true;
  let typedAt = Date.now();
  let pause: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    clearTimeout(late);
    clearTimeout(pause);
    unsubscribe();
    unsubscribeTyping();
    tell(ready() ? host : null);
    setTimeout(release, SETTLE_MS);
  };
  const attempt = (): void => {
    if (done || !ready()) return;
    clearTimeout(pause);
    const sent = useStartingChats.getState().chats[startingId]?.sending === true;
    const left = sent ? 0 : typedAt + TYPING_PAUSE_MS - Date.now();
    if (left > 0) pause = setTimeout(attempt, left);
    else finish();
  };
  const unsubscribe = host.subscribe(attempt);
  const unsubscribeTyping = useStartingChats.subscribe((now, before) => {
    if (now.chats[startingId]?.text !== before.chats[startingId]?.text) typedAt = Date.now();
    attempt();
  });
  const late = setTimeout(() => {
    if (!ready()) finish();
  }, TYPING_WAIT_MS);
  attempt();
}

/** Puts the first message into a chat that takes text. What was typed in its own box since it opened stays, under it. */
export function putFirstMessage(host: RustChatHost, { text, send }: { text: string; send: boolean }): void {
  const typed = host.getState()?.composer?.text ?? '';
  host.composerInput.replace(typed.trim().length > 0 ? `${text}\n\n${typed}` : text);
  if (send) host.composerInput.submit('send');
}

/** `onLate` is told when the chat was not ready in time, so the text can be offered again. */
export function handOverFirstMessage(
  target: RustChatTarget,
  message: { text: string; send: boolean },
  onLate: () => void,
): void {
  const { host, release } = acquireRustChatHost(target);
  let done = false;
  const finish = (): void => {
    done = true;
    clearTimeout(late);
    unsubscribe();
  };
  const attempt = (): void => {
    if (done || host.getState()?.composer?.ready !== true) return;
    finish();
    putFirstMessage(host, message);
    setTimeout(release, SETTLE_MS);
  };
  const unsubscribe = host.subscribe(attempt);
  const late = setTimeout(() => {
    finish();
    release();
    onLate();
  }, READY_WAIT_MS);
  attempt();
}
