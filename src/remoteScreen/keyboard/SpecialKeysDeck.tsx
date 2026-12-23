/**
 * Keyboard-sized keys page (`SpecialKeysDeck`): takes the exact place and height of the phone's
 * system keyboard beneath the persistent `KeyboardAccessory` strip and holds only the keys the
 * strip does not already show:
 * - Portrait: live hint line, `FUNCTION KEYS` (F1–F6, F7–F12), `MOVE AND EDIT` (home, pg up,
 *   pg dn, end, backspace, del), then the red confirmation-gated app keys with their meaning
 *   underneath (`⌘W… Close`, `⌘Q… Quit app`, `⌥⌘Esc… Force quit` on macOS; `Alt+F4… Close`,
 *   `Win+L…` / `Super+L… Lock` on Windows/Linux), a visual split gap, `space`, and `return`.
 * - Landscape: live hint line, `FUNCTION KEYS` (F1–F12 in one row), and `MOVE AND EDIT`
 *   (home..del, space, return) side by side with `ASKS FIRST` (red confirmation-gated app keys).
 */

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  KeyCap,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  ReturnIcon,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg55,
  viewerFg74,
  type RemoteScreenLayoutMetrics,
} from '../ui';
import { RemoteScreenKeyboardCopy } from './copy';
import type { KeyChordController, KeyChordSnapshot } from './KeyChordController';
import { XK, type DangerousShortcutKind } from './keysyms';
import {
  clearTouchPressGuard,
  consumeTouchPress,
  markTouchPressIn,
  scheduleTouchPressOutReset,
  type TouchPressGuardMap,
} from './touchPressGuard';
import {
  KEYBOARD_KEY_GAP,
  computeKeysPageMetrics,
  defaultKeyboardDockHeight,
} from './layout';

const KEY_GAP = KEYBOARD_KEY_GAP;

const F_KEYS_FIRST: readonly { label: string; keysym: number }[] = [
  { label: 'F1', keysym: XK.F1 },
  { label: 'F2', keysym: XK.F2 },
  { label: 'F3', keysym: XK.F3 },
  { label: 'F4', keysym: XK.F4 },
  { label: 'F5', keysym: XK.F5 },
  { label: 'F6', keysym: XK.F6 },
];

const F_KEYS_SECOND: readonly { label: string; keysym: number }[] = [
  { label: 'F7', keysym: XK.F7 },
  { label: 'F8', keysym: XK.F8 },
  { label: 'F9', keysym: XK.F9 },
  { label: 'F10', keysym: XK.F10 },
  { label: 'F11', keysym: XK.F11 },
  { label: 'F12', keysym: XK.F12 },
];

const ALL_F_KEYS = [...F_KEYS_FIRST, ...F_KEYS_SECOND] as const;

export type SpecialKeysDeckProps = {
  visible: boolean;
  /** Exact height of the keyboard area below the strip (matches the OS keyboard height). */
  dockHeight?: number;
  /** Optional explicit layout metrics (matching `ViewerChrome.layout`). */
  layout?: RemoteScreenLayoutMetrics;
  controller: KeyChordController;
  snapshot: KeyChordSnapshot;
  desktopAspect?: number;
  disabled?: boolean;
  testID?: string;
};

export default function SpecialKeysDeck({
  visible,
  dockHeight,
  layout: suppliedLayout,
  controller,
  snapshot,
  desktopAspect,
  disabled = false,
  testID,
}: SpecialKeysDeckProps) {
  const appearance = useRemoteScreenAppearance();
  const measuredLayout = useRemoteScreenLayout(desktopAspect);
  const layout = suppliedLayout ?? measuredLayout;
  const touchedRegularKeysRef = useRef<TouchPressGuardMap>({});
  const wasInteractiveRef = useRef(false);

  const isInteractive = visible && !disabled;
  useEffect(() => {
    if (isInteractive) {
      wasInteractiveRef.current = true;
      return;
    }
    if (wasInteractiveRef.current) {
      wasInteractiveRef.current = false;
      clearTouchPressGuard(touchedRegularKeysRef.current);
      controller.releaseFingerDownInputs();
    }
  }, [isInteractive, controller]);

  useEffect(() => {
    return () => {
      if (wasInteractiveRef.current) {
        wasInteractiveRef.current = false;
        clearTouchPressGuard(touchedRegularKeysRef.current);
        controller.releaseFingerDownInputs();
      }
    };
  }, [controller]);

  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);

  if (!visible) return null;

  const isLandscape = layout.isLandscape;
  const isMac = snapshot.os === 'macos';
  const resolvedDockHeight =
    dockHeight !== undefined && dockHeight > 0 ? dockHeight : defaultKeyboardDockHeight(layout);
  const metrics = computeKeysPageMetrics(layout, resolvedDockHeight);
  const keyHeight = metrics.keyHeight;

  const renderRegularKey = (
    id: string,
    keysym: number,
    accessibilityLabel: string,
    opts?: { label?: string; icon?: ReactNode; flex?: number; repeatable?: boolean },
  ) => {
    const pressedNow = snapshot.pressedKeysyms.includes(keysym);
    return (
      <KeyCap
        key={id}
        testID={`deck-key-${id}`}
        height={keyHeight}
        flex={opts?.flex ?? 1}
        state={pressedNow ? 'pressed' : 'idle'}
        disabled={disabled}
        accessibilityLabel={accessibilityLabel}
        onPressIn={() => {
          markTouchPressIn(touchedRegularKeysRef.current, id);
          controller.keyPressIn(keysym, { repeatable: opts?.repeatable });
        }}
        onPressOut={() => {
          scheduleTouchPressOutReset(touchedRegularKeysRef.current, id);
          controller.keyPressOut(keysym);
        }}
        onPress={() => {
          if (consumeTouchPress(touchedRegularKeysRef.current, id)) return;
          controller.keyPressIn(keysym);
          controller.keyPressOut(keysym);
        }}
      >
        {opts?.icon ?? (
          <Text
            style={[styles.keyLabel, isLandscape && styles.compactLabel, { color: appearance.foreground }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
          >
            {opts?.label ?? id}
          </Text>
        )}
      </KeyCap>
    );
  };

  const renderAskFirstKey = (
    id: string,
    shortcutText: string,
    meaning: string,
    spokenLabel: string,
    kind: DangerousShortcutKind,
    flex = 1,
  ) => (
    <KeyCap
      key={id}
      testID={`deck-danger-${id}`}
      height={keyHeight}
      flex={flex}
      disabled={disabled}
      accessibilityLabel={`${spokenLabel}, ${RemoteScreenKeyboardCopy.asksFirstSpokenSuffix}`}
      onPress={() => controller.triggerDangerousAction(kind)}
      style={styles.askKeyCap}
    >
      <Text
        style={[styles.askShortcut, { color: REMOTE_SCREEN_COLORS.danger }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={1.25}
      >
        {shortcutText}
      </Text>
      <Text
        style={[styles.askMeaning, { color: fg74 }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={1.2}
      >
        {meaning}
      </Text>
    </KeyCap>
  );

  const renderSectionTitle = (title: string) => (
    <Text
      accessibilityRole="header"
      style={[
        styles.sectionTitle,
        metrics.compactPortrait && styles.sectionTitleCompact,
        { color: fg55 },
      ]}
      numberOfLines={1}
      maxFontSizeMultiplier={1.2}
    >
      {title}
    </Text>
  );

  const asksFirstKeys = isMac
    ? [
        renderAskFirstKey(
          'close-window',
          '⌘W…',
          RemoteScreenKeyboardCopy.askMeaningClose,
          RemoteScreenKeyboardCopy.closeWindowLabel,
          'closeWindow',
          isLandscape ? 1.3 : 1,
        ),
        renderAskFirstKey(
          'quit-app',
          '⌘Q…',
          RemoteScreenKeyboardCopy.askMeaningQuitApp,
          RemoteScreenKeyboardCopy.quitAppLabel,
          'quit',
          isLandscape ? 1.3 : 1,
        ),
        renderAskFirstKey(
          'force-quit',
          '⌥⌘Esc…',
          RemoteScreenKeyboardCopy.askMeaningForceQuit,
          RemoteScreenKeyboardCopy.forceQuitLabel,
          'forceQuit',
          isLandscape ? 1.3 : 1,
        ),
      ]
    : [
        renderAskFirstKey(
          'close-window',
          'Alt+F4…',
          RemoteScreenKeyboardCopy.askMeaningClose,
          RemoteScreenKeyboardCopy.closeWindowLabel,
          'closeWindow',
          isLandscape ? 1.3 : 1,
        ),
        renderAskFirstKey(
          'lock',
          snapshot.os === 'windows' ? 'Win+L…' : 'Super+L…',
          RemoteScreenKeyboardCopy.askMeaningLock,
          RemoteScreenKeyboardCopy.lockComputerLabel,
          'lock',
          isLandscape ? 1.3 : 1,
        ),
      ];

  const padH = isLandscape ? Math.max(layout.leftInset + 4, 16) : layout.leftInset + 10;
  const padRight = isLandscape ? Math.max(layout.rightInset + 4, 16) : layout.rightInset + 10;

  const compact = metrics.compactPortrait;

  return (
    <View
      testID={testID ?? 'special-keys-deck'}
      style={[
        styles.panel,
        isLandscape ? styles.panelLandscape : styles.panelPortrait,
        {
          height: resolvedDockHeight,
          paddingTop: isLandscape ? 8 : compact ? 6 : 10,
          paddingLeft: padH,
          paddingRight: padRight,
        },
      ]}
    >
      <ScrollView
        scrollEnabled={metrics.needsScroll}
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: metrics.bottomPad }}
      >
        <View style={[styles.hintRow, isLandscape && styles.hintRowLandscape, compact && styles.hintRowCompact]}>
          <Text
            testID="special-keys-hint"
            style={[styles.hintText, { color: fg74 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
            maxFontSizeMultiplier={1.25}
          >
            {snapshot.hint}
          </Text>
        </View>

        {isLandscape ? (
          <>
            {renderSectionTitle(RemoteScreenKeyboardCopy.sectionFunctionKeys)}
            <View style={styles.row}>
              {ALL_F_KEYS.map((f) => renderRegularKey(f.label, f.keysym, f.label, { label: f.label }))}
            </View>

            <View style={styles.landscapePair}>
              <View style={styles.landscapeMoveGroup}>
                {renderSectionTitle(RemoteScreenKeyboardCopy.sectionMoveAndEdit)}
                <View style={styles.row}>
                  {renderRegularKey('home', XK.Home, RemoteScreenKeyboardCopy.homeLabel, { label: 'home' })}
                  {renderRegularKey('pgup', XK.PageUp, RemoteScreenKeyboardCopy.pageUpLabel, { label: 'pg up' })}
                  {renderRegularKey('pgdn', XK.PageDown, RemoteScreenKeyboardCopy.pageDownLabel, { label: 'pg dn' })}
                  {renderRegularKey('end', XK.End, RemoteScreenKeyboardCopy.endLabel, { label: 'end' })}
                  {renderRegularKey('backspace', XK.BackSpace, RemoteScreenKeyboardCopy.backspaceLabel, {
                    icon: <RemoteScreenIcon name="backspace" size={20} color={appearance.foreground} />,
                    repeatable: true,
                  })}
                  {renderRegularKey('del', XK.Delete, RemoteScreenKeyboardCopy.forwardDeleteLabel, {
                    label: 'del',
                    repeatable: true,
                  })}
                  {renderRegularKey('space', XK.Space, RemoteScreenKeyboardCopy.spaceLabel, {
                    label: 'space',
                    flex: 1.2,
                  })}
                  {renderRegularKey('return', XK.Return, RemoteScreenKeyboardCopy.returnLabel, {
                    icon: <ReturnIcon size={19} color={appearance.foreground} />,
                  })}
                </View>
              </View>

              <View style={[styles.landscapeAskGroup, !isMac && styles.landscapeAskGroupTwo]}>
                {renderSectionTitle(RemoteScreenKeyboardCopy.sectionAsksFirst)}
                <View style={styles.row}>{asksFirstKeys}</View>
              </View>
            </View>
          </>
        ) : (
          <>
            <View style={compact ? styles.gap2 : styles.gap4} />
            {renderSectionTitle(RemoteScreenKeyboardCopy.sectionFunctionKeys)}
            <View style={styles.row}>
              {F_KEYS_FIRST.map((f) => renderRegularKey(f.label, f.keysym, f.label, { label: f.label }))}
            </View>
            <View style={compact ? styles.gap4 : styles.gap6} />
            <View style={styles.row}>
              {F_KEYS_SECOND.map((f) => renderRegularKey(f.label, f.keysym, f.label, { label: f.label }))}
            </View>

            <View style={compact ? styles.gap6 : styles.gap10} />
            {renderSectionTitle(RemoteScreenKeyboardCopy.sectionMoveAndEdit)}
            <View style={styles.row}>
              {renderRegularKey('home', XK.Home, RemoteScreenKeyboardCopy.homeLabel, { label: 'home' })}
              {renderRegularKey('pgup', XK.PageUp, RemoteScreenKeyboardCopy.pageUpLabel, { label: 'pg up' })}
              {renderRegularKey('pgdn', XK.PageDown, RemoteScreenKeyboardCopy.pageDownLabel, { label: 'pg dn' })}
              {renderRegularKey('end', XK.End, RemoteScreenKeyboardCopy.endLabel, { label: 'end' })}
              {renderRegularKey('backspace', XK.BackSpace, RemoteScreenKeyboardCopy.backspaceLabel, {
                icon: <RemoteScreenIcon name="backspace" size={20} color={appearance.foreground} />,
                repeatable: true,
              })}
              {renderRegularKey('del', XK.Delete, RemoteScreenKeyboardCopy.forwardDeleteLabel, {
                label: 'del',
                repeatable: true,
              })}
            </View>

            <View style={compact ? styles.gap4 : styles.gap6} />
            <View style={styles.row}>
              {asksFirstKeys}
              <View style={styles.splitGap} />
              {renderRegularKey('space', XK.Space, RemoteScreenKeyboardCopy.spaceLabel, {
                label: 'space',
                flex: 1.6,
              })}
              {renderRegularKey('return', XK.Return, RemoteScreenKeyboardCopy.returnLabel, {
                icon: <ReturnIcon size={19} color={appearance.foreground} />,
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (appearance: { card: string; border: string }) =>
  StyleSheet.create({
    panel: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: appearance.card,
      borderTopWidth: 1,
      borderTopColor: appearance.border,
      zIndex: 23,
    },
    panelPortrait: {
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
    },
    panelLandscape: {
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
    },
    hintRow: {
      height: 24,
      paddingHorizontal: 4,
      justifyContent: 'center',
    },
    hintRowLandscape: {
      height: 22,
    },
    hintRowCompact: {
      height: 18,
    },
    hintText: {
      fontSize: 12.5,
      lineHeight: 16,
    },
    sectionTitle: {
      height: 16,
      paddingHorizontal: 2,
      paddingBottom: 2,
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '600',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
    },
    sectionTitleCompact: {
      height: 14,
      paddingBottom: 1,
      fontSize: 10.5,
      lineHeight: 13,
    },
    row: {
      flexDirection: 'row',
      gap: KEY_GAP,
    },
    gap2: { height: 2 },
    gap4: { height: 4 },
    gap6: { height: 6 },
    gap10: { height: 10 },
    splitGap: { width: 6 },
    keyLabel: {
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '600',
    },
    compactLabel: {
      fontSize: 13.5,
      lineHeight: 16,
    },
    askKeyCap: {
      flexDirection: 'column',
      gap: 1,
    },
    askShortcut: {
      fontSize: 13,
      lineHeight: 15,
      fontWeight: '600',
    },
    askMeaning: {
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '500',
    },
    landscapePair: {
      flexDirection: 'row',
      gap: 18,
      marginTop: 8,
    },
    landscapeMoveGroup: {
      flex: 8.2,
      minWidth: 0,
    },
    landscapeAskGroup: {
      flex: 3.9,
      minWidth: 0,
    },
    landscapeAskGroupTwo: {
      flex: 2.6,
    },
  });
