/**
 * Adaptive viewer sheet: a grabber bottom sheet in portrait, and a 328 pt floating side panel
 * beside the right rail in landscape / wide windows.
 * Rendered in-tree inside the viewer (never as a separate native Modal) so confirmation dialogs
 * (`ViewerDialog`) can present cleanly on top of any open sheet on both iOS and Android, and
 * Android Back closes layers in deterministic order. A tap on the backdrop closes the sheet and
 * never reaches the computer.
 */

import { useMemo, useRef, type ReactNode } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import SheetBackdrop from '../../components/common/SheetBackdrop';
import { useFoldSheetMaxHeight } from '../../components/common/foldAvoidance';
import { useReduceMotion } from '../../components/common/reduceMotion';
import { useGrabberDrag } from '../../components/common/useGrabberDrag';
import { useSheetPresence } from '../../components/common/useSheetPresence';
import { RemoteScreenCopy } from '../../copy';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { GhostexStrokeWidth } from '../../theme/palette';
import type { Appearance } from '../../theme/useAppearance';
import { roomForPill } from '../broadcastPill';
import { RemoteScreenIcon } from './icons';
import {
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerSheetSurface,
} from './theme';

export type ViewerSheetProps = {
  visible: boolean;
  /** Another dialog or sheet stands over this one, so TalkBack must not reach it. */
  covered?: boolean;
  onClose: () => void;
  title?: string;
  /** Optional back button shown to the left of the title (returns to parent sheet). */
  onBack?: () => void;
  backAccessibilityLabel?: string;
  /** Optional element rendered on the right side of the header (resolution label, Send files button). */
  headerRight?: ReactNode;
  /** Show a round close button in landscape panels when no custom `headerRight` replaces it. */
  showCloseInLandscape?: boolean;
  closeAccessibilityLabel?: string;
  /** Optional pinned footer rendered below the scrollable content (e.g. Files transfers). */
  footer?: ReactNode;
  /** Portrait sheet height override (e.g. tall Files sheet); defaults to intrinsic content height. */
  portraitHeight?: DimensionValue;
  /** Portrait maxHeight override; defaults to `88%`. */
  portraitMaxHeight?: DimensionValue;
  /** Wrap children in a `ScrollView` (true by default). */
  scrollable?: boolean;
  /** Side the floating panel anchors to in landscape (`'right'` beside the bar, `'left'` beside the left rail). */
  side?: 'right' | 'left';
  /** Extra padding or layout overrides on the scroll content container. */
  contentStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
  children: ReactNode;
};

export default function ViewerSheet({
  visible,
  covered = false,
  onClose,
  title,
  onBack,
  backAccessibilityLabel,
  headerRight,
  showCloseInLandscape = true,
  closeAccessibilityLabel,
  footer,
  portraitHeight,
  portraitMaxHeight = '88%',
  scrollable = true,
  side = 'right',
  contentStyle,
  accessibilityLabel,
  testID,
  children,
}: ViewerSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const reduceMotion = useReduceMotion();
  const broadcasting = useBroadcastMode();
  const foldMaxHeight = useFoldSheetMaxHeight({ avoidsKeyboard: false });
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { mounted, progress, translateY, onPanelLayout } = useSheetPresence(visible);
  const drag = useGrabberDrag(visible, onClose);

  const lastChildren = useRef(children);
  const lastFooter = useRef(footer);
  if (visible) {
    lastChildren.current = children;
    lastFooter.current = footer;
  }

  const resolvedBackLabel = backAccessibilityLabel ?? RemoteScreenCopy.back;
  const resolvedCloseLabel = closeAccessibilityLabel ?? RemoteScreenCopy.close;

  if (!mounted) return null;

  const hasHeader = title !== undefined || onBack !== undefined || headerRight !== undefined;
  const headerNode = hasHeader ? (
    <View style={[styles.header, layout.isLandscape && styles.headerLandscape]}>
      {onBack !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={resolvedBackLabel}
          hitSlop={6}
          onPress={onBack}
          style={({ pressed }) => [styles.iconCircle, pressed && styles.iconCirclePressed]}
        >
          <RemoteScreenIcon name="chevron-left" size={19} color={appearance.foreground} strokeWidth={2.2} />
        </Pressable>
      ) : null}
      {title !== undefined ? (
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header" maxFontSizeMultiplier={1.4}>
          {title}
        </Text>
      ) : (
        <View style={styles.titleSpacer} />
      )}
      {headerRight}
      {layout.isLandscape && showCloseInLandscape && headerRight === undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={resolvedCloseLabel}
          hitSlop={6}
          onPress={onClose}
          style={({ pressed }) => [styles.iconCircle, pressed && styles.iconCirclePressed]}
        >
          <RemoteScreenIcon name="x" size={17} color={appearance.foreground} />
        </Pressable>
      ) : null}
    </View>
  ) : null;

  const bodyNode = scrollable ? (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={[styles.scrollContent, contentStyle]}
      keyboardShouldPersistTaps="handled"
    >
      {lastChildren.current}
    </ScrollView>
  ) : (
    <View style={[styles.staticBody, contentStyle]}>{lastChildren.current}</View>
  );

  if (layout.isLandscape) {
    const panelLeft = layout.leftRailX + REMOTE_SCREEN_LAYOUT.railWidth + REMOTE_SCREEN_LAYOUT.panelRailGap;
    const anchorOffset = side === 'left' ? panelLeft : layout.panelRight;
    const panelWidth = Math.min(REMOTE_SCREEN_LAYOUT.panelWidth, Math.max(240, layout.width - anchorOffset - 16));
    const slideX = reduceMotion
      ? 0
      : progress.interpolate({
          inputRange: [0, 1],
          outputRange: [side === 'left' ? -28 : 28, 0],
        });
    return (
      <View
        style={styles.overlayRoot}
        pointerEvents={visible ? 'auto' : 'none'}
        accessibilityViewIsModal={!covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityLabel={accessibilityLabel ?? title}
      >
        <SheetBackdrop
          onPress={onClose}
          hasCloseButton={hasHeader && showCloseInLandscape && headerRight === undefined}
        />
        <Animated.View
          testID={testID ?? 'viewer-side-panel'}
          onLayout={onPanelLayout}
          style={[
            styles.landscapePanel,
            {
              width: panelWidth,
              ...(side === 'left' ? { left: panelLeft } : { right: layout.panelRight }),
              top: REMOTE_SCREEN_LAYOUT.panelVerticalMargin,
              bottom: REMOTE_SCREEN_LAYOUT.panelVerticalMargin,
              opacity: progress,
              transform: [{ translateX: slideX }],
            },
          ]}
        >
          {headerNode}
          {bodyNode}
          {lastFooter.current}
        </Animated.View>
      </View>
    );
  }

  const effectiveBottomPadding = Math.max(layout.bottomInset, 16) + 10;
  const panelTranslate = reduceMotion ? drag.offset : Animated.add(translateY, drag.offset);
  const resolvedMaxHeight: DimensionValue = foldMaxHeight ?? portraitMaxHeight;

  return (
    <View
      style={styles.overlayRoot}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityViewIsModal={!covered}
      importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
      accessibilityLabel={accessibilityLabel ?? title}
    >
      <Animated.View style={[styles.backdrop, { opacity: progress }]} pointerEvents="none" />
      <SheetBackdrop onPress={onClose} hasCloseButton={false} />
      <View style={styles.portraitWrap} pointerEvents="box-none">
        {broadcasting ? <View style={{ height: roomForPill(layout) }} pointerEvents="none" /> : null}
        <Animated.View
          testID={testID ?? 'viewer-bottom-sheet'}
          onLayout={onPanelLayout}
          style={[
            styles.portraitSheet,
            {
              marginLeft: layout.leftInset,
              marginRight: layout.rightInset,
              paddingBottom:
                lastFooter.current !== undefined && lastFooter.current !== null ? 0 : effectiveBottomPadding,
              maxHeight: resolvedMaxHeight,
              ...(portraitHeight !== undefined ? { height: portraitHeight } : {}),
              transform: [{ translateY: panelTranslate }],
              ...(reduceMotion ? { opacity: progress } : {}),
            },
          ]}
        >
          <View testID="viewer-sheet-grabber" style={styles.grabberArea} {...drag.grabber}>
            <View style={styles.grabber} />
          </View>
          {headerNode}
          {bodyNode}
          {lastFooter.current !== undefined && lastFooter.current !== null ? (
            <View style={{ paddingBottom: effectiveBottomPadding }}>{lastFooter.current}</View>
          ) : null}
        </Animated.View>
      </View>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    overlayRoot: {
      ...StyleSheet.absoluteFill,
      zIndex: 26,
      elevation: 26,
    },
    backdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: REMOTE_SCREEN_COLORS.dimBackdrop,
    },
    portraitWrap: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    portraitSheet: {
      flexShrink: 1,
      backgroundColor: viewerSheetSurface(appearance),
      borderTopLeftRadius: REMOTE_SCREEN_LAYOUT.sheetRadius,
      borderTopRightRadius: REMOTE_SCREEN_LAYOUT.sheetRadius,
      borderTopWidth: GhostexStrokeWidth,
      borderTopColor: appearance.border,
      paddingHorizontal: 16,
      overflow: 'hidden',
      elevation: 28,
    },
    landscapePanel: {
      position: 'absolute',
      borderRadius: REMOTE_SCREEN_LAYOUT.sheetRadius,
      backgroundColor: viewerSheetSurface(appearance),
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      paddingHorizontal: 14,
      paddingTop: 12,
      paddingBottom: 12,
      overflow: 'hidden',
      shadowColor: '#000000',
      shadowOpacity: 0.55,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: 10 },
      elevation: 28,
    },
    grabberArea: {
      paddingTop: 10,
      paddingBottom: 12,
    },
    grabber: {
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: appearance.control,
      alignSelf: 'center',
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 32,
      marginBottom: 12,
    },
    headerLandscape: {
      marginBottom: 9,
    },
    title: {
      flex: 1,
      color: appearance.foreground,
      fontSize: 18,
      lineHeight: 24,
      fontWeight: '700',
    },
    titleSpacer: {
      flex: 1,
    },
    iconCircle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconCirclePressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    scroll: {
      flexGrow: 0,
      flexShrink: 1,
    },
    scrollContent: {
      paddingBottom: 4,
    },
    staticBody: {
      flexShrink: 1,
    },
  });
