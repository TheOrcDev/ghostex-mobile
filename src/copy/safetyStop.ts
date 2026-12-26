/**
 * The words of the card a safety check stop leaves above the chat box. gxserver sends them finished, in English
 * (server/src/model_switch_question.rs), with the model's name already in some.
 */
import { sentWords } from './sentWords';

/** Listed so the translations are looked up and collected (scripts/extract-i18n-strings.mjs). */
export const SAFETY_STOP_SENTENCES = [
  'Your message is back in the chat box. Change it and send it again, or choose another way.',
  'The last step was taken back. Everything before it is still there.',
  'This can happen with harmless work. Send a new message, or choose another way.',
  'Something earlier in this chat may be the reason. A new chat starts without it.',
  'Continue in a new chat',
  'Writing the summary…',
  'A new chat opens when it is ready. This can take a few minutes.',
  'The summary was stopped too',
  'A safety check stopped it as well. Try again, or open a new chat with an empty box.',
  "The summary didn't work",
  'Try again, or open a new chat with an empty box.',
  'Try again',
  'Open an empty chat',
  'A safety check stopped {model}',
  '{model} was stopped again',
  'Use {model}',
];

export function safetyStopWords(text: string): string {
  return sentWords(SAFETY_STOP_SENTENCES, text);
}
