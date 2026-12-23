/**
 * A short message at the bottom of a screen that fades in and out on its own: a copied path, a page's
 * notes, or a failure. Each new `notice` (a new `id`) shows anew. A
 * `lasting` notice (a file being fetched for Share…) stays until the next notice replaces it or `null` clears it.
 * With the system's Reduce Motion on (followed live) a notice appears and leaves at once, without a fade.
 * A notice with an `action` (Copy link on a ready share link, Retry on a failed one) takes touches: its button and a
 * close button, which `onDismiss` answers; every other notice lets touches through.
 * It is the shared toast card (`toastLook.ts`, CDXC:AppModal 2026-12-22): a neutral card with its kind's dot, and the
 * action as the word alone behind a thin divider.
 */

import { useMemo, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import { maskScreenTextAsync, useWasmMaskedText } from '../../broadcast/wasmMask';
import { useReduceMotion } from './reduceMotion';
import { TOAST_DOT_SIZE, toastCardColors, toastDotColor, toastShadow, type ToastKind } from './toastLook';

export type Notice = {
  id: number;
  title?: string;
  message: string;
  error: boolean;
  /** Its dot's colour; without one an error is red and anything else green. */
  kind?: ToastKind;
  lasting?: boolean;
  /** Reading time before the shared fade-out; omitted keeps the file screens' duration. */
  durationMs?: number;
  /** An accessible alert, with an explicit iOS announcement where live regions do not apply. */
  announce?: boolean;
  /** One button at the notice's end; the notice then also has a close button. */
  action?: { label: string; onPress: () => void };
};

/** How long a notice stays before it fades out. */
const NOTICE_SHOWN_MS = 3200;

export default function NoticeToast({
  notice,
  bottom,
  onDismiss,
}: {
  notice: Notice | null;
  bottom: number;
  /** The close button of a notice with an `action`. */
  onDismiss?: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const opacity = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState<Notice | null>(null);
  const reduceMotion = useReduceMotion();
  // Read when a notice comes or goes, so switching the setting does not show the current notice again.
  const reducesMotion = useEffectEvent(() => reduceMotion);
  useEffect(() => {
    // Only a fade that ran to its end hides the toast: one stopped by the next notice leaves that notice shown.
    const hide = () => {
      if (reducesMotion()) {
        opacity.stopAnimation();
        opacity.setValue(0);
        setShown(null);
        return;
      }
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(({ finished }) => {
        if (finished) setShown(null);
      });
    };
    if (notice === null) {
      hide();
      return undefined;
    }
    setShown(notice);
    if (notice.announce === true && Platform.OS === 'ios') {
      const announcement = notice.title === undefined ? notice.message : `${notice.title}. ${notice.message}`;
      void maskScreenTextAsync(announcement, { chat: true }).then((safe) => {
        // Not masked in time (null): nothing is announced rather than the raw words.
        if (safe !== null && safe.length > 0) AccessibilityInfo.announceForAccessibility(safe);
      });
    }
    if (reducesMotion()) {
      opacity.stopAnimation();
      opacity.setValue(1);
    } else {
      opacity.setValue(0);
      Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
    }
    if (notice.lasting === true) return undefined;
    // The notice's reading time, then it leaves.
    const timer = setTimeout(hide, notice.durationMs ?? NOTICE_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [notice, opacity]);
  // A notice can quote agent text (a tapped answer, a session's title), so it is read as Markdown.
  const shownTitle = useWasmMaskedText(shown?.title ?? '', { chat: true });
  const shownMessage = useWasmMaskedText(shown?.message ?? '', { chat: true });
  if (shown === null) return null;
  const action = shown.action;
  const kind: ToastKind = shown.kind ?? (shown.error ? 'error' : 'success');
  return (
    <Animated.View
      pointerEvents={action === undefined ? 'none' : 'box-none'}
      style={[styles.toastRow, { bottom, opacity }]}
      accessible={shown.announce === true ? true : undefined}
      accessibilityRole={shown.announce === true ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.toast, toastShadow(appearance.light)]}>
        <View style={[styles.dot, { backgroundColor: toastDotColor(kind, appearance.light) }]} />
        <View style={styles.toastCopy}>
          {shown.title !== undefined ? (
            <Text style={styles.toastTitle} numberOfLines={1}>
              {shownTitle}
            </Text>
          ) : null}
          <Text
            style={shown.title === undefined ? styles.toastTitle : styles.toastText}
            numberOfLines={shown.title === undefined ? 2 : 3}
          >
            {shownMessage}
          </Text>
        </View>
        {action !== undefined ? (
          <>
            <View style={styles.actionCell}>
              <Pressable
                accessibilityRole="button"
                onPress={action.onPress}
                hitSlop={6}
                style={({ pressed }) => [styles.actionButton, pressed && styles.actionPressed]}
              >
                <Text style={styles.actionText}>{action.label}</Text>
              </Pressable>
            </View>
            {onDismiss !== undefined ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onDismiss} hitSlop={10}>
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            ) : null}
          </>
        ) : null}
      </View>
    </Animated.View>
  );
}

const createStyles = (appearance: Appearance) => {
  const colors = toastCardColors(appearance.light);
  return StyleSheet.create({
    toastRow: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
    toast: {
      maxWidth: 420,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.background,
    },
    dot: {
      alignSelf: 'flex-start',
      marginTop: (18 - TOAST_DOT_SIZE) / 2,
      width: TOAST_DOT_SIZE,
      height: TOAST_DOT_SIZE,
      borderRadius: TOAST_DOT_SIZE / 2,
    },
    toastCopy: { flexShrink: 1, gap: 2 },
    actionCell: { borderLeftWidth: StyleSheet.hairlineWidth * 2, borderLeftColor: colors.divider, paddingLeft: 6 },
    actionButton: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
    actionPressed: { backgroundColor: colors.pressed },
    actionText: { color: colors.title, fontSize: 13, fontWeight: '600' },
    closeText: { color: appearance.muted, fontSize: 13, fontWeight: '600' },
    toastTitle: { color: colors.title, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    toastText: { color: colors.detail, fontSize: 12, lineHeight: 17 },
  });
};
