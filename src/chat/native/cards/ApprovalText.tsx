/**
 * Renders `gx-chat-core` `ApprovalDisplay` spans (`text`, `marker`, `gap`) across every phone
 * approval surface, matching desktop `apps/desktop/src/app/native_chat/approval_text.rs`.
 *
 * Uses the existing warning tone hue (`toneLook('warning', P.light)`) for hidden/bidi/control/escape
 * markers and the existing muted chip tint for the `… N characters hidden …` gap. Pure JavaScript
 * (no native code), so phone fixes ship over the air.
 */

import { useState } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { commandText } from '../../../broadcast/drawnRegistry';
import { arr, obj, str } from './json';
import { toneLook } from './ToneCard';
import { MONO_FONT, themedStyles, useTranscriptTheme, type TranscriptTheme } from '../transcript/theme';

function withAlpha(hex: string, alpha: number): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return hex;
  }
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

export function hasApprovalSpans(display: unknown): boolean {
  const record = obj(display);
  return record !== null && arr(record.full).length > 0;
}

export function hasShortApprovalDisplay(display: unknown): boolean {
  const record = obj(display);
  return record !== null && arr(record.short).length > 0;
}

/** Whether the chat core gave `display` a compact view (`compact`), for the sessions screen's quick approval card. */
export function hasCompactApprovalDisplay(display: unknown): boolean {
  const record = obj(display);
  return record !== null && arr(record.compact).length > 0;
}

export function omittedApprovalChars(display: unknown): number {
  const record = obj(display);
  return typeof record?.omittedChars === 'number' ? record.omittedChars : 0;
}

function selectSpans(display: unknown, expanded: boolean, compact: boolean): Record<string, unknown>[] {
  const record = obj(display);
  if (record === null) return [];
  const folded = compact ? arr(record.compact) : arr(record.short);
  const raw = !expanded && folded.length > 0 ? folded : arr(record.full);
  return raw.map(obj).filter((span): span is Record<string, unknown> => span !== null);
}

/**
 * Renders `ApprovalDisplay` spans inside one `<Text>`, highlighting `"marker"` spans with the
 * warning tone tint and `"gap"` spans with a quiet muted pill. Falls back to `fallback` when
 * `display` has no spans.
 */
export function ApprovalSpansText({
  display,
  fallback,
  expanded = true,
  prefix,
  prefixStyle,
  style,
  numberOfLines,
  selectable,
  compact = false,
  command = false,
  theme,
}: {
  display: unknown;
  fallback: string;
  expanded?: boolean;
  /** A shell command: masked as text a shell runs (src/broadcast/shellWords.ts). */
  command?: boolean;
  /** Draw the core's compact view while folded (`compact`), for the quick approval card. */
  compact?: boolean;
  prefix?: string;
  prefixStyle?: StyleProp<TextStyle>;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  selectable?: boolean;
  /** Optional explicit transcript theme for surfaces with a fixed appearance (e.g. dark viewer). */
  theme?: TranscriptTheme;
}) {
  const currentTheme = useTranscriptTheme();
  const P = theme ?? currentTheme;
  const styles = useStyles(P);
  const spans = selectSpans(display, expanded, compact);
  const warningHue = toneLook('warning', P.light).hue ?? P.foreground;
  const markerStyle: TextStyle = {
    color: warningHue,
    backgroundColor: withAlpha(warningHue, P.light ? 0.16 : 0.2),
    fontWeight: '600',
  };
  const gapStyle: TextStyle = {
    color: P.muted,
    backgroundColor: P.ink(P.light ? 0.08 : 0.1),
  };

  return (
    <Text {...commandText(command)} style={style} numberOfLines={numberOfLines} selectable={selectable}>
      {prefix ? <Text style={prefixStyle}>{prefix}</Text> : null}
      {spans.length === 0
        ? fallback
        : spans.map((span, index) => {
            const kind = str(span, 'kind');
            const text = str(span, 'text');
            if (kind === 'marker') {
              return (
                <Text key={index} style={[styles.marker, markerStyle]}>
                  {text}
                </Text>
              );
            }
            if (kind === 'gap') {
              return (
                <Text key={index} style={gapStyle}>
                  {text}
                </Text>
              );
            }
            return text;
          })}
    </Text>
  );
}

/**
 * Command box matching `ToneCard`'s `CommandBox`, rendering `ApprovalDisplay` spans with markers
 * and an optional `"Show full command"` / `"Show less"` toggle when shortened.
 */
export function ApprovalCommandBox({
  display,
  command,
  shell,
  expanded: controlledExpanded,
  onToggleExpand,
  moreLabel = 'Show full command',
  lessLabel = 'Show less',
  hideToggle = false,
  cut,
  compact = false,
  theme,
}: {
  display: unknown;
  command: string;
  shell: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  moreLabel?: string;
  lessLabel?: string;
  hideToggle?: boolean;
  /** What the computer left out of the command before it reached the card (`commandCut`), said under it. */
  cut?: string;
  /**
   * The sessions screen's quick approval card: while folded it draws the core's compact view (start, counted gap and
   * real end in about eight lines) with no scroll box, so all of it shows above Allow.
   */
  compact?: boolean;
  /** Optional explicit transcript theme for surfaces with a fixed appearance (e.g. dark viewer). */
  theme?: TranscriptTheme;
}) {
  const styles = useStyles(theme);
  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = controlledExpanded ?? localExpanded;
  const toggle = onToggleExpand ?? (() => setLocalExpanded((was) => !was));
  const shortened = hasShortApprovalDisplay(display) || (compact && hasCompactApprovalDisplay(display));
  const omitted = omittedApprovalChars(display);
  const text = (
    <ApprovalSpansText
      display={display}
      fallback={command}
      expanded={expanded}
      compact={compact}
      command
      prefix={shell ? '$ ' : undefined}
      prefixStyle={styles.promptSign}
      style={styles.commandText}
      selectable
      theme={theme}
    />
  );

  return (
    <View style={styles.column}>
      <View style={styles.commandBox}>
        {compact && !expanded ? (
          text
        ) : (
          <ScrollView style={styles.commandScroll} nestedScrollEnabled>
            {text}
          </ScrollView>
        )}
      </View>
      {shortened && !hideToggle ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            expanded
              ? 'Show less of the command'
              : omitted > 0
                ? `Show full command, ${omitted} ${omitted === 1 ? 'character' : 'characters'} hidden`
                : 'Show full command'
          }
          hitSlop={6}
          onPress={toggle}
        >
          <Text style={styles.toggle}>{expanded ? lessLabel : moreLabel}</Text>
        </Pressable>
      ) : null}
      {cut !== undefined && cut.length > 0 ? <Text style={styles.cut}>{cut}</Text> : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  column: {
    gap: 4,
  },
  commandBox: {
    borderRadius: 9,
    borderWidth: 1,
    borderColor: P.controlBorder,
    backgroundColor: P.light ? 'rgba(0,0,0,0.04)' : 'rgba(0,0,0,0.35)',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  commandScroll: {
    maxHeight: 160,
  },
  commandText: {
    color: P.foreground,
    fontFamily: MONO_FONT,
    fontSize: 12.6,
    lineHeight: 20,
  },
  promptSign: {
    color: P.muted,
  },
  marker: {
    fontFamily: MONO_FONT,
  },
  toggle: {
    color: P.muted,
    fontSize: 12.5,
  },
  cut: {
    color: P.muted,
    fontSize: 12,
    lineHeight: 17,
  },
}));
