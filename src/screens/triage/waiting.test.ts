/**
 * Run with `bun test src/screens/triage/waiting.test.ts`: where the card of "Waiting for you" stands on every phone, and
 * which session's card is in front once the waiting sessions change. Expected places are written out from the rule.
 */

import { cardPlace, foldInSection, frontAfterChange } from './layout';

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types).
type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toHaveLength(expected: number): void;
  toBeCloseTo(expected: number, digits: number): void;
  toBeGreaterThanOrEqual(expected: number): void;
  toBeLessThanOrEqual(expected: number): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

/**
 * The iPhone Duo's fold as the simulator reports it (window points, margins included): across in portrait (laptop
 * when active), upright in landscape (book when active), 40 pt wide, active while half folded.
 */
const across = (active: boolean) => ({ x: 0, y: 455.5, width: 669, height: 40, active });
const upright = (active: boolean) => ({ x: 455.5, y: 0, width: 40, height: 669, active });
/** The section on the Duo's inner display in landscape: 6 pt in from the window's left edge, 939 pt wide. */
const BOOK_LEFT = 6;
const BOOK_WIDTH = 939;

describe('which fold divides the row', () => {
  const positions: [string, Parameters<typeof foldInSection>[0], { left: number; right: number } | null][] = [
    ['Duo folded (outer display, no divisions)', [], null],
    ['iPhones and Android (no divisions)', undefined, null],
    ['Duo laid flat open, portrait', [across(false)], null],
    ['Duo laid flat open, landscape', [upright(false)], null],
    // The laptop's fold runs across the window, below the row: the row is drawn as laid flat.
    ['Duo half folded as a laptop', [across(true)], null],
    // The book's fold runs down the row: its edges in the section's own points.
    ['Duo half folded as a book', [upright(true)], { left: 449.5, right: 489.5 }],
  ];
  for (const [position, divisions, fold] of positions) {
    test(`${position}: ${fold === null ? 'no fold in the row' : `fold at ${fold.left}–${fold.right}`}`, () => {
      expect(foldInSection(divisions, BOOK_LEFT, BOOK_WIDTH)).toEqual(fold);
    });
  }

  test('a fold outside the section does not divide it', () => {
    expect(foldInSection([upright(true)], 500, 400)).toBeNull();
    expect(foldInSection([upright(true)], 0, 450)).toBeNull();
  });
});

describe('where the card stands', () => {
  test('as wide as the bar on a phone, and in the middle on a wide screen', () => {
    expect(cardPlace(388, null)).toEqual({ left: 0, width: 388 });
    expect(cardPlace(900, null)).toEqual({ left: 190, width: 520 });
  });

  test('half folded as a book: wholly in the left half, 8 pt or more from the fold', () => {
    expect(cardPlace(BOOK_WIDTH, foldInSection([upright(true)], BOOK_LEFT, BOOK_WIDTH))).toEqual({
      left: 0,
      width: 441.5,
    });
  });
});

describe('which card is in front once the cards changed', () => {
  test('the same one while it waits, then the next, then the nearest before it', () => {
    expect(frontAfterChange('b', ['a', 'b', 'c'], ['new', 'a', 'b', 'c'])).toBe('b');
    expect(frontAfterChange('b', ['a', 'b', 'c'], ['a', 'c'])).toBe('c');
    expect(frontAfterChange('c', ['a', 'b', 'c'], ['a', 'b'])).toBe('b');
    expect(frontAfterChange('a', ['a'], ['z'])).toBeNull();
  });
});
