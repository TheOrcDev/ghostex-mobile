/**
 * Settings › Collab (Ghostex Collab), for one computer. Collab is an extension since 11.0.1
 * (#495): until it is installed on that computer the page offers only Install (the computer
 * downloads the Collab component once the owner approves); once installed, your name, what a new
 * share starts with, the chats shared now with Stop sharing, the guest messages log, and
 * Uninstall. Read and saved through that computer's `/api/collab` (forwarded to the Collab
 * component, server/collab/src/owner.rs) and `/api/extensionComponents`; a change shows at once.
 * The desktop's pages are `settings_modal/tabs/collab.rs` and the Collab card of Extensions.
 *
 * CDXC:Collab 2026-11-07 DECISION: User (Q1610, Q1616): "a page in settings called "Collab"" (named Shared Chats since 2026-12-08, matching the computer; the feature is still Ghostex Collab), and the phone is "full (share, approve messages, Stop sharing, see viewers)".
 *
 * CDXC:Collab 2026-11-08 DECISION: User (#495): a link lasts an hour by default and a day at most,
 * a code is always asked, and Send is never a default: it is turned on per chat, in its Share
 * sheet, with approval.
 *
 * CDXC:Collab 2026-11-08 DECISION: User (#495, Q1730): installing Collab needs the owner's signed
 * approval (`collabCall` waits for it); there is no on/off switch any more, and uninstalling never
 * asks. The phone's Settings list several computers, so this page stays listed and says when
 * Collab isn't installed on the one picked.
 */

import { Masked } from '../../broadcast/Masked';
import { plural } from '../../plural';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Modal from '../../components/common/AppModal';
import { useModalSafeArea } from '../../components/common/modalSafeArea';

import { collabCall } from '../../chat/native/cards/collabCall';
import { machineName, type MachineRecord } from '../../machines/store';
import { MASK_SHORT_DOTS } from '../../broadcast/mask';
import { useWasmMaskedText, useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { useAppearance } from '../../theme/useAppearance';
import { openAddComputer } from './openAddComputer';
import { useRowHelp } from './rowHelp';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SegmentedRow,
  SettingsGroup,
  SettingsScreenLayout,
  useRowStyle,
  useSettingsStyles,
} from './SettingsControls';

type Config = {
  expiry: 'hour' | 'fourHours' | 'day' | 'untilStopped';
  mode: 'approve' | 'view';
  ownerName: string;
  ownerDisplayName: string;
};

type Share_ = {
  shareId: string;
  title: string;
  expiresAtMs: number | null;
  viewers: { id: string; name: string }[];
};

type Component = {
  installed: boolean;
  version?: string | null;
  canInstall?: boolean;
  phase?: 'idle' | 'downloading' | 'installing' | 'removing' | 'failed';
  doneBytes?: number | null;
  totalBytes?: number | null;
  error?: string | null;
};

/** Installed: `config`, `shares`, …; not installed (or stopped): `installed: false` and `component`. */
type View_ = {
  installed?: boolean;
  component?: Component;
  config?: Config;
  shares?: Share_[];
  guestPage?: { message?: string | null };
  version?: string;
};

type LogEntry = {
  atMs: number;
  title: string;
  event: 'joined' | 'left' | 'removed' | 'message';
  guest: string;
  text?: string;
  images?: number;
  outcome?: string;
};

async function call(
  machine: MachineRecord,
  params: Record<string, unknown>,
  onWaiting?: (summary: string | null) => void,
  endpoint: 'collab' | 'extensionComponents' = 'collab',
): Promise<{ result: Record<string, unknown> | null; error: string | null }> {
  return collabCall(machine, params, onWaiting, undefined, endpoint);
}

/** `computer` is the computer's name (`machineName`). */
function installStatus(component: Component | undefined, computer: string): string {
  if (component === undefined) return `Shared Chats isn't installed on ${computer}.`;
  switch (component.phase) {
    case 'downloading': {
      const done = component.doneBytes ?? 0;
      const total = component.totalBytes ?? 0;
      return total > 0
        ? `Downloading Shared Chats… ${Math.floor((done / total) * 100)}% of ${Math.round(total / 1_000_000)} MB`
        : 'Downloading Shared Chats…';
    }
    case 'installing':
      return 'Installing Shared Chats…';
    case 'removing':
      return 'Uninstalling Shared Chats…';
    case 'failed':
      return `Couldn't install Shared Chats. ${component.error ?? ''}`;
    default:
      if (component.installed) return 'Shared Chats is installed and starting…';
      if (component.canInstall === false) return `Ghostex on ${computer} can't install Shared Chats.`;
      return `Shared Chats isn't installed on ${computer}. Installing it downloads it and asks for your approval.`;
  }
}

function ago(atMs: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - atMs) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return `${plural(Math.floor(minutes / 1440), 'day', 'days')} ago`;
}

function ends(at: number | null): string {
  const minutes = Math.max(0, Math.round(((at ?? 0) - Date.now()) / 60_000));
  if (minutes < 60) return `ends in ${minutes} min`;
  return `ends in ${Math.round(minutes / 60)} h`;
}

const OUTCOMES: Record<string, string> = {
  sent: 'Went straight to the agent',
  held: 'Waited for you',
  approved: 'You sent it',
  edited: 'You edited it',
  declined: 'You declined it',
  refused: 'Not accepted',
};

export default function CollabPage() {
  const { machine } = useSettingsComputer();
  const [view, setView] = useState<View_ | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);

  const send = useCallback(
    async (params: Record<string, unknown>) => {
      if (machine === null) return;
      const answer = await call(machine, params, params.op === 'read' ? undefined : setWaiting);
      if (answer.result !== null) {
        setView(answer.result as unknown as View_);
        setError(null);
      } else {
        setError(answer.error);
      }
    },
    [machine],
  );
  const readLog = useCallback(async () => {
    if (machine === null) return;
    const answer = await call(machine, { op: 'audit', limit: 30 });
    if (answer.result !== null) setLog((answer.result.entries as LogEntry[] | undefined) ?? []);
  }, [machine]);

  useEffect(() => {
    setView(null);
    void send({ op: 'read' });
    void readLog();
    const timer = setInterval(() => {
      void send({ op: 'read' });
      void readLog();
    }, 10_000);
    return () => clearInterval(timer);
  }, [send, readLog]);

  if (machine === null)
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title="No computer yet"
          detail="Your computer shares the chats. Add one to set it up."
          action={{ label: 'Add a computer', onPress: openAddComputer }}
        />
      </SettingsScreenLayout>
    );

  const set = (patch: Partial<Config>) => {
    if (view?.config) setView({ ...view, config: { ...view.config, ...patch } });
    void send({ op: 'set', patch });
  };
  const component = async (op: 'install' | 'uninstall') => {
    const answer = await call(machine, { op, name: 'collab' }, setWaiting, 'extensionComponents');
    if (answer.result === null) setError(answer.error);
    else setError(null);
    void send({ op: 'read' });
  };

  return (
    <SettingsScreenLayout intro="Share a chat through a link that opens it in any browser. Share is the pill above a chat's chat box.">
      {waiting !== null ? (
        <Caption>
          Approve on your computer or this phone: <Masked text={waiting} />.
        </Caption>
      ) : null}
      {error !== null ? (
        <NoticeCard
          tone="error"
          title="That didn't go through"
          detail={error}
          action={view === null ? { label: 'Try again', onPress: () => void send({ op: 'read' }) } : null}
        />
      ) : null}
      {view?.guestPage?.message ? (
        <Caption>
          <Masked text={view.guestPage.message} />
        </Caption>
      ) : null}
      {view === null ? (
        error === null ? (
          <Caption>Reading Shared Chats…</Caption>
        ) : null
      ) : view.installed === false || view.config === undefined ? (
        <SettingsSection name="settings:collab:install">
          <SectionHeader title="Install" />
          <Caption>
            <Masked text={installStatus(view.component, machineName(machine))} />
          </Caption>
          {view.component?.installed !== true && view.component?.canInstall !== false && waiting === null ? (
            <SettingsGroup>
              <LinkRow title="Install Shared Chats" onPress={() => void component('install')} />
            </SettingsGroup>
          ) : null}
        </SettingsSection>
      ) : (
        <CollabBody
          computerName={machine !== null ? machineName(machine) : 'the computer'}
          view={view}
          config={view.config}
          log={log}
          set={set}
          send={send}
          uninstall={() => void component('uninstall')}
        />
      )}
    </SettingsScreenLayout>
  );
}

function CollabBody({
  computerName,
  view,
  config,
  log,
  set,
  send,
  uninstall,
}: {
  /** Its plain name for a sentence (`machineName`). */
  computerName: string;
  view: View_;
  config: Config;
  log: LogEntry[];
  set: (patch: Partial<Config>) => void;
  send: (params: Record<string, unknown>) => Promise<void>;
  uninstall: () => void;
}) {
  const broadcastMode = useBroadcastMode();
  const shares = view.shares ?? [];
  const shareTitles = useMemo(() => shares.map((share) => share.title), [shares]);
  const maskShareTitle = useWasmMaskedTexts(shareTitles);
  const latestLogText = useWasmMaskedText(log[0]?.text ?? '');
  // The owner's name as guests see it: masked like any name in Broadcast mode.
  const shownOwnerDisplayName = useWasmMaskedText(config.ownerDisplayName);
  const [logOpen, setLogOpen] = useState(false);
  return (
    <>
      <SettingsSection name="settings:collab:switch">
        <SettingsGroup>
          <NameRow
            value={config.ownerName}
            placeholder={shownOwnerDisplayName}
            computer={computerName}
            onSave={(ownerName) => set({ ownerName })}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection name="settings:collab:newShares">
        <SectionHeader title="New shares start with" />
        <SettingsGroup>
          <SegmentedRow
            label="Guest messages"
            help="Ask me: you see each message before the agent does. View only: guests can read, not write. To send straight to the agent, turn that on for one chat in its Share sheet."
            options={[
              { value: 'approve', label: 'Ask me' },
              { value: 'view', label: 'View only' },
            ]}
            value={config.mode}
            onChange={(mode) => set({ mode })}
          />
          <PickerRow
            label="Link ends after"
            help={[
              'Until I stop it keeps a link live until you stop sharing or delete the chat.',
              'Guests always type the eight-digit code that comes with the link, and you get a notification when one joins.',
            ]}
            options={[
              { value: 'hour', label: '1 hour' },
              { value: 'fourHours', label: '4 hours' },
              { value: 'day', label: '24 hours' },
              { value: 'untilStopped', label: 'Until I stop it' },
            ]}
            value={config.expiry}
            onChange={(expiry) => set({ expiry })}
          />
        </SettingsGroup>
      </SettingsSection>
      {
        <SettingsSection name="settings:collab:shared">
          <SectionHeader title="Shared now" />
          {shares.length === 0 ? <Caption>No chat is shared right now.</Caption> : null}
          {shares.length > 0 ? (
            <SettingsGroup>
              {shares.map((share) => (
                <LinkRow
                  key={share.shareId}
                  title={maskShareTitle(share.title)}
                  description={`${share.viewers.length} watching · link ${ends(share.expiresAtMs)} · Tap to stop sharing`}
                  onPress={() => void send({ op: 'stop', shareId: share.shareId })}
                />
              ))}
              {shares.length > 1 ? <LinkRow title="Stop all" onPress={() => void send({ op: 'stopAll' })} /> : null}
            </SettingsGroup>
          ) : null}
        </SettingsSection>
      }
      <SettingsSection name="settings:collab:log">
        <SettingsGroup>
          <LinkRow
            title="Guest messages log"
            description={
              log[0] !== undefined ? `Latest: ${logTitle(log[0], broadcastMode, latestLogText)}` : 'Nothing yet'
            }
            choices
            onPress={() => setLogOpen(true)}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection name="settings:collab:uninstall">
        {/* The computer by its name, never "This computer" (CDXC:RemoteMachines 2026-11-19 in packages/gx-chat-core/src/extras/where_pill.rs). */}
        <SettingsGroup>
          <LinkRow
            title="Uninstall Shared Chats"
            help={`Ends every share at once and removes Shared Chats${view.version ? ` ${view.version}` : ''} from ${computerName}.`}
            onPress={uninstall}
          />
        </SettingsGroup>
      </SettingsSection>
      <LogSheet visible={logOpen} log={log} broadcastMode={broadcastMode} onClose={() => setLogOpen(false)} />
    </>
  );
}

function NameRow({
  value,
  placeholder,
  computer,
  onSave,
}: {
  value: string;
  placeholder: string;
  /** The computer's name (`machineName`). */
  computer: string;
  onSave: (name: string) => void;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const row = useRowStyle();
  const { button, sheet } = useRowHelp(
    'Your name',
    `What guests see for you. Leave it empty to use your user name on ${computer}.`,
  );
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setText(value), [value]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <SettingsSearchAnchor label="Your name">
      <View style={row}>
        <View style={{ flex: 1, gap: 6 }}>
          <View style={styles.titleLine}>
            <Text style={styles.cardLabel}>Your name</Text>
            {button}
          </View>
          {sheet}
          {broadcastMode ? (
            <>
              <Text style={{ color: appearance.muted, fontSize: 15, paddingVertical: 4 }}>
                {text.length > 0 || placeholder.length > 0 ? MASK_SHORT_DOTS : 'Hidden in Broadcast mode'}
              </Text>
              <Text style={styles.linkDescription}>Turn Broadcast mode off to view or edit.</Text>
            </>
          ) : (
            <>
              <TextInput
                accessibilityLabel="Your name"
                value={text}
                placeholder={placeholder}
                placeholderTextColor={appearance.muted}
                maxLength={40}
                autoCorrect={false}
                style={{ color: appearance.foreground, fontSize: 15, paddingVertical: 4, paddingHorizontal: 0 }}
                onChangeText={(next) => {
                  setText(next);
                  if (timer.current) clearTimeout(timer.current);
                  timer.current = setTimeout(() => onSave(next), 700);
                }}
              />
            </>
          )}
        </View>
      </View>
    </SettingsSearchAnchor>
  );
}

/** A log entry's title: the guest and what they sent, or that they joined, left or were removed. */
function logTitle(entry: LogEntry, broadcastMode = false, shownText = entry.text ?? ''): string {
  const guest = broadcastMode ? MASK_SHORT_DOTS : entry.guest;
  const text = entry.text && entry.text.length > 0 ? shownText : '';
  return entry.event === 'message'
    ? `${guest}: ${text.length > 0 ? text : plural(entry.images ?? 0, 'picture', 'pictures')}`
    : `${guest} ${entry.event === 'removed' ? 'was removed' : entry.event}`;
}

/**
 * The guest messages log in a sheet over the page, newest first, as the desktop's Open log shows it.
 *
 * CDXC:Settings 2026-12-09 DECISION: User, on the long Settings pages that show a log: "we can move those logs to a pop up modal btw would be fine with me". The page keeps one Open log row and the entries open over it (desktop: settings_modal/fields/log_dialog.rs).
 */
function LogSheet({
  visible,
  log,
  broadcastMode,
  onClose,
}: {
  visible: boolean;
  log: LogEntry[];
  broadcastMode: boolean;
  onClose: () => void;
}) {
  const appearance = useAppearance();
  const safe = useModalSafeArea();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable
        accessibilityLabel="Close the guest messages log"
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.55)',
          paddingTop: safe.frame.paddingTop + 24,
          paddingBottom: safe.bottom + 24,
          paddingLeft: safe.frame.paddingLeft + 16,
          paddingRight: safe.frame.paddingRight + 16,
          justifyContent: 'center',
        }}
      >
        <Pressable
          onPress={() => undefined}
          style={{
            maxHeight: '100%',
            borderRadius: 16,
            borderWidth: 1,
            borderColor: appearance.border,
            backgroundColor: appearance.background,
            overflow: 'hidden',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 }}>
            <Text style={{ flex: 1, color: appearance.foreground, fontSize: 16, fontWeight: '600' }}>
              Guest messages log
            </Text>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={onClose}>
              <Text style={{ color: appearance.accent, fontSize: 15 }}>Done</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
            {log.length === 0 ? (
              <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
                <Caption>Nothing yet. Every guest message and what you did with it shows here.</Caption>
              </View>
            ) : null}
            {log.map((entry, index) => (
              <LogRow key={`${entry.atMs}-${index}`} entry={entry} broadcastMode={broadcastMode} />
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function LogRow({ entry, broadcastMode }: { entry: LogEntry; broadcastMode: boolean }) {
  const styles = useSettingsStyles();
  const shownText = useWasmMaskedText(entry.text ?? '');
  const chatTitle = useWasmMaskedText(entry.title);
  const what =
    entry.event === 'message'
      ? (OUTCOMES[entry.outcome ?? ''] ?? 'Not accepted')
      : entry.event === 'joined'
        ? 'Joined'
        : entry.event === 'left'
          ? 'Left'
          : 'Removed and blocked';
  const title = logTitle(entry, broadcastMode, shownText);
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowLabel} numberOfLines={2}>
          {title}
        </Text>
        <Caption>{`${what} · ${chatTitle} · ${ago(entry.atMs)}`}</Caption>
      </View>
    </View>
  );
}
