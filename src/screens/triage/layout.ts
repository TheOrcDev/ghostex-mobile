/**
 * Where the Inbox line stands (`InboxLine.tsx`): over the bottom bar, as wide as the bar up to
 * `TRIAGE_CARD_MAX_WIDTH`, and half folded as a book wholly in the left half. Free of React Native, so it loads in a plain `bun test`.
 */

import type { FoldDivision } from '../../../modules/ghostex-native/src/GhostexNative.types';
import { FOLD_CLEARANCE } from '../../components/common/verticalBar/layout';

/** On a wide screen the line stays this narrow and stands in the middle. */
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

/** The line's left edge and width in a place `width` points wide, clear of a `fold` that divides it. */
export function cardPlace(width: number, fold: SectionFold | null): { left: number; width: number } {
  const room = fold === null ? width : fold.left - FOLD_CLEARANCE;
  const cardWidth = Math.min(room, TRIAGE_CARD_MAX_WIDTH);
  return { left: (room - cardWidth) / 2, width: cardWidth };
}
