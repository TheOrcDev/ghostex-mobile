/**
 * Unified portrait and landscape viewer chrome for the Remote screen:
 * - Portrait: top glass header (Close, computer pill with live delay dot + display/zoom/view-only
 *   line, conditional Fit, Sound), lower Touch hint or View-only card, and bottom 5-item bar.
 * - Landscape / Wide (>= 600 pt): left glass rail (Close, delay, Displays, Sound, Fit while zoomed,
 *   Right & Drag/Release in Trackpad mode) and right 5-item vertical rail — nothing floats over the
 *   picture.
 */

import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import { GhostexStrokeWidth } from '../theme/palette';
import type { Appearance } from '../theme/useAppearance';
import type { RemoteScreenConnectionHealth } from './connectionHealth';
import { resolveLandscapeRailBottomMode, resolveViewerStatusLine } from './landscapeRailStatus';
import { MicHeaderStatus } from './mic';
import type { PointerInputMode } from './preferences';
import { resolveAskControlCopy } from './securityCopy';
import type { ControlAskStatus } from './sessionState';
import {
  DeckButton,
  DeckCard,
  GlassCircleButton,
  KeyboardIcon,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RailButton,
  RemoteScreenIcon,
  TrackpadIcon,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg55,
  viewerFg74,
  type RemoteScreenLayoutMetrics,
} from './ui';

export type ViewerBarTab = 'trackpad' | 'touch' | 'keyboard' | 'voice' | 'controls';

export type ViewerChromeProps = {
  /** Shared viewer layout computed with the live computer screen's aspect ratio. */
  layout?: RemoteScreenLayoutMetrics;
  computerName: string;
  /** Optional override for the header pill title. */
  pillTitleOverride?: string | null;
  /** Current display or window title shown beside the delay readout (e.g. `Display 1`). */
  sourceLabel: string;
  /** Whether the Displays/Windows picker can open from the computer pill / rail button. */
  canPickSource: boolean;
  /** Live mean delay in ms from `healthz`, or `null` if unknown / not connected. */
  delayMs: number | null;
  /** True when healthz is silent or the socket is disconnected. */
  disconnected: boolean;
  /** Current pinch zoom scale (`1` when fitted). */
  zoomScale: number;
  /** True when the user toggled View only OR the computer enforces read-only access. */
  viewOnly: boolean;
  /** True when the computer itself restricts this phone to viewing only. */
  hostReadOnly: boolean;
  /** Request feedback state when tapping Ask for control on a host-restricted view-only session. */
  controlAskStatus?: ControlAskStatus;
  /** Non-null when another device holds exclusive control (`iPad` or `""` for unknown). */
  controlHolderName?: string | null;
  /** True while acquiring or requesting control from the computer. */
  takingControl?: boolean;
  /** Whether computer audio playback is currently enabled. */
  soundOn: boolean;
  /** Whether the computer offers audio. */
  soundOffered: boolean;
  /** Current pointer mode (`trackpad` or `touch`). */
  mode: PointerInputMode;
  /** Currently highlighted bar item (null when none, e.g. View only). */
  activeTab: ViewerBarTab | null;
  /** Whether the left mouse button is latched down via Drag. */
  dragHeld: boolean;
  /** Temporary 2-second release notice shown in the header pill's second line. */
  releaseNotice: string | null;
  /** Whether onboarding hints (`Tap to click · Hold for right-click`) should still appear. */
  showTouchHint: boolean;
  /** Hide the bottom bar while the keyboard accessory strip is open in portrait. */
  hideBottomBar?: boolean;
  /** Hide both landscape side rails while the keyboard or special keys panel is open. */
  hideLandscapeRails?: boolean;
  /** Dim controls and disable everything except Close while opening or failed before first frame. */
  opening?: boolean;
  /** Explicit header/rail status override (Opening…, Not connected, Reconnecting, <Device> has control). */
  statusOverride?: { text: string; dotColor: string } | null;
  /** Progress/result state for Ask for control on view-only devices. */
  controlRequestState?: 'idle' | 'waiting' | 'declined' | 'timeout';
  /** Show a live red recording dot on the Voice tab. */
  voiceLive?: boolean;
  /** True while phone microphone audio is actively transmitting (shows red `Microphone on` in header). */
  micTalking?: boolean;
  /** Show a small accent dot on Controls while a file transfer runs. */
  transfersActive?: boolean;
  /** Optional extra button rendered in the landscape left rail above Right (e.g. purple Release). */
  landscapeExtraLeftButton?: ReactNode;
  /** Optional landscape left-rail microphone controls (`MicLandscapeRail`, replaces Right & Drag in Voice/Mic). */
  landscapeMicRail?: ReactNode;
  /** Live worker connection health telemetry for stale/weak-link header readout & bar dimming. */
  connectionHealth?: RemoteScreenConnectionHealth;
  onClose: () => void;
  onOpenDisplays: () => void;
  onToggleSound: () => void;
  onFit: () => void;
  onSelectTab: (tab: ViewerBarTab) => void;
  onRightClick: () => void;
  onToggleDrag: () => void;
  onTakeOrAskControl: () => void;
};

const SLOW_DELAY_MS = 150;

export default function ViewerChrome({
  layout: suppliedLayout,
  computerName,
  pillTitleOverride = null,
  sourceLabel,
  canPickSource,
  delayMs,
  disconnected,
  zoomScale,
  viewOnly,
  hostReadOnly,
  controlAskStatus = 'idle',
  controlHolderName = null,
  takingControl = false,
  soundOn,
  soundOffered,
  mode,
  activeTab,
  dragHeld,
  releaseNotice,
  showTouchHint,
  hideBottomBar = false,
  hideLandscapeRails = false,
  opening = false,
  statusOverride = null,
  controlRequestState = 'idle',
  voiceLive = false,
  micTalking = false,
  transfersActive = false,
  landscapeExtraLeftButton,
  landscapeMicRail,
  connectionHealth,
  onClose,
  onOpenDisplays,
  onToggleSound,
  onFit,
  onSelectTab,
  onRightClick,
  onToggleDrag,
  onTakeOrAskControl,
}: ViewerChromeProps) {
  const appearance = useRemoteScreenAppearance();
  const fallbackLayout = useRemoteScreenLayout();
  const layout = suppliedLayout ?? fallbackLayout;
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg55 = viewerFg55(appearance);
  const fg74 = viewerFg74(appearance);

  const isZoomed = zoomScale > 1.02;
  const zoomPercent = Math.round(zoomScale * 100);
  const titleText =
    pillTitleOverride !== null && pillTitleOverride.trim() !== ''
      ? pillTitleOverride.trim()
      : computerName.trim() !== ''
        ? computerName.trim()
        : RemoteScreenCopy.computerFallbackTitle;
  const isStale =
    !disconnected &&
    connectionHealth !== undefined &&
    connectionHealth.connected &&
    connectionHealth.stale &&
    connectionHealth.staleReason !== 'connecting' &&
    connectionHealth.staleReason !== 'hidden';
  const pictureSimplified =
    !disconnected && !isStale && connectionHealth !== undefined && connectionHealth.pictureSimplified;

  const dotColor =
    statusOverride !== null
      ? statusOverride.dotColor
      : disconnected
        ? appearance.danger
        : isStale || pictureSimplified || (delayMs !== null && delayMs > SLOW_DELAY_MS)
          ? REMOTE_SCREEN_COLORS.slow
          : REMOTE_SCREEN_COLORS.good;

  const effectiveDelayMs =
    delayMs ??
    (connectionHealth !== undefined && connectionHealth.e2eP50Ms > 0
      ? Math.round(connectionHealth.e2eP50Ms)
      : connectionHealth !== undefined && connectionHealth.rttMs > 0
        ? Math.round(connectionHealth.rttMs)
        : null);

  const delayText =
    statusOverride !== null
      ? statusOverride.text
      : disconnected
        ? RemoteScreenCopy.notConnected
        : effectiveDelayMs !== null
          ? RemoteScreenCopy.delayMs(effectiveDelayMs)
          : null;

  const statusLine = useMemo(
    () =>
      resolveViewerStatusLine({
        layout: layout.isLandscape ? 'landscape' : 'portrait',
        releaseNotice,
        statusOverride,
        micTalking: micTalking && !opening,
        disconnected,
        isStale,
        staleAgeSecs:
          connectionHealth !== undefined ? Math.max(1, Math.round(connectionHealth.frameAgeMs / 1000)) : null,
        controlHolderName,
        viewOnly,
        pictureSimplified,
        isZoomed,
        zoomPercent,
        sourceLabel,
        delayText,
        labels: {
          notConnected: RemoteScreenCopy.notConnected,
          reconnecting: RemoteScreenCopy.reconnecting,
          pictureOld: RemoteScreenCopy.pictureOld,
          staleAgeShort: RemoteScreenCopy.staleAgeShort,
          otherHasControl: RemoteScreenCopy.otherHasControl,
          viewOnlyShort: RemoteScreenCopy.viewOnlyShort,
          pictureSimplified: RemoteScreenCopy.pictureSimplified,
          pictureSimplifiedShort: RemoteScreenCopy.pictureSimplifiedShort,
          percent: RemoteScreenCopy.percent,
        },
      }),
    [
      layout.isLandscape,
      releaseNotice,
      statusOverride,
      micTalking,
      opening,
      disconnected,
      isStale,
      connectionHealth,
      controlHolderName,
      viewOnly,
      pictureSimplified,
      isZoomed,
      zoomPercent,
      sourceLabel,
      delayText,
    ],
  );
  const secondLine = statusLine.kind === 'text' ? statusLine.text : RemoteScreenCopy.bar.voice;

  const barItems = useMemo(
    () =>
      [
        {
          id: 'trackpad' as const,
          label: RemoteScreenCopy.bar.trackpad,
          renderIcon: (color: string) => <TrackpadIcon size={20} color={color} />,
        },
        {
          id: 'touch' as const,
          label: RemoteScreenCopy.bar.touch,
          renderIcon: (color: string) => (
            <RemoteScreenIcon name="hand-finger" size={21} color={color} strokeWidth={1.8} />
          ),
        },
        {
          id: 'keyboard' as const,
          label: RemoteScreenCopy.bar.keyboard,
          renderIcon: (color: string) => <KeyboardIcon size={20} color={color} strokeWidth={1.9} />,
        },
        {
          id: 'voice' as const,
          label: RemoteScreenCopy.bar.voice,
          renderIcon: (color: string) => <RemoteScreenIcon name="microphone" size={20} color={color} />,
        },
        {
          id: 'controls' as const,
          label: RemoteScreenCopy.bar.controls,
          renderIcon: (color: string) => (
            <RemoteScreenIcon name="adjustments-horizontal" size={20} color={color} />
          ),
        },
      ] as const,
    [],
  );

  if (layout.isLandscape) {
    if (hideLandscapeRails) return null;
    const railStatus = statusLine;
    const bottomMode = resolveLandscapeRailBottomMode({
      hasMicRail: !opening && landscapeMicRail !== undefined && landscapeMicRail !== null,
      isStale,
      viewOnly: !opening && viewOnly,
      controlHolderName,
      hostReadOnly,
      mode,
    });
    const hasBottomButtons = bottomMode !== 'none';
    const railStatusDotColor =
      railStatus.kind === 'text'
        ? railStatus.tone === 'danger'
          ? appearance.danger
          : railStatus.tone === 'warn'
            ? REMOTE_SCREEN_COLORS.slow
            : dotColor
        : dotColor;
    return (
      <>
        {/* Left rail: Close, status line, Displays, Sound, spacer, Fit (when zoomed), bottom actions. */}
        <View
          testID="viewer-left-rail"
          pointerEvents="box-none"
          style={[styles.railLeft, { left: layout.leftRailX }]}
        >
          <GlassCircleButton
            testID="viewer-close-button"
            accessibilityLabel={RemoteScreenCopy.close}
            onPress={onClose}
          >
            <RemoteScreenIcon name="x" size={20} color={appearance.foreground} />
          </GlassCircleButton>

          {railStatus.kind === 'mic' ? (
            <View style={styles.railDelay} pointerEvents="none">
              <MicHeaderStatus visible label="Mic on" />
            </View>
          ) : (
            <View style={styles.railDelay} pointerEvents="none">
              {railStatus.showDot ? (
                <View style={[styles.dot, styles.railDot, { backgroundColor: railStatusDotColor }]} />
              ) : null}
              <Text
                style={[
                  styles.railDelayText,
                  railStatus.tone === 'warn' ? { color: REMOTE_SCREEN_COLORS.slow } : null,
                ]}
                numberOfLines={2}
                maxFontSizeMultiplier={1.2}
              >
                {railStatus.text}
              </Text>
            </View>
          )}

          <GlassCircleButton
            testID="viewer-displays-button"
            accessibilityLabel={RemoteScreenCopy.displays}
            onPress={onOpenDisplays}
            disabled={opening || !canPickSource}
            style={styles.railIconGapTop}
          >
            <RemoteScreenIcon name="device-desktop" size={20} color={appearance.foreground} />
          </GlassCircleButton>

          <GlassCircleButton
            testID="viewer-sound-button"
            accessibilityLabel={soundOn ? RemoteScreenCopy.soundOff : RemoteScreenCopy.soundOn}
            onPress={onToggleSound}
            disabled={opening || (!soundOffered && !soundOn)}
            style={styles.railIconGap}
          >
            <RemoteScreenIcon name={soundOn ? 'volume' : 'volume-off'} size={20} color={appearance.foreground} />
          </GlassCircleButton>

          <View style={styles.railSpacer} pointerEvents="none" />

          {!opening ? landscapeExtraLeftButton : null}

          {!opening && isZoomed ? (
            <RailButton
              testID="viewer-fit-button"
              label={RemoteScreenCopy.fit}
              icon="arrows-minimize"
              iconSize={19}
              onPress={onFit}
              style={hasBottomButtons ? styles.railButtonGap : undefined}
            />
          ) : null}

          {!opening && bottomMode === 'mic' ? (
            landscapeMicRail
          ) : !opening && (bottomMode === 'control' || bottomMode === 'ask') ? (
            <RailButton
              testID="viewer-take-control-button"
              label={bottomMode === 'ask' ? RemoteScreenCopy.railAsk : RemoteScreenCopy.railControl}
              accessibilityLabel={
                bottomMode === 'ask'
                  ? RemoteScreenCopy.viewOnlyDeck.askForControl
                  : RemoteScreenCopy.viewOnlyDeck.takeControl
              }
              icon="pointer"
              iconSize={19}
              disabled={takingControl}
              onPress={onTakeOrAskControl}
            />
          ) : bottomMode === 'trackpad' ? (
            <>
              <RailButton
                testID="trackpad-right-click"
                label={RemoteScreenCopy.trackpad.rightShort}
                icon="mouse-2"
                iconSize={19}
                accessibilityLabel={RemoteScreenCopy.trackpad.rightClick}
                disabled={opening}
                onPress={onRightClick}
                style={styles.railButtonGap}
              />
              <RailButton
                testID="trackpad-drag-button"
                label={dragHeld ? RemoteScreenCopy.trackpad.release : RemoteScreenCopy.trackpad.drag}
                icon="hand-grab"
                iconSize={20}
                active={dragHeld}
                disabled={opening}
                onPress={onToggleDrag}
              />
            </>
          ) : null}
        </View>

        {/* Right rail: 5-item vertical bar matching portrait bottom bar. */}
        <View
          testID="viewer-right-rail"
          pointerEvents="box-none"
          style={[styles.railRight, { right: layout.rightRailRight }]}
        >
          <View style={styles.vbar}>
            {barItems.map((item) => {
              const disabled = opening || ((viewOnly || isStale || controlHolderName !== null) && item.id !== 'controls');
              const selected = !disabled && activeTab === item.id;
              const iconColor = selected ? appearance.accent : appearance.foreground;
              return (
                <Pressable
                  key={item.id}
                  testID={`viewer-tab-${item.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => onSelectTab(item.id)}
                  style={({ pressed }) => [
                    styles.vbarItem,
                    selected && styles.barItemActive,
                    pressed && !selected && !disabled && styles.barItemPressed,
                    disabled && styles.barItemDimmed,
                  ]}
                >
                  {item.renderIcon(iconColor)}
                  <Text
                    style={styles.vbarLabel}
                    numberOfLines={1}
                    maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
                  >
                    {item.label}
                  </Text>
                  {item.id === 'voice' && voiceLive ? <View style={styles.liveDot} /> : null}
                  {item.id === 'controls' && transfersActive ? (
                    <View style={[styles.transferDot, { backgroundColor: appearance.accent }]} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </>
    );
  }

  // Portrait layout
  const rightButtonCount = isZoomed ? 2 : 1;
  // Reserve symmetrical room so the centered pill never overlaps Close on the left or Fit+Sound on the right.
  const pillMaxWidth = Math.max(
    140,
    layout.width - layout.leftInset - layout.rightInset - 24 - 44 - rightButtonCount * 44 - (rightButtonCount + 1) * 8 - 8,
  );
  const touchHintTop =
    layout.pictureTop + Math.round((layout.touchPictureFrame.h + layout.portraitPictureHeight) / 2) + 16;

  return (
    <>
      {/* Portrait header: Close, centered computer pill, optional Fit, Sound. */}
      <View
        testID="viewer-header"
        pointerEvents="box-none"
        style={[
          styles.header,
          {
            top: layout.headerTop,
            left: layout.leftInset + REMOTE_SCREEN_LAYOUT.headerSideGap,
            right: layout.rightInset + REMOTE_SCREEN_LAYOUT.headerSideGap,
          },
        ]}
      >
        <GlassCircleButton
          testID="viewer-close-button"
          accessibilityLabel={RemoteScreenCopy.close}
          onPress={onClose}
        >
          <RemoteScreenIcon name="x" size={20} color={appearance.foreground} />
        </GlassCircleButton>

        <View style={styles.headerCenterSlot} pointerEvents="box-none">
          <Pressable
            testID="viewer-computer-pill"
            accessibilityRole="button"
            accessibilityLabel={`${titleText}, ${secondLine}`}
            disabled={opening || !canPickSource}
            onPress={onOpenDisplays}
            style={({ pressed }) => [
              styles.computerPill,
              { maxWidth: pillMaxWidth },
              pressed && !opening && canPickSource && styles.glassPressed,
            ]}
          >
            <View style={styles.pillTextCol}>
              <Text style={styles.pillTitle} numberOfLines={1} maxFontSizeMultiplier={1.25}>
                {titleText}
              </Text>
              <View style={styles.pillSubRow}>
                {statusLine.kind === 'mic' ? (
                  <MicHeaderStatus visible />
                ) : (
                  <>
                    {statusLine.showDot ? <View style={[styles.dot, { backgroundColor: dotColor }]} /> : null}
                    <Text
                      style={[
                        styles.pillSub,
                        statusLine.tone === 'warn' && statusOverride === null
                          ? { color: REMOTE_SCREEN_COLORS.slow }
                          : null,
                      ]}
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.25}
                    >
                      {statusLine.text}
                    </Text>
                  </>
                )}
              </View>
            </View>
            {canPickSource ? (
              <RemoteScreenIcon name="chevron-down" size={15} color={fg55} strokeWidth={2.2} />
            ) : null}
          </Pressable>
        </View>

        <View style={styles.headerRightGroup} pointerEvents="box-none">
          {!opening && isZoomed ? (
            <GlassCircleButton
              testID="viewer-fit-button"
              accessibilityLabel={RemoteScreenCopy.fit}
              onPress={onFit}
            >
              <Text style={styles.fitLabel} maxFontSizeMultiplier={1.2}>
                {RemoteScreenCopy.fit}
              </Text>
            </GlassCircleButton>
          ) : null}

          <GlassCircleButton
            testID="viewer-sound-button"
            accessibilityLabel={soundOn ? RemoteScreenCopy.soundOff : RemoteScreenCopy.soundOn}
            onPress={onToggleSound}
            disabled={opening || (!soundOffered && !soundOn)}
          >
            <RemoteScreenIcon name={soundOn ? 'volume' : 'volume-off'} size={20} color={appearance.foreground} />
          </GlassCircleButton>
        </View>
      </View>

      {/* Portrait Touch mode hint below the centered computer picture (first 5 sessions, unzoomed only). */}
      {!opening && mode === 'touch' && !viewOnly && !isStale && !isZoomed && showTouchHint && !hideBottomBar ? (
        <View
          pointerEvents="none"
          style={[
            styles.touchHintWrap,
            {
              top: Math.min(touchHintTop, layout.height - layout.deckBottom - 44),
              left: layout.leftInset + 24,
              right: layout.rightInset + 24,
            },
          ]}
        >
          <Text style={styles.touchHintText}>{RemoteScreenCopy.touch.hintTop}</Text>
          <Text style={styles.touchHintText}>{RemoteScreenCopy.touch.hintBottom}</Text>
        </View>
      ) : null}

      {/* Portrait View-only deck. Hidden when another device holds control (ReconnectOverlay owns that card). */}
      {!opening && viewOnly && controlHolderName === null && !isStale && !hideBottomBar ? (() => {
        const defaultBody = RemoteScreenCopy.viewOnlyDeck.body(computerName);
        const effectiveAskStatus: ControlAskStatus =
          controlAskStatus !== 'idle' ? controlAskStatus : controlRequestState;
        const askCopy = hostReadOnly
          ? resolveAskControlCopy(effectiveAskStatus, computerName, defaultBody)
          : null;
        return (
          <DeckCard
            testID="viewer-view-only-deck"
            style={[
              styles.viewOnlyDeck,
              {
                top: layout.deckTop,
                bottom: layout.deckBottom,
                left: layout.leftInset + 12,
                right: layout.rightInset + 12,
              },
            ]}
          >
            <RemoteScreenIcon name="eye" size={38} color={fg74} strokeWidth={1.5} />
            <Text style={styles.viewOnlyTitle}>{RemoteScreenCopy.viewOnlyDeck.title}</Text>
            <Text style={styles.viewOnlyBody}>{askCopy !== null ? askCopy.body : defaultBody}</Text>
            <DeckButton
              testID="viewer-take-control-button"
              label={askCopy !== null ? askCopy.buttonLabel : RemoteScreenCopy.viewOnlyDeck.takeControl}
              disabled={askCopy?.disabled === true}
              variant="primary"
              onPress={onTakeOrAskControl}
              style={styles.viewOnlyButton}
            />
          </DeckCard>
        );
      })() : null}

      {/* Portrait bottom bar (5 items, matching sessions-screen/BottomBar.tsx). */}
      {!hideBottomBar ? (
        <View
          testID="viewer-bottom-bar"
          style={[
            styles.bottomBar,
            {
              bottom: layout.barBottom,
              left: layout.leftInset + REMOTE_SCREEN_LAYOUT.barSideGap,
              right: layout.rightInset + REMOTE_SCREEN_LAYOUT.barSideGap,
            },
          ]}
        >
          {barItems.map((item) => {
            const disabled = opening || ((viewOnly || isStale || controlHolderName !== null) && item.id !== 'controls');
            const selected = !disabled && activeTab === item.id;
            const iconColor = selected ? appearance.accent : appearance.foreground;
            return (
              <Pressable
                key={item.id}
                testID={`viewer-tab-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => onSelectTab(item.id)}
                style={({ pressed }) => [
                  styles.barItem,
                  selected && styles.barItemActive,
                  pressed && !selected && !disabled && styles.barItemPressed,
                  disabled && styles.barItemDimmed,
                ]}
              >
                {item.renderIcon(iconColor)}
                <Text
                  style={styles.barLabel}
                  numberOfLines={1}
                  maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
                >
                  {item.label}
                </Text>
                {item.id === 'voice' && voiceLive ? <View style={styles.liveDot} /> : null}
                {item.id === 'controls' && transfersActive ? (
                  <View style={[styles.transferDot, { backgroundColor: appearance.accent }]} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    header: {
      position: 'absolute',
      height: REMOTE_SCREEN_LAYOUT.headerHeight,
      flexDirection: 'row',
      alignItems: 'center',
      gap: REMOTE_SCREEN_LAYOUT.headerGap,
      zIndex: 20,
    },
    headerCenterSlot: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerRightGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: REMOTE_SCREEN_LAYOUT.headerGap,
    },
    computerPill: {
      height: REMOTE_SCREEN_LAYOUT.headerHeight,
      borderRadius: 22,
      paddingLeft: 18,
      paddingRight: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: REMOTE_SCREEN_COLORS.glassBorder,
    },
    glassPressed: {
      backgroundColor: REMOTE_SCREEN_COLORS.glassFillPressed,
    },
    pillTextCol: {
      alignItems: 'center',
      flexShrink: 1,
    },
    pillTitle: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 17,
      fontWeight: '600',
    },
    pillSubRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 1,
    },
    pillSub: {
      // React Native items do not shrink by default, so without this the line would run past the
      // pill instead of ending in "…" when zoomed in or at large text sizes.
      flexShrink: 1,
      color: fg74,
      fontSize: 11.5,
      lineHeight: 14,
      fontWeight: '400',
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    fitLabel: {
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '600',
    },
    touchHintWrap: {
      position: 'absolute',
      alignItems: 'center',
      zIndex: 12,
    },
    touchHintText: {
      color: fg55,
      fontSize: 13,
      lineHeight: 19,
      textAlign: 'center',
    },
    viewOnlyDeck: {
      position: 'absolute',
      zIndex: 14,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 34,
      gap: 6,
    },
    viewOnlyTitle: {
      color: appearance.foreground,
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '600',
      marginTop: 8,
      textAlign: 'center',
    },
    viewOnlyBody: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    viewOnlyButton: {
      marginTop: 16,
      paddingHorizontal: 26,
    },
    bottomBar: {
      position: 'absolute',
      height: REMOTE_SCREEN_LAYOUT.barHeight,
      borderRadius: REMOTE_SCREEN_LAYOUT.barRadius,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      flexDirection: 'row',
      padding: 4,
      gap: 2,
      zIndex: 20,
      shadowColor: '#000000',
      shadowOpacity: 0.35,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 8,
    },
    barItem: {
      position: 'relative',
      flex: 1,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    barItemActive: {
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
    },
    barItemPressed: {
      backgroundColor: 'rgba(255,255,255,0.06)',
    },
    barItemDimmed: {
      opacity: 0.36,
    },
    barLabel: {
      color: appearance.foreground,
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '500',
    },
    liveDot: {
      position: 'absolute',
      top: 6,
      right: '50%',
      marginRight: -17,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: REMOTE_SCREEN_COLORS.live,
      borderWidth: 2,
      borderColor: appearance.card,
    },
    transferDot: {
      position: 'absolute',
      top: 6,
      right: '50%',
      marginRight: -16,
      width: 7,
      height: 7,
      borderRadius: 3.5,
      borderWidth: 1.5,
      borderColor: appearance.card,
    },
    railLeft: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: REMOTE_SCREEN_LAYOUT.railWidth,
      paddingTop: 16,
      paddingBottom: 20,
      alignItems: 'center',
      zIndex: 20,
    },
    railDelay: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      marginTop: 7,
      width: REMOTE_SCREEN_LAYOUT.railWidth + 6,
    },
    railDot: {
      flexShrink: 0,
    },
    railDelayText: {
      flexShrink: 1,
      color: fg74,
      fontSize: 11,
      lineHeight: 13.5,
      textAlign: 'center',
    },
    railIconGapTop: {
      marginTop: 9,
    },
    railIconGap: {
      marginTop: 8,
    },
    railSpacer: {
      flex: 1,
    },
    railButtonGap: {
      marginBottom: 8,
    },
    railRight: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: REMOTE_SCREEN_LAYOUT.railWidth,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 20,
    },
    vbar: {
      width: REMOTE_SCREEN_LAYOUT.railBarWidth,
      borderRadius: REMOTE_SCREEN_LAYOUT.barRadius,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      padding: 4,
      gap: 2,
    },
    vbarItem: {
      position: 'relative',
      height: REMOTE_SCREEN_LAYOUT.railBarItemHeight,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    vbarLabel: {
      color: appearance.foreground,
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '500',
      letterSpacing: -0.2,
    },
  });
};
