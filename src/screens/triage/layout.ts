/**
 * Where "Waiting for you" shows (`triageShown`) and its row: the waiting sessions' cards stand side by side in one
 * row, each at least `TRIAGE_CARD_MIN_WIDTH` wide, as many as fit beside a strip that keeps the next card's edge in
 * sight. Fewer cards share the whole width; with more, the next card shows `TRIAGE_PEEK` points at the right edge and
 * the row scrolls sideways, stopping card by card. The section so stays one card high on every phone and at any count,
 * and the list starts right below it. Free of React Native, so it loads in a plain `bun test`.
 *
 * CDXC:Sessions 2026-12-07 DECISION: User liked the cards side by side on the open iPhone Duo "if it is consistent with
 * portrait and with normal iPhones too", then picked the one-row arrangement for every width and accepted the mockups
 * drawn with it (a card at least 300 pt wide, a 28 pt strip for the next card's edge, swipe card by card). It replaces
 * the stacked cards of the closed Duo.
 */

/**
 * Whether the Sessions list starts with the triage: everywhere but on the iPhone Duo half folded, where a fold
 * division is active (laptop or book). Folded, laid flat open (its divisions inactive) and on phones without a fold
 * (no divisions), iPhones and Android alike, it shows.
 *
 * CDXC:Sessions 2026-12-07 DECISION: User wants "Waiting for you" with its answers on the open Duo in portrait and
 * landscape, on normal iPhones and on Android too. It was the closed Duo's outer display only. Half folded, as a laptop
 * or a book, it is to show too, with the same controls as in every other pose, but only after its layout there is drawn
 * and accepted; until then the half-folded Duo keeps the list without it, as before.
 */
export function triageShown(divisions: readonly { active: boolean }[] | undefined): boolean {
  return !(divisions?.some((division) => division.active) ?? false);
}

/** A card is never narrower than this while the row has it beside another one. */
export const TRIAGE_CARD_MIN_WIDTH = 300;
/** The space between two cards (the section's own gap between its rows). */
export const TRIAGE_CARD_GAP = 10;
/** How much of the next card shows at the right edge while more wait than fit. */
export const TRIAGE_PEEK = 18;

export type TriageRow = {
  /** How many cards stand side by side at most. */
  columns: number;
  cardWidth: number;
  /**
   * Where the row stops while scrolling, one per card that can lead the row, the last at the row's end; `[0]` when every
   * card fits and the row does not scroll.
   */
  stops: number[];
};

/** The row of `count` waiting cards in a section `width` points wide. */
export function triageRow(width: number, count: number): TriageRow {
  const strip = TRIAGE_CARD_GAP + TRIAGE_PEEK;
  const columns = Math.max(
    1,
    Math.floor((width - strip + TRIAGE_CARD_GAP) / (TRIAGE_CARD_MIN_WIDTH + TRIAGE_CARD_GAP)),
  );
  if (count <= columns) {
    const shown = Math.max(1, count);
    return { columns, cardWidth: (width - (shown - 1) * TRIAGE_CARD_GAP) / shown, stops: [0] };
  }
  const cardWidth = (width - (columns - 1) * TRIAGE_CARD_GAP - strip) / columns;
  const step = cardWidth + TRIAGE_CARD_GAP;
  const stops: number[] = [];
  for (let lead = 0; lead < count - columns; lead += 1) stops.push(lead * step);
  // At the end the last card meets the right edge and the one before the first shown keeps its edge at the left.
  stops.push(count * cardWidth + (count - 1) * TRIAGE_CARD_GAP - width);
  return { columns, cardWidth, stops };
}

/** Which of `stops` a scroll that ended at `offset` stands on: the index of the nearest one. */
export function nearestStop(offset: number, stops: readonly number[]): number {
  let best = 0;
  for (let index = 1; index < stops.length; index += 1) {
    if (Math.abs(stops[index] - offset) < Math.abs(stops[best] - offset)) best = index;
  }
  return best;
}

/**
 * Where the row stands once its stops changed under it (a card answered, the phone turned or unfolded): at the stop of
 * the card that led it (`lead`), or at the row's end when that card can no longer lead, never past the end or between
 * two cards.
 */
export function stopAfterChange(lead: number, stops: readonly number[]): number {
  return stops[Math.max(0, Math.min(lead, stops.length - 1))];
}
