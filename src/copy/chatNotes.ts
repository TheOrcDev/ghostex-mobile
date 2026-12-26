/**
 * The words of the chat's notes and cards about an agent on another model, a reply a safety check stopped, or a
 * failed call Ghostex tried again. The chat
 * core and gxserver send them finished, in English (packages/gx-chat-core/src/transcript/model_change.rs,
 * api_errors.rs and api_error_tries.rs, server/src/acp/driver_codex_notices.rs); the desktop's list is packages/i18n/src/sent.rs.
 */
import { sentWords } from './sentWords';

/** Listed so the translations are looked up and collected (scripts/extract-i18n-strings.mjs). */
export const CHAT_NOTE_SENTENCES = [
  'Claude switched to {model}',
  'Model changed from {from} to {model}',
  'Model changed from {from} to {model} with {effort} effort',
  'Model changed to {model}',
  'Go back to {model}',
  'The coordinator will work less well. Use at least Sonnet or Terra at High effort; Opus or Sol does best.',
  "A safety check stopped {model}'s reply.",
  'A safety check stopped the reply.',
  "A cybersecurity safety check stopped {model}'s reply.",
  'A cybersecurity safety check stopped the reply.',
  "A biology safety check stopped {model}'s reply.",
  'A biology safety check stopped the reply.',
  "Your organization doesn't allow {model}.",
  "Your organization doesn't allow the model you picked.",
  "A safety check stopped {model}'s reply. Pick {same} in the chat box to go back.",
  'A safety check stopped the reply. Pick your old model in the chat box to go back.',
  "A cybersecurity safety check stopped {model}'s reply. Pick {same} in the chat box to go back.",
  'A cybersecurity safety check stopped the reply. Pick your old model in the chat box to go back.',
  "A biology safety check stopped {model}'s reply. Pick {same} in the chat box to go back.",
  'A biology safety check stopped the reply. Pick your old model in the chat box to go back.',
  'A safety check stopped a helper',
  'Its part of the work may be missing. Check the answer before you use it.',
  'A safety check stopped Claude',
  'A safety check stopped the reply',
  'Change your message and send it again. If it is stopped again, start a new chat.',
  'Codex used another model',
  'This reply came from {model}, because a safety check flagged your message.',
  'This reply came from {model}.',
  // The tries of a failed call as one line (gx-chat-core's transcript/api_error_tries.rs).
  '{agent} was busy. Ghostex tried again once.',
  '{agent} was busy. Ghostex tried again {count} times.',
  "{agent} couldn't be reached. Ghostex tried again once.",
  "{agent} couldn't be reached. Ghostex tried again {count} times.",
  'The connection to {agent} dropped. Ghostex tried again once.',
  'The connection to {agent} dropped. Ghostex tried again {count} times.',
  "{agent}'s reply stopped arriving. Ghostex tried again once.",
  "{agent}'s reply stopped arriving. Ghostex tried again {count} times.",
  "{agent}'s service had a problem. Ghostex tried again once.",
  "{agent}'s service had a problem. Ghostex tried again {count} times.",
  "{agent} couldn't answer. Ghostex tried again once.",
  "{agent} couldn't answer. Ghostex tried again {count} times.",
];

export function chatNoteWords(text: string): string {
  return sentWords(CHAT_NOTE_SENTENCES, text);
}
