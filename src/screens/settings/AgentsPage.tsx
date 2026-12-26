/**
 * Settings › Agents: the agent new chats start with, the computer's accounts, what holds for every agent, and one row
 * per agent, whose page (AgentPage.tsx) has everything about it. All for the computer picked at the top.
 *
 * CDXC:AgentLauncher 2026-12-24 DECISION: User (phone Settings page 2) picked the rows the phone lacked: Default agent
 * ("Which agent a new chat starts with, on the Agents page"), Accounts ("A row that opens the Accounts page, which is
 * only behind Usage today") and Read aloud ("Turn it on for a computer from
 * the phone"). No project chats start in left the phone.
 * SEE-ALSO: packages/settings-catalog/src/default_agent.rs (what an unpicked Default agent does).
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import { agentAccent } from '../../chat/native/composer/agentColors';
import { AccountsCopy } from '../../copy';
import { machineDisplayLabel, machineName, type MachineRecord } from '../../machines/store';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import type { RootStackParamList } from '../../navigation/types';
import {
  agentOption,
  saveAgentSettings,
  useAgentSettings,
  type LoadedAgentSettings,
} from '../../settings/agentSettings';
import { NATIVE_MODE_AGENTS, type NativeModeFamily } from '../../settings/nativeModeAgents';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { useAppearance } from '../../theme/useAppearance';
import { VOICE_SUPPORTED } from '../../voice/conversation';
import { EveryAgentRows, saveErrorCard } from './AgentCompactionRows';
import { NoComputerCard } from './NoComputerCard';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SettingsGroup,
  SettingsScreenLayout,
  ToggleRow,
} from './SettingsControls';

/** The agents' logos, for a computer that can't list its agents. */
const LOGOS: Record<NativeModeFamily, string> = {
  claude: 'claude',
  codex: 'codex',
  antigravity: 'antigravity-cli',
  opencode: 'opencode',
  grok: 'grok-build',
  hermes: 'hermes-agent',
  pi: 'pi',
  omp: 'omp',
  muse: 'muse',
};

function AgentLogo({ icon }: { icon: string }) {
  const { light } = useAppearance();
  const Icon = AGENT_ICONS[icon];
  return Icon === undefined ? null : <Icon size={18} color={agentAccent(icon, light)} />;
}

/** What Agents and an agent's page show until the computer's settings are in. */
export function AgentSettingsState({
  machine,
  loaded,
  reload,
}: {
  machine: MachineRecord | null;
  loaded: LoadedAgentSettings;
  reload: () => void;
}) {
  if (machine === null) return <NoComputerCard detail="Agents run on your computer. Add one to change how." />;
  switch (loaded.kind) {
    case 'loading':
      return <Caption>Reading {machineDisplayLabel(machine)}'s settings…</Caption>;
    case 'outdated':
      return (
        <UpdateComputerCard
          machineId={machine.id}
          detail={`Ghostex on ${machineName(machine)} is too old to change its agents from the phone.`}
        />
      );
    case 'failed':
      return (
        <NoticeCard
          tone="error"
          title="Couldn't read the agents"
          detail={loaded.message}
          action={{ label: 'Try again', onPress: reload }}
        />
      );
    case 'values':
      return null;
  }
}

export default function AgentsPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { machine } = useSettingsComputer();
  const { loaded, saveError, reload } = useAgentSettings(machine);
  if (machine === null || loaded.kind !== 'values') {
    return (
      <SettingsScreenLayout>
        <AgentSettingsState machine={machine} loaded={loaded} reload={reload} />
      </SettingsScreenLayout>
    );
  }
  const { values } = loaded;
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:agents:start">
        <SettingsGroup>
          {values.agents.length > 0 && values.defaultAgentId !== null ? (
            <PickerRow
              label="Default agent"
              help="New chats start with this agent, in every project where you haven't picked another one."
              options={values.agents.map((agent) => ({ value: agent.agentId, label: agent.name }))}
              value={values.defaultAgentId}
              unset="Last one you picked"
              onChange={(next) =>
                void saveAgentSettings(machine, 'defaultAgentId', { defaultAgentId: next }, (before) => ({
                  ...before,
                  defaultAgentId: next,
                }))
              }
              card={saveErrorCard(saveError, 'defaultAgentId')}
            />
          ) : null}
          <LinkRow
            title={AccountsCopy.title}
            onPress={() => navigation.navigate('Accounts', { machineId: machine.id })}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection name="settings:agents:list">
        <SectionHeader title="Each agent" />
        <SettingsGroup>
          {NATIVE_MODE_AGENTS.map(({ family, label }) => {
            const agent = agentOption(values, family);
            return (
              <LinkRow
                key={family}
                title={label}
                icon={<AgentLogo icon={agent?.icon || LOGOS[family]} />}
                value={agent?.usualModel ?? undefined}
                onPress={() => navigation.navigate('SettingsPage', { page: `agent-${family}` })}
              />
            );
          })}
        </SettingsGroup>
      </SettingsSection>
      {values.compaction !== null ? (
        <SettingsSection name="settings:agents:every-agent">
          <SectionHeader title="For every agent" />
          <EveryAgentRows machine={machine} values={values.compaction} saveError={saveError} />
        </SettingsSection>
      ) : null}
      {VOICE_SUPPORTED && values.readAloud !== null ? (
        <SettingsSection name="settings:agents:read-aloud">
          <SettingsGroup>
            <ToggleRow
              label="Read aloud"
              help={[
                'Beta. Adds Read aloud to replies, and Auto-read to a chat\'s menu, on this computer and on the phones and browsers connected to it.',
                'Voice and Speed are in Settings › This phone › Chat while this is on.',
              ]}
              value={values.readAloud}
              onValueChange={(on) =>
                void saveAgentSettings(machine, 'readAloudHidden', { readAloudHidden: !on }, (before) => ({
                  ...before,
                  readAloud: on,
                }))
              }
              card={saveErrorCard(saveError, 'readAloudHidden')}
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}
    </SettingsScreenLayout>
  );
}
