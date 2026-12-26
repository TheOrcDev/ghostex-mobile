/**
 * Chats that open before their computer has made them: what is typed meanwhile, whether Send was tapped, and why a chat
 * could not be made. `StartingChatScreen` draws one; `runCreationFlow` starts, retries and settles it; `firstMessage.ts`
 * hands the text to the chat once it is there.
 *
 * CDXC:SessionChat 2026-12-24 DECISION: User, on the page "What else can feel instant", picked "New chat on the phone": the empty chat opens on the tap and can be typed in, the first message goes once the chat is ready, and when it can't be made the typed text stays with Try again.
 */

import { create } from 'zustand';

export type StartingChat = {
  id: string;
  /** The computer and project it starts in. */
  place: string;
  title: string;
  text: string;
  /** Its field has the keyboard, or is about to: it opens with it. */
  typing: boolean;
  /** Send was tapped: the message goes as soon as the chat is there. */
  sending: boolean;
  /** Why the computer could not make it; null while it is being made. */
  problem: string | null;
};

type Store = {
  chats: Record<string, StartingChat>;
  /** Takes over what was typed for a chat that could not be made in the same place and was left. */
  begin: (place: string, title: string) => string;
  type: (id: string, text: string) => void;
  focus: (id: string, typing: boolean) => void;
  send: (id: string) => void;
  fail: (id: string, problem: string) => void;
  again: (id: string) => void;
  /** Ends it, answering what the chat it became takes over; null when there is nothing. */
  settle: (id: string) => { text: string; send: boolean } | null;
};

let nextId = 1;

export const useStartingChats = create<Store>()((set, get) => {
  const change = (id: string, patch: Partial<StartingChat>): void => {
    const chat = get().chats[id];
    if (chat !== undefined) set({ chats: { ...get().chats, [id]: { ...chat, ...patch } } });
  };
  return {
    chats: {},
    begin: (place, title) => {
      const id = `starting-${nextId++}`;
      const all = Object.values(get().chats);
      const left = all.filter((chat) => chat.problem !== null && chat.place === place);
      const kept = all.filter((chat) => !left.includes(chat));
      const text = left.map((chat) => chat.text.trim()).filter((typed) => typed.length > 0).join('\n\n');
      const chat = { id, place, title, text, typing: true, sending: false, problem: null };
      set({ chats: Object.fromEntries([...kept, chat].map((entry) => [entry.id, entry])) });
      return id;
    },
    type: (id, text) => {
      // What Send took is on its way: it can't change under the tap.
      if (get().chats[id]?.sending !== true) change(id, { text });
    },
    focus: (id, typing) => change(id, { typing }),
    send: (id) => {
      const chat = get().chats[id];
      if (chat !== undefined && chat.problem === null && chat.text.trim().length > 0) change(id, { sending: true });
    },
    // The message is the person's again: it goes on their next Send, not by itself after a retry.
    fail: (id, problem) => change(id, { problem, sending: false }),
    again: (id) => change(id, { problem: null }),
    settle: (id) => {
      const { [id]: chat, ...chats } = get().chats;
      set({ chats });
      return chat === undefined || chat.text.trim().length === 0 ? null : { text: chat.text, send: chat.sending };
    },
  };
});
