/**
 * The composer's bottom sheet: the phone form of the chat's popup menus (desktop draws them as
 * child windows, `option_menu/window.rs`; React as `ghostex-session-chat-popup` dropdowns). Dimmed
 * backdrop, a panel in the chat's menu tone, a grabber (dragging it down closes the sheet), an optional
 * title row with a back arrow for nested pages, and keyboard avoidance so a search field inside stays
 * visible.
 *
 * CDXC:SessionChat 2026-10-25 DECISION:
 * User: "we are showing the backdrop, the black backdrop, animating up. It should fade in the
 * backdrop and the sheet should animate up." The Modal's own "slide" moved backdrop and panel
 * together, so the Modal now has no animation and this component runs two: the backdrop fades in
 * place (opacity only) while the panel slides up by its own height, and both reverse on close. While
 * closing, the sheet keeps showing the last content it was given (a parent usually empties it the
 * moment `visible` goes false) and takes no touches. Half folded like a laptop the panel starts below the fold
 * (with the keyboard up, above it: the keyboard-avoiding layer).
 */

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFoldSheetMaxHeight } from '../../../components/common/foldAvoidance';
import { useKeyboardTop } from '../../../components/common/keyboard/keyboardFrame';
import KeyboardAvoidingContainer from '../../../components/common/keyboard/KeyboardAvoidingContainer';
import { AlertOutlet, closeOrCancelAlert } from '../../../components/common/dialog/AlertHost';
import { useGrabberDrag } from '../../../components/common/useGrabberDrag';
import { useSheetPresence } from '../../../components/common/useSheetPresence';
import { useHoldAutoReload } from '../../../updates/reloadRestore';
import { Glyph } from './icons';
import { PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** Shows a back arrow before the title (a nested page). */
  onBack?: () => void;
  /** Controls on the right of the title row. */
  accessory?: ReactNode;
  /**
   * A muted line under the title, as a pill menu's header has its detail beside its title on the
   * desktop (`pill_menu_header` in chat_pills.rs): "2 threads waiting for you", "3 hidden". Only a
   * sheet that passes one draws it.
   */
  subtitle?: string;
  children: ReactNode;
  /** Fraction of the screen the panel may take. */
  maxHeight?: `${number}%`;
  /** iOS: the sheet finished going away, so another view controller (a picker) can present. */
  onDismissed?: () => void;
};

/** What a sheet offers the sheets inside it: each holds it by a token while its own Modal host is rendered. */
type NestedSheets = { hold: (token: string) => void; release: (token: string) => void };

const NO_SHEETS: ReadonlySet<string> = new Set();

/**
 * iOS: a sheet keeps its Modal presented until the sheets opened inside it have gone.
 *
 * CDXC:SessionChat 2026-12-02 WHY: a sheet opened inside another sheet (an Inbox item's Choices sheet
 * or More actions menu in its Details sheet) presents its own Modal over the outer one, and one tap
 * can close both: an answer or a menu command closes the inner sheet and the Details sheet in the same
 * update. Both Modals then got `visible` false together, and an empty, invisible view controller stayed
 * presented, taking every later tap. A plain UIKit reproduction shows the order behind it: dismissing
 * the outer view controller while it still presents the inner one leaves the outer one presented, and
 * dismissing the inner one first, or the outer one after the inner one has gone, leaves nothing. So on
 * iOS a sheet keeps its Modal `visible` while a sheet inside it holds it. The inner sheet holds it from
 * `HoldOuterSheet`, a child of its own Modal: React Native renders a Modal's children only while it
 * renders the Modal's native host. After `visible` goes false it usually keeps the host until the host
 * reports `onDismiss`. It removes the host without waiting when the Modal leaves the tree, when an earlier
 * `onDismiss` arrived while the Modal was shown again, or in development under `StrictMode` for a Modal
 * mounted already visible; then the hold ends when React removes the host, possibly while UIKit is still
 * taking the inner view controller down. Android keeps today's behaviour: each Modal there is a dialog of
 * its own, and its `onDismiss` never fires.
 */
const NestedSheetsContext = createContext<NestedSheets | null>(null);

/** iOS: holds the sheet around this one for as long as React Native renders this sheet's Modal host. */
function HoldOuterSheet({ outer }: { outer: NestedSheets }) {
  const token = useId();
  useEffect(() => {
    outer.hold(token);
    return () => outer.release(token);
  }, [outer, token]);
  return null;
}

export function Sheet(props: SheetProps) {
  const { visible, onClose, onDismissed } = props;
  const styles = useStyles();
  const P = useTranscriptTheme();
  const insets = useSafeAreaInsets();
  // The navigation bar's inset is under the keyboard while it is open; the sheet sits right on top of it.
  const bottomInset = useKeyboardTop() === null ? insets.bottom : 0;
  const foldMaxHeight = useFoldSheetMaxHeight({ avoidsKeyboard: true });
  // The Modal outlives `visible` until the panel has slid away (`useSheetPresence`).
  const { mounted, progress, translateY, onPanelLayout } = useSheetPresence(visible);
  // iOS: the sheets inside this one whose Modal host is still rendered; this Modal stays presented until they are gone.
  const [held, setHeld] = useState(NO_SHEETS);
  const nested = useMemo<NestedSheets>(
    () => ({
      hold: (token) => setHeld((tokens) => (tokens.has(token) ? tokens : new Set(tokens).add(token))),
      release: (token) =>
        setHeld((tokens) => {
          if (!tokens.has(token)) return tokens;
          const rest = new Set(tokens);
          rest.delete(token);
          return rest;
        }),
    }),
    [],
  );
  const modalVisible = Platform.OS === 'ios' ? mounted || held.size > 0 : mounted;
  useHoldAutoReload(modalVisible, 'sheet');
  // iOS: the sheet this one sits in; `HoldOuterSheet` holds it while this sheet's Modal host is rendered.
  const outer = useContext(NestedSheetsContext);
  // What the panel shows: the live props, then the last ones while it slides away.
  const lastProps = useRef(props);
  if (visible) lastProps.current = props;
  const { title, onBack, accessory, subtitle, children, maxHeight = '80%' } = lastProps.current;
  const drag = useGrabberDrag(visible, onClose);
  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="none"
      onRequestClose={closeOrCancelAlert(onBack ?? onClose)}
      {...(onDismissed !== undefined ? { onDismiss: onDismissed } : {})}
      statusBarTranslucent
    >
      {Platform.OS === 'ios' && outer !== null ? <HoldOuterSheet outer={outer} /> : null}
      <KeyboardAvoidingContainer safeAreaTop style={styles.fill} pointerEvents={visible ? 'auto' : 'none'}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Animated.View style={[styles.backdrop, { opacity: progress }]} />
        </Pressable>
        <Animated.View
          testID="sheet-panel"
          onLayout={onPanelLayout}
          style={[
            styles.panel,
            {
              maxHeight: foldMaxHeight ?? maxHeight,
              paddingBottom: Math.max(bottomInset, 12),
              transform: [{ translateY: Animated.add(translateY, drag.offset) }],
            },
          ]}
        >
          <NestedSheetsContext.Provider value={nested}>
            <View testID="sheet-grabber" style={styles.grabberArea} {...drag.grabber}>
              <View style={styles.grabber} />
            </View>
            {title !== undefined || onBack !== undefined || accessory !== undefined ? (
              <View style={styles.titleRow}>
                {onBack !== undefined ? (
                  <Pressable
                    onPress={onBack}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Back"
                    style={styles.back}
                  >
                    <Glyph name="chevron-left" size={18} color={P.primary} />
                  </Pressable>
                ) : null}
                <Text style={styles.title} numberOfLines={1}>
                  {title ?? ''}
                </Text>
                {accessory}
              </View>
            ) : null}
            {subtitle !== undefined && subtitle.length > 0 ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
            {children}
          </NestedSheetsContext.Provider>
        </Animated.View>
      </KeyboardAvoidingContainer>
      <AlertOutlet active={visible} />
    </Modal>
  );
}

const useStyles = themedStyles((P) => ({
  fill: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: P.sheetBackdrop },
  panel: {
    backgroundColor: P.menu,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: P.menuBorder,
  },
  // The strip that takes the drag: the grabber with the room above and below it.
  grabberArea: { paddingVertical: 8 },
  grabber: { width: 36, height: 4, borderRadius: 2, backgroundColor: P.grabber, alignSelf: 'center' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
    minHeight: 32,
  },
  back: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: P.foreground, fontSize: 15, fontWeight: '600' },
  /** The pill sheets' muted detail line (`AgentPanels.tsx` `MenuMeta`'s look), tucked under the title. */
  subtitle: { color: P.cardMuted, fontSize: PROSE_SIZE, paddingHorizontal: 16, marginTop: -4, paddingBottom: 8 },
}));
