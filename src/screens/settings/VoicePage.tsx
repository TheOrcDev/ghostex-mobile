/**
 * Settings › Voice: Dictate and the voice agent on one computer, picked at the top, and the
 * phone's own settings at the bottom: the waiting music in calls (`voice/waitingMusic.ts`) and the
 * microphone. Dictate's engine (Hex 3 on that computer, OpenAI or xAI) and language live on that
 * computer and are read and saved through its gxserver (`voice/dictateSettings.ts`); so are the
 * voice agent's provider and API key (`VoiceKeyBlock.tsx`), its call mode and what it reads out.
 *
 * CDXC:VoiceMode 2026-11-05 DECISION: User (Q1275): "Settings › Voice, with a computer picker at the top". Each paired computer has its own Dictate engine, since its gxserver transcribes; the microphone stays a phone setting. The page replaces Settings › Voice agent, whose call mode is now its Voice agent section.
 */

import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import ActionSheet from '../../components/common/ActionSheet';
import { PlusGlyph, XGlyph } from '../../components/sessions/icons';
import { useInventoryStore } from '../../inventory/store';
import { jobActive, runRowAction, useMachineToolsStore } from '../../machines/machineTools';
import { machineDisplayLabel, machineName, type MachineRecord } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import { GhostexPalette } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import {
  readComputerCallMode,
  saveComputerCallMode,
  saveComputerVoiceAgent,
  callModeSwitchesLive,
  sameTurnWord,
  turnWordsPhrase,
  voiceAgentCallLanguage,
  voiceAgentDefaultTurnWords,
  voiceAgentTurnWords,
  voiceCallModeNote,
  waitForReplyText,
  TURN_WORD_MAX_LENGTH,
  TURN_WORDS_MAX,
  VOICE_AGENT_DEVICE_LANGUAGE,
  VOICE_CALL_MODES,
  VOICE_READ_OUT_KINDS,
  VOICE_READ_OUT_NOTE,
  voiceReadOutLevelDetail,
  voiceReadOutLevelLabel,
  type VoiceAgentLanguage,
  type VoiceAgentReadOut,
  type VoiceAgentSettingsChange,
  type VoiceCallMode,
  type VoiceReadOutKind,
} from '../../voice/conversation';
import {
  dictateEngines,
  engineCaption,
  engineProblem,
  languageLabel,
  phoneDictationNote,
  setsUpHex,
  type DictateEngineId,
} from '../../voice/dictateModel';
import { openHexSetup, useHexSetupPercent } from '../../voice/hexSetup';
import {
  changeDictate,
  chooseVoiceComputer,
  loadDictate,
  readDictateEngine,
  useDictateStore,
} from '../../voice/dictateSettings';
import { voiceAgentOnIn } from '../../voice/featureSwitch';
import {
  closeVoiceAgentNotice,
  startVoiceAgentRead,
  startVoiceAgentSave,
  voiceAgentOperation,
  voiceAgentReadOutWrites,
  voiceAgentUnclearChange,
  voiceAgentUnsettledWrite,
  type ReadOutWrites,
  type UnclearChange,
  type VoiceAgentRead,
  type VoiceAgentReadOutcome,
  type VoiceAgentSaveOutcome,
} from '../../voice/voiceAgentSaves';
import {
  changeWaitingMusic,
  loadWaitingMusic,
  previewWaitingMusic,
  stopWaitingMusicPreview,
  useWaitingMusicStore,
  waitingMusicSupported,
  WAITING_MUSIC_PIECES,
  type WaitingMusicDownloadState,
  WAITING_MUSIC_VOLUME_MAX,
  WAITING_MUSIC_VOLUME_MIN,
  type WaitingMusicPiece,
} from '../../voice/waitingMusic';
import {
  loadPhoneDictation,
  phoneRecognizerAvailable,
  phoneRecognizesOffline,
  setPhoneDictation,
  usePhoneDictationStore,
} from '../../voice/phoneDictation';
import { downloadLiveWordsLanguage, liveWordsMissingLanguage } from '../../voice/dictation';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  NoticeCard,
  PickerRow,
  LinkRow,
  RowWithCard,
  SectionHeader,
  SegmentedRow,
  SettingsScreenLayout,
  SettingsSlider,
  ToggleRow,
  useRowStyle,
  useSettingsStyles,
  type RowCardSpec,
  type RowCards,
} from './SettingsControls';
import { SETTINGS_PAGE_ORDER } from './pages';
import { useAppUpdateStore } from '../../updates/appUpdateStore';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { computerName, useVoiceComputer } from './voiceComputer';
import { VoiceKeyBlock } from './VoiceKeyBlock';
import { isDemoMachine } from '../../demo/identity';
import { DemoCopy } from '../../demo/copy';

export default function VoicePage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { machine, machines } = useVoiceComputer();
  const loadedFor = useDictateStore((state) => state.loadedFor);
  const machineId = machine?.id ?? null;
  // Whether the voice agent section has a read or a save in flight for the shown computer; the picker is locked meanwhile.
  const [voiceAgentBusy, setVoiceAgentBusy] = useState(false);

  // Read fresh each time the page opens or another computer is picked (not when the record's
  // other fields change, such as its last connection time).
  useEffect(() => {
    if (machine === null || isDemoMachine(machine)) return;
    chooseVoiceComputer(machine.id);
    void loadDictate(machine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);

  if (machine === null) {
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title="No computer yet"
          detail="Dictate and the voice agent run on your computer. Add one to set them up."
          action={{ label: 'Add a computer', onPress: () => navigation.navigate('ConnectChoose') }}
        />
        <WaitingMusicSection />
        <PhoneSection />
      </SettingsScreenLayout>
    );
  }
  if (isDemoMachine(machine)) {
    return (
      <SettingsScreenLayout>
        {machines.length > 1 ? <ComputerPicker machine={machine} machines={machines} locked={false} /> : null}
        <Caption>{DemoCopy.voiceNote}</Caption>
      </SettingsScreenLayout>
    );
  }
  return (
    <SettingsScreenLayout>
      <ComputerPicker machine={machine} machines={machines} locked={voiceAgentBusy} />
      {loadedFor === machine.id ? <DictateSection machine={machine} /> : null}
      <CallModeSection machine={machine} onBusyChange={setVoiceAgentBusy} />
      <WaitingMusicSection />
      <PhoneSection />
    </SettingsScreenLayout>
  );
}

/**
 * The card at the top: which computer the settings below are saved on; a tap picks another.
 *
 * CDXC:VoiceMode 2026-11-26 DECISION: User: while a save or a read of the voice agent settings is in flight for the shown computer, the computer picker is locked too, so nobody can switch away and back during an operation. The lock ends as soon as the operation ends: a success, a refusal once the read after it answered, that read failing for good, or the request running out of time. After a failed or timed-out read, switching to another computer works again at once, and on the page itself only Try again works.
 * WHY: switching away and back while a save was in flight started a second operation on that computer, so the page could show and then edit the language the save was replacing.
 */
function ComputerPicker({
  machine,
  machines,
  locked,
}: {
  machine: MachineRecord;
  machines: MachineRecord[];
  /** A read or save of the voice agent section is in flight: no other computer can be picked. */
  locked: boolean;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const [open, setOpen] = useState(false);
  const [engines, setEngines] = useState<Record<string, string>>({});
  const several = machines.length > 1;

  // The sheet says what dictates on each computer, asked when it opens.
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    for (const entry of machines) {
      void readDictateEngine(entry).then((engine) => {
        if (live)
          setEngines((known) => ({
            ...known,
            [entry.id]: engine === null ? "Couldn't reach it" : `Dictate: ${engine.label}`,
          }));
      });
    }
    return () => {
      live = false;
    };
  }, [open, machines]);

  return (
    <SettingsSection name="settings:voice:computer">
      <SettingsSearchAnchor label="Computer">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Voice settings for ${machineDisplayLabel(machine)}`}
          accessibilityHint={several ? (locked ? 'Waiting for the voice agent settings' : 'Picks another computer') : undefined}
          accessibilityState={{ disabled: !several || locked, busy: locked }}
          disabled={!several || locked}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.row, local.computer, pressed && styles.rowPressed, locked && styles.rowDisabled]}
        >
          <View style={styles.linkText}>
            <Text style={styles.linkTitle}>{machineDisplayLabel(machine)}</Text>
            <Text style={styles.linkDescription}>{`The settings below are saved on ${machineName(machine)}`}</Text>
          </View>
          {several ? <Text style={[styles.chevron, { color: appearance.muted }]}>⌄</Text> : null}
        </Pressable>
      </SettingsSearchAnchor>
      <ActionSheet
        visible={open}
        title="Change voice settings on"
        subtitle="Dictating in a chat always uses the computer that runs that chat."
        items={machines.map((entry) => ({
          key: entry.id,
          label: machineDisplayLabel(entry),
          selected: entry.id === machine.id,
          detail: engines[entry.id] ?? 'Dictate: asking…',
          onPress: () => {
            setOpen(false);
            if (locked) return;
            chooseVoiceComputer(entry.id);
          },
        }))}
        onClose={() => setOpen(false)}
      />
    </SettingsSection>
  );
}

/** Dictate on the picked computer: engine, Hex and its models, and language. */
function DictateSection({ machine }: { machine: MachineRecord }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const overview = useDictateStore((state) => state.overview);
  const status = useDictateStore((state) => state.status);
  const problem = useDictateStore((state) => state.problem);
  const failedChange = useDictateStore((state) => state.failedChange);
  const onPhone = usePhoneDictationStore((state) => state.enabled);
  const hexInstall = useHexInstall(machine);
  const followedPercent = useHexSetupPercent(machine.id);
  const name = computerName(machine);

  if (overview === null) {
    return (
      <SettingsSection name="settings:voice:dictate">
        <SectionHeader title={`Dictate on ${name}`} />
        {status === 'loading' ? <Caption>{`Reading Dictate's settings from ${name}…`}</Caption> : null}
        {status === 'outdated' ? (
          <UpdateComputerCard
            machineId={machine.id}
            detail={`Ghostex on ${name} is too old to change Dictate from the phone.`}
          />
        ) : null}
        {status === 'failed' ? (
          <NoticeCard
            title="Couldn't read Dictate's settings"
            detail={`${name}: ${problem ?? 'no answer'}`}
            actions={[{ label: 'Try again', onPress: () => void loadDictate(machine) }]}
          />
        ) : null}
      </SettingsSection>
    );
  }

  const { settings } = overview;
  const chooseEngine = (engine: DictateEngineId) => void changeDictate(machine, { engine });
  const hex = settings.engine === 'hex' ? overview.hex : undefined;
  // What the engine lacks is a warning on the engine row, with what fixes it as its buttons; its sentence is the
  // engine caption, shown on its own only while the engine is ready.
  const lacking = engineProblem(overview);
  const setupPercent = followedPercent ?? hex?.setupPercent ?? null;
  const setUp = () => void openHexSetup(machine);
  // A computer whose Ghostex can't set Hex up by itself only installs it.
  const install =
    setupPercent !== null
      ? { label: 'Show progress', onPress: setUp }
      : hex?.state === 'notInstalled' && !hexInstall.installing
        ? {
            label: hex.olderVersion ? 'Install Hex 3' : 'Install Hex',
            onPress: setsUpHex(hex) ? setUp : hexInstall.install,
          }
        : hex?.problem?.code === 'hexNoModels' && setsUpHex(hex)
          ? { label: 'Finish setup', onPress: setUp }
          : null;
  const checkAgain =
    settings.engine === 'hex' && !hexInstall.installing && setupPercent === null
      ? { label: 'Check again', onPress: () => void loadDictate(machine, true) }
      : null;
  const engineWarning: RowCardSpec | null =
    lacking === null
      ? null
      : {
          tone: 'warning',
          title: setupPercent !== null ? 'Setting up Hex' : lacking.title,
          detail:
            setupPercent !== null
              ? `${setupPercent}% done on ${name}. It carries on if you close this page.`
              : engineCaption(overview, name),
          action: install ?? checkAgain,
          secondaryAction: install !== null ? checkAgain : null,
          dismissKey: `dictate-engine:${machine.id}:${settings.engine}:${lacking.code}`,
        };
  const languageShown = settings.engine !== 'superwhisper';
  const hexModelShown = hex?.state === 'ready';
  // A change that failed shows in the row of what was changed; the engine row when that row is gone.
  const changeRow =
    problem === null
      ? null
      : failedChange === 'language' && languageShown
        ? 'language'
        : failedChange === 'hexModel' && hexModelShown
          ? 'hexModel'
          : 'engine';
  const changeCard = (row: 'engine' | 'language' | 'hexModel'): RowCardSpec | null =>
    problem !== null && changeRow === row ? { tone: 'error', title: "Couldn't change Dictate", detail: problem } : null;

  return (
    <SettingsSection name="settings:voice:dictate">
      <SectionHeader title={`Dictate on ${name}`} />
      <SegmentedRow
        label="Dictate engine"
        options={dictateEngines(overview)}
        value={settings.engine}
        onChange={chooseEngine}
        card={[
          engineWarning,
          settings.engine === 'hex' && hexInstall.failed
            ? { tone: 'error', title: "Hex wasn't installed", detail: hexInstall.failed }
            : null,
          changeCard('engine'),
        ]}
      />
      {lacking === null ? <Caption>{engineCaption(overview, name)}</Caption> : null}
      {settings.engine === 'hex' ? (
        <HexBlock
          machine={machine}
          installing={hexInstall.installing}
          ready={lacking === null}
          card={changeCard('hexModel')}
        />
      ) : null}
      <Caption>{phoneDictationNote(name, onPhone)}</Caption>
      {/* Superwhisper dictates in the language set in Superwhisper on the computer. */}
      {languageShown ? (
        <LinkRow
          title="Language"
          description={languageLabel(overview.languages, settings.language)}
          onPress={() => navigation.navigate('SettingsPage', { page: 'dictateLanguage' })}
          card={changeCard('language')}
        />
      ) : null}
    </SettingsSection>
  );
}

/**
 * Installing Hex on a picked computer whose Ghostex predates its own setup (voice/hexSetup.ts), from the engine row's card (the Edit machine screen's install, only on a
 * tap): whether it runs, why it failed, and the install itself. When it ends, Hex is read again.
 */
function useHexInstall(machine: MachineRecord): { installing: boolean; failed: string | null; install: () => void } {
  const tools = useMachineToolsStore((state) => state.byMachineId[machine.id]);
  const hexTool = tools?.tools.data?.find((tool) => tool.id === 'hex');
  const installing = tools?.starting['tool:hex'] === true || jobActive(hexTool?.job);
  const failed = tools?.failed['tool:hex'] ?? (hexTool?.job?.status === 'failed' ? (hexTool.job.error ?? null) : null);
  const wasInstalling = useRef(false);

  // When the install ends, read Hex's state again.
  useEffect(() => {
    if (wasInstalling.current && !installing) void loadDictate(machine, true);
    wasInstalling.current = installing;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installing]);

  // The install is followed until it ends (machineTools.ts), then Hex is read again above.
  const install = () => void runRowAction(machine, 'tool:hex', { label: 'Install', operation: 'install' });
  return { installing, failed: failed || null, install };
}

/**
 * Hex on the picked computer (`hex` in its Dictate settings): while it installs, a line saying so; the models Hex has
 * ready to pick from; and Check again while Hex is ready (when it isn't, Install Hex and Check again are the buttons of
 * the engine row's card).
 */
function HexBlock({
  machine,
  installing,
  ready,
  card,
}: {
  machine: MachineRecord;
  installing: boolean;
  /** The engine can transcribe (no warning on the engine row). */
  ready: boolean;
  /** A failed change of the Hex model, inside its row. */
  card: RowCards;
}) {
  const hex = useDictateStore((state) => state.overview?.hex);
  const hexModel = useDictateStore((state) => state.overview?.settings.hexModel ?? null);
  const name = computerName(machine);

  if (hex === undefined) return null;
  return (
    <>
      {installing ? <Caption>{`Installing Hex on ${name}…`}</Caption> : null}
      {hex.state === 'ready' ? (
        <PickerRow
          label="Hex model"
          options={hex.models.map((model) => ({ value: model.id, label: model.name }))}
          value={hex.model ?? hexModel}
          onChange={(model) => void changeDictate(machine, { hexModel: model })}
          card={card}
        />
      ) : null}
      {ready && !installing ? (
        <LinkRow
          title="Check again"
          description={`Asks Hex on ${name} again.`}
          onPress={() => void loadDictate(machine, true)}
        />
      ) : null}
    </>
  );
}

/**
 * What the voice agent section is doing with its computer: reading its settings, showing why a read failed, saving
 * one change, showing that a save's outcome is unclear (`saveUnclear`: no answer within the deadline, or an answer
 * that is not the computer's refusal), waiting for such a save to end before reading again (`awaitingSave`), or
 * nothing (`idle`, the only phase in which a control works). Whether the computer has a read or save in flight is
 * voice/voiceAgentSaves.ts's to say (`voiceAgentOperation`); while it has one, the section shows that one.
 */
type CallModePhase = 'reading' | 'readFailed' | 'saving' | 'saveUnclear' | 'awaitingSave' | 'idle';

/** The voice agent control a save changed: its row holds the card when the computer refuses the change. */
type ChangedControl = 'mode' | 'wait' | 'language' | 'turnWords' | `readOut:${VoiceReadOutKind}`;

/**
 * The unclear change's notice below its first line, once the computer has been read again, built from that read
 * (`savedNow`): for the save's target language and the language calls speak now, the list read now (`Saved now`) and
 * the list read before the save (`Last read`), each the words in effect, named "default words" when they are the
 * defaults; then how to fix them, and how to show the turn words' editor when that read hides it. `shown` is the read
 * the controls below show (`null` while they show none). Only while it is `savedNow` are the lists current and the
 * notice says how to fix them; otherwise (the page was opened again, or a save was confirmed, and the computer is
 * being read again or that read failed) the lists are labelled as read before the last change, and with `tryAgain`
 * (only Try again works) the notice says to use it first. It says nothing about where the change landed.
 */
function unclearChangeDetail(change: UnclearChange, shown: VoiceAgentRead | null, tryAgain: boolean): string | undefined {
  const now = change.savedNow;
  const read = now?.agentLanguage ?? null;
  if (now === null || read === null) return undefined;
  const callLanguage = voiceAgentCallLanguage(read);
  const label = (code: string): string =>
    (read.languages.find((entry) => entry.code === code) ?? change.lastRead.languages.find((entry) => entry.code === code))
      ?.label ?? code;
  const words = (settings: VoiceAgentLanguage, code: string): string => {
    const list = voiceAgentTurnWords(settings, code);
    const defaults = voiceAgentDefaultTurnWords(settings, code);
    const atDefaults = list.length === defaults.length && list.every((word, index) => word === defaults[index]);
    return `${turnWordsPhrase(list)}${atDefaults ? ' (default words)' : ''}`;
  };
  const languages = change.target === callLanguage ? [callLanguage] : [change.target, callLanguage];
  if (shown !== now) {
    // The controls below do not show this read: until the computer has been read again nothing here is current.
    return [
      ...languages.map(
        (code) =>
          `${label(code)}\nRead before your last change: ${words(read, code)}\nLast read: ${words(change.lastRead, code)}`,
      ),
      ...(tryAgain
        ? ['Tap Try again below first. Once the settings have been read again, this notice says how to fix the turn words.']
        : []),
    ].join('\n\n');
  }
  const regular = VOICE_CALL_MODES.find((choice) => choice.mode === 'regular')?.label ?? 'Regular';
  const steps = [
    ...(now.mode !== 'regular' ? [`choose ${regular}`] : []),
    ...(now.waitForReply !== true ? ['turn on "Answer when I say …"'] : []),
  ];
  return [
    ...languages.map(
      (code) =>
        `${label(code)}${code === callLanguage ? ' (calls speak it now)' : ''}\nSaved now: ${words(read, code)}\nLast read: ${words(change.lastRead, code)}`,
    ),
    `For ${label(callLanguage)}, edit the turn words below. For another language, set Language to it for a moment, enter the words or tap Reset to default, then set Language back.`,
    ...(steps.length > 0
      ? [
          `The turn words show only for ${regular} calls with "Answer when I say …" on: ${steps.join(' and ')} to see them. You can change ${steps.length > 1 ? 'them' : 'it'} back afterwards.`,
        ]
      : []),
  ].join('\n\n');
}

/** The voice agent's call mode on the picked computer (the old Settings › Voice agent). */
function CallModeSection({
  machine,
  onBusyChange,
}: {
  machine: MachineRecord;
  /** Whether a read or a save is in flight (the page locks the computer picker meanwhile). */
  onBusyChange: (busy: boolean) => void;
}) {
  const styles = useSettingsStyles();
  // The computer's voice agent switch (Settings > Extensions there); its call mode means nothing while it is off.
  const switchedOn = useInventoryStore((state) => voiceAgentOnIn(state.inventoriesByMachineId[machine.id]?.summary));
  const [mode, setMode] = useState<VoiceCallMode | null>(null);
  const [waitForReply, setWaitForReply] = useState<boolean | null>(null);
  // `null`: a computer too old to have a language setting and turn words per language (the rows stay hidden).
  const [agentLanguage, setAgentLanguage] = useState<VoiceAgentLanguage | null>(null);
  // The read the controls show, until they are cleared for another read or show a value the computer confirmed; the
  // notice presents its lists as current only while they come from this read (see `unclearChangeDetail`).
  const [shownRead, setShownRead] = useState<VoiceAgentRead | null>(null);
  const [languageOpen, setLanguageOpen] = useState(false);
  // `null`: a computer without read-out settings (the Read-out rows stay hidden).
  const [readOut, setReadOut] = useState<VoiceAgentReadOut | null>(null);
  // The read-out row whose sheet is open.
  const [readOutOpen, setReadOutOpen] = useState<VoiceReadOutKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The control the last save changed, so a refusal shows in its row.
  const [lastChange, setLastChange] = useState<ChangedControl>('mode');
  const [shownPhase, setPhase] = useState<CallModePhase>('reading');
  // The turn word typed but not added yet, per computer id. It is kept here rather than in the turn words' editor,
  // which is hidden while the settings are read again, so the word outlasts the lock, a refusal and the read after it;
  // only adding it or clearing the field empties it.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // This computer's unclear change, read from voice/voiceAgentSaves.ts while drawing, so another computer never shows
  // it; closing it draws the page again through `redraw`.
  const unclear = voiceAgentUnclearChange(machine.id);
  // This computer's read-out saves whose outcome is unclear, read the same way.
  const readOutWrites = voiceAgentReadOutWrites(machine.id);
  const inFlight = voiceAgentOperation(machine.id);
  const [, redraw] = useState(0);
  const name = computerName(machine);
  // CDXC:VoiceMode 2026-11-26 DECISION: User: per computer at most one operation is in flight, a save or the read that confirms or replaces it. A save of the call mode, "Answer when I say …", the language or the turn words locks all of these controls from the moment it starts until the page shows a value the computer confirmed: the saved value after a success, or, after a refusal, what the computer answers when it is read again. Nothing is shown before the computer confirmed it. If that read fails, only Try again works until a read succeeds; the page's first read locks the controls the same way. Switching computers during an operation is no longer possible: the computer picker is locked while a read or save is in flight (see `ComputerPicker`), which replaces dropping the answer of an operation left behind on another computer.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: a save that runs out of the deadline has an unclear outcome: every edit for that computer stays locked and only Try again works, and Try again reads only once that save has really ended (answered or failed); until then it waits and says so. Switching to another computer stays free at once.
  // WHY: optimistic saves running beside re-reads let an older answer overtake a newer one, so the page showed (and the next turn-word edit used) a value the computer did not have; a read sent while a timed-out save is still running can be overtaken by that save the same way.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: a save whose answer is not the computer's refusal (a timeout or a lost request) has an unclear outcome too, like one that runs out of the deadline. When it saved the language or turn words, a notice above the controls says "The last change on <computer> is unclear. Please check the turn words." and, once the computer has been read again, shows for the save's language and the language calls speak now the list read now ("Saved now") beside the one read before the save ("Last read"), and how to fix them. It never says where a word landed, and it stays until the user closes it, also when the page is closed and opened again.
  // WHY: a turn word save writes the whole list of every language, so a save the computer may still carry out can overwrite another language's words, and the phone cannot tell where it landed.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: the notice and the turn words' editor are built from the same read: while the notice is open, a confirmed save is followed by a read of the computer, and the editor and the notice show what that read returned. "Last read" shows only lists the phone read from the computer, never what it sent. When that read hides the editor, the notice says how to show it (Regular calls with "Answer when I say …" on) and that the user can change those back afterwards.
  // WHY: after the recovery's language change the notice still named the language read before it while the editor below edited another one, and "Last read" could show words the phone had sent but never read.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: while the notice is open and the controls below do not show the read its lists come from (the page was opened again or a save was confirmed, and the new read is pending or failed), the notice labels those lists "Read before your last change", not "Saved now", and says nothing about fixing them; after a failed read it says to use Try again first. Once the new read answers, the notice shows "Saved now" from that read and how to fix the turn words.
  // WHY: a page opened again with an earlier read showed that read as "Saved now" and pointed to the turn words below while the page was still reading or the read had failed, so the editor it named was not there.
  // `phase` is what the page waits for; `operation.current.phase` mirrors it so a second tap before the next render sends nothing. Every operation the page waits for takes the next generation, and unmounting or a new computer takes one too, so an answer changes the page only while the page still waits for it. That guard drops only what the page shows: voice/voiceAgentSaves.ts records every outcome for its computer whatever the page does meanwhile.
  const operation = useRef<{ generation: number; phase: CallModePhase }>({ generation: 0, phase: 'reading' });
  const phase: CallModePhase = inFlight === undefined ? shownPhase : inFlight.kind === 'save' ? 'saving' : 'reading';
  const locked = phase !== 'idle';
  const lateAnswer = `Ghostex on ${name} didn't answer in time.`;

  const enter = (next: CallModePhase) => {
    operation.current.phase = next;
    setPhase(next);
    // Waiting for a timed-out save to end is not an operation of the page: switching computers stays free.
    onBusyChange(next === 'reading' || next === 'saving');
  };

  /** Shows the read `outcome` while the page still waits for it (`generation`); `refusal` as in `load`. */
  const showRead = (generation: number, refusal: string | null, outcome: Promise<VoiceAgentReadOutcome>) => {
    void outcome.then((answer) => {
      if (operation.current.generation !== generation) return;
      if ('read' in answer) {
        setMode(answer.read.mode);
        setWaitForReply(answer.read.waitForReply);
        setAgentLanguage(answer.read.agentLanguage);
        setReadOut(answer.read.readOut);
        setShownRead(answer.read);
        enter('idle');
      } else {
        const error = answer.error ?? lateAnswer;
        setProblem(refusal === null ? error : `${refusal} Couldn't read the settings again: ${error}`);
        enter('readFailed');
      }
    });
  };

  /**
   * Shows the save `outcome` while the page still waits for it (`generation`): a success shows the saved value through
   * `confirmed`, or, while the notice is open or the value is unknown (a save started before the page opened), what
   * the computer answers when it is read again; a refusal shows why and reads the computer again; an unclear outcome
   * leaves only Try again (see `load`).
   */
  const showSave = (generation: number, outcome: Promise<VoiceAgentSaveOutcome>, confirmed?: () => void) => {
    void outcome.then((answer) => {
      if (operation.current.generation !== generation) return;
      if (answer.kind === 'unclear') {
        setProblem(
          answer.answer === null
            ? `Couldn't save it on your computer: ${lateAnswer} The change may still arrive; Try again reads the settings once ${name} has answered it.`
            : `Couldn't save it on your computer: ${answer.answer} The change may still arrive; Try again reads the settings again.`,
        );
        enter('saveUnclear');
      } else if (answer.kind === 'refused') {
        load(`Couldn't save it on your computer: ${answer.error}`);
      } else if (confirmed === undefined || voiceAgentUnclearChange(machine.id) !== undefined) {
        load(null);
      } else {
        setShownRead(null);
        confirmed();
        enter('idle');
      }
    });
  };

  /**
   * Reads the computer's settings; `refusal` is the reason shown meanwhile and kept after the read. While a save of
   * this computer is still unanswered, it waits for that save to end first.
   */
  const load = (refusal: string | null) => {
    const generation = ++operation.current.generation;
    setMode(null);
    setWaitForReply(null);
    setAgentLanguage(null);
    setReadOut(null);
    setShownRead(null);
    setProblem(refusal);
    const unsettled = voiceAgentUnsettledWrite(machine.id);
    if (unsettled !== undefined) {
      enter('awaitingSave');
      void unsettled.then(() => {
        if (operation.current.generation === generation) load(refusal);
      });
      return;
    }
    const outcome = startVoiceAgentRead(machine.id, () => readComputerCallMode(machine));
    enter('reading');
    showRead(generation, refusal, outcome);
  };

  /**
   * Sends `save` only while nothing else is in flight, with every control locked until it is answered (see
   * `showSave`). Once the computer took it, `confirmed` shows the saved value; without it the computer is read again.
   * `language` is the language whose turn words a save of the language or of turn words concerns; for such a save an
   * unclear outcome also opens the notice to check the turn words. `readOutChange` is the read-out level a save asks
   * for; it becomes that row's last choice, and an unclear outcome adds it to the row's unclear writes.
   */
  const saveThen = (
    changed: ChangedControl,
    save: () => Promise<string | null>,
    confirmed: (() => void) | undefined,
    language?: string,
    readOutChange?: { kind: VoiceReadOutKind; level: string },
  ) => {
    if (operation.current.phase !== 'idle' || voiceAgentOperation(machine.id) !== undefined) return;
    const generation = ++operation.current.generation;
    setProblem(null);
    setLastChange(changed);
    const outcome = startVoiceAgentSave(machine.id, save, language, readOutChange);
    enter('saving');
    showSave(generation, outcome, confirmed);
  };

  useEffect(() => {
    // A read or save still in flight from before the page opened (or before it showed another computer) keeps the
    // page and the picker locked until it is answered or runs out; otherwise the page reads.
    const pending = voiceAgentOperation(machine.id);
    if (pending === undefined) {
      load(null);
    } else {
      const generation = ++operation.current.generation;
      setMode(null);
      setWaitForReply(null);
      setAgentLanguage(null);
      setReadOut(null);
      setShownRead(null);
      setProblem(null);
      enter(pending.kind === 'save' ? 'saving' : 'reading');
      if (pending.kind === 'save') showSave(generation, pending.outcome);
      else showRead(generation, null, pending.outcome);
    }
    return () => {
      // Reads and saves of this computer no longer change the page, and the picker is free again.
      operation.current.generation += 1;
      onBusyChange(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id]);

  const choose = (next: VoiceCallMode) => {
    if (next === mode) return;
    saveThen(
      'mode',
      () => saveComputerCallMode(machine, next),
      () => setMode(next),
    );
  };

  const chooseWait = (next: boolean) => {
    saveThen(
      'wait',
      () => saveComputerVoiceAgent(machine, { waitForReply: next }),
      () => setWaitForReply(next),
    );
  };

  /** Saves `change`, which concerns `language`'s turn words; once the computer took it, the page shows `next`. */
  const saveLanguageSetting = (
    changed: ChangedControl,
    change: VoiceAgentSettingsChange,
    next: VoiceAgentLanguage,
    language: string,
  ) => {
    saveThen(
      changed,
      () => saveComputerVoiceAgent(machine, change),
      () => setAgentLanguage(next),
      language,
    );
  };

  // The language a call from this phone speaks, whose turn words the switch names and the editor changes.
  const callLanguage = agentLanguage === null ? null : voiceAgentCallLanguage(agentLanguage);
  const words = agentLanguage === null || callLanguage === null ? null : voiceAgentTurnWords(agentLanguage, callLanguage);
  const waitText = waitForReplyText(words);
  const languageName = (code: string): string =>
    agentLanguage?.languages.find((entry) => entry.code === code)?.label ?? code;

  const chooseLanguage = (language: string) => {
    setLanguageOpen(false);
    if (agentLanguage === null || language === agentLanguage.language) return;
    // Calls speak the chosen language's code, or for "Same as this phone" the phone's language when offered.
    const next = { ...agentLanguage, language };
    saveLanguageSetting('language', { language }, next, voiceAgentCallLanguage(next));
  };

  /** Saves the call language's turn words; an empty list brings back its defaults. */
  const saveTurnWords = (next: string[]) => {
    if (agentLanguage === null || callLanguage === null) return;
    const effective = next.length === 0 ? voiceAgentDefaultTurnWords(agentLanguage, callLanguage) : next;
    saveLanguageSetting(
      'turnWords',
      { turnWordsLanguage: callLanguage, turnWords: next },
      { ...agentLanguage, turnWords: { ...agentLanguage.turnWords, [callLanguage]: effective } },
      callLanguage,
    );
  };

  /**
   * Saves one read-out setting. Once the computer took it, the page reads the computer again and shows what it
   * reports, never the level sent. The level already shown is saved again only while that row has an unclear write,
   * so the user can state their choice again; that save does not settle the unclear write.
   *
   * CDXC:VoiceMode 2026-11-28 WHY: a read-out level shows only once the computer reported it, as with the call mode and the language: a saved change is followed by a read of the computer (its answer is keyed by settings-file keys, so the read is the plain source of what it saved), a refusal by its reason and a read, and an unclear outcome keeps the last read level until Try again reads again. Only the changed kind is sent, so a change made on the desktop meanwhile to another kind is kept.
   * SEE-ALSO: why a row with an unclear write never shows its level as settled, and when that ends, is in voice/voiceAgentSaves.ts (`voiceAgentReadOutWrites`).
   */
  const chooseReadOut = (kind: VoiceReadOutKind, level: string) => {
    setReadOutOpen(null);
    const unclearWrites = readOutWrites[kind]?.unclear ?? [];
    if (readOut === null || (level === readOut.levels[kind] && unclearWrites.length === 0)) return;
    const change: Partial<Record<VoiceReadOutKind, string>> = { [kind]: level };
    saveThen(`readOut:${kind}`, () => saveComputerVoiceAgent(machine, { readOut: change }), undefined, undefined, {
      kind,
      level,
    });
  };

  const status =
    phase === 'saving'
      ? `Saving on ${name}…`
      : phase === 'reading'
        ? 'Reading the setting from your computer…'
        : phase === 'awaitingSave'
          ? `Waiting for ${name} to answer the last change before reading the settings again…`
          : phase === 'readFailed'
            ? `Couldn't read the settings from ${name}. Try again below.`
            : phase === 'saveUnclear'
              ? `${name} hasn't answered the last change. Try again below.`
              : null;
  const waiting = phase === 'saving' || phase === 'reading' || phase === 'awaitingSave';
  // A failed read (the first one, or the one after a refusal) or a save without an answer: only Try again works, and
  // it reads once no save of this computer is unanswered any more.
  const tryAgain = phase === 'readFailed' || phase === 'saveUnclear';
  // A refusal of the last change (the settings read again fine) is that control's error card, in its row, or in the
  // Call mode row while that row is not on screen; with only Try again left it stays the section's card below.
  const languageShown = agentLanguage !== null && callLanguage !== null;
  const waitShown = mode === 'regular' && waitForReply !== null;
  const turnWordsShown =
    waitShown && waitForReply === true && languageShown && words !== null && words.length < TURN_WORDS_MAX;
  const changeShown = (changed: ChangedControl): boolean =>
    changed === 'mode' ||
    (changed === 'language' && languageShown) ||
    (changed === 'wait' && waitShown) ||
    (changed === 'turnWords' && turnWordsShown) ||
    (changed.startsWith('readOut:') && readOut !== null);
  const refusalRow: ChangedControl | null =
    problem === null || tryAgain ? null : changeShown(lastChange) ? lastChange : 'mode';
  const refusalCard = (control: ChangedControl): RowCardSpec | null =>
    problem !== null && refusalRow === control
      ? { tone: 'error', title: "Couldn't change the setting", detail: problem }
      : null;

  return (
    <SettingsSection name="settings:voice:call-mode">
      <SectionHeader title={`Voice agent on ${name}`} />
      {!switchedOn ? (
        <NoticeCard
          icon="microphone-off"
          title="Voice agent is off"
          detail={`The voice agent is turned off on ${name}. Turn it on in Ghostex Settings › Extensions on that computer to change how calls work.`}
        />
      ) : (
        <>
          {/* The provider and its key, saved on that computer (GitHub #1740); outside the locked controls below. */}
          <VoiceKeyBlock machine={machine} />
          {/* Outside the controls, so its Close works and it is announced while they are locked. */}
          {unclear !== undefined ? (
            <NoticeCard
              title={`The last change on ${name} is unclear. Please check the turn words.`}
              detail={unclearChangeDetail(unclear, shownRead, tryAgain)}
              actions={[
                {
                  label: 'Close',
                  onPress: () => {
                    closeVoiceAgentNotice(machine.id);
                    redraw((count) => count + 1);
                  },
                },
              ]}
            />
          ) : null}
          {/* While locked the controls are dimmed, take no touches, and read as one busy element. */}
          <View
            pointerEvents={locked ? 'none' : 'auto'}
            accessible={locked}
            accessibilityLabel={status ?? undefined}
            accessibilityState={{ disabled: locked, busy: waiting }}
            style={[local.controls, locked ? styles.rowDisabled : null]}
          >
            <PickerRow
              label="Call mode"
              options={VOICE_CALL_MODES.map((choice) => ({
                value: choice.mode,
                label: choice.label,
                detail: choice.detail,
              }))}
              value={mode}
              onChange={choose}
              card={refusalCard('mode')}
            />
            {/* CDXC:VoiceMode 2026-11-25 DECISION: User: the voice agent's language is a setting, by default the calling device's language, and the turn words are set per language. A computer that has them gets a Language row (a picker with "Same as this phone" and its languages) and, under the switch, the turn words of the language a call from this phone speaks; the switch names those words. A computer too old to have them shows the page as before. */}
            {agentLanguage !== null && callLanguage !== null ? (
              <>
                <LinkRow
                  title="Language"
                  description={
                    agentLanguage.language === VOICE_AGENT_DEVICE_LANGUAGE
                      ? `Same as this phone: ${languageName(callLanguage)}`
                      : languageName(agentLanguage.language)
                  }
                  onPress={() => setLanguageOpen(true)}
                  card={refusalCard('language')}
                />
                <ActionSheet
                  visible={languageOpen}
                  title="Voice agent language"
                  subtitle={`The language the voice agent on ${name} speaks in calls.`}
                  items={[
                    {
                      key: VOICE_AGENT_DEVICE_LANGUAGE,
                      label: 'Same as this phone',
                      detail: languageName(
                        voiceAgentCallLanguage({ ...agentLanguage, language: VOICE_AGENT_DEVICE_LANGUAGE }),
                      ),
                    },
                    ...agentLanguage.languages.map((entry) => ({ key: entry.code, label: entry.label })),
                  ].map((item) => {
                    const selected = agentLanguage.language === item.key;
                    return {
                      ...item,
                      label: item.label,
                      selected,
                      onPress: () => chooseLanguage(item.key),
                    };
                  })}
                  onClose={() => setLanguageOpen(false)}
                />
              </>
            ) : null}
            {/* CDXC:VoiceMode 2026-11-12 DECISION: User (Q2749): the phone gets the desktop's "Answer when I say "reply"" switch, saved on the computer like the call mode, and shown only for Regular calls (Q2748); server/src/voice_agent/keys.rs holds the decision. A computer too old to have it shows no row. */}
            {mode === 'regular' && waitForReply !== null ? (
              <ToggleRow
                label={waitText.label}
                detail={waitText.detail}
                value={waitForReply}
                onValueChange={chooseWait}
                card={refusalCard('wait')}
              />
            ) : null}
            {mode === 'regular' &&
            waitForReply === true &&
            agentLanguage !== null &&
            callLanguage !== null &&
            words !== null ? (
              <TurnWordsBlock
                languageName={languageName(callLanguage)}
                language={callLanguage}
                words={words}
                defaults={voiceAgentDefaultTurnWords(agentLanguage, callLanguage)}
                disabled={locked}
                draft={drafts[machine.id] ?? ''}
                onDraftChange={(draft) => setDrafts((known) => ({ ...known, [machine.id]: draft }))}
                onSave={saveTurnWords}
                card={refusalCard('turnWords')}
              />
            ) : null}
          </View>
          {waiting ? <Caption>{status}</Caption> : null}
          {VOICE_CALL_MODES.map((choice) => (
            <Caption key={choice.mode}>{`${choice.label}: ${choice.detail}`}</Caption>
          ))}
          <Caption>{voiceCallModeNote(callModeSwitchesLive(machine.id))}</Caption>
          <Caption>The voice agent keeps its own provider (above); Dictate's engine never changes it.</Caption>
          {/* Only Try again works (the settings could not be read, or the change got no answer): the section's card. */}
          {problem !== null && tryAgain ? (
            <NoticeCard
              title="Couldn't change the setting"
              detail={problem}
              actions={[{ label: 'Try again', onPress: () => load(null) }]}
            />
          ) : null}
          {/* After the voice agent's own rows and notices, so a computer without read-out settings shows them as before. */}
          {readOut !== null ? (
            <ReadOutBlock
              readOut={readOut}
              writes={readOutWrites}
              name={name}
              locked={locked}
              waiting={waiting}
              status={status}
              open={readOutOpen}
              onOpen={setReadOutOpen}
              onChoose={chooseReadOut}
              cardFor={(kind) => refusalCard(`readOut:${kind}`)}
              computerId={machine.id}
            />
          ) : null}
        </>
      )}
    </SettingsSection>
  );
}

/**
 * The turn words of the language a call from this phone speaks: one row per word with a remove
 * button (the last word stays; Reset to default brings back the defaults), a field that adds one,
 * and Reset to default while they differ from the defaults. Each change is saved at once; while
 * `disabled` (a save or read in flight) nothing can be changed. The field's text is `draft`, held by
 * the section so that it stays while this editor is hidden. A word the computer would take for one
 * already in the list (`sameTurnWord`) is not added: the field keeps it and a line under it says
 * which word is already there, until the field changes.
 */
function TurnWordsBlock({
  languageName,
  language,
  words,
  defaults,
  disabled,
  draft,
  onDraftChange,
  onSave,
  card,
}: {
  languageName: string;
  /** The code of the language the words belong to, which decides how case is compared. */
  language: string;
  words: string[];
  defaults: string[];
  disabled: boolean;
  /** The word typed in the field and not added yet. */
  draft: string;
  onDraftChange: (draft: string) => void;
  /** The new list; empty brings back the defaults. */
  onSave: (words: string[]) => void;
  /** A refused change of the words, inside the row that adds one. */
  card: RowCards;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  /** The field's text when Add refused it as a word already in the list. */
  const [refused, setRefused] = useState<string | null>(null);
  const atDefaults = words.length === defaults.length && words.every((word, index) => word === defaults[index]);
  const cannotAdd = disabled || draft.trim().length === 0;
  const listed = (word: string) => words.find((known) => sameTurnWord(known, word, language));
  const alreadyListed = refused === draft ? listed(draft.trim()) : undefined;

  const add = () => {
    const word = draft.trim();
    if (disabled || word.length === 0) return;
    if (listed(word) !== undefined) {
      setRefused(draft);
      return;
    }
    onDraftChange('');
    onSave([...words, word]);
  };

  return (
    <>
      {/* Settings search's "Turn words" lands here, at the top of the words. */}
      <SettingsSearchAnchor label="Turn words">
        <Caption>{`Turn words in ${languageName}: end what you say with one of them and the voice agent answers.`}</Caption>
      </SettingsSearchAnchor>
      {words.map((word) => (
        <View key={word} style={styles.row}>
          <Text style={styles.rowLabel}>{word}</Text>
          {words.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove turn word “${word}”`}
              accessibilityState={{ disabled }}
              disabled={disabled}
              hitSlop={8}
              style={local.remove}
              onPress={() => onSave(words.filter((entry) => entry !== word))}
            >
              <XGlyph size={14} color={appearance.mutedGlyph} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {words.length < TURN_WORDS_MAX ? (
        <RowWithCard card={card}>
          <FramedRow>
            <TextInput
              keyboardAppearance={appearance.light ? 'light' : 'dark'}
              accessibilityLabel={`New turn word in ${languageName}`}
              placeholder="Add a turn word"
              placeholderTextColor={appearance.muted}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={TURN_WORD_MAX_LENGTH}
              returnKeyType="done"
              editable={!disabled}
              style={[styles.rowLabel, local.field]}
              value={draft}
              onChangeText={(text) => {
                setRefused(null);
                onDraftChange(text);
              }}
              onSubmitEditing={add}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add turn word"
              accessibilityState={{ disabled: cannotAdd }}
              disabled={cannotAdd}
              hitSlop={8}
              style={local.remove}
              onPress={add}
            >
              <PlusGlyph size={18} color={cannotAdd ? appearance.mutedGlyph : appearance.foreground} />
            </Pressable>
          </FramedRow>
        </RowWithCard>
      ) : null}
      {words.length < TURN_WORDS_MAX && alreadyListed !== undefined ? (
        <Caption>{`"${alreadyListed}" is already in the list.`}</Caption>
      ) : null}
      {!atDefaults ? (
        <LinkRow title="Reset to default" description={`Back to ${turnWordsPhrase(defaults)}`} onPress={() => onSave([])} />
      ) : null}
    </>
  );
}

/**
 * The voice agent's read-out settings on the picked computer: one row per kind with the level the computer reported,
 * a sheet with the levels it offers for that kind (a level the phone has no words for shows its own word), and what
 * "Omit" keeps from the voice provider. Locked with the voice agent's other controls while a read or save is in flight.
 */
function ReadOutBlock({
  readOut,
  writes,
  name,
  locked,
  waiting,
  status,
  open,
  onOpen,
  onChoose,
  cardFor,
  computerId,
}: {
  readOut: VoiceAgentReadOut;
  /** This computer's read-out saves by kind: unclear writes, and earlier changes applied after the user's. */
  writes: Partial<Record<VoiceReadOutKind, ReadOutWrites>>;
  name: string;
  locked: boolean;
  /** A read or save is in flight (not only waiting for Try again). */
  waiting: boolean;
  /** What the section is doing, announced for the locked rows. */
  status: string | null;
  /** The row whose sheet is open. */
  open: VoiceReadOutKind | null;
  onOpen: (kind: VoiceReadOutKind | null) => void;
  onChoose: (kind: VoiceReadOutKind, level: string) => void;
  /** A refused change of a kind, inside its row. */
  cardFor: (kind: VoiceReadOutKind) => RowCardSpec | null;
  /** The computer, so a dismissed warning stays dismissed for that computer only. */
  computerId: string;
}) {
  const styles = useSettingsStyles();
  const opened = VOICE_READ_OUT_KINDS.find((entry) => entry.kind === open);
  const unconfirmed = VOICE_READ_OUT_KINDS.flatMap((entry) => {
    const asked = writes[entry.kind]?.unclear ?? [];
    return asked.length > 0 ? [{ ...entry, asked: asked.map(voiceReadOutLevelLabel).join(' or ') }] : [];
  });
  const overtaken = VOICE_READ_OUT_KINDS.flatMap((entry) => {
    const { overtaken: applied, chosen } = writes[entry.kind] ?? {};
    return applied !== undefined && chosen !== undefined && applied === readOut.levels[entry.kind]
      ? [{ ...entry, applied: voiceReadOutLevelLabel(applied), chosen: voiceReadOutLevelLabel(chosen) }]
      : [];
  });
  /** The row's level, never presented as settled while a write of that row is unclear or overtook the user's. */
  const rowLevel = (kind: VoiceReadOutKind): string => {
    const level = voiceReadOutLevelLabel(readOut.levels[kind]);
    const pending = unconfirmed.find((entry) => entry.kind === kind);
    if (pending !== undefined) return `${level}, may still change to ${pending.asked}`;
    const applied = overtaken.find((entry) => entry.kind === kind);
    return applied !== undefined ? `${level}, applied after your change to ${applied.chosen}` : level;
  };
  return (
    <>
      <SectionHeader title="Read-out" />
      <View
        pointerEvents={locked ? 'none' : 'auto'}
        accessible={locked}
        accessibilityLabel={status ?? undefined}
        accessibilityState={{ disabled: locked, busy: waiting }}
        style={[local.controls, locked ? styles.rowDisabled : null]}
      >
        {/* A change the computer didn't confirm, or an earlier one it applied after the user's, is a warning in that
            kind's row (CDXC:Settings 2026-12-09 on `RowCard`); while the rows are locked, the row's level still says it. */}
        {VOICE_READ_OUT_KINDS.map((entry) => {
          const pending = unconfirmed.find((other) => other.kind === entry.kind);
          const applied = overtaken.find((other) => other.kind === entry.kind);
          return (
            <LinkRow
              key={entry.kind}
              title={entry.label}
              description={rowLevel(entry.kind)}
              onPress={() => onOpen(entry.kind)}
              card={[
                pending !== undefined
                  ? {
                      tone: 'warning',
                      title: 'Read-out change not confirmed',
                      detail: `${name} didn't confirm ${pending.label} › ${pending.asked}. It may still change to that later, even after another change, and the phone can't tell when or whether.`,
                      dismissKey: `voice-read-out-unconfirmed:${computerId}:${entry.kind}:${pending.asked}`,
                    }
                  : null,
                applied !== undefined
                  ? {
                      tone: 'warning',
                      title: 'An earlier change was applied',
                      detail: `${name} applied an earlier change after yours: ${applied.label} is ${applied.applied}, not ${applied.chosen}. Set it again if you want ${applied.chosen}.`,
                      dismissKey: `voice-read-out-overtaken:${computerId}:${entry.kind}:${applied.applied}:${applied.chosen}`,
                    }
                  : null,
                cardFor(entry.kind),
              ]}
            />
          );
        })}
      </View>
      <ActionSheet
        visible={opened !== undefined}
        title={opened?.label ?? ''}
        subtitle={opened !== undefined ? `How the voice agent on ${name} reads out ${opened.noun}.` : undefined}
        items={
          opened === undefined
            ? []
            : readOut.options[opened.kind].map((level) => {
                const selected = readOut.levels[opened.kind] === level;
                const detail = voiceReadOutLevelDetail(opened.kind, level);
                return {
                  key: level,
                  label: voiceReadOutLevelLabel(level),
                  ...(detail !== undefined ? { detail } : {}),
                  selected,
                  onPress: () => onChoose(opened.kind, level),
                };
              })
        }
        onClose={() => onOpen(null)}
      />
      <Caption>{VOICE_READ_OUT_NOTE}</Caption>
    </>
  );
}

/**
 * The voice agent's waiting music in calls on this phone (`voice/waitingMusic.ts`): the switch, its own volume and the
 * piece, each with a short preview. Saved on this phone, so it shows without a computer too.
 */
function WaitingMusicSection() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const settings = useWaitingMusicStore((state) => state.settings);
  const loaded = useWaitingMusicStore((state) => state.loaded);
  const previewing = useWaitingMusicStore((state) => state.previewing);
  const downloads = useWaitingMusicStore((state) => state.downloads);
  const supported = waitingMusicSupported();

  useEffect(() => {
    void loadWaitingMusic();
  }, []);
  // A preview stops when the page is left, covered by another page, or closed.
  useFocusEffect(useCallback(() => stopWaitingMusicPreview, []));

  return (
    <SettingsSection name="settings:voice:waiting-music">
      <SectionHeader title="Calls on this phone" />
      {!supported ? (
        <NoticeCard
          icon="download"
          title="Update the app for waiting music"
          detail="This phone's Ghostex app is too old to play waiting music in calls."
          // Only builds that update themselves have Settings › Updates (an App Store build updates from the store).
          action={
            SETTINGS_PAGE_ORDER.includes('updates')
              ? {
                  label: 'Check for app updates',
                  onPress: () => {
                    void useAppUpdateStore.getState().checkForUpdates();
                    navigation.navigate('SettingsPage', { page: 'updates' });
                  },
                }
              : null
          }
        />
      ) : !loaded ? null : (
        <>
          <ToggleRow
            label="Waiting music"
            detail="After the agent first speaks in a call, plays quietly if it thinks or runs a tool for 1.5 seconds. Fades out when the agent speaks or you talk."
            value={settings.enabled}
            onValueChange={(enabled) => void changeWaitingMusic({ enabled })}
          />
          {/* Shown while the music is off too: the volume and piece can be set, and previewed, before turning it on. */}
          <SettingsSlider
            label="Waiting music volume"
            minimumValue={WAITING_MUSIC_VOLUME_MIN}
            maximumValue={WAITING_MUSIC_VOLUME_MAX}
            // Stepless; 5 % is only how far a VoiceOver or TalkBack swipe moves it.
            step={5}
            continuous
            value={settings.volumePercent}
            valueLabel={`${Math.round(settings.volumePercent)}%`}
            onValueChange={(volumePercent) => void changeWaitingMusic({ volumePercent })}
          />
          <Caption>Its own volume, as a share of the call's: the agent's voice stays as it is.</Caption>
          {WAITING_MUSIC_PIECES.map((piece) => (
            <MusicPieceRow
              key={piece.id}
              piece={piece}
              selected={settings.piece === piece.id}
              previewing={previewing === piece.id}
              download={downloads[piece.id]}
            />
          ))}
          <Caption>
            Saved on this phone only. The music is from OpenGameArt, given to the public domain by its authors (CC0).
          </Caption>
        </>
      )}
    </SettingsSection>
  );
}

/**
 * One piece: a tap picks it; Preview plays a few seconds of it (Stop ends that early). A piece not built into the app
 * says on its second line how far its download is, or that it failed (`voice/waitingMusic.ts`, Q5945).
 */
function MusicPieceRow({
  piece,
  selected,
  previewing,
  download,
}: {
  piece: WaitingMusicPiece;
  selected: boolean;
  previewing: boolean;
  download: WaitingMusicDownloadState | undefined;
}) {
  const styles = useSettingsStyles();
  const detail =
    download?.kind === 'downloading'
      ? `Downloading, ${Math.round(download.fraction * 100)}%`
      : download?.kind === 'failed'
        ? 'Could not download. It tries again the next time it plays.'
        : piece.author;
  return (
    <SettingsSearchAnchor label={piece.title}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ selected }}
          accessibilityLabel={`${piece.title}, by ${piece.author}`}
          style={local.pieceChoice}
          onPress={() => void changeWaitingMusic({ piece: piece.id })}
        >
          <View style={styles.rowText}>
            <Text style={styles.cardLabel}>{piece.title}</Text>
            <Text style={styles.linkDescription}>{detail}</Text>
          </View>
          <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
            {selected && <View style={styles.radioInner} />}
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={previewing ? `Stop the preview of ${piece.title}` : `Preview ${piece.title}`}
          hitSlop={6}
          style={({ pressed }) => [styles.stepperButton, local.previewButton, pressed && styles.rowPressed]}
          onPress={() => (previewing ? stopWaitingMusicPreview() : void previewWaitingMusic(piece.id))}
        >
          <Text style={styles.segmentText}>{previewing ? 'Stop' : 'Preview'}</Text>
        </Pressable>
      </View>
    </SettingsSearchAnchor>
  );
}

/**
 * The phone's own settings: Dictate on this phone (`voice/phoneDictation.ts`) and the microphone.
 *
 * CDXC:Dictate 2026-12-03 DECISION: User (Q5444): "Build same one they have but not enabled unless user enables it";
 * the page the user answered (Q5832) put it here: a "Dictate on this phone" switch, off by default, in Settings › Voice
 * › This phone, saying it is faster but less accurate than the computer.
 */
function PhoneSection() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const onPhone = usePhoneDictationStore((state) => state.enabled);
  useEffect(() => {
    void loadPhoneDictation();
  }, []);
  const recognizer = phoneRecognizerAvailable();

  // Android says whether it is allowed without asking; an iPhone would ask, so it is not read there.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).then(setAllowed, () => setAllowed(null));
  }, []);

  // Read again when the app is back in front: the download's page is Android's own.
  const [missingLanguage, setMissingLanguage] = useState<string | null>(null);
  useEffect(() => {
    const read = () => void liveWordsMissingLanguage().then(setMissingLanguage);
    read();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    return () => subscription.remove();
  }, []);

  const phone = Platform.OS === 'ios' ? 'iPhone' : 'phone';
  const state = allowed === null ? '' : allowed ? 'Allowed. ' : 'Not allowed. ';
  return (
    <SettingsSection name="settings:voice:phone">
      <SectionHeader title="This phone" />
      {recognizer || onPhone ? (
        <ToggleRow
          label="Dictate on this phone"
          detail={`Faster but less accurate than Hex or Superwhisper on your computer.${phoneRecognizesOffline() ? ' Works offline.' : ''}`}
          value={onPhone}
          onValueChange={(enabled) => void setPhoneDictation(enabled)}
        />
      ) : null}
      {missingLanguage !== null && !onPhone ? (
        <LinkRow
          title="Show words while you talk"
          description={`This phone needs a language download first (${missingLanguage}). Your computer still writes the final text.`}
          onPress={() => void downloadLiveWordsLanguage()}
        />
      ) : null}
      <LinkRow
        title="Microphone"
        description={`${state}The ${phone}'s microphone, or a headset while one is connected.`}
        onPress={() => void Linking.openSettings().catch(() => undefined)}
      />
      <Caption>
        {onPhone
          ? 'This phone turns what you dictate into text. '
          : "The phone records and the chat's computer transcribes. "}
        Ghostex asks for the microphone the first time you dictate; allow or block it in the phone's settings.
      </Caption>
    </SettingsSection>
  );
}

/** A hand-built row, without its own card while a `RowWithCard` frame holds it. */
function FramedRow({ children }: { children: ReactNode }) {
  return <View style={useRowStyle()}>{children}</View>;
}

const local = StyleSheet.create({
  computer: { minHeight: 56, borderColor: GhostexPalette.ACCENT },
  // The voice agent's controls in one lockable group, spaced like the Settings list's own rows (`list` gap).
  controls: { gap: 8 },
  field: { flex: 1, minHeight: 32, paddingVertical: 4 },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  pieceChoice: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  previewButton: { width: 'auto', minWidth: 76, paddingHorizontal: 12 },
});
