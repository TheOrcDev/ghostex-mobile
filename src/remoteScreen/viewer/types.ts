/**
 * Shared types, constants, and pure helpers for the split `RemoteScreenScreen` modules.
 */

import type { ReactNode } from 'react';
import { RemoteScreenCopy } from '../../copy';
import { t } from '../../i18n';
import type { Appearance } from '../../theme/useAppearance';
import type { RemoteScreenDisplay, RemoteScreenDisplays, RemoteScreenProblem, RemoteScreenStart } from '../api';
import { mayAskScreenRecordingAgain } from '../awayModel';
import type { RemoteClipboardBridge } from '../ClipboardSheet';
import type { KeyChordController, KeyChordSnapshot } from '../keyboard/KeyChordController';
import { XK, charKeysym } from '../keyboard/keysyms';
import type { MicShortcut, UseRemoteScreenMicResult } from '../mic';
import type { ReconnectOverlayMode } from '../security';
import { RemoteScreenSecurityCopy } from '../securityCopy';
import type { PictureFrame, RemoteScreenLayoutMetrics } from '../ui';
import type { ViewerBarTab } from '../ViewerChrome';
import type { HeaderStatusOverride } from '../viewerSessionLogic';
import type { VoiceDockController } from '../voice';
import type { ViewerControl } from './useViewerControl';
import type { ViewerCore } from './useViewerCore';
import type { ViewerSession } from './useViewerSession';
import type { ViewerSourceSwitch } from './useSourceSwitch';
import type { ViewerWebViewBridge } from './useViewerWebViewBridge';

export type ViewerRenderContext = {
  core: ViewerCore;
  session: ViewerSession;
  sourceSwitch: ViewerSourceSwitch;
  bridge: ViewerWebViewBridge;
  control: ViewerControl;
  appearance: Appearance;
  layout: RemoteScreenLayoutMetrics;
  desktopAspect: number;
  activePictureFrame: PictureFrame;
  showV2Chrome: boolean;
  openingPhase: 'live' | 'opening' | 'failed';
  isOpeningOrFailed: boolean;
  isWaitingScreenAccess: boolean;
  /** The computer shows its screen but takes no clicks or keys now (`core.cannotControl`). */
  cannotControl: boolean;
  isStaleLive: boolean;
  effectiveLiveFps: number | null;
  selectedDisplayLabel: string;
  activeTab: ViewerBarTab | null;
  showHints: boolean;
  showFreefallStrip: boolean;
  showLandscapeMicRail: boolean;
  transfersActive: boolean;
  securityOverlayMode: ReconnectOverlayMode | null;
  headerStatusOverride: HeaderStatusOverride | null;
  frontWindow: { appName: string; windowTitle: string };
  card: { title: string; body: string; retry: boolean; retryLabel: string | null; fixSteps: string };
  mic: UseRemoteScreenMicResult;
  micShortcuts: readonly MicShortcut[];
  saveMicShortcuts: (next: MicShortcut[]) => void;
  voiceDock: VoiceDockController;
  keyController: KeyChordController;
  keySnapshot: KeyChordSnapshot;
  /** Shared lower keyboard dock height (keeps strip, slim trackpad, and picture pinned on Keys/ABC switch). */
  keyboardDockHeight: number;
  clipboardBridge: RemoteClipboardBridge;
  renderMicTab: () => ReactNode;
  freefallStripNode: ReactNode;
  deckRibbonNode: ReactNode;
  copyFixSteps: (text: string) => void;
  onBackground: () => void;
  /** Back to `active` (after the background, Control Center, a call screen or a permission prompt). */
  onForeground: () => void;
  /** The computer said after this session that it will ask again (awayModel.ts `asksAgainFromEntry`). */
  asksAgainNextTime: boolean;
  /** Why the screen that was open ended by itself, once the computer said. */
  stopProblem: RemoteScreenProblem | null;
};

export type ViewerState = { kind: 'starting' } | RemoteScreenStart;
export type BridgeMode = 'pending' | 'v2' | 'legacy';
export type ActiveSheet =
  | 'none'
  | 'controls'
  | 'actions'
  | 'settings'
  | 'gestureGuide'
  | 'screenshot'
  | 'displays'
  | 'files'
  | 'clipboard'
  | 'micShortcuts';

export type SourceSwitchState =
  | { kind: 'opening'; label: string; timedOut: boolean; failed?: boolean }
  | { kind: 'closed' }
  | { kind: 'protected' }
  | null;

export type PendingScopeUpgrade = {
  display: RemoteScreenDisplay;
  label: string;
};

export const STATUS_POLL_MS = 3_000;
export const DELAY_POLL_MS = 3_000;
export const RELEASE_NOTICE_MS = 2_000;
export const SOURCE_SWITCH_TIMEOUT_MS = 8_000;
export const OPENING_TIMEOUT_MS = 20_000;
export const INPUT_REFUSED_NOTICE_MS = 4_000;

export const NO_DISPLAYS: RemoteScreenDisplays = { selected: null, available: [] };

/** Resolves a human key badge label (from `MicShortcut.keys`) into an X keysym. */
export function micShortcutKeyToKeysym(label: string): number | null {
  switch (label.trim()) {
    case 'fn':
    case 'Fn':
    case 'Globe':
    case '🌐':
      return XK.Fn;
    case '⌃':
    case 'Ctrl':
      return XK.ControlL;
    case 'Right ⌃':
    case 'Right Ctrl':
      return XK.ControlR;
    case '⌥':
    case 'Alt':
      return XK.AltL;
    case 'Right ⌥':
    case 'Right Alt':
      return XK.AltR;
    case '⌘':
    case 'Win':
    case 'Super':
      return XK.SuperL;
    case 'Right ⌘':
    case 'Right Win':
    case 'Right Super':
      return XK.SuperR;
    case '⇧':
    case 'Shift':
      return XK.ShiftL;
    case 'Right ⇧':
    case 'Right Shift':
      return XK.ShiftR;
    case 'Space':
      return XK.Space;
    case 'Esc':
      return XK.Escape;
    case 'Tab':
      return XK.Tab;
    case 'Return':
    case 'Enter':
      return XK.Return;
    case 'Del':
      return XK.Delete;
    case 'Backspace':
      return XK.BackSpace;
    case '←':
      return XK.Left;
    case '→':
      return XK.Right;
    case '↑':
      return XK.Up;
    case '↓':
      return XK.Down;
    default: {
      // F1..F20 (a voice app's shortcut the computer reported); X keysyms F1..F35 are contiguous.
      const fn = /^F([1-9]|1[0-9]|20)$/.exec(label.trim());
      if (fn !== null) return XK.F1 + Number(fn[1]) - 1;
      const trimmed = label.trim();
      if ([...trimmed].length === 1) {
        const cp = trimmed.toLowerCase().codePointAt(0);
        return cp !== undefined ? charKeysym(cp) : null;
      }
      return null;
    }
  }
}

/**
 * Resolves every key in a Voice shortcut to its X keysym, or returns `null` when empty or any key
 * is unknown so partial chords are never sent to the remote computer.
 */
export function resolveMicShortcutKeysyms(keys: readonly string[]): number[] | null {
  if (keys.length === 0) return null;
  const syms: number[] = [];
  for (const key of keys) {
    const sym = micShortcutKeyToKeysym(key);
    if (sym === null) return null;
    syms.push(sym);
  }
  return syms;
}

export function stateCard(
  state: ViewerState,
  name: string,
  openingTimedOut: boolean,
  macosVersion: string | null = null,
): { title: string; body: string; retry: boolean; retryLabel: string | null; fixSteps: string } {
  const computer = name.trim() || RemoteScreenCopy.computerFallbackTitle;
  if (openingTimedOut && state.kind !== 'failed') {
    return {
      title: RemoteScreenCopy.failedTitle(computer),
      body: RemoteScreenSecurityCopy.openingTimeoutBody(computer, mayAskScreenRecordingAgain(macosVersion)),
      retry: true,
      retryLabel: null,
      fixSteps: '',
    };
  }
  if (state.kind === 'failed' && state.code === 'remoteScreenDeclined') {
    return {
      title: RemoteScreenCopy.declinedTitle,
      body: RemoteScreenCopy.declinedBody(name),
      retry: true,
      retryLabel: RemoteScreenCopy.askAgain,
      fixSteps: '',
    };
  }
  if (state.kind === 'failed' && state.code === 'remoteScreenApprovalTimeout') {
    return {
      title: RemoteScreenCopy.timeoutTitle(name),
      body: RemoteScreenCopy.timeoutBody,
      retry: true,
      retryLabel: RemoteScreenCopy.askAgain,
      fixSteps: '',
    };
  }
  if (state.kind === 'failed' && state.problem !== null) {
    return {
      title: t(state.problem.title),
      body: t(state.problem.steps),
      retry: true,
      retryLabel: null,
      fixSteps: state.problem.fixSteps,
    };
  }
  if (state.kind === 'failed') {
    return {
      title: RemoteScreenCopy.failedTitle(name),
      body: RemoteScreenCopy.failedBody(state.code, state.message, name),
      retry: true,
      retryLabel: null,
      fixSteps: '',
    };
  }
  return { title: '', body: '', retry: false, retryLabel: null, fixSteps: '' };
}
