/**
 * Headless watcher that syncs natively downloaded (`ON_LOAD`) over-the-air updates from
 * `expo-updates`' `useUpdates()` hook into `overTheAir.ts` so background-return auto-apply knows
 * a bundle is pending even when the download did not go through `checkForAppUpdate()`.
 */

import { useUpdates } from 'expo-updates';
import { useEffect } from 'react';

import ErrorBoundary from '../components/common/ErrorBoundary';
import { noteDownloadedUpdate, OTA_ENABLED } from './overTheAir';

function OverTheAirWatcherInner(): null {
  const { isUpdatePending, downloadedUpdate } = useUpdates();
  const id = isUpdatePending ? (downloadedUpdate?.updateId ?? '__pending__') : null;
  useEffect(() => {
    noteDownloadedUpdate(id);
  }, [id]);
  return null;
}

export function OverTheAirWatcher() {
  if (!OTA_ENABLED) return null;
  return (
    <ErrorBoundary name="ota:watcher" renderFallback={() => null}>
      <OverTheAirWatcherInner />
    </ErrorBoundary>
  );
}
