/**
 * What the triage reads beyond the computer's session list, only while it is on screen: the chat of each session whose
 * approval or question it answers. `useTriageChats` holds the session's chat host (`acquireRustChatHost`), the same chat
 * core and warm link the session's Chat View uses (a Chat View opened meanwhile shares it), publishes only the card
 * fields (`prompt`, `questionCard`, `terminalNotice`, `noticeVisible`) and the newest open form or Live page
 * (`chatAsk`), and hands taps to that core, each only while the chat still asks what the card it came from read.
 * Sessions no longer needing it, and the triage on leaving, release it.
 */

import { useEffect, useRef, useState } from 'react';

import { wasmMaskGeneration } from '../../broadcast/wasmMask';
import type { UserAction } from '../../chat/rust/actions';
import { acquireRustChatHost } from '../../chat/rust/host';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { isBroadcastModeOn } from '../../settingsSync/broadcastMode';
import { chatAsk, chatEntry, type TriageDocument } from './model';

export type TriageTarget = {
  /** `machineId:sessionId`, the terminal store's session key. */
  key: string;
  machine: MachineConnectionTarget;
  projectId: string;
  sessionId: string;
};

export type TriageChat = {
  document: TriageDocument | null;
  /** The masks the `document` came under (`wasmMaskGeneration`); null when Broadcast mode was off. */
  masks: number | null;
  /** Counts the requests the chat has put up: the same words asked again are another request. */
  asked: number;
  /** Counts how often the chat stopped being busy with a request that still shows, as after a refused answer. */
  returned: number;
  /** Hands an answer to the chat; false, and nothing is sent, once the chat has moved on from this `document`'s request. */
  dispatch: (action: UserAction) => boolean;
};

/** The chat host's own identity (computer, project, session), as `acquireRustChatHost` and `useRustChat` key it. */
function hostIdentity(target: TriageTarget): string {
  return JSON.stringify([target.machine.id, target.projectId, target.sessionId]);
}

export function useTriageChats(targets: readonly TriageTarget[]): Readonly<Record<string, TriageChat>> {
  const [chats, setChats] = useState<Readonly<Record<string, TriageChat>>>({});
  /** By attach key: the host identity held for it and how to let it go. */
  const held = useRef(new Map<string, { identity: string; drop: () => void }>());
  /** The requests seen so far, over all chats, so a chat let go and taken up again does not repeat a number. */
  const requests = useRef(0);
  const latest = useRef(targets);
  latest.current = targets;
  // The machine object changes identity on every store update; only the chats' identities matter.
  const wanted = targets.map(hostIdentity).join('\n');

  useEffect(() => {
    const now = new Map(latest.current.map((target) => [target.key, target]));
    const dropped: string[] = [];
    for (const [key, { identity, drop }] of held.current) {
      const target = now.get(key);
      if (target !== undefined && hostIdentity(target) === identity) continue;
      drop();
      held.current.delete(key);
      dropped.push(key);
    }
    // Before the hosts acquired below publish, so a session whose host changed shows none of the old one's card.
    if (dropped.length > 0) {
      setChats((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !dropped.includes(key))));
    }
    for (const [key, target] of now) {
      if (held.current.has(key)) continue;
      const { host, release } = acquireRustChatHost({
        machine: target.machine,
        projectId: target.projectId,
        sessionId: target.sessionId,
      });
      // Followed here and not where the card is drawn: several of the chat's states can reach one draw together.
      let request: string | null = null;
      let busy = false;
      let asked = 0;
      let returned = 0;
      // Transcript frames need no redraw here; prompt, card and notice changes do.
      const publish = (): void => {
        const document = host.getState().document;
        const masks = isBroadcastModeOn() ? wasmMaskGeneration() : null;
        const entry = chatEntry(document);
        const ask = chatAsk(document);
        const asks = entry?.kind === 'approval' || entry?.kind === 'question' ? entry : null;
        if (asks !== null && asks.request !== request) asked = ++requests.current;
        else if (asks !== null && busy && !asks.busy) returned += 1;
        request = asks?.request ?? null;
        busy = asks?.busy ?? false;
        const of = { asked, returned };
        const dispatch = (action: UserAction): boolean => {
          if (request === null || busy || asked !== of.asked) return false;
          host.dispatch(action);
          return true;
        };
        setChats((current) => {
          const shown = current[key];
          if (
            shown !== undefined &&
            shown.document?.prompt === document?.prompt &&
            shown.document?.questionCard === document?.questionCard &&
            shown.document?.terminalNotice === document?.terminalNotice &&
            shown.document?.noticeVisible === document?.noticeVisible &&
            JSON.stringify(shown.document?.ask ?? null) === JSON.stringify(ask)
          ) {
            return current;
          }
          const card =
            document === null
              ? null
              : {
                  prompt: document.prompt,
                  questionCard: document.questionCard,
                  terminalNotice: document.terminalNotice,
                  noticeVisible: document.noticeVisible,
                  ask,
                };
          return { ...current, [key]: { document: card, masks, ...of, dispatch } };
        });
      };
      const unsubscribe = host.subscribe(publish);
      held.current.set(key, {
        identity: hostIdentity(target),
        drop: () => {
          unsubscribe();
          release();
        },
      });
      publish();
    }
  }, [wanted]);

  useEffect(
    () => () => {
      for (const { drop } of held.current.values()) drop();
      held.current.clear();
    },
    [],
  );

  return chats;
}

/** How long the chat stays held for a page asked for here, until its screen has taken it over. */
const PAGE_HOLD_MS = 15_000;

/**
 * Asks the session's chat to show a Live page. The chat keeps the request until its screen is there to show it, so the
 * session can be opened in the same tap. A page with its address opens before the chat has loaded, which finds a page
 * by its id only once it has; the chat hears that it was opened at the end, when it has.
 */
export function askForPage(target: Omit<TriageTarget, 'key'>, page: { id: string; url?: string }): void {
  const { host, release } = acquireRustChatHost(target);
  const { id, url } = page;
  if (url === undefined) host.dispatch({ type: 'jumpToQuestion', id });
  else host.openUrl(url);
  setTimeout(() => {
    if (url !== undefined) host.dispatch({ type: 'pageOpened', pageId: id });
    release();
  }, PAGE_HOLD_MS);
}
