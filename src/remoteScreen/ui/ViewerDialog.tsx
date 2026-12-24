/**
 * Always-dark confirmation dialog sheet matching `DialogSheet` / `DialogParts`.
 * Rendered in-tree above `ViewerSheet` (`zIndex: 32`) so it opens cleanly on top of Controls /
 * Actions / Files sheets on iOS without nested React Native `Modal` conflicts, and stays dark
 * even when the phone is in light mode.
 */

import { useMemo, useRef, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { WIDE_MAX_WIDTH } from '../../components/common/dialog/DialogSheet';
import SheetBackdrop from '../../components/common/SheetBackdrop';
import { useReduceMotion } from '../../components/common/reduceMotion';
import { useGrabberDrag } from '../../components/common/useGrabberDrag';
import { useSheetPresence } from '../../components/common/useSheetPresence';
import { RemoteScreenCopy } from '../../copy';
import { GhostexRadii } from '../../theme/palette';
import type { Appearance } from '../../theme/useAppearance';
import { RemoteScreenIcon, type RemoteScreenIconName } from './icons';
import { KeyBadgeRow } from './KeyCap';
import {
  REMOTE_SCREEN_COLORS,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg74,
  viewerSheetSurface,
} from './theme';

export type ViewerDialogButtonKind = 'primary' | 'neutral' | 'destructive';

export type ViewerDialogAction = {
  label: string;
  kind: ViewerDialogButtonKind;
  onPress: () => void;
  disabled?: boolean;
};

export type ViewerDialogProps = {
  visible: boolean;
  onDismiss: () => void;
  title: string;
  /** Optional key badges shown under the title (e.g. `['⌘', 'Q']`). */
  shortcutKeys?: readonly string[];
  /** Optional subtitle beside the shortcut keys (e.g. `on MacBook Pro`). */
  subtitle?: string;
  /** Explanatory text below the header. */
  message: string;
  /** Optional 44 x 44 leading icon tile (e.g. lock icon or app icon). */
  icon?: RemoteScreenIconName;
  iconNode?: ReactNode;
  /** Stacked full-width buttons, primary/destructive action first and Cancel last. */
  actions: readonly ViewerDialogAction[];
  testID?: string;
};

export default function ViewerDialog({
  visible,
  onDismiss,
  title,
  shortcutKeys,
  subtitle,
  message,
  icon,
  iconNode,
  actions,
  testID,
}: ViewerDialogProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const reduceMotion = useReduceMotion();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { mounted, progress, translateY, onPanelLayout } = useSheetPresence(visible);
  const drag = useGrabberDrag(visible, onDismiss);

  const snapshot = useRef({ title, shortcutKeys, subtitle, message, icon, iconNode, actions });
  if (visible) {
    snapshot.current = { title, shortcutKeys, subtitle, message, icon, iconNode, actions };
  }

  if (!mounted) return null;

  const data = snapshot.current;
  const wide = layout.isLandscape;
  const slide = reduceMotion ? drag.offset : Animated.add(translateY, drag.offset);
  const bottomPad = Math.max(layout.bottomInset, 16) + 8;

  return (
    <View
      style={styles.overlayRoot}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityViewIsModal
      accessibilityLabel={data.title}
    >
      <Animated.View style={[styles.backdrop, { opacity: progress }]} pointerEvents="none" />
      <SheetBackdrop onPress={onDismiss} hasCloseButton={data.actions.length > 0} />
      <View
        style={[
          styles.layer,
          wide && styles.layerWide,
          { paddingLeft: layout.leftInset + (wide ? 24 : 0), paddingRight: layout.rightInset + (wide ? 24 : 0) },
        ]}
        pointerEvents="box-none"
      >
        <Animated.View
          testID={testID ?? 'viewer-dialog'}
          onLayout={onPanelLayout}
          style={[
            styles.panel,
            wide
              ? [styles.panelFloating, { marginBottom: layout.bottomInset + 16 }]
              : [styles.panelAttached, { paddingBottom: bottomPad }],
            { transform: [{ translateY: slide }] },
            reduceMotion ? { opacity: progress } : null,
          ]}
        >
          <View style={styles.grabberArea} {...drag.grabber}>
            <View style={styles.grabber} />
          </View>
          <View style={styles.headerRow}>
            {data.iconNode !== undefined ? (
              data.iconNode
            ) : data.icon !== undefined ? (
              <View style={styles.iconTile}>
                <RemoteScreenIcon name={data.icon} size={23} color={appearance.foreground} />
              </View>
            ) : null}
            <View style={styles.headerText}>
              <Text style={styles.title} accessibilityRole="header">
                {data.title}
              </Text>
              {(data.shortcutKeys !== undefined && data.shortcutKeys.length > 0) || data.subtitle !== undefined ? (
                <View style={styles.subRow}>
                  {data.shortcutKeys !== undefined && data.shortcutKeys.length > 0 ? (
                    <KeyBadgeRow keys={data.shortcutKeys} />
                  ) : null}
                  {data.subtitle !== undefined && data.subtitle.length > 0 ? (
                    <Text style={styles.subtitle}>{data.subtitle}</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
          <ScrollView style={styles.bodyScroll} bounces={false}>
            <Text style={styles.body}>{data.message}</Text>
          </ScrollView>
          <View style={styles.buttons}>
            {data.actions.map((action, index) => (
              <Pressable
                key={`${action.label}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityState={{ disabled: action.disabled === true }}
                disabled={action.disabled === true}
                onPress={action.onPress}
                style={({ pressed }) => [
                  styles.button,
                  action.kind === 'primary' && styles.buttonPrimary,
                  pressed && (action.kind === 'primary' ? styles.buttonPrimaryPressed : styles.buttonPressed),
                  action.disabled === true && styles.disabled,
                ]}
              >
                <Text
                  style={[
                    styles.buttonLabel,
                    action.kind === 'primary' && styles.buttonLabelPrimary,
                    action.kind === 'destructive' && { color: REMOTE_SCREEN_COLORS.danger },
                  ]}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    overlayRoot: {
      ...StyleSheet.absoluteFill,
      zIndex: 32,
      elevation: 32,
    },
    backdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: REMOTE_SCREEN_COLORS.dimBackdrop,
    },
    layer: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    layerWide: {
      alignItems: 'center',
    },
    panel: {
      overflow: 'hidden',
      paddingHorizontal: 16,
      backgroundColor: viewerSheetSurface(appearance),
      borderColor: 'rgba(255,255,255,0.16)',
      maxHeight: '86%',
      elevation: 34,
    },
    panelAttached: {
      alignSelf: 'stretch',
      borderTopLeftRadius: GhostexRadii.section,
      borderTopRightRadius: GhostexRadii.section,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    panelFloating: {
      width: '100%',
      maxWidth: WIDE_MAX_WIDTH,
      borderRadius: GhostexRadii.section,
      borderWidth: StyleSheet.hairlineWidth,
      paddingBottom: 16,
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 22,
      shadowOffset: { width: 0, height: 8 },
      elevation: 16,
    },
    grabberArea: {
      paddingTop: 8,
      paddingBottom: 12,
    },
    grabber: {
      width: 36,
      height: 4,
      borderRadius: 2,
      alignSelf: 'center',
      backgroundColor: 'rgba(255,255,255,0.22)',
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 13,
    },
    iconTile: {
      width: 44,
      height: 44,
      borderRadius: 12,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerText: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      color: appearance.foreground,
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '600',
    },
    subRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 4,
    },
    subtitle: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
    },
    bodyScroll: {
      flexGrow: 0,
      flexShrink: 1,
      marginTop: 12,
    },
    body: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
    },
    buttons: {
      gap: 8,
      marginTop: 20,
    },
    button: {
      minHeight: 46,
      borderRadius: GhostexRadii.control,
      paddingHorizontal: 14,
      paddingVertical: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: appearance.neutralFill,
    },
    buttonPrimary: {
      backgroundColor: appearance.mainButton,
    },
    buttonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    buttonPrimaryPressed: {
      backgroundColor: appearance.mainButtonPressed,
    },
    buttonLabel: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
      textAlign: 'center',
    },
    buttonLabelPrimary: { color: appearance.mainButtonText },
    disabled: {
      opacity: 0.4,
    },
  });
};
