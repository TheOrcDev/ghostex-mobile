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

test('an offer carries the versions and the switch, also from a Ghostex that sends neither', () => {
  const offer = readPasswordOffer({
    run: 'r',
    computer: 'm7-arch',
    agents: [
      {
        id: 'claude',
        name: 'Claude',
        version: '2.1.355-1',
        from: '2.1.354',
        to: '2.1.355',
        switch: { manager: 'pacman', folder: '~/.local/bin' },
      },
      { id: 'codex', name: 'Codex', version: '1.2-1' },
    ],
  });
  expect(offer.names).toBe('Claude and Codex');
  expect(offer.tryWithout).toBe(false);
  expect(offer.agents).toEqual([
    {
      id: 'claude',
      name: 'Claude',
      from: '2.1.354',
      to: '2.1.355',
      switchTo: { manager: 'pacman', folder: '~/.local/bin' },
    },
    { id: 'codex', name: 'Codex', from: '', to: '1.2-1', switchTo: null },
  ]);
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
