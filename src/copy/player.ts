import { localized } from '../i18n';

/** The big player a video or sound file opens in (`docs/playerPage.ts`): its buttons' names, and what it says when it can't play. */
export const PlayerCopy = localized({
  play: 'Play',
  pause: 'Pause',
  back: 'Back 10 seconds',
  forward: 'Forward 10 seconds',
  position: 'Position',
  fullScreen: 'Full screen',
  failed: "This file can't play on the phone. Reload to try again, or open it on the computer.",
} as const);
