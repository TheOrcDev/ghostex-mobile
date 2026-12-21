import { LiveActivityCopy, NotificationsCopy } from '../../copy';
import { DemoCopy } from '../../demo/copy';
import { isDemoMachine } from '../../demo/identity';
import { useMachinesStore } from '../../machines/store';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import { useComputersNeedingUpdate } from '../../notifications/liveActivity';
import { LIVE_ACTIVITY_PUSH_SUPPORTED } from '../../notifications/liveActivityPushStore';
import { useSettingsStore } from '../../settings/store';
import LiveActivityPreview from './LiveActivityPreview';
import { Caption, SectionHeader, SettingsScreenLayout, SettingToggle, type RowCardSpec } from './SettingsControls';

/**
 * Settings › Live Activity (the design's settings; its own page):
 * one switch, on by default (`liveActivityEnabled`). Off ends a running activity at once and starts none.
 * While a computer with agents sends no start times or attention kind, it says which Mac needs an update. iOS only
 * (pages.ts).
 *
 * Under it while it is on, "Keep it updated while locked", off by default (`liveActivityLockedUpdates`): one computer
 * keeps the activity current through Ghostex's push relay while the phone is locked (`liveActivityPush.ts`).
 *
 * A second switch, on by default (`liveActivitySessionNames`): rows lead with the session's name instead of the
 * agent's. It stays on the page while the Live Activity is off, because the Home Screen widgets follow it too.
 */
export default function LiveActivityPage() {
  const enabled = useSettingsStore((state) => state.settings.liveActivityEnabled);
  const showSessionNames = useSettingsStore((state) => state.settings.liveActivitySessionNames);
  const hideProjectNames = useSettingsStore((state) => state.settings.hideProjectNames);
  const outdated = useComputersNeedingUpdate();
  const demoOn = useMachinesStore((state) => state.machines.some((machine) => isDemoMachine(machine)));
  return (
    <SettingsScreenLayout>
      {/* A computer too old for the Live Activity is about this switch: its update card sits in the switch's row
          and folds into the yellow i once dismissed (CDXC:Settings 2026-12-09 on `RowCard`). */}
      <SettingToggle
        settingKey="liveActivityEnabled"
        label={LiveActivityCopy.toggle}
        card={
          enabled
            ? outdated.map(
                (computer): RowCardSpec => ({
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
                }),
              )
            : null
        }
      />
      {demoOn ? <Caption>{DemoCopy.liveActivityNote}</Caption> : null}
      {enabled ? (
        <>
          <Caption>{LiveActivityCopy.onCaption}</Caption>
          {LIVE_ACTIVITY_PUSH_SUPPORTED ? (
            <SettingToggle settingKey="liveActivityLockedUpdates" label={LiveActivityCopy.lockedUpdatesToggle} />
          ) : null}
          <Caption>
            {LIVE_ACTIVITY_PUSH_SUPPORTED ? LiveActivityCopy.lockedUpdatesCaption : LiveActivityCopy.freshnessCaption}
          </Caption>
        </>
      ) : (
        <Caption>{LiveActivityCopy.offCaption}</Caption>
      )}
      <SettingToggle settingKey="liveActivitySessionNames" label={LiveActivityCopy.sessionNamesToggle} />
      <Caption>{LiveActivityCopy.sessionNamesCaption}</Caption>
      <SettingToggle settingKey="hideProjectNames" label={NotificationsCopy.settings.hideProjectNamesToggle} />
      <Caption>{NotificationsCopy.settings.hideProjectNamesCaption}</Caption>
      {enabled ? (
        <>
          <SectionHeader title={LiveActivityCopy.previewTitle} />
          <LiveActivityPreview showSessionNames={showSessionNames} hideProjectNames={hideProjectNames} />
        </>
      ) : null}
    </SettingsScreenLayout>
  );
}
