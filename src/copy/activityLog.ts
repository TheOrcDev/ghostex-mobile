import { localized } from '../i18n';

/**
 * The computer's activity log, read only (security/ActivityLogSheet.tsx). The words are the computer's own
 * (settings_modal/tabs/security.rs in the main repo).
 */
export const ActivityLogCopy = localized({
  title: 'Activity log',
  open: 'Open activity log',
  close: 'Close',
  reading: 'Reading the activity log…',
  empty:
    'Nothing yet. Pairing a phone, Easy Connect changes, sharing a chat and the other sensitive actions show here.',
  failedTitle: "Couldn't read the activity log",
  failed: "Your computer didn't answer. Try again.",
  tryAgain: 'Try again',
  olderTitle: 'This computer has no activity log',
  older: 'Update Ghostex there to see it here.',
  changedTitle: 'The activity log was changed',
  changed:
    'Something on this computer edited the log after Ghostex wrote it. Check what happened before trusting the entries.',
  untitled: 'Sensitive action',
  askedBy: 'Asked by',
  /** How an entry ended, by the computer's word for it. */
  outcomes: {
    done: 'Done',
    approved: 'Approved by you',
    pending: 'Waiting for your approval',
    denied: 'You said no',
    refused: 'Refused',
    failed: 'Failed',
    allowed: 'Allowed',
    expired: 'Expired',
    replaced: 'Replaced',
    withdrawn: 'Withdrawn',
    recorded: 'Recorded',
  },
} as const);
