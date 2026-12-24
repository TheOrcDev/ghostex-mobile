import { lettersForSameIcons } from './computerLook';

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit`.
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toEqual(expected: unknown): void };

const computer = (id: string, name: string, drawing: string, letters = '') => ({ id, name, look: { drawing, letters } });

test('two Macs get the numbers in their names, a computer with its own icon nothing', () => {
  expect(
    lettersForSameIcons([
      computer('a', 'MacBook Pro 14', 'brandApple'),
      computer('b', 'Mac16', 'brandApple'),
      computer('c', 'm7-arch', 'brandArch'),
    ]),
  ).toEqual({ a: '14', b: '16' });
});

test('suggestions differ and leave set letters alone', () => {
  expect(
    lettersForSameIcons([
      computer('a', 'Mac 14', 'brandApple', '14'),
      computer('b', 'Mac 14', 'brandApple'),
      computer('c', 'Mac Studio', 'brandApple'),
    ]),
  ).toEqual({ b: 'M1', c: 'MS' });
});
