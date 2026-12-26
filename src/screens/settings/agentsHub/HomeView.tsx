/**
 * Settings › Agents Hub's Home: Needs attention, Instructions, Skills, Built into your agents and More, in the order
 * and words of the computer's Agents Hub. Each row opens its view in place; a long press on a row opens its menu.
 */

import { useState } from 'react';

import ActionSheet, { type ActionSheetItem } from '../../../components/common/ActionSheet';
import { showToast } from '../../../components/common/appToast';
import { AgentsHubCopy } from '../../../copy/agentsHub';
import {
  fixAgentsHubProblem,
  installAgentHooks,
  removeAgentsHubSkill,
  type HubAttention,
  type HubSkill,
} from '../../../settings/agentsHub';
import { useAppearance } from '../../../theme/useAppearance';
import { SettingsSection } from '../SectionBoundary';
import { Caption, LinkRow, NoticeCard, SectionHeader, SettingsGroup } from '../SettingsControls';
import {
  AgentLogo,
  agentNamed,
  copyPath,
  HubButton,
  HubRow,
  joinNames,
  matchesSkill,
  orderedSkills,
  readersLine,
  readThisLine,
  SearchField,
  skillSubtitle,
  useHub,
} from './parts';

/** How many skills Home lists before "All N skills". */
const HOME_SKILLS = 5;
/** How many names a row lists before "and N more". */
const NAMES_SHOWN = 3;

/** A row's long-press menu: what it is about, and its actions. */
type RowMenu = { title: string; subtitle?: string; items: ActionSheetItem[] };

export function HomeView() {
  const { hub: data, machine, projectPath, projectName, open, reload } = useHub();
  const appearance = useAppearance();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const [fixing, setFixing] = useState<HubAttention | null>(null);
  const agents = data.agents;
  const place = projectName ?? '';

  const run = async (key: string, work: () => Promise<{ kind: string; message?: string }>, done?: string) => {
    if (busy !== null) return;
    setBusy(key);
    const answer = await work();
    setBusy(null);
    if (answer.kind === 'failed') showToast(answer.message ?? '', { error: true });
    else if (done !== undefined) showToast(done);
    reload();
  };

  const act = (item: HubAttention) => {
    const action = item.action ?? '';
    if (item.kind === 'hooksMissing' || item.kind === 'hooksOutdated' || /hooks/i.test(action)) {
      if (item.agentId !== null) void run(item.id, () => installAgentHooks(machine, item.agentId ?? ''));
      return;
    }
    if (action === 'addClaudeImport') {
      setFixing(item);
      return;
    }
    if (action === 'fixBrokenLinks') {
      void run(item.id, async () => {
        const answer = await fixAgentsHubProblem(machine, 'fixBrokenLinks', null, projectPath);
        if (answer.kind === 'ok') showToast(AgentsHubCopy.linksRemoved(answer.value.removed));
        return answer;
      });
    }
  };

  const fixItems = (item: HubAttention): ActionSheetItem[] => [
    {
      key: 'readBoth',
      label: AgentsHubCopy.readBoth,
      detail: AgentsHubCopy.readBothDetail,
      onPress: () => {
        setFixing(null);
        void run(item.id, () => fixAgentsHubProblem(machine, 'addClaudeImport', null, projectPath));
      },
    },
    {
      key: 'keepSeparate',
      label: AgentsHubCopy.keepSeparate,
      detail: AgentsHubCopy.keepSeparateDetail,
      onPress: () => {
        setFixing(null);
        void run(item.id, () => fixAgentsHubProblem(machine, 'keepSeparate', item.id, projectPath));
      },
    },
  ];

  const createRules = () =>
    void run('everyProject', async () => {
      const answer = await fixAgentsHubProblem(machine, 'createEveryProjectRules', null, projectPath);
      if (answer.kind !== 'ok') return answer;
      if (answer.value.failed.length > 0)
        showToast(AgentsHubCopy.createFailed(joinNames(answer.value.failed)), { error: true });
      const every = data.instructions.everyProject;
      const path = answer.value.path || every?.path || '';
      if (path.length > 0) {
        open({
          kind: 'editor',
          path,
          title: AgentsHubCopy.everyProject,
          strip: readThisLine(every?.readers ?? [], agents, AgentsHubCopy.everyProjectPlace),
        });
      }
      return answer;
    });

  const skillMenu = (skill: HubSkill): RowMenu => ({
    title: skill.name,
    subtitle: skill.skillFile,
    items: [
      { key: 'copy', label: AgentsHubCopy.copyPath, onPress: () => copyPath(skill.skillFile) },
      ...(skill.ghostex
        ? []
        : [
            {
              key: 'remove',
              label: AgentsHubCopy.remove,
              detail: AgentsHubCopy.removeDetail,
              destructive: true,
              confirm: true,
              onPress: () =>
                void run(
                  `remove:${skill.name}`,
                  () => removeAgentsHubSkill(machine, skill.name, projectPath),
                  AgentsHubCopy.removed(skill.name),
                ),
            },
          ]),
    ],
  });

  const pathMenu = (title: string, path: string): RowMenu => ({
    title,
    subtitle: path,
    items: [{ key: 'copy', label: AgentsHubCopy.copyPath, onPress: () => copyPath(path) }],
  });

  const skills = orderedSkills(data.skills);
  const searching = query.trim().length > 0;
  const shown = searching ? skills.filter((skill) => matchesSkill(skill, query)) : skills.slice(0, HOME_SKILLS);
  const every = data.instructions.everyProject;
  const folders = data.instructions.folders;

  return (
    <>
      <SettingsSection name="settings:agentsHub:add">
        <SettingsGroup>
          <LinkRow
            title={AgentsHubCopy.addSkill}
            description={AgentsHubCopy.addSkillDetail}
            onPress={() => open({ kind: 'add' })}
          />
        </SettingsGroup>
      </SettingsSection>

      {data.attention.length > 0 ? (
        <SettingsSection name="settings:agentsHub:attention">
          <SectionHeader title={AgentsHubCopy.needsAttention} />
          <SettingsGroup>
            {data.attention.map((item) => (
              <NoticeCard
                key={item.id}
                icon="alert-triangle"
                iconColor={appearance.attention}
                title={item.title}
                detail={item.detail}
                action={
                  item.actionLabel !== null && item.action !== null
                    ? { label: item.actionLabel, onPress: () => act(item), busy: busy === item.id }
                    : null
                }
              />
            ))}
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      <SettingsSection name="settings:agentsHub:instructions">
        <SectionHeader title={AgentsHubCopy.instructions} />
        <SettingsGroup>
          {data.instructions.project.map((file) => (
            <HubRow
              key={file.path}
              title={file.name}
              description={[place, readersLine(file.readers, agents)].filter(Boolean).join(' · ')}
              chevron
              onPress={() =>
                open({
                  kind: 'editor',
                  path: file.path,
                  title: file.name,
                  strip: readThisLine(file.readers, agents, place),
                })
              }
              onLongPress={() => setMenu(pathMenu(file.name, file.path))}
            />
          ))}
          {folders.length > 0 ? (
            <HubRow
              title={AgentsHubCopy.folderFiles(folders.length)}
              description={AgentsHubCopy.folderFilesDetail(
                joinNames(
                  folders.map((file) => file.folder),
                  NAMES_SHOWN,
                ),
              )}
              chevron
              onPress={() => open({ kind: 'folders' })}
            />
          ) : null}
          {every !== null && every.exists ? (
            <HubRow
              title={AgentsHubCopy.everyProject}
              description={
                every.notReading.length > 0
                  ? AgentsHubCopy.everyProjectNotReading(
                      joinNames(every.notReading.map((id) => agentNamed(agents, id))),
                    )
                  : readersLine(every.readers, agents)
              }
              chevron
              onPress={() =>
                open({
                  kind: 'editor',
                  path: every.path,
                  title: AgentsHubCopy.everyProject,
                  strip: readThisLine(every.readers, agents, AgentsHubCopy.everyProjectPlace),
                })
              }
              onLongPress={() => setMenu(pathMenu(AgentsHubCopy.everyProject, every.path))}
            />
          ) : every !== null ? (
            <HubRow
              title={AgentsHubCopy.everyProject}
              description={AgentsHubCopy.everyProjectMissing}
              trailing={
                <HubButton label={AgentsHubCopy.create} compact busy={busy === 'everyProject'} onPress={createRules} />
              }
            />
          ) : null}
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection name="settings:agentsHub:skills">
        <SectionHeader title={AgentsHubCopy.skills(skills.length)} />
        {skills.length > HOME_SKILLS ? (
          <SearchField value={query} onChange={setQuery} placeholder={AgentsHubCopy.searchSkills} />
        ) : null}
        {shown.length > 0 || (!searching && skills.length > HOME_SKILLS) ? (
          <SettingsGroup>
            {shown.map((skill) => (
              <HubRow
                key={`${skill.scope}:${skill.name}`}
                title={skill.name}
                description={skillSubtitle(skill, agents)}
                chevron
                onPress={() => open({ kind: 'skill', name: skill.name })}
                onLongPress={() => setMenu(skillMenu(skill))}
              />
            ))}
            {!searching && skills.length > HOME_SKILLS ? (
              <HubRow title={AgentsHubCopy.allSkills(skills.length)} chevron onPress={() => open({ kind: 'skills' })} />
            ) : null}
          </SettingsGroup>
        ) : null}
        {searching && shown.length === 0 ? <Caption>{AgentsHubCopy.noSkillsFound}</Caption> : null}
        {skills.length === 0 ? <Caption>{AgentsHubCopy.noSkills}</Caption> : null}
      </SettingsSection>

      {data.builtIn.length > 0 ? (
        <SettingsSection name="settings:agentsHub:builtIn">
          <SectionHeader title={AgentsHubCopy.builtIn} />
          <SettingsGroup>
            {data.builtIn.map((entry) => {
              const agent = agents.find((candidate) => candidate.id === entry.agentId);
              return (
                <HubRow
                  key={entry.agentId}
                  lead={<AgentLogo icon={agent?.icon ?? entry.agentId} />}
                  title={agentNamed(agents, entry.agentId)}
                  description={joinNames(
                    entry.skills.map((skill) => skill.name),
                    NAMES_SHOWN,
                  )}
                  chevron
                  onPress={() => open({ kind: 'builtIn', agentId: entry.agentId })}
                />
              );
            })}
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      <SettingsSection name="settings:agentsHub:more">
        <SectionHeader title={AgentsHubCopy.more} />
        <SettingsGroup>
          <HubRow title={AgentsHubCopy.moreRow} chevron onPress={() => open({ kind: 'more' })} />
        </SettingsGroup>
      </SettingsSection>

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
      <ActionSheet
        visible={fixing !== null}
        title={fixing?.title ?? AgentsHubCopy.fixTitle}
        subtitle={AgentsHubCopy.fixDetail}
        items={fixing === null ? [] : fixItems(fixing)}
        onClose={() => setFixing(null)}
      />
    </>
  );
}
