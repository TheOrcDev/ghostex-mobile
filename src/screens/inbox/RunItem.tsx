/**
 * One item of Catch up that is no Live page, as a card: what it says.
 * Its answers stand under the card (`RunFoot.tsx`), so they stay in reach while the words scroll.
 */

import * as Clipboard from 'expo-clipboard';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ApprovalCommandBox } from '../../chat/native/cards/ApprovalText';
import { askColor } from '../../chat/native/cards/askCard';
import { DeckCard } from '../../chat/native/cards';
import { ReadOn } from '../../chat/native/cards/ReadOn';
import { Glyph } from '../../chat/native/cards/icons';
import { ageLabel } from '../../chat/native/cards/questionAge';
import MarkdownBox from '../../components/common/MarkdownBox';
import { InboxCopy } from '../../copy';
import { plainTitle, type InboxItem } from '../../inbox/list';
import type { InboxRunStep } from '../../inbox/run';
import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';

/** The widest an item's words and answers run, on a tablet or a phone on its side. */
export const RUN_COLUMN = 640;
/** What a card has under its last line: its own edge, the cards behind it and the room under them. */
const CARD_EDGE = 44;

function kindOf(item: InboxItem): string {
  const { kinds } = InboxCopy;
  if (item.review !== null) return kinds.review;
  if (item.finished) return kinds.finished;
  if (item.page !== null) return kinds.page;
  switch (item.kind) {
    case 'secret':
    case 'approval':
    case 'todo':
    case 'blocked':
    case 'wait':
    case 'suggestion':
      return kinds[item.kind];
    default:
      return kinds.question;
  }
}

/** What an item is and how old: the line at the top of its card. */
export function runItemKind(item: InboxItem, nowMs: number): string {
  return [kindOf(item), item.at === null ? '' : ageLabel(nowMs, item.at)].filter((part) => part.length > 0).join(' · ');
}

function CardHead({ kind, urgent = false, tools }: { kind: string; urgent?: boolean; tools: ReactNode }) {
  const { muted, light } = useAppearance();
  return (
    <View style={styles.meta}>
      <Text style={[styles.small, { color: muted }]}>{kind}</Text>
      {urgent ? (
        <Text numberOfLines={1} style={[styles.small, styles.waits, { color: askColor(light) }]}>
          {InboxCopy.agentWaits}
        </Text>
      ) : (
        <View style={styles.waits} />
      )}
      {tools}
    </View>
  );
}

/** A card of the deck in the middle of the room, which scrolls when it is longer than that. */
export function Card({ left, children }: { left: number; children: ReactNode }) {
  return (
    <ReadOn style={styles.fill} contentContainerStyle={styles.room} edge={CARD_EDGE} column={RUN_COLUMN - 28}>
      <View style={styles.column}>
        <DeckCard left={left}>{children}</DeckCard>
      </View>
    </ReadOn>
  );
}

export default function RunItem({
  step,
  left,
  tools,
  nowMs,
  masked,
  forAgents,
}: {
  step: InboxRunStep;
  /** How many cards are still to come. */
  left: number;
  /** The ⋯ at the end of the card's first line. */
  tools: ReactNode;
  nowMs: number;
  masked: (text: string) => string;
  /** The item's links and numbers show too, picked in its ⋯. */
  forAgents: boolean;
}) {
  const appearance = useAppearance();
  const { foreground, muted, border } = appearance;
  const [first] = step.entries;
  if (first === undefined) return null;
  const { item } = first;
  const { allows, review, why } = item;
  const toCheck = review?.what ?? '';
  return (
    <Card left={left}>
      <CardHead kind={runItemKind(item, nowMs)} urgent={step.urgent && !item.nobodyWaits} tools={tools} />
      <Text accessibilityRole="header" style={[styles.title, { color: foreground }]}>
        {masked(plainTitle(item))}
      </Text>
      {item.from.length > 0 && item.from !== kindOf(item) ? (
        <Text style={[styles.small, { color: muted }]}>{masked(item.from)}</Text>
      ) : null}
      {allows !== null ? (
        <>
          {allows.path.length > 0 ? <Text style={[styles.words, { color: muted }]}>{masked(allows.path)}</Text> : null}
          <ApprovalCommandBox display={null} command={masked(allows.code)} shell={false} cut={allows.more} />
          {allows.why.length > 0 ? <Text style={[styles.words, { color: muted }]}>{masked(allows.why)}</Text> : null}
        </>
      ) : null}
      {item.body.length > 0 ? (
        <MarkdownBox text={item.body} />
      ) : item.detail.length > 0 ? (
        <Text style={[styles.words, { color: foreground }]}>{masked(item.detail)}</Text>
      ) : null}
      {toCheck.length > 0 ? (
        <View style={styles.why}>
          <Text style={[styles.words, styles.toCheck, { color: foreground }]}>{InboxCopy.whatToCheck}</Text>
          <Text style={[styles.words, { color: foreground }]}>{masked(toCheck)}</Text>
        </View>
      ) : null}
      {item.copies.length > 0 ? (
        <View style={[styles.command, { backgroundColor: appearance.neutralFill }]}>
          <Text style={[styles.commandText, { color: foreground }]}>{masked(item.copies)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={InboxCopy.copy}
            hitSlop={8}
            onPress={() => void Clipboard.setStringAsync(item.copies)}
            style={({ pressed }) => pressed && { opacity: 0.6 }}
          >
            <Glyph name="copy" size={17} color={muted} />
          </Pressable>
        </View>
      ) : null}
      {forAgents && item.forAgents.length > 0 ? (
        <View style={[styles.agents, { borderColor: border }]}>
          <Text style={[styles.small, { color: muted }]}>{InboxCopy.forAgents}</Text>
          <MarkdownBox text={item.forAgents} />
        </View>
      ) : null}
      {why !== null ? (
        <View style={styles.why}>
          <Text style={[styles.small, { color: muted }]}>{why.label}</Text>
          <Text numberOfLines={4} style={[styles.small, { color: muted }]}>
            {masked(why.text)}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  room: { flexGrow: 1, justifyContent: 'center', paddingTop: 12, paddingBottom: 16 },
  column: { width: '100%', maxWidth: RUN_COLUMN, alignSelf: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 26, marginRight: -8 },
  waits: { flex: 1, minWidth: 0 },
  title: { fontSize: 20, lineHeight: 27, fontWeight: '600' },
  words: { fontSize: 15, lineHeight: 22 },
  toCheck: { fontWeight: '500' },
  small: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  command: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: GhostexRadii.card,
  },
  commandText: { flex: 1, fontSize: 13, lineHeight: 19, fontFamily: 'monospace' },
  why: { paddingTop: 4 },
  agents: { gap: 2, paddingHorizontal: 12, paddingVertical: 9, borderWidth: GhostexStrokeWidth, borderRadius: GhostexRadii.card },
});
