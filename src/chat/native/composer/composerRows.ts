/**
 * The chat box's shape: one row (model, words, buttons) while the text fits beside its controls, else the text on top
 * and the controls on a row of their own; and how many lines it shows before its text scrolls.
 *
 * CDXC:SessionChat 2026-12-22 SEE-ALSO: the user's decision and these numbers are in
 * `packages/gx-chat-core/src/composer/layout.rs`; the computer draws the same in
 * `apps/desktop/src/app/native_chat/composer_rows.rs`. Change all three together.
 */

/** The field's line (`ComposerInput`'s `lineHeight`) and its padding above and below the text. */
export const LINE_HEIGHT = 21;
export const FIELD_PADDING = 4;
/** The room the one row keeps for text: the model's name goes for it, leaving its logo. */
export const ONE_ROW_TEXT_ROOM = 130;
/** Under this much room, with everything shortened, the box takes two rows. */
const ONE_ROW_MIN_TEXT_ROOM = 90;
/** The Inbox over the box folds to its bar past this many lines. */
export const INBOX_FOLDS_PAST_LINES = 3;
/** The button that fills the chat with the box shows from this many lines. */
export const EXPAND_SHOWS_FROM_LINES = 4;
/** The tallest share of the chat the box takes, what it holds besides text, and the lines it always shows. */
const PANE_SHARE = 0.34;
const CHROME = 60;
const MIN_GROWN_LINES = 3;
/** What the caret needs right of the text. */
const FIELD_SLACK = 10;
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

export type RowFit = {
  oneRow: boolean;
  /** The model pill as its logo alone. */
  iconOnly: boolean;
};

/**
 * Decided from the text and the room alone, never from the shape drawn last, so a text at the edge cannot flip
 * between the two. A width of 0 is not measured yet: the box starts as its usual one row.
 */
export function fitRow({
  width,
  pills,
  iconPills,
  toolbar,
  gap,
  text,
  textWidth,
}: {
  /** The box's inner width. */
  width: number;
  /** The option pills' full width, and with the model as its logo alone. */
  pills: number;
  iconPills: number;
  toolbar: number;
  gap: number;
  text: string;
  /** The text's width on one line. */
  textWidth: number;
}): RowFit {
  if (text.includes('\n')) return { oneRow: false, iconOnly: false };
  if (width <= 0) return { oneRow: true, iconOnly: true };
  const rest = width - toolbar - gap * 2;
  const iconOnly = rest - pills < ONE_ROW_TEXT_ROOM;
  const room = rest - (iconOnly ? iconPills : pills);
  const oneRow = room >= ONE_ROW_MIN_TEXT_ROOM && (text.length === 0 || textWidth + FIELD_SLACK <= room);
  return { oneRow, iconOnly: oneRow && iconOnly };
}
