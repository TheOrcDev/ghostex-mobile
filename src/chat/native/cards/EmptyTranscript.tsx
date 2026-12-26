/**
 * What the transcript area shows while it has no rows. Port of desktop `new_session_welcome.rs`
 * and `transcript_reveal.rs`:
 *
 * - `loadingStage` set (or no status yet): the loading hold, blank; the skeleton rows while
 *   Ghostex is not answering (`transcriptSkeleton`, no text: the core retries every 2 s), or the
 *   core's `loadingNotice` (a read running long) and its Try now button;
 * - `newSessionWelcome`: the agent mark and "What should we build with X?";
 * - a ready transcript with no rows: nothing (React's empty message list);
 * - otherwise `emptyState`'s title and detail in the shared notice card, with its retry button when the chat errored.
 *
 * The transcript screen renders this in place of its list when `items` is empty.
 */

import { useEffect, useRef } from 'react';
import { Animated, Easing, Text, View } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { AgentMark } from './agentMark';
import { chatLookOf } from '../transcript/context';
import { themedStyles } from '../transcript/theme';
import { NoticeCard } from '../../../components/common/NoticeCard';
import { ChiefWelcome } from './ChiefWelcome';
import { useChatShown } from '../chatShown';

/**
 * CDXC:SessionChat 2026-12-26 DECISION:
 * User, about the three starter tasks under a new chat's headline (Explore this folder, Plan something new, Fix a bug):
 * "please remove these 3 here on mobile, no need for them". The phone shows only the mark and the headline; the desktop
 * keeps its own (`STARTER_TASKS` in apps/desktop/src/app/native_chat/new_session_welcome.rs). Replaces the phone part of
 * the 2026-12-06 decision that offered the same three on both.
 */
export function EmptyTranscript({ chat, document }: { chat: RustChat; document: ChatDocument | null }) {
  const styles = useStyles();
  const retry = () => chat.dispatch({ type: 'retry' });
  const stage =
    document === null ? 'indicator' : (document.loadingStage ?? (document.status == null ? 'indicator' : null));
  if (document === null || stage !== null) {
    if (document?.transcriptSkeleton === true) return <TranscriptSkeleton document={document} />;
    const notice = document?.loadingNotice ?? null;
    return (
      <View style={styles.region}>
        {notice !== null ? (
          <NoticeCard
            icon="clock"
            style={styles.card}
            title={notice.title}
            detail={notice.detail || null}
            action={{ label: notice.action, onPress: retry }}
            alreadyMasked
          />
        ) : null}
      </View>
    );
  }
  // Ask Ghostex AI's own card in place of the mark and the headline (ChiefWelcome.tsx).
  if (document.chiefWelcome !== null && document.chiefWelcome !== undefined) {
    return <ChiefWelcome chat={chat} card={document.chiefWelcome} />;
  }
  const welcome = document.newSessionWelcome;
  if (welcome !== null && welcome !== undefined) {
    return (
      <View style={[styles.region, styles.welcome]}>
        <View style={styles.markCard}>
          <AgentMark icon={welcome.icon} size={28} />
        </View>
        {welcome.showTitle !== false ? (
          /* One line at every width, shrunk to fit a narrow phone (CDXC:SessionChat 2026-11-20 in gx-chat-core
              `extras/welcome.rs`: "make the text there not wrap"). */
          <Text style={styles.welcomeTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {(welcome.title || 'What should we work on?').replace(/\n/g, ' ')}
          </Text>
        ) : null}
      </View>
    );
  }
  if (document.view?.kind === 'ready') return <View style={styles.region} />;
  return (
    <View style={[styles.region, styles.empty]}>
      <NoticeCard
        tone={document.status === 'error' ? 'error' : 'neutral'}
        icon={document.status === 'error' ? undefined : 'message'}
        style={styles.card}
        title={document.emptyState?.title || (document.status === 'error' ? "Chat didn't load" : 'No messages yet')}
        detail={document.emptyState?.detail ?? null}
        action={
          document.status === 'error' ? { label: document.emptyState?.action ?? 'Try again', onPress: retry } : null
        }
        alreadyMasked
      />
    </View>
  );
}

/**
 * `packages/gx-chat-core/visual/transcript-skeleton.json`, the rows the desktop's loading hold
 * draws while Ghostex is not answering (`transcript_reveal.rs`; CDXC:SessionChat 2026-10-08 in
 * `packages/gx-chat-core/src/session/constants.rs`).
 */
const SKELETON = {
  topPadding: 32,
  rowGap: 32,
  barHeight: 10,
  barGap: 12,
  bubbleHeight: 60,
  bubbleRadius: 16,
  tint: 0.12,
  pulseMs: 1400,
  pulseMinOpacity: 0.5,
  rows: [
    { user: true, widths: [0.42] },
    { user: false, widths: [0.94, 0.88, 0.97, 0.62, 0.91, 0.84, 0.96, 0.9, 0.78, 0.93, 0.5] },
    { user: true, widths: [0.3] },
    { user: false, widths: [0.9, 0.96, 0.8, 0.92, 0.45, 0.95, 0.87, 0.98, 0.83, 0.91, 0.76, 0.94, 0.89, 0.58] },
    { user: true, widths: [0.52] },
    { user: false, widths: [0.86, 0.7, 0.93, 0.97, 0.82, 0.9, 0.88, 0.64] },
  ],
} as const;

/**
 * The skeleton follows the chat look the way your messages do (desktop `transcript_skeleton`): Left
 * aligned puts its bubbles on the left, Band draws them across the column, and Compact halves the
 * gap between its rows. Before the first read carries `chatLook` it draws at Default.
 */
function TranscriptSkeleton({ document }: { document: ChatDocument }) {
  const styles = useStyles();
  const look = chatLookOf(document);
  const bubbleLook =
    look.userStyle === 'band'
      ? styles.skeletonBand
      : look.messageLayout === 'left'
        ? styles.skeletonBubbleLeft
        : null;
  const pulse = useRef(new Animated.Value(1)).current;
  // Only while the chat is on screen (`chatShown.ts`).
  const shown = useChatShown();
  useEffect(() => {
    if (!shown) return undefined;
    const half = SKELETON.pulseMs / 2;
    const easing = Easing.inOut(Easing.quad);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: SKELETON.pulseMinOpacity, duration: half, easing, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: half, easing, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, shown]);
  return (
    <Animated.View
      accessibilityLabel="Loading chat…"
      style={[styles.skeleton, look.spacing === 'compact' && styles.skeletonCompact, { opacity: pulse }]}
    >
      {SKELETON.rows.map((row, index) =>
        row.user ? (
          <View key={index} style={[styles.skeletonBubble, { width: `${row.widths[0] * 100}%` }, bubbleLook]} />
        ) : (
          <View key={index} style={styles.skeletonLines}>
            {row.widths.map((width, line) => (
              <View key={line} style={[styles.skeletonBar, { width: `${width * 100}%` }]} />
            ))}
          </View>
        ),
      )}
    </Animated.View>
  );
}

const useStyles = themedStyles((P) => ({
  region: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 24,
  },
  welcome: {
    gap: 14,
  },
  markCard: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: P.markCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeTitle: {
    color: P.foreground,
    fontSize: 22,
    lineHeight: 27.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  empty: {
    paddingBottom: 24,
  },
  /** A notice in the empty chat: the shared card, as wide as a phone column. */
  card: {
    width: '100%',
    maxWidth: 420,
  },
  skeleton: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    paddingHorizontal: 16,
    paddingTop: SKELETON.topPadding,
    gap: SKELETON.rowGap,
  },
  skeletonBubble: {
    alignSelf: 'flex-end',
    height: SKELETON.bubbleHeight,
    borderRadius: SKELETON.bubbleRadius,
    backgroundColor: P.ink(SKELETON.tint),
  },
  skeletonCompact: {
    gap: SKELETON.rowGap / 2,
  },
  skeletonBubbleLeft: {
    alignSelf: 'flex-start',
  },
  skeletonBand: {
    alignSelf: 'stretch',
    width: '100%',
    borderRadius: 8,
  },
  skeletonLines: {
    gap: SKELETON.barGap,
  },
  skeletonBar: {
    height: SKELETON.barHeight,
    borderRadius: SKELETON.barHeight / 2,
    backgroundColor: P.ink(SKELETON.tint),
  },
}));
