/**
 * What the Settings home shows beside its rows: which of its two lists is open, and what each page is set to.
 */

import * as Application from 'expo-application';
import { useEffect, useState } from 'react';
import { create } from 'zustand';

import { chatMachineLink } from '../../chat/rust/machine-link';
import { useConnectionEntries } from '../../components/sessions/useConnectionEntries';
import { PermissionsCopy } from '../../copy/permissions';
import { t } from '../../i18n';
import { isMachineEnabled, useMachinesStore, type MachineRecord } from '../../machines/store';
import { NOTIFICATIONS_SUPPORTED } from '../../notifications/notificationCentre';
import { overallPreset, EXPERIENCE_PRESETS } from '../../settings/experience';
import { readPermissionLevel } from '../../settings/permissionLevel';
import { useSettingsStore } from '../../settings/store';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { readDictateEngine } from '../../voice/dictateSettings';
import type { SettingsPageId, SettingsSide } from './pages';

const useSettingsSideStore = create<{ side: SettingsSide }>(() => ({ side: 'phone' }));

/** The list the home shows; it lasts until the app closes. */
export function useSettingsSide(): SettingsSide {
  return useSettingsSideStore((state) => state.side);
}

export function showSettingsSide(side: SettingsSide): void {
  useSettingsSideStore.setState({ side });
}

export type HomeValues = Partial<Record<SettingsPageId, string>>;

/** This phone's pages: only a value that says something the name doesn't. */
export function usePhoneHomeValues(): HomeValues {
  const settings = useSettingsStore((state) => state.settings);
  const broadcast = useBroadcastMode();
  const saved = useMachinesStore((state) => state.machines);
  const entries = useConnectionEntries(saved.filter(isMachineEnabled), null);
  const connected = entries.filter((entry) => entry.status === 'connected' || entry.status === 'slow').length;
  const preset = overallPreset(settings);
  return {
    experience: t(EXPERIENCE_PRESETS.find((entry) => entry.value === preset)?.label ?? 'Custom'),
    devices: entries.length === 0 ? undefined : t('{count} connected').replace('{count}', String(connected)),
    ...(NOTIFICATIONS_SUPPORTED ? { notifications: t(settings.notifications.enabled ? 'On' : 'Off') } : {}),
    broadcast: t(broadcast ? 'On' : 'Off'),
    updates: Application.nativeApplicationVersion ?? undefined,
  };
}

const CALL_TIMEOUT_MS = 12_000;

/** Reads the picked computer's pages once each time the list opens; a computer that doesn't answer shows no values. */
export function useComputerHomeValues(machine: MachineRecord | null, open: boolean): HomeValues {
  const [read, setRead] = useState<{ machineId: string; values: HomeValues } | null>(null);
  const machineId = machine?.id ?? null;
  useEffect(() => {
    if (machine === null || !open) return undefined;
    let live = true;
    const show = (values: HomeValues) => {
      if (!live) return;
      setRead((before) => ({
        machineId: machine.id,
        values: { ...(before?.machineId === machine.id ? before.values : {}), ...values },
      }));
    };
    void readPermissionLevel(machine).then(
      (answer) => {
        if (answer.kind !== 'values') return;
        show({ permissions: t(answer.custom ? 'Custom' : PermissionsCopy.levels[answer.level].label) });
      },
      () => undefined,
    );
    void chatMachineLink(machine)
      .rpc('autopilot', { op: 'read', limit: 1 }, CALL_TIMEOUT_MS)
      .then(
        (answer) => {
          const config = (answer.result as { config?: { enabled?: unknown } } | null | undefined)?.config;
          if (typeof config?.enabled === 'boolean') show({ autopilot: t(config.enabled ? 'On' : 'Off') });
        },
        () => undefined,
      );
    void readDictateEngine(machine).then(
      (engine) => {
        if (engine !== null && engine.label !== '') show({ dictation: engine.label });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
    // A computer's other fields change as it reconnects; only another computer, or opening the list, reads again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId, open]);
  return read !== null && read.machineId === machineId ? read.values : {};
}
