/**
 * Where the card of "Waiting for you" stands (`TriageDock.tsx`): over the bottom bar, as wide as the bar up to
 * `TRIAGE_CARD_MAX_WIDTH`, and half folded as a book wholly in the left half; and which waiting session is on it. Free of
 * React Native, so it loads in a plain `bun test`.
 */

import type { FoldDivision } from '../../../modules/ghostex-native/src/GhostexNative.types';
import { FOLD_CLEARANCE } from '../../components/common/verticalBar/layout';

/** On a wide screen the card stays a card and stands in the middle. */
export const TRIAGE_CARD_MAX_WIDTH = 520;

/** The fold's band where it runs down the section: its left and right edge in the section's own points. */
export type SectionFold = { readonly left: number; readonly right: number };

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

/** The card's left edge and width in a dock `width` points wide, clear of a `fold` that divides it. */
export function cardPlace(width: number, fold: SectionFold | null): { left: number; width: number } {
  const room = fold === null ? width : fold.left - FOLD_CLEARANCE;
  const cardWidth = Math.min(room, TRIAGE_CARD_MAX_WIDTH);
  return { left: (room - cardWidth) / 2, width: cardWidth };
}

/**
 * The card in front once the waiting cards went from `before` to `now`: `front` while it is still there, else the next one
 * after it that is, else the nearest one before it; null when none of them is left, and the longest wait comes to the front.
 */
export function frontAfterChange(front: string, before: readonly string[], now: readonly string[]): string | null {
  const at = before.indexOf(front);
  const heirs = [...before.slice(at), ...before.slice(0, at).reverse()];
  return heirs.find((key) => now.includes(key)) ?? null;
}
