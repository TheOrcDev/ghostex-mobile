/**
 * This phone, on the Your computers page (`MeshPage`): whether it may use all of them, the one ask for it, and the ones
 * it can't get to yet (`machines/groupComputers.ts`).
 */

import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import { SetupButton } from '../../components/onboarding/SetupPrimitives';
import PairingCode from '../../components/security/PairingCode';
import { PhoneOnAllCopy as copy, MeshCopy } from '../../copy/mesh';
import { addToPhone, useGroupComputers, type GroupPlace } from '../../machines/groupComputers';
import { machineName, type MachineRecord } from '../../machines/store';
import { useFormStyles } from './styles';

/** The words for each, looked up when they are drawn (in the language picked then). */
const WHY = {
  soon: 'soon',
  needsClick: 'needsClick',
  pick: 'pick',
  noSsh: 'noSsh',
  noWay: 'noWay',
  removed: 'takenOff',
} as const satisfies Record<Exclude<GroupPlace, 'saved'>, keyof typeof copy>;

export default function PhoneOnAllSection({
  machine,
  locked,
  busy,
  onAsk,
  onCancel,
}: {
  machine: MachineRecord;
  /** Another change waits or is on its way. */
  locked: boolean;
  /** The ask or the cancel is on its way. */
  busy: boolean;
  onAsk: () => void;
  /** Null while no ask of this phone waits. */
  onCancel: (() => void) | null;
}) {
  const formStyles = useFormStyles();
  const view = useGroupComputers((state) => state.views[machine.id]);
  const places = useGroupComputers((state) => state.places);
  const ask = useGroupComputers((state) => (state.ask?.machineId === machine.id ? state.ask : null));
  if (view === undefined || view.state === 'none' || view.state === 'off') return null;

  const name = machineName(machine);
  const row = (key: string, first: boolean, label: string, detail: string, control: ReactNode, code?: ReactNode): ReactNode => (
    <View key={key} style={[formStyles.row, first ? formStyles.rowFirst : null]}>
      <View style={formStyles.rowMain}>
        <Text style={formStyles.rowLabel}>
          <Masked text={label} />
        </Text>
        <Text style={formStyles.rowDetail}>{detail}</Text>
        {code}
      </View>
      {control}
    </View>
  );
  const own = (): ReactNode => {
    if (view.state === 'in') return row('all', true, copy.all, copy.isIn, null);
    if (onCancel !== null) {
      return row(
        'all',
        true,
        copy.all,
        ask === null ? copy.waitsHere(name) : ask.pin === null ? copy.opens : copy.waits(ask.app === '' ? name : ask.app),
        <SetupButton small label={MeshCopy.cancel} busy={busy} disabled={busy} onPress={onCancel} />,
        ask === null || ask.pin === null ? null : <PairingCode pin={ask.pin} size="small" />,
      );
    }
    return row(
      'all',
      true,
      copy.all,
      view.state === 'out' ? copy.wasOut : copy.onlyThis(name),
      <SetupButton small label={copy.ask} accessibilityLabel={copy.all} busy={busy} disabled={locked} onPress={onAsk} />,
    );
  };
  const missing = view.computers.flatMap((computer) => {
    const place = computer.here ? 'saved' : (places[computer.serverId] ?? 'saved');
    return place === 'saved' ? [] : [{ computer, place }];
  });

  return (
    <View style={{ gap: 8 }}>
      <Text style={formStyles.sectionLabel}>{copy.section}</Text>
      <View style={formStyles.rowsCard}>
        {own()}
        {missing.map(({ computer, place }) =>
          row(
            computer.serverId,
            false,
            computer.name,
            place === 'soon' && computer.online ? copy.soonOnline : copy[WHY[place]],
            place === 'pick' || place === 'removed' ? (
              <SetupButton
                small
                label={place === 'pick' ? copy.useEasyConnect : copy.addAgain}
                onPress={() => void addToPhone(machine, computer)}
              />
            ) : null,
          ),
        )}
      </View>
    </View>
  );
}
