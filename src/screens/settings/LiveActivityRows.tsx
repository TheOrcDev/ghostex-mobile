import { LiveActivityCopy } from '../../copy';
import { DemoCopy } from '../../demo/copy';
import { isDemoMachine } from '../../demo/identity';
import { useMachinesStore } from '../../machines/store';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import { useComputersNeedingUpdate } from '../../notifications/liveActivity';
import { LIVE_ACTIVITY_PUSH_SUPPORTED } from '../../notifications/liveActivityPushStore';
import { useSettingsStore } from '../../settings/store';
import LiveActivityPreview from './LiveActivityPreview';
import {
  Caption,
  type RowCardSpec,
  SectionHeader,
  SettingsGroup,
  SettingToggle,
} from './SettingsControls';

/**
 * Settings › Notifications › Live Activity (iPhone): one switch, on by default (`liveActivityEnabled`). Off ends a
 * running activity at once and starts none. While a computer with agents sends no start times or attention kind, the
 * switch's row says which computer needs an update.
 *
 * Under it while it is on, "Keep it updated while locked", off by default (`liveActivityLockedUpdates`): one computer
 * keeps the activity current through Ghostex's push relay while the phone is locked (`liveActivityPush.ts`).
 *
 * A second switch, on by default (`liveActivitySessionNames`): rows lead with the session's name instead of the
 * agent's. It stays while the Live Activity is off, because the Home Screen widgets follow it too.
 *
 * CDXC:Notifications 2026-12-24 DECISION: User (phone Settings page 2), of "A part of Notifications instead of its own page", and of Hide project names, "It is on Notifications and on Live Activity today. One switch for both."
 */
export function LiveActivityRows() {
  const enabled = useSettingsStore((state) => state.settings.liveActivityEnabled);
  const showSessionNames = useSettingsStore((state) => state.settings.liveActivitySessionNames);
  const hideProjectNames = useSettingsStore((state) => state.settings.hideProjectNames);
  const outdated = useComputersNeedingUpdate();
  const demoOn = useMachinesStore((state) => state.machines.some((machine) => isDemoMachine(machine)));
  return (
    <>
      <SectionHeader title={LiveActivityCopy.pageTitle} />
      {demoOn ? <Caption>{DemoCopy.liveActivityNote}</Caption> : null}
      <SettingsGroup>
        {/* A computer too old for the Live Activity is about this switch: its update card sits in the switch's row
            and folds into the yellow i once dismissed (CDXC:Settings 2026-12-09 on `RowCard`). */}
        <SettingToggle
          settingKey="liveActivityEnabled"
          label={LiveActivityCopy.toggle}
          help={
            LIVE_ACTIVITY_PUSH_SUPPORTED
              ? LiveActivityCopy.onCaption
              : [LiveActivityCopy.onCaption, LiveActivityCopy.freshnessCaption]
          }
          card={
            enabled
              ? outdated.map((computer): RowCardSpec => ({
                  tone: 'warning',
                  title: `Update Ghostex on ${computer.name}`,
                  dismissKey: `live-activity-update:${computer.id}`,
                  render: ({ style, dismiss }) => (
                    <UpdateComputerCard
                      machineId={computer.id}
                      detail={LiveActivityCopy.needsUpdate(computer.name)}
                      secondaryAction={dismiss}
                      style={style}
                    />
                  ),
                }))
              : null
          }
        />
        {enabled && LIVE_ACTIVITY_PUSH_SUPPORTED ? (
          <SettingToggle
            settingKey="liveActivityLockedUpdates"
            label={LiveActivityCopy.lockedUpdatesToggle}
            help="While your phone is locked, one of your computers keeps the Live Activity up to date through Ghostex's push service. Off, it updates only while Ghostex is open."
            dependent
          />
        ) : null}
        <SettingToggle
          settingKey="liveActivitySessionNames"
          label={LiveActivityCopy.sessionNamesToggle}
          help="Rows show the session's name instead of the agent's, also on the Home Screen widgets. Anyone who sees your Lock Screen can read the names."
        />
      </SettingsGroup>
      {enabled ? (
        <>
          <SectionHeader title={LiveActivityCopy.previewTitle} />
          <LiveActivityPreview showSessionNames={showSessionNames} hideProjectNames={hideProjectNames} />
        </>
      ) : null}
    </>
  );
}
