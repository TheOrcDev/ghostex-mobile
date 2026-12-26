/**
 * The phone's one notice card: what a screen shows instead of a plain grey line when it is empty, when
 * something is off, when a computer needs a newer Ghostex, or when a read failed. A small icon beside a
 * short title, one or two plain sentences, then one main button (filled, full width) and at most one quiet
 * second button under it. Same quiet colours as the rest of the app: the themed card fill and hairline, no
 * tinted wall; only an error's icon carries the red. Say a message once: a screen does not repeat it in a
 * second card or a status line.
 *
 * CDXC:DesignSystem 2026-12-04 DECISION: User (notice cards page, look "side"): plain-text notices become cards
 * with the icon beside the title, on the desktop and on the phone; the phone's Settings notice card (Settings
 * errors since 2026-11-19) gets a main button and is the card on every screen. Supersedes the 2026-11-19
 * look of `NoticeCard` in screens/settings/SettingsControls.tsx, which now draws this one.
 * SEE-ALSO: src/machines/UpdateComputerCard.tsx (the "Update Ghostex on a computer" card built on this one).
 */

import { useMemo, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useWasmMaskedText } from '../../broadcast/wasmMask';
import { Glyph, type GlyphName } from '../../chat/native/cards/icons';
import { t } from '../../i18n';
import { GhostexRadii, GhostexStrokeWidth, GhostexUiScale } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

export type NoticeAction = {
  label: string;
  onPress: () => void;
  /** Greyed and not pressable (an action that is already running). */
  disabled?: boolean;
  /** A spinner beside the label while the action runs. */
  busy?: boolean;
};

export type NoticeTone = 'neutral' | 'info' | 'error';

const TONE_ICON: Record<NoticeTone, GlyphName> = {
  neutral: 'info-circle',
  info: 'info-circle',
  error: 'alert-circle',
};

export function NoticeCard({
  tone = 'neutral',
  icon,
  iconColor,
  title,
  detail,
  action,
  secondaryAction,
  actions,
  moreActions,
  dismiss,
  lightAction = false,
  children,
  style,
  testID,
  alreadyMasked = false,
}: {
  /** `error` draws the icon in red and reads as an alert to VoiceOver and TalkBack. */
  tone?: NoticeTone;
  /** The glyph beside the title; the tone's own when absent. */
  icon?: GlyphName;
  /** The icon's colour in place of the tone's (a Settings row card's yellow warning or grey error). */
  iconColor?: string;
  /** Two to six words: what happened. */
  title: string;
  /** At most two plain sentences: what happened, what to do. */
  detail?: string | null;
  /** The main button. */
  action?: NoticeAction | null;
  /** A quieter second button, under the main one. */
  secondaryAction?: NoticeAction | null;
  /**
   * The older form (Settings pages): the first is the main button and the next the second one. Used only
   * when `action` is absent.
   */
  actions?: NoticeAction[];
  /** Further quiet buttons after the second one (a Settings row card's Dismiss). */
  moreActions?: NoticeAction[];
  /** A small x at the title's end that hides the notice; `label` is what it says to VoiceOver and TalkBack. */
  dismiss?: { label: string; onPress: () => void } | null;
  /** The main button is only as wide as its words, on the neutral fill: for a card that sits among other content. */
  lightAction?: boolean;
  /** Anything a notice needs between its text and its buttons (a command to copy, a progress bar). */
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** True when the caller passes text already masked by gx-chat-core (draw as it comes). */
  alreadyMasked?: boolean;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => noticeStyles(appearance), [appearance]);
  const translatedTitle = t(title);
  const translatedDetail = detail != null && detail.length > 0 ? t(detail) : '';
  const maskedTitle = useWasmMaskedText(alreadyMasked ? '' : translatedTitle);
  const maskedDetail = useWasmMaskedText(alreadyMasked ? '' : translatedDetail);
  const shownTitle = alreadyMasked ? translatedTitle : maskedTitle;
  const shownDetail = alreadyMasked ? translatedDetail : maskedDetail;
  const main = action ?? actions?.[0] ?? null;
  const second = action != null ? (secondaryAction ?? null) : (secondaryAction ?? actions?.[1] ?? null);
  const more = moreActions ?? [];
  const glyphColor = iconColor ?? (tone === 'error' ? appearance.danger : appearance.mutedGlyph);
  return (
    <View testID={testID} accessibilityRole={tone === 'error' ? 'alert' : undefined} style={[styles.card, style]}>
      <View style={styles.head}>
        <Glyph name={icon ?? TONE_ICON[tone]} size={18} color={glyphColor} />
        <Text style={styles.title}>{shownTitle}</Text>
        {dismiss != null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(dismiss.label)}
            hitSlop={8}
            onPress={dismiss.onPress}
            style={({ pressed }) => [styles.dismiss, pressed ? { backgroundColor: appearance.neutralFill } : null]}
          >
            <Glyph name="x" size={14} color={appearance.mutedGlyph} />
          </Pressable>
        ) : null}
      </View>
      {shownDetail.length > 0 ? (
        <Text selectable style={styles.detail}>
          {shownDetail}
        </Text>
      ) : null}
      {children}
      {main !== null || second !== null || more.length > 0 ? (
        <View style={styles.actions}>
          {main !== null ? <NoticeButton action={main} primary light={lightAction} styles={styles} appearance={appearance} /> : null}
          {second !== null ? (
            <NoticeButton action={second} primary={false} styles={styles} appearance={appearance} />
          ) : null}
          {more.map((extra) => (
            <NoticeButton key={extra.label} action={extra} primary={false} styles={styles} appearance={appearance} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function NoticeButton({
  action,
  primary,
  light = false,
  styles,
  appearance,
}: {
  action: NoticeAction;
  primary: boolean;
  light?: boolean;
  styles: ReturnType<typeof noticeStyles>;
  appearance: Appearance;
}) {
  const disabled = action.disabled === true || action.busy === true;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(action.label)}
      accessibilityState={{ disabled, busy: action.busy === true }}
      disabled={disabled}
      onPress={action.onPress}
      style={({ pressed }) => [
        primary ? styles.primary : styles.secondary,
        light
          ? [styles.light, pressed && styles.lightPressed]
          : primary
            ? { backgroundColor: pressed ? appearance.primaryFillPressed : appearance.primaryFill }
            : null,
        !primary && pressed ? { backgroundColor: appearance.neutralFill } : null,
        action.disabled === true ? styles.disabled : null,
      ]}
    >
      {action.busy === true ? (
        <ActivityIndicator size="small" color={primary ? appearance.foreground : appearance.muted} />
      ) : null}
      <Text style={primary ? styles.primaryLabel : styles.secondaryLabel}>{t(action.label)}</Text>
    </Pressable>
  );
}

const noticeStyles = (appearance: Appearance) =>
  StyleSheet.create({
    card: {
      borderRadius: GhostexUiScale.chat,
      backgroundColor: appearance.panel,
      borderWidth: GhostexStrokeWidth,
      borderColor: 'transparent',
      padding: 14,
      gap: 0,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 9 },
    title: { flex: 1, minWidth: 0, color: appearance.foreground, fontSize: 15, lineHeight: 20, fontWeight: '600' },
    dismiss: {
      width: 26,
      height: 26,
      marginVertical: -3,
      marginRight: -4,
      borderRadius: GhostexRadii.row,
      alignItems: 'center',
      justifyContent: 'center',
    },
    detail: { color: appearance.muted, fontSize: 13, lineHeight: 18, marginTop: 5 },
    actions: { gap: 6, marginTop: 14 },
    primary: {
      minHeight: 40,
      paddingHorizontal: 14,
      borderRadius: GhostexRadii.row,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    light: { minHeight: 44, paddingHorizontal: 20, alignSelf: 'flex-start', backgroundColor: appearance.neutralFill },
    lightPressed: { backgroundColor: appearance.neutralFillPressed },
    secondary: {
      minHeight: 32,
      paddingHorizontal: 14,
      borderRadius: GhostexRadii.row,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    disabled: { opacity: 0.5 },
    primaryLabel: { color: appearance.foreground, fontSize: 14, fontWeight: '600', textAlign: 'center' },
    secondaryLabel: { color: appearance.muted, fontSize: 14, fontWeight: '500', textAlign: 'center' },
  });
