import { localized } from '../i18n';

/** Shared now, on Pages & ports (screens/web-preview/SharedNow.tsx). */
export const SharedNowCopy = localized({
  title: 'Shared now',
  livePage: 'Live page',
  passcodeOn: 'Passcode on',
  manageHint: 'Copies or stops this link',
  stopAll: 'Stop all',
  confirmTitle: 'Stop sharing everything?',
  confirmBody: 'Every link this computer shares stops working for the people who have it.',
  failedTitle: "Couldn't stop sharing",
  failed: "Your computer didn't stop the links. Try again.",
} as const);
