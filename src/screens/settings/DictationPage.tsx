/**
 * Settings › Dictation on the Computer list: how the computer picked at the top turns what you dictate into text, the
 * desktop's Settings › Dictation. The engine (Hex, Superwhisper, OpenAI or xAI), its model and the language live on
 * that computer (`voice/dictateSettings.ts`). What the phone does itself is PhoneDictationPage.tsx.
 *
 * CDXC:Dictate 2026-12-24 DECISION: see VoiceAgentPage.tsx (Dictation and Voice Agent are two pages, "as on the computer"). Each paired computer has its own engine, since its gxserver transcribes (Q1275, 2026-11-05).
 */


import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useRef } from 'react';

import { jobActive, runRowAction, useMachineToolsStore } from '../../machines/machineTools';
import { type MachineRecord } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import { useSettingsComputer } from '../../settings/settingsComputer';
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
import { PastRecordingsCopy } from '../../copy/pastRecordings';
import { changeDictate, chooseVoiceComputer, loadDictate, useDictateStore } from '../../voice/dictateSettings';
import { usePhoneDictationStore } from '../../voice/phoneDictation';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  type RowCards,
  type RowCardSpec,
  SettingsGroup,
  SettingsScreenLayout,
} from './SettingsControls';
import { NoComputerCard } from './NoComputerCard';
import { computerName } from './voiceComputer';
import { isDemoMachine } from '../../demo/identity';
import { DemoCopy } from '../../demo/copy';

export default function DictationPage() {
  const { machine } = useSettingsComputer(true);
  const loadedFor = useDictateStore((state) => state.loadedFor);
  const machineId = machine?.id ?? null;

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
        <NoComputerCard detail="Your computer turns what you dictate into text. Add one to choose how." />
      </SettingsScreenLayout>
    );
  }
  return (
    <SettingsScreenLayout>
      {isDemoMachine(machine) ? <Caption>{DemoCopy.voiceNote}</Caption> : null}
      {!isDemoMachine(machine) && loadedFor === machine.id ? <DictateSection machine={machine} /> : null}
    </SettingsScreenLayout>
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
      <SettingsSection name="settings:dictation">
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
    <SettingsSection name="settings:dictation">
      {onPhone ? <Caption>{phoneDictationNote(name, true)}</Caption> : null}
      <SettingsGroup>
        <PickerRow
          label="Dictate engine"
          help={[
            ...(lacking === null ? [engineCaption(overview, name)] : []),
            ...(onPhone ? [] : [phoneDictationNote(name)]),
          ]}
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
        {settings.engine === 'hex' ? (
          <HexBlock
            machine={machine}
            ready={lacking === null && !hexInstall.installing}
            card={changeCard('hexModel')}
          />
        ) : null}
        {/* Superwhisper dictates in the language set in Superwhisper on the computer. */}
        {languageShown ? (
          <LinkRow
            title="Language"
            value={languageLabel(overview.languages, settings.language)}
            onPress={() => navigation.navigate('SettingsPage', { page: 'dictateLanguage' })}
            card={changeCard('language')}
          />
        ) : null}
        <LinkRow
          title={PastRecordingsCopy.title}
          onPress={() => navigation.navigate('SettingsPage', { page: 'pastRecordings' })}
        />
      </SettingsGroup>
      {hexInstall.installing ? <Caption>{`Installing Hex on ${name}…`}</Caption> : null}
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
 * Hex on the picked computer (`hex` in its Dictate settings): the models Hex has ready to pick from, and Check again
 * while Hex is ready (when it isn't, Install Hex and Check again are the buttons of the engine row's card).
 */
function HexBlock({
  machine,
  ready,
  card,
}: {
  machine: MachineRecord;
  /** The engine can transcribe (no warning on the engine row) and Hex isn't being installed. */
  ready: boolean;
  /** A failed change of the Hex model, inside its row. */
  card: RowCards;
}) {
  const hex = useDictateStore((state) => state.overview?.hex);
  const hexModel = useDictateStore((state) => state.overview?.settings.hexModel ?? null);

  if (hex === undefined) return null;
  return (
    <>
      {hex.state === 'ready' ? (
        <PickerRow
          label="Hex model"
          dependent
          options={hex.models.map((model) => ({ value: model.id, label: model.name }))}
          value={hex.model ?? hexModel}
          onChange={(model) => void changeDictate(machine, { hexModel: model })}
          card={card}
        />
      ) : null}
      {ready ? <LinkRow title="Check Hex again" dependent onPress={() => void loadDictate(machine, true)} /> : null}
    </>
  );
}
