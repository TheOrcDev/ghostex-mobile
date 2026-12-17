/**
 * A tool's detail block (desktop `tool_body` in `tool_run.rs`), shared by the tool rows and the
 * tool-call card.
 */

import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { RUNNABLE_CODE } from '../../../broadcast/drawnRegistry';
import { NestedVerticalScroll } from '../../../components/common/HorizontalSwipe';

import { useTranscriptEnv } from './context';
import { Glyph } from './icons';
import { CODE_LINE, CODE_SIZE, MONO_FONT, PROSE_LINE, PROSE_SIZE } from './theme';
import { chatTextSheet } from './chatText';

/**
 * One labelled block of a tool's detail: verbatim monospaced text in a height-capped box, selectable
 * with a long press. A non-empty `copyText` puts the copy button for the whole call on its label row
 * (desktop `tool_run.rs`). `copyPending` keeps that button while the core reads a cut output back whole
 * (gx-chat-core `output_cut.rs`): a press then copies as soon as the full text is here.
 */
export function ToolBody({
  label,
  content,
  failed,
  copyText,
  copyPending = false,
  command = false,
}: {
  label: string | null;
  content: string;
  failed: boolean;
  copyText: string;
  copyPending?: boolean;
  /** A shell command: masked as text a shell runs (src/broadcast/shellWords.ts). */
  command?: boolean;
}) {
  // Tool call lines cut a long output at 12 lines instead of capping its box (`ToolCard.tsx`).
  const { theme, toolLines } = useTranscriptEnv();
  return (
    <View style={styles.bodyGroup}>
      <ToolBodyHeader label={label} copyText={copyText} copyPending={copyPending} />
      <NestedVerticalScroll
        nestedScrollEnabled
        style={[styles.bodyBox, toolLines === true && styles.bodyBoxUncapped, { backgroundColor: theme.input }]}
        contentContainerStyle={styles.bodyContent}
      >
        <Text
          {...(command ? RUNNABLE_CODE : {})}
          selectable
          style={[styles.bodyText, { color: failed ? theme.error : theme.muted }]}
        >
          {content}
        </Text>
      </NestedVerticalScroll>
    </View>
  );
}

/**
 * A detail block's label row, with the copy button for the whole call when `copyText` is set or
 * `copyPending` (desktop `tool_body_header`). Nothing when it has neither.
 */
export function ToolBodyHeader({
  label,
  copyText,
  copyPending = false,
}: {
  label: string | null;
  copyText: string;
  copyPending?: boolean;
}) {
  const { theme } = useTranscriptEnv();
  const [copied, setCopied] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const copy = useCallback(() => {
    if (copyText.length === 0) {
      setWaiting(true);
      return;
    }
    void Clipboard.setStringAsync(copyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [copyText]);
  useEffect(() => {
    if (!waiting || copyText.length === 0) return;
    setWaiting(false);
    copy();
  }, [copy, copyText, waiting]);
  const copyShown = copyText.length > 0 || copyPending;
  if (label === null && !copyShown) return null;
  return (
    <View style={styles.bodyHeader}>
      <Text numberOfLines={1} style={[styles.bodyLabel, { color: theme.muted }]}>
        {label ?? ''}
      </Text>
      {copyShown ? (
        <Pressable
          hitSlop={6}
          onPress={copy}
          accessibilityRole="button"
          accessibilityLabel={copied ? 'Copied' : 'Copy tool call'}
          style={({ pressed }) => [styles.copyAction, pressed && { backgroundColor: theme.pressed }]}
        >
          <Glyph name={copied ? 'check' : 'copy'} size={14} color={theme.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * An open call's full description, above its Command and Result: the row's title is cut to one line,
 * so this is where the whole of it reads, wrapped and selectable with a long press.
 * CDXC:SessionChat 2026-11-15 DECISION: User, of tool rows on the phone cut with "…" and nowhere to
 * read the rest: "I'm not able to read the text here when I want to read a tool"; Q3293 picked "Open
 * row adds a Description line" over wrapping the title, two-line titles or a hold sheet. Shut rows
 * stay one line; the desktop is unchanged.
 */
export function ToolDescription({ text }: { text: string }) {
  const { theme } = useTranscriptEnv();
  return (
    <View style={styles.bodyGroup}>
      <View style={styles.bodyHeader}>
        <Text numberOfLines={1} style={[styles.bodyLabel, { color: theme.muted }]}>
          Description
        </Text>
      </View>
      <Text selectable style={[styles.descriptionText, { color: theme.foreground }]}>
        {text}
      </Text>
    </View>
  );
}

const styles = chatTextSheet({
  bodyGroup: { gap: 4, minWidth: 0 },
  bodyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 },
  bodyLabel: { fontSize: 12.25, flexShrink: 1 },
  copyAction: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  bodyBox: { maxHeight: 220.75, borderRadius: 6 },
  bodyBoxUncapped: { maxHeight: undefined },
  bodyContent: { paddingHorizontal: 10, paddingVertical: 8 },
  bodyText: { fontFamily: MONO_FONT, fontSize: CODE_SIZE, lineHeight: CODE_LINE },
  descriptionText: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE },
});
