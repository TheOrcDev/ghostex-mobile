/**
 * What a long press on a chat of the search shows, the desktop's Space: the found message in its chat, or the end of
 * the chat when its name was found, with Open.
 *
 * CDXC:Sessions 2026-12-25 DECISION:
 * User: "i want hitting space to show preview on the right for conversations messages or conversation title match (if conversation title matches then we can Show the bottom of that chat basically". The phone has no Space and no room beside the list, so a long press opens it as a sheet.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { Sheet } from '../../../chat/native/composer/Sheet';
import { RowFindContext } from '../../../chat/native/transcript/searchHighlight';
import { themedStyles, useTranscriptTheme } from '../../../chat/native/transcript/theme';
import { SearchCopy } from '../../../copy/search';
import type { MachineRecord } from '../../../machines/store';
import { readChatPreview, type ChatPreview, type PreviewMessage } from '../../../search/preview';
import { canOpen, type SearchRow } from '../../../search/rows';
import { sessionSearchRelativeTime } from '../../../sessions/sessionSearch';
import MarkdownBox from '../../common/MarkdownBox';

/** How much of the message before the found one stays in sight. */
const FOUND_LEAD = 28;

function Message({ message, needle }: { message: PreviewMessage; needle: string }) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  const time = sessionSearchRelativeTime(message.at, Date.now());
  return (
    <RowFindContext.Provider
      value={
        needle.length === 0
          ? null
          : {
              needle,
              background: theme.searchMatch,
              activeBackground: theme.searchMatchActive,
              active: null,
              activeLabel: null,
              counter: { next: 0 },
            }
      }
    >
      <View style={message.fromUser ? styles.asked : null}>
        {time.length > 0 && message.fromUser ? <Text style={styles.time}>{time}</Text> : null}
        <MarkdownBox text={message.text} breaks={message.fromUser} onChat />
      </View>
    </RowFindContext.Provider>
  );
}

export default function ChatPreviewSheet({
  row,
  machine,
  shown,
  onOpen,
  onClose,
}: {
  /** The chat it shows; null while it is closed. */
  row: SearchRow | null;
  machine: MachineRecord | null;
  /** A text as it may be shown (hidden in Broadcast mode). */
  shown: (text: string) => string;
  onOpen: (row: SearchRow) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  const [preview, setPreview] = useState<ChatPreview | null>(null);
  const scroll = useRef<ScrollViewInstance | null>(null);
  const target = row?.target.kind === 'chat' ? row.target : null;
  /** Where the list opens: at the found message, or at its end. Set until it is there. */
  const landing = useRef(false);

  useEffect(() => {
    if (target === null || machine === null) return undefined;
    let left = false;
    setPreview(null);
    landing.current = true;
    void readChatPreview(machine, target).then((answer) => {
      if (!left) setPreview(answer);
    });
    return () => {
      left = true;
    };
    // The computer's record changes on every poll; it is the row that says what to read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row?.key]);

  const messages = preview?.state === 'messages' ? preview.messages : [];
  const found = messages.some((message) => message.found);
  const placed = useCallback((y: number) => {
    if (landing.current) scroll.current?.scrollTo({ y: Math.max(0, y - FOUND_LEAD), animated: false });
  }, []);
  const words =
    preview === null || (preview.state === 'messages' && messages.length > 0)
      ? null
      : preview.state === 'old'
        ? SearchCopy.previewOld
        : preview.state === 'failed'
          ? SearchCopy.previewFailed
          : SearchCopy.noMessages;

  return (
    <Sheet
      visible={row !== null}
      onClose={onClose}
      title={row === null ? '' : shown(row.title)}
      subtitle={row === null ? '' : shown(row.detail)}
      accessory={
        row !== null && canOpen(row) ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={SearchCopy.open}
            hitSlop={6}
            style={({ pressed }) => [styles.open, pressed ? styles.openPressed : null]}
            onPress={() => onOpen(row)}
          >
            <Text style={styles.openLabel}>{SearchCopy.open}</Text>
          </Pressable>
        ) : null
      }
    >
      {preview === null ? (
        <ActivityIndicator style={styles.waiting} color={theme.cardMuted} />
      ) : words !== null ? (
        <Text style={styles.words}>{words}</Text>
      ) : (
        <ScrollView
          ref={scroll}
          style={styles.list}
          contentContainerStyle={styles.messages}
          // Its rows settle over a few layouts (code, tables): the place holds until the list is touched.
          onScrollBeginDrag={() => {
            landing.current = false;
          }}
          onContentSizeChange={() => {
            if (landing.current && !found) scroll.current?.scrollToEnd({ animated: false });
          }}
        >
          {preview.state === 'messages' && preview.earlier ? (
            <Text style={styles.edge}>{SearchCopy.earlier}</Text>
          ) : null}
          {messages.map((message) => (
            <View
              key={message.id}
              onLayout={message.found ? ({ nativeEvent }) => placed(nativeEvent.layout.y) : undefined}
            >
              <Message message={message} needle={target?.find?.query.trim().toLowerCase() ?? ''} />
            </View>
          ))}
          {preview.state === 'messages' && preview.later ? <Text style={styles.edge}>{SearchCopy.later}</Text> : null}
        </ScrollView>
      )}
    </Sheet>
  );
}

const useStyles = themedStyles((P) => ({
  list: { flexGrow: 0, flexShrink: 1 },
  messages: { gap: 14, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16 },
  asked: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: P.border,
    backgroundColor: P.cardRow,
  },
  time: { color: P.muted, fontSize: 11, marginBottom: 2 },
  edge: { color: P.muted, fontSize: 12, textAlign: 'center' },
  words: { color: P.cardMuted, fontSize: 14, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 },
  waiting: { paddingVertical: 40 },
  open: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: P.mainButton,
  },
  openPressed: { backgroundColor: P.mainButtonPressed },
  openLabel: { color: P.mainButtonText, fontSize: 14, fontWeight: '600' },
}));
