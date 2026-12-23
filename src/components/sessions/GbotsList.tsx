/**
 * The GBots list (contract/gbots.ts `gbotsSpace`), drawn in the Sessions screen's place while its GBots view is on:
 * "Pinned" then "All bots" labels (only while something is pinned), then each department under a small heading. Each
 * bot is one friendly row like a chat app's: its face, its name (a crown for a department's lead), one line of the last
 * thing it said (else its role, or "Paused"), the time on the right, a blue unread count, a waiting dot and a working
 * dot. A tap opens its main chat; its other chats fold under the row from the small count and chevron on its right
 * (each the ordinary session row, indented); a long press opens the bot's menu.
 *
 * CDXC:GBots 2026-12-10 SEE-ALSO: the DECISION in contract/gbots.ts; the desktop draws the same rows
 * (apps/desktop/src/app/native_sidebar/gbots_space.rs).
 */

import { useRef, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native';
// The gesture handler's scroll view, as the Sessions list's, so its pull-to-refresh control works the same.
import { ScrollView } from 'react-native-gesture-handler';

import {
  gbotColorHex,
  gbotTimeLabel,
  type GbotChatItem,
  type GbotRowModel,
  type GbotsDepartmentModel,
  type GbotsSpaceModel,
} from '../../contract/gbots';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { SidebarPalette } from '../../theme/palette';
import { measureInWindow } from '../common/measureInWindow';
import type { MenuAnchor } from './ContextMenu';
import GbotFace, { GbotGhost } from './GbotFace';
import { ChevronRightGlyph, CrownGlyph } from './icons';
import { inkStyleSheets, inkWash, useSidebarInk } from './rows';

const FACE = 36;
const UNREAD_BLUE = '#3b82f6';

export type GbotsListProps = {
  /** Null: no GBot yet (the empty list offers New GBot). */
  space: GbotsSpaceModel | null;
  renderChat: (chat: GbotChatItem) => ReactElement;
  onOpenBot: (row: GbotRowModel) => void;
  onToggleOthers: (row: GbotRowModel) => void;
  onBotMenu: (row: GbotRowModel, anchor?: MenuAnchor) => void;
  onToggleDepartment: (department: GbotsDepartmentModel) => void;
  onDepartmentMenu: (department: GbotsDepartmentModel) => void;
  onNewGbot: () => void;
  refreshControl?: ReactElement;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  footer?: ReactElement;
  /** Above the list: the main computer's card (GbotsMainCard.tsx). */
  header?: ReactElement | null;
};

export default function GbotsList(props: GbotsListProps): ReactElement {
  const ink = useSidebarInk();
  const styles = listInkStyles(ink);
  const { space } = props;
  // GBot, department names and chat previews are the user's own text: masked in Broadcast mode.
  const departmentName = useWasmMaskedTexts(space?.departments.map((department) => department.name) ?? []);
  const block = (row: GbotRowModel): ReactElement => (
    <View key={row.projectKey}>
      <GbotRow
        row={row}
        onOpen={() => props.onOpenBot(row)}
        onToggleOthers={() => props.onToggleOthers(row)}
        onMenu={(anchor) => props.onBotMenu(row, anchor)}
      />
      {row.others.length > 0 && !row.othersCollapsed ? (
        <View style={styles.others}>{row.others.map((chat) => props.renderChat(chat))}</View>
      ) : null}
    </View>
  );
  const labelled = space !== null && space.pinned.length > 0;
  return (
    <ScrollView
      style={props.style}
      contentContainerStyle={props.contentContainerStyle}
      refreshControl={props.refreshControl}
      keyboardShouldPersistTaps="handled"
    >
      {props.header ?? null}
      {space === null ? (
        <View style={styles.empty}>
          <GbotGhost color={inkWash(ink, 0.35)} size={44} features={false} />
          <Text style={styles.emptyText}>Your bots live here.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={props.onNewGbot}
            style={({ pressed }) => [styles.emptyButton, pressed ? styles.pressed : null]}
          >
            <Text style={styles.emptyButtonText}>New GBot</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {labelled ? <SpaceLabel label="Pinned" count={space.pinned.length} /> : null}
          {space.pinned.map(block)}
          {labelled && space.loose.length > 0 ? <SpaceLabel label="All bots" count={space.loose.length} /> : null}
          {space.loose.map(block)}
          {space.departments.map((department) => (
            <View key={department.headingKey}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: !department.collapsed }}
                accessibilityLabel={`${departmentName(department.name)} department`}
                onPress={() => props.onToggleDepartment(department)}
                onLongPress={() => props.onDepartmentMenu(department)}
                style={({ pressed }) => [styles.label, pressed ? styles.pressed : null]}
              >
                <ChevronRightGlyph size={12} color={ink.muted} rotated={!department.collapsed} />
                <Text style={[styles.labelText, styles.labelGrow]} numberOfLines={1}>
                  {departmentName(department.name)}
                </Text>
                <Text style={styles.labelText}>{department.bots.length}</Text>
              </Pressable>
              {department.collapsed ? null : department.bots.map(block)}
            </View>
          ))}
        </>
      )}
      {props.footer}
    </ScrollView>
  );
}

function SpaceLabel({ label, count }: { label: string; count: number }): ReactElement {
  const styles = listInkStyles(useSidebarInk());
  return (
    <View style={styles.label}>
      <Text style={[styles.labelText, styles.labelGrow]}>{label}</Text>
      <Text style={styles.labelText}>{count}</Text>
    </View>
  );
}

function GbotRow({
  row,
  onOpen,
  onToggleOthers,
  onMenu,
}: {
  row: GbotRowModel;
  onOpen: () => void;
  onToggleOthers: () => void;
  onMenu: (anchor?: MenuAnchor) => void;
}): ReactElement {
  const rowRef = useRef<ViewInstance | null>(null);
  const ink = useSidebarInk();
  const styles = listInkStyles(ink);
  const { bot, status, preview } = row;
  const unread = status.attentionCount;
  const waiting = status.questionCount + status.approvalCount > 0;
  const working = status.workingCount > 0;
  const time = preview.at === null || preview.at <= 0 ? '' : gbotTimeLabel(preview.at);
  const others = row.others.length;
  const masked = useWasmMaskedTexts([bot.name, preview.text], { chat: true });
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button"
      accessibilityLabel={[
        masked(bot.name),
        masked(preview.text),
        unread > 0 ? `${unread} unread` : '',
        waiting ? 'waiting for you' : '',
        working ? 'working' : '',
      ]
        .filter((part) => part.length > 0)
        .join(', ')}
      onPress={onOpen}
      onLongPress={() => measureInWindow(rowRef, onMenu)}
      style={({ pressed }) => [
        styles.row,
        row.active ? styles.rowActive : null,
        pressed && !row.active ? styles.pressed : null,
      ]}
    >
      <GbotFace
        face={bot.face}
        picture={bot.picture}
        color={gbotColorHex(bot.color, bot.colorHex)}
        paused={bot.paused === true}
        size={FACE}
      />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <Text style={styles.name} numberOfLines={1}>
            {masked(bot.name)}
          </Text>
          {bot.isLead === true ? (
            <View accessibilityLabel="Leads its department">
              <CrownGlyph size={12} color={ink.muted} />
            </View>
          ) : null}
        </View>
        <Text style={styles.preview} numberOfLines={1}>
          {masked(preview.text)}
        </Text>
      </View>
      <View style={styles.meta}>
        <Text style={styles.time}>{time}</Text>
        <View style={styles.marks}>
          {working ? <View style={[styles.dot, { backgroundColor: SidebarPalette.ROW_WORKING }]} /> : null}
          {waiting ? <View style={[styles.dot, { backgroundColor: SidebarPalette.ROW_QUESTION }]} /> : null}
          {unread > 0 ? (
            <View style={styles.unread}>
              <Text style={styles.unreadText}>{unread}</Text>
            </View>
          ) : null}
          {others > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${others} more ${others === 1 ? 'chat' : 'chats'}`}
              accessibilityState={{ expanded: !row.othersCollapsed }}
              hitSlop={8}
              onPress={onToggleOthers}
              style={({ pressed }) => [styles.othersPill, pressed ? styles.pressed : null]}
            >
              <Text style={styles.othersText}>{others}</Text>
              <ChevronRightGlyph size={10} color={ink.muted} rotated={!row.othersCollapsed} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const listInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 56,
      paddingHorizontal: 10,
      paddingVertical: 8,
      gap: 12,
      borderRadius: 12,
    },
    rowActive: { backgroundColor: ink.selected },
    pressed: { backgroundColor: inkWash(ink, 0.06) },
    text: { flex: 1, minWidth: 0, gap: 2 },
    nameLine: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 },
    name: { flexShrink: 1, color: ink.text, fontSize: 16, lineHeight: 21 },
    preview: { color: ink.muted, fontSize: 14, lineHeight: 19 },
    meta: { alignItems: 'flex-end', gap: 5, flexShrink: 0 },
    time: { color: ink.muted, fontSize: 12, lineHeight: 16 },
    marks: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 18 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    unread: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      backgroundColor: UNREAD_BLUE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadText: { color: '#ffffff', fontSize: 11, fontWeight: '600', lineHeight: 14 },
    othersPill: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 4, borderRadius: 5 },
    othersText: { color: ink.muted, fontSize: 12, lineHeight: 16 },
    /* A bot's other chats sit under its name, past its face. */
    others: { paddingLeft: 44 },
    label: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 30,
      marginTop: 6,
      paddingHorizontal: 10,
      borderRadius: 8,
    },
    labelText: { color: ink.sectionLabel, fontSize: 13, lineHeight: 17 },
    labelGrow: { flex: 1 },
    empty: { alignItems: 'center', gap: 12, marginTop: 40 },
    emptyText: { color: ink.muted, fontSize: 15 },
    emptyButton: {
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 10,
      backgroundColor: inkWash(ink, 0.08),
    },
    emptyButtonText: { color: ink.text, fontSize: 15 },
  }),
);
