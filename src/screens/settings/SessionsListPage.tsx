import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { SessionGroupsCopy } from '../../copy';
import type { RootStackParamList } from '../../navigation/types';
import { useInventoryStore } from '../../inventory/store';
import { machineNameById, useMachinesStore } from '../../machines/store';
import { useSettingsStore } from '../../settings/store';
import { setGroupSessionsByTags } from '../../settingsSync/groupingSwitch';
import { setSidebarSetting } from '../../settingsSync/settingsSync';
import {
  takesProjectSessionOrder,
  useSidebarOrganization,
  type SidebarOrganization,
} from '../../settingsSync/sidebarOrganization';
import { useSessionOrderComputer } from '../../settingsSync/sessionOrderComputer';
import { useSyncedEntriesStore } from '../../settingsSync/syncedEntries';
import { SettingsSection } from './SectionBoundary';
import {
  BoolChoiceRow,
  Caption,
  NoticeCard,
  SectionHeader,
  SegmentedRow,
  SettingsScreenLayout,
  ToggleRow,
} from './SettingsControls';
import { FromPrimaryLine } from './FromPrimaryLine';
import { SessionTagsSection } from './SessionTagsSection';
import { sessionTagsOnIn } from '../../sessions/sessionTagsSwitch';

const VIEW_OPTIONS: { value: SidebarOrganization['sidebarView']; label: string }[] = [
  { value: 'project', label: 'Project sidebar' },
  { value: 'unified', label: 'Unified sidebar' },
];

const PINNED_ORDER_OPTIONS: { value: SidebarOrganization['pinnedSessionOrder']; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'recent', label: 'Most recently updated' },
];

const SESSION_ORDER_OPTIONS: { value: SidebarOrganization['unifiedSessionOrder']; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'alphabetical', label: 'A to Z' },
  { value: 'created', label: 'Created' },
];

// Manual first: the computer's default since 2026-12-22 (gx-core sidebar_view/inputs.rs `ProjectSessionOrder`).
const PROJECT_SESSION_ORDER_OPTIONS: { value: SidebarOrganization['projectSessionOrder']; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'recent', label: 'Recent' },
  { value: 'alphabetical', label: 'A to Z' },
  { value: 'created', label: 'Created' },
];

/**
 * Settings › Sessions: the desktop's Sidebar organization settings, under the desktop's names and in its
 * sections (packages/settings-catalog general/sidebar.rs, layout.rs), synced with the computers
 * (settingsSync/sidebarOrganization.ts). How the list looks stays the phone's own (Theme, Advanced).
 */
export default function SessionsListPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const selectedMachineId = useMachinesStore((state) => state.selectedMachineId);
  const selectedSummary = useInventoryStore((state) =>
    selectedMachineId === null ? null : (state.inventoriesByMachineId[selectedMachineId]?.serverSummary ?? null),
  );
  // The main computer when one is picked, else the open one (settingsSync/sessionOrderComputer.ts).
  const orderComputer = useSessionOrderComputer(selectedMachineId);
  const organization = useSidebarOrganization(selectedSummary);
  // The Session order shown comes from the computer that decides whether it shows: the main one can be newer than
  // the open one, which then lists by recent activity.
  const orderOrganization = useSidebarOrganization(orderComputer?.summary ?? selectedSummary);
  const syncing = useSyncedEntriesStore((state) =>
    Object.values(state.categoriesByMachine).some((categories) => categories.includes('spaces')),
  );
  const carrying = useSettingsStore((state) => state.settings.settingsSyncThroughPhone);
  const oneLineCards = useSettingsStore((state) => state.settings.sessionsUnifiedOneLineCards);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const unified = organization.sidebarView === 'unified';
  const toggle = (key: keyof SidebarOrganization, label: string, detail?: string) => (
    <ToggleRow
      label={label}
      detail={detail}
      value={organization[key] === true}
      onValueChange={(next) => setSidebarSetting(key, next as never)}
    />
  );

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:sessions-list:sidebar">
        <SectionHeader title="Layout" />
        <FromPrimaryLine category="spaces" />
        <SegmentedRow
          label="Sidebar"
          options={VIEW_OPTIONS}
          value={organization.sidebarView}
          onChange={(next) => setSidebarSetting('sidebarView', next)}
        />
        <Caption>
          {unified
            ? 'Every session in one list, with the ones that need you on top.'
            : 'Each project with its sessions under it.'}{' '}
          Both show every connected computer together unless Computers is set to A tab each.
        </Caption>
        <BoolChoiceRow
          label="Computers"
          choices={[
            ['One list', false],
            ['A tab each', true],
          ]}
          value={organization.sidebarSeparateByMachine === true}
          onChange={(next) => setSidebarSetting('sidebarSeparateByMachine', next as never)}
        />
        <Caption>A tab each: one computer at a time, each with its own tab, project list and Spaces.</Caption>
        {organization.sidebarSeparateByMachine
          ? null
          : toggle(
              'sidebarMergeRepositoryCopies',
              'Merge copies of the same repository',
              'Two folders of one computer that are copies of one repository show as one project.',
            )}
        {unified ? (
          <>
            <ToggleRow
              label={SessionGroupsCopy.switchLabel}
              detail={SessionGroupsCopy.switchDetail}
              value={organization.groupSessionsByTags}
              onValueChange={(next) => setGroupSessionsByTags(next, selectedSummary)}
            />
            {toggle(
              'unifiedWorkingSection',
              'Moving section',
              'Sessions that are working fold into a Moving section at the bottom until they need you.',
            )}
            {organization.groupSessionsByTags ? <Caption>{SessionGroupsCopy.movingKept}</Caption> : null}
            {toggle(
              'unifiedGroupByProject',
              'Group by project',
              "Every computer's sessions of one repository under one header.",
            )}
            {/* CDXC:Sidebar 2026-11-17 DECISION (packages/gx-core/src/unified_sidebar/build.rs `unified_session_cmp`):
                Recent activity by default; synced with the computers. */}
            <SegmentedRow
              label="Session order"
              options={SESSION_ORDER_OPTIONS}
              value={organization.unifiedSessionOrder}
              onChange={(next) => setSidebarSetting('unifiedSessionOrder', next)}
            />
            <Caption>
              Session order: recent activity, alphabetical by title, or newest first. A to Z and Created keep a
              session in place when it works or finishes.
            </Caption>
            {/* CDXC:Sidebar 2026-12-10 DECISION in the desktop's native_sidebar/unified/cards.rs `one_line_cards`
                (issue #1548): off by default; kept on this phone, like its card details. */}
            <ToggleRow
              label="One-line cards"
              detail="Each session on one line: its agent icon, title and status. Off: cards also show the project and branch."
              value={oneLineCards}
              onValueChange={(next) => setSetting('sessionsUnifiedOneLineCards', next)}
            />
          </>
        ) : (
          <>
            {toggle(
              'sidebarHideProjectsWithoutSessions',
              'Hide projects without sessions',
              'A Show all projects row at the end brings them back.',
            )}
            {/* CDXC:Sidebar 2026-12-05 DECISION (settingsSync/sidebarOrganization.ts `takesProjectSessionOrder`):
                the same four orders as the computer, synced with it; a computer with an older Ghostex gets one line
                saying to update it instead. */}
            {takesProjectSessionOrder(orderComputer?.summary ?? null) ? (
              <>
                <SegmentedRow
                  label="Session order"
                  options={PROJECT_SESSION_ORDER_OPTIONS}
                  value={orderOrganization.projectSessionOrder}
                  onChange={(next) => setSidebarSetting('projectSessionOrder', next)}
                />
                <Caption>
                  Session order: recent activity, alphabetical by title, newest first, or the order you dragged them
                  into on a computer. A to Z, Created and Manual keep a session in place when it works or finishes.
                </Caption>
              </>
            ) : orderComputer !== null && orderComputer.summary !== null ? (
              <Caption>
                Session order: update Ghostex on {machineNameById(orderComputer.machineId)} to change it from this phone.
              </Caption>
            ) : null}
            <BoolChoiceRow
              label="Worktree sessions"
              choices={[
                ['In their repository', true],
                ['Own project', false],
              ]}
              value={organization.worktreeSessionsInProject === true}
              onChange={(next) => setSidebarSetting('worktreeSessionsInProject', next as never)}
            />
            <Caption>In their repository: listed under the repository's project, with the worktree's branch on the row.</Caption>
            {/* CDXC:RemoteMachines 2026-11-15 DECISION (packages/gx-core/src/sidebar_view/merged.rs): off by default;
                the Unified list always leaves a computer that isn't connected out, and Separate by machine gives each its
                own tab. */}
            {organization.sidebarSeparateByMachine
              ? null
              : toggle(
                  'sidebarHideDisconnectedMachines',
                  "Hide sessions and projects from computers that aren't connected",
                  'They come back when the computer reconnects.',
                )}
            {toggle(
              'groupWorkingSessions',
              'Group working sessions',
              'Working sessions move into a folded Working section under their project.',
            )}
          </>
        )}
        <SegmentedRow
          label="Pinned order"
          options={PINNED_ORDER_OPTIONS}
          value={organization.pinnedSessionOrder}
          onChange={(next) => setSidebarSetting('pinnedSessionOrder', next)}
        />
        <Caption>Pinned order: the order you arranged them in, or the one that came back to you last first.</Caption>
        {toggle('enableSessionParking', 'Enable session parking', 'Deferred sessions move into a folded Parked section.')}
      </SettingsSection>
      <SettingsSection name="settings:sessions-list:spaces">
        <SectionHeader title="Spaces" />
        {toggle('sidebarSpacesEnabled', 'Spaces', 'Group projects into Spaces and switch between them from the chips.')}
        {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): both only matter with Spaces on
            (spaces/spaceFilter.ts), so they show only then. */}
        {organization.sidebarSpacesEnabled ? (
          <>
            {toggle(
              'sidebarActiveProjects',
              'Active projects',
              'A star before your Spaces lists the projects you are working on from every Space.',
            )}
            {toggle('chiefShowOnAllSpaces', 'Show Ghostex AI on all Spaces', 'Ghostex AI stays at the top of every Space.')}
          </>
        ) : null}
      </SettingsSection>
      {/* Session Tags off on the computer (`sessions/sessionTagsSwitch.ts`): no Session Tags section. */}
      {sessionTagsOnIn(selectedSummary) ? (
        <SessionTagsSection
          items={organization.sidebarSessionTagListItems}
          summary={selectedSummary}
          grouping={unified && organization.groupSessionsByTags}
        />
      ) : null}
      <SettingsSection name="settings:sessions-list:sync">
        {!carrying ? (
          <NoticeCard
            icon="refresh"
            title="Carrying settings is off"
            detail="Carry settings between computers is off, so these stay as they are on this phone."
            action={{ label: 'Open Sync settings', onPress: () => navigation.navigate('SettingsPage', { page: 'sync' }) }}
          />
        ) : (
          <Caption>
            {syncing
              ? 'These follow Sidebar organization sync: a change here reaches your computers, and a change there shows here.'
              : 'None of your computers syncs Sidebar organization yet: changes here stay on this phone. Turn on Sidebar organization in Settings › Sync on a computer.'}
          </Caption>
        )}
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
