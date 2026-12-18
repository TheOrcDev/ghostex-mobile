/**
 * Makes a share link after the Share link sheet has closed, and says how it went in the app's toast.
 *
 * CDXC:Sharing 2026-12-07 DECISION:
 * User: "creating a link to share it takes like 20 seconds after i click the button wish we can make it faster. OR we can move it to the "optimistic updates" dropdown in the top of the sidebar and have the user get a toast when one with a button to copy the link". The phone matches the desktop (share_link_popover.rs): Create closes the sheet at once, "Creating share link" shows only while the link takes a moment, a ready link shows "Share link ready" with Copy link (nothing is copied on its own), and a failed one shows why with Retry. The phone has no sidebar list of pending actions, so the toast carries both. JavaScript only, so it ships over the air.
 */

import * as Clipboard from 'expo-clipboard';

import { maskScreenTextsAsync } from '../broadcast/wasmMask';
import { clearToast, replaceToastMessage, showToast } from '../components/common/appToast';
import type { MachineConnectionTarget } from '../machines/credentials';
import { isBroadcastModeOn, SCREENSHOT_MODE_SYNC_KEY } from '../settingsSync/broadcastMode';
import { useSyncedEntriesStore } from '../settingsSync/syncedEntries';
import { sharingRpc, type ShareItem, type SharingState } from './api';

/** A link made in this time shows no "Creating share link" notice, so a quick one doesn't flash. */
const QUIET_MS = 600;

type CreateAnswer = { share?: ShareItem; status?: SharingState; state?: SharingState };

export function createShareLinkInBackground(
  machine: MachineConnectionTarget,
  subject: string,
  payload: Record<string, unknown>,
): void {
  void create(machine, subject, payload);
}

/** "Subject. Reason" from the parts that are there, each ending in a full stop. */
function sentences(...parts: readonly string[]): string {
  return parts
    .filter((part) => part.length > 0)
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
    .join(' ');
}

async function create(machine: MachineConnectionTarget, subject: string, payload: Record<string, unknown>) {
  let waiting = 0;
  const request = sharingRpc<CreateAnswer>(machine, payload);
  // Words that could not be masked are left out of the toast; its title still says what happened.
  const [waitingSubject = ''] = (await maskScreenTextsAsync([subject])) ?? [];
  const slow = setTimeout(() => {
    waiting = showToast(waitingSubject, { title: 'Creating share link', lasting: true });
  }, QUIET_MS);
  const answer = await request;
  clearTimeout(slow);
  if (waiting !== 0) clearToast(waiting);
  const url = answer.error === null ? answer.result.share?.url : undefined;
  const broadcastMode = isBroadcastModeOn();
  const why = answer.error ?? 'Ghostex could not create the link.';
  const [safeSubject = '', safeWhy = ''] = (await maskScreenTextsAsync([subject, why])) ?? [];
  if (url === undefined || url.length === 0) {
    showToast(sentences(safeSubject, safeWhy), {
      error: true,
      title: 'Share link not created',
      lasting: true,
      action: { label: 'Retry', onPress: () => createShareLinkInBackground(machine, subject, payload) },
    });
    return;
  }
  const passcode = answer.result?.share?.passcode;
  // CDXC:ScreenshotMode SEE-ALSO: src/broadcast/mask.ts (drop share passcodes from toasts while broadcasting; Copy still copies the real link).
  const showsPasscode = Boolean(passcode) && !broadcastMode;
  const ready = showToast(sentences(safeSubject, showsPasscode ? `Passcode ${passcode}.` : ''), {
    title: 'Share link ready',
    lasting: true,
    action: {
      label: 'Copy link',
      onPress: () => {
        void Clipboard.setStringAsync(url);
        showToast(safeSubject, { title: 'Link copied' });
      },
    },
  });
  if (showsPasscode) {
    // The toast stays until dismissed: Broadcast mode turned on meanwhile takes the passcode out of it (CodeRabbit
    // review).
    const stop = useSyncedEntriesStore.subscribe((now) => {
      if (now.values[SCREENSHOT_MODE_SYNC_KEY] !== true) return;
      stop();
      replaceToastMessage(ready, sentences(safeSubject, 'Passcode hidden in Broadcast mode.'));
    });
  }
}
