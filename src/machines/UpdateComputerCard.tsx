/**
 * "Update Ghostex on <computer>": the notice card a screen shows when a computer's Ghostex is too old for
 * what the screen needs. Its main button updates that computer from the card, through the same
 * `/api/appUpdate*` the computer's page uses (machines/appUpdate.ts): it installs the update the computer
 * already knows about, or checks first and then installs what the check found. While it runs, the card
 * says how far it is. When that computer cannot be updated from here (its Ghostex predates the update
 * endpoints, it has no updater, or a Linux package that needs a password there), the button opens the
 * computer's Updates page instead, which has the steps.
 *
 * CDXC:Updates 2026-12-04 DECISION: User (notice cards page, "Update it from here"): every "Update Ghostex
 * on a computer" notice is a card whose button updates that computer from the card, as Settings › Devices
 * already can; when the computer is too old even for that, the button opens its page with the steps.
 *
 * CDXC:Updates 2026-12-24 DECISION: User picked "One clear message and a lighter button": the card says once why the
 * update is needed. When the computer has to be updated on its own page, the button is "See updates" and that page says
 * how; the reason is not repeated under the card's text.
 * SEE-ALSO: src/components/common/NoticeCard.tsx (the card), src/screens/machine-form/AppUpdateSection.tsx
 * (the computer's Updates page).
 */

import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { Masked } from '../broadcast/Masked';
import { navigationRef } from '../app/deepLinks';
import { NoticeCard, type NoticeAction } from '../components/common/NoticeCard';
import { ComputerPageRowsCopy } from '../copy/computerPage';
import { t } from '../i18n';
import { useAppearance } from '../theme/useAppearance';
import { APP_UPDATE_FRESH_MS, appUpdateView, refreshAppUpdate, runAppUpdateOp, useAppUpdateStore } from './appUpdate';
import { machineName, useMachinesStore } from './store';

export function UpdateComputerCard({
  machineId,
  title,
  detail,
  secondaryAction,
  style,
  testID,
}: {
  /** The computer to update; without one (the phone no longer has it) the card has no button. */
  machineId: string | null | undefined;
  /** "Update Ghostex on <computer>" when absent. */
  title?: string;
  /** One sentence: what the old Ghostex keeps from working here. */
  detail: string;
  secondaryAction?: NoticeAction | null;
  /** The card's look where it sits inside a Settings row (`RowCardSpec.render`). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const appearance = useAppearance();
  const { action, status, computer } = useComputerUpdateAction(machineId);
  return (
    <NoticeCard
      testID={testID}
      icon="download"
      title={title ?? `Update Ghostex on ${computer}`}
      detail={detail}
      action={action}
      secondaryAction={secondaryAction}
      lightAction
      style={style}
    >
      {status !== null && status.length > 0 ? (
        <Text selectable style={[styles.status, { color: appearance.muted }]}>
          <Masked text={t(status)} />
        </Text>
      ) : null}
    </NoticeCard>
  );
}

/**
 * What updating `machineId` from here does right now: the button (install the update the computer knows about, or
 * check first and install what the check finds, or open its Updates page when it can't be updated from here), and
 * the progress or failure line. The card above and Usage's Computers card (src/usage/CostView.tsx) both use it.
 */
export function useComputerUpdateAction(machineId: string | null | undefined): {
  action: NoticeAction | null;
  status: string | null;
  computer: string;
  /** An update is running there (pressed here, or checking, downloading or installing); not a plain status read. */
  updating: boolean;
} {
  const machine = useMachinesStore((state) =>
    machineId == null ? undefined : state.machines.find((candidate) => candidate.id === machineId),
  );
  const update = useAppUpdateStore((state) => (machineId == null ? undefined : state.byMachineId[machineId]));
  const computer = machine === undefined ? 'the computer' : machineName(machine);
  // Pressed Update before the computer knew of a newer build: install it as soon as the check finds one.
  const [installWhenFound, setInstallWhenFound] = useState(false);
  const installedOnce = useRef(false);

  useEffect(() => {
    if (machine !== undefined) refreshAppUpdate(machine, { ifOlderThanMs: APP_UPDATE_FRESH_MS });
  }, [machine]);

  const view = update === undefined ? null : appUpdateView(update, computer);

  useEffect(() => {
    if (!installWhenFound || machine === undefined || view === null || installedOnce.current) return;
    if (view.updateAvailable && view.action?.op === 'install' && view.action.enabled) {
      installedOnce.current = true;
      setInstallWhenFound(false);
      runAppUpdateOp(machine, 'install');
    } else if (!view.busy && update?.following !== true && update?.busy !== true) {
      // The check ended without an update to install: say so under the card's text.
      setInstallWhenFound(false);
    }
  }, [installWhenFound, machine, view, update?.following, update?.busy]);

  const openUpdatesPage = (): void => {
    if (machine === undefined || !navigationRef.isReady()) return;
    navigationRef.navigate('MachineSection', { machineId: machine.id, section: 'updates' });
  };

  let action: NoticeAction | null = null;
  let status: string | null = null;
  let updating = false;
  if (machine !== undefined) {
    const label = `Update ${computer}`;
    const checkThenInstall = (): void => {
      installedOnce.current = false;
      setInstallWhenFound(true);
      runAppUpdateOp(machine, 'check');
    };
    // Updating: the user pressed Update, or the computer is checking, downloading or installing. A plain status
    // read (the one this card starts when it opens) is not an update.
    updating =
      installWhenFound ||
      update?.following === true ||
      UPDATING_PHASES.includes(typeof update?.status?.phase === 'string' ? update.status.phase : '');
    if (view === null) {
      // Not read yet (the read starts above): pressing checks, then installs what it finds.
      action = { label, onPress: checkThenInstall };
    } else if (updating) {
      action = { label: `Updating ${computer}`, onPress: () => undefined, busy: true };
      status = view.detail;
    } else if (view.busy) {
      // Reading what the computer runs and whether an update is out.
      action = { label, onPress: () => undefined, busy: true };
    } else if (view.updateAvailable && view.action?.op === 'install') {
      action = { label, onPress: () => runAppUpdateOp(machine, 'install'), disabled: !view.action.enabled };
    } else if (view.action?.op === 'check') {
      action = { label, onPress: checkThenInstall, disabled: !view.action.enabled };
      // After a check that found nothing newer, or how the last install ended.
      status = view.tone === 'muted' ? null : view.detail;
    } else {
      // Too old to update from here, no updater, a Linux package, or a failed read: its page has the steps.
      action = { label: ComputerPageRowsCopy.seeUpdates, onPress: openUpdatesPage };
    }
  }

  return { action, status, computer, updating };
}

const UPDATING_PHASES = ['checking', 'downloading', 'installing', 'restarting'];

const styles = StyleSheet.create({
  status: { fontSize: 12, lineHeight: 17, marginTop: 8 },
});
