/**
 * A skill's page in Settings › Agents Hub: When agents use it (one choice for every agent, or Varies), Who has it
 * (expected from the files on the computer, with Compare for an agent's own different copy), its Files, and Remove.
 * Compare shows both copies' SKILL.md and lets the person keep both or give the agent the shared copy.
 */

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import ActionSheet, { type ActionSheetItem } from '../../../components/common/ActionSheet';
import { showToast } from '../../../components/common/appToast';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import { AgentsHubCopy } from '../../../copy/agentsHub';
import {
  compareAgentsHubSkill,
  readAgentsHubSkill,
  removeAgentsHubSkill,
  setAgentsHubSkillMode,
  giveSharedAgentsHubSkill,
  type HubAnswer,
  type HubCompare,
  type HubSkillPage,
  type SkillCopy,
  type SkillMode,
} from '../../../settings/agentsHub';
import { useAppearance } from '../../../theme/useAppearance';
import { SettingsSection } from '../SectionBoundary';
import { Caption, ChoiceRow, NoticeCard, SectionHeader, SettingsGroup } from '../SettingsControls';
import {
  AgentLogo,
  agentNamed,
  copyPath,
  HubButton,
  HubRow,
  joinNames,
  modeLabel,
  TextBox,
  useHub,
  ViewTitle,
  whoHasIt,
} from './parts';

/** How many agents "Who has it" lists before "N more agents". */
const AGENTS_SHOWN = 4;

type Choice = Exclude<SkillMode, 'varies'>;

const VARIES_WORDS: Record<Choice, () => string> = {
  auto: () => AgentsHubCopy.variesUse,
  typed: () => AgentsHubCopy.variesTyped,
  off: () => AgentsHubCopy.variesOff,
};

/** "Claude only when you type it, the others use it when it fits." */
function variesLine(copies: readonly SkillCopy[], names: (id: string) => string): string {
  const groups = (['auto', 'typed', 'off'] as const)
    .map((mode) => ({
      mode,
      ids: [...new Set(copies.filter((copy) => copy.mode === mode).map((copy) => copy.agentId))],
    }))
    .filter((group) => group.ids.length > 0)
    .sort((a, b) => a.ids.length - b.ids.length);
  if (groups.length < 2) return '';
  const most = groups[groups.length - 1];
  const rest = groups
    .slice(0, -1)
    .map((group) => `${joinNames(group.ids.map(names))} ${VARIES_WORDS[group.mode]()}`)
    .join(', ');
  return `${rest}, ${AgentsHubCopy.variesOthers(VARIES_WORDS[most.mode]())}`;
}

function copyLabel(copy: SkillCopy, names: (id: string) => string, varies: boolean): string {
  const where =
    copy.copy === 'shared'
      ? AgentsHubCopy.copyShared
      : copy.copy === 'project'
        ? AgentsHubCopy.copyProject
        : copy.folderOf !== null
          ? AgentsHubCopy.copyOf(names(copy.folderOf))
          : copy.differs
            ? AgentsHubCopy.copyOwnDifferent
            : AgentsHubCopy.copyOwn;
  return varies ? `${where} · ${modeLabel(copy.mode)}` : where;
}

export function SkillView({ name }: { name: string }) {
  const { hub, machine, projectPath, open, home, reload } = useHub();
  const appearance = useAppearance();
  const [page, setPage] = useState<HubAnswer<HubSkillPage> | null>(null);
  const [saving, setSaving] = useState<Choice | null>(null);
  const [notReached, setNotReached] = useState<string[]>([]);
  const [allAgents, setAllAgents] = useState(false);
  const [menu, setMenu] = useState<{ title: string; subtitle?: string; items: ActionSheetItem[] } | null>(null);
  const [removeAsk, setRemoveAsk] = useState(false);
  const [removing, setRemoving] = useState(false);
  const names = (id: string) => agentNamed(hub.agents, id);

  const read = useCallback(async () => {
    const answer = await readAgentsHubSkill(machine, name, projectPath);
    setPage(answer);
  }, [machine, name, projectPath]);

  useEffect(() => {
    void read();
  }, [read]);

  const choose = async (next: Choice, agentId: string | null = null) => {
    if (saving !== null) return;
    setSaving(next);
    const answer = await setAgentsHubSkillMode(machine, name, next, agentId, projectPath);
    setSaving(null);
    if (answer.kind !== 'ok') {
      showToast(answer.kind === 'failed' ? answer.message : AgentsHubCopy.readFailed, { error: true });
      return;
    }
    setNotReached(next === 'off' ? answer.value.notReached : []);
    await read();
    reload();
  };

  const remove = async () => {
    setRemoveAsk(false);
    setRemoving(true);
    const answer = await removeAgentsHubSkill(machine, name, projectPath);
    setRemoving(false);
    if (answer.kind !== 'ok') {
      showToast(answer.kind === 'failed' ? answer.message : AgentsHubCopy.readFailed, { error: true });
      return;
    }
    showToast(AgentsHubCopy.removed(name));
    reload();
    home();
  };

  if (page === null) return <ActivityIndicator color={appearance.muted} style={{ marginTop: 16 }} />;
  if (page.kind !== 'ok') {
    return (
      <NoticeCard
        tone="error"
        title={AgentsHubCopy.skillMissing}
        detail={page.kind === 'failed' ? page.message : null}
        action={{ label: AgentsHubCopy.tryAgain, onPress: () => void read() }}
      />
    );
  }

  const { skill, files, cannotTurnOff } = page.value;
  const varies = skill.mode === 'varies';
  // A copy that differs comes first, so its Compare never hides behind the "more agents" fold.
  const copies = [...skill.agents.filter((copy) => copy.differs), ...skill.agents.filter((copy) => !copy.differs)];
  const shownCopies = allAgents || copies.length <= AGENTS_SHOWN + 1 ? copies : copies.slice(0, AGENTS_SHOWN);
  // Off reaches only agents with their own switch; the rest keep the skill. Said once: after Off, or while it is off.
  const keepIt =
    notReached.length > 0
      ? notReached
      : skill.mode === 'off'
        ? cannotTurnOff.filter((id) => copies.some((copy) => copy.agentId === id)).map(names)
        : [];
  const agentMenu = (copy: SkillCopy) => {
    const agent = hub.agents.find((candidate) => candidate.id === copy.agentId);
    const own: ActionSheetItem[] =
      agent?.canTurnOff === true
        ? (['auto', 'typed', 'off'] as const).map((mode) => ({
            key: mode,
            label:
              mode === 'auto'
                ? AgentsHubCopy.whenFits
                : mode === 'typed'
                  ? AgentsHubCopy.whenTyped(name)
                  : AgentsHubCopy.whenOff,
            selected: copy.mode === mode,
            onPress: () => void choose(mode, copy.agentId),
          }))
        : [];
    setMenu({
      title: agent?.canTurnOff === true ? AgentsHubCopy.agentMode(names(copy.agentId)) : names(copy.agentId),
      subtitle: copy.skillFile,
      items: [...own, { key: 'copy', label: AgentsHubCopy.copyPath, onPress: () => copyPath(copy.skillFile) }],
    });
  };

  return (
    <>
      <ViewTitle
        title={skill.name}
        detail={skill.description}
        detailLines={3}
        note={skill.ghostex ? AgentsHubCopy.ghostexSkill : null}
      />

      <SettingsSection name="settings:agentsHub:skill:mode">
        <SectionHeader title={AgentsHubCopy.whenUsed} />
        <SettingsGroup>
          {(['auto', 'typed', 'off'] as const).map((mode) => (
            <ChoiceRow
              key={mode}
              label={
                mode === 'auto'
                  ? AgentsHubCopy.whenFits
                  : mode === 'typed'
                    ? AgentsHubCopy.whenTyped(skill.name)
                    : AgentsHubCopy.whenOff
              }
              selected={!varies && skill.mode === mode}
              onPress={() => {
                if (varies || skill.mode !== mode) void choose(mode);
              }}
            />
          ))}
        </SettingsGroup>
        {saving !== null ? <ActivityIndicator color={appearance.muted} /> : null}
        {varies ? <Caption>{AgentsHubCopy.varies(variesLine(copies, names))}</Caption> : null}
        {keepIt.length > 0 ? <Caption>{AgentsHubCopy.cantTurnOff(joinNames(keepIt))}</Caption> : null}
      </SettingsSection>

      <SettingsSection name="settings:agentsHub:skill:who">
        <SectionHeader title={AgentsHubCopy.whoHasIt} help={AgentsHubCopy.expected} />
        <SettingsGroup>
          {shownCopies.map((copy) => {
            const agent = hub.agents.find((candidate) => candidate.id === copy.agentId);
            return (
              <HubRow
                key={copy.agentId}
                lead={<AgentLogo icon={agent?.icon ?? copy.agentId} />}
                title={names(copy.agentId)}
                value={copyLabel(copy, names, varies)}
                trailing={
                  copy.differs ? (
                    <HubButton
                      label={AgentsHubCopy.compare}
                      compact
                      onPress={() => open({ kind: 'compare', name: skill.name, agentId: copy.agentId })}
                    />
                  ) : undefined
                }
                onLongPress={() => agentMenu(copy)}
              />
            );
          })}
          {shownCopies.length < copies.length ? (
            <HubRow
              title={AgentsHubCopy.moreAgents(copies.length - shownCopies.length)}
              description={joinNames(copies.slice(shownCopies.length).map((copy) => names(copy.agentId)))}
              chevron
              onPress={() => setAllAgents(true)}
            />
          ) : null}
        </SettingsGroup>
      </SettingsSection>

      {files.length > 0 ? (
        <SettingsSection name="settings:agentsHub:skill:files">
          <SectionHeader title={AgentsHubCopy.files} />
          <SettingsGroup>
            {files.map((file) => (
              <HubRow
                key={file.path}
                title={file.relative}
                chevron
                onPress={() =>
                  open({
                    kind: 'editor',
                    path: file.path,
                    title: `${skill.name}/${file.relative}`,
                    strip:
                      copies.length > 0
                        ? skillStrip(whoHasIt(skill, hub.agents, Number.POSITIVE_INFINITY), copies)
                        : null,
                  })
                }
                onLongPress={() =>
                  setMenu({
                    title: file.relative,
                    subtitle: file.path,
                    items: [{ key: 'copy', label: AgentsHubCopy.copyPath, onPress: () => copyPath(file.path) }],
                  })
                }
              />
            ))}
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      {skill.ghostex ? null : (
        <View style={{ marginTop: 14 }}>
          <HubButton label={AgentsHubCopy.removeSkill} destructive busy={removing} onPress={() => setRemoveAsk(true)} />
        </View>
      )}

      <ActionSheet
        visible={menu !== null}
        title={menu?.title ?? ''}
        {...(menu?.subtitle !== undefined ? { subtitle: menu.subtitle } : {})}
        items={(menu?.items ?? []).map((item) => ({
          ...item,
          onPress: () => {
            setMenu(null);
            item.onPress();
          },
        }))}
        onClose={() => setMenu(null)}
      />
      <ConfirmDialog
        visible={removeAsk}
        title={AgentsHubCopy.removeAsk(skill.name)}
        body={AgentsHubCopy.removeDetail}
        confirmLabel={AgentsHubCopy.remove}
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setRemoveAsk(false)}
      />
    </>
  );
}

function skillStrip(names: string, copies: readonly SkillCopy[]): string {
  const agents = new Set(copies.map((copy) => copy.agentId));
  return agents.size === 1 ? AgentsHubCopy.usesThisSkill(names) : AgentsHubCopy.useThisSkill(names);
}

export function CompareView({ name, agentId }: { name: string; agentId: string }) {
  const { hub, machine, projectPath, back, reload } = useHub();
  const appearance = useAppearance();
  const [compare, setCompare] = useState<HubAnswer<HubCompare> | null>(null);
  const [giving, setGiving] = useState(false);
  const agent = agentNamed(hub.agents, agentId);

  const read = useCallback(async () => {
    setCompare(await compareAgentsHubSkill(machine, name, agentId, projectPath));
  }, [machine, name, agentId, projectPath]);

  useEffect(() => {
    void read();
  }, [read]);

  const give = async () => {
    setGiving(true);
    const answer = await giveSharedAgentsHubSkill(machine, name, agentId, projectPath);
    setGiving(false);
    if (answer.kind !== 'ok') {
      showToast(answer.kind === 'failed' ? answer.message : AgentsHubCopy.readFailed, { error: true });
      return;
    }
    showToast(AgentsHubCopy.gaveShared(agent));
    reload();
    back();
  };

  return (
    <>
      <ViewTitle title={AgentsHubCopy.compareTitle(agent, name)} detail={AgentsHubCopy.compareDetail} />
      {compare === null ? <ActivityIndicator color={appearance.muted} /> : null}
      {compare !== null && compare.kind !== 'ok' ? (
        <NoticeCard
          tone="error"
          title={AgentsHubCopy.skillMissing}
          detail={compare.kind === 'failed' ? compare.message : null}
          action={{ label: AgentsHubCopy.tryAgain, onPress: () => void read() }}
        />
      ) : null}
      {compare?.kind === 'ok' ? (
        <>
          {compare.value.changedFiles.length > 0 ? (
            <Caption>{AgentsHubCopy.changedFiles(compare.value.changedFiles.join(', '))}</Caption>
          ) : null}
          <TextBox label={AgentsHubCopy.sharedCopy} text={compare.value.shared} maxHeight={280} />
          <TextBox label={AgentsHubCopy.agentCopy(agent)} text={compare.value.own} maxHeight={280} />
          <View style={{ gap: 8, marginTop: 8 }}>
            <HubButton label={AgentsHubCopy.giveShared(agent)} primary busy={giving} onPress={() => void give()} />
            <HubButton label={AgentsHubCopy.keepBoth} onPress={back} />
          </View>
        </>
      ) : null}
    </>
  );
}
