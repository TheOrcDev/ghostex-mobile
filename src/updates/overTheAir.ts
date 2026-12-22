/**
 * Over-the-air updates of the app's JavaScript (expo-updates), from Ghostex's own update server.
 *
 * expo-updates checks at every launch and downloads in the background; `initOverTheAirUpdates` also
 * checks when the app returns to the foreground at most every CHECK_INTERVAL_MS.
 *
 * CDXC:Updates 2026-12-21 DECISION (Q2154 `return-after-break`, Q2155 `urgent-flag` + `state-restore` + `safe-guards`):
 * Routine updates no longer show the Sessions header Update pill. Once downloaded, they apply
 * automatically either on the next cold start or when returning after AUTO_APPLY_AWAY_MS (30 min)
 * in the background with a themed fade, open chat/scroll restore, and active-session safety guards.
 * Urgent updates (`extra.ghostex.urgency === 'urgent'`) and store builds still show the Update pill
 * immediately, and Settings › Updates always offers Restart to update for any downloaded bundle.
 *
 * An update only reaches a binary with the same runtime version (scripts/ota-runtime-version.js),
 * so new native code still needs a new APK, TestFlight build or store release.
 * SEE-ALSO: app.config.js (CDXC:Release 2026-10-23 DECISION), tooling/release-mobile/ota-server/.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useUpdates } from 'expo-updates';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { logAppEvent } from '../app/appLog';
import { formatDuration } from '../app/foregroundClock';
import { autoReloadEditVersion, runAutoApplyUpdate, saveWithStrictTimeout } from './autoApplyGuard';
import {
  autoReloadBlockReason,
  clearReloadRestoreSnapshot,
  reloadThemeBackgroundColor,
  saveReloadRestoreSnapshot,
} from './reloadRestore';

export const OTA_ENABLED = Updates.isEnabled;

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
/** Minimum time in the background before silently applying a downloaded update on return. */
const AUTO_APPLY_AWAY_MS = 30 * 60 * 1000;
/** Circuit breaker: never auto-apply the same update id twice (protects against rollback loops). */
const LAST_AUTO_APPLIED_KEY = 'updates.lastAutoAppliedId.v1';

/** `https://ota.ghostex.dev/v1/manifest/production` → that server's status URL for `runtime`. */
function statusUrl(runtimeVersion: string): string | null {
  const manifestUrl = Constants.expoConfig?.updates?.url;
  const match = manifestUrl === undefined ? null : /^(.*)\/v1\/manifest\/([^/]+)$/u.exec(manifestUrl);
  if (match === null) return null;
  return `${match[1]}/v1/status/${match[2]}/${Platform.OS}/${encodeURIComponent(runtimeVersion)}`;
}

/** The release the running JavaScript came from: an update's, or the binary's own when none applied. */
export function runningAppVersion(): string | null {
  return Constants.expoConfig?.version ?? Application.nativeApplicationVersion;
}

/** The release an update manifest was built from (the app config travels in `extra.expoClient`). */
export function manifestAppVersion(manifest: Partial<Updates.Manifest> | undefined): string | null {
  const extra = (manifest as { extra?: { expoClient?: { version?: unknown } } } | undefined)?.extra;
  const version = extra?.expoClient?.version;
  return typeof version === 'string' ? version : null;
}

let lastCheckAt = Date.now();
let pendingUpdateId: string | null = null;
let autoApplying = false;

/** Records the currently downloaded-and-pending update id so foreground return can apply it silently. */
export function noteDownloadedUpdate(updateId: string | null): void {
  pendingUpdateId = updateId;
}

/** What one over-the-air check found. */
export type OverTheAirCheckOutcome =
  | { kind: 'off' }
  | { kind: 'none' }
  | { kind: 'downloaded' }
  | { kind: 'rollback' }
  | { kind: 'error'; message: string };

let checkInFlight: Promise<OverTheAirCheckOutcome> | null = null;

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' ? message : String(error);
}

/** Ask the server for an update and download it when there is one. Errors also land in useUpdates(). */
export function checkForAppUpdate(): Promise<OverTheAirCheckOutcome> {
  if (!OTA_ENABLED) return Promise.resolve({ kind: 'off' });
  if (checkInFlight !== null) return checkInFlight;
  lastCheckAt = Date.now();
  checkInFlight = (async (): Promise<OverTheAirCheckOutcome> => {
    try {
      const result = await Updates.checkForUpdateAsync();
      if (result.isRollBackToEmbedded) {
        pendingUpdateId = '__rollback__';
        return { kind: 'rollback' };
      }
      if (!result.isAvailable) return { kind: 'none' };
      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew && typeof fetched.manifest?.id === 'string') {
        pendingUpdateId = fetched.manifest.id;
      } else if (fetched.isRollBackToEmbedded) {
        pendingUpdateId = '__rollback__';
      }
      return { kind: 'downloaded' };
    } catch (error) {
      return { kind: 'error', message: errorText(error) };
    } finally {
      checkInFlight = null;
    }
  })();
  return checkInFlight;
}

async function reloadBundleNow(): Promise<void> {
  const backgroundColor = reloadThemeBackgroundColor();
  try {
    await Updates.reloadAsync({ reloadScreenOptions: { backgroundColor, fade: true } });
  } catch {
    // Older native runtimes before reloadScreenOptions still accept a bare reloadAsync().
    await Updates.reloadAsync();
  }
}

/** Run the downloaded update now (user-initiated), saving the open chat and scroll spot with a themed fade transition. */
export async function restartToApplyUpdate(): Promise<void> {
  await saveReloadRestoreSnapshot();
  await reloadBundleNow();
}

async function tryAutoApplyPendingUpdate(awayMs: number): Promise<boolean> {
  const updateId = pendingUpdateId;
  if (updateId === null || autoApplying) return false;
  autoApplying = true;
  try {
    const outcome = await runAutoApplyUpdate(updateId, {
      blockReason: autoReloadBlockReason,
      editVersion: autoReloadEditVersion,
      readLastAutoAppliedId: () => AsyncStorage.getItem(LAST_AUTO_APPLIED_KEY),
      saveSnapshot: saveReloadRestoreSnapshot,
      clearSnapshot: clearReloadRestoreSnapshot,
      markAutoAppliedId: async (id) => {
        const res = await saveWithStrictTimeout(() => AsyncStorage.setItem(LAST_AUTO_APPLIED_KEY, id), 500);
        return res.ok;
      },
      clearLastAutoAppliedId: async (id) => {
        const current = await AsyncStorage.getItem(LAST_AUTO_APPLIED_KEY).catch(() => null);
        if (current === id) await AsyncStorage.removeItem(LAST_AUTO_APPLIED_KEY).catch(() => undefined);
      },
      reload: async () => {
        logAppEvent(`OTA: applying update ${updateId.slice(0, 8)} silently after ${formatDuration(awayMs)} in the background`);
        await reloadBundleNow();
      },
    });
    if (!outcome.applied) {
      logAppEvent(
        outcome.reason === 'already-tried'
          ? `OTA: skipped auto-apply for ${updateId.slice(0, 8)} (already tried once)`
          : `OTA: deferred silent update on return (${outcome.reason})`,
      );
      return false;
    }
    return true;
  } catch (error) {
    logAppEvent(`OTA: silent update reload failed (${errorText(error).slice(0, 120)})`);
    return false;
  } finally {
    autoApplying = false;
  }
}

let installed = false;

/** Foreground checks and 30+ min background-return silent apply on top of expo-updates' launch check. */
export function initOverTheAirUpdates(): void {
  if (!OTA_ENABLED || installed) return;
  installed = true;
  let lastStatus: AppStateStatus = AppState.currentState as AppStateStatus;
  let backgroundSince: number | null = lastStatus === 'background' ? Date.now() : null;
  AppState.addEventListener('change', (status: AppStateStatus) => {
    if (status === 'background') {
      if (backgroundSince === null) backgroundSince = Date.now();
      lastStatus = status;
      return;
    }
    if (status === 'active') {
      const awayMs = backgroundSince === null ? 0 : Date.now() - backgroundSince;
      backgroundSince = null;
      lastStatus = status;
      void (async () => {
        if (awayMs >= AUTO_APPLY_AWAY_MS && pendingUpdateId !== null) {
          const applied = await tryAutoApplyPendingUpdate(awayMs);
          if (applied) return;
        }
        if (Date.now() - lastCheckAt >= CHECK_INTERVAL_MS) void checkForAppUpdate();
      })();
      return;
    }
    lastStatus = status;
  });
}

/**
 * The release the update server serves this binary over the air (it keeps the newest one per
 * runtime version), or null when it serves none. A newer release at or below it needs no new app:
 * its JavaScript arrives over the air.
 */
export async function overTheAirReleaseVersion(): Promise<string | null> {
  const runtimeVersion = Updates.runtimeVersion;
  if (!OTA_ENABLED || runtimeVersion === null) return null;
  const url = statusUrl(runtimeVersion);
  if (url === null) throw new Error('This build has no update server address.');
  let response: Response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch (error) {
    throw new Error(
      `Could not reach the Ghostex update server (${error instanceof Error ? error.message : String(error)}).`,
    );
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The Ghostex update server responded with HTTP ${response.status}.`);
  const body = (await response.json()) as { version?: unknown };
  return typeof body.version === 'string' ? body.version : null;
}

/**
 * What an update carries about itself: `extra.ghostex` of the manifest ota-publish.mjs signs
 * (tooling/release-mobile/ota-publish.mjs). `version` and `gitSha` (the main repo commit) are in
 * every update; `mobileSha` (the phone app commit) and `whatsNew` (one short line per phone change
 * since the update before) only in updates published after 2026-11-12; `urgency: 'urgent'` (from
 * `--urgent` in `release:ota`) surfaces the Sessions header Update pill immediately instead of
 * waiting for a break or cold start.
 */
export type UpdateDetails = {
  id: string | null;
  createdAt: Date | null;
  version: string | null;
  mainSha: string | null;
  phoneSha: string | null;
  whatsNew: string[];
  urgent: boolean;
};

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function updateDetails(
  manifest: Partial<Updates.Manifest> | undefined,
  id: string | undefined | null,
  createdAt: Date | undefined | null,
): UpdateDetails {
  const ghostex = (manifest as { extra?: { ghostex?: Record<string, unknown> } } | undefined)?.extra?.ghostex ?? {};
  const whatsNew = Array.isArray(ghostex.whatsNew)
    ? ghostex.whatsNew.filter((line): line is string => typeof line === 'string' && line.length > 0)
    : [];
  const urgent = ghostex.urgency === 'urgent' || ghostex.urgent === true;
  return {
    id: id ?? null,
    createdAt: createdAt instanceof Date && !Number.isNaN(createdAt.getTime()) ? createdAt : null,
    version: stringOrNull(ghostex.version) ?? manifestAppVersion(manifest),
    mainSha: stringOrNull(ghostex.gitSha),
    phoneSha: stringOrNull(ghostex.mobileSha),
    whatsNew,
    urgent,
  };
}

/** The JavaScript running now: the app's own (`builtIn`), or a downloaded update and what it carries. */
export function useRunningUpdate(): { builtIn: boolean; details: UpdateDetails } {
  const { currentlyRunning } = useUpdates();
  return {
    builtIn: currentlyRunning.isEmbeddedLaunch,
    details: updateDetails(currentlyRunning.manifest, currentlyRunning.updateId, currentlyRunning.createdAt),
  };
}

/** A downloaded update waiting for a restart, with what it carries, or null. */
export function useDownloadedUpdate(): UpdateDetails | null {
  const { isUpdatePending, downloadedUpdate } = useUpdates();
  if (!isUpdatePending) return null;
  return updateDetails(downloadedUpdate?.manifest, downloadedUpdate?.updateId, downloadedUpdate?.createdAt);
}
