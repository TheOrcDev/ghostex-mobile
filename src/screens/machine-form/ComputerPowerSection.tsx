/**
 * A computer's page › Power and memory: Always keep this computer awake (`keepAwakeAlways`) and the memory guard's two
 * switches (`memoryGuardEnabled`, `memoryGuardNotify`), the same as that computer's Settings › Power & Sleep. They live
 * in its settings: read through `/api/readSharedSettings` and `/api/readMemoryGuard`, saved with `updateSettingsPatch`.
 *
 * CDXC:MemoryGuard 2026-11-14 DECISION:
 * User (Q3123): add the memory guard switches to the phone's Settings. CDXC:MemoryGuard 2026-12-24 DECISION: User (phone
 * Settings page 2): they move to "That computer's own page", with Always keep this computer awake beside them; they
 * were a page of Settings before. Notify me when it steps in shows only while the guard is on (the rule in AGENTS.md),
 * and a row the computer's Ghostex is too old for does not show at all: the page's Ghostex updates row says when it is.
 * SEE-ALSO: server/src/memory_guard/mod.rs (the decision and `read_endpoint_value`),
 * apps/desktop/src/app/window/settings_modal/tabs/general/system.rs and memory_guard.rs (the desktop's rows).
 */

import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import { chatMachineLink } from '../../chat/rust/machine-link';
import { AppSwitch } from '../../components/common/AppSwitch';
import { SwitchRow } from '../../components/common/SwitchRow';
import { ComputerPageCopy } from '../../copy/machines';
import type { MachineRecord } from '../../machines/store';
import { settingsKnownBy } from '../../settings/computerVersion';
import { useFormStyles } from './styles';

const CALL_TIMEOUT_MS = 15_000;

type Key = 'keepAwakeAlways' | 'memoryGuardEnabled' | 'memoryGuardNotify';
/** What the computer answered; a key it does not know is missing. */
type Values = Partial<Record<Key, boolean>>;

async function readValues(machine: MachineRecord): Promise<Values> {
  const link = chatMachineLink(machine);
  const [shared, guard] = await Promise.all([
    link.rpc('readSharedSettings', {}, CALL_TIMEOUT_MS),
    link.rpc('readMemoryGuard', {}, CALL_TIMEOUT_MS),
  ]);
  const values: Values = {};
  if (shared.error === null) {
    const saved = ((shared.result as { settings?: unknown } | null)?.settings ?? {}) as Record<string, unknown>;
    // On unless turned off, as in packages/settings-catalog.
    if ((await settingsKnownBy(machine, saved))('keepAwakeAlways', '13.8.0')) {
      values.keepAwakeAlways = saved.keepAwakeAlways !== false;
    }
  }
  if (guard.error === null) {
    const answer = (guard.result ?? {}) as Record<string, unknown>;
    values.memoryGuardEnabled = answer.enabled !== false;
    values.memoryGuardNotify = answer.notify !== false;
  }
  return values;
}

export default function ComputerPowerSection({ machine, reachable }: { machine: MachineRecord; reachable: boolean }) {
  const formStyles = useFormStyles();
  const copy = ComputerPageCopy.power;
  const [values, setValues] = useState<Values>({});
  const [failed, setFailed] = useState<{ key: Key; message: string } | null>(null);

  useEffect(() => {
    if (!reachable) return;
    let live = true;
    readValues(machine)
      .then((next) => {
        if (live) setValues(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // The record's identity does not change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable, machine.id]);

  const change = (key: Key, on: boolean) => {
    setFailed(null);
    setValues((shown) => ({ ...shown, [key]: on }));
    const undo = (message: string) => {
      setValues((shown) => ({ ...shown, [key]: !on }));
      setFailed({ key, message: `${copy.failed}: ${message}` });
    };
    chatMachineLink(machine)
      .rpc(
        'dispatchRendererCommand',
        { action: 'updateSettingsPatch', payload: { patch: { [key]: on }, source: 'mobile:computer' } },
        CALL_TIMEOUT_MS,
      )
      .then(
        (answer) => {
          if (answer.error !== null) undo(answer.error.message);
        },
        (error: unknown) => undo(error instanceof Error ? error.message : String(error)),
      );
  };

  const rows = (['keepAwakeAlways', 'memoryGuardEnabled', 'memoryGuardNotify'] as const).filter(
    (key) => values[key] !== undefined && (key !== 'memoryGuardNotify' || values.memoryGuardEnabled === true),
  );
  if (rows.length === 0) return null;
  return (
    <>
      <Text style={formStyles.sectionLabel}>{copy.label}</Text>
      <View style={formStyles.rowsCard}>
        {rows.map((key, index) => {
          const value = values[key] === true;
          const row = copy[key];
          return (
            <SwitchRow
              key={key}
              value={value}
              onValueChange={(on) => change(key, on)}
              label={row.label}
              style={[formStyles.row, index === 0 ? formStyles.rowFirst : null]}
            >
              <View style={formStyles.rowMain}>
                <Text style={formStyles.rowLabel}>
                  {key === 'memoryGuardNotify' ? '↳ ' : ''}
                  {row.label}
                </Text>
                {failed?.key === key ? (
                  <Text style={[formStyles.rowDetail, formStyles.danger]}>
                    <Masked text={failed.message} />
                  </Text>
                ) : row.detail !== null ? (
                  <Text style={formStyles.rowDetail}>{row.detail}</Text>
                ) : null}
              </View>
              <AppSwitch value={value} onValueChange={(on) => change(key, on)} />
            </SwitchRow>
          );
        })}
      </View>
    </>
  );
}
