/**
 * The chat box's shape: the text on top and the controls always on a row of their own under it; and how many lines it
 * shows before its text scrolls.
 *
 * CDXC:SessionChat 2026-12-23 SEE-ALSO: the user's decision and these numbers are in
 * `packages/gx-chat-core/src/composer/layout.rs`; the computer draws the same in
 * `apps/desktop/src/app/native_chat/composer_rows.rs`. Change all three together.
 */

/** The field's line (`ComposerInput`'s `lineHeight`) and its padding above and below the text. */
export const LINE_HEIGHT = 21;
export const FIELD_PADDING = 4;
/** The Inbox over the box folds to its bar past this many lines. */
export const INBOX_FOLDS_PAST_LINES = 3;
/** The button that fills the chat with the box shows from this many lines. */
export const EXPAND_SHOWS_FROM_LINES = 4;
/** The tallest share of the chat the box takes, what it holds besides text, and the lines it always shows. */
const PANE_SHARE = 0.34;
const CHROME = 60;
const MIN_GROWN_LINES = 3;
/** More of a draft than this never changes what is counted here. */
const MEASURED_CHARS = 1_200;

/** The most the field grows to in a chat this tall. */
export function fieldMaxHeight(chatHeight: number): number {
  const lines = Math.max(MIN_GROWN_LINES, Math.floor((chatHeight * PANE_SHARE - CHROME) / LINE_HEIGHT));
  return lines * LINE_HEIGHT + FIELD_PADDING;
}

/** The part of the shown draft worth measuring. */
export function measuredText(shown: string): string {
  return shown.slice(0, MEASURED_CHARS);
}

/** How many lines a measured text of this height covers. */
export function linesOf(height: number): number {
  return Math.max(1, Math.round(height / LINE_HEIGHT));
}
