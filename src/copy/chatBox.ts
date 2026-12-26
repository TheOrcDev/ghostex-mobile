/**
 * Words of the chat box and the question cards. Kept apart from src/copy.ts so that file stays under the size limit;
 * the same rules apply (no em dashes).
 */

import { localized } from '../i18n';

/**
 * The line on the chat box while a typed `/clear` waits. The words are the chat core's (`composer/clear_arm.rs` in
 * gx-chat-core), which the phone shows through `t`; they are listed here so they have translations.
 */
export const ClearArmedCopy = localized({
  text: 'Your next message starts a fresh session.',
  keep: 'Keep this session',
} as const);

/** The photo button beside an answer box, a picture on its way to the computer, and what went wrong with one. */
export const AnswerPicturesCopy = localized({
  add: 'Add pictures',
  savingOne: 'Saving the picture…',
  notOpened: 'The pictures could not be opened.',
  notSaved: 'The picture could not be saved.',
} as const);
