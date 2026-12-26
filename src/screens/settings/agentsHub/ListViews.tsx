/**
 * Settings › Agents Hub's lists one level down: All skills, the folder files, one agent's built-in skills, and More
 * (hooks, subagents and commands, and agents' settings files). Built-in skills, subagents and the files agents keep for
 * themselves open read-only in the phone's file viewer; everything else opens in the Hub's editor.
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';

import { Glyph } from '../../../chat/native/cards/icons';
import ActionSheet, { type ActionSheetItem } from '../../../components/common/ActionSheet';
import { showToast } from '../../../components/common/appToast';
import { AgentsHubCopy } from '../../../copy/agentsHub';
import type { RootStackParamList } from '../../../navigation/types';
import { removeAgentsHubSkill, type HubSkill } from '../../../settings/agentsHub';
import { useAppearance } from '../../../theme/useAppearance';
import { SettingsSection } from '../SectionBoundary';
import { Caption, SectionHeader, SettingsGroup } from '../SettingsControls';
import {
  AgentLogo,
  agentNamed,
  copyPath,
  HubRow,
  joinNames,
  matchesSkill,
  orderedSkills,
  readersLine,
  readThisLine,
  SearchField,
  skillSubtitle,
  useHub,
  ViewTitle,
} from './parts';

type RowMenu = { title: string; subtitle?: string; items: ActionSheetItem[] };

function MenuSheet({ menu, onClose }: { menu: RowMenu | null; onClose: () => void }) {
  return (
    <ActionSheet
      visible={menu !== null}
      title={menu?.title ?? ''}
      {...(menu?.subtitle !== undefined ? { subtitle: menu.subtitle } : {})}
      items={(menu?.items ?? []).map((item) => ({
        ...item,
        onPress: () => {
          onClose();
          item.onPress();
        },
      }))}
      onClose={onClose}
    />
  );
}

function pathMenu(title: string, path: string): RowMenu {
  return {
    title,
    subtitle: path,
    items: [{ key: 'copy', label: AgentsHubCopy.copyPath, onPress: () => copyPath(path) }],
  };
}

/** Opens a file read-only in the phone's file viewer. */
function useViewer() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { machine } = useHub();
  return (path: string) => navigation.push('DocViewer', { machineId: machine.id, path });
}

function groupTitle(scope: HubSkill['scope']): string {
  if (scope === 'project') return AgentsHubCopy.thisProject;
  return scope === 'shared' ? AgentsHubCopy.groupShared : AgentsHubCopy.groupAgent;
}

export function AllSkillsView() {
  const { hub, machine, projectPath, open, reload } = useHub();
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const skills = orderedSkills(hub.skills).filter((skill) => matchesSkill(skill, query));
  const groups = (['project', 'shared', 'agent'] as const)
    .map((scope) => ({ scope, skills: skills.filter((skill) => skill.scope === scope) }))
    .filter((group) => group.skills.length > 0);
  const remove = async (skill: HubSkill) => {
    const answer = await removeAgentsHubSkill(machine, skill.name, projectPath);
    showToast(answer.kind === 'failed' ? answer.message : AgentsHubCopy.removed(skill.name), {
      error: answer.kind === 'failed',
    });
    reload();
  };
  return (
    <>
      <ViewTitle title={AgentsHubCopy.allSkillsTitle} />
      <SearchField value={query} onChange={setQuery} placeholder={AgentsHubCopy.searchSkills} />
      {groups.map((group) => (
        <SettingsSection key={group.scope} name={`settings:agentsHub:skills:${group.scope}`}>
          <SectionHeader title={`${groupTitle(group.scope)} · ${group.skills.length}`} />
          <SettingsGroup>
            {group.skills.map((skill) => (
              <HubRow
                key={skill.name}
                title={skill.name}
                description={skillSubtitle(skill, hub.agents)}
                chevron
                onPress={() => open({ kind: 'skill', name: skill.name })}
                onLongPress={() =>
                  setMenu({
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
                              onPress: () => void remove(skill),
                            },
                          ]),
                    ],
                  })
                }
              />
            ))}
          </SettingsGroup>
        </SettingsSection>
      ))}
      {skills.length === 0 ? <Caption>{AgentsHubCopy.noSkillsFound}</Caption> : null}
      <MenuSheet menu={menu} onClose={() => setMenu(null)} />
    </>
  );
}

export function FoldersView() {
  const { hub, projectName, open } = useHub();
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const folders = hub.instructions.folders;
  return (
    <>
      <ViewTitle title={AgentsHubCopy.folderFiles(folders.length)} detail={projectName} />
      <SettingsSection name="settings:agentsHub:folders">
        <SettingsGroup>
          {folders.map((file) => (
            <HubRow
              key={file.path}
              title={`${file.folder}/${file.name}`}
              description={`${AgentsHubCopy.onlyFolder(file.folder)} · ${readersLine(file.readers, hub.agents)}`}
              chevron
              onPress={() =>
                open({
                  kind: 'editor',
                  path: file.path,
                  title: `${file.folder}/${file.name}`,
                  strip: readThisLine(file.readers, hub.agents, file.folder),
                })
              }
              onLongPress={() => setMenu(pathMenu(file.name, file.path))}
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
      <MenuSheet menu={menu} onClose={() => setMenu(null)} />
    </>
  );
}

export function BuiltInView({ agentId }: { agentId: string }) {
  const { hub } = useHub();
  const view = useViewer();
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const entry = hub.builtIn.find((candidate) => candidate.agentId === agentId);
  const name = agentNamed(hub.agents, agentId);
  return (
    <>
      <ViewTitle title={name} detail={AgentsHubCopy.builtInDetail} />
      <SettingsSection name="settings:agentsHub:builtIn:list">
        <SettingsGroup>
          {(entry?.skills ?? []).map((skill) => (
            <HubRow
              key={`${skill.plugin ?? ''}:${skill.name}`}
              title={skill.name}
              description={skill.description || undefined}
              value={skill.plugin ?? undefined}
              chevron={skill.skillFile.length > 0}
              onPress={skill.skillFile.length > 0 ? () => view(skill.skillFile) : undefined}
              onLongPress={
                skill.skillFile.length > 0 ? () => setMenu(pathMenu(skill.name, skill.skillFile)) : undefined
              }
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
      <MenuSheet menu={menu} onClose={() => setMenu(null)} />
    </>
  );
}

export function MoreView() {
  const { hub, open } = useHub();
  const view = useViewer();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const [internalOpen, setInternalOpen] = useState(false);
  const appearance = useAppearance();
  const agents = hub.agents;
  const logo = (agentId: string) => <AgentLogo icon={agents.find((agent) => agent.id === agentId)?.icon ?? agentId} />;
  const fileName = (path: string) => path.split('/').pop() ?? path;
  const needing = hub.hooks.ghostex.filter((entry) => entry.state !== 'installed');
  const working = hub.hooks.ghostex.length - needing.length;
  const ownFiles = hub.settingsFiles.filter((file) => !file.internal);
  const internal = hub.settingsFiles.filter((file) => file.internal);

  return (
    <>
      <ViewTitle title={AgentsHubCopy.moreRow} />

      <SettingsSection name="settings:agentsHub:hooks">
        <SectionHeader title={AgentsHubCopy.hooks} help={AgentsHubCopy.hooksDetail} />
        {hub.hooks.yours.length > 0 || hub.hooks.ghostex.length > 0 ? (
          <SettingsGroup>
            {hub.hooks.yours.map((hook) => (
              <HubRow
                key={`${hook.agentId}:${hook.event}:${hook.command}:${hook.path}`}
                lead={logo(hook.agentId)}
                title={hook.event}
                description={`${agentNamed(agents, hook.agentId)} · ${hook.command}`}
                chevron
                onPress={() => open({ kind: 'editor', path: hook.path, title: fileName(hook.path), strip: null })}
                onLongPress={() => setMenu(pathMenu(hook.event, hook.path))}
              />
            ))}
            {hub.hooks.ghostex.length > 0 ? (
              <HubRow
                title={AgentsHubCopy.ghostexHooks}
                description={
                  needing.length > 0
                    ? AgentsHubCopy.ghostexHooksNeed(
                        joinNames(needing.map((entry) => agentNamed(agents, entry.agentId))),
                      )
                    : AgentsHubCopy.ghostexHooksWorking(working)
                }
              />
            ) : null}
          </SettingsGroup>
        ) : null}
        {hub.hooks.yours.length === 0 ? <Caption>{AgentsHubCopy.noHooks}</Caption> : null}
      </SettingsSection>

      <SettingsSection name="settings:agentsHub:commands">
        <SectionHeader title={AgentsHubCopy.subagents} />
        {hub.commands.length > 0 ? (
          <SettingsGroup>
            {hub.commands.map((command) => (
              <HubRow
                key={`${command.agentId}:${command.kind}:${command.name}:${command.path}`}
                lead={logo(command.agentId)}
                title={command.kind === 'command' ? `/${command.name}` : command.name}
                description={[
                  command.kind === 'subagent' ? AgentsHubCopy.subagent : AgentsHubCopy.command,
                  agentNamed(agents, command.agentId),
                  command.scope === 'project' ? AgentsHubCopy.thisProject : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                chevron
                onPress={() => view(command.path)}
                onLongPress={() => setMenu(pathMenu(command.name, command.path))}
              />
            ))}
          </SettingsGroup>
        ) : null}
        {hub.commands.length === 0 ? <Caption>{AgentsHubCopy.noSubagents}</Caption> : null}
      </SettingsSection>

      <SettingsSection name="settings:agentsHub:settingsFiles">
        <SectionHeader title={AgentsHubCopy.settingsFiles} help={AgentsHubCopy.settingsFilesDetail} />
        <SettingsGroup>
          {ownFiles.map((file) => (
            <HubRow
              key={file.path}
              lead={logo(file.agentId)}
              title={file.name}
              description={agentNamed(agents, file.agentId)}
              chevron
              onPress={() => open({ kind: 'editor', path: file.path, title: file.name, strip: null })}
              onLongPress={() => setMenu(pathMenu(file.name, file.path))}
            />
          ))}
          {internal.length > 0 ? (
            <HubRow
              title={AgentsHubCopy.internalFiles}
              description={AgentsHubCopy.internalFilesDetail(
                joinNames(
                  internal.map((file) => file.name),
                  2,
                ),
              )}
              trailing={
                <Glyph name={internalOpen ? 'chevron-up' : 'chevron-down'} size={18} color={appearance.mutedGlyph} />
              }
              onPress={() => setInternalOpen((was) => !was)}
            />
          ) : null}
          {internalOpen
            ? internal.map((file) => (
                <HubRow
                  key={file.path}
                  lead={logo(file.agentId)}
                  title={file.name}
                  description={agentNamed(agents, file.agentId)}
                  chevron
                  onPress={() => view(file.path)}
                  onLongPress={() => setMenu(pathMenu(file.name, file.path))}
                />
              ))
            : null}
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection name="settings:agentsHub:connectors">
        <HubRow
          title={AgentsHubCopy.appsAndMcp}
          description={AgentsHubCopy.appsAndMcpDetail}
          chevron
          onPress={() => navigation.navigate('SettingsPage', { page: 'connectors' })}
        />
      </SettingsSection>
      <MenuSheet menu={menu} onClose={() => setMenu(null)} />
    </>
  );
}
