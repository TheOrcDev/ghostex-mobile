/**
 * One plain line under the microphone panel's title about where the voice goes on the computer,
 * from what the computer itself reports (its default input, the apps recording from its virtual
 * microphone, the level it receives), with the one thing to do when something is wrong.
 *
 * CDXC:RemoteScreen 2026-12-22 DECISION: The phone should report whether the computer actually hears the microphone (measured at the computer, not only at the phone) and which app is listening; if sound does not arrive it says so in plain words with one thing to do. Older computers report none of this, so the panel keeps its standard line there.
 */

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import type { RemoteScreenMicSnapshot } from './types';

export type MicHearingInput = Pick<
  RemoteScreenMicSnapshot,
  | 'hearing'
  | 'listeners'
  | 'route'
  | 'routeContradicted'
  | 'nobodyListening'
  | 'isTalking'
  | 'switchesOnPress'
  | 'elsewhereAfterSwitch'
>;

/** What to say under the panel's title, and whether it is a problem to fix. */
export type MicHearingLine = { text: string; warning: boolean };

/** The line to show, or `null` to keep the panel's usual subtitle. */
export function computerHearing(mic: MicHearingInput, computer: string): MicHearingLine | null {
  const warn = (text: string): MicHearingLine => ({ text, warning: true });
  const say = (text: string): MicHearingLine => ({ text, warning: false });
  // CDXC:RemoteScreen 2026-12-22 WHY: with no app recording from Ghostex Microphone the computer holds the words for a reader and plays nothing, so silence in that state means nobody is listening rather than lost audio. Only while an app records (or on an older computer that does not report listeners) is silence treated as audio not arriving.
  if (mic.isTalking && mic.hearing === 'silent' && mic.listeners?.any !== false) {
    return warn(RemoteScreenMicCopy.notReachingComputer(computer));
  }
  if (mic.route?.reason === 'failed') {
    return warn(RemoteScreenMicCopy.couldNotSwitchInput(computer));
  }
  const listeners = mic.listeners;
  const heard = listeners !== null && listeners.apps.length > 0;
  const other = listeners?.elsewhere[0];
  // An app recording from another microphone matters only when none hears this phone; on a
  // computer that switches on the press, only once that switch had time to reach the app (apps
  // that follow the input move with it).
  if (other !== undefined && !heard && (!mic.switchesOnPress || mic.elsewhereAfterSwitch)) {
    return warn(RemoteScreenMicCopy.appListensElsewhere(other.app, other.device));
  }
  // Before the switch is confirmed a report can be older than the switch; after, it is believed.
  // A computer that switches on the press keeps its own input until the press.
  if (
    listeners !== null &&
    listeners.defaultIsVirtualMic === false &&
    (mic.switchesOnPress
      ? mic.routeContradicted
      : mic.route?.routed !== true || mic.routeContradicted)
  ) {
    return warn(RemoteScreenMicCopy.computerUsesOtherInput(computer, listeners.defaultInput ?? ''));
  }
  // While an app records from another microphone, the line above names it once it is believed.
  if (mic.nobodyListening && other === undefined) {
    return warn(RemoteScreenMicCopy.noAppListening(computer));
  }
  if (heard) {
    return say(RemoteScreenMicCopy.heardBy(listeners.apps.join(', ')));
  }
  // Between presses on a computer that switches on the press, the last press's route is over: the
  // computer's own report says what its input is now.
  if (mic.switchesOnPress && !mic.isTalking) {
    return say(
      listeners?.defaultIsVirtualMic === true
        ? RemoteScreenMicCopy.listensNow(computer)
        : RemoteScreenMicCopy.switchesWhenYouTalk(computer),
    );
  }
  if (mic.route?.routed) {
    return say(
      mic.route.switched && mic.route.previous
        ? RemoteScreenMicCopy.listensNowInstead(computer, mic.route.previous)
        : RemoteScreenMicCopy.listensNow(computer),
    );
  }
  return null;
}

/** The text of [`computerHearing`], or `null`. */
export function computerHearingLine(mic: MicHearingInput, computer: string): string | null {
  return computerHearing(mic, computer)?.text ?? null;
}
