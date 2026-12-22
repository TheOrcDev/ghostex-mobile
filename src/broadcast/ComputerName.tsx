/**
 * A computer's name drawn as its label (a tab, a list row, a picker). Computer names stay readable in Broadcast mode
 * (OrcDev), also when the name is the same word as the computer's SSH host or user, which the drawn-text mask hides
 * everywhere else: the label draws as given when it is exactly that computer's own chosen or paired name (an Easy
 * Connect computer's with its ` · Easy Connect` tag); any other label, such as the `user@host` a computer without a name
 * is shown by, goes through the mask as all text does.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the exception first lived in the mask itself, for any text equal to a computer's
 * name, so `--password=buildbox` stayed readable in a coordinator's memory (Astra seventeenth check); then it held for
 * any saved computer's name, so naming one computer `pi` showed another's SSH user `pi` (eighteenth check). It is
 * scoped to the places that draw a computer's name as its label, and to that computer's own name.
 */

import { Text, type TextProps } from 'react-native';

import { EASY_CONNECT_LABEL, useMachinesStore, type MachineRecord } from '../machines/store';
import { RawText } from './rawText';

/** Whether `label` is exactly `machine`'s own chosen or paired name, as a label shows it. */
export function isOwnComputerName(label: string, machine: MachineRecord | undefined): boolean {
  if (machine === undefined || label.trim().length === 0) return false;
  return [machine.name, machine.computerName ?? ''].some((name) => {
    const chosen = name.trim();
    return chosen.length > 0 && (label === chosen || label === `${chosen} · ${EASY_CONNECT_LABEL}`);
  });
}

export function ComputerNameText({
  machineId,
  children,
  ...props
}: Omit<TextProps, 'children'> & {
  /** The saved computer (`MachineRecord.id`) this label names. */
  machineId: string | undefined;
  children: string;
}) {
  const own = useMachinesStore((state) =>
    isOwnComputerName(
      children,
      state.machines.find((machine) => machine.id === machineId),
    ),
  );
  return own ? <RawText {...props}>{children}</RawText> : <Text {...props}>{children}</Text>;
}
