/**
 * The Inbox of every project (`inbox/list.ts`): what waits for the user in every chat on every computer, grouped by
 * project, with the finished work folded under its pings and what is snoozed or muted at the end. Drawn as the
 * desktop's Inbox page (`apps/desktop/src/app/native_inbox/` in the main repo; the user's decisions are there), with
 * touch in place of its buttons: a tap opens the item in its chat, a long press on an item or a project opens what
 * else can be done with it. An approval's menu shows what it would allow above Allow and Deny.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { sessionDeepLink } from '../app/deepLinkHandler';
import { openDeepLink } from '../app/deepLinks';
import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import { answeredColor, askColor, tint } from '../chat/native/cards/askCard';
import { Glyph, type GlyphName } from '../chat/native/cards/icons';
import { ageLabel } from '../chat/native/cards/questionAge';
import { CountBadge } from '../components/common/CountBadge';
import { FoldListFrame } from '../components/common/foldGap';
import { measureInWindow } from '../components/common/measureInWindow';
import { useLaptopFold } from '../components/common/verticalBar/laptopFold';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import ContextMenu, { type ContextMenuItem, type MenuAnchor } from '../components/sessions/ContextMenu';
import { ChevronDownGlyph, ChevronRightGlyph, FilterGlyph } from '../components/sessions/icons';
import { LetterTile, ProjectIcon } from '../components/sessions/rows';
import { InboxCopy } from '../copy';
import { reviewColor, reviewIcon } from '../chat/native/cards/InboxStatuses';
import { inboxItemKey, type InboxItem, type InboxList, type InboxProject, type InboxSnoozed } from '../inbox/list';
import {
  answerInboxItem,
  leaveOutInboxProject,
  muteInboxProject,
  refreshEveryInbox,
  useInbox,
} from '../inbox/store';
import { startInboxTour } from '../inbox/tour';
import { useInventoryStore } from '../inventory/store';
import { machineNameById, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { aimAskDetails } from '../notifications/pendingAskDetails';
import { attachSessionKey } from '../terminal/sessions';
import { GhostexRadii, GhostexStrokeWidth, SidebarPalette, colorWithOpacity } from '../theme/palette';
import { ScreenArtBackdrop, useHasScreenArtBackdrop } from '../theme/ScreenArtBackdrop';
import { readableSecondaryText } from '../theme/sidebarAppearance';
import { useAppearance, useAppearanceIsLight, type Appearance } from '../theme/useAppearance';
import { useAppearanceHeader } from './settings/useAppearanceHeader';

type Props = NativeStackScreenProps<RootStackParamList, 'Inbox'>;

/** How often the rows' "5m" moves on while the list is on screen. */
const CLOCK_TICK_MS = 30_000;

type Entry =
  | { type: 'project'; key: string; project: InboxProject; folded: boolean }
  | { type: 'item'; key: string; project: InboxProject; item: InboxItem }
  | { type: 'fold'; key: string; label: string; icon: GlyphName; finished: boolean; open: boolean }
  | { type: 'snoozed'; key: string; project: InboxProject; item: InboxSnoozed }
  | { type: 'muted'; key: string; project: InboxProject }
  | { type: 'line'; key: string };

type Menu =
  | { kind: 'projects'; frame: MenuAnchor }
  | { kind: 'project'; project: InboxProject; frame: MenuAnchor }
  | { kind: 'item'; project: InboxProject; item: InboxItem; frame: MenuAnchor };

/** The list as rows; `flipped` holds the folds that are not as they start (projects open, the rest folded). */
function entriesOf(inbox: InboxList, flipped: ReadonlySet<string>): Entry[] {
  const entries: Entry[] = [];
  const rows = (project: InboxProject, items: readonly InboxItem[]): void => {
    for (const item of items) {
      entries.push({ type: 'item', key: inboxItemKey(project.machineId, item), project, item });
    }
  };
  for (const project of inbox.shown) {
    if (entries.length > 0) entries.push({ type: 'line', key: `line:${project.key}` });
    const folded = flipped.has(project.key);
    entries.push({ type: 'project', key: project.key, project, folded });
    if (folded) continue;
    rows(project, project.pings);
    // Never folded away with the finished work.
    rows(project, project.review);
    if (project.finished.length === 0) continue;
    const key = `finished:${project.key}`;
    const open = flipped.has(key);
    const label = InboxCopy.finished(project.finished.length);
    entries.push({ type: 'fold', key, label, icon: 'circle-check', finished: true, open });
    if (open) rows(project, project.finished);
  }
  const snoozed = inbox.projects
    .filter((project) => !project.muted && !project.leftOut)
    .flatMap((project) => project.snoozed.map((item) => ({ project, item })));
  const muted = inbox.projects.filter((project) => project.muted);
  if (snoozed.length + muted.length > 0) entries.push({ type: 'line', key: 'line:foot' });
  if (snoozed.length > 0) {
    const open = flipped.has('snoozed');
    const label = InboxCopy.snoozed(snoozed.length);
    entries.push({ type: 'fold', key: 'snoozed', label, icon: 'clock', finished: false, open });
    if (open) {
      for (const { project, item } of snoozed) {
        entries.push({ type: 'snoozed', key: `snoozed:${inboxItemKey(project.machineId, item)}`, project, item });
      }
    }
  }
  if (muted.length > 0) {
    const open = flipped.has('muted');
    const label = InboxCopy.muted(muted.length);
    entries.push({ type: 'fold', key: 'muted', label, icon: 'alarm-off', finished: false, open });
    if (open) for (const project of muted) entries.push({ type: 'muted', key: `muted:${project.key}`, project });
  }
  return entries;
}

function markOf(item: InboxItem, light: boolean): { name: GlyphName; color: string } {
  const pink = askColor(light);
  if (item.review !== null) return { name: reviewIcon(item.review), color: reviewColor(light) };
  if (item.finished) return { name: 'circle-check', color: answeredColor(light) };
  switch (item.kind) {
    case 'approval':
      return { name: 'shield-alert', color: SidebarPalette.ROW_APPROVAL };
    case 'page':
      return { name: 'file', color: pink };
    case 'todo':
      return { name: 'checkbox', color: pink };
    case 'blocked':
      return { name: 'barrier-block', color: pink };
    case 'wait':
      return { name: 'clock', color: pink };
    default:
      return { name: 'help-circle', color: pink };
  }
}

/** The project's own icon as the Sessions list draws it, or its letter. */
function InboxProjectIcon({ project, title }: { project: InboxProject; title: string }) {
  const icon = useInventoryStore(
    (state) =>
      state.inventoriesByMachineId[project.machineId]?.summary?.projects.find(
        (entry) => entry.projectId === project.projectId,
      )?.icon,
  );
  return icon === undefined ? <LetterTile title={title} size={TILE} /> : <ProjectIcon icon={icon} title={title} size={TILE} />;
}

function SmallButton({
  label,
  appearance,
  onPress,
  children,
  testID,
}: {
  label: string;
  appearance: Appearance;
  onPress: () => void;
  children?: ReactNode;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={{ top: 8, bottom: 8 }}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          borderColor: colorWithOpacity(appearance.foreground, 12),
          backgroundColor: colorWithOpacity(appearance.foreground, pressed ? 16 : 8),
        },
      ]}
    >
      {children}
      <Text numberOfLines={1} style={[styles.buttonText, { color: appearance.foreground }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A row that opens a menu where it stands when held. */
function HeldRow({
  label,
  hint,
  expanded,
  style,
  onPress,
  onHold,
  pressedFill,
  children,
}: {
  label: string;
  hint?: string;
  expanded?: boolean;
  style: object;
  onPress: () => void;
  onHold: (frame: MenuAnchor) => void;
  pressedFill: string;
  children: ReactNode;
}) {
  const ref = useRef<ViewInstance | null>(null);
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      onLongPress={() => measureInWindow(ref, onHold)}
      style={({ pressed }) => [style, pressed && { backgroundColor: pressedFill }]}
    >
      {children}
    </Pressable>
  );
}

function openInChat(project: InboxProject, item: InboxItem): void {
  const { machineId } = project;
  const { sessionId } = item;
  if (!item.finished) aimAskDetails(attachSessionKey(machineId, sessionId), item.id);
  openDeepLink(sessionDeepLink({ machineId, sessionId, ...(item.finished ? {} : { view: 'question' as const }) }));
}

export default function InboxScreen({ navigation }: Props) {
  const light = useAppearanceIsLight();
  const overArt = useHasScreenArtBackdrop(light);
  const page = useAppearanceHeader({ overArt });
  const appearance = useAppearance();
  const headerHeight = useHeaderHeight();
  const edges = useScrollToBarEdges(styles.content);
  const laptopFold = useLaptopFold();
  const inbox = useInbox();
  const severalComputers = useMachinesStore((state) => state.machines.length > 1);
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<Menu | null>(null);
  const [pulling, setPulling] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const projectsButton = useRef<ViewInstance | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({ title: InboxCopy.title });
  }, [navigation]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // The list is read again whenever it comes into view, so it is current on arrival.
  useFocusEffect(
    useCallback(() => {
      void refreshEveryInbox();
    }, []),
  );
  const pull = useCallback(() => {
    setPulling(true);
    void refreshEveryInbox().finally(() => setPulling(false));
  }, []);
  const flip = useCallback((key: string) => {
    setFlipped((folds) => {
      const next = new Set(folds);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  const entries = useMemo(() => entriesOf(inbox, flipped), [inbox, flipped]);
  const masked = useWasmMaskedTexts(
    useMemo(
      () =>
        inbox.projects.flatMap((project) => [
          project.name,
          ...[...project.pings, ...project.review, ...project.finished].flatMap((item) => [
            item.title,
            item.from,
            item.detail,
            item.refused,
            item.allows?.code ?? '',
            item.allows?.path ?? '',
            item.allows?.why ?? '',
          ]),
          ...project.snoozed.map((item) => item.title),
        ]),
      [inbox],
    ),
  );
  const muted = useMemo(
    () => readableSecondaryText(appearance.muted, appearance.foreground, [appearance.background, appearance.card]),
    [appearance],
  );
  const danger = useMemo(
    () => readableSecondaryText(SidebarPalette.MENU_DANGER, appearance.foreground, [appearance.background]),
    [appearance],
  );
  const pink = askColor(appearance.light);
  const green = answeredColor(appearance.light);
  const blue = reviewColor(appearance.light);
  const pressedFill = colorWithOpacity(appearance.foreground, 7);

  /** The menu, from the list as it is now: a row that left closes it, a changed one shows what it offers now. */
  const menuItems = useMemo((): ContextMenuItem[] => {
    if (menu === null) return [];
    const row = (key: string, label: string, run: () => void, more: { suffix?: string } = {}): ContextMenuItem => ({
      kind: 'item',
      key,
      label,
      ...more,
      onPress: () => {
        setMenu(null);
        run();
      },
    });
    if (menu.kind === 'projects') {
      return inbox.projects.map((project) => ({
        kind: 'item',
        key: project.key,
        label: masked(project.name),
        selected: !project.muted && !project.leftOut,
        disabled: project.muted,
        suffix: project.muted
          ? InboxCopy.mutedMark
          : severalComputers
            ? machineNameById(project.machineId)
            : undefined,
        onPress: () => leaveOutInboxProject(project, !project.leftOut),
      }));
    }
    if (menu.kind === 'project') {
      return [
        row('mute', InboxCopy.mute, () => muteInboxProject(menu.project, true)),
        { kind: 'note', key: 'mute-note', label: InboxCopy.muteNote },
      ];
    }
    const { project, item } = menu;
    const items: ContextMenuItem[] = [];
    if (item.allows !== null) {
      const { code, path, more, why } = item.allows;
      for (const [key, words] of Object.entries({ path, code, more, why })) {
        if (words.length > 0) items.push({ kind: 'note', key, label: masked(words) });
      }
      items.push({ kind: 'separator', key: 'allows-line' });
    }
    items.push(row('open', InboxCopy.openChat, () => openInChat(project, item)));
    if (item.busy) return items;
    const { review } = item;
    if (review !== null && review.approve !== null) {
      const words = `${InboxCopy.approved}: ${masked(item.title)}`;
      items.push(row('approve', InboxCopy.approve, () => void answerInboxItem(project, item, review.approve, words)));
    } else if (item.finished && item.read !== null) {
      const words = `${InboxCopy.read}: ${masked(item.title)}`;
      items.push(row('read', InboxCopy.markRead, () => void answerInboxItem(project, item, item.read, words)));
    }
    if (!item.finished && item.answers !== null) {
      items.push({ kind: 'separator', key: 'answers-line' });
      item.answers.forEach((answer, index) => {
        const words = `${answer.label}: ${masked(item.title)}`;
        items.push(
          row(
            `answer-${index}`,
            answer.label,
            () => void answerInboxItem(project, item, answer.command, words),
            answer.recommended === true ? { suffix: InboxCopy.recommended } : {},
          ),
        );
      });
    }
    return items;
  }, [menu, inbox, masked, severalComputers]);

  const menuTitle =
    menu === null || menu.kind === 'projects'
      ? InboxCopy.projects
      : masked(menu.kind === 'project' ? menu.project.name : menu.item.title);
  const menuSubtitle = menu?.kind === 'item' && menu.item.from.length > 0 ? masked(menu.item.from) : undefined;

  const age = (at: number | null): string => (at === null ? '' : ageLabel(now, at));

  const renderEntry = ({ item: entry }: { item: Entry }) => {
    switch (entry.type) {
      case 'line':
        return <View style={[styles.line, { backgroundColor: appearance.border }]} />;
      case 'project': {
        const { project, folded } = entry;
        const name = masked(project.name);
        const Chevron = folded ? ChevronRightGlyph : ChevronDownGlyph;
        return (
          <HeldRow
            label={InboxCopy.projectLabel(name, project.pings.length, project.finished.length, project.review.length)}
            expanded={!folded}
            style={styles.project}
            pressedFill={pressedFill}
            onPress={() => flip(entry.key)}
            onHold={(frame) => setMenu({ kind: 'project', project, frame })}
          >
            <Chevron size={16} color={muted} />
            <InboxProjectIcon project={project} title={name} />
            <Text numberOfLines={1} style={[styles.projectName, { color: appearance.foreground }]}>
              {name}
            </Text>
            {severalComputers ? (
              <Text numberOfLines={1} style={[styles.computer, { color: muted }]}>
                {machineNameById(project.machineId)}
              </Text>
            ) : null}
            {project.pings.length > 0 ? (
              <CountBadge
                count={project.pings.length}
                light={appearance.light}
                color={pink}
                backgroundColor={tint(pink, 0.14)}
              />
            ) : null}
            {project.review.length > 0 ? (
              <CountBadge
                count={project.review.length}
                light={appearance.light}
                color={blue}
                backgroundColor={tint(blue, 0.14)}
              />
            ) : null}
            {project.finished.length > 0 ? (
              <CountBadge
                count={project.finished.length}
                light={appearance.light}
                color={green}
                backgroundColor={tint(green, 0.14)}
              />
            ) : null}
          </HeldRow>
        );
      }
      case 'item': {
        const { project, item } = entry;
        const mark = markOf(item, appearance.light);
        const title = masked(item.title);
        // What is to review reads like a ping until it was opened.
        const quiet = item.finished && item.review?.opened !== false;
        return (
          <HeldRow
            label={[title, item.review?.pill ?? '', masked(item.from), age(item.at)].filter((part) => part.length > 0).join('. ')}
            hint={InboxCopy.openChat}
            style={styles.item}
            pressedFill={pressedFill}
            onPress={() => openInChat(project, item)}
            onHold={(frame) => setMenu({ kind: 'item', project, item, frame })}
          >
            <Glyph name={mark.name} size={18} color={mark.color} />
            <View style={styles.itemText}>
              <Text numberOfLines={1} style={[styles.itemTitle, { color: quiet ? muted : appearance.foreground }]}>
                {title}
              </Text>
              {item.review !== null ? (
                <Text numberOfLines={1} style={[styles.small, { color: muted }]}>
                  {item.review.pill}
                </Text>
              ) : null}
              {item.refused.length > 0 ? (
                <Text numberOfLines={2} style={[styles.small, { color: danger }]}>
                  {masked(item.refused)}
                </Text>
              ) : null}
            </View>
            <Text style={[styles.age, { color: muted }]}>{item.busy ? InboxCopy.sending : age(item.at)}</Text>
          </HeldRow>
        );
      }
      case 'fold':
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: entry.open }}
            onPress={() => flip(entry.key)}
            style={({ pressed }) => [
              styles.fold,
              entry.finished && styles.foldInProject,
              pressed && { backgroundColor: pressedFill },
            ]}
          >
            <Glyph name={entry.icon} size={18} color={entry.finished ? green : muted} />
            <Text style={[styles.itemTitle, { color: muted }]}>{entry.label}</Text>
            <ChevronDownGlyph size={16} color={muted} rotated={entry.open} />
          </Pressable>
        );
      case 'snoozed': {
        const { project, item } = entry;
        return (
          <View style={styles.foot}>
            <View style={styles.itemText}>
              <Text numberOfLines={1} style={[styles.itemTitle, { color: appearance.foreground }]}>
                {masked(item.title)}
              </Text>
              <Text numberOfLines={1} style={[styles.small, { color: muted }]}>
                {[masked(project.name), item.back].filter((part) => part.length > 0).join(' · ')}
              </Text>
            </View>
            {item.unsnooze !== null ? (
              <SmallButton
                label={InboxCopy.bringBack}
                appearance={appearance}
                onPress={() => void answerInboxItem(project, item, item.unsnooze, null)}
              />
            ) : null}
          </View>
        );
      }
      case 'muted': {
        const { project } = entry;
        const waits = InboxCopy.notCounted(project.pings.length, project.finished.length, project.review.length);
        return (
          <View style={styles.foot}>
            <View style={styles.itemText}>
              <Text numberOfLines={1} style={[styles.itemTitle, { color: appearance.foreground }]}>
                {masked(project.name)}
              </Text>
              {waits.length > 0 ? (
                <Text numberOfLines={1} style={[styles.small, { color: muted }]}>
                  {waits}
                </Text>
              ) : null}
            </View>
            <SmallButton
              label={InboxCopy.unmute}
              appearance={appearance}
              onPress={() => muteInboxProject(project, false)}
            />
          </View>
        );
      }
    }
  };

  const choices = inbox.projects.filter((project) => !project.muted);
  const ticked = choices.filter((project) => !project.leftOut).length;
  const top = (
    <>
      <View style={styles.top}>
        <Text numberOfLines={1} style={[styles.summary, { color: muted }]}>
          {InboxCopy.summary(inbox.pings, inbox.finished, inbox.review)}
        </Text>
        {inbox.shown.length > 0 ? (
          <SmallButton
            label={InboxCopy.catchUp}
            appearance={appearance}
            testID="inbox-catch-up"
            onPress={startInboxTour}
          >
            <Glyph name="player-play" size={12} color={appearance.foreground} />
          </SmallButton>
        ) : null}
        {inbox.projects.length > 0 ? (
          <View ref={projectsButton} collapsable={false}>
            <SmallButton
              label={InboxCopy.projectsShown(ticked, choices.length)}
              appearance={appearance}
              testID="inbox-projects"
              onPress={() => measureInWindow(projectsButton, (frame) => setMenu({ kind: 'projects', frame }))}
            >
              <FilterGlyph size={14} color={appearance.foreground} />
            </SmallButton>
          </View>
        ) : null}
      </View>
      {inbox.offline.length > 0 ? (
        <Text style={[styles.offline, { color: muted }]}>{InboxCopy.offline(inbox.offline)}</Text>
      ) : inbox.shown.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyTitle, { color: appearance.foreground }]}>
            {inbox.loaded ? InboxCopy.emptyTitle : InboxCopy.loading}
          </Text>
          {inbox.loaded ? <Text style={[styles.small, { color: muted }]}>{InboxCopy.emptyText}</Text> : null}
        </View>
      ) : null}
    </>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: page.background }]} edges={['bottom']}>
      <ScreenArtBackdrop baseColor={page.background} area="sidebar" lightOverride={page.light} />
      <View style={[styles.container, overArt ? { paddingTop: headerHeight } : null]}>
        <FoldListFrame fold={laptopFold}>
          <FlatList
            data={entries}
            keyExtractor={(entry) => `${entry.type}:${entry.key}`}
            renderItem={renderEntry}
            initialNumToRender={24}
            ListHeaderComponent={top}
            style={[styles.container, edges.scroll]}
            contentContainerStyle={[styles.content, edges.content]}
            refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} tintColor={appearance.mutedGlyph} />}
          />
        </FoldListFrame>
      </View>
      <ContextMenu
        visible={menu !== null}
        title={menuTitle}
        subtitle={menuSubtitle}
        items={menuItems}
        onClose={() => setMenu(null)}
        rowAnchor={menu?.frame}
      />
    </SafeAreaView>
  );
}

const TILE = 20;

const styles = StyleSheet.create({
  container: { flex: 1, overflow: 'hidden' },
  content: { paddingHorizontal: 8, paddingBottom: 28, flexGrow: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingLeft: 8, paddingRight: 4 },
  summary: { flex: 1, fontSize: 14 },
  offline: { fontSize: 13, lineHeight: 18, paddingHorizontal: 8, paddingBottom: 10 },
  line: { height: StyleSheet.hairlineWidth, marginHorizontal: 8, marginVertical: 6 },
  project: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: GhostexRadii.card,
  },
  projectName: { flexShrink: 1, fontSize: 16, fontWeight: '600' },
  computer: { flexShrink: 1, fontSize: 13 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingLeft: 32,
    paddingRight: 8,
    borderRadius: GhostexRadii.card,
  },
  itemText: { flex: 1, minWidth: 0, gap: 2 },
  itemTitle: { fontSize: 15.5 },
  small: { fontSize: 13, lineHeight: 18 },
  age: { fontSize: 13, fontVariant: ['tabular-nums'] },
  fold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: GhostexRadii.card,
  },
  foldInProject: { paddingLeft: 32 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingLeft: 38, paddingRight: 8 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: GhostexRadii.card,
    borderWidth: GhostexStrokeWidth,
  },
  buttonText: { fontSize: 13.5, fontWeight: '500' },
  empty: { alignItems: 'center', gap: 4, paddingTop: 96, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
});
