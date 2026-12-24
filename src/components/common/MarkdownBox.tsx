/**
 * Markdown shown for reading outside a chat (a guide, a prompt, memory, a description): the chat's own renderer, in a
 * box that scrolls by itself once the text is taller than `maxHeight`, so the page around it keeps its place.
 *
 * CDXC:DesignSystem 2026-12-24 DECISION: User: "everywhere in the app that we show markdown like this ... we need to
 * render markdown and show it in a scrollable area (not scroll the whole page basically)". Text fields and side by side
 * comparisons stay plain text.
 * SEE-ALSO: apps/desktop/src/app/window/native_modal_kit/markdown_box.rs, the desktop's twin.
 */

import { useMemo } from 'react';
import { Linking, ScrollView } from 'react-native';

import { useWasmMaskedText } from '../../broadcast/wasmMask';
import { TranscriptEnvProvider, type TranscriptEnv } from '../../chat/native/transcript/context';
import { Markdown } from '../../chat/native/transcript/markdown/Markdown';
import { useTranscriptTheme } from '../../chat/native/transcript/theme';
import type { UserAction } from '../../chat/rust/actions';
import { useAppearance } from '../../theme/useAppearance';

export type MarkdownBoxProps = {
  text: string;
  /** Somebody typed it (or an agent, line by line): every newline stays a line break. */
  breaks?: boolean;
  /** The tallest the text gets before it scrolls inside; leave out where the text already has a scroll area of its own. */
  maxHeight?: number;
  /** The screen around it takes the chat's colours, which can be light while the app is dark, and the other way round. */
  onChat?: boolean;
};

/** There is no chat to answer a link, and the text may be an agent's, so only web and mail links open. */
function openLink(action: UserAction): void {
  if (action.type !== 'openMarkdownLink') return;
  const { href } = action;
  if (/^(https?:\/\/|mailto:)/i.test(href)) void Linking.openURL(href).catch(() => undefined);
}

export default function MarkdownBox({ text, breaks = false, maxHeight, onChat = false }: MarkdownBoxProps) {
  const appearance = useAppearance();
  const theme = useTranscriptTheme(onChat ? undefined : appearance.light);
  const shown = useWasmMaskedText(text, { chat: true });
  const env = useMemo<TranscriptEnv>(
    () => ({
      dispatch: openLink,
      theme,
      simple: false,
      workOpen: false,
      filePreviews: false,
      mutedThinking: false,
      main: false,
    }),
    [theme],
  );
  const words = <Markdown text={shown} realText={text} breaks={breaks} color={onChat ? theme.prose : appearance.foreground} />;
  return (
    <TranscriptEnvProvider value={env}>
      {maxHeight === undefined ? (
        words
      ) : (
        <ScrollView style={{ maxHeight, flexGrow: 0 }} nestedScrollEnabled alwaysBounceVertical={false}>
          {words}
        </ScrollView>
      )}
    </TranscriptEnvProvider>
  );
}
