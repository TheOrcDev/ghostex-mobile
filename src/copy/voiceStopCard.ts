/**
 * The voice call's "Stop this one?" card. Kept apart from src/copy.ts so that file stays under the size limit; the same
 * rules apply (no em dashes).
 */

import { localized } from '../i18n';

export const VoiceStopCardCopy = localized({
  one: 'Stop this one?',
  several: 'Stop which one?',
  stop: 'Stop',
  cancel: 'Cancel',
  sayYes: 'Say yes or press Stop.',
  sayWhich: 'Say which one, or press its Stop.',
  // What a press tells the voice agent; the call shows it as your own words. The chat's name follows the colon.
  stopped: 'I pressed Stop, so this one is stopped now:',
  stopIt: 'Yes, stop this one:',
  leave: 'Leave it running.',
  failed: "Couldn't stop that chat.",
} as const);
