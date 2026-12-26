/**
 * Whether the display stays awake. Each part of the app that needs it says so under a holder of its own, and the
 * display may sleep only once none does, so one part that ends cannot switch it off under another.
 */

import { GhostexNative } from '../../modules/ghostex-native/src';
import { logAppEvent } from './appLog';

const holders = new Set<unknown>();

/** `holder` needs the display awake (`on`), or no longer does. */
export function keepScreenOn(holder: unknown, on: boolean): void {
  if (on) holders.add(holder);
  else holders.delete(holder);
  void GhostexNative.setKeepScreenOn(holders.size > 0).catch(() => logAppEvent('Keep screen on could not be changed'));
}
