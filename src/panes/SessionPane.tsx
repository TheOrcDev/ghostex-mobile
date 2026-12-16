/**
 * An agent session's terminal in a pane: the native terminal view at the size the pane's body has without the
 * keyboard (its grid stays while the keyboard comes and goes, and while the divider is dragged until it is let go),
 * sliding over what the keyboard rules take from the pane the way the full-screen terminal slides
 * (`terminalSlideOffset`: the bottom row above the cover, the cursor row wins), with the session's connection state
 * over it and, in the pane typed into last, the "not sent" sign above what covers its bottom. The terminal's own
 * gestures (selection, scrolling, pinch) stay inside it: nothing here takes a touch.
 */

import { useEffect, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';

import { GhostexNative, GhostexTerminalView } from '../../modules/ghostex-native/src';
import { maskScreenText, useKnownMaskValues } from '../broadcast/mask';
import BroadcastCover from '../components/common/BroadcastCover';
import DemoTerminalView from '../demo/DemoTerminalView';
import { isDemoMachineId } from '../demo/identity';
import NotSentSign from '../components/terminal/NotSentSign';
import TerminalStateOverlay from '../components/terminal/TerminalStateOverlay';
import { terminalSlideOffset } from '../components/terminal/terminalKeyboardSlide';
import { summarizeFailure } from '../inventory/client';
import { useInventoryStore } from '../inventory/store';
import { useMachinesStore } from '../machines/store';
import { sessionProjectIdFor } from '../screens/terminal-screen/session-lookups';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { useTerminalStore } from '../terminal/sessions';
import { useOpenMachineLink } from '../webPreview/useOpenMachineLink';
import type { PaneSize } from './geometry';

export type SessionPaneProps = {
  sessionKey: string;
  /** The terminal's size: the pane's body without the keyboard. */
  view: PaneSize;
  /** How much of its height the keyboard rules take from the pane. */
  covered: number;
  /** The pane tapped last: its cursor is drawn filled, the other's hollow. */
  active: boolean;
};

export default function SessionPane({ sessionKey, view, covered, active }: SessionPaneProps) {
  const tab = useTerminalStore((state) => state.tabs.find((entry) => entry.sessionKey === sessionKey) ?? null);
  const broadcastMode = useBroadcastMode();
  const known = useKnownMaskValues();
  const projectId = useInventoryStore((state) =>
    sessionProjectIdFor(tab, tab === null ? undefined : state.inventoriesByMachineId[tab.machineId]?.summary),
  );
  const openMachineLink = useOpenMachineLink();
  const [caretTop, setCaretTop] = useState<number | null>(null);
  const [notSentHeight, setNotSentHeight] = useState(0);
  const computer = useMachinesStore((state) =>
    tab === null ? null : (state.machines.find((machine) => machine.id === tab.machineId)?.name ?? null),
  );
  const detached = tab?.state === 'detached';

  // A session last shown in its Chat View has no terminal yet; showing it in a pane attaches it.
  useEffect(() => {
    if (detached) void useTerminalStore.getState().ensureTerminalAttached(sessionKey);
  }, [detached, sessionKey]);

  if (tab === null) return null;
  if (isDemoMachineId(tab.machineId)) {
    return (
      <DemoTerminalView
        sessionId={tab.ghostexSessionId ?? sessionKey}
        // Its typing row stays above the keyboard: it uses the pane's visible height (ghostex-mobile#28 review).
        style={[styles.terminal, { width: view.width, height: Math.max(0, view.height - covered) }]}
      />
    );
  }
  const offset = terminalSlideOffset(caretTop, view.height, covered);
  // The sign stands 16 pt above what covers the pane's bottom, at the pane's right edge, as the round buttons do.
  const notSentBottom = covered + 16;
  const nativeTerminalMasking =
    typeof GhostexNative.supportsTerminalMasking === 'function' && GhostexNative.supportsTerminalMasking();
  const terminalCovered = broadcastMode && !nativeTerminalMasking;
  const rawError = tab.error !== undefined ? summarizeFailure(tab.error, true) : null;
  const errorCaption = rawError !== null && broadcastMode ? maskScreenText(rawError, known) : rawError;
  return (
    <>
      <GhostexTerminalView
        sessionKey={sessionKey}
        style={[styles.terminal, { width: view.width, height: view.height, top: -offset }]}
        onCaretChange={Platform.OS === 'ios' ? ({ nativeEvent }) => setCaretTop(nativeEvent.top) : undefined}
        onOpenUrl={({ nativeEvent }) => openMachineLink(tab.machineId, nativeEvent.url, { projectId })}
        {...(Platform.OS === 'ios' ? { paneFocus: active } : {})}
      />
      {terminalCovered ? <BroadcastCover kind="terminal" /> : null}
      <TerminalStateOverlay
        tab={tab}
        errorCaption={errorCaption}
        onRetry={() => void useTerminalStore.getState().reopenTab(sessionKey)}
        onReconnect={() => void useTerminalStore.getState().reopenTab(sessionKey)}
        onResetConnection={() => void useInventoryStore.getState().retryMachine(tab.machineId)}
        contentBottom={active && notSentHeight > 0 ? notSentBottom + notSentHeight + 12 : 0}
      />
      {active ? (
        <NotSentSign tab={tab} computer={computer} bottom={notSentBottom} side="right" onHeight={setNotSentHeight} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  terminal: {
    position: 'absolute',
    left: 0,
  },
});
