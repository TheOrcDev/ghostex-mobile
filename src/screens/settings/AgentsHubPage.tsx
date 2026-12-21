/**
 * Settings › Agents Hub: the skills and instructions every agent on the picked computer uses, for the picked project.
 * Home lists Needs attention, Instructions, Skills, Built into your agents and More; a skill, a file, Add skill and the
 * lists one level down open in place, with Back (and Android's back) returning to the view before. The reading and
 * changing is settings/agentsHub.ts; the views are in ./agentsHub/.
 *
 * CDXC:AgentLauncher 2026-12-21 DECISION:
 * User picked Q2129 "One library": the phone gets Settings › Agents Hub with the same home, skill page and editor as the
 * computer's Agents Hub, and the chat's "Manage skills" opens it (in place of the alert that pointed at a Settings row on
 * the computer). If a file changes on the computer while it is edited on the phone, both versions show before it saves.
 * SEE-ALSO: apps/desktop/src/app/window/agents_hub/ and server/src/agents_hub/ in the Ghostex repo.
 */

import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, View } from 'react-native';

import { showToast } from '../../components/common/appToast';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { AgentsHubCopy } from '../../copy/agentsHub';
import { isDemoMachine } from '../../demo/identity';
import { useInventoryStore } from '../../inventory/store';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import { isMachineEnabled, machineDisplayLabel, machineNameById, useMachinesStore } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import {
  pickAgentsHubComputer,
  pickAgentsHubProject,
  readAgentsHub,
  takeAgentsHubSkillToOpen,
  useAgentsHubTarget,
  type AgentsHub,
} from '../../settings/agentsHub';
import { useAppearance } from '../../theme/useAppearance';
import { AddSkillView, PreviewView, WriteView } from './agentsHub/AddSkillView';
import { EditorView } from './agentsHub/EditorView';
import { HomeView } from './agentsHub/HomeView';
import { AllSkillsView, BuiltInView, FoldersView, MoreView } from './agentsHub/ListViews';
import { agentNamed, BackRow, HubContext, type HubPageContext, type HubView } from './agentsHub/parts';
import { CompareView, SkillView } from './agentsHub/SkillView';
import { openAddComputer } from './openAddComputer';
import { SettingsSection } from './SectionBoundary';
import { Caption, NoticeCard, PickerRow, SettingsScreenLayout } from './SettingsControls';

const HOME: HubView = { kind: 'home' };

type Status = { kind: 'loading' } | { kind: 'ok' } | { kind: 'tooOld' } | { kind: 'failed'; message: string };

function folderName(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() ?? path;
}

/**
 * The projects the Project row offers on `machineId`: the computer's own projects (no worktrees, GBots, Autopilot or
 * the home folder), the one picked even when it isn't among them (a chat in a worktree), and No project first.
 */
function useProjectOptions(machineId: string | null, picked: string): { value: string; label: string }[] {
  const projects = useInventoryStore((state) =>
    machineId === null ? undefined : state.inventoriesByMachineId[machineId]?.summary?.projects,
  );
  return useMemo(() => {
    const options = [{ value: '', label: AgentsHubCopy.noProject }];
    const seen = new Set<string>(['']);
    for (const project of projects ?? []) {
      const path = project.path ?? '';
      if (path.length === 0 || seen.has(path)) continue;
      if (project.gbotsProject || project.autopilotSupervisorProject || project.isNoProject || project.isHome) continue;
      if (project.worktreeParentProjectId.length > 0 && path !== picked) continue;
      seen.add(path);
      options.push({ value: path, label: project.name || folderName(path) });
    }
    if (!seen.has(picked)) options.push({ value: picked, label: folderName(picked) });
    return options;
  }, [projects, picked]);
}

/** What the back row names: the view it returns to. */
function viewTitle(view: HubView, hub: AgentsHub | null): string {
  switch (view.kind) {
    case 'home':
      return AgentsHubCopy.back;
    case 'skills':
      return AgentsHubCopy.allSkillsTitle;
    case 'folders':
      return AgentsHubCopy.folderFiles(hub?.instructions.folders.length ?? 0);
    case 'builtIn':
      return agentNamed(hub?.agents ?? [], view.agentId);
    case 'more':
      return AgentsHubCopy.moreRow;
    case 'skill':
    case 'compare':
      return view.name;
    case 'editor':
      return view.title;
    case 'add':
    case 'preview':
      return AgentsHubCopy.addTitle;
    case 'write':
      return AgentsHubCopy.writeTitle;
  }
}

function ViewBody({ view }: { view: HubView }) {
  switch (view.kind) {
    case 'home':
      return <HomeView />;
    case 'skills':
      return <AllSkillsView />;
    case 'folders':
      return <FoldersView />;
    case 'builtIn':
      return <BuiltInView agentId={view.agentId} />;
    case 'more':
      return <MoreView />;
    case 'skill':
      return <SkillView key={view.name} name={view.name} />;
    case 'compare':
      return <CompareView name={view.name} agentId={view.agentId} />;
    case 'editor':
      return <EditorView key={view.path} path={view.path} title={view.title} strip={view.strip} />;
    case 'add':
      return <AddSkillView />;
    case 'preview':
      return <PreviewView source={view.source} />;
    case 'write':
      return <WriteView />;
  }
}

export default function AgentsHubPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const appearance = useAppearance();
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  const pickedId = useAgentsHubTarget((state) => state.pickedId);
  const pickedProjects = useAgentsHubTarget((state) => state.projects);
  const machines = useMemo(() => all.filter((entry) => isMachineEnabled(entry) && !isDemoMachine(entry)), [all]);
  const machine =
    machines.find((entry) => entry.id === pickedId) ??
    machines.find((entry) => entry.id === selectedId) ??
    machines[0] ??
    null;
  const picked = machine === null ? '' : (pickedProjects[machine.id] ?? '');
  const projectPath = picked.length > 0 ? picked : null;
  const projectOptions = useProjectOptions(machine?.id ?? null, picked);

  const [hub, setHub] = useState<AgentsHub | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [stack, setStack] = useState<HubView[]>([HOME]);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const hubRef = useRef<AgentsHub | null>(null);
  hubRef.current = hub;
  // The computer and project shown now, so a read of the ones picked before lands nowhere.
  const shownKey = `${machine?.id ?? ''}\n${picked}`;
  const shown = useRef(shownKey);
  shown.current = shownKey;

  useEffect(() => {
    setHub(null);
    setStatus({ kind: 'loading' });
    setStack([HOME]);
  }, [shownKey]);

  const read = useCallback(async () => {
    if (machine === null) return;
    const key = `${machine.id}\n${projectPath ?? ''}`;
    const answer = await readAgentsHub(machine, projectPath);
    if (shown.current !== key) return;
    if (answer.kind === 'ok') {
      setHub(answer.value);
      setStatus({ kind: 'ok' });
      const skill = takeAgentsHubSkillToOpen(machine.id);
      if (skill !== null) setStack([HOME, { kind: 'skill', name: skill }]);
    } else if (answer.kind === 'tooOld') {
      setHub(null);
      setStatus({ kind: 'tooOld' });
    } else if (hubRef.current !== null) {
      // A read after a change failed: the page keeps what it shows and says why once.
      showToast(answer.message, { error: true });
    } else {
      setStatus({ kind: 'failed', message: answer.message });
    }
  }, [machine, projectPath]);

  useFocusEffect(
    useCallback(() => {
      void read();
    }, [read]),
  );

  const go = useCallback((then: () => void) => {
    if (dirtyRef.current) setLeaving({ go: then });
    else then();
  }, []);

  const back = useCallback(() => go(() => setStack((was) => (was.length > 1 ? was.slice(0, -1) : was))), [go]);

  // Android's back closes the open view before it leaves the page.
  const depth = stack.length;
  useFocusEffect(
    useCallback(() => {
      if (depth <= 1) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        back();
        return true;
      });
      return () => subscription.remove();
    }, [depth, back]),
  );

  // Leaving Settings with unsaved changes in the editor asks first.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (!dirtyRef.current) return;
        event.preventDefault();
        setLeaving({ go: () => navigation.dispatch(event.data.action) });
      }),
    [navigation],
  );

  const context = useMemo<HubPageContext | null>(() => {
    if (machine === null || hub === null) return null;
    const label = projectOptions.find((option) => option.value === picked)?.label ?? null;
    return {
      machine,
      hub,
      projectPath,
      projectName: projectPath === null ? null : (hub.project?.name ?? label),
      open: (view, options) => setStack((was) => (options?.fromHome === true ? [HOME, view] : [...was, view])),
      back,
      home: () => setStack([HOME]),
      reload: () => void read(),
      setDirty,
    };
  }, [machine, hub, projectPath, projectOptions, picked, back, read]);

  if (machine === null) {
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title={AgentsHubCopy.noComputersTitle}
          detail={AgentsHubCopy.noComputers}
          action={{ label: AgentsHubCopy.addComputer, onPress: openAddComputer }}
        />
      </SettingsScreenLayout>
    );
  }

  const top = stack[stack.length - 1];
  const editing = top.kind === 'editor' ? top : null;
  return (
    // A new view starts at its top, not where the one before was scrolled to.
    <SettingsScreenLayout key={`${stack.length}:${top.kind}`}>
      {top.kind === 'home' ? (
        <SettingsSection name="settings:agentsHub:computer">
          <PickerRow
            label={AgentsHubCopy.computerLabel}
            options={machines.map((entry) => ({ value: entry.id, label: machineDisplayLabel(entry) }))}
            value={machine.id}
            onChange={pickAgentsHubComputer}
          />
          <PickerRow
            label={AgentsHubCopy.projectLabel}
            options={projectOptions}
            value={picked}
            onChange={(next) => pickAgentsHubProject(machine.id, next.length > 0 ? next : null)}
          />
        </SettingsSection>
      ) : (
        <BackRow label={viewTitle(stack[stack.length - 2] ?? HOME, hub)} onPress={back} />
      )}
      {status.kind === 'loading' && hub === null ? (
        <View style={styles.reading}>
          <ActivityIndicator color={appearance.muted} />
          <Caption>{AgentsHubCopy.reading(machineNameById(machine.id))}</Caption>
        </View>
      ) : null}
      {status.kind === 'tooOld' ? (
        <UpdateComputerCard
          machineId={machine.id}
          title={AgentsHubCopy.updateTitle}
          detail={AgentsHubCopy.updateDetail(machineNameById(machine.id))}
        />
      ) : null}
      {status.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title={AgentsHubCopy.readFailed}
          detail={status.message}
          action={{ label: AgentsHubCopy.tryAgain, onPress: () => void read() }}
        />
      ) : null}
      {context !== null ? (
        <HubContext.Provider value={context}>
          <ViewBody view={top} />
        </HubContext.Provider>
      ) : null}
      <ConfirmDialog
        visible={leaving !== null}
        title={AgentsHubCopy.leaveAsk}
        body={AgentsHubCopy.leaveDetail(editing?.title ?? '')}
        confirmLabel={AgentsHubCopy.leave}
        cancelLabel={AgentsHubCopy.keepEditing}
        destructive
        onConfirm={() => {
          const then = leaving?.go;
          setLeaving(null);
          dirtyRef.current = false;
          setDirty(false);
          then?.();
        }}
        onCancel={() => setLeaving(null)}
      />
    </SettingsScreenLayout>
  );
}

const styles = StyleSheet.create({
  reading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingVertical: 8 },
});
