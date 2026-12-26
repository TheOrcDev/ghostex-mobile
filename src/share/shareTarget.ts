/**
 * Share into Ghostex, the app's side: reads what another app shared (`GhostexNative.takeSharedItems`) and opens the
 * chat picker on it (`ShareToChatScreen`, the user's pick in `shareInbox.ts`).
 *
 * When it looks: at start (Android launched by the share sheet, or an iPhone share that came while the app was not
 * running), on `ghostex://share` (the iPhone's share extension opens it), on Android's `onShareReceived` (a share while
 * the app ran), and each time the app comes to the front (a share whose opening link did not reach the app).
 */

import { AppState, Linking } from 'react-native';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { navigateWhenReady, navigationRef } from '../app/deepLinks';
import { openSheetPage } from '../components/common/AppModal';
import { receiveShared } from './shareInbox';

/** The link the iPhone's share extension opens Ghostex with (plugins/withShareExtension.js). */
export const SHARE_LINK = 'ghostex://share';

let installed = false;
/** One read at a time: two triggers at once (the link and the app coming to the front) read once. */
let reading: Promise<void> | null = null;

function isShareLink(url: string | null | undefined): boolean {
  return (
    typeof url === 'string' &&
    (url === SHARE_LINK || url.startsWith(`${SHARE_LINK}?`) || url.startsWith(`${SHARE_LINK}/`))
  );
}

function readShared(): Promise<void> {
  if (reading !== null) return reading;
  reading = (async () => {
    try {
      const items = await GhostexNative.takeSharedItems();
      if (items.length === 0) return;
      receiveShared(items);
      navigateWhenReady(() => {
        // The picker already open shows the new share (the inbox replaced it). Without a computer there is no picker.
        if (navigationRef.getCurrentRoute()?.name === 'ShareToChat') return;
        if (navigationRef.getRootState()?.routeNames.includes('ShareToChat') !== true) return;
        openSheetPage(() => navigationRef.navigate('ShareToChat'));
      });
    } catch {
      // A build without the share target, or a share that could not be read: nothing to show.
    } finally {
      reading = null;
    }
  })();
  return reading;
}

/** Install once at app startup. */
export function initShareTarget(): void {
  if (installed) return;
  installed = true;
  void readShared();
  void Linking.getInitialURL().then((url) => {
    if (isShareLink(url)) void readShared();
  });
  Linking.addEventListener('url', (event) => {
    if (isShareLink(event.url)) void readShared();
  });
  GhostexNative.addListener('onShareReceived', () => void readShared());
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void readShared();
  });
}
