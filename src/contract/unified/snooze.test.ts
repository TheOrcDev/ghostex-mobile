/** Run with `bun test src/contract/unified/snooze.test.ts`: Snooze's lengths and the commands they make. */

import { INDEFINITE_MS, isIndefinite, SNOOZE_CHOICES, snoozeEnd, withCustomEnd, withSnoozeLength } from './snooze';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(value: unknown): void; toEqual(value: unknown): void };

const NOW = 1_798_000_000_000;

test('the lengths are 1 hour, 1 day and Indefinite', () => {
  expect(SNOOZE_CHOICES.map(({ label }) => label)).toEqual(['1 hour', '1 day', 'Indefinite']);
  expect(SNOOZE_CHOICES.map(({ length }) => snoozeEnd(length, NOW))).toEqual([
    NOW + 3_600_000,
    NOW + 86_400_000,
    INDEFINITE_MS,
  ]);
  expect(new Date(INDEFINITE_MS).toISOString()).toBe('2200-01-01T00:00:00.000Z');
  expect(isIndefinite(NOW + 86_400_000)).toBe(false);
});

test('a length and a custom end go into the command, the wrapped one too', () => {
  const command = { type: 'snoozeQuestion', id: 'a' };
  expect(withSnoozeLength(command, 'indefinite')).toEqual({ ...command, snoozeIndefinite: true });
  expect(withSnoozeLength(command, { hours: 24 })).toEqual({ ...command, hours: 24 });
  expect(withCustomEnd({ type: 'catchUp', command }, NOW)).toEqual({
    type: 'catchUp',
    command: { ...command, snoozeUntil: NOW },
  });
});
