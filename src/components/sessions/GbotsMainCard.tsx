/**
 * The GBots list's main computer: the "On Desktop" pill beside the GBots title (it picks the main computer, and
 * shows the GBots of the main computer when the phone knows it), and the card above the list that asks once which
 * computer is the main one, offers to move GBots that live on another computer, and shows a move's progress. All
 * through gxserver's `/api/gbots` `main*` ops on the drawn computer's link, the same ops the desktop and
 * `ghostex gbots main-computer` use. A computer from before main computers answers "unknown op": nothing shows.
 *
 * CDXC:GBots 2026-12-10 SEE-ALSO: the DECISION in server/src/gbots/main_computer/mod.rs; the desktop draws the same
 * pill and card (apps/desktop/src/app/native_sidebar/gbots_main_card.rs).
 */

import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { ANSWER_TOUCH, useAnswerGuard } from '../../chat/native/cards/AnswerGuard';
import type { MachineRecord } from '../../machines/store';
import { gbotsOp } from '../../screens/sessions-screen/gbotLook';
import { useSyncedEntriesStore } from '../../settingsSync/syncedEntries';
import { measureInWindow } from '../common/measureInWindow';
import { useReportedWidth } from '../common/verticalBar/VerticalBarArea';
import ContextMenu, { type ContextMenuItem, type MenuAnchor } from './ContextMenu';
import { ChevronRightGlyph } from './icons';
import { inkStyleSheets, inkWash, useSidebarInk } from './rows';

const FRESH_MS = 20_000;
const MOVING_MS = 3_000;

type Computer = { serverId: string; name: string; thisComputer: boolean; connected: boolean; bots: number };
type Progress = { name: string; state: string; note: string };
type Job = { from: string; fromName: string; state: string; message: string; progress: Progress[] };
type Away = { serverId: string; name: string; bots: number; names: string[] };

export type GbotsMainStatus = {
  main: { serverId: string; name: string } | null;
  computers: Computer[];
  needsPick: boolean;
  suggested: string;
  away: Away[];
  move: Job | null;
  done: Job | null;
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function job(value: unknown): Job | null {
  const raw = record(value);
  if (Object.keys(raw).length === 0) return null;
  return {
    from: str(raw.from),
    fromName: str(raw.fromName),
    state: str(raw.state),
    message: str(raw.message),
    progress: list(raw.progress).map((item) => {
      const bot = record(item);
      return { name: str(bot.name), state: str(bot.state), note: str(bot.note) };
    }),
  };
}

/** Reads the `main` op's answer (server/src/gbots/main_computer/ops.rs `view`). */
export function parseGbotsMainStatus(answer: Record<string, unknown>): GbotsMainStatus {
  const main = record(answer.main);
  return {
    main: str(main.serverId) === '' ? null : { serverId: str(main.serverId), name: str(main.name) },
    computers: list(answer.computers).map((item) => {
      const computer = record(item);
      return {
        serverId: str(computer.serverId),
        name: str(computer.name),
        thisComputer: computer.thisComputer === true,
        connected: computer.connected === true,
        bots: typeof computer.bots === 'number' ? computer.bots : 0,
      };
    }),
    needsPick: answer.needsPick === true,
    suggested: str(answer.suggested),
    away: list(answer.away).map((item) => {
      const away = record(item);
      return {
        serverId: str(away.serverId),
        name: str(away.name),
        bots: typeof away.bots === 'number' ? away.bots : 0,
        names: list(away.names).map(str),
      };
    }),
    move: job(answer.move),
    done: job(answer.done),
  };
}

const plural = (count: number, word: string): string => (count === 1 ? `1 ${word}` : `${count} ${word}s`);

/** The drawn computer's main-computer status while the GBots list shows, read again every 20s (3s while moving). */
export function useGbotsMain(
  machine: MachineRecord | null,
  shown: boolean,
  onError: (title: string, message: string) => void,
): { status: GbotsMainStatus | null; run: (params: Record<string, unknown>) => Promise<void> } {
  const [status, setStatus] = useState<GbotsMainStatus | null>(null);
  const machineRef = useRef(machine);
  machineRef.current = machine;
  const machineId = machine?.id ?? null;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const read = useCallback(async (): Promise<void> => {
    const target = machineRef.current;
    if (target === null) return;
    try {
      const answer = await gbotsOp(target, { op: 'main' });
      if (machineRef.current?.id === target.id) setStatus(parseGbotsMainStatus(answer));
    } catch {
      // An older computer has no main computer: no pill, no card.
      if (machineRef.current?.id === target.id) setStatus(null);
    }
  }, []);

  useEffect(() => {
    setStatus(null);
  }, [machineId]);

  const moving = status?.move !== null && status?.move !== undefined;
  useEffect(() => {
    if (!shown || machineId === null) return undefined;
    void read();
    const timer = setInterval(() => void read(), moving ? MOVING_MS : FRESH_MS);
    return () => clearInterval(timer);
  }, [machineId, moving, read, shown]);

  const run = useCallback(
    async (params: Record<string, unknown>): Promise<void> => {
      const target = machineRef.current;
      if (target === null) return;
      try {
        const answer = await gbotsOp(target, params);
        setStatus(parseGbotsMainStatus(answer));
      } catch (error) {
        onErrorRef.current('GBots not moved', error instanceof Error ? error.message : String(error));
        void read();
      }
    },
    [read],
  );

  return { status, run };
}

/** The phone's saved computer for a gxserver id, when this phone has it (Settings sync records the pairing). */
export function useMachineOfServer(serverId: string | null): string | null {
  const serverIdByMachine = useSyncedEntriesStore((state) => state.serverIdByMachine);
  if (serverId === null) return null;
  return Object.keys(serverIdByMachine).find((id) => serverIdByMachine[id] === serverId) ?? null;
}

function computerItems(
  status: GbotsMainStatus,
  run: (params: Record<string, unknown>) => Promise<void>,
  close: () => void,
): ContextMenuItem[] {
  return status.computers.map((computer) => ({
    kind: 'item',
    key: `gbots-main-${computer.serverId}`,
    label: computer.thisComputer ? `${computer.name} (this computer)` : computer.name,
    selected: computer.serverId === status.main?.serverId,
    disabled: !computer.connected && !computer.thisComputer,
    onPress: () => {
      close();
      void run({ op: 'mainPick', serverId: computer.serverId });
    },
  }));
}

/**
 * The pill beside the GBots title: "On Desktop", or "Pick main computer". Hidden with one computer (it is the main
 * one). A tap lists the computers to pick from, plus "Show GBots on Desktop" while the drawn computer is another one.
 */
export function GbotsMainPill({
  status,
  run,
  onShowMain,
  onWidth,
  room = Number.POSITIVE_INFINITY,
}: {
  status: GbotsMainStatus | null;
  run: (params: Record<string, unknown>) => Promise<void>;
  onShowMain: ((machineId: string) => void) | null;
  /** Told the room the pill takes in its row, 0 while it does not show. */
  onWidth?: (width: number) => void;
  /** The most room it may take there; a longer name is cut off. */
  room?: number;
}): ReactElement | null {
  const ink = useSidebarInk();
  const styles = mainInkStyles(ink);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const pillRef = useRef<ViewInstance>(null);
  const mainMachine = useMachineOfServer(status?.main?.serverId ?? null);
  const shown = status !== null && status.computers.length >= 2;
  const onLayout = useReportedWidth(pillRef, shown, PILL_MARGIN, onWidth);
  // Not below 0: the layout ignores a negative greatest width.
  const maxWidth = Math.max(0, Math.min(PILL_MAX_WIDTH, room - PILL_MARGIN));
  // Another greatest width can lay the pill out anew: told here too, so the buttons need not wait for its `onLayout`.
  useLayoutEffect(() => {
    if (!shown || onWidth === undefined) return;
    measureInWindow(pillRef, ({ width }) => onWidth(width + PILL_MARGIN));
  }, [shown, maxWidth, onWidth]);
  if (!shown) return null;
  const close = (): void => setMenu(null);
  const items = computerItems(status, run, close);
  const mainIsElsewhere =
    status.main !== null &&
    !status.computers.some((computer) => computer.thisComputer && computer.serverId === status.main?.serverId);
  if (mainIsElsewhere && mainMachine !== null && onShowMain !== null && status.main !== null) {
    const name = status.main.name;
    items.push({
      kind: 'item',
      key: 'gbots-main-show',
      label: `Show GBots on ${name}`,
      onPress: () => {
        close();
        onShowMain(mainMachine);
      },
    });
  }
  return (
    <>
      <Pressable
        ref={pillRef}
        onLayout={onLayout}
        accessibilityRole="button"
        accessibilityLabel="Main computer"
        accessibilityHint="Your GBots live and run on your main computer"
        onPress={() => measureInWindow(pillRef, setMenu)}
        style={({ pressed }) => [styles.pill, { maxWidth }, pressed ? styles.pressed : null]}
      >
        <Text style={styles.pillText} numberOfLines={1}>
          {status.main === null ? 'Pick main computer' : `On ${status.main.name}`}
        </Text>
        <ChevronRightGlyph size={10} color={ink.muted} rotated />
      </Pressable>
      {menu !== null ? (
        <ContextMenu
          visible
          title="Main computer"
          subtitle="Your GBots live and run here"
          items={items}
          rowAnchor={menu}
          onClose={close}
        />
      ) : null}
    </>
  );
}

function CardButton({
  label,
  primary,
  onPress,
}: {
  label: string;
  primary?: boolean;
  onPress: () => void;
}): ReactElement {
  const ink = useSidebarInk();
  const styles = mainInkStyles(ink);
  return (
    <Pressable
      {...ANSWER_TOUCH}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, primary ? styles.buttonPrimary : null, pressed ? styles.pressed : null]}
    >
      <Text style={[styles.buttonText, primary ? styles.buttonPrimaryText : null]}>{label}</Text>
    </Pressable>
  );
}

/** What the card asks, for its answers' guard. Without a move's progress: every GBot belongs to the same move. */
function asked(status: GbotsMainStatus | null): string[] {
  if (status === null) return [];
  const { needsPick, suggested, move, done } = status;
  if (needsPick) return ['pick', suggested];
  if (move !== null) return [move.state === 'failed' ? 'failed' : 'moving', move.from];
  if (done !== null) return ['done', done.from];
  const away = status.away[0];
  return away === undefined || status.main === null ? [] : ['away', away.serverId, String(away.bots)];
}

/** The card above the GBots list: pick once, move, a move's progress, or its result. Null when there is nothing. */
export function GbotsMainCard({
  status,
  run,
}: {
  status: GbotsMainStatus | null;
  run: (params: Record<string, unknown>) => Promise<void>;
}): ReactElement | null {
  const ink = useSidebarInk();
  const styles = mainInkStyles(ink);
  const [menu, setMenu] = useState<{ title: string; items: ContextMenuItem[] } | null>(null);
  const asks = asked(status);
  const guard = useAnswerGuard(status?.main?.serverId ?? '', asks, useIsFocused());
  // The list stays as it was opened when the card under it changes; it goes and comes back only with the card.
  const menuGuard = useAnswerGuard('menu', [], menu !== null && asks.length > 0);
  if (status === null) return null;
  const close = (): void => setMenu(null);
  const mainName = status.main?.name ?? '';

  const card = (title: string, line: string, rows: [string, string][], buttons: ReactElement[]): ReactElement => (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {line.length > 0 ? <Text style={styles.line}>{line}</Text> : null}
      {rows.map(([name, state]) => (
        <View key={name} style={styles.botRow}>
          <Text style={styles.botName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.botState} numberOfLines={1}>
            {state}
          </Text>
        </View>
      ))}
      <View style={styles.buttons}>{buttons}</View>
      {menu !== null ? (
        <ContextMenu
          visible
          title={menu.title}
          items={menu.items.map((item) =>
            item.kind === 'item' ? { ...item, onPress: menuGuard.press(item.onPress) } : item,
          )}
          onClose={close}
        />
      ) : null}
    </View>
  );

  if (status.needsPick) {
    const suggested = status.computers.find((computer) => computer.serverId === status.suggested);
    const line = `Your GBots live and run there. You have ${plural(status.computers.length, 'computer')}.`;
    return card(
      'Pick your main computer',
      line,
      [],
      [
        ...(suggested === undefined
          ? []
          : [
              <CardButton
                key="use"
                primary
                label={`Use ${suggested.name}`}
                onPress={guard.press(() => void run({ op: 'mainPick', serverId: suggested.serverId }))}
              />,
            ]),
        <CardButton
          key="choose"
          label="Choose…"
          onPress={() => setMenu({ title: 'Main computer', items: computerItems(status, run, close) })}
        />,
        <CardButton
          key="later"
          label="Not now"
          onPress={guard.press(() => void run({ op: 'mainPickLater' }))}
        />,
      ],
    );
  }

  if (status.move !== null) {
    const move = status.move;
    const moved = move.progress.filter((bot) => bot.state === 'moved').length;
    const [title, line] =
      move.state === 'waiting'
        ? [
            `Waiting for ${move.fromName}`,
            `${move.fromName} is off, so its GBots can't move yet. They move as soon as it's back.`,
          ]
        : move.state === 'failed'
          ? ["GBots didn't move", move.message]
          : [
              move.progress.length === 0 ? 'Moving GBots' : `Moving GBots · ${moved} of ${move.progress.length}`,
              `Each GBot finishes its reply first. Its routines wait and run on ${mainName}.`,
            ];
    const rows: [string, string][] = move.progress.map((bot) => [
      bot.name,
      bot.state === 'moved'
        ? `On ${mainName}`
        : bot.state === 'finishing'
          ? 'Finishing its reply'
          : bot.state === 'moving'
            ? 'Moving'
            : 'Waiting',
    ]);
    const failed = move.state === 'failed';
    return card(title, line, rows, [
      <CardButton
        key="stop"
        primary={failed}
        label={failed ? 'Try Again' : 'Cancel Move'}
        onPress={guard.press(() => void run(failed ? { op: 'mainMove', from: move.from } : { op: 'mainMoveCancel' }))}
      />,
    ]);
  }

  if (status.done !== null) {
    const rows: [string, string][] = status.done.progress
      .filter((bot) => bot.note.length > 0)
      .map((bot) => [bot.name, bot.note]);
    return card(
      `Your GBots moved to ${mainName}`,
      `${plural(status.done.progress.length, 'GBot')} now live and run on ${mainName}.`,
      rows,
      [<CardButton key="ok" label="OK" onPress={guard.press(() => void run({ op: 'mainMoveSeen' }))} />],
    );
  }

  const away = status.away[0];
  if (away === undefined || status.main === null) return null;
  return card(
    `Move your GBots to ${mainName}`,
    `${plural(away.bots, 'GBot')} live on ${away.name}. Move them so they run on ${mainName}, your main computer.`,
    [],
    [
      <CardButton
        key="move"
        primary
        label={`Move ${plural(away.bots, 'GBot')}`}
        onPress={guard.press(() => void run({ op: 'mainMove', from: away.serverId }))}
      />,
      <CardButton
        key="choose"
        label="Choose GBots…"
        onPress={() =>
          setMenu({
            title: `GBots on ${away.name}`,
            items: away.names.map((name) => ({
              kind: 'item',
              key: `gbots-move-${name}`,
              label: name,
              onPress: () => {
                close();
                void run({ op: 'mainMove', from: away.serverId, bots: [name] });
              },
            })),
          })
        }
      />,
      <CardButton
        key="later"
        label="Not now"
        onPress={guard.press(() => void run({ op: 'mainMoveLater', from: away.serverId }))}
      />,
    ],
  );
}

const PILL_MARGIN = 8;
const PILL_MAX_WIDTH = 160;

const mainInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      height: 26,
      paddingHorizontal: 9,
      marginLeft: PILL_MARGIN,
      borderRadius: 13,
      backgroundColor: inkWash(ink, 0.08),
    },
    pillText: { flexShrink: 1, color: ink.muted, fontSize: 13 },
    pressed: { opacity: 0.6 },
    card: {
      marginHorizontal: 4,
      marginBottom: 10,
      padding: 12,
      gap: 6,
      borderRadius: 12,
      backgroundColor: inkWash(ink, 0.06),
    },
    title: { color: ink.text, fontSize: 15, fontWeight: '600' },
    line: { color: ink.muted, fontSize: 14, lineHeight: 19 },
    botRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    botName: { flex: 1, color: ink.text, fontSize: 14 },
    botState: { color: ink.muted, fontSize: 13 },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    button: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9, backgroundColor: inkWash(ink, 0.08) },
    buttonPrimary: { backgroundColor: ink.text },
    buttonText: { color: ink.text, fontSize: 14 },
    buttonPrimaryText: { color: ink.light ? '#ffffff' : '#000000' },
  }),
);
