/**
 * Explicit two-way Clipboard sheet (`Send` phone -> computer,
 * `Copy` computer -> phone) with full plain-text preview before transfer and a text-free receipt.
 * Security & privacy invariants:
 * - Gated on the computer's `remoteScreenClipboard` setting (off by
 *   default) and blocked while the computer is locked.
 * - Never logs clipboard text anywhere.
 * - Receipts never repeat the transferred text.
 * - Uses additive `window.voxlHost` messages (`clipboardSet`, `clipboardGet`, `keys`) so older
 *   computers keep working and time out cleanly into "Couldn't send it".
 */

import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import { GhostexStrokeWidth } from '../theme/palette';
import type { Appearance } from '../theme/useAppearance';
import {
  DeckButton,
  KeyBadgeRow,
  REMOTE_SCREEN_COLORS,
  RemoteScreenIcon,
  SectionLabel,
  SegmentedControl,
  ViewerSheet,
  useRemoteScreenAppearance,
  viewerFg74,
  type SegmentedOption,
} from './ui';

/** X11 keysyms matching `apps/desktop/src/app/window/remote_screen/screen_keys.rs`. */
const XK_CONTROL_L = 0xffe3;
const XK_SUPER_L = 0xffeb;
const XK_LOWER_V = 0x0076;
const DEFAULT_SEND_TIMEOUT_MS = 5_000;

export type RemoteClipboardDirection = 'send' | 'copy';

export type PhoneClipboardState =
  | { kind: 'loading' }
  | { kind: 'empty' }
  /** iOS: there is text, not read yet, because reading it makes iOS ask. */
  | { kind: 'unread' }
  /** iOS: there is text, but the person said no to reading it. */
  | { kind: 'denied' }
  | { kind: 'nonText' }
  | { kind: 'text'; text: string };

export type RemoteComputerClipboard =
  | { kind: 'loading' }
  | { kind: 'empty' }
  | { kind: 'image' }
  | { kind: 'error' }
  | { kind: 'text'; text: string };

export type RemoteClipboardSendFailureReason =
  | 'disconnected'
  | 'readOnly'
  | 'clipboardOff'
  | 'inputPaused'
  | 'timeout'
  | 'failed';

export type RemoteClipboardSendResult = { ok: true } | { ok: false; reason?: RemoteClipboardSendFailureReason };

export type ClipboardSendFailureView = {
  icon: 'clipboard-off' | 'eye' | 'alert-circle';
  tone: 'muted' | 'warning' | 'danger';
  title: string;
  body: string;
  canRetry: boolean;
};

/** Maps a `clipboardSet` refusal reason into plain user-facing wording and retry affordance. */
export function resolveClipboardSendFailure(
  reason: RemoteClipboardSendFailureReason | null | undefined,
  computerName: string,
): ClipboardSendFailureView {
  switch (reason) {
    case 'clipboardOff':
      return {
        icon: 'clipboard-off',
        tone: 'muted',
        title: RemoteScreenCopy.clipboardOffTitle(computerName),
        body: RemoteScreenCopy.clipboardOffBody,
        canRetry: false,
      };
    case 'readOnly':
      return {
        icon: 'eye',
        tone: 'muted',
        title: RemoteScreenCopy.cannotControl.title(computerName),
        body: RemoteScreenCopy.cannotControl.body(computerName),
        canRetry: false,
      };
    case 'inputPaused':
      return {
        icon: 'alert-circle',
        tone: 'warning',
        title: RemoteScreenCopy.clipboardSendFailedTitle,
        body: RemoteScreenCopy.clipboardSendStaleBody(computerName),
        canRetry: true,
      };
    case 'disconnected':
      return {
        icon: 'alert-circle',
        tone: 'danger',
        title: RemoteScreenCopy.clipboardSendFailedTitle,
        body: RemoteScreenCopy.clipboardSendDisconnectedBody(computerName),
        canRetry: true,
      };
    default:
      return {
        icon: 'alert-circle',
        tone: 'danger',
        title: RemoteScreenCopy.clipboardSendFailedTitle,
        body: RemoteScreenCopy.clipboardSendFailedBody(computerName),
        canRetry: true,
      };
  }
}

/**
 * Additive `window.voxlHost` bridge messages for Clipboard (listed in report for
 * `voxl/web/src/client/host.ts` integration; `keys` already exists in v13.10.0).
 */
export type VoxlClipboardHostCommand =
  | { t: 'clipboardSet'; id: string; text: string }
  | { t: 'clipboardGet'; id: string }
  | { t: 'keys'; keys: number[] };

export type RemoteClipboardBridge = {
  /** Sends plain text to the computer's clipboard; resolves `{ ok: false }` on disconnect/timeout. */
  sendText: (text: string) => Promise<RemoteClipboardSendResult>;
  /** Requests the computer's latest clipboard text on demand (optional when pushed reactively). */
  readComputerClipboard?: () => Promise<RemoteComputerClipboard>;
  /** Presses and releases keysyms on the computer (used for `Paste there now`). */
  sendKeys: (keys: readonly number[]) => void;
};

export type PhoneClipboardProvider = {
  hasStringAsync: () => Promise<boolean>;
  getStringAsync: () => Promise<string>;
  hasUrlAsync?: () => Promise<boolean>;
  getUrlAsync?: () => Promise<string | null>;
  hasImageAsync: () => Promise<boolean>;
  setStringAsync: (text: string) => Promise<boolean>;
};

const defaultClipboardProvider: PhoneClipboardProvider = {
  hasStringAsync: () => Clipboard.hasStringAsync(),
  getStringAsync: () => Clipboard.getStringAsync(),
  hasUrlAsync: Platform.OS === 'ios' ? () => Clipboard.hasUrlAsync() : undefined,
  getUrlAsync: Platform.OS === 'ios' ? () => Clipboard.getUrlAsync() : undefined,
  hasImageAsync: () => Clipboard.hasImageAsync(),
  setStringAsync: (text) => Clipboard.setStringAsync(text),
};

export type PasteShortcut = {
  keysyms: readonly [number, number];
  badges: readonly [string, string];
};

/** Returns `⌘ V` on macOS and `Ctrl V` on Windows/Linux. */
export function pasteShortcutForOs(os: string | undefined): PasteShortcut {
  if (os?.toLowerCase() === 'macos') {
    return { keysyms: [XK_SUPER_L, XK_LOWER_V], badges: ['⌘', 'V'] };
  }
  return { keysyms: [XK_CONTROL_L, XK_LOWER_V], badges: ['Ctrl', 'V'] };
}

/** Counts Unicode scalar characters (handles surrogate pairs like emoji as 1 character). */
export function clipboardCharacterCount(text: string): number {
  return [...text].length;
}

export type ClipboardGateState = 'locked' | 'off' | 'ready';

export function resolveClipboardGate({
  clipboardEnabled,
  locked,
}: {
  clipboardEnabled: boolean;
  locked: boolean;
}): ClipboardGateState {
  if (locked) return 'locked';
  if (!clipboardEnabled) return 'off';
  return 'ready';
}

/**
 * Reads the phone's clipboard without logging its contents.
 * Checks `hasStringAsync` first (no iOS 16 paste banner when empty/image-only), falls back to URL
 * on iOS, and detects copied images so the sheet shows "Only text can be sent".
 */
export async function readPhoneClipboard(
  provider: PhoneClipboardProvider = defaultClipboardProvider,
): Promise<PhoneClipboardState> {
  try {
    const hasString = await provider.hasStringAsync();
    if (hasString) {
      const text = await provider.getStringAsync();
      if (text.length > 0) return { kind: 'text', text };
      // On iOS 16+, declining "Allow Paste" yields "". Distinguish image-only pasteboards cleanly.
      const hasImage = await provider.hasImageAsync();
      return hasImage ? { kind: 'nonText' } : { kind: 'empty' };
    }
    if (provider.hasUrlAsync !== undefined && provider.getUrlAsync !== undefined) {
      const hasUrl = await provider.hasUrlAsync();
      if (hasUrl) {
        const url = await provider.getUrlAsync();
        if (url !== null && url.length > 0) return { kind: 'text', text: url };
        return { kind: 'empty' };
      }
    }
    const hasImage = await provider.hasImageAsync();
    if (hasImage) return { kind: 'nonText' };
    return { kind: 'empty' };
  } catch {
    return { kind: 'empty' };
  }
}

/** Whether the phone has text to send, without reading it (reading makes iOS ask). */
export async function phoneClipboardHasText(
  provider: PhoneClipboardProvider = defaultClipboardProvider,
): Promise<boolean> {
  try {
    return (await provider.hasStringAsync()) || (await provider.hasUrlAsync?.()) === true;
  } catch {
    return false;
  }
}

/**
 * Adapter helper: wraps a generic `postCommand` function (`window.voxlHost`) and
 * incoming host events into a [`RemoteClipboardBridge`] with timeout handling and reactive cache.
 */
export function createVoxlClipboardBridge({
  postCommand,
  timeoutMs = DEFAULT_SEND_TIMEOUT_MS,
  onRemoteChange,
}: {
  postCommand: (command: VoxlClipboardHostCommand) => void;
  timeoutMs?: number;
  onRemoteChange?: (clipboard: RemoteComputerClipboard) => void;
}): {
  bridge: RemoteClipboardBridge;
  handleHostEvent: (event: unknown) => boolean;
  getCachedRemote: () => RemoteComputerClipboard;
  dispose: () => void;
} {
  let seq = 0;
  let cached: RemoteComputerClipboard = { kind: 'empty' };
  const pendingSends = new Map<
    string,
    { resolve: (result: RemoteClipboardSendResult) => void; timer: ReturnType<typeof setTimeout> }
  >();
  const pendingReads = new Map<
    string,
    { resolve: (clip: RemoteComputerClipboard) => void; timer: ReturnType<typeof setTimeout> }
  >();

  const nextId = (prefix: string) => {
    seq += 1;
    return `${prefix}-${seq}`;
  };

  const toRemoteState = (text: string | null, hasImage: boolean): RemoteComputerClipboard => {
    if (typeof text === 'string' && text.length > 0) return { kind: 'text', text };
    if (hasImage) return { kind: 'image' };
    return { kind: 'empty' };
  };

  const handleHostEvent = (raw: unknown): boolean => {
    if (typeof raw !== 'object' || raw === null) return false;
    const msg = raw as Record<string, unknown>;
    if (msg.t === 'clipboardResult' && typeof msg.id === 'string') {
      const waiter = pendingSends.get(msg.id);
      if (waiter !== undefined) {
        clearTimeout(waiter.timer);
        pendingSends.delete(msg.id);
        const ok = msg.ok === true;
        const reason: RemoteClipboardSendFailureReason =
          msg.reason === 'disconnected' ||
          msg.reason === 'readOnly' ||
          msg.reason === 'clipboardOff' ||
          msg.reason === 'inputPaused' ||
          msg.reason === 'timeout'
            ? msg.reason
            : 'failed';
        waiter.resolve(ok ? { ok: true } : { ok: false, reason });
      }
      return true;
    }
    if (msg.t === 'clipboard') {
      const text = typeof msg.text === 'string' ? msg.text : null;
      const hasImage = msg.hasImage === true;
      cached = toRemoteState(text, hasImage);
      onRemoteChange?.(cached);
      if (typeof msg.id === 'string') {
        const waiter = pendingReads.get(msg.id);
        if (waiter !== undefined) {
          clearTimeout(waiter.timer);
          pendingReads.delete(msg.id);
          waiter.resolve(cached);
        }
      }
      return true;
    }
    return false;
  };

  const bridge: RemoteClipboardBridge = {
    sendText(text) {
      const id = nextId('cset');
      return new Promise<RemoteClipboardSendResult>((resolve) => {
        const timer = setTimeout(() => {
          pendingSends.delete(id);
          resolve({ ok: false, reason: 'timeout' });
        }, timeoutMs);
        pendingSends.set(id, { resolve, timer });
        try {
          postCommand({ t: 'clipboardSet', id, text });
        } catch {
          clearTimeout(timer);
          pendingSends.delete(id);
          resolve({ ok: false, reason: 'failed' });
        }
      });
    },
    readComputerClipboard() {
      const id = nextId('cget');
      return new Promise<RemoteComputerClipboard>((resolve) => {
        const timer = setTimeout(() => {
          pendingReads.delete(id);
          resolve(cached);
        }, timeoutMs);
        pendingReads.set(id, { resolve, timer });
        try {
          postCommand({ t: 'clipboardGet', id });
        } catch {
          clearTimeout(timer);
          pendingReads.delete(id);
          resolve({ kind: 'error' });
        }
      });
    },
    sendKeys(keys) {
      postCommand({ t: 'keys', keys: [...keys] });
    },
  };

  const dispose = () => {
    for (const waiter of pendingSends.values()) {
      clearTimeout(waiter.timer);
      waiter.resolve({ ok: false, reason: 'disconnected' });
    }
    pendingSends.clear();
    for (const waiter of pendingReads.values()) {
      clearTimeout(waiter.timer);
      waiter.resolve(cached);
    }
    pendingReads.clear();
  };

  return { bridge, handleHostEvent, getCachedRemote: () => cached, dispose };
}

export type ClipboardSheetProps = {
  visible: boolean;
  onClose: () => void;
  /** Back button returns to Controls; defaults to `onClose`. */
  onBack?: () => void;
  /** Computer display name (`machineDisplayLabel`), or empty string when unnamed. */
  computerName: string;
  /** Remote OS (`'macos' | 'windows' | 'linux' | ''`) from `hello.os`. */
  remoteOs?: string;
  /** `RemoteScreenStatus.clipboardEnabled` (`remoteScreenClipboard`, off by default). */
  clipboardEnabled: boolean;
  /** From `RemoteScreenStatus.locked`. */
  locked?: boolean;
  /** The computer takes no input from this phone now, clipboard text included. */
  cannotControl?: boolean;
  /** Latest computer clipboard pushed reactively by the viewer bridge. */
  computerClipboard?: RemoteComputerClipboard;
  bridge: RemoteClipboardBridge;
  /** Optional shortcut from "Only text can be sent" -> Files sheet. */
  onOpenFiles?: () => void;
  initialDirection?: RemoteClipboardDirection;
  /** Override for deterministic UI previews / tests. */
  clipboardProvider?: PhoneClipboardProvider;
  testID?: string;
};

type SendPhase = 'preview' | 'sending' | 'done' | 'failed';
type CopyPhase = 'preview' | 'done';

export default function ClipboardSheet({
  visible,
  onClose,
  onBack,
  computerName,
  remoteOs = 'macos',
  clipboardEnabled,
  locked = false,
  cannotControl = false,
  computerClipboard,
  bridge,
  onOpenFiles,
  initialDirection = 'send',
  clipboardProvider = defaultClipboardProvider,
  testID,
}: ClipboardSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg74 = viewerFg74(appearance);

  const [direction, setDirection] = useState<RemoteClipboardDirection>(initialDirection);
  const [phoneClip, setPhoneClip] = useState<PhoneClipboardState>({ kind: 'loading' });
  const [fetchedRemote, setFetchedRemote] = useState<RemoteComputerClipboard | null>(null);
  const [sendPhase, setSendPhase] = useState<SendPhase>('preview');
  const [sendFailureReason, setSendFailureReason] = useState<RemoteClipboardSendFailureReason | null>(null);
  const [copyPhase, setCopyPhase] = useState<CopyPhase>('preview');
  /** Stored for the receipt only; never stores the transferred text. */
  const [receiptCount, setReceiptCount] = useState(0);

  const readSeqRef = useRef(0);
  const remoteSeqRef = useRef(0);

  const gate = resolveClipboardGate({ clipboardEnabled, locked });
  const pasteShortcut = useMemo(() => pasteShortcutForOs(remoteOs), [remoteOs]);

  const refreshPhoneClipboard = useCallback(
    async (asked: boolean) => {
      const seq = ++readSeqRef.current;
      setPhoneClip({ kind: 'loading' });
      const hasText = Platform.OS === 'ios' && (await phoneClipboardHasText(clipboardProvider));
      const next: PhoneClipboardState =
        hasText && !asked ? { kind: 'unread' } : await readPhoneClipboard(clipboardProvider);
      if (seq !== readSeqRef.current) return;
      setPhoneClip(hasText && next.kind === 'empty' ? { kind: 'denied' } : next);
    },
    [clipboardProvider],
  );

  const refreshRemoteClipboard = useCallback(async () => {
    if (bridge.readComputerClipboard === undefined) return;
    const seq = ++remoteSeqRef.current;
    setFetchedRemote({ kind: 'loading' });
    try {
      const next = await bridge.readComputerClipboard();
      if (seq !== remoteSeqRef.current) return;
      setFetchedRemote(next);
    } catch {
      if (seq !== remoteSeqRef.current) return;
      setFetchedRemote({ kind: 'error' });
    }
  }, [bridge]);

  // Reset transient state when opened or closed.
  useEffect(() => {
    if (!visible) {
      setSendPhase('preview');
      setSendFailureReason(null);
      setCopyPhase('preview');
      setReceiptCount(0);
      setFetchedRemote(null);
      return;
    }
    setDirection(initialDirection);
    setSendPhase('preview');
    setSendFailureReason(null);
    setCopyPhase('preview');
  }, [visible, initialDirection]);

  // Whenever the sheet is open and ready (including auto-opening when clipboard turns on!), read the active side.
  useEffect(() => {
    if (!visible || gate !== 'ready') return;
    if (direction === 'send') {
      void refreshPhoneClipboard(false);
    } else {
      void refreshRemoteClipboard();
    }
  }, [visible, gate, direction, refreshPhoneClipboard, refreshRemoteClipboard]);

  // Text copied on the computer while the sheet is open is newer than what was read before it.
  useEffect(() => {
    setFetchedRemote(null);
  }, [computerClipboard]);

  // Prefer live pushed remote clipboard when available, else on-demand read result.
  const effectiveRemote: RemoteComputerClipboard =
    fetchedRemote !== null && fetchedRemote.kind !== 'empty'
      ? fetchedRemote
      : (computerClipboard ?? fetchedRemote ?? { kind: 'empty' });

  const handleSelectDirection = useCallback((next: RemoteClipboardDirection) => {
    setDirection(next);
    setSendPhase('preview');
    setSendFailureReason(null);
    setCopyPhase('preview');
  }, []);

  const handleSendToComputer = useCallback(async () => {
    if (phoneClip.kind !== 'text' || sendPhase === 'sending') return;
    const text = phoneClip.text;
    const count = clipboardCharacterCount(text);
    setSendFailureReason(null);
    setSendPhase('sending');
    try {
      const result = await bridge.sendText(text);
      if (result.ok) {
        setReceiptCount(count);
        setSendPhase('done');
      } else {
        setSendFailureReason(result.reason ?? 'failed');
        setSendPhase('failed');
      }
    } catch {
      setSendFailureReason('failed');
      setSendPhase('failed');
    }
  }, [phoneClip, sendPhase, bridge]);

  const handlePasteThereNow = useCallback(() => {
    bridge.sendKeys(pasteShortcut.keysyms);
    onClose();
  }, [bridge, pasteShortcut, onClose]);

  const handleCopyToPhone = useCallback(async () => {
    if (effectiveRemote.kind !== 'text') return;
    const count = clipboardCharacterCount(effectiveRemote.text);
    try {
      await clipboardProvider.setStringAsync(effectiveRemote.text);
      setReceiptCount(count);
      setCopyPhase('done');
    } catch {
      setFetchedRemote({ kind: 'error' });
    }
  }, [effectiveRemote, clipboardProvider]);

  const segmentOptions = useMemo<readonly SegmentedOption<RemoteClipboardDirection>[]>(
    () => [
      {
        key: 'send',
        label: RemoteScreenCopy.clipboardTabSend,
        icon: (color) => <DirectionIcons from="device-mobile" to="device-laptop" color={color} />,
      },
      {
        key: 'copy',
        label: RemoteScreenCopy.clipboardTabCopy,
        icon: (color) => <DirectionIcons from="device-laptop" to="device-mobile" color={color} />,
      },
    ],
    [],
  );

  const renderBody = () => {
    if (gate === 'locked') {
      return (
        <>
          <MiddleState
            icon="lock"
            iconColor={fg74}
            title={RemoteScreenCopy.clipboardLockedTitle(computerName)}
            body={RemoteScreenCopy.clipboardLockedBody}
            appearance={appearance}
          />
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (gate === 'off') {
      return (
        <>
          <MiddleState
            icon="clipboard-off"
            iconColor={fg74}
            title={RemoteScreenCopy.clipboardOffTitle(computerName)}
            body={RemoteScreenCopy.clipboardOffBody}
            appearance={appearance}
          />
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    return (
      <>
        <SegmentedControl
          options={segmentOptions}
          selected={direction}
          onSelect={handleSelectDirection}
          accessibilityLabel={RemoteScreenCopy.clipboardDirectionLabel}
          style={styles.segment}
        />
        {direction === 'send' ? renderSendTab() : renderCopyTab()}
      </>
    );
  };

  const renderSendTab = () => {
    if (sendPhase === 'done') {
      return (
        <>
          <MiddleState
            icon="circle-check"
            iconColor={REMOTE_SCREEN_COLORS.good}
            iconStrokeWidth={1.6}
            title={RemoteScreenCopy.clipboardSentTitle(computerName)}
            body={RemoteScreenCopy.clipboardReceiptDetail(receiptCount)}
            appearance={appearance}
          />
          <DeckButton
            testID="remote-clip-paste-now"
            label={RemoteScreenCopy.clipboardPasteNow}
            variant="primary"
            radius={12}
            trailing={<KeyBadgeRow keys={pasteShortcut.badges} />}
            onPress={handlePasteThereNow}
            style={styles.primaryAction}
          />
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (cannotControl) {
      return (
        <>
          <MiddleState
            icon="eye"
            iconColor={fg74}
            title={RemoteScreenCopy.cannotControl.title(computerName)}
            body={RemoteScreenCopy.cannotControl.body(computerName)}
            appearance={appearance}
          />
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (sendPhase === 'failed') {
      const failure = resolveClipboardSendFailure(sendFailureReason, computerName);
      const failureIconColor =
        failure.tone === 'warning' ? REMOTE_SCREEN_COLORS.slow : failure.tone === 'danger' ? appearance.danger : fg74;
      return (
        <>
          <MiddleState
            icon={failure.icon}
            iconColor={failureIconColor}
            title={failure.title}
            body={failure.body}
            appearance={appearance}
          />
          {failure.canRetry ? (
            <DeckButton
              testID="remote-clip-retry-send"
              label={RemoteScreenCopy.tryAgain}
              variant="primary"
              radius={12}
              onPress={() => void handleSendToComputer()}
              style={styles.primaryAction}
            />
          ) : null}
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (phoneClip.kind === 'loading') {
      return (
        <View style={styles.loadingState}>
          <ActivityIndicator size="small" color={fg74} />
        </View>
      );
    }

    if (phoneClip.kind === 'nonText') {
      return (
        <>
          <MiddleState
            icon="photo"
            iconColor={fg74}
            title={RemoteScreenCopy.clipboardNonTextTitle}
            body={RemoteScreenCopy.clipboardNonTextBody}
            appearance={appearance}
          />
          {onOpenFiles !== undefined ? (
            <DeckButton
              testID="remote-clip-open-files"
              label={RemoteScreenCopy.clipboardOpenFiles}
              variant="primary"
              radius={12}
              onPress={onOpenFiles}
              style={styles.primaryAction}
            />
          ) : null}
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (phoneClip.kind === 'unread' || phoneClip.kind === 'denied') {
      const denied = phoneClip.kind === 'denied';
      return (
        <>
          <MiddleState
            icon="clipboard"
            iconColor={fg74}
            title={denied ? RemoteScreenCopy.clipboardDeniedTitle : RemoteScreenCopy.clipboardUnreadTitle}
            body={denied ? RemoteScreenCopy.clipboardDeniedBody : RemoteScreenCopy.clipboardUnreadBody}
            appearance={appearance}
          />
          <DeckButton
            testID="remote-clip-show-text"
            label={denied ? RemoteScreenCopy.tryAgain : RemoteScreenCopy.clipboardShowText}
            variant="primary"
            radius={12}
            onPress={() => void refreshPhoneClipboard(true)}
          />
        </>
      );
    }

    if (phoneClip.kind === 'empty') {
      return (
        <>
          <MiddleState
            icon="clipboard"
            iconColor={fg74}
            title={RemoteScreenCopy.clipboardEmptyTitle}
            body={RemoteScreenCopy.clipboardEmptyBody}
            appearance={appearance}
          />
          <DeckButton
            testID="remote-clip-check-again"
            label={RemoteScreenCopy.clipboardCheckAgain}
            radius={12}
            onPress={() => void refreshPhoneClipboard(false)}
          />
        </>
      );
    }

    const count = clipboardCharacterCount(phoneClip.text);
    const sending = sendPhase === 'sending';

    return (
      <>
        <SectionLabel style={styles.sectionLabel}>{RemoteScreenCopy.clipboardOnThisPhone}</SectionLabel>
        <View style={styles.previewBox} testID="remote-clip-send-preview">
          <ScrollView nestedScrollEnabled bounces={false} style={styles.previewScroll}>
            <Text style={styles.previewText}>{phoneClip.text}</Text>
          </ScrollView>
        </View>
        <Text style={styles.caption}>{RemoteScreenCopy.clipboardSendCaption(count)}</Text>
        <DeckButton
          testID="remote-clip-send-btn"
          label={sending ? RemoteScreenCopy.clipboardSending : RemoteScreenCopy.clipboardSendButton(computerName)}
          variant="primary"
          radius={12}
          disabled={sending}
          onPress={() => void handleSendToComputer()}
        />
      </>
    );
  };

  const renderCopyTab = () => {
    if (copyPhase === 'done') {
      return (
        <>
          <MiddleState
            icon="circle-check"
            iconColor={REMOTE_SCREEN_COLORS.good}
            iconStrokeWidth={1.6}
            title={RemoteScreenCopy.clipboardCopiedTitle}
            body={RemoteScreenCopy.clipboardReceiptDetail(receiptCount)}
            appearance={appearance}
          />
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (effectiveRemote.kind === 'loading') {
      return (
        <View style={styles.loadingState}>
          <ActivityIndicator size="small" color={fg74} />
          <Text style={styles.loadingText}>{RemoteScreenCopy.clipboardChecking(computerName)}</Text>
        </View>
      );
    }

    if (effectiveRemote.kind === 'error') {
      return (
        <>
          <MiddleState
            icon="alert-circle"
            iconColor={appearance.danger}
            title={RemoteScreenCopy.clipboardRemoteFailedTitle}
            body={RemoteScreenCopy.clipboardSendFailedBody(computerName)}
            appearance={appearance}
          />
          <DeckButton
            testID="remote-clip-retry-copy"
            label={RemoteScreenCopy.tryAgain}
            variant="primary"
            radius={12}
            onPress={() => void refreshRemoteClipboard()}
            style={styles.primaryAction}
          />
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (effectiveRemote.kind === 'image') {
      return (
        <>
          <MiddleState
            icon="photo"
            iconColor={fg74}
            title={RemoteScreenCopy.clipboardRemoteNonTextTitle}
            body={RemoteScreenCopy.clipboardNonTextBody}
            appearance={appearance}
          />
          {onOpenFiles !== undefined ? (
            <DeckButton
              testID="remote-clip-open-files"
              label={RemoteScreenCopy.clipboardOpenFiles}
              variant="primary"
              radius={12}
              onPress={onOpenFiles}
              style={styles.primaryAction}
            />
          ) : null}
          <DeckButton testID="remote-clip-done" label={RemoteScreenCopy.clipboardDone} radius={12} onPress={onClose} />
        </>
      );
    }

    if (effectiveRemote.kind === 'empty') {
      return (
        <>
          <MiddleState
            icon="clipboard"
            iconColor={fg74}
            title={RemoteScreenCopy.clipboardRemoteEmptyTitle}
            body={RemoteScreenCopy.clipboardRemoteEmptyBody(computerName)}
            appearance={appearance}
          />
          <DeckButton
            testID="remote-clip-check-remote"
            label={RemoteScreenCopy.clipboardCheckAgain}
            radius={12}
            onPress={() => void refreshRemoteClipboard()}
          />
        </>
      );
    }

    const count = clipboardCharacterCount(effectiveRemote.text);

    return (
      <>
        <SectionLabel style={styles.sectionLabel}>{RemoteScreenCopy.clipboardOnComputer(computerName)}</SectionLabel>
        <View style={styles.previewBox} testID="remote-clip-copy-preview">
          <ScrollView nestedScrollEnabled bounces={false} style={styles.previewScroll}>
            <Text style={styles.previewText}>{effectiveRemote.text}</Text>
          </ScrollView>
        </View>
        <Text style={styles.caption}>{RemoteScreenCopy.clipboardCopyCaption(count)}</Text>
        <DeckButton
          testID="remote-clip-copy-btn"
          label={RemoteScreenCopy.clipboardCopyButton}
          variant="primary"
          radius={12}
          onPress={() => void handleCopyToPhone()}
        />
      </>
    );
  };

  return (
    <ViewerSheet
      visible={visible}
      onClose={onClose}
      onBack={onBack ?? onClose}
      backAccessibilityLabel={RemoteScreenCopy.filesBack}
      title={RemoteScreenCopy.clipboardTitle}
      accessibilityLabel={RemoteScreenCopy.clipboardTitle}
      testID={testID ?? 'remote-clipboard-sheet'}
    >
      {renderBody()}
    </ViewerSheet>
  );
}

function DirectionIcons({
  from,
  to,
  color,
}: {
  from: 'device-mobile' | 'device-laptop';
  to: 'device-mobile' | 'device-laptop';
  color: string;
}) {
  return (
    <View style={directionIconStyles.row}>
      <RemoteScreenIcon name={from} size={from === 'device-laptop' ? 17 : 16} color={color} />
      <RemoteScreenIcon name="arrow-right" size={14} color={color} />
      <RemoteScreenIcon name={to} size={to === 'device-laptop' ? 17 : 16} color={color} />
    </View>
  );
}

const directionIconStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});

function MiddleState({
  icon,
  iconColor,
  iconStrokeWidth = 1.5,
  title,
  body,
  appearance,
}: {
  icon: 'circle-check' | 'clipboard-off' | 'clipboard' | 'lock' | 'photo' | 'alert-circle' | 'eye';
  iconColor: string;
  iconStrokeWidth?: number;
  title: string;
  body: string;
  appearance: Appearance;
}) {
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View style={styles.middle}>
      <RemoteScreenIcon name={icon} size={40} color={iconColor} strokeWidth={iconStrokeWidth} />
      <Text style={styles.middleTitle}>{title}</Text>
      <Text style={styles.middleBody}>{body}</Text>
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    segment: {
      marginBottom: 14,
    },
    sectionLabel: {
      marginTop: 0,
    },
    previewBox: {
      borderRadius: 12,
      backgroundColor: REMOTE_SCREEN_COLORS.stripFill,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      minHeight: 112,
      maxHeight: 240,
      paddingHorizontal: 14,
      paddingVertical: 13,
      overflow: 'hidden',
    },
    previewScroll: {
      maxHeight: 214,
    },
    previewText: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 22,
    },
    caption: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 9,
      marginBottom: 14,
      marginHorizontal: 2,
    },
    primaryAction: {
      marginBottom: 8,
    },
    middle: {
      alignItems: 'center',
      paddingTop: 20,
      paddingBottom: 24,
      paddingHorizontal: 14,
      gap: 6,
    },
    middleTitle: {
      color: appearance.foreground,
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '600',
      textAlign: 'center',
      marginTop: 6,
    },
    middleBody: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    loadingState: {
      minHeight: 160,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
    },
    loadingText: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
    },
  });
};
