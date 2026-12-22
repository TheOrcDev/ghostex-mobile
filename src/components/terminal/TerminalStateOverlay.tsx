/**
 * Connection-state overlays over the terminal area (terminal-screen.md §1):
 * opening → spinner + "Connecting...", failed → triangle + "Connection
 * Failed" + error caption + Retry, closed → "Disconnected" + Reconnect.
 * Returns null while the tab is open, except while its terminal is still catching up after being shown
 * (`catchingUp`, `useTerminalCatchUpStore` in zmxDisplay.ts): then it keeps the terminal covered, with the spinner only,
 * so the history streaming in is not seen scrolling past (ghostex-mobile #149). It uses the terminal's background and readable ink. In the iPhone Duo's
 * laptop pose its content stands above the fold (`contentBottom`), so Retry and Reconnect stay clear of it.
 *
 * CDXC:Mobile 2026-11-29 DECISION:
 * User (2026-11-29, on a session showing "Disconnected"): "Allow swiping left or right in mobile app in this case (to
 * switch to another session". Every state this screen shows (Connecting, Connection Failed, Disconnected, and any
 * added later) swipes to the neighbouring tab across its whole area exactly as a chat's transcript does
 * (`TabSwipeView`, `swipe`), not only from the 32pt edge strips (`EdgeSwipeZones`); Retry and Reconnect still take a
 * tap.
 */

import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedText } from '../../broadcast/wasmMask';
import { TabSwipeView, type TabSwipe } from '../../chat/native/TabSwipe';
import { ConnectionsCopy, FailureCopy } from '../../copy';
import type { TerminalTab } from '../../terminal/sessions';
import { GhostexPalette, GhostexRadii, neutralButtonFills } from '../../theme/palette';
import { useTerminalColours } from '../../theme/useTerminalColours';
import { WarningTriangleIcon } from './icons';

export type TerminalStateOverlayProps = {
  tab: TerminalTab;
  /** Failure caption already summarized for humans. */
  errorCaption: string | null;
  onRetry: () => void;
  onReconnect: () => void;
  /** Replaces the computer's connection; offered while the computer is out of channels for this tab. */
  onResetConnection?: () => void;
  /** Points at the area's bottom the content keeps clear of (the laptop pose's lower half); 0 elsewhere. */
  contentBottom?: number;
  /** A sideways swipe anywhere on this screen goes to the previous or next tab (`TabSwipe.tsx`); null: no swipe. */
  swipe?: TabSwipe | null;
  /** The open terminal is still catching up after being shown: covered until it shows at the bottom. */
  catchingUp?: boolean;
};

export default function TerminalStateOverlay({
  tab,
  errorCaption,
  onRetry,
  onReconnect,
  onResetConnection,
  contentBottom = 0,
  swipe = null,
  catchingUp = false,
}: TerminalStateOverlayProps) {
  const { chrome } = useTerminalColours();
  const shownErrorCaption = useWasmMaskedText(errorCaption ?? '');
  if (tab.state === 'open' && !catchingUp) return null;
  const fills = neutralButtonFills(chrome.light);
  const muted = { color: chrome.muted };
  const ink = { color: chrome.foreground };
  // The computer refused this terminal a channel: it is busy, not unreachable (src/remote/channelPressure.ts).
  const busy = tab.state === 'failed' && tab.error === FailureCopy.channelsBusy;

  return (
    <View style={[styles.overlay, { backgroundColor: chrome.background }]} pointerEvents="auto">
      <TabSwipeView swipe={swipe} entranceKey={tab.sessionKey}>
        <View style={[styles.content, contentBottom > 0 && { paddingBottom: contentBottom }]}>
          {(tab.state === 'opening' || tab.state === 'detached') && (
            <View style={styles.stack}>
              <ActivityIndicator size="small" color={chrome.muted} />
              <Text style={[styles.secondaryText, muted]}>Connecting...</Text>
            </View>
          )}
          {tab.state === 'open' && <ActivityIndicator size="small" color={chrome.muted} />}
          {tab.state === 'failed' && (
            <View style={styles.stack}>
              <WarningTriangleIcon size={40} color={GhostexPalette.DANGER} />
              <Text style={[styles.headline, ink]}>{busy ? 'Computer is busy' : 'Connection Failed'}</Text>
              {shownErrorCaption.length > 0 && (
                <Text style={[styles.caption, muted]}>{shownErrorCaption}</Text>
              )}
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [styles.button, { backgroundColor: pressed ? fills.pressed : fills.rest }]}
                onPress={onRetry}
              >
                <Text style={[styles.buttonLabel, ink]}>Retry</Text>
              </Pressable>
              {busy && onResetConnection !== undefined ? (
                <Pressable
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.button, { backgroundColor: pressed ? fills.pressed : fills.rest }]}
                  onPress={onResetConnection}
                >
                  <Text style={[styles.buttonLabel, ink]}>{ConnectionsCopy.resetConnection}</Text>
                </Pressable>
              ) : null}
            </View>
          )}
          {tab.state === 'closed' && (
            <View style={styles.stack}>
              <Text style={[styles.headline, ink]}>Disconnected</Text>
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [styles.button, { backgroundColor: pressed ? fills.pressed : fills.rest }]}
                onPress={onReconnect}
              >
                <Text style={[styles.buttonLabel, ink]}>Reconnect</Text>
              </Pressable>
            </View>
          )}
        </View>
      </TabSwipeView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stack: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 32,
  },
  secondaryText: {
    fontSize: 15,
  },
  headline: {
    fontSize: 17,
    fontWeight: '600',
  },
  caption: {
    fontSize: 13,
    textAlign: 'center',
  },
  button: {
    marginTop: 4,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: GhostexRadii.card,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
});
