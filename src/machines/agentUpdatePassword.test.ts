import { passwordStep, passwordUpdateAgentIds, readPasswordOffer, tooOldForPasswordSheet } from './agentUpdatePassword';

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit`.
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(expected: unknown): void; toEqual(expected: unknown): void };

test('only a password update opens the sheet', () => {
  expect(passwordUpdateAgentIds('agentSystemUpdate:claude,codex')).toEqual(['claude', 'codex']);
  expect(passwordUpdateAgentIds('agentSystemUpdate:')).toBe(null);
  expect(passwordUpdateAgentIds('bunUpgrade')).toBe(null);
});

test('an older Ghostex falls back to the terminal, other refusals are shown', () => {
  expect(tooOldForPasswordSheet('Missing agent id.')).toBe(true);
  expect(tooOldForPasswordSheet('Unknown CLI action.')).toBe(true);
  expect(tooOldForPasswordSheet('It is up to date.')).toBe(false);
});

test('an offer keeps only web links', () => {
  const offer = readPasswordOffer({
    run: 'r',
    title: 'Password needed to update Claude',
    agents: [{ id: 'claude', name: 'Claude' }],
    skip: {
      text: 'Install it in your home folder.',
      links: [
        { label: 'a', url: 'https://x' },
        { label: 'b', url: 'file:///x' },
      ],
    },
  });
  expect(offer.agentIds).toEqual(['claude']);
  expect(offer.names).toBe('Claude');
  expect(offer.tryWithout).toBe(false);
  expect(offer.skipLinks).toEqual([{ label: 'a', url: 'https://x' }]);
});

test('a wrong password asks again and says so', () => {
  expect(passwordStep({ phase: 'wrongPassword', message: 'Wrong password. Try again.' })).toEqual({
    kind: 'ask',
    error: 'Wrong password. Try again.',
  });
  expect(passwordStep({ phase: 'password' })).toEqual({ kind: 'ask', error: null });
  expect(passwordStep({ phase: 'checking' })).toEqual({ kind: 'running', updating: false });
  expect(passwordStep({ phase: 'terminal' })).toEqual({ kind: 'terminal' });
});
