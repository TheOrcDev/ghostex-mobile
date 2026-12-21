/**
 * Safe automatic reload guards, themed reload screen color, and one-shot UI state restoration
 * across over-the-air JavaScript reloads (`Updates.reloadAsync`).
 *
 * CDXC:Updates 2026-12-21 DECISION (Q2154 `return-after-break`, Q2155 `urgent-flag` + `state-restore` + `safe-guards`):
 * Routine over-the-air updates no longer show the Sessions header Update pill. Instead, once a
 * downloaded bundle is pending and the user returns after 30+ minutes in the background, Ghostex
 * applies it quietly with a themed fade and restores their open chat and scroll position — skipping
 * whenever a voice call, dictation, Remote Screen, Web Preview, upload, raw terminal, or unsent
 * terminal draft could be interrupted.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance as NativeAppearance } from 'react-native';

import { logAppEvent } from '../app/appLog';
import { navigationRef, personNavigations } from '../app/deepLinks';
import { readStartupKey } from '../app/startupStorage';
import { hasBusyChatHost } from '../chat/rust/host';
import { useMachinesStore } from '../machines/store';
import { useSettingsStore } from '../settings/store';
import { useTerminalStore } from '../terminal/sessions';
import { appearanceIsLight } from '../theme/sidebarAppearance';
import { resolveAppearance } from '../theme/useAppearance';
import { useVoiceStore, voiceActive } from '../voice/conversation';
import { isDictationBusy } from '../voice/dictation';
import { isPhoneRecognitionActive } from '../voice/phoneDictation';

export const RELOAD_RESTORE_STORAGE_KEY = 'updates.reloadRestore.v1';

/** Ignore any snapshot older than 60s so an unrelated later launch never jumps to an old screen. */
const RESTORE_TTL_MS = 60_000;
/** Cap the pre-reload AsyncStorage write so a slow disk never hangs `reloadAsync`. */
const SAVE_TIMEOUT_MS = 400;

type ReloadRestoreSnapshot =
  | {
      savedAt: number;
      route: 'Terminal';
      machineId: string;
      sessionKey: string;
      sessionId: string;
      projectId?: string;
      title?: string;
      scrollOffset: number;
    };

/** Live scroll offset of the currently visible main chat transcript, keyed by sessionKey. */
const activeTranscriptOffsets = new Map<string, number>();
/** One-shot scroll offset restored by `Transcript.tsx` right after an OTA reload. */
let pendingRestoreScroll: { sessionKey: string; offset: number; expiresAt: number } | null = null;

/** Records the current main transcript scroll offset for `sessionKey` (0 = bottom). */
export function noteActiveTranscriptOffset(sessionKey: string, offset: number): void {
  if (!Number.isFinite(offset) || offset < 0) return;
  activeTranscriptOffsets.set(sessionKey, offset);
}

/** Clears the tracked offset when a transcript unmounts. */
export function clearActiveTranscriptOffset(sessionKey: string): void {
  activeTranscriptOffsets.delete(sessionKey);
}

/**
 * Returns and consumes the saved scroll offset for `sessionKey` right after an OTA reload,
 * or null when there is none (or it expired).
 */
export function takePendingRestoreScrollOffset(sessionKey: string): number | null {
  if (pendingRestoreScroll === null) return null;
  if (Date.now() > pendingRestoreScroll.expiresAt) {
    pendingRestoreScroll = null;
    return null;
  }
  if (pendingRestoreScroll.sessionKey !== sessionKey) return null;
  const offset = pendingRestoreScroll.offset;
  pendingRestoreScroll = null;
  return offset;
}

/** The active theme's solid background color for `Updates.reloadAsync({ reloadScreenOptions })`. */
export function reloadThemeBackgroundColor(): string {
  const settings = useSettingsStore.getState().settings;
  const systemIsLight = NativeAppearance.getColorScheme() === 'light';
  const light = appearanceIsLight(settings.sidebarTheme, systemIsLight);
  return resolveAppearance(settings, light).background;
}

/**
 * Whether it is safe to silently reload into a pending over-the-air update right now.
 * Defers whenever a live voice call, dictation, in-flight chat send/upload, interactive shell,
 * unsent terminal editor draft, or non-restorable screen (Remote Screen, Web Preview, forms,
 * Settings, scanner, modals) is active.
 */
export function isSafeToAutoReload(): boolean {
  if (voiceActive(useVoiceStore.getState().phase)) return false;
  if (isDictationBusy() || isPhoneRecognitionActive()) return false;
  if (hasBusyChatHost()) return false;

  const terminal = useTerminalStore.getState();
  for (const draft of Object.values(terminal.textEditorDraftBySessionKey)) {
    if (draft.trim().length > 0) return false;
  }
  // Never kill a standalone interactive shell tab behind the user's back.
  for (const tab of terminal.tabs) {
    if (tab.kind === 'shell' && tab.state !== 'closed') return false;
  }

  if (!navigationRef.isReady()) return false;
  const route = navigationRef.getCurrentRoute();
  if (route === undefined || route.name === 'Sessions') return true;

  if (route.name === 'Terminal') {
    const params = route.params as { sessionKey?: unknown } | undefined;
    const sessionKey = typeof params?.sessionKey === 'string' ? params.sessionKey : terminal.selectedSessionKey;
    if (sessionKey === null) return false;
    const tab = terminal.tabs.find((entry) => entry.sessionKey === sessionKey);
    if (tab === undefined || tab.kind !== 'attach' || !tab.ghostexSessionId) return false;
    // Chat view drafts and transcripts live on disk and restore cleanly; raw terminal view waits.
    return terminal.chatModeArmed(sessionKey);
  }

  return false;
}

function buildSnapshot(): ReloadRestoreSnapshot | null {
  if (!navigationRef.isReady()) return null;
  const route = navigationRef.getCurrentRoute();
  if (route === undefined || route.name !== 'Terminal') return null;
  const params = route.params as { sessionKey?: unknown; machineId?: unknown; title?: unknown } | undefined;
  const terminal = useTerminalStore.getState();
  const sessionKey = typeof params?.sessionKey === 'string' ? params.sessionKey : terminal.selectedSessionKey;
  if (sessionKey === null) return null;
  const tab = terminal.tabs.find((entry) => entry.sessionKey === sessionKey);
  if (tab === undefined || tab.kind !== 'attach' || !tab.ghostexSessionId) return null;
  if (!terminal.chatModeArmed(sessionKey)) return null;
  const machineId = typeof params?.machineId === 'string' ? params.machineId : tab.machineId;
  const title = typeof params?.title === 'string' && params.title.length > 0 ? params.title : tab.title;
  const scrollOffset = activeTranscriptOffsets.get(sessionKey) ?? 0;
  return {
    savedAt: Date.now(),
    route: 'Terminal',
    machineId,
    sessionKey,
    sessionId: tab.ghostexSessionId,
    ...(tab.ghostexProjectId ? { projectId: tab.ghostexProjectId } : {}),
    ...(title ? { title } : {}),
    scrollOffset,
  };
}

/** Persists the open chat and scroll spot briefly before `Updates.reloadAsync()`. Never throws. */
export async function saveReloadRestoreSnapshot(): Promise<void> {
  const snapshot = buildSnapshot();
  if (snapshot === null) {
    await AsyncStorage.removeItem(RELOAD_RESTORE_STORAGE_KEY).catch(() => undefined);
    return;
  }
  const write = AsyncStorage.setItem(RELOAD_RESTORE_STORAGE_KEY, JSON.stringify(snapshot)).catch(() => undefined);
  await Promise.race([
    write,
    new Promise<void>((resolve) => {
      setTimeout(resolve, SAVE_TIMEOUT_MS);
    }),
  ]);
}

function parseSnapshot(raw: string | null): ReloadRestoreSnapshot | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ReloadRestoreSnapshot> | null;
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      parsed.route !== 'Terminal' ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.machineId !== 'string' ||
      typeof parsed.sessionKey !== 'string' ||
      typeof parsed.sessionId !== 'string'
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > RESTORE_TTL_MS || parsed.savedAt > Date.now() + 5_000) return null;
    return {
      savedAt: parsed.savedAt,
      route: 'Terminal',
      machineId: parsed.machineId,
      sessionKey: parsed.sessionKey,
      sessionId: parsed.sessionId,
      ...(typeof parsed.projectId === 'string' && parsed.projectId.length > 0 ? { projectId: parsed.projectId } : {}),
      ...(typeof parsed.title === 'string' && parsed.title.length > 0 ? { title: parsed.title } : {}),
      scrollOffset: typeof parsed.scrollOffset === 'number' && parsed.scrollOffset >= 0 ? parsed.scrollOffset : 0,
    };
  } catch {
    return null;
  }
}

let restoredOnce = false;

/**
 * Restores the open chat and scroll spot saved right before an OTA reload.
 * Consumes the snapshot immediately so a crash or subsequent launch never loops.
 */
export async function restoreAfterReload(): Promise<void> {
  if (restoredOnce) return;
  restoredOnce = true;
  let raw: string | null = null;
  try {
    raw = await readStartupKey(RELOAD_RESTORE_STORAGE_KEY);
    if (raw !== null) void AsyncStorage.removeItem(RELOAD_RESTORE_STORAGE_KEY).catch(() => undefined);
  } catch {
    return;
  }
  const snapshot = parseSnapshot(raw);
  if (snapshot === null) return;
  // A notification tap or user navigation while hydrating wins over reload restore.
  if (personNavigations() > 0 || !navigationRef.isReady()) return;

  const machine = useMachinesStore.getState().machines.find((entry) => entry.id === snapshot.machineId);
  if (machine === undefined || machine.disabled === true) return;

  if (snapshot.scrollOffset > 0) {
    pendingRestoreScroll = {
      sessionKey: snapshot.sessionKey,
      offset: snapshot.scrollOffset,
      expiresAt: Date.now() + 15_000,
    };
  }

  const target = {
    id: machine.id,
    host: machine.host,
    username: machine.username,
    port: machine.port,
    transport: machine.transport === 'demo' ? undefined : machine.transport,
  };
  useTerminalStore.getState().openChatTab(target, {
    sessionId: snapshot.sessionId,
    projectId: snapshot.projectId,
    title: snapshot.title,
  });
  navigationRef.navigate('Terminal', {
    sessionKey: snapshot.sessionKey,
    machineId: snapshot.machineId,
    ...(snapshot.title !== undefined ? { title: snapshot.title } : {}),
  });
  logAppEvent(`OTA: restored open chat ${snapshot.sessionKey} after reload`);
}
