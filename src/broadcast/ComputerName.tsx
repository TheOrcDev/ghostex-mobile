/**
 * A computer's name drawn as its label (a tab, a list row, a picker, a screen title). Computer names stay readable in
 * Broadcast mode (OrcDev), also when the name is the same word as the computer's SSH host or user, which the
 * drawn-text mask hides everywhere else: the label draws as given when it is exactly a saved computer's chosen or
 * paired name (an Easy Connect computer's with its ` · Easy Connect` tag); any other label, such as the `user@host` a
 * computer without a name is shown by, goes through the mask as all text does.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the exception first lived in the mask itself, for any text equal to a computer's
 * name, so `--password=buildbox` stayed readable in a coordinator's memory, and the Machines list still lost the name
 * to the screen's own WASM mask (Astra seventeenth check). It is scoped to the places that draw a name as a label.
 */

import { Text, type TextProps } from 'react-native';

import { EASY_CONNECT_LABEL, useMachinesStore, type MachineRecord } from '../machines/store';
import { RawText } from './rawText';

/** Whether `label` is exactly a saved computer's chosen or paired name, as a label shows it. */
export function isComputerNameLabel(label: string, machines: readonly MachineRecord[]): boolean {
  if (label.trim().length === 0) return false;
  return machines.some((machine) =>
    [machine.name, machine.computerName ?? ''].some((name) => {
      const chosen = name.trim();
      return chosen.length > 0 && (label === chosen || label === `${chosen} · ${EASY_CONNECT_LABEL}`);
    }),
  );
}

export function ComputerNameText({ children, ...props }: Omit<TextProps, 'children'> & { children: string }) {
  const named = useMachinesStore((state) => isComputerNameLabel(children, state.machines));
  return named ? <RawText {...props}>{children}</RawText> : <Text {...props}>{children}</Text>;
}
