/**
 * A finished ```mermaid block, drawn: the diagram in the card a code block sits in, with its text a tap away and the
 * larger view (`cards/DiagramPreview.tsx`) behind the picture. A diagram Mermaid cannot read shows its text, as does
 * every diagram while the phone cannot load the drawing code.
 *
 * CDXC:SessionChat 2026-12-24 WHY: the desktop draws a diagram at three quarters of its size or more and lets it scroll
 * inside its card. On a phone that would put a second scrolling area under the reader's thumb, so here the whole diagram
 * is fitted to the card and a tap opens it large enough to read.
 * SEE-ALSO: apps/desktop/src/app/native_chat/mermaid.rs, ../../diagrams/diagramStore.ts
 */

import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { CODE_BLOCK } from '../../../../broadcast/drawnRegistry';
import { useWasmMaskedText } from '../../../../broadcast/wasmMask';
import { NestedHorizontalScroll, NestedVerticalScroll } from '../../../../components/common/HorizontalSwipe';
import { DiagramCopy } from '../../../../copy/diagrams';
import { openChatDiagramPreview } from '../../cards';
import { useDiagram } from '../../diagrams/diagramStore';
import { chatTextSheet } from '../chatText';
import { useOptionalNativeChatUi, useTranscriptEnv } from '../context';
import { Glyph } from '../icons';
import { ignoreHold } from '../messageSelection';
import { highlightText, useOwnFind, useRowFind } from '../searchHighlight';
import { CODE_SIZE, MONO_FONT } from '../theme';
import { BlockLongPress } from './blockLongPress';

const PADDING = 12;
/** The tallest a diagram is drawn (desktop `FIT_HEIGHT`), and the tallest its text shows before it scrolls. */
const FIT_HEIGHT = 480;
const TEXT_HEIGHT = 320;

export function DiagramBlock({
  source: text,
  realSource,
  blockKey,
  selectable,
}: {
  source: string;
  /** The diagram's real text while Broadcast mode masks it, for Copy; never drawn. */
  realSource?: string;
  blockKey: string;
  selectable: boolean;
}) {
  const { theme, previews } = useTranscriptEnv();
  // The picture and the larger view are drawn by a page no `Text` mask reaches, so they get the text already masked.
  const source = useWasmMaskedText(text, { chat: true });
  const inChat = useOptionalNativeChatUi() !== null;
  const diagram = useDiagram(source, theme.light, inChat);
  const [find, findDone] = useOwnFind(useRowFind());
  const [showText, setShowText] = useState(false);
  const [width, setWidth] = useState(0);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    []
  );
  const copy = () => {
    void Clipboard.setStringAsync(realSource ?? text);
    setCopied(true);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  // Built even while the picture shows: the chat's search counts the words in the text, and the matches after this
  // block keep their numbers.
  const words = highlightText(source, find, `${blockKey}.diagram`);
  findDone();
  const drawn = diagram.state === 'drawn' ? diagram : null;
  const picture = drawn?.picture ?? null;
  const openPreview = previews?.openDiagram ?? openChatDiagramPreview;
  const open = drawn === null ? null : () => openPreview(drawn.svg, realSource ?? text);
  const textShows = diagram.state === 'text' || (drawn !== null && (showText || picture === null));
  const fit =
    drawn === null ? 0 : Math.min(1, Math.max(0, width - PADDING * 2) / drawn.width, FIT_HEIGHT / drawn.height);
  return (
    <View
      style={[styles.card, { backgroundColor: theme.light ? '#fafafa' : '#171717', borderColor: theme.border }]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.name}>
          <Glyph name='sitemap' size={13} color={theme.muted} />
          <Text numberOfLines={1} style={[styles.headerText, { color: theme.muted }]}>
            {DiagramCopy.title}
          </Text>
        </View>
        <View style={styles.actions}>
          {picture !== null ? (
            <Pressable
              hitSlop={6}
              style={[styles.action, showText && { backgroundColor: theme.pressed }]}
              onPress={() => setShowText((value) => !value)}
              accessibilityRole='button'
              accessibilityLabel={showText ? DiagramCopy.showDiagram : DiagramCopy.showText}
              accessibilityState={{ selected: showText }}
            >
              <Glyph name='code' size={14} color={showText ? theme.foreground : theme.muted} />
            </Pressable>
          ) : null}
          {open !== null && textShows ? (
            <Pressable
              hitSlop={6}
              style={styles.action}
              onPress={open}
              accessibilityRole='button'
              accessibilityLabel={DiagramCopy.openLarger}
            >
              <Glyph name='arrows-diagonal' size={14} color={theme.muted} />
            </Pressable>
          ) : null}
          <Pressable
            hitSlop={6}
            style={styles.action}
            onPress={copy}
            accessibilityRole='button'
            accessibilityLabel={DiagramCopy.copyText}
          >
            <Glyph name={copied ? 'check' : 'copy'} size={14} color={theme.muted} />
          </Pressable>
        </View>
      </View>
      {textShows ? (
        <NestedVerticalScroll nestedScrollEnabled style={{ maxHeight: TEXT_HEIGHT }}>
          <NestedHorizontalScroll showsHorizontalScrollIndicator={false} contentContainerStyle={styles.body}>
            <BlockLongPress>
              <Text {...CODE_BLOCK} selectable={selectable} style={[styles.text, { color: theme.primary }]}>
                {words}
              </Text>
            </BlockLongPress>
          </NestedHorizontalScroll>
        </NestedVerticalScroll>
      ) : drawn === null || picture === null || open === null ? (
        <Text style={[styles.waiting, { color: theme.muted }]}>{DiagramCopy.drawing}</Text>
      ) : (
        <Pressable
          style={styles.picture}
          onPress={open}
          // The hold is the message's menu, which the native view around the message opens.
          onLongPress={ignoreHold}
          accessibilityRole='imagebutton'
          accessibilityLabel={DiagramCopy.openLarger}
        >
          <Image
            source={{ uri: picture }}
            fadeDuration={0}
            resizeMode='contain'
            style={{ width: drawn.width * fit, height: drawn.height * fit }}
          />
        </Pressable>
      )}
    </View>
  );
}

const styles = chatTextSheet({
  card: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  header: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 6,
    borderBottomWidth: 1,
  },
  name: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  headerText: { fontFamily: MONO_FONT, fontSize: 11 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  action: { width: 26, height: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 14, paddingVertical: 12 },
  text: { fontFamily: MONO_FONT, fontSize: CODE_SIZE, lineHeight: 17.5, textAlign: 'left', writingDirection: 'ltr' },
  waiting: { padding: PADDING, fontSize: 12 },
  picture: { padding: PADDING, alignItems: 'center' },
});
