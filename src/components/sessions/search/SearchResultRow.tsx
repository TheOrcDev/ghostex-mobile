/** One row of the search: its icon, its name, where it is, the words of a found message, and when. */

import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { AGENT_ICONS } from '../../../assets/agentIcons.generated';
import { Glyph } from '../../../chat/native/cards/icons';
import { agentIconColor, resolveAgentArtId } from '../../../contract/mobileSummary';
import { resolveSessionTag } from '../../../contract/sessionTags';
import { SessionSearchCopy } from '../../../copy';
import { SearchCopy } from '../../../copy/search';
import { FileKindIcon } from '../../../files/FileRows';
import { inboxMark } from '../../../inbox/mark';
import type { Ranges } from '../../../search/match';
import { canOpen, type ChatTarget, type SearchRow } from '../../../search/rows';
import { sessionSearchRelativeTime } from '../../../sessions/sessionSearch';
import type { Appearance } from '../../../theme/useAppearance';
import GbotFace from '../GbotFace';
import { ClockGlyph, CoordinatorGlyph, FileCodeGlyph, FolderGlyph, NoteGlyph, SettingsGlyph } from '../icons';

/** Desktop Quick Access dark palette (apps/desktop/src/app/window/quick_access/palette.rs). */
const ROW_SELECTED = 'rgba(255,255,255,0.075)';
const GLYPH_TILE = 'rgba(255,255,255,0.07)';
const STATUS_DOT = 'rgba(255,255,255,0.20)';
const STATUS_DOT_OPEN = '#FFFFFF';
/** The fill behind the search words, the desktop Quick Access's (`search_hit`). */
const SEARCH_HIT = 'rgba(255,255,255,0.13)';

/** `text` with the search words (`ranges`) in `hitStyle`: the hit fill, semibold, the title colour. */
function Highlighted({ text, ranges, hitStyle }: { text: string; ranges: Ranges; hitStyle: StyleProp<TextStyle> }) {
  if (ranges.length === 0) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([start, end], index) => {
    if (start < at || end > text.length) return;
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <Text key={index} style={hitStyle}>
        {text.slice(start, end)}
      </Text>,
    );
    at = end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

/** An open coordinator, but not Ask Ghostex AI (a closed chat doesn't say what it was). */
function drawsCoordinator(chat: ChatTarget['chat']): boolean {
  return 'open' in chat && chat.open.isCoordinator && !chat.open.isChief;
}

/** quick_access/sessions.rs `session_icon`: the tag, then the coordinator icon or the agent's colored logo, then the terminal glyph in a tile. */
function ChatGlyph({ target, appearance }: { target: ChatTarget; appearance: Appearance }) {
  const chat = 'open' in target.chat ? target.chat.open : target.chat.closed;
  const tag = resolveSessionTag(chat, target.tags);
  if (tag !== undefined) return <tag.Icon size={14} color={tag.color} strokeWidth={1.9} />;
  if (drawsCoordinator(target.chat)) return <CoordinatorGlyph size={14} color={appearance.foreground} />;
  const iconId = resolveAgentArtId(chat.agentIcon, chat.agentName);
  const AgentIcon = AGENT_ICONS[iconId] ?? AGENT_ICONS.terminal;
  if (iconId === 'terminal' || iconId === 'browser') return <AgentIcon size={14} color={appearance.foreground} />;
  return <AgentIcon size={18} color={agentIconColor(iconId, appearance.light, appearance.foreground)} />;
}

function RowGlyph({ row, appearance }: { row: SearchRow; appearance: Appearance }) {
  const { target } = row;
  const color = appearance.foreground;
  switch (target.kind) {
    case 'chat':
      return <ChatGlyph target={target} appearance={appearance} />;
    case 'project':
      return <FolderGlyph size={14} color={color} />;
    case 'inbox':
      return <Glyph {...inboxMark(target.item, appearance.light)} size={14} />;
    case 'page':
      return <FileCodeGlyph size={14} color={color} />;
    case 'setting':
      return <SettingsGlyph size={14} color={color} />;
    case 'file':
      return <FileKindIcon name={target.file.name} size={14} />;
    case 'bot':
      return <GbotFace face={target.face} picture={target.picture} color={target.color} size={20} />;
    case 'automation':
      return <ClockGlyph size={14} color={color} />;
    case 'prompt':
      return <NoteGlyph size={14} color={color} />;
  }
}

/** Icons with a shape or colour of their own stand free; the plain ones sit in a tile. */
function inTile({ target }: SearchRow): boolean {
  if (target.kind === 'bot') return false;
  if (target.kind !== 'chat') return true;
  const chat = 'open' in target.chat ? target.chat.open : target.chat.closed;
  const iconId = resolveAgentArtId(chat.agentIcon, chat.agentName);
  return (
    resolveSessionTag(chat, target.tags) !== undefined ||
    drawsCoordinator(target.chat) ||
    iconId === 'terminal' ||
    iconId === 'browser'
  );
}

/** A chat's dot: lit while awake, dim while asleep, a ring when closed. */
function StatusDot({ chat, styles }: { chat: ChatTarget['chat']; styles: RowStyles }) {
  if ('closed' in chat) return <View style={[styles.statusDot, styles.statusDotClosed]} />;
  // A released Native chat's dot reads open (CDXC:SessionSleep 2026-11-27 in components/sessions/SessionRow.tsx).
  const asleep = chat.open.isSleeping && chat.open.nonCliMode !== true;
  return <View style={[styles.statusDot, { backgroundColor: asleep ? STATUS_DOT : STATUS_DOT_OPEN }]} />;
}

export default function SearchResultRow({
  row,
  shown,
  marked,
  nowMs,
  restoring,
  appearance,
  styles,
  onPress,
  onPreview,
}: {
  row: SearchRow;
  /** A text as it may be shown (hidden in Broadcast mode). */
  shown: (text: string) => string;
  /** Whether the typed words can be marked: not in texts that are changed. */
  marked: boolean;
  nowMs: number;
  restoring: boolean;
  appearance: Appearance;
  styles: RowStyles;
  onPress: (row: SearchRow) => void;
  /** Only for a chat: a long press shows its messages. */
  onPreview: ((row: SearchRow) => void) | null;
}) {
  const { target, line } = row;
  const title = shown(row.title);
  const detail = row.detail.length > 0 ? shown(row.detail) : '';
  const words = line === null ? '' : shown(line.text);
  const time = sessionSearchRelativeTime(row.at, nowMs);
  const unavailable = !canOpen(row);
  // Where it is stands under the name; a found message's words go there, so then it is beside the name.
  const beside = line !== null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, line === null ? '' : `${line.who}: ${words}`]
        .filter((part) => part.length > 0)
        .join(', ')}
      accessibilityState={{ busy: restoring, disabled: unavailable }}
      accessibilityHint={onPreview === null ? undefined : SearchCopy.previewHint}
      accessibilityActions={onPreview === null ? undefined : [{ name: 'preview', label: SearchCopy.preview }]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === 'preview') onPreview?.(row);
      }}
      style={({ pressed }) => [
        styles.row,
        pressed || restoring ? styles.rowSelected : null,
        unavailable ? styles.rowUnavailable : null,
      ]}
      onPress={() => onPress(row)}
      onLongPress={onPreview === null ? undefined : () => onPreview(row)}
    >
      <View style={[styles.glyph, inTile(row) ? styles.glyphTile : null]}>
        <RowGlyph row={row} appearance={appearance} />
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1} ellipsizeMode={target.kind === 'file' ? 'middle' : 'tail'}>
            <Highlighted text={title} ranges={marked ? row.titleHits : []} hitStyle={styles.hit} />
          </Text>
          {beside && detail.length > 0 ? (
            <Text style={styles.rowProject} numberOfLines={1} ellipsizeMode="tail">
              {detail}
            </Text>
          ) : null}
        </View>
        {!beside && detail.length > 0 ? (
          <Text style={styles.rowLine} numberOfLines={1} ellipsizeMode={target.kind === 'file' ? 'head' : 'tail'}>
            {detail}
          </Text>
        ) : null}
        {line !== null ? (
          // CDXC:Sessions 2026-11-27: the words a chat matched by, under its title, as the desktop draws them.
          <Text style={styles.rowLine} numberOfLines={1} ellipsizeMode="tail">
            <Text style={styles.rowWho}>{`${line.who}: `}</Text>
            <Highlighted text={words} ranges={marked ? line.hits : []} hitStyle={styles.hit} />
          </Text>
        ) : null}
      </View>
      {restoring ? (
        <>
          <Text style={styles.rowTime}>{SessionSearchCopy.restoring}</Text>
          <ActivityIndicator size="small" color={appearance.muted} />
        </>
      ) : (
        <>
          {time.length > 0 ? <Text style={styles.rowTime}>{time}</Text> : null}
          {target.kind === 'chat' ? <StatusDot chat={target.chat} styles={styles} /> : null}
        </>
      )}
    </Pressable>
  );
}

export type RowStyles = ReturnType<typeof createRowStyles>;

export const createRowStyles = (appearance: Appearance) =>
  StyleSheet.create({
    row: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    rowSelected: { backgroundColor: ROW_SELECTED },
    rowUnavailable: { opacity: 0.45 },
    rowBody: { flex: 1, minWidth: 0, gap: 2 },
    rowText: { minWidth: 0, flexDirection: 'row', alignItems: 'baseline', gap: 9 },
    rowTitle: { flexShrink: 1, color: appearance.foreground, fontSize: 14.5 },
    rowProject: { flexShrink: 0, maxWidth: '55%', color: appearance.muted, fontSize: 12.5 },
    rowLine: { color: appearance.muted, fontSize: 12.5 },
    rowWho: { color: appearance.foreground, fontWeight: '600' },
    rowTime: { minWidth: 28, textAlign: 'right', color: appearance.muted, fontSize: 12.5 },
    hit: { color: appearance.foreground, backgroundColor: SEARCH_HIT, fontWeight: '600' },
    glyph: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
    glyphTile: { borderRadius: 6, backgroundColor: GLYPH_TILE },
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    /** A closed chat draws only the ring of the dot: nothing is running for it. */
    statusDotClosed: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' },
  });
