import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { SessionGroupsCopy } from '../../copy';
import type { RootStackParamList } from '../../navigation/types';
import { useInventoryStore } from '../../inventory/store';
import { machineNameById, useMachinesStore } from '../../machines/store';
import { SIDEBAR_SURFACE_OPACITY_MAX, SIDEBAR_SURFACE_OPACITY_MIN, useSettingsStore } from '../../settings/store';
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
  SettingsGroup,
  SettingsScreenLayout,
  SettingsSlider,
  SettingToggle,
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
 * (settingsSync/sidebarOrganization.ts). How the list looks stays the phone's own (Themes, and On this phone here).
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
  const groupsOpacity = useSettingsStore((state) => state.settings.sidebarGroupsOpacityPercent);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const unified = organization.sidebarView === 'unified';
  const toggle = (key: keyof SidebarOrganization, label: string, help?: string, dependent?: boolean) => (
    <ToggleRow
      label={label}
      help={help}
      dependent={dependent}
      value={organization[key] === true}
      onValueChange={(next) => setSidebarSetting(key, next as never)}
    />
  );

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:sessions-list:sidebar">
        <SectionHeader title="Layout" />
        <FromPrimaryLine category="spaces" />
        <SettingsGroup>
          <SegmentedRow
            label="Sidebar"
            help={[
              'Project sidebar: each project with its sessions under it.',
              'Unified sidebar: every session in one list, with the ones that need you on top.',
            ]}
            options={VIEW_OPTIONS}
            value={organization.sidebarView}
            onChange={(next) => setSidebarSetting('sidebarView', next)}
          />
          <BoolChoiceRow
            label="Computers"
            help="One list shows every connected computer together. A tab each shows one computer at a time, with its own projects and Spaces."
            choices={[
              ['One list', false],
              ['A tab each', true],
            ]}
            value={organization.sidebarSeparateByMachine === true}
            onChange={(next) => setSidebarSetting('sidebarSeparateByMachine', next as never)}
          />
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
                help={[SessionGroupsCopy.switchDetail, SessionGroupsCopy.movingKept]}
                value={organization.groupSessionsByTags}
                onValueChange={(next) => setGroupSessionsByTags(next, selectedSummary)}
              />
              {toggle(
                'unifiedWorkingSection',
                'Moving section',
                'Sessions that are working fold into a Moving section at the bottom until they need you.',
              )}
              {toggle(
                'unifiedGroupByProject',
                'Group by project',
                "Every computer's sessions of one repository under one header.",
              )}
              {/* CDXC:Sidebar 2026-11-17 DECISION (packages/gx-core/src/unified_sidebar/build.rs `unified_session_cmp`):
                  Recent activity by default; synced with the computers. */}
              <SegmentedRow
                label="Session order"
                help="Recent activity, by title, or newest first. A to Z and Created keep a session in place when it works or finishes."
                options={SESSION_ORDER_OPTIONS}
                value={organization.unifiedSessionOrder}
                onChange={(next) => setSidebarSetting('unifiedSessionOrder', next)}
              />
              {/* CDXC:Sidebar 2026-12-10 DECISION in the desktop's native_sidebar/unified/cards.rs `one_line_cards`
                  (issue #1548): off by default; kept on this phone, like its card details. */}
              <ToggleRow
                label="One-line cards"
                help="Each session on one line: its agent icon, title and status. While it is off, cards also show the project and branch."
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
                <SegmentedRow
                  label="Session order"
                  help="Manual is the order you dragged them into on a computer. Recent moves a session up when it works; the other orders keep it in place."
                  options={PROJECT_SESSION_ORDER_OPTIONS}
                  value={orderOrganization.projectSessionOrder}
                  onChange={(next) => setSidebarSetting('projectSessionOrder', next)}
                />
              ) : null}
              <BoolChoiceRow
                label="Worktree sessions"
                help="In their repository: listed under the repository's project, with the worktree's branch on the row."
                choices={[
                  ['In their repository', true],
                  ['Own project', false],
                ]}
                value={organization.worktreeSessionsInProject === true}
                onChange={(next) => setSidebarSetting('worktreeSessionsInProject', next as never)}
              />
              {/* CDXC:RemoteMachines 2026-11-15 DECISION (packages/gx-core/src/sidebar_view/merged.rs): off by default;
                  the Unified list always leaves a computer that isn't connected out, and Separate by machine gives each its
                  own tab. */}
              {organization.sidebarSeparateByMachine
                ? null
                : toggle(
                    'sidebarHideDisconnectedMachines',
                    "Hide sessions and projects from computers that aren't connected",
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
            help="Manual is the order you arranged them in. The other puts the pinned session that last came back to you first."
            options={PINNED_ORDER_OPTIONS}
            value={organization.pinnedSessionOrder}
            onChange={(next) => setSidebarSetting('pinnedSessionOrder', next)}
          />
          {toggle(
            'enableSessionParking',
            'Enable session parking',
            'Deferred sessions move into a folded Parked section.',
          )}
        </SettingsGroup>
        {!unified &&
        !takesProjectSessionOrder(orderComputer?.summary ?? null) &&
        orderComputer !== null &&
        orderComputer.summary !== null ? (
          <Caption>
            Session order: update Ghostex on {machineNameById(orderComputer.machineId)} to change it from this phone.
          </Caption>
        ) : null}
      </SettingsSection>
      <SettingsSection name="settings:sessions-list:spaces">
        <SectionHeader title="Spaces" />
        <SettingsGroup>
          {toggle(
            'sidebarSpacesEnabled',
            'Spaces',
            'Group projects into Spaces and switch between them from the chips.',
          )}
          {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): both only matter with Spaces on
              (spaces/spaceFilter.ts), so they show only then. */}
          {organization.sidebarSpacesEnabled ? (
            <>
              {toggle(
                'sidebarActiveProjects',
                'Active projects',
                'A star before your Spaces lists the projects you are working on from every Space.',
                true,
              )}
              {toggle('chiefShowOnAllSpaces', 'Show Ghostex AI on all Spaces', undefined, true)}
            </>
          ) : null}
        </SettingsGroup>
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
            action={{
              label: 'Open Sync settings',
              onPress: () => navigation.navigate('SettingsPage', { page: 'sync' }),
            }}
          />
        ) : (
          <Caption>
            {syncing
              ? 'Synced with your computers.'
              : 'Kept on this phone. To sync these, turn on Sidebar organization in Settings › Sync on a computer.'}
          </Caption>
        )}
      </SettingsSection>
      {/* CDXC:Settings 2026-12-24 DECISION: User (phone Settings page 2), of "From Advanced to here, since they change how this list looks." */}
      <SettingsSection name="settings:sessions-list:looks">
        <SectionHeader title="On this phone" />
        <SettingsGroup>
          {/* CDXC:Coordinators 2026-11-15 DECISION (issue #618, Q3275): coordinators stand apart without bold; bold is opt-in. */}
          <SettingToggle settingKey="sessionsBoldCoordinatorTitle" label="Bold coordinator title" />
          <SettingsSlider
            label="Sidebar groups opacity"
            maximumValue={SIDEBAR_SURFACE_OPACITY_MAX}
            minimumValue={SIDEBAR_SURFACE_OPACITY_MIN}
            step={1}
            value={groupsOpacity}
            valueLabel={`${groupsOpacity}%`}
            onValueChange={(value) => setSetting('sidebarGroupsOpacityPercent', value)}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
