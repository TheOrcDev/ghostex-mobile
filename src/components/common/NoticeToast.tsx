/**
 * A screen's own notice state on the app's shared toast (`appToast.tsx`): each new `notice` (a new `id`) shows as one, and
 * `null` or the screen leaving takes it away. Draws nothing itself.
 */

import { useEffect, useRef } from 'react';

import { clearToast, showToast, type Notice } from './toastStore';

export { NOTICE_WITH_BUTTON_MS, type Notice } from './toastStore';

export default function NoticeToast({
  notice,
  active = true,
  bottom,
}: {
  notice: Notice | null;
  /** False while another screen covers this one: its notice says nothing there. */
  active?: boolean;
  /** Its distance from the bottom of the screen, where the screen has no `ToastPlace`. */
  bottom?: number;
}) {
  const shownWithButton = useRef<number | null>(null);
  useEffect(() => {
    if (notice === null || !active) return undefined;
    // Back on this screen: one with a button was never taken away.
    if (notice.action !== undefined) {
      if (shownWithButton.current === notice.id) return undefined;
      shownWithButton.current = notice.id;
    }
    const { message, ...options } = notice;
    const id = showToast(message, { ...options, ...(bottom === undefined ? {} : { bottom }) });
    // One with a button outlives the next notice, as every other does (`staysUnderNext`).
    return () => {
      if (options.action === undefined) clearToast(id);
    };
    // A bar that changes height is no new notice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice, active]);
  return null;
}
