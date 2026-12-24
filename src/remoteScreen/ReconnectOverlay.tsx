/**
 * Reconnect, locked-computer and host-stopped overlays for Remote screen.
 * Built exclusively on `src/remoteScreen/ui/` primitives.
 * Rules:
 * - Lost (`reconnecting`): blanks the picture box immediately (`#0B0D10`) so no stale pixels stay
 *   visible; after 60 s switches to "Couldn't reach <computer>" with Try again; the header's X closes.
 * - Stopped on computer (`stopped`): full-screen `#000` state keyed by `lastStopReason` with
 *   bottom 50 pt stacked buttons.
 */

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import type { Appearance } from '../theme/useAppearance';
import type { RemoteScreenProblem } from './api';
import { localizedProblem } from './problemReport';
import { RemoteScreenSecurityCopy, resolveStoppedStateCopy } from './securityCopy';
import type { SecurityOverlayMode } from './sessionState';
import {
  DeckButton,
  DeckCard,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
  viewerFg55,
  viewerFg74,
  type RemoteScreenLayoutMetrics,
} from './ui';

/** After 60 s of reconnecting without an answer, switch to "Couldn't reach <computer>". */
export const RECONNECT_TIMEOUT_MS = 60_000;

export type ReconnectOverlayMode = SecurityOverlayMode;

export type ReconnectOverlayProps = {
  mode: ReconnectOverlayMode | null;
  computerName: string;
  /** The screen's own layout: it knows the shape of the computer's picture, which decides where the cards go. */
  layout: RemoteScreenLayoutMetrics;
  /** Seconds within which the computer lets go of held input (`releaseSecondsFrom`); null: it doesn't say. */
  releaseSeconds?: number | null;
  /** The computer's idle timeout, for the idle-timeout end card. */
  idleTimeoutSecs?: number | null;
  /** The computer said after this session that it will ask again; the end card then says so. */
  asksAgainNextTime?: boolean;
  /** The screen helper there ended by itself: its own words and report on the end card. */
  stopProblem?: RemoteScreenProblem | null;
  reportCopied?: boolean;
  onCopyReport?: (report: string) => void;
  /** The locked card names Keep the screen from locking (awayModel.ts `suggestsKeepScreenUnlocked`). */
  suggestKeepScreenUnlocked?: boolean;
  /** Override timeout duration (ms) for tests; defaults to 60 000 ms. */
  reconnectTimeoutMs?: number;
  /** Called on Try again / Ask again / Open again (reconnect timeout or stopped state). */
  onRetry?: () => void;
  /** Called on Done. */
  onClose: () => void;
  testID?: string;
};

export default function ReconnectOverlay({
  mode,
  computerName,
  layout,
  releaseSeconds = null,
  idleTimeoutSecs = null,
  asksAgainNextTime = false,
  stopProblem = null,
  reportCopied = false,
  onCopyReport,
  suggestKeepScreenUnlocked = false,
  reconnectTimeoutMs = RECONNECT_TIMEOUT_MS,
  onRetry,
  onClose,
  testID,
}: ReconnectOverlayProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [autoTimedOut, setAutoTimedOut] = useState(false);

  const isReconnecting = mode?.kind === 'reconnecting';
  const explicitTimedOut = mode?.kind === 'reconnecting' && mode.timedOut === true;

  useEffect(() => {
    if (!isReconnecting || explicitTimedOut) {
      setAutoTimedOut(false);
      return;
    }
    setAutoTimedOut(false);
    const timer = setTimeout(() => setAutoTimedOut(true), reconnectTimeoutMs);
    return () => clearTimeout(timer);
  }, [isReconnecting, explicitTimedOut, reconnectTimeoutMs]);

  if (mode === null) return null;

  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);

  // Full-screen stopped state
  if (mode.kind === 'stopped') {
    const copy = resolveStoppedStateCopy(mode.reason, computerName, { idleTimeoutSecs, asksAgainNextTime });
    const problem = mode.reason === 'helperExited' && stopProblem !== null ? localizedProblem(stopProblem) : null;
    return (
      <View
        testID={testID ?? 'remote-screen-stopped-overlay'}
        style={[
          styles.fullScreen,
          {
            paddingTop: layout.headerTop,
            paddingBottom: Math.max(layout.bottomInset, 16) + 8,
            paddingLeft: layout.leftInset + 16,
            paddingRight: layout.rightInset + 16,
          },
        ]}
        accessibilityViewIsModal
      >
        <View style={styles.stoppedCenter}>
          <RemoteScreenIcon name="screen-share-off" size={42} color={fg74} strokeWidth={1.5} />
          <Text style={styles.stoppedTitle} accessibilityRole="header">
            {problem?.title ?? copy.title}
          </Text>
          <Text style={styles.stoppedBody}>{problem?.steps ?? copy.body}</Text>
        </View>

        <View style={styles.stoppedButtons}>
          {copy.primaryLabel !== null && onRetry !== undefined ? (
            <DeckButton
              label={copy.primaryLabel}
              variant="primary"
              radius={14}
              onPress={onRetry}
              style={styles.stoppedButton}
              testID="remote-screen-stopped-primary"
            />
          ) : null}
          {problem !== null && problem.fixSteps !== '' && onCopyReport !== undefined ? (
            <DeckButton
              label={reportCopied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyReport}
              variant="neutral"
              radius={14}
              onPress={() => onCopyReport(problem.fixSteps)}
              style={styles.stoppedButton}
              testID="remote-screen-stopped-copy-report"
            />
          ) : null}
          <DeckButton
            label={copy.secondaryLabel}
            variant="neutral"
            radius={14}
            onPress={onClose}
            style={styles.stoppedButton}
            testID="remote-screen-stopped-done"
          />
        </View>
      </View>
    );
  }

  // Link lost / reconnecting (blanks the picture stage immediately so no stale frame remains)
  if (mode.kind === 'reconnecting') {
    const timedOut = explicitTimedOut || autoTimedOut;
    const picFrame = layout.isLandscape ? layout.landscapePictureFrame : layout.trackpadPictureFrame;
    const cardPositionStyle = layout.isLandscape
      ? [
          styles.landscapePanel,
          {
            right: layout.panelRight,
            top: REMOTE_SCREEN_LAYOUT.panelVerticalMargin + layout.topInset,
            bottom: REMOTE_SCREEN_LAYOUT.panelVerticalMargin + layout.bottomInset,
          },
        ]
      : [
          styles.portraitDeck,
          {
            top: layout.deckTop,
            bottom: layout.deckBottom,
            left: layout.leftInset + REMOTE_SCREEN_LAYOUT.deckGap,
            right: layout.rightInset + REMOTE_SCREEN_LAYOUT.deckGap,
          },
        ];

    return (
      <View testID={testID ?? 'remote-screen-reconnecting-overlay'} style={styles.layer} pointerEvents="box-none">
        {/* Blank dark picture stage: hides stale video pixels immediately on link loss. */}
        <View
          testID="remote-screen-blank-stage"
          style={[
            styles.blankStage,
            {
              left: picFrame.x,
              top: picFrame.y,
              width: picFrame.w,
              height: picFrame.h,
            },
          ]}
          pointerEvents="auto"
        >
          {timedOut ? (
            <RemoteScreenIcon name="screen-share-off" size={36} color={fg55} strokeWidth={1.5} />
          ) : (
            <ActivityIndicator size="large" color={fg74} />
          )}
        </View>

        <DeckCard style={[styles.infoCard, cardPositionStyle]} pointerEvents="auto">
          <Text style={styles.cardTitle} accessibilityRole="header">
            {timedOut
              ? RemoteScreenSecurityCopy.reconnectTimeoutTitle(computerName)
              : RemoteScreenSecurityCopy.reconnectingTitle(computerName)}
          </Text>
          <Text style={styles.cardBody}>
            {timedOut
              ? RemoteScreenSecurityCopy.reconnectTimeoutBody
              : RemoteScreenSecurityCopy.reconnectingBody(computerName, releaseSeconds ?? null)}
          </Text>
          {timedOut && onRetry !== undefined ? (
            <View style={styles.timeoutButtons}>
              <DeckButton
                label={RemoteScreenSecurityCopy.tryAgain}
                variant="primary"
                onPress={onRetry}
                style={styles.actionButton}
                testID="remote-screen-reconnect-retry"
              />
            </View>
          ) : null}
        </DeckCard>
      </View>
    );
  }

  // Computer lock screen: replace the lower deck (or side panel in landscape) with the locked card
  // while leaving the live lock-screen picture visible above.
  const cardPositionStyle = layout.isLandscape
    ? [
        styles.landscapePanel,
        {
          right: layout.panelRight,
          top: REMOTE_SCREEN_LAYOUT.panelVerticalMargin + layout.topInset,
          bottom: REMOTE_SCREEN_LAYOUT.panelVerticalMargin + layout.bottomInset,
        },
      ]
    : [
        styles.portraitDeck,
        {
          top: layout.deckTop,
          bottom: layout.deckBottom,
          left: layout.leftInset + REMOTE_SCREEN_LAYOUT.deckGap,
          right: layout.rightInset + REMOTE_SCREEN_LAYOUT.deckGap,
        },
      ];

  return (
    <View testID={testID ?? 'remote-screen-computer-locked-overlay'} style={styles.layer} pointerEvents="box-none">
      <DeckCard style={[styles.infoCard, cardPositionStyle]} pointerEvents="auto">
        <RemoteScreenIcon name="lock" size={38} color={fg74} strokeWidth={1.5} />
        <Text style={[styles.cardTitle, styles.cardTitleWithIcon]} accessibilityRole="header">
          {RemoteScreenSecurityCopy.computerLockedTitle}
        </Text>
        <Text style={styles.cardBody}>
          {RemoteScreenSecurityCopy.computerLockedBody(computerName, suggestKeepScreenUnlocked)}
        </Text>
      </DeckCard>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    layer: {
      ...StyleSheet.absoluteFill,
      zIndex: 20,
    },
    blankStage: {
      position: 'absolute',
      backgroundColor: '#0B0D10',
      alignItems: 'center',
      justifyContent: 'center',
    },
    portraitDeck: {
      position: 'absolute',
    },
    landscapePanel: {
      position: 'absolute',
      width: REMOTE_SCREEN_LAYOUT.panelWidth,
      borderRadius: REMOTE_SCREEN_LAYOUT.sheetRadius,
    },
    infoCard: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 28,
      paddingVertical: 24,
      gap: 6,
    },
    cardTitle: {
      fontSize: 18,
      lineHeight: 24,
      fontWeight: '700',
      color: appearance.foreground,
      textAlign: 'center',
    },
    cardTitleWithIcon: {
      marginTop: 10,
    },
    cardBody: {
      fontSize: 14,
      lineHeight: 20,
      color: viewerFg74(appearance),
      textAlign: 'center',
      maxWidth: 280,
    },
    timeoutButtons: {
      marginTop: 18,
      width: '100%',
      maxWidth: 260,
      gap: 8,
    },
    actionButton: {
      width: '100%',
    },
    fullScreen: {
      ...StyleSheet.absoluteFill,
      // Stay below ViewerDialog / EndSessionSheet (`zIndex: 32`) so closing dialogs are never trapped.
      zIndex: 30,
      elevation: 30,
      backgroundColor: REMOTE_SCREEN_COLORS.page,
      justifyContent: 'space-between',
    },
    stoppedCenter: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
      gap: 6,
    },
    stoppedTitle: {
      marginTop: 14,
      fontSize: 20,
      lineHeight: 26,
      fontWeight: '700',
      color: appearance.foreground,
      textAlign: 'center',
    },
    stoppedBody: {
      fontSize: 15,
      lineHeight: 21,
      color: viewerFg55(appearance),
      textAlign: 'center',
      maxWidth: 300,
    },
    stoppedButtons: {
      width: '100%',
      maxWidth: 420,
      alignSelf: 'center',
      gap: 8,
    },
    stoppedButton: {
      height: 50,
      width: '100%',
    },
  });
