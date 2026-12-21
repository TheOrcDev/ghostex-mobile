/**
 * A GBot's desk above its chat on the phone (`gbotDesk`, gx-chat-core `extras/gbot_desk.rs`): one strip with the
 * bot's face, what it is doing, its next run and its counts, which a tap opens into the desk's sections (open work,
 * routines, recent, memory, files). The core words every row; this draws them.
 *
 * CDXC:GBots 2026-12-11 DECISION in server/src/gbots/desk.rs (the Desk view the user picked).
 * SEE-ALSO: apps/desktop/src/app/native_chat/gbot_desk.rs (the desktop's same desk).
 */
import { Pressable, ScrollView, Text, View } from 'react-native';
import GbotFace from '../../../components/sessions/GbotFace';
import type { ChatDocument, GbotDeskRow } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { Glyph } from './icons';
import { PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';

/** The open desk's tallest before it scrolls. */
const DESK_MAX = 320;

function statusColor(status: string, muted: string): string {
  if (status === 'working') return '#c68a06';
  if (status === 'waiting') return '#e5a33a';
  if (status === 'paused') return muted;
  return '#3fb27f';
}

function toneColor(tone: string, fallback: string, muted: string): string {
  if (tone === 'good') return '#3fb27f';
  if (tone === 'bad') return '#e5534b';
  if (tone === 'muted') return muted;
  return fallback;
}

function Row({ row, chat }: { row: GbotDeskRow; chat: RustChat }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const opens = row.path !== '';
  return (
    <Pressable
      disabled={!opens}
      accessibilityRole={opens ? 'button' : undefined}
      onPress={() => chat.dispatch({ type: 'openMarkdownLink', href: row.path, external: false })}
      style={({ pressed }) => [styles.row, pressed && opens && styles.rowPressed]}
    >
      <View style={[styles.dot, { backgroundColor: toneColor(row.tone, P.ink(0.18), P.mutedInk(0.5)) }]} />
      <View style={styles.rowText}>
        <Text style={row.tone === 'muted' ? styles.rowTitleMuted : styles.rowTitle}>{row.title}</Text>
        {row.detail ? (
          <Text style={styles.rowDetail} numberOfLines={1}>
            {row.detail}
          </Text>
        ) : null}
      </View>
      {row.when ? <Text style={styles.rowWhen}>{row.when}</Text> : null}
    </Pressable>
  );
}

/** The strip at the top of a GBot's chat, and its desk while open. */
export function GbotDeskBar({ chat, document }: { chat: RustChat; document: ChatDocument }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const desk = document.gbotDesk;
  if (!desk) return null;
  const open = desk.open;
  return (
    <View accessibilityLabel={`${desk.name}'s desk`} style={styles.desk}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${desk.name}'s desk: ${desk.statusLine}`}
        accessibilityState={{ expanded: open }}
        onPress={() => chat.dispatch({ type: 'setGbotDeskOpen', open: !open })}
        style={({ pressed }) => [styles.strip, pressed && styles.stripPressed]}
      >
        <GbotFace face={desk.face} color={desk.colorHex || '#9fb0ff'} paused={desk.status === 'paused'} size={20} />
        <Text style={styles.name}>{desk.name}</Text>
        <View style={[styles.statusDot, { backgroundColor: statusColor(desk.status, P.mutedInk(0.6)) }]} />
        <Text style={styles.status} numberOfLines={1}>
          {desk.statusLine}
          {desk.nextLine ? <Text style={styles.next}>{` · ${desk.nextLine}`}</Text> : null}
        </Text>
        <Glyph name={open ? 'chevron-up' : 'chevron-down'} size={14} color={P.cardMuted} />
      </Pressable>
      {open ? (
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} nestedScrollEnabled>
          {desk.counts.length > 0 ? <Text style={styles.counts}>{desk.counts.join(' · ')}</Text> : null}
          {desk.role ? <Text style={styles.role}>{desk.role}</Text> : null}
          {desk.sections.map((section) => (
            <View key={section.id} style={styles.section}>
              <Text style={styles.heading}>
                {section.title.toUpperCase()}
                {section.more ? <Text style={styles.more}>{` · ${section.more}`}</Text> : null}
              </Text>
              {section.rows.length === 0 ? (
                <Text style={styles.empty}>{section.empty}</Text>
              ) : (
                section.rows.map((row, index) => <Row key={`${section.id}:${index}`} row={row} chat={chat} />)
              )}
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  desk: {
    borderBottomWidth: 1,
    borderBottomColor: P.ink(0.08),
  },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stripPressed: {
    backgroundColor: P.ink(0.05),
  },
  name: {
    color: P.foreground,
    fontSize: PROSE_SIZE - 1,
    fontWeight: '600',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  status: {
    flex: 1,
    minWidth: 0,
    color: P.foreground,
    fontSize: PROSE_SIZE - 1,
  },
  next: {
    color: P.cardMuted,
  },
  body: {
    maxHeight: DESK_MAX,
    borderTopWidth: 1,
    borderTopColor: P.ink(0.06),
  },
  bodyContent: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  counts: {
    color: P.cardMuted,
    fontSize: PROSE_SIZE - 2,
  },
  role: {
    color: P.cardMuted,
    fontSize: PROSE_SIZE - 1,
  },
  section: {
    gap: 4,
  },
  heading: {
    color: P.cardMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  more: {
    fontWeight: '400',
  },
  empty: {
    color: P.cardMuted,
    fontSize: PROSE_SIZE - 1.5,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 3,
    paddingHorizontal: 4,
    borderRadius: 6,
  },
  rowPressed: {
    backgroundColor: P.ink(0.06),
  },
  dot: {
    marginTop: 7,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    color: P.foreground,
    fontSize: PROSE_SIZE - 1,
  },
  rowTitleMuted: {
    color: P.cardMuted,
    fontSize: PROSE_SIZE - 1,
  },
  rowDetail: {
    color: P.cardMuted,
    fontSize: PROSE_SIZE - 2,
  },
  rowWhen: {
    color: P.cardMuted,
    fontSize: PROSE_SIZE - 2,
  },
}));
