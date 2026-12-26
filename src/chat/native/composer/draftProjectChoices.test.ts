/** Run with `bun test src/chat/native/composer/draftProjectChoices.test.ts`. */

import { movedAnyway } from './draftProjectChoices';
import type { GhostexMobileSummary } from '../../../contract/mobileSummary';
import { holdSessionProject, sessionProjectIdFor } from '../../../screens/terminal-screen/session-lookups';
import type { TerminalTab } from '../../../terminal/sessions';

declare const test: (name: string, body: () => Promise<void>) => void;
declare const expect: (value: unknown) => { toBe(value: unknown): void };

/** Taking a lost answer for "not moved" left the message in a chat that no longer exists. */
test('only an answer says where the chat is', async () => {
  const after = (answers: (boolean | null)[]) => {
    let asked = 0;
    return movedAnyway(async () => answers[Math.min(asked++, answers.length - 1)] ?? null, 0);
  };
  expect(await after([true])).toBe(true);
  expect(await after([null, null, true])).toBe(true);
  expect(await after([false, true])).toBe(true);
  expect(await after([false, false, true])).toBe(false);
  expect(await after([false, null, false, true])).toBe(true);
  expect(await after([null])).toBe(false);
});

/** The list said "moved" first, the screen closed the chat with the message, and the message went nowhere. */
test('a chat on its way stays in its old project until it is handed over', async () => {
  const tab = { machineId: 'm', ghostexSessionId: 'S1', ghostexProjectId: 'old' } as TerminalTab;
  const listed = { sessions: [{ sessionId: 'S1', projectId: 'new' }] } as unknown as GhostexMobileSummary;
  const letGo = holdSessionProject('m', 'S1', 'old');
  expect(sessionProjectIdFor(tab, listed)).toBe('old');
  expect(sessionProjectIdFor({ ...tab, machineId: 'other' }, listed)).toBe('new');
  letGo();
  expect(sessionProjectIdFor(tab, listed)).toBe('new');
});
