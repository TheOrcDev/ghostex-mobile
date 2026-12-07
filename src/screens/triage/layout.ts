/**
 * The row of "Waiting for you": the waiting sessions' cards stand side by side in one row, each at least
 * `TRIAGE_CARD_MIN_WIDTH` wide, as many as fit beside a strip that keeps the next card's edge in sight. Fewer cards
 * share the whole width; with more, the next card shows `TRIAGE_PEEK` points at the right edge and the row scrolls
 * sideways, stopping card by card. The section so stays one card high on every phone and at any count, and the list
 * starts right below it. Half folded as a book the fold runs down the row: one card stands in each half, clear of the
 * fold, and the next comes card by card (`foldInSection`). Free of React Native, so it loads in a plain `bun test`.
 *
 * CDXC:Sessions 2026-12-07 DECISION: User liked the cards side by side on the open iPhone Duo "if it is consistent with
 * portrait and with normal iPhones too", then picked the one-row arrangement for every width and accepted the mockups
 * drawn with it (a card at least 300 pt wide, a 28 pt strip for the next card's edge, swipe card by card). It replaces
 * the stacked cards of the closed Duo.
 *
 * CDXC:Sessions 2026-12-07 DECISION: User wants "Waiting for you" with its answers on the open Duo in portrait and
 * landscape, on normal iPhones and on Android too. It was the closed Duo's outer display only. User wants it in every
 * pose with the same controls, the half-folded Duo too, after accepting its mockups: as a laptop at the top of the list above the fold, as a book "two cards, the count
 * shows more", one card in each half 8 pt from the fold and no next card's edge, "assuming it behaves the same with 3,
 * 4, 5 and more requests, where you swipe left to see the ones to the right". It supersedes the earlier decision that
 * kept the half-folded Duo without the section until its layout there was drawn and accepted.
 */

import type { FoldDivision } from '../../../modules/ghostex-native/src/GhostexNative.types';
import { FOLD_CLEARANCE } from '../../components/common/verticalBar/layout';

/** A card is never narrower than this while the row has it beside another one. */
export const TRIAGE_CARD_MIN_WIDTH = 300;
/** The space between two cards (the section's own gap between its rows). */
export const TRIAGE_CARD_GAP = 10;
/** How much of the next card shows at the right edge while more wait than fit. */
export const TRIAGE_PEEK = 18;

/** The fold's band where it runs down the section: its left and right edge in the section's own points. */
export type SectionFold = { readonly left: number; readonly right: number };

export type TriageRow = {
  /** How many cards stand side by side at most. */
  columns: number;
  cardWidth: number;
  /** The space between two cards. */
  gap: number;
  /**
   * Where the row stops while scrolling, one per card that can lead the row, the last at the row's end; `[0]` when every
   * card fits and the row does not scroll.
   */
  stops: number[];
};

/**
 * The fold that divides the section (laid out `width` points wide, `left` points from the window's left edge): an
 * active division along the window's height that lies inside it, the book pose. The pose comes from the division's
 * shape, as `laptopFoldOf` reads it. The laptop's fold runs across the window, below the row, and an inactive one
 * (laid flat) divides nothing: both give null, as does a window without divisions (folded, every other phone).
 */
export function foldInSection(
  divisions: readonly FoldDivision[] | undefined,
  left: number,
  width: number,
): SectionFold | null {
  const upright = divisions?.find((division) => division.active && division.height > division.width);
  if (upright === undefined) return null;
  const fold = { left: upright.x - left, right: upright.x + upright.width - left };
  return fold.left - FOLD_CLEARANCE > 0 && fold.right + FOLD_CLEARANCE < width ? fold : null;
}

/**
 * The row of `count` waiting cards in a section `width` points wide. With a `fold` down the section (the book pose)
 * two cards stand side by side, each wholly in one half and `FOLD_CLEARANCE` from the fold, as wide as the narrower
 * half allows, and no next card's edge shows: at every stop each card in sight stands in its half.
 */
export function triageRow(width: number, count: number, fold: SectionFold | null = null): TriageRow {
  if (fold !== null) {
    const cardWidth = Math.min(fold.left, width - fold.right) - FOLD_CLEARANCE;
    return scrolling(width, count, 2, cardWidth, width - 2 * cardWidth);
  }
  const strip = TRIAGE_CARD_GAP + TRIAGE_PEEK;
  const columns = Math.max(
    1,
    Math.floor((width - strip + TRIAGE_CARD_GAP) / (TRIAGE_CARD_MIN_WIDTH + TRIAGE_CARD_GAP)),
  );
  if (count <= columns) {
    const shown = Math.max(1, count);
    return {
      columns,
      cardWidth: (width - (shown - 1) * TRIAGE_CARD_GAP) / shown,
      gap: TRIAGE_CARD_GAP,
      stops: [0],
    };
  }
  return scrolling(width, count, columns, (width - (columns - 1) * TRIAGE_CARD_GAP - strip) / columns, TRIAGE_CARD_GAP);
}

/** The stops of `count` cards `cardWidth` wide and `gap` apart, `columns` in sight: one per leading card, then the end. */
function scrolling(width: number, count: number, columns: number, cardWidth: number, gap: number): TriageRow {
  if (count <= columns) return { columns, cardWidth, gap, stops: [0] };
  const stops: number[] = [];
  for (let lead = 0; lead < count - columns; lead += 1) stops.push(lead * (cardWidth + gap));
  // At the end the last card meets the right edge; with a strip the one before the first shown keeps its edge at the
  // left, in the book the first shown stands at the left edge.
  stops.push(count * cardWidth + (count - 1) * gap - width);
  return { columns, cardWidth, gap, stops };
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
 * Where the row stands once its stops changed under it (a card answered, the phone turned, unfolded or half folded):
 * at the stop of the card that led it (`lead`), or at the row's end when that card can no longer lead, never past the
 * end or between two cards.
 */
export function stopAfterChange(lead: number, stops: readonly number[]): number {
  return stops[Math.max(0, Math.min(lead, stops.length - 1))];
}
