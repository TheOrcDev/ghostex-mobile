/** Run with `bun test src/chat/native/startingChats.test.ts`: what is typed before a new chat exists is never lost. */

import { useStartingChats } from './startingChats';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(value: unknown): void; toEqual(value: unknown): void };

const store = () => useStartingChats.getState();

test('what was typed and sent goes to the chat once it is there, once', () => {
  const id = store().begin('pc:P1', 'Claude');
  store().type(id, 'Fix the search box');
  store().send(id);
  // Typing after Send changes nothing: that message is on its way.
  store().type(id, 'Fix the search box and');
  expect(store().settle(id)).toEqual({ text: 'Fix the search box', send: true });
  expect(store().settle(id)).toBe(null);
});

test('typed and not sent becomes the chat box text', () => {
  const id = store().begin('pc:P1', 'Claude');
  store().type(id, 'Fix the');
  expect(store().settle(id)).toEqual({ text: 'Fix the', send: false });
});

test('a chat that could not be made keeps the text, and a retry sends nothing by itself', () => {
  const id = store().begin('pc:P1', 'Claude');
  store().type(id, 'Fix the search box');
  store().send(id);
  store().fail(id, 'Your computer did not answer.');
  const { text, sending, problem } = store().chats[id];
  expect([text, sending, problem]).toEqual(['Fix the search box', false, 'Your computer did not answer.']);
  // Nothing to send to yet: the button says Try again.
  store().send(id);
  expect(store().chats[id].sending).toBe(false);
  store().again(id);
  expect(store().chats[id].problem).toBe(null);
  expect(store().settle(id)).toEqual({ text: 'Fix the search box', send: false });
});

test('an empty message is never sent', () => {
  const id = store().begin('pc:P1', 'Claude');
  store().type(id, '  ');
  store().send(id);
  expect(store().chats[id].sending).toBe(false);
  expect(store().settle(id)).toBe(null);
});

test('what a failed chat held is there in the next one started in the same project', () => {
  const failed = store().begin('pc:P1', 'Claude');
  store().type(failed, 'Fix the search box');
  store().fail(failed, 'Your computer did not answer.');
  const elsewhere = store().begin('pc:P2', 'Claude');
  const again = store().begin('pc:P1', 'Claude');
  expect(store().chats[elsewhere].text).toBe('');
  expect(store().chats[again].text).toBe('Fix the search box');
  expect(store().chats[failed]).toBe(undefined);
});
