/**
 * Script extensions' HTML slots above the chat box (gx-chat-core `chatExtensionSlots`), each a small WebView in the
 * chat's theme, the phone's twin of the desktop's windowless pages (`native_chat/chat_extension_slots.rs`). They sit
 * above the dock, as the desktop's sit between the error cards and the dock.
 *
 * CDXC:Extensions 2026-12-09 WHY:
 * The desktop loads a slot from its address on the local gxserver with the page token in it. The phone cannot reach
 * that address: gxserver runs on the computer and the phone reaches it only through the chat link's forward. So the
 * page comes over the chat link as HTML (`/api/chatExtensionSlotPage`, owner devices only, the same door the
 * phone's other chat calls use) and loads from a string, with the slot route's Content-Security-Policy put back as
 * a meta tag so the page reaches no network. The bridge gxserver put first in the page talks to this view through
 * `window.ReactNativeWebView.postMessage`; a `send` goes to `/api/chatExtensionSlotMessage` with the chat box's
 * draft, the page gets the answer through `window.__ghostexSlotHostReceive`, and the answer's effects go to the core
 * (`applyChatExtensionEffects`). The page reloads when its revision moves, which the computer's sessions list brings.
 * SEE-ALSO: server/src/extensions/script/routes.rs (the routes and the bridge), docs/2026-12-09/chat-extensions/CONTRACT.md.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

import type { MachineConnectionTarget } from '../../../machines/credentials';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import type { ChatExtensionSlot } from '../../rust/document';
import { chatMachineLink } from '../../rust/machine-link';
import type { RustChat } from '../../rust/useRustChat';
import { COMPOSER_TOP_PADDING, STACK_GAP } from '../cards/NativeChatCards';
import { useTranscriptTheme, type TranscriptTheme } from '../transcript/theme';

const SLOT_HEIGHT_MIN = 24;
const SLOT_HEIGHT_MAX = 320;
const SLOT_GAP = 6;
const SLOT_RADIUS = 8;
/** Reading a slot's page. */
const PAGE_TIMEOUT_MS = 15_000;
/** An extension's handler has 30 s; the call waits a little longer than that (desktop `SLOT_MESSAGE_TIMEOUT`). */
const MESSAGE_TIMEOUT_MS = 40_000;
/** The slot route's policy (gxserver `SLOT_PAGE_CSP`), as the page's own meta tag. */
const SLOT_PAGE_CSP =
  "default-src 'self' 'unsafe-inline' data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'";

type SlotTheme = {
  dark: boolean;
  accent: string;
  background: string;
  foreground: string;
  muted: string;
  border: string;
  font: string;
};

type ChatExtensionResponse = { ok: boolean; effects: unknown[]; message?: string };

function slotTheme(P: TranscriptTheme): SlotTheme {
  return {
    dark: !P.light,
    accent: P.accent,
    background: P.background,
    foreground: P.foreground,
    muted: P.muted,
    border: P.border,
    font: 'system-ui, -apple-system, sans-serif',
  };
}

function clampHeight(height: number): number {
  return Math.max(SLOT_HEIGHT_MIN, Math.min(SLOT_HEIGHT_MAX, Math.round(height)));
}

/** The page with the slot route's policy as a meta tag right after its `<head>`. */
function withPolicy(html: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${SLOT_PAGE_CSP}">`;
  const head = /<head(\s[^>]*)?>/iu.exec(html);
  if (head === null) return `${meta}${html}`;
  const at = head.index + head[0].length;
  return `${html.slice(0, at)}${meta}${html.slice(at)}`;
}

function response(answer: { result?: unknown; error: { message: string } | null }): ChatExtensionResponse {
  if (answer.error !== null) return { ok: false, effects: [], message: answer.error.message };
  const body = answer.result;
  if (typeof body !== 'object' || body === null) return { ok: false, effects: [], message: 'No answer.' };
  const read = body as Partial<ChatExtensionResponse>;
  return {
    ok: read.ok === true,
    effects: Array.isArray(read.effects) ? read.effects : [],
    ...(typeof read.message === 'string' ? { message: read.message } : {}),
  };
}

/** Hands the page a message through the bridge's receiver (`bridge.js`). */
function deliverTo(webview: WebView<object> | null, message: unknown): void {
  webview?.injectJavaScript(
    `window.__ghostexSlotHostReceive && window.__ghostexSlotHostReceive(${JSON.stringify(message)}); true;`,
  );
}

/** The slots of this chat, above the dock; nothing while the chat has none. */
export function ChatExtensionSlots({
  chat,
  slots,
  machine,
  projectId,
  sessionId,
  gapBelow,
}: {
  chat: RustChat;
  slots: readonly ChatExtensionSlot[] | undefined;
  machine: MachineConnectionTarget;
  projectId: string;
  sessionId: string;
  gapBelow: number;
}) {
  if (slots === undefined || slots.length === 0) return null;
  return (
    <View style={[styles.column, { paddingBottom: gapBelow }]}>
      {slots.map((slot) => (
        <SlotView
          key={`${slot.extension}/${slot.id}`}
          chat={chat}
          slot={slot}
          machine={machine}
          session={`${projectId}:${sessionId}`}
        />
      ))}
    </View>
  );
}

function SlotView({
  chat,
  slot,
  machine,
  session,
}: {
  chat: RustChat;
  slot: ChatExtensionSlot;
  machine: MachineConnectionTarget;
  session: string;
}) {
  const P = useTranscriptTheme();
  const theme = useMemo(() => slotTheme(P), [P]);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const webview = useRef<WebView<object>>(null);
  // The page as last read, with the revision it was read for: the one shown keeps showing until the next arrives.
  const [page, setPage] = useState<{ revision: number; html: string } | null>(null);
  const [failed, setFailed] = useState(false);
  /*
   * CDXC:ScreenshotMode 2026-12-17 WHY: a slot is the extension's own HTML in a WebView, which no mask reaches; an
   * extension showing an email showed it whole (Astra sixteenth check). In Broadcast mode the slot is covered, its page
   * not even loaded (a screen reader would read it under a cover), until Show; that lasts one broadcast, as the Docs
   * viewer's Show this file.
   */
  const broadcastMode = useBroadcastMode();
  const [shownInBroadcast, setShownInBroadcast] = useState(false);
  const [shownBroadcastMode, setShownBroadcastMode] = useState(broadcastMode);
  if (shownBroadcastMode !== broadcastMode) {
    setShownBroadcastMode(broadcastMode);
    setShownInBroadcast(false);
  }
  const covered = broadcastMode && (!shownInBroadcast || shownBroadcastMode !== broadcastMode);
  // A height the page asked for with `ghostex.resize`, for this revision.
  const [asked, setAsked] = useState<{ revision: number; height: number } | null>(null);

  // The page, again whenever its revision moves.
  useEffect(() => {
    let live = true;
    setFailed(false);
    const revision = slot.revision;
    void chatMachineLink(machine)
      .rpc('chatExtensionSlotPage', { extension: slot.extension, session, slot: slot.id }, PAGE_TIMEOUT_MS)
      .then((answer) => {
        if (!live) return;
        const read = answer.error === null ? (answer.result as { html?: unknown } | null) : null;
        if (read === null || typeof read.html !== 'string') {
          setFailed(true);
          return;
        }
        setPage({ revision, html: withPolicy(read.html) });
      });
    return () => {
      live = false;
    };
  }, [machine, session, slot.extension, slot.id, slot.revision]);

  const deliver = (message: unknown): void => deliverTo(webview.current, message);

  // The theme follows the chat's.
  useEffect(() => {
    deliverTo(webview.current, { type: 'theme', theme });
  }, [theme]);

  const send = (id: unknown, data: unknown): void => {
    const composer = chatRef.current.state?.composer;
    const text = composer?.text ?? '';
    const caret = Math.min(text.length, composer?.selection.end ?? text.length);
    void chatMachineLink(machine)
      .rpc(
        'chatExtensionSlotMessage',
        { extension: slot.extension, slot: slot.id, session, data: data ?? null, draft: { text, caret, revision: 0 } },
        MESSAGE_TIMEOUT_MS,
      )
      .then((answer) => {
        const answered = response(answer);
        deliver({ type: 'reply', id, response: answered });
        chatRef.current.dispatch({
          type: 'applyChatExtensionEffects',
          extension: slot.extension,
          effects: answered.effects,
          draftText: text,
          ...(answered.ok ? {} : { error: answered.message ?? '' }),
        });
      });
  };

  const onMessage = (event: WebViewMessageEvent): void => {
    let message: unknown;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (typeof message !== 'object' || message === null) return;
    const read = message as { ghostexSlot?: unknown; type?: unknown; id?: unknown; data?: unknown; height?: unknown };
    if (read.ghostexSlot !== 1) return;
    if (read.type === 'send') send(read.id, read.data);
    else if (read.type === 'resize' && typeof read.height === 'number') {
      setAsked({ revision: slot.revision, height: clampHeight(read.height) });
    } else if (read.type === 'ready') deliver({ type: 'theme', theme: themeRef.current });
  };

  // The page stays on its own HTML: it opens no other address.
  const onShouldStartLoad = (request: ShouldStartLoadRequest): boolean => /^(about|data):/iu.test(request.url);

  if (failed) return null;
  const height = clampHeight(asked !== null && asked.revision === slot.revision ? asked.height : slot.height);
  return (
    <View
      accessibilityLabel={slot.title}
      style={[styles.slot, { height, borderColor: P.border, backgroundColor: P.background }]}
    >
      {covered ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Extension hidden in Broadcast mode. Show it"
          onPress={() => setShownInBroadcast(true)}
          style={styles.cover}
        >
          <Text numberOfLines={1} style={[styles.coverText, { color: P.muted }]}>
            Hidden while broadcasting · Show
          </Text>
        </Pressable>
      ) : page === null ? null : (
        <WebView<object>
          // A new revision is a new page.
          key={page.revision}
          ref={webview}
          source={{ html: page.html }}
          originWhitelist={['about:*', 'data:*']}
          onShouldStartLoadWithRequest={onShouldStartLoad}
          injectedJavaScriptBeforeContentLoaded={`window.__ghostexInitialTheme = ${JSON.stringify(theme)}; true;`}
          onMessage={onMessage}
          setSupportMultipleWindows={false}
          javaScriptCanOpenWindowsAutomatically={false}
          allowsLinkPreview={false}
          style={styles.page}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  /** The Inbox dock's column (WorkCards.tsx `dockColumn`), as the suggested prompt's. */
  column: {
    width: '100%',
    maxWidth: 768,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingTop: STACK_GAP - COMPOSER_TOP_PADDING,
    gap: SLOT_GAP,
  },
  slot: {
    width: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: SLOT_RADIUS,
    overflow: 'hidden',
  },
  page: { flex: 1, backgroundColor: 'transparent' },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  coverText: { fontSize: 12 },
});
