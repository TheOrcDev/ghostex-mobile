/**
 * Close, quit or lock sheet, destructive confirmation dialogs, and the Screenshot sheet.
 * Every destructive action asks first (naming the front app/window/computer when known), except
 * Windows Task Manager which opens harmlessly. Closing a window (`⌘W` / `Alt+F4`) asks once per
 * session so closing several tabs does not prompt repeatedly.
 */

import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import { savePicture, sharePicture, type PictureFile } from '../files/handToPhone';
import { GhostexStrokeWidth } from '../theme/palette';
import type { Appearance } from '../theme/useAppearance';
import { fetchScreenScreenshot, type CapturedScreenshot, type RemoteHostOs } from './hostBridge';
import {
  DeckButton,
  KeyBadgeRow,
  ListRow,
  REMOTE_SCREEN_COLORS,
  SectionList,
  ViewerSheet,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg74,
} from './ui';
import { XK, charKeysym, type DangerousShortcutKind } from './keyboard';

export type ActionsSheetProps = {
  visible: boolean;
  /** The question an action asks first stands over this sheet. */
  covered?: boolean;
  computerName: string;
  hostOs: RemoteHostOs;
  /** Frontmost application name when reported by the computer (empty if unknown). */
  frontAppName?: string;
  /** Whether the computer supports locking itself (always true on macOS; host-gated elsewhere). */
  canLockComputer?: boolean;
  onBack: () => void;
  onClose: () => void;
  onSendKeys: (keys: readonly number[]) => void;
  /** Routes Close/Quit/Force quit/Lock/Lock and end through the single shared `KeyChordController` confirmation. */
  onRequestAction: (kind: DangerousShortcutKind) => void;
};

export default function ActionsSheet({
  visible,
  covered = false,
  computerName,
  hostOs,
  frontAppName = '',
  canLockComputer,
  onBack,
  onClose,
  onSendKeys,
  onRequestAction,
}: ActionsSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  const isMac = hostOs === 'macos' || hostOs === '';
  const isWindows = hostOs === 'windows';
  const showLockRows = isMac || canLockComputer === true;
  const trimmedApp = frontAppName.trim();
  const trimmedComputer = computerName.trim();

  const closeWindowBadges = isMac ? ['⌘', 'W'] : ['Alt', 'F4'];
  const lockBadges = isMac ? ['⌃', '⌘', 'Q'] : hostOs === 'linux' ? ['Super', 'L'] : [];

  return (
    <ViewerSheet
      visible={visible}
      covered={covered}
      onClose={onClose}
      onBack={onBack}
      backAccessibilityLabel={RemoteScreenCopy.back}
      title={RemoteScreenCopy.actions.title}
      testID="actions-sheet"
    >
      <SectionList>
        <ListRow
          testID="action-close-window"
          icon="browser-x"
          title={RemoteScreenCopy.actions.closeWindowRow}
          right={<KeyBadgeRow keys={closeWindowBadges} />}
          onPress={() => onRequestAction('closeWindow')}
        />
        {isMac ? (
          <>
            <ListRow
              testID="action-quit-app"
              icon="square-rounded-x"
              title={RemoteScreenCopy.actions.quitAppRow(trimmedApp)}
              right={<KeyBadgeRow keys={['⌘', 'Q']} />}
              onPress={() => onRequestAction('quit')}
            />
            <ListRow
              testID="action-force-quit"
              icon="alert-triangle"
              title={RemoteScreenCopy.actions.forceQuitRow}
              right={<KeyBadgeRow keys={['⌥', '⌘', 'Esc']} />}
              onPress={() => onRequestAction('forceQuit')}
            />
          </>
        ) : null}
        {isWindows ? (
          <ListRow
            testID="action-task-manager"
            icon="alert-triangle"
            title={RemoteScreenCopy.actions.taskManagerRow}
            right={<KeyBadgeRow keys={['Ctrl', 'Shift', 'Esc']} />}
            onPress={() => {
              onSendKeys([XK.ControlL, XK.ShiftL, XK.Escape]);
              onClose();
            }}
          />
        ) : null}
      </SectionList>

      {showLockRows ? (
        <SectionList>
          <ListRow
            testID="action-lock-computer"
            icon="lock"
            title={RemoteScreenCopy.actions.lockComputerRow(trimmedComputer)}
            right={lockBadges.length > 0 ? <KeyBadgeRow keys={lockBadges} /> : undefined}
            onPress={() => onRequestAction('lock')}
          />
          <ListRow
            testID="action-lock-and-end"
            icon="logout"
            title={RemoteScreenCopy.actions.lockAndEndRow}
            onPress={() => onRequestAction('lockAndEnd')}
          />
        </SectionList>
      ) : null}

      <Text style={styles.note}>{RemoteScreenCopy.actions.footerNote}</Text>
    </ViewerSheet>
  );
}

/** Keysyms to lock the screen as a fallback when an older server lacks `/api/remoteScreenLock`. */
export function fallbackLockKeysyms(os: RemoteHostOs): readonly number[] | null {
  if (os === 'macos' || os === '') return [XK.ControlL, XK.SuperL, charKeysym('q')];
  if (os === 'linux') return [XK.SuperL, charKeysym('l')];
  return null;
}

export type ScreenshotSheetProps = {
  visible: boolean;
  viewerUri: string;
  onClose: () => void;
};

/**
 * Screenshot preview & export sheet.
 * Fetches `GET <screenAddress>/screenshot` without saving until the user taps Save to Photos,
 * Share, or Copy.
 */
export function ScreenshotSheet({ visible, viewerUri, onClose }: ScreenshotSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<CapturedScreenshot | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [copiedImage, setCopiedImage] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const shotRef = useRef<CapturedScreenshot | null>(null);
  /** The newest capture; one that answers later (closed or taken again) deletes its picture. */
  const requestRef = useRef(0);

  const dropCurrent = useCallback(() => {
    requestRef.current += 1;
    shotRef.current?.drop();
    shotRef.current = null;
    setShot(null);
  }, []);

  const capture = useCallback(() => {
    if (viewerUri.length === 0) return;
    dropCurrent();
    const request = requestRef.current;
    setLoading(true);
    setError(null);
    setSavedNotice(null);
    setCopiedImage(false);
    void fetchScreenScreenshot(viewerUri)
      .then((captured) => {
        if (request !== requestRef.current) {
          captured.drop();
          return;
        }
        shotRef.current = captured;
        setShot(captured);
        setLoading(false);
      })
      .catch(() => {
        if (request !== requestRef.current) return;
        setError(RemoteScreenCopy.screenshot.failed);
        setLoading(false);
      });
  }, [viewerUri, dropCurrent]);

  useEffect(() => {
    if (visible) {
      capture();
    } else {
      dropCurrent();
      setError(null);
      setSavedNotice(null);
      setCopiedImage(false);
    }
    return () => {
      if (!visible) dropCurrent();
    };
  }, [visible, capture, dropCurrent]);

  useEffect(() => () => dropCurrent(), [dropCurrent]);

  const toPictureFile = (captured: CapturedScreenshot): PictureFile => ({
    file: captured.file,
    mediaType: 'image/png',
    drop: () => undefined,
  });

  const handleSave = async () => {
    if (shot === null || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await savePicture(toPictureFile(shot));
      setSavedNotice(RemoteScreenCopy.screenshot.savedToPhotos);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : RemoteScreenCopy.screenshot.failed);
    } finally {
      setBusyAction(false);
    }
  };

  const handleShare = async () => {
    if (shot === null || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await sharePicture(toPictureFile(shot));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : RemoteScreenCopy.screenshot.failed);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopy = async () => {
    if (shot === null || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await Clipboard.setImageAsync(shot.base64);
      setCopiedImage(true);
    } catch {
      setError(RemoteScreenCopy.screenshot.copyFailed);
    } finally {
      setBusyAction(false);
    }
  };

  const dimLabel =
    shot !== null && shot.width !== null && shot.height !== null
      ? RemoteScreenCopy.screenshot.dimensions(shot.width, shot.height)
      : undefined;

  return (
    <ViewerSheet
      visible={visible}
      onClose={onClose}
      title={RemoteScreenCopy.screenshot.title}
      headerRight={dimLabel !== undefined ? <Text style={styles.dimLabel}>{dimLabel}</Text> : undefined}
      testID="screenshot-sheet"
    >
      <View style={[styles.previewBox, layout.isLandscape && styles.previewBoxLandscape]}>
        {loading ? (
          <ActivityIndicator color={appearance.foreground} />
        ) : shot !== null ? (
          <Image source={{ uri: shot.uri }} style={styles.previewImage} resizeMode="contain" />
        ) : (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error ?? RemoteScreenCopy.screenshot.failed}</Text>
            <DeckButton label={RemoteScreenCopy.tryAgain} radius={10} onPress={capture} style={styles.retryButton} />
          </View>
        )}
      </View>

      {error !== null && shot !== null ? <Text style={styles.inlineError}>{error}</Text> : null}

      <DeckButton
        testID="screenshot-save-button"
        label={savedNotice ?? RemoteScreenCopy.screenshot.saveToPhotos}
        icon="photo-down"
        iconSize={19}
        variant="primary"
        radius={12}
        disabled={shot === null || busyAction}
        onPress={() => void handleSave()}
        style={styles.saveButton}
      />

      <View style={styles.secondaryRow}>
        <DeckButton
          testID="screenshot-share-button"
          label={RemoteScreenCopy.screenshot.share}
          icon="share-2"
          iconSize={18}
          radius={12}
          disabled={shot === null || busyAction}
          onPress={() => void handleShare()}
          style={styles.secondaryFlex}
        />
        <DeckButton
          testID="screenshot-copy-button"
          label={copiedImage ? RemoteScreenCopy.screenshot.copied : RemoteScreenCopy.screenshot.copy}
          icon="copy"
          iconSize={18}
          radius={12}
          disabled={shot === null || busyAction}
          onPress={() => void handleCopy()}
          style={styles.secondaryFlex}
        />
      </View>
    </ViewerSheet>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    note: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      paddingHorizontal: 2,
      paddingTop: 2,
    },
    dimLabel: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      fontVariant: ['tabular-nums'],
    },
    previewBox: {
      height: 231,
      borderRadius: 12,
      overflow: 'hidden',
      backgroundColor: REMOTE_SCREEN_COLORS.page,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    previewBoxLandscape: {
      height: 164,
    },
    previewImage: {
      width: '100%',
      height: '100%',
    },
    errorBox: {
      alignItems: 'center',
      paddingHorizontal: 18,
      gap: 12,
    },
    errorText: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    retryButton: {
      minHeight: 40,
      paddingHorizontal: 18,
    },
    inlineError: {
      color: appearance.danger,
      fontSize: 13,
      lineHeight: 18,
      marginBottom: 8,
    },
    saveButton: {
      marginBottom: 8,
    },
    secondaryRow: {
      flexDirection: 'row',
      gap: 8,
    },
    secondaryFlex: {
      flex: 1,
    },
  });
};
