import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { commandLabel, commandText } from '../../../broadcast/drawnRegistry';
import { useWasmMaskedText } from '../../../broadcast/wasmMask';
import { useTranscriptFlags } from '../transcript/context';
import { animateNextFold } from '../transcript/foldMotion';
import { strengthenedText } from '../transcript/textStrength';
import { CODE_SIZE, MONO_FONT, PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { ApprovalSpansText, hasApprovalSpans, omittedApprovalChars } from './ApprovalText';
import { isTrue, str, type JsonRecord } from './json';
import { WORK_BUTTON_SLOP } from './workItemParts';

/**
 * An approval's command (gx-chat-core `extras/dock_approvals.rs`): its first lines, wrapped, never
 * cut without saying so; "Show N more lines" opens the rest in place and "Show fewer" folds it, and
 * the lines gxserver itself left out say so. A tap copies the whole command. On its row it lines up with the row's words; in its card (`inCard`) it is as wide as them. Desktop:
 * `dock_command_block` (CDXC:SessionChat 2026-11-20 WHY there: a one-line chip hid most of a
 * multi-line command).
 */
export function ApprovalCommand({ row, inCard = false }: { row: JsonRecord; inCard?: boolean }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const { chatTextStrength } = useTranscriptFlags();
  const body = strengthenedText(P.prose, chatTextStrength, P.light);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const command = str(row, 'command');
  const copyCommand = str(row, 'copyCommand');
  const path = str(row, 'path');
  // `path` is a key the chat core keeps real: masked where drawn.
  const shownPath = useWasmMaskedText(path);
  const hasCommand = command.trim().length > 0;
  const hasPath = path.trim().length > 0;
  if (!hasCommand && !hasPath) return null;
  const display = row.commandDisplay;
  const hasDisplay = hasApprovalSpans(display);
  const more = hasDisplay ? omittedApprovalChars(display) : typeof row.commandMore === 'number' ? row.commandMore : 0;
  const shown = more === 0 || open ? command : str(row, 'commandPreview');
  const cut = str(row, 'commandCut');
  // A Collab message's words are drawn in the chat's own type and copied as a message.
  const plain = isTrue(row, 'commandPlain');
  // Cut whole lines say so with "…" (a line cut short already ends with one).
  const ellipsis = !hasDisplay && more > 0 && !open && !shown.trimEnd().endsWith('…');
  return (
    <View style={[styles.approvalCommandLine, inCard && styles.inCard]}>
      {hasPath ? (
        <ApprovalSpansText
          display={row.pathDisplay}
          fallback={shownPath}
          style={[styles.commandChipText, { color: P.cardMuted }]}
        />
      ) : null}
      {hasCommand ? (
        <Pressable
          accessibilityRole="button"
          {...commandLabel(plain ? 'Copy message ' : 'Copy command ', command, !plain)}
          onPress={() => {
            void Clipboard.setStringAsync(copyCommand || command);
            setCopied(true);
          }}
          style={({ pressed }) => [styles.approvalCommand, pressed && { backgroundColor: P.ink(0.1) }]}
        >
          {hasDisplay ? (
            <ApprovalSpansText
              display={display}
              fallback={command}
              expanded={open}
              command={!plain}
              style={[plain ? styles.approvalMessageText : styles.commandChipText, { color: body }]}
            />
          ) : (
            <Text
              {...commandText(!plain)}
              style={[plain ? styles.approvalMessageText : styles.commandChipText, { color: body }]}
            >
              {shown}
              {ellipsis ? '\n…' : ''}
            </Text>
          )}
          {copied ? <Text style={styles.approvalCommandMeta}>Copied</Text> : null}
        </Pressable>
      ) : null}
      {hasCommand && more > 0 ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={WORK_BUTTON_SLOP}
          onPress={() => {
            animateNextFold();
            setOpen((was) => !was);
          }}
        >
          <Text style={styles.approvalCommandMeta}>
            {open
              ? hasDisplay
                ? 'Show less'
                : 'Show fewer'
              : hasDisplay
                ? 'Show full command'
                : more === 1
                  ? 'Show 1 more line'
                  : `Show ${more} more lines`}
          </Text>
        </Pressable>
      ) : null}
      {cut.length > 0 ? <Text style={styles.approvalCommandMeta}>{cut}</Text> : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  approvalCommandLine: { paddingLeft: 8 + 14 + 10, paddingRight: 8, paddingBottom: 6, gap: 4 },
  approvalCommand: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: P.ink(0.05) },
  approvalCommandMeta: { fontSize: CODE_SIZE, color: P.cardMuted },
  approvalMessageText: { flexShrink: 1, fontSize: PROSE_SIZE, lineHeight: PROSE_LINE },
  commandChipText: { flexShrink: 1, fontFamily: MONO_FONT, fontSize: CODE_SIZE },
  inCard: { paddingLeft: 0, paddingRight: 0, paddingBottom: 0 },
}));
