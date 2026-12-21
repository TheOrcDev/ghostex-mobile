/**
 * Safe automatic reload guards, themed reload screen color, and one-shot UI state restoration
 * across over-the-air JavaScript reloads (`Updates.reloadAsync`).
 *
 * CDXC:Updates 2026-12-21 DECISION (Q2154 `return-after-break`, Q2155 `urgent-flag` + `state-restore` + `safe-guards`):
 * Routine over-the-air updates no longer show the Sessions header Update pill. Instead, once a
 * downloaded bundle is pending and the user returns after 30+ minutes in the background, Ghostex
 * applies it quietly with a themed fade and restores their open chat and scroll position — skipping
 * whenever a voice call, dictation, streaming chat, open Live page or sheet, dirty form, Remote
 * Screen, Web Preview, upload, raw terminal, shell tab, or unsent terminal draft could be interrupted.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useId } from 'react';
import { Appearance as NativeAppearance } from 'react-native';

import { logAppEvent } from '../app/appLog';
import { navigationRef, personNavigations } from '../app/deepLinks';
import { readStartupKey } from '../app/startupStorage';
import { hasPendingReplyDraftSave } from '../chat/native/cards/replyDrafts';
import { busyChatHostReason, flushOpenChatDrafts } from '../chat/rust/host';
import { machineTargetFor } from '../screens/terminal-screen/session-lookups';
import { useMachinesStore } from '../machines/store';
import { useSettingsStore } from '../settings/store';
import { useTerminalStore } from '../terminal/sessions';
import { appearanceIsLight } from '../theme/sidebarAppearance';
import { resolveAppearance } from '../theme/useAppearance';
import { useVoiceStore, voiceActive } from '../voice/conversation';
import { isDictationBusy } from '../voice/dictation';
import { isPhoneRecognitionActive } from '../voice/phoneDictation';
import {
  noteAutoReloadEdit,
  saveWithStrictTimeout,
  terminalDraftsBlockReason,
  type SaveOutcome,
} from './autoApplyGuard';

export const RELOAD_RESTORE_STORAGE_KEY = 'updates.reloadRestore.v1';

/** Ignore any snapshot older than 60s so an unrelated later launch never jumps to an old screen. */
const RESTORE_TTL_MS = 60_000;
/** Cap the pre-reload AsyncStorage write so a slow disk never hangs `reloadAsync`. */
const SAVE_TIMEOUT_MS = 500;

type ReloadRestoreSnapshot = {
  savedAt: number;
  route: 'Terminal';
  machineId: string;
  sessionKey: string;
  sessionId: string;
  projectId?: string;
  title?: string;
  scrollOffset: number;
  /** Visible transcript row key nearest the viewport middle, for pixel-exact restore across FlatList measurement. */
  anchorKey?: string;
  /** That anchor row's top edge minus the transcript viewport's top edge (dp). */
  anchorTop?: number;
};

export type PendingRestoreScroll = {
  offset: number;
  anchorKey?: string;
  anchorTop?: number;
};

/** Active surfaces (open Live page sheets, bottom sheets, form modals) that block auto-reload. */
const autoReloadHolds = new Map<string, string>();

/** Blocks automatic OTA reload until the returned release function is called. */
export function holdAutoReload(token: string, reason: string): () => void {
  noteAutoReloadEdit();
  autoReloadHolds.set(token, reason);
  return () => {
    autoReloadHolds.delete(token);
  };
}

/** React hook that blocks automatic OTA reload for as long as `active` is true. */
export function useHoldAutoReload(active: boolean, reason: string): void {
  const token = useId();
  useEffect(() => {
    if (!active) return undefined;
    return holdAutoReload(token, reason);
  }, [active, reason, token]);
}

/** Live scroll offset of the currently visible main chat transcript, keyed by sessionKey. */
const activeTranscriptOffsets = new Map<string, number>();
/** Visible middle-row anchor of the currently visible main chat transcript, keyed by sessionKey. */
const activeTranscriptAnchors = new Map<string, { key: string; topFromList: number }>();
/** One-shot scroll target restored by `Transcript.tsx` right after an OTA reload. */
let pendingRestoreScroll: (PendingRestoreScroll & { sessionKey: string; expiresAt: number }) | null = null;

/** Records the current main transcript scroll offset for `sessionKey` (0 = bottom). */
export function noteActiveTranscriptOffset(sessionKey: string, offset: number): void {
  if (!Number.isFinite(offset) || offset < 0) return;
  activeTranscriptOffsets.set(sessionKey, offset);
}

/** Records the visible middle row and its top offset relative to the transcript viewport. */
export function noteActiveTranscriptAnchor(
  sessionKey: string,
  anchor: { key: string; topFromList: number } | null,
): void {
  if (anchor === null || !Number.isFinite(anchor.topFromList)) {
    activeTranscriptAnchors.delete(sessionKey);
    return;
  }
  activeTranscriptAnchors.set(sessionKey, anchor);
}

/** Clears the tracked offset and row anchor when a transcript unmounts. */
export function clearActiveTranscriptOffset(sessionKey: string): void {
  activeTranscriptOffsets.delete(sessionKey);
  activeTranscriptAnchors.delete(sessionKey);
}

/**
 * Returns and consumes the saved scroll target for `sessionKey` right after an OTA reload,
 * or null when there is none (or it expired).
 */
export function takePendingRestoreScroll(sessionKey: string): PendingRestoreScroll | null {
  if (pendingRestoreScroll === null) return null;
  if (Date.now() > pendingRestoreScroll.expiresAt) {
    pendingRestoreScroll = null;
    return null;
  }
  if (pendingRestoreScroll.sessionKey !== sessionKey) return null;
  const { offset, anchorKey, anchorTop } = pendingRestoreScroll;
  pendingRestoreScroll = null;
  return {
    offset,
    ...(anchorKey !== undefined && anchorTop !== undefined ? { anchorKey, anchorTop } : {}),
  };
}

/** The active theme's solid background color for `Updates.reloadAsync({ reloadScreenOptions })`. */
export function reloadThemeBackgroundColor(): string {
  const settings = useSettingsStore.getState().settings;
  const systemIsLight = NativeAppearance.getColorScheme() === 'light';
  const light = appearanceIsLight(settings.sidebarTheme, systemIsLight);
  return resolveAppearance(settings, light).background;
}

/**
 * Returns the reason an automatic OTA reload must be deferred right now, or `null` when safe.
 * Blocks whenever a live voice call, dictation, open Live page or sheet, streaming/working chat,
 * dirty inline form, in-flight send/upload, interactive shell, unsent terminal editor draft, raw
 * terminal view, or non-restorable screen (Remote Screen, Web Preview, forms, Settings) is active.
 */
export function autoReloadBlockReason(): string | null {
  if (autoReloadHolds.size > 0) {
    const first = autoReloadHolds.values().next().value;
    return first ?? 'open-overlay';
  }
  if (voiceActive(useVoiceStore.getState().phase)) return 'voice-call';
  if (isDictationBusy() || isPhoneRecognitionActive()) return 'dictation';
  if (hasPendingReplyDraftSave()) return 'reply-draft-saving';

  const chatReason = busyChatHostReason();
  if (chatReason !== null) return chatReason;

  const terminal = useTerminalStore.getState();
  const terminalDraftReason = terminalDraftsBlockReason(terminal.textEditorDraftBySessionKey);
  if (terminalDraftReason !== null) return terminalDraftReason;
  // Never kill a standalone interactive shell tab behind the user's back.
  for (const tab of terminal.tabs) {
    if (tab.kind === 'shell' && tab.state !== 'closed') return 'shell-tab';
  }

  if (!navigationRef.isReady()) return 'navigation-unready';
  const route = navigationRef.getCurrentRoute();
  if (route === undefined || route.name === 'Sessions') return null;

  if (route.name === 'Terminal') {
    const params = route.params as { sessionKey?: unknown } | undefined;
    const sessionKey = typeof params?.sessionKey === 'string' ? params.sessionKey : terminal.selectedSessionKey;
    if (sessionKey === null) return 'terminal-unknown-tab';
    const tab = terminal.tabs.find((entry) => entry.sessionKey === sessionKey);
    if (tab === undefined || tab.kind !== 'attach' || !tab.ghostexSessionId) return 'terminal-non-chat';
    // Chat view drafts and transcripts live on disk and restore cleanly; raw terminal view waits.
    return terminal.chatModeArmed(sessionKey) ? null : 'raw-terminal';
  }

  return `route:${route.name}`;
}

/** Whether it is safe to silently reload into a pending over-the-air update right now. */
export function isSafeToAutoReload(): boolean {
  return autoReloadBlockReason() === null;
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
  const anchor = scrollOffset > 0 ? activeTranscriptAnchors.get(sessionKey) : undefined;
  return {
    savedAt: Date.now(),
    route: 'Terminal',
    machineId,
    sessionKey,
    sessionId: tab.ghostexSessionId,
    ...(tab.ghostexProjectId ? { projectId: tab.ghostexProjectId } : {}),
    ...(title ? { title } : {}),
    scrollOffset,
    ...(anchor !== undefined ? { anchorKey: anchor.key, anchorTop: anchor.topFromList } : {}),
  };
}

/**
 * Flushes open chat drafts and persists the open chat + scroll spot before `Updates.reloadAsync()`.
 * Strictly reports `{ ok: false, reason: 'timeout' | 'error' }` if any draft flush, snapshot write,
 * or deadline fails — callers on the automatic reload path must defer whenever `!result.ok`.
 */
export function saveReloadRestoreSnapshot(): Promise<SaveOutcome> {
  const snapshot = buildSnapshot();
  return saveWithStrictTimeout(async () => {
    await flushOpenChatDrafts();
    if (snapshot === null) {
      await AsyncStorage.removeItem(RELOAD_RESTORE_STORAGE_KEY);
    } else {
      await AsyncStorage.setItem(RELOAD_RESTORE_STORAGE_KEY, JSON.stringify(snapshot));
    }
  }, SAVE_TIMEOUT_MS);
}

/** Removes any pending restore snapshot (used when a late edit cancels an automatic reload). */
export async function clearReloadRestoreSnapshot(): Promise<void> {
  await AsyncStorage.removeItem(RELOAD_RESTORE_STORAGE_KEY).catch(() => undefined);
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
      ...(typeof parsed.anchorKey === 'string' &&
      parsed.anchorKey.length > 0 &&
      typeof parsed.anchorTop === 'number' &&
      Number.isFinite(parsed.anchorTop)
        ? { anchorKey: parsed.anchorKey, anchorTop: parsed.anchorTop }
        : {}),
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
  const target = machineTargetFor(snapshot.machineId);
  if (target === null) return;

  if (snapshot.scrollOffset > 0) {
    pendingRestoreScroll = {
      sessionKey: snapshot.sessionKey,
      offset: snapshot.scrollOffset,
      ...(snapshot.anchorKey !== undefined && snapshot.anchorTop !== undefined
        ? { anchorKey: snapshot.anchorKey, anchorTop: snapshot.anchorTop }
        : {}),
      expiresAt: Date.now() + 15_000,
    };
  }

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
  logAppEvent(`OTA: restored open chat ${snapshot.sessionKey} (scroll=${Math.round(snapshot.scrollOffset)}) after reload`);
}
