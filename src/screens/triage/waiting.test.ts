/**
 * Run with `bun test src/screens/triage/waiting.test.ts`: "Waiting for you" on every phone. How the waiting cards stand
 * in one row (at least 300 pt each, as many side by side as fit beside a 28 pt strip, fewer share the width, more show
 * 18 pt of the next card and stop card by card), and half folded: the laptop's row as laid flat, the book's with one
 * card in each half, 8 pt from the fold, no next card's edge. Expected widths and stops are written out from the rule,
 * not computed by the code under test.
 */

import { foldInSection, nearestStop, stopAfterChange, triageRow } from './layout';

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

describe('the row half folded', () => {
  const book = foldInSection([upright(true)], BOOK_LEFT, BOOK_WIDTH);
  // Book: one card in each half, 8 pt from the fold, no next card's edge; a swipe brings the next card, card by card.
  const bookCases: [count: number, stops: number[]][] = [
    [1, [0]],
    [2, [0]],
    [3, [0, 497.5]],
    [4, [0, 497.5, 995]],
    [5, [0, 497.5, 995, 1492.5]],
    [8, [0, 497.5, 995, 1492.5, 1990, 2487.5, 2985]],
  ];
  for (const [count, stops] of bookCases) {
    test(`book, ${count} waiting: 441.5 pt cards 56 pt apart, ${stops.length} stop(s)`, () => {
      const row = triageRow(BOOK_WIDTH, count, book);
      expect(row.columns).toBe(2);
      expect(row.cardWidth).toBeCloseTo(441.5, 6);
      expect(row.gap).toBeCloseTo(56, 6);
      expect(row.stops).toHaveLength(stops.length);
      row.stops.forEach((stop, index) => expect(stop).toBeCloseTo(stops[index], 6));
    });
  }

  test('book: at every stop each card in sight stands wholly in one half, 8 pt or more from the fold', () => {
    if (book === null) throw new Error('no book fold');
    for (const count of [1, 2, 3, 4, 5, 8, 13]) {
      const { cardWidth, gap, stops } = triageRow(BOOK_WIDTH, count, book);
      for (const stop of stops) {
        for (let index = 0; index < count; index += 1) {
          const left = index * (cardWidth + gap) - stop;
          const right = left + cardWidth;
          if (right <= 0 || left >= BOOK_WIDTH) continue;
          expect(left).toBeGreaterThanOrEqual(-1e-6);
          expect(right).toBeLessThanOrEqual(BOOK_WIDTH + 1e-6);
          const inLeftHalf = right <= book.left - 8 + 1e-6;
          const inRightHalf = left >= book.right + 8 - 1e-6;
          expect(inLeftHalf || inRightHalf).toBe(true);
        }
      }
    }
  });

  test('book: the fold off-centre takes the narrower half for both cards', () => {
    const row = triageRow(BOOK_WIDTH, 2, { left: 429.5, right: 469.5 });
    expect(row.cardWidth).toBeCloseTo(421.5, 6);
    expect(row.gap).toBeCloseTo(96, 6);
  });

  // Laptop: the row stands above the fold as laid flat in portrait (657 pt), the next card's edge included.
  const laptopCases: [count: number, card: number, stops: number[]][] = [
    [1, 657, [0]],
    [2, 323.5, [0]],
    [3, 309.5, [0, 291.5]],
    [4, 309.5, [0, 319.5, 611]],
    [5, 309.5, [0, 319.5, 639, 930.5]],
    [8, 309.5, [0, 319.5, 639, 958.5, 1278, 1597.5, 1889]],
  ];
  for (const [count, card, stops] of laptopCases) {
    test(`laptop, ${count} waiting: ${card} pt cards, ${stops.length} stop(s), as laid flat`, () => {
      const row = triageRow(657, count, foldInSection([across(true)], 6, 657));
      expect(row.cardWidth).toBeCloseTo(card, 6);
      expect(row.gap).toBe(10);
      expect(row.stops).toHaveLength(stops.length);
      row.stops.forEach((stop, index) => expect(stop).toBeCloseTo(stops[index], 6));
    });
  }
});

/** One row of the table: the section's width, the waiting count, cards side by side, card width, stops. */
type Case = [device: string, width: number, count: number, columns: number, card: number, stops: number[]];

const cases: Case[] = [
  // Duo folded, 454 pt: one card, the next one's edge, swipe card by card.
  ['Duo folded', 454, 1, 1, 454, [0]],
  ['Duo folded', 454, 2, 1, 426, [0, 408]],
  ['Duo folded', 454, 3, 1, 426, [0, 436, 844]],
  ['Duo folded', 454, 5, 1, 426, [0, 436, 872, 1308, 1716]],
  // Duo flat portrait, 657 pt: two side by side.
  ['Duo flat portrait', 657, 1, 2, 657, [0]],
  ['Duo flat portrait', 657, 2, 2, 323.5, [0]],
  ['Duo flat portrait', 657, 3, 2, 309.5, [0, 291.5]],
  ['Duo flat portrait', 657, 5, 2, 309.5, [0, 319.5, 639, 930.5]],
  // Duo flat landscape, 939 pt: two side by side (three need 948).
  ['Duo flat landscape', 939, 1, 2, 939, [0]],
  ['Duo flat landscape', 939, 2, 2, 464.5, [0]],
  ['Duo flat landscape', 939, 3, 2, 450.5, [0, 432.5]],
  ['Duo flat landscape', 939, 5, 2, 450.5, [0, 460.5, 921, 1353.5]],
  // iPhones: one card plus the next one's edge.
  ['iPhone SE', 363, 1, 1, 363, [0]],
  ['iPhone SE', 363, 2, 1, 335, [0, 317]],
  ['iPhone SE', 363, 3, 1, 335, [0, 345, 662]],
  ['iPhone SE', 363, 5, 1, 335, [0, 345, 690, 1035, 1352]],
  ['iPhone 17e', 378, 1, 1, 378, [0]],
  ['iPhone 17e', 378, 2, 1, 350, [0, 332]],
  ['iPhone 17e', 378, 3, 1, 350, [0, 360, 692]],
  ['iPhone 17e', 378, 5, 1, 350, [0, 360, 720, 1080, 1412]],
  ['iPhone 17 / 18 Pro', 390, 1, 1, 390, [0]],
  ['iPhone 17 / 18 Pro', 390, 2, 1, 362, [0, 344]],
  ['iPhone 17 / 18 Pro', 390, 3, 1, 362, [0, 372, 716]],
  ['iPhone 17 / 18 Pro', 390, 5, 1, 362, [0, 372, 744, 1116, 1460]],
  ['iPhone 18 Pro Max', 428, 1, 1, 428, [0]],
  ['iPhone 18 Pro Max', 428, 2, 1, 400, [0, 382]],
  ['iPhone 18 Pro Max', 428, 3, 1, 400, [0, 410, 792]],
  ['iPhone 18 Pro Max', 428, 5, 1, 400, [0, 410, 820, 1230, 1612]],
];

describe('the row on each position and count', () => {
  for (const [device, width, count, columns, card, stops] of cases) {
    test(`${device}, ${count} waiting: ${columns} side by side, ${card} pt cards, ${stops.length} stop(s)`, () => {
      const row = triageRow(width, count);
      expect(row.columns).toBe(columns);
      expect(row.cardWidth).toBeCloseTo(card, 6);
      expect(row.stops).toHaveLength(stops.length);
      row.stops.forEach((stop, index) => expect(stop).toBeCloseTo(stops[index], 6));
    });
  }

  test('a scrolling row ends with the last card on the right edge and 18 pt of the one before the first shown', () => {
    for (const [, width, count, columns] of cases) {
      if (count <= columns) continue;
      const { cardWidth, stops } = triageRow(width, count);
      const end = stops[stops.length - 1];
      const lastRight = count * cardWidth + (count - 1) * 10 - end;
      expect(lastRight).toBeCloseTo(width, 6);
      const firstShownLeft = (count - columns) * (cardWidth + 10) - end;
      expect(firstShownLeft - 10).toBeCloseTo(18, 6);
    }
  });

  test('no card is narrower than 300 pt while another stands beside it', () => {
    for (let width = 300; width <= 1400; width += 1) {
      for (const count of [2, 3, 5, 8]) {
        const row = triageRow(width, count);
        if (row.columns > 1) expect(row.cardWidth).toBeGreaterThanOrEqual(300);
      }
    }
  });

  test('a second card fits beside the first from 638 pt, a third from 948 pt', () => {
    expect(triageRow(637, 3).columns).toBe(1);
    expect(triageRow(638, 3).columns).toBe(2);
    expect(triageRow(947, 4).columns).toBe(2);
    expect(triageRow(948, 4).columns).toBe(3);
  });

  test('derived positions: an iPhone 17 Pro turned across (about 740 pt) shows two side by side', () => {
    expect(triageRow(740, 2).columns).toBe(2);
    expect(triageRow(740, 2).cardWidth).toBeCloseTo(365, 6);
  });
});

describe('where the row stands', () => {
  test('a scroll ends on the nearest stop', () => {
    const stops = [0, 436, 872, 1308, 1716];
    expect(nearestStop(0, stops)).toBe(0);
    expect(nearestStop(200, stops)).toBe(0);
    expect(nearestStop(230, stops)).toBe(1);
    expect(nearestStop(1700, stops)).toBe(4);
    expect(nearestStop(2000, stops)).toBe(4);
  });

  test('after a card is answered the row stands on the card that led it, or at its end, never past it', () => {
    // Five waiting on the folded Duo, the fourth card leading; one answered: four, the fourth now ends the row.
    expect(stopAfterChange(3, triageRow(454, 4).stops)).toBeCloseTo(1280, 6);
    // Two left: the row fits no more than one card plus the edge; the end.
    expect(stopAfterChange(3, triageRow(454, 2).stops)).toBeCloseTo(408, 6);
    // One left: no scrolling.
    expect(stopAfterChange(3, triageRow(454, 1).stops)).toBe(0);
  });

  test('turned or unfolded, the row keeps the card that led it in front', () => {
    // Folded with five waiting, the third leading (stop 872); unfolded flat portrait: two side by side.
    expect(stopAfterChange(2, triageRow(657, 5).stops)).toBeCloseTo(639, 6);
    // Turned across: the same card leads.
    expect(stopAfterChange(2, triageRow(939, 5).stops)).toBeCloseTo(921, 6);
  });

  test('laid flat in landscape, then half folded as a book: the card that led still leads', () => {
    const book = foldInSection([upright(true)], BOOK_LEFT, BOOK_WIDTH);
    expect(stopAfterChange(2, triageRow(939, 5, book).stops)).toBeCloseTo(995, 6);
    // And back flat: the same card, with the next one's edge again.
    expect(stopAfterChange(2, triageRow(939, 5).stops)).toBeCloseTo(921, 6);
  });

  test('book, the fourth of five leading, one answered: the row stands at its end', () => {
    const book = foldInSection([upright(true)], BOOK_LEFT, BOOK_WIDTH);
    expect(stopAfterChange(3, triageRow(939, 4, book).stops)).toBeCloseTo(995, 6);
  });
});
