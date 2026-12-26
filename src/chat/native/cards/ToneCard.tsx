/**
 * The tone card the notices and approvals above the composer are drawn in: the tone's icon beside
 * a title and a muted detail line, the body, and the buttons, one primary and the rest neutral
 * filled. Port of desktop
 * `tone_card.rs`; the decision is on `notice_tone` in
 * `packages/gx-chat-core/src/questions/notice_tone.rs`.
 */

import { isValidElement, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';

import { ANSWER_TOUCH } from './AnswerGuard';
import { Glyph, type GlyphName } from './icons';
import { ApprovalSpansText, hasApprovalSpans } from './ApprovalText';
import { MONO_FONT, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { GhostexUiScale } from '../../../theme/palette';

/** `packages/gx-chat-core/visual/notice-tone.json`. */
const TONES: Record<string, { icon: GlyphName; dark: string | null; light: string | null }> = {
  wait: { icon: 'clock', dark: '#fbbf24', light: '#b45309' },
  approval: { icon: 'shield-check', dark: '#fb923c', light: '#c2410c' },
  error: { icon: 'alert-circle', dark: '#fb7185', light: '#be123c' },
  warning: { icon: 'alert-triangle', dark: '#fbbf24', light: '#b45309' },
  info: { icon: 'info-circle', dark: '#7dd3fc', light: '#0369a1' },
  terminal: { icon: 'terminal-2', dark: null, light: null },
};
const SHELL = {
  radius: 10,
  padX: 14,
  padY: 12,
  tileIcon: 15,
  headerGap: 10,
  titleSize: 13.5,
  titleLineHeight: 18,
  detailSize: 12,
  detailLineHeight: 16,
  buttonHeight: 28,
  buttonRadius: 6,
  buttonTextSize: 13,
};

export type ToneLook = { hue: string | null; icon: GlyphName };

export function toneLook(tone: string, light: boolean): ToneLook {
  const entry = TONES[tone] ?? TONES.info;
  return { hue: light ? entry.light : entry.dark, icon: entry.icon };
}

export function ToneCard({
  tone,
  icon,
  title,
  titleDisplay,
  detail,
  detailDisplay,
  trailing,
  body,
  footerStart,
  footerNote,
  footerEnd,
  onPressHeader,
  accessibilityLabel,
  hue,
  tileGlyph,
  pinFooter,
  iconOnTitle,
}: {
  tone: string;
  /**
   * Keeps the header and the buttons in sight when the card's container is shorter than the
   * card: the card shrinks to it and only its body scrolls (the Approvals sheet). Without it the
   * card is as tall as its content, as before. Desktop's `tone_card` always does this, since a
   * GPUI card with room lays out the same either way.
   */
  pinFooter?: boolean;
  /**
   * Sets the icon level with the title's line instead of centred on the title and detail together
   * (the secret request cards; desktop `ToneLook::icon_on_title`).
   */
  iconOnTitle?: boolean;
  /** Replaces the tone's own glyph (an API error card draws its failure's). */
  icon?: GlyphName;
  /** Replaces the tone's colour (`#rrggbb`; a GBot card wears its bot's). */
  hue?: string;
  /** Drawn in the tile in place of the glyph, given the size and colour it should take (a GBot's own icon). */
  tileGlyph?: (size: number, color: string) => ReactNode;
  title: string;
  titleDisplay?: unknown;
  detail?: string;
  detailDisplay?: unknown;
  trailing?: ReactNode;
  body?: ReactNode[];
  footerStart?: ReactNode[];
  /**
   * Muted text after `footerStart` that takes the room the buttons leave, wrapping there, in place
   * of the gap that pushes `footerEnd` right (the held-messages card's way out; desktop's `footer_note`).
   */
  footerNote?: string;
  footerEnd?: ReactNode[];
  /** Makes the header the fold's target. */
  onPressHeader?: () => void;
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const toneOnly = toneLook(tone, P.light);
  const withIcon = icon === undefined ? toneOnly : { ...toneOnly, icon };
  const look = hue !== undefined && /^#[0-9a-fA-F]{6}$/.test(hue) ? { ...withIcon, hue } : withIcon;
  const bodyItems = (body ?? []).filter((item) => item !== null && item !== undefined && item !== false);
  const start = (footerStart ?? []).filter(Boolean);
  const end = (footerEnd ?? []).filter(Boolean);
  const hasFooter = start.length > 0 || footerNote !== undefined || end.length > 0;
  // The footer width these actions were last seen taking more than one line at (`at` is -1 until the footer is measured). A new
  // set of actions in the same card measures afresh.
  const actionsKey = end.map((item, index) => (isValidElement(item) && item.key !== null ? item.key : index)).join('|');
  const [footerWidth, setFooterWidth] = useState(0);
  const [wrapAt, setWrapAt] = useState({ key: '', at: 0 });
  const wrapped = wrapAt.key === actionsKey && (wrapAt.at === -1 || (wrapAt.at > 0 && footerWidth <= wrapAt.at));
  const measureFooter = (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    setFooterWidth(width);
    if (wrapAt.at === -1) setWrapAt({ key: wrapAt.key, at: width });
  };
  const measureActions = (event: LayoutChangeEvent) => {
    if (!wrapped && event.nativeEvent.layout.height > SHELL.buttonHeight * 1.5) {
      setWrapAt({ key: actionsKey, at: footerWidth > 0 ? footerWidth : -1 });
    }
  };
  const headerContent = (
    <>
      {/* CDXC:SessionChat 2026-11-13 DECISION: Q2944 "the icon's colour only": the card's mark is its icon alone, with no tinted tile, no wash down the card and no shaded footer band (desktop `tone_tile`, tone_card.rs). */}
      <View style={[styles.tile, iconOnTitle === true && styles.tileOnTitle]}>
        {tileGlyph !== undefined ? (
          tileGlyph(SHELL.tileIcon, look.hue ?? P.muted)
        ) : (
          <Glyph name={look.icon} size={SHELL.tileIcon} color={look.hue ?? P.muted} />
        )}
      </View>
      <View style={styles.titleColumn}>
        {hasApprovalSpans(titleDisplay) ? (
          <ApprovalSpansText display={titleDisplay} fallback={title} style={styles.title} />
        ) : (
          <Text style={styles.title}>{title}</Text>
        )}
        {detail ? (
          hasApprovalSpans(detailDisplay) ? (
            <ApprovalSpansText display={detailDisplay} fallback={detail} style={styles.detail} numberOfLines={1} />
          ) : (
            <Text style={styles.detail} numberOfLines={1}>
              {detail}
            </Text>
          )
        ) : null}
      </View>
      {trailing}
    </>
  );
  return (
    <View style={[styles.card, pinFooter === true && styles.cardPinned, { backgroundColor: P.panel }]}>
      {onPressHeader === undefined ? (
        <View style={styles.header}>{headerContent}</View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          onPress={onPressHeader}
          style={({ pressed }) => [styles.header, pressed && { backgroundColor: P.pressedFill }]}
        >
          {headerContent}
        </Pressable>
      )}
      {bodyItems.length === 0 ? null : pinFooter === true ? (
        <ScrollView
          style={styles.bodyPinned}
          contentContainerStyle={styles.body}
          nestedScrollEnabled
          alwaysBounceVertical={false}
          keyboardShouldPersistTaps="handled"
        >
          {bodyItems}
        </ScrollView>
      ) : (
        <View style={styles.body}>{bodyItems}</View>
      )}
      {hasFooter ? (
        <View onLayout={measureFooter} style={[styles.footer, bodyItems.length === 0 && styles.footerAfterHeader]}>
          {start}
          {footerNote !== undefined ? <Text style={styles.footerNote}>{footerNote}</Text> : null}
          {/*
           * CDXC:SessionChat 2026-11-02 WHY: The actions are one group that fills what the footer leaves and keeps its own
           * order and right alignment. A spacer between them and the wrapping footer pushed the first line of a four-button
           * notice right and started the wrapped line at the left. Once the actions take more than one line they get a line of
           * their own below any status text and every button grows, so each line fills the card edge to edge; a wider card
           * (rotation) measures them on one line again.
           * SEE-ALSO: apps/desktop/src/app/native_chat/tone_card.rs
           */}
          {end.length > 0 ? (
            <View style={[styles.actions, wrapped && styles.actionsWrapped]} onLayout={measureActions}>
              {wrapped
                ? end.map((item, index) => (
                    <View key={index} style={styles.wrappedAction}>
                      {item}
                    </View>
                  ))
                : end}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * How much a footer button stands out. There is no ghost or outlined footer button: every labelled
 * one is filled (CDXC:AppModal 2026-10-14 on the desktop's `neutral_button_fills`).
 */
export type ToneButtonKind = 'primary' | 'secondary' | 'danger';

/** A footer button. The phone has no keyboard hints. */
export function ToneButton({
  label,
  icon,
  kind,
  disabled,
  onPress,
  trailing,
  accessibilityLabel,
  hitSlop,
  slotWidth,
}: {
  label: string;
  icon?: GlyphName;
  kind: ToneButtonKind;
  disabled?: boolean;
  onPress: () => void;
  /** A small mark after the label (a recommended answer's star, `WorkCards.tsx`). */
  trailing?: ReactNode;
  /** What a screen reader says, when it is more than the label. */
  accessibilityLabel?: string;
  /** The touch area past the button's edges; 6 all round unless a card needs more. */
  hitSlop?: number | { top: number; bottom: number; left: number; right: number };
  /**
   * A fixed width for a label that changes while the card stays open (a menu's highlighted row); a long label is cut with an ellipsis.
   * CDXC:SessionChat 2026-11-12 WHY: The footer is right aligned, so a button whose width followed its label moved the buttons beside it on every highlight change (#576).
   * SEE-ALSO: apps/desktop/src/app/native_chat/tone_card.rs (`tone_button_in_slot`).
   */
  slotWidth?: number;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const fill = kind === 'primary' ? P.controlPrimary : P.neutralFill;
  const pressedFill = kind === 'primary' ? P.controlPrimary : P.neutralFillPressed;
  // A danger button is the neutral fill with its label in the error colour, as on the desktop
  // (CDXC:AppModal 2026-12-06 on its `destructive_button_fills`).
  const ink = kind === 'primary' ? P.background : kind === 'danger' ? P.error : P.foreground;
  const border = kind === 'primary' ? P.controlPrimary : 'transparent';
  return (
    <Pressable
      {...ANSWER_TOUCH}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled === true}
      onPress={onPress}
      hitSlop={hitSlop ?? 6}
      style={({ pressed }) => [
        styles.button,
        slotWidth !== undefined && { width: slotWidth, maxWidth: '100%' },
        { backgroundColor: pressed ? pressedFill : fill, borderColor: border },
        pressed && kind === 'primary' && { opacity: 0.88 },
        disabled === true && styles.disabled,
      ]}
    >
      {icon !== undefined ? <Glyph name={icon} size={14} color={ink} /> : null}
      <Text
        style={[styles.buttonLabel, { color: ink }, slotWidth !== undefined && styles.slotLabel]}
        numberOfLines={slotWidth !== undefined ? 1 : undefined}
        ellipsizeMode="tail"
      >
        {label}
      </Text>
      {trailing}
    </Pressable>
  );
}

/** The circled X every chat card dismisses with, filled like the secondary footer buttons (the 2026-09-07 decision in the desktop's approval.rs). */
export function ToneDismiss({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <Pressable
      {...ANSWER_TOUCH}
      accessibilityRole="button"
      accessibilityLabel="Dismiss"
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.dismiss, pressed && { backgroundColor: P.neutralFillPressed }]}
    >
      <Glyph name="x" size={14} color={P.muted} />
    </Pressable>
  );
}

/** The command an approval shows, a muted `$ ` before a shell command. */
export function CommandBox({ command, shell }: { command: string; shell: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.commandBox}>
      <ScrollView style={styles.commandScroll} nestedScrollEnabled>
        <Text style={styles.commandText} selectable>
          {shell ? <Text style={styles.promptSign}>{'$ '}</Text> : null}
          {command}
        </Text>
      </ScrollView>
    </View>
  );
}

/** Whether an approval's tool runs shell commands (`is_shell_tool` in tone_card.rs). */
export function isShellTool(tool: string): boolean {
  const lower = tool.toLowerCase();
  return ['bash', 'shell', 'command', 'exec', 'terminal', 'powershell'].some((needle) => lower.includes(needle));
}

const useStyles = themedStyles((P) => ({
  card: {
    borderRadius: GhostexUiScale.chat,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SHELL.headerGap,
    paddingHorizontal: SHELL.padX,
    paddingVertical: SHELL.padY,
  },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileOnTitle: {
    alignSelf: 'flex-start',
    height: SHELL.titleLineHeight,
  },
  titleColumn: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: P.foreground,
    fontSize: SHELL.titleSize,
    lineHeight: SHELL.titleLineHeight,
    fontWeight: '600',
  },
  detail: {
    color: P.muted,
    fontSize: SHELL.detailSize,
    lineHeight: SHELL.detailLineHeight,
  },
  body: {
    gap: 12,
    paddingHorizontal: SHELL.padX,
    paddingBottom: SHELL.padX,
  },
  cardPinned: { flexShrink: 1 },
  bodyPinned: { flexShrink: 1 },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SHELL.padX,
    paddingBottom: 12,
  },
  footerAfterHeader: { paddingTop: 0 },
  actions: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  actionsWrapped: {
    minWidth: '100%',
  },
  wrappedAction: {
    flexGrow: 1,
  },
  footerNote: {
    flex: 1,
    minWidth: 0,
    color: P.muted,
    fontSize: SHELL.detailSize,
    lineHeight: SHELL.detailLineHeight,
  },
  button: {
    height: SHELL.buttonHeight,
    paddingHorizontal: 11,
    borderRadius: SHELL.buttonRadius,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  buttonLabel: {
    fontSize: SHELL.buttonTextSize,
    fontWeight: '500',
  },
  slotLabel: {
    flexShrink: 1,
  },
  disabled: {
    opacity: 0.5,
  },
  dismiss: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: P.neutralFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commandBox: {
    borderRadius: 6,
    borderWidth: 1,
    borderColor: P.wellBorder,
    backgroundColor: P.light ? P.input : 'rgba(14,14,14,0.7)',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  commandScroll: {
    maxHeight: 160,
  },
  commandText: {
    color: P.foreground,
    fontFamily: MONO_FONT,
    fontSize: 12.5,
    lineHeight: 20,
  },
  promptSign: {
    color: P.muted,
  },
}));

/**
 * CDXC:SessionChat 2026-11-08 DECISION: an answered approval card stays drawn, dimmed, with its buttons held and a spinner beside
 * "Sending…", until its prompt is gone (the chat core's questions/pending_approval.rs; desktop `pending_answer_note` in tone_card.rs).
 */
export function PendingAnswerNote({ words }: { words: string }) {
  const P = useTranscriptTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={words}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
    >
      <ActivityIndicator size="small" color={P.muted} />
      <Text style={{ color: P.muted, fontSize: 13 }}>{words}</Text>
    </View>
  );
}

/** The card's body, dimmed while its answer is on its way. */
export function dimPending(body: ReactNode[], pending: boolean): ReactNode[] {
  if (!pending) return body;
  return body.map((part, index) => (
    <View key={`pending:${index}`} style={{ opacity: 0.5 }}>
      {part}
    </View>
  ));
}

/** When Claude Code blocks an unattended prompt by itself (`autoBlockAt`), as one still line with the clock time. */
export function AutoBlockLine({ at }: { at: string }) {
  const P = useTranscriptTheme();
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) return null;
  const time = when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Glyph name="clock" size={13} color={P.muted} />
      <Text style={{ color: P.muted, fontSize: 12.5 }}>{`Claude Code blocks this at ${time} if nobody answers`}</Text>
    </View>
  );
}
