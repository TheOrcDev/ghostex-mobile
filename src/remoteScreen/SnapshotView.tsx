/**
 * Fresh waiting-window snapshot viewer with one-tap approval card, Displays and windows picker,
 * and app-switcher privacy cover (`SessionGuard`).
 *
 * Always dark (`useRemoteScreenAppearance`):
 * - Header: Close circle, centered app/display + computer/age pill (opens Displays and windows),
 *   Refresh circle (ringed in accent when stale).
 * - Still picture: full-width single window by default (or full display zoomed to `zoomRect` with
 *   pinch-to-reveal when the computer uses Whole screen); dims to 42% after 60 s; zero old pixels
 *   when closed, protected, unverified, or switching sources; nothing floats over the picture.
 * - One-tap `ApprovalQuickCard`: stays available even when the window closes; auto-refreshes the
 *   picture after Allow once / Deny.
 * - `SessionGuard` covers the screen with opaque black the instant the app leaves `active`.
 */

import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { usePlaceBroadcastPill } from '../components/common/broadcastPillPlace';
import type { MachineConnectionTarget } from '../machines/credentials';
import type { RemoteScreenLink } from '../notifications/screenTarget';
import type { Appearance } from '../theme/useAppearance';
import { holdAutoReload } from '../updates/autoApplyGuard';
import type { RemoteScreenDisplay } from './api';
import ApprovalQuickCard from './ApprovalQuickCard';
import { pillBelowHeader, viewerPillPlace } from './broadcastPill';
import ScopeUpgradeSheet from './ScopeUpgradeSheet';
import SessionGuard from './SessionGuard';
import {
  formatSnapshotAgeLong,
  formatSnapshotAgeShort,
  isSnapshotLockedCode,
  requiresScopeUpgradeConfirm,
  resolveSnapshotDisplayTitle,
  type LiveScreenLaunchParams,
  type RemoteScreenWindowItem,
} from './snapshotApi';
import { SnapshotCopy } from './snapshotCopy';
import SourceSwitchOverlay from './SourceSwitchOverlay';
import {
  DeckButton,
  GlassCircleButton,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg55,
  viewerFg74,
} from './ui';
import { useSnapshotState } from './useSnapshotState';
import WindowPickerSheet from './WindowPickerSheet';

export type SnapshotViewProps = {
  machine: MachineConnectionTarget | null;
  /** The computer's plain name, for sentences and the header. */
  computerName: string;
  link: RemoteScreenLink;
  onClose: () => void;
  onOpenLive: (params: LiveScreenLaunchParams) => void;
  onOpenChat?: () => void;
  /** The computer shows this phone no pictures (Remote screen off, or not allowed): go to the chat instead. */
  onScreenRefused?: () => void;
};

type PendingUpgrade = {
  display: RemoteScreenDisplay;
  displayLabel: string;
};

/** Landscape: the approval card's column beside the picture, and the gap between them. */
const LANDSCAPE_CARD_WIDTH = 304;
const LANDSCAPE_GAP = 18;

export default function SnapshotView({
  machine,
  computerName,
  link,
  onClose,
  onOpenLive,
  onOpenChat,
  onScreenRefused,
}: SnapshotViewProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg55 = viewerFg55(appearance);

  // Never let silent background OTA reload interrupt a waiting-window snapshot or approval card. Only while this screen
  // is in front: it stays mounted under the chat it opens.
  const snapshotHoldToken = useId();
  useFocusEffect(useCallback(() => holdAutoReload(snapshotHoldToken, 'remote-screen-snapshot'), [snapshotHoldToken]));

  const state = useSnapshotState(machine, link);

  // Only a notification's first answer sends the user on: Remote screen turned off later is worth saying.
  const answeredLinkRef = useRef<RemoteScreenLink | null>(null);
  useLayoutEffect(() => {
    if (state.snapshot === null || answeredLinkRef.current === link) return;
    answeredLinkRef.current = link;
    if (state.snapshot.status !== 'error') return;
    const { code } = state.snapshot;
    if (code === 'remoteScreenOff' || code === 'remoteScreenApprovalRequired') onScreenRefused?.();
  }, [state.snapshot, link, onScreenRefused]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingUpgrade, setPendingUpgrade] = useState<PendingUpgrade | null>(null);
  /** When host uses `fullDisplayZoom`, start zoomed to `zoomRect`; pinch out shows whole display. */
  const [zoomedToRect, setZoomedToRect] = useState(true);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Broadcast mode's pill stands right below the header, whose name grows with the phone's text size.
  const [headerHeight, setHeaderHeight] = useState<number>(REMOTE_SCREEN_LAYOUT.headerHeight);
  const onHeaderPillLayout = useCallback((e: LayoutChangeEvent) => setHeaderHeight(e.nativeEvent.layout.height), []);
  const landscapePadding = {
    paddingLeft: Math.max(layout.leftInset + 12, 24),
    paddingRight: Math.max(layout.rightInset + 12, 24),
    paddingTop: Math.max(layout.topInset, 14),
    paddingBottom: Math.max(layout.bottomInset, 16),
  };
  usePlaceBroadcastPill(
    !layout.isLandscape
      ? pillBelowHeader(layout.headerTop + headerHeight, layout.leftInset, layout.rightInset)
      : pickerOpen
        ? viewerPillPlace(layout, 'left')
        : pillBelowHeader(
            landscapePadding.paddingTop + headerHeight,
            landscapePadding.paddingLeft,
            landscapePadding.paddingRight + LANDSCAPE_CARD_WIDTH + LANDSCAPE_GAP,
          ),
  );

  useEffect(() => {
    setZoomedToRect(true);
  }, [state.snapshot?.status === 'ok' ? state.snapshot.capturedAtMs : 0]);

  // Android Back closes dialog -> sheet -> snapshot screen in order while this screen is focused.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (pendingUpgrade !== null) {
          setPendingUpgrade(null);
          return true;
        }
        if (pickerOpen) {
          setPickerOpen(false);
          return true;
        }
        onClose();
        return true;
      });
      return () => sub.remove();
    }, [pendingUpgrade, pickerOpen, onClose]),
  );

  const openPicker = useCallback(() => {
    state.loadSources();
    setPickerOpen(true);
  }, [state.loadSources]);

  const currentScope: 'window' | 'display' =
    state.snapshot?.status === 'ok'
      ? state.snapshot.scope
      : state.target.mode === 'fullDisplayZoom' && state.target.windowId === undefined
        ? 'display'
        : 'window';

  const currentWindowLabel = useMemo(() => {
    if (state.snapshot?.status === 'ok' && state.snapshot.window !== null) {
      return state.snapshot.window.title.trim() || state.snapshot.window.appName || SnapshotCopy.thisWindowFallback;
    }
    return link.appName ?? SnapshotCopy.thisWindowFallback;
  }, [state.snapshot, link.appName]);

  const headerTitle = useMemo(() => {
    if (state.snapshot?.status === 'ok') {
      if (state.snapshot.scope === 'window' && state.snapshot.window !== null) {
        return state.snapshot.window.appName.trim() || state.snapshot.window.title.trim() || computerName;
      }
      return resolveSnapshotDisplayTitle(state.snapshot.displayId, state.displays, state.selectedDisplayLabel);
    }
    if (currentScope === 'display') {
      return resolveSnapshotDisplayTitle(state.target.displayId ?? 0, state.displays, state.selectedDisplayLabel);
    }
    return link.appName ?? computerName;
  }, [
    state.snapshot,
    state.displays,
    state.selectedDisplayLabel,
    state.target.displayId,
    currentScope,
    link.appName,
    computerName,
  ]);

  const ageShort = state.freshness !== null ? formatSnapshotAgeShort(state.freshness.ageSeconds) : null;
  const ageLong = state.freshness !== null ? formatSnapshotAgeLong(state.freshness.ageSeconds) : null;
  const isStale = state.freshness?.stale === true;
  const isDimmed = state.freshness?.dimmed === true;

  const headerSub = useMemo(() => {
    if (state.switchState.kind === 'opening') {
      return SnapshotCopy.openingSourceHeader(state.switchState.label);
    }
    if (ageShort !== null) {
      return `${computerName} · ${ageShort}`;
    }
    return computerName;
  }, [state.switchState, ageShort, computerName]);

  const handleSelectWindow = useCallback(
    (win: RemoteScreenWindowItem) => {
      setPickerOpen(false);
      state.selectWindow(win);
    },
    [state.selectWindow],
  );

  const handleSelectDisplay = useCallback(
    (display: RemoteScreenDisplay, displayLabel: string) => {
      if (requiresScopeUpgradeConfirm(currentScope, 'display')) {
        setPendingUpgrade({ display, displayLabel });
        return;
      }
      setPickerOpen(false);
      state.selectDisplay(display.id, displayLabel);
    },
    [currentScope, state.selectDisplay],
  );

  const handleConfirmUpgrade = useCallback(() => {
    if (pendingUpgrade === null) return;
    const { display, displayLabel } = pendingUpgrade;
    setPendingUpgrade(null);
    setPickerOpen(false);
    state.selectDisplay(display.id, displayLabel);
  }, [pendingUpgrade, state.selectDisplay]);

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .runOnJS(true)
        .onUpdate((event) => {
          if (event.scale < 0.85) setZoomedToRect(false);
          else if (event.scale > 1.15) setZoomedToRect(true);
        }),
    [],
  );

  const settledReceipt = state.approvalState.kind === 'receipt' && state.approvalState.receipt.status !== 'failed';

  const pictureNode = useMemo(() => {
    if (machine === null) {
      return (
        <View testID="snapshot-empty-state" style={styles.emptyPicture}>
          <RemoteScreenIcon name="alert-triangle" size={34} color={fg55} strokeWidth={1.5} />
          <Text style={styles.emptyTitle}>{SnapshotCopy.missingComputerTitle}</Text>
          <Text style={styles.emptySub}>{SnapshotCopy.missingComputerBody}</Text>
        </View>
      );
    }

    if (state.switchState.kind === 'opening') {
      return (
        <SourceSwitchOverlay
          kind="opening"
          label={state.switchState.label}
          timedOut={state.switchState.timedOut}
          failed={state.switchState.failed}
          onGoBack={state.cancelSourceSwitch}
        />
      );
    }

    if (state.loading && state.snapshot === null) {
      return (
        <View testID="snapshot-loading" style={styles.emptyPicture}>
          <ActivityIndicator size="small" color={appearance.foreground} />
          <Text style={styles.emptySub}>{SnapshotCopy.loadingPicture}</Text>
        </View>
      );
    }

    const snap = state.snapshot;
    if (snap === null) return null;

    if (snap.status === 'windowClosed' || snap.status === 'windowProtected' || snap.status === 'targetUnverified') {
      const iconName =
        snap.status === 'windowClosed' ? 'browser-x' : snap.status === 'windowProtected' ? 'lock' : 'alert-triangle';
      const title =
        snap.status === 'windowClosed'
          ? SnapshotCopy.windowClosedTitle
          : snap.status === 'windowProtected'
            ? SnapshotCopy.windowProtectedTitle
            : SnapshotCopy.targetUnverifiedTitle;
      const body =
        snap.status === 'windowClosed'
          ? SnapshotCopy.windowClosedBody
          : snap.status === 'windowProtected'
            ? SnapshotCopy.windowProtectedBody
            : SnapshotCopy.targetUnverifiedBody;
      return (
        <View testID={`snapshot-state-${snap.status}`} style={styles.emptyPicture}>
          <RemoteScreenIcon name={iconName} size={34} color={fg55} strokeWidth={1.5} />
          <Text style={styles.emptyTitle}>{title}</Text>
          <Text style={styles.emptySub}>{body}</Text>
        </View>
      );
    }

    if (snap.status === 'error') {
      const code = snap.code;
      const isLocked = isSnapshotLockedCode(code);
      const isDisplayUnavailable = code === 'remoteScreenDisplayUnavailable';
      const isOff = code === 'remoteScreenOff';
      const isOld = code === 'notFound' || code === 'unknownEndpoint';
      const iconName = isLocked ? 'lock' : 'alert-triangle';
      const title = isLocked
        ? SnapshotCopy.lockedTitle
        : isDisplayUnavailable
          ? SnapshotCopy.displayAsleepTitle
          : isOff
            ? SnapshotCopy.remoteScreenOffTitle
            : isOld
              ? SnapshotCopy.updateNeededTitle(computerName)
              : SnapshotCopy.errorTitle;
      const body = isLocked
        ? SnapshotCopy.lockedBody
        : isDisplayUnavailable
          ? snap.message || SnapshotCopy.displayAsleepBody(computerName)
          : isOff
            ? SnapshotCopy.remoteScreenOffBody(computerName)
            : isOld
              ? SnapshotCopy.updateNeededBody(computerName)
              : snap.message || SnapshotCopy.errorBody(computerName);
      return (
        <View testID={isLocked ? 'snapshot-state-locked' : 'snapshot-state-error'} style={styles.emptyPicture}>
          <RemoteScreenIcon name={iconName} size={34} color={fg55} strokeWidth={1.5} />
          <Text style={styles.emptyTitle}>{title}</Text>
          <Text style={styles.emptySub}>{body}</Text>
          <DeckButton
            testID="snapshot-error-retry"
            label={SnapshotCopy.tryAgain}
            variant="neutral"
            radius={12}
            onPress={state.refresh}
            style={styles.inlineRetry}
          />
        </View>
      );
    }

    if (snap.status !== 'ok') return null;

    const aspect = snap.width > 0 && snap.height > 0 ? snap.width / snap.height : 1290 / 700;
    const zoom = snap.scope === 'display' ? snap.zoomRect : null;
    const scale =
      zoom !== null && zoomedToRect && zoom.width > 0.05 && zoom.height > 0.05
        ? Math.min(2.4, Math.max(1.15, Math.min(0.86 / zoom.width, 0.86 / zoom.height)))
        : 1;
    const txPx =
      zoom !== null && zoomedToRect && frameSize.width > 0 ? (0.5 - (zoom.x + zoom.width / 2)) * frameSize.width : 0;
    const tyPx =
      zoom !== null && zoomedToRect && frameSize.height > 0 ? (0.5 - (zoom.y + zoom.height / 2)) * frameSize.height : 0;

    const imageEl = (
      <View
        testID="snapshot-image-frame"
        onLayout={(e) => {
          const { width: w, height: h } = e.nativeEvent.layout;
          if (w > 0 && h > 0 && (Math.abs(w - frameSize.width) > 1 || Math.abs(h - frameSize.height) > 1)) {
            setFrameSize({ width: w, height: h });
          }
        }}
        style={[
          styles.pictureFrame,
          layout.isLandscape && styles.pictureFrameLandscape,
          { aspectRatio: Math.max(1.1, Math.min(2.4, aspect)) },
        ]}
      >
        <Image
          testID="snapshot-image"
          source={{ uri: `data:image/png;base64,${snap.pngBase64}` }}
          resizeMode="contain"
          style={[
            styles.pictureImage,
            isDimmed && styles.pictureDimmed,
            scale > 1
              ? {
                  transform: [{ scale }, { translateX: txPx }, { translateY: tyPx }],
                }
              : null,
          ]}
        />
        {zoom !== null && !zoomedToRect ? (
          <View
            pointerEvents="none"
            testID="snapshot-zoom-rect"
            style={[
              styles.zoomOutline,
              {
                left: `${(zoom.x * 100).toFixed(2)}%`,
                top: `${(zoom.y * 100).toFixed(2)}%`,
                width: `${(zoom.width * 100).toFixed(2)}%`,
                height: `${(zoom.height * 100).toFixed(2)}%`,
              },
            ]}
          />
        ) : null}
      </View>
    );

    return zoom !== null ? <GestureDetector gesture={pinchGesture}>{imageEl}</GestureDetector> : imageEl;
  }, [
    machine,
    state.switchState,
    state.loading,
    state.snapshot,
    state.cancelSourceSwitch,
    state.refresh,
    computerName,
    layout.isLandscape,
    isDimmed,
    zoomedToRect,
    frameSize.width,
    frameSize.height,
    pinchGesture,
    styles,
    appearance.foreground,
    fg55,
  ]);

  const noteNode = useMemo(() => {
    if (state.snapshot?.status !== 'ok') return null;
    if (isStale && ageLong !== null) {
      return (
        <View testID="snapshot-stale-note" style={styles.noteRow}>
          <RemoteScreenIcon name="clock" size={16} color={REMOTE_SCREEN_COLORS.slow} strokeWidth={2} />
          <Text style={styles.noteStaleText}>{SnapshotCopy.stalePictureNote(ageLong)}</Text>
        </View>
      );
    }
    return (
      <View testID="snapshot-fresh-note" style={styles.noteRow}>
        <Text style={styles.noteText}>
          {layout.isLandscape && ageShort !== null ? SnapshotCopy.stillNoteLandscape(ageShort) : SnapshotCopy.stillNote}
        </Text>
      </View>
    );
  }, [state.snapshot?.status, isStale, ageLong, ageShort, layout.isLandscape, styles]);

  const isWindowGone =
    state.snapshot?.status === 'windowClosed' ||
    state.snapshot?.status === 'windowProtected' ||
    state.snapshot?.status === 'targetUnverified';
  // A gone waiting-window notification explains the window is gone and offers the chat, never the
  // whole display.
  const hideDisplayPicker = isWindowGone && link.reason === 'waitingWindow' && onOpenChat !== undefined;

  const footerNode = useMemo(() => {
    if (isWindowGone) {
      return (
        <View style={styles.footerButtons}>
          {onOpenChat !== undefined ? (
            <DeckButton
              testID="snapshot-open-chat"
              label={SnapshotCopy.openChat}
              icon="message-circle"
              variant={hideDisplayPicker ? 'primary' : 'neutral'}
              radius={14}
              onPress={onOpenChat}
            />
          ) : null}
          {!hideDisplayPicker ? (
            <DeckButton
              testID="snapshot-pick-another"
              label={SnapshotCopy.pickAnother}
              icon="app-window"
              variant={onOpenChat === undefined ? 'primary' : 'neutral'}
              radius={14}
              onPress={openPicker}
            />
          ) : null}
        </View>
      );
    }

    const liveLabel = currentScope === 'display' ? SnapshotCopy.watchScreenLive : SnapshotCopy.watchWindowLive;
    return (
      <View style={styles.footerButtons}>
        {state.liveLaunchParams !== null ? (
          <DeckButton
            testID="snapshot-watch-live"
            label={liveLabel}
            icon="device-desktop"
            variant="neutral"
            radius={14}
            onPress={() => onOpenLive(state.liveLaunchParams!)}
          />
        ) : null}
        {settledReceipt ? (
          <DeckButton
            testID="snapshot-done"
            label={SnapshotCopy.done}
            variant="primary"
            radius={14}
            onPress={onClose}
          />
        ) : null}
      </View>
    );
  }, [
    isWindowGone,
    hideDisplayPicker,
    state.liveLaunchParams,
    currentScope,
    settledReceipt,
    onOpenChat,
    onOpenLive,
    onClose,
    openPicker,
    styles.footerButtons,
  ]);

  const approvalCardNode = (
    <ApprovalQuickCard
      approval={state.typedApproval}
      state={state.approvalState}
      computerName={computerName}
      onAllow={() => state.submitApproval('allow')}
      onDeny={() => state.submitApproval('deny')}
      // With the window gone the footer right below has the same button.
      onOpenChat={isWindowGone ? undefined : onOpenChat}
    />
  );

  return (
    <View testID="remote-screen-snapshot" style={styles.root}>
      {layout.isLandscape ? (
        <View style={[styles.landscapeRow, landscapePadding]}>
          <View style={styles.landscapeLeft}>
            <View style={styles.landscapeTopButtons}>
              <GlassCircleButton testID="snapshot-close" accessibilityLabel={SnapshotCopy.close} onPress={onClose}>
                <RemoteScreenIcon name="x" size={20} color={appearance.foreground} />
              </GlassCircleButton>
              <GlassCircleButton
                testID="snapshot-refresh"
                accessibilityLabel={SnapshotCopy.refresh}
                active={isStale}
                disabled={state.refreshing}
                onPress={state.refresh}
              >
                <RemoteScreenIcon name="refresh" size={20} color={appearance.foreground} />
              </GlassCircleButton>
              <Pressable
                testID="snapshot-source-pill"
                accessibilityRole="button"
                accessibilityLabel={SnapshotCopy.pickerTitle}
                disabled={hideDisplayPicker}
                onPress={openPicker}
                onLayout={onHeaderPillLayout}
                style={({ pressed }) => [styles.headerPill, !hideDisplayPicker && pressed && styles.headerPillPressed]}
              >
                <Text style={styles.pillTitle} numberOfLines={1}>
                  {headerTitle}
                </Text>
                <Text style={[styles.pillSub, isStale && styles.pillSubStale]} numberOfLines={1}>
                  {headerSub}
                </Text>
              </Pressable>
            </View>
            <View style={styles.landscapePicWrap}>
              {pictureNode}
              {noteNode}
            </View>
          </View>
          <ScrollView
            style={styles.landscapeRight}
            contentContainerStyle={styles.landscapeRightContent}
            showsVerticalScrollIndicator={false}
          >
            {approvalCardNode}
            {footerNode}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.portraitRoot}>
          <View
            style={[
              styles.header,
              {
                paddingTop: layout.headerTop,
                paddingLeft: Math.max(layout.leftInset, REMOTE_SCREEN_LAYOUT.headerSideGap),
                paddingRight: Math.max(layout.rightInset, REMOTE_SCREEN_LAYOUT.headerSideGap),
              },
            ]}
          >
            <GlassCircleButton testID="snapshot-close" accessibilityLabel={SnapshotCopy.close} onPress={onClose}>
              <RemoteScreenIcon name="x" size={20} color={appearance.foreground} />
            </GlassCircleButton>

            <Pressable
              testID="snapshot-source-pill"
              accessibilityRole="button"
              accessibilityLabel={`${headerTitle}, ${headerSub}. ${SnapshotCopy.pickerTitle}`}
              disabled={hideDisplayPicker}
              onPress={openPicker}
              onLayout={onHeaderPillLayout}
              style={({ pressed }) => [
                styles.headerPill,
                styles.headerPillCenter,
                !hideDisplayPicker && pressed && styles.headerPillPressed,
              ]}
            >
              <Text style={styles.pillTitle} numberOfLines={1}>
                {headerTitle}
              </Text>
              <Text style={[styles.pillSub, isStale && styles.pillSubStale]} numberOfLines={1}>
                {headerSub}
              </Text>
            </Pressable>

            <GlassCircleButton
              testID="snapshot-refresh"
              accessibilityLabel={SnapshotCopy.refresh}
              active={isStale}
              disabled={state.refreshing}
              onPress={state.refresh}
            >
              <RemoteScreenIcon name="refresh" size={20} color={appearance.foreground} />
            </GlassCircleButton>
          </View>

          <ScrollView
            style={styles.portraitScroll}
            contentContainerStyle={styles.portraitScrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={state.refreshing}
                onRefresh={state.refresh}
                tintColor={appearance.foreground}
              />
            }
          >
            <View style={styles.portraitPictureSlot}>{pictureNode}</View>
            <View style={styles.portraitBody}>
              {noteNode}
              {approvalCardNode}
            </View>
          </ScrollView>

          <View
            style={[
              styles.portraitFooter,
              {
                paddingBottom: Math.max(layout.bottomInset + 8, 22),
                paddingLeft: Math.max(layout.leftInset, 12),
                paddingRight: Math.max(layout.rightInset, 12),
              },
            ]}
          >
            {footerNode}
          </View>
        </View>
      )}

      <WindowPickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        machine={machine}
        displays={state.displays}
        windows={state.windows}
        loading={state.sourcesLoading}
        windowsError={state.windowsError}
        onRetryWindows={state.loadSources}
        currentScope={currentScope}
        activeWindowId={
          state.snapshot?.status === 'ok' ? (state.snapshot.window?.id ?? state.target.windowId) : state.target.windowId
        }
        activeDisplayId={state.snapshot?.status === 'ok' ? state.snapshot.displayId : state.target.displayId}
        onSelectWindow={handleSelectWindow}
        onSelectDisplay={handleSelectDisplay}
      />

      <ScopeUpgradeSheet
        visible={pendingUpgrade !== null}
        currentWindowLabel={currentWindowLabel}
        targetDisplayLabel={pendingUpgrade?.displayLabel ?? SnapshotCopy.displayFallbackName(0)}
        computerName={computerName}
        onConfirm={handleConfirmUpgrade}
        onCancel={() => setPendingUpgrade(null)}
      />

      {/* Opaque app-switcher privacy cover so captured window pixels never leak into Recents. */}
      <SessionGuard testID="snapshot-privacy-cover" enabled computerName={computerName} />
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: REMOTE_SCREEN_COLORS.page,
    },
    portraitRoot: {
      flex: 1,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingBottom: REMOTE_SCREEN_LAYOUT.pictureGapBelowHeader,
      zIndex: 20,
    },
    headerPill: {
      minHeight: 44,
      borderRadius: 22,
      paddingHorizontal: 18,
      paddingVertical: 5,
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: REMOTE_SCREEN_COLORS.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerPillCenter: {
      flexShrink: 1,
      maxWidth: '66%',
    },
    headerPillPressed: {
      backgroundColor: REMOTE_SCREEN_COLORS.glassFillPressed,
    },
    pillTitle: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 17,
      fontWeight: '600',
    },
    pillSub: {
      color: fg74,
      fontSize: 11.5,
      lineHeight: 14,
      marginTop: 1,
    },
    pillSubStale: {
      color: REMOTE_SCREEN_COLORS.slow,
    },
    portraitScroll: {
      flex: 1,
    },
    portraitScrollContent: {
      paddingBottom: 16,
    },
    portraitPictureSlot: {
      width: '100%',
      backgroundColor: '#000000',
    },
    portraitBody: {
      paddingHorizontal: 12,
      paddingTop: 10,
      gap: 12,
    },
    portraitFooter: {
      paddingTop: 10,
      backgroundColor: REMOTE_SCREEN_COLORS.page,
    },
    footerButtons: {
      gap: 8,
    },
    pictureFrame: {
      width: '100%',
      overflow: 'hidden',
      backgroundColor: '#000000',
      position: 'relative',
    },
    pictureFrameLandscape: {
      borderRadius: 8,
    },
    pictureImage: {
      width: '100%',
      height: '100%',
    },
    pictureDimmed: {
      opacity: 0.42,
    },
    zoomOutline: {
      position: 'absolute',
      borderWidth: 2,
      borderColor: appearance.accent,
      borderRadius: 6,
    },
    emptyPicture: {
      width: '100%',
      minHeight: 212,
      backgroundColor: '#0B0D10',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      gap: 6,
    },
    emptyTitle: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
      textAlign: 'center',
      marginTop: 4,
    },
    emptySub: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
    },
    inlineRetry: {
      marginTop: 8,
      paddingHorizontal: 22,
      minHeight: 42,
    },
    noteRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 30,
      paddingHorizontal: 12,
    },
    noteText: {
      color: fg55,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
    },
    noteStaleText: {
      color: appearance.foreground,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
    },
    landscapeRow: {
      flex: 1,
      flexDirection: 'row',
      gap: LANDSCAPE_GAP,
    },
    landscapeLeft: {
      flex: 1,
      minWidth: 0,
      justifyContent: 'center',
    },
    landscapeTopButtons: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 10,
    },
    landscapePicWrap: {
      flex: 1,
      justifyContent: 'center',
    },
    landscapeRight: {
      width: LANDSCAPE_CARD_WIDTH,
      flexGrow: 0,
    },
    landscapeRightContent: {
      flexGrow: 1,
      justifyContent: 'center',
      gap: 10,
    },
  });
};
