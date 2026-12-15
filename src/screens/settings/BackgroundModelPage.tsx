/**
 * Settings › Background model: inspects and changes a connected computer's Background model
 * (formerly Quick tasks model / Title Generation Agent) over `/api/titleAgentMenu` (`status`,
 * `menu`, `pick`, `test`) and saves settings via `dispatchRendererCommand` (`updateSettingsPatch`).
 *
 * Pure JS/TS OTA screen (no native changes). Older computers whose gxserver predates `op: "status"`
 * show an update notice cleanly instead of breaking.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openAgentClisScreen } from '../../agents/missingAgent';
import { Glyph } from '../../chat/native/composer/icons';
import type { JsonRecord } from '../../chat/native/composer/json';
import { ModelMenuSheet } from '../../chat/native/composer/ModelMenuSheet';
import { useTranscriptTheme } from '../../chat/native/transcript/theme';
import type { UserAction } from '../../chat/rust/actions';
import { chatMachineLink, unreachableMessage } from '../../chat/rust/machine-link';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { favorites, PickRow, toggleFavorite, type SupervisorLabel } from './AutopilotSupervisorRows';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SettingsScreenLayout,
  ToggleRow,
} from './SettingsControls';

const CALL_TIMEOUT_MS = 15_000;
const TEST_TIMEOUT_MS = 32_000;

type ActivitySnapshot = {
  runsToday?: number;
  errorsToday?: number;
  lastError?: string | null;
  lastErrorJob?: string | null;
};

type FallbackInfo = {
  message?: string;
};

type LabelPayload = {
  agent?: string;
  agentName?: string;
  icon?: string;
  model?: string;
  effort?: string | null;
  label?: string;
  warning?: string;
  resolvedAgent?: string;
};

type StatusPayload = {
  agent: string;
  model: string;
  effort: string;
  customCommand?: string;
  off?: boolean;
  custom?: boolean;
  auto?: boolean;
  label?: LabelPayload;
  fallback?: FallbackInfo | null;
  activity?: ActivitySnapshot | null;
  jobs?: {
    autoNameSessions?: boolean;
    nameBoardItems?: boolean;
    gbotMemory?: boolean;
    commitMessages?: boolean;
  };
};

type TestOutcome =
  | { ok: true; durationMs: number; agentLabel: string; fallbackUsed: boolean }
  | { ok: false; error: string };

type MenuView = { tab: string | null; query: string; legacyOpen: boolean };

function formatActivityLine(activity?: ActivitySnapshot | null): string | null {
  if (!activity) return null;
  const runs = typeof activity.runsToday === 'number' ? activity.runsToday : 0;
  const lastError = typeof activity.lastError === 'string' && activity.lastError.trim() !== '' ? activity.lastError.trim() : null;
  const lastErrorJob =
    typeof activity.lastErrorJob === 'string' && activity.lastErrorJob.trim() !== '' ? activity.lastErrorJob.trim() : null;
  if (runs === 0 && lastError === null) return 'No runs yet today';
  const runWord = runs === 1 ? 'run' : 'runs';
  if (lastError !== null) {
    return lastErrorJob !== null
      ? `${runs} ${runWord} today · Last error (${lastErrorJob}): ${lastError}`
      : `${runs} ${runWord} today · Last error: ${lastError}`;
  }
  return `${runs} ${runWord} today · No errors`;
}

async function saveSettingsPatch(machine: MachineRecord, patch: Record<string, unknown>): Promise<string | null> {
  try {
    const answer = await chatMachineLink(machine).rpc(
      'dispatchRendererCommand',
      {
        action: 'updateSettingsPatch',
        payload: { patch, source: 'mobile:backgroundModel' },
      },
      CALL_TIMEOUT_MS,
    );
    return answer.error === null ? null : answer.error.message;
  } catch (error) {
    return error instanceof Error ? error.message : unreachableMessage(machineName(machine));
  }
}

function SheetTopRow({
  title,
  detail,
  selected,
  onPress,
}: {
  title: string;
  detail: string;
  selected: boolean;
  onPress: () => void;
}) {
  const P = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={`${title}: ${detail}`}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        local.topRow,
        { borderBottomColor: P.ink(0.08) },
        selected || pressed ? { backgroundColor: P.ink(selected ? 0.11 : 0.05) } : null,
      ]}
    >
      <View style={local.topRowText}>
        <Text style={[local.topRowTitle, { color: P.menuForeground }]}>{title}</Text>
        <Text style={[local.topRowDetail, { color: P.ink(0.64) }]}>{detail}</Text>
      </View>
      {selected ? <Glyph name="check" size={16} color={P.ink(0.64)} /> : null}
    </Pressable>
  );
}

export default function BackgroundModelPage() {
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  const machines = useMemo(() => all.filter(isMachineEnabled), [all]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const machine =
    machines.find((entry) => entry.id === pickedId) ??
    machines.find((entry) => entry.id === selectedId) ??
    machines[0] ??
    null;

  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [menu, setMenu] = useState<JsonRecord | null>(null);
  const [testing, setTesting] = useState(false);
  const [testOutcome, setTestOutcome] = useState<TestOutcome | null>(null);
  const view = useRef<MenuView>({ tab: null, query: '', legacyOpen: false });
  const generation = useRef(0);
  const reads = useRef(0);

  const callMenu = useCallback(
    async (params: Record<string, unknown>, timeoutMs = CALL_TIMEOUT_MS): Promise<unknown> => {
      if (machine === null) throw new Error('No computer connected.');
      const answer = await chatMachineLink(machine).rpc('titleAgentMenu', params, timeoutMs);
      if (answer.error !== null) throw new Error(answer.error.message);
      return answer.result;
    },
    [machine],
  );

  const loadStatus = useCallback(async () => {
    if (machine === null) return;
    const current = generation.current;
    try {
      const result = (await callMenu({ op: 'status' })) as StatusPayload | null;
      if (current !== generation.current) return;
      if (result && typeof result === 'object' && typeof result.agent === 'string') {
        setStatus(result);
        setError(null);
        setOutdated(false);
      }
    } catch (err) {
      if (current !== generation.current) return;
      const message = err instanceof Error ? err.message : unreachableMessage(machineName(machine));
      if (/unknown op|unknown|not a gxserver|no gxserver endpoint/i.test(message)) {
        setOutdated(true);
        setError(null);
      } else {
        setOutdated(false);
        setError(message);
      }
    }
  }, [machine, callMenu]);

  useEffect(() => {
    generation.current += 1;
    setStatus(null);
    setError(null);
    setOutdated(false);
    setTestOutcome(null);
    setSheetOpen(false);
    setMenu(null);
    void loadStatus();
  }, [machine?.id, loadStatus]);

  const readMenu = useCallback(async (): Promise<boolean> => {
    if (status === null) return false;
    const id = ++reads.current;
    try {
      const answer = (await callMenu({
        op: 'menu',
        agent: status.agent,
        model: status.model,
        effort: status.effort,
        tab: view.current.tab,
        query: view.current.query,
        legacyOpen: view.current.legacyOpen,
        favorites: await favorites(),
      })) as JsonRecord | null;
      if (id !== reads.current) return false;
      const next = answer?.menu;
      if (next === null || typeof next !== 'object') {
        setError('Ghostex has no model lineup yet.');
        return false;
      }
      setMenu(next as JsonRecord);
      return true;
    } catch (err) {
      if (id === reads.current) setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }, [callMenu, status]);

  const openPicker = async (): Promise<void> => {
    view.current = { tab: null, query: '', legacyOpen: false };
    if (await readMenu()) setSheetOpen(true);
  };

  const closePicker = useCallback(() => {
    setSheetOpen(false);
    setMenu(null);
    reads.current += 1;
  }, []);

  const pickModel = useCallback(
    async (change: Record<string, unknown>, closes: boolean): Promise<void> => {
      if (machine === null || status === null) return;
      if (closes) closePicker();
      try {
        const answer = (await callMenu({
          op: 'pick',
          agent: status.agent,
          model: status.model,
          effort: status.effort,
          tab: view.current.tab,
          query: view.current.query,
          legacyOpen: view.current.legacyOpen,
          favorites: await favorites(),
          ...change,
        })) as JsonRecord | null;
        const pick = answer?.pick as JsonRecord | undefined;
        if (pick && typeof pick.agent === 'string') {
          const nextAgent = pick.agent;
          const nextModel = typeof pick.model === 'string' ? pick.model : '';
          const nextEffort = typeof pick.effort === 'string' ? pick.effort : '';
          setTestOutcome(null);
          const saveErr = await saveSettingsPatch(machine, {
            sessionTitleGenerationAgent: nextAgent,
            sessionTitleGenerationModel: nextModel,
            sessionTitleGenerationEffort: nextEffort,
          });
          if (saveErr !== null) {
            setError(saveErr);
            return;
          }
          await loadStatus();
        }
        if (!closes) await readMenu();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [machine, status, closePicker, callMenu, loadStatus, readMenu],
  );

  const dispatch = useCallback(
    (action: UserAction): void => {
      if (machine === null) return;
      const record = action as unknown as JsonRecord & { type: string };
      switch (record.type) {
        case 'modelMenuView': {
          const next = { ...view.current };
          if ('tab' in record) next.tab = typeof record.tab === 'string' ? record.tab : null;
          if (typeof record.query === 'string') next.query = record.query;
          if (typeof record.legacyOpen === 'boolean') next.legacyOpen = record.legacyOpen;
          if (next.tab !== view.current.tab) next.legacyOpen = false;
          view.current = next;
          void readMenu();
          return;
        }
        case 'modelMenuPick':
          void pickModel(
            { key: record.key, ...(typeof record.effort === 'string' ? { effort: record.effort } : {}) },
            true,
          );
          return;
        case 'modelMenuTrait':
          void pickModel({ trait: { id: record.id, value: record.value } }, false);
          return;
        case 'modelMenuFavorite':
          if (typeof record.key === 'string') void toggleFavorite(record.key).then(() => readMenu());
          return;
        case 'openAgentSettings':
          closePicker();
          openAgentClisScreen(machine.id);
          return;
        default:
          return;
      }
    },
    [machine, readMenu, pickModel, closePicker],
  );

  const runTest = useCallback(async () => {
    if (machine === null || status === null || testing) return;
    setTesting(true);
    setTestOutcome(null);
    setError(null);
    try {
      const answer = (await callMenu(
        {
          op: 'test',
          agent: status.agent,
          model: status.model,
          effort: status.effort,
          customCommand: status.customCommand ?? '',
        },
        TEST_TIMEOUT_MS,
      )) as JsonRecord | null;
      if (answer?.ok === true) {
        setTestOutcome({
          ok: true,
          durationMs: typeof answer.durationMs === 'number' ? answer.durationMs : 0,
          agentLabel: typeof answer.agentLabel === 'string' ? answer.agentLabel : status.agent,
          fallbackUsed: answer.fallbackUsed === true,
        });
        await loadStatus();
      } else {
        setTestOutcome({
          ok: false,
          error: typeof answer?.error === 'string' ? answer.error : 'Test failed.',
        });
      }
    } catch (err) {
      setTestOutcome({ ok: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  }, [machine, status, testing, callMenu, loadStatus]);

  const toggleJob = useCallback(
    async (
      settingKey:
        | 'backgroundModelAutoNameSessions'
        | 'backgroundModelNameBoardItems'
        | 'backgroundModelGbotMemory'
        | 'backgroundModelCommitMessages',
      field: 'autoNameSessions' | 'nameBoardItems' | 'gbotMemory' | 'commitMessages',
      next: boolean,
    ) => {
      if (machine === null || status === null) return;
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              jobs: {
                ...(prev.jobs ?? {}),
                [field]: next,
              },
            }
          : prev,
      );
      const saveErr = await saveSettingsPatch(machine, { [settingKey]: next });
      if (saveErr !== null) {
        setError(saveErr);
        await loadStatus();
      }
    },
    [machine, status, loadStatus],
  );

  if (machine === null) {
    return (
      <SettingsScreenLayout>
        <Caption>Connect a computer first: the Background model runs on your computer.</Caption>
      </SettingsScreenLayout>
    );
  }

  const pickLabel: SupervisorLabel | null =
    status === null || status.auto
      ? null
      : {
          agent: status.agent,
          agentName: status.label?.agentName ?? status.agent,
          icon:
            status.off || status.custom
              ? ''
              : (status.label?.icon ?? status.label?.resolvedAgent ?? status.agent),
          model: status.label?.model ?? status.model,
          effort: status.label?.effort ?? (status.effort || null),
          label: status.label?.label ?? (status.off ? 'Off' : status.agent),
        };

  const activityLine = formatActivityLine(status?.activity);
  const testLine =
    testOutcome === null
      ? null
      : testOutcome.ok
        ? testOutcome.fallbackUsed
          ? `Working · ${(testOutcome.durationMs / 1000).toFixed(1)}s (via ${testOutcome.agentLabel})`
          : `Working · ${(testOutcome.durationMs / 1000).toFixed(1)}s`
        : `Test failed: ${testOutcome.error}`;

  return (
    <SettingsScreenLayout>
      {machines.length > 1 ? (
        <SettingsSection name="settings:backgroundModel:computer">
          <PickerRow
            label="Computer"
            options={machines.map((entry) => ({ value: entry.id, label: machineDisplayLabel(entry) }))}
            value={machine.id}
            onChange={setPickedId}
          />
        </SettingsSection>
      ) : null}

      {outdated ? (
        <NoticeCard
          title="Update Ghostex on this computer"
          detail="This computer's Ghostex predates the Background model settings page. Update it to inspect or change the Background model from your phone."
        />
      ) : null}

      {error !== null ? <NoticeCard tone="error" title="Couldn't load Background model" detail={error} /> : null}

      {status !== null ? (
        <>
          <SettingsSection name="settings:backgroundModel:model">
            <SectionHeader title="Model" />
            <PickRow
              title="Background model"
              description={
                status.off
                  ? 'Off: automatic naming, Generate name, Catch Me Up, board item names and GBot memory are paused.'
                  : 'Naming sessions & coordinators, Generate name, Git commit messages, Catch Me Up, board items & GBot memory.'
              }
              label={pickLabel}
              onPress={() => void openPicker()}
            />
            {status.fallback?.message && !status.off ? <Caption>{status.fallback.message}</Caption> : null}
            {status.label?.warning && !status.off ? <Caption>{status.label.warning}</Caption> : null}
            {activityLine !== null ? <Caption>{activityLine}</Caption> : null}

            <LinkRow
              title={testing ? 'Testing…' : 'Test model'}
              description={testLine ?? 'Send a quick 1-line check to confirm the Background model responds.'}
              onPress={() => {
                if (!status.off && !testing) void runTest();
              }}
            />
          </SettingsSection>

          <SettingsSection name="settings:backgroundModel:jobs">
            <SectionHeader title="What it runs" />
            <ToggleRow
              label="Auto-name sessions & coordinators"
              detail="Automatically name unnamed sessions and coordinators. On-demand Generate name still works while off."
              value={status.jobs?.autoNameSessions ?? true}
              onValueChange={(next) => void toggleJob('backgroundModelAutoNameSessions', 'autoNameSessions', next)}
            />
            <ToggleRow
              label="Name untitled board items"
              detail="Generate a short task title when you create a board or Beads item without one."
              value={status.jobs?.nameBoardItems ?? true}
              onValueChange={(next) => void toggleJob('backgroundModelNameBoardItems', 'nameBoardItems', next)}
            />
            <ToggleRow
              label="GBot memory reflection"
              detail="After a GBot finishes a turn and goes quiet, save up to three lasting notes."
              value={status.jobs?.gbotMemory ?? true}
              onValueChange={(next) => void toggleJob('backgroundModelGbotMemory', 'gbotMemory', next)}
            />
            <ToggleRow
              label="Git commit messages"
              detail="Write commit messages with the Background model. Off uses Default Prompt Agent instead."
              value={status.jobs?.commitMessages ?? true}
              onValueChange={(next) => void toggleJob('backgroundModelCommitMessages', 'commitMessages', next)}
            />
          </SettingsSection>

          <ModelMenuSheet
            menu={menu}
            visible={sheetOpen}
            ownProvider=""
            onClose={closePicker}
            dispatch={dispatch}
            applyLabel="Use this model"
            header={
              <View>
                <SheetTopRow
                  title="Automatic"
                  detail="Uses the first enabled & installed agent on each computer"
                  selected={status.auto === true}
                  onPress={() => void pickModel({ auto: true }, true)}
                />
                <SheetTopRow
                  title="Off"
                  detail="Stops automatic naming, Generate name, Catch Me Up, board item names & GBot memory"
                  selected={status.off === true}
                  onPress={() => void pickModel({ off: true }, true)}
                />
              </View>
            }
          />
        </>
      ) : null}
    </SettingsScreenLayout>
  );
}

const local = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 8,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topRowText: { flex: 1, gap: 2 },
  topRowTitle: { fontSize: 15, fontWeight: '600' },
  topRowDetail: { fontSize: 13 },
});
