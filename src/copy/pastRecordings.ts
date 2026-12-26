/**
 * Settings › Dictation › Past recordings. Kept apart from src/copy.ts so that file stays under the size limit; the same
 * rules apply (no em dashes).
 */

import { localized } from '../i18n';

export const PastRecordingsCopy = localized({
  title: 'Past recordings',
  description: 'Listen to what you dictated, copy it, or have it transcribed again.',
  intro: 'Every dictation is kept on its computer for 60 days, also the ones from this phone.',
  none: 'No dictations yet. Press the microphone in a chat box to dictate.',
  noComputerTitle: 'No computer yet',
  noComputer: 'Your computer keeps your dictations. Add one to see them here.',
  addComputer: 'Add a computer',
  loading: 'Reading the recordings…',
  unreadTitle: "Couldn't read the recordings",
  unread: "The computer didn't answer. Check that it is on and connected.",
  outdatedTitle: 'Update Ghostex there',
  outdated: 'Ghostex on that computer is too old to show its recordings here.',
  tryAgain: 'Try again',
  showMore: 'Show more',
  today: 'Today',
  yesterday: 'Yesterday',
  play: 'Play',
  loadingAudio: 'Loading…',
  stop: 'Stop',
  copy: 'Copy',
  copied: 'Copied',
  transcribe: 'Transcribe',
  transcribeAgain: 'Transcribe again',
  transcribing: 'Transcribing…',
  dismissed: 'You dismissed this one before it was transcribed.',
  notYet: 'Not transcribed yet.',
  noWords: 'No words were heard.',
  audioGone: "The recording's audio is gone, so it can't be transcribed.",
  failedTitle: "Couldn't transcribe it",
  failed: 'Something went wrong on the computer. Try again.',
  playFailedTitle: "Couldn't play it",
  playFailed: "The recording didn't arrive or can't play on this phone. Try again.",
} as const);
