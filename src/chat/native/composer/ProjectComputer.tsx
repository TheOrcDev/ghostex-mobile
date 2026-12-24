import { PLAIN_COMPUTER } from '../../../machines/computerLook';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ComputerNameText } from '../../../broadcast/ComputerName';
import { ComputerIconGlyph } from '../../../components/sessions/ComputerIconGlyph';
import { agoText } from '../../../components/sessions/machineNotice';
import { MachineNoticeCopy } from '../../../copy';
import { useInventoryStore } from '../../../inventory/store';
import { computerLook, useComputerIconsStore } from '../../../machines/computerIcons';
import { computerShortName } from '../../../machines/computerShortNames';
import { isMachineEnabled, machineName, useMachinesStore } from '../../../machines/store';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';

export type Computer = { machineId: string; label: string; connected: boolean };

// CDXC:Sidebar 2026-12-21 DECISION: Q2149, one compact row opening a list. Include enabled
// computers before their first project list arrives. A name is never a computer's identity.
export function useProjectComputers(available: Computer[], includeSaved: boolean) {
  const machines = useMachinesStore((s) => (includeSaved ? s.machines : null));
  const inventories = useInventoryStore((s) => (includeSaved ? s.inventoriesByMachineId : null));
  const facts = useComputerIconsStore((s) => (includeSaved ? s.facts : null));
  return useMemo(() => {
    const byId = new Map(available.map((item) => [item.machineId, item]));
    for (const machine of machines ?? []) {
      if (!isMachineEnabled(machine)) continue;
      const inv = inventories?.[machine.id];
      byId.set(machine.id, {
        machineId: machine.id,
        label: machineName(machine),
        connected: !!inv?.hasLoaded && !inv.fromCache && inv.lastError === null && inv.summary !== null,
      });
    }
    const named = [...byId.values()].map((item) => {
      const info = facts?.[item.machineId];
      const inv = inventories?.[item.machineId];
      const since = inv?.loadedAt ?? inv?.cachedAt;
      const base = computerShortName(item.label, info?.shortName);
      // The shared default drops macOS's number. Keep it here so two Macs stay distinguishable.
      const suffix = item.label.trim().match(/\s*\((\d+)\)$/u)?.[1];
      const number =
        suffix && Number(suffix) >= 1 && Number(suffix) <= 20
          ? String.fromCodePoint(0x245f + Number(suffix))
          : suffix
            ? `(${suffix})`
            : '';
      return {
        ...item,
        short: number && !base.endsWith(`(${suffix})`) ? `${base} ${number}` : base,
        look: info ? computerLook(info) : PLAIN_COMPUTER,
        status: item.connected
          ? 'Online'
          : !inv || (!inv.hasLoaded && !inv.lastError && !inv.fromCache)
            ? 'Connecting'
            : 'Offline',
        stale: !item.connected && since != null ? MachineNoticeCopy.staleShort(agoText(since, Date.now())) : null,
      };
    });
    return named.map((item) => {
      const peers = named.filter((other) => other.short.toLowerCase() === item.short.toLowerCase());
      if (peers.length < 2) return item;
      const ids = peers.map((peer) => peer.machineId).sort();
      return { ...item, short: `${item.short} · ${ids.indexOf(item.machineId) + 1}` };
    });
  }, [available, machines, inventories, facts]);
}

export function ProjectComputer({
  item,
  count,
  selected,
  onPress,
}: {
  item: ReturnType<typeof useProjectComputers>[number];
  count?: number;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const detail = [item.short === item.label ? null : item.label, item.stale].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={count ? { expanded: selected } : { selected }}
      accessibilityLabel={[`${item.short}, ${item.status}`, detail, count ? `${count} computers` : null]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        count ? styles.trigger : selected && styles.current,
        pressed && styles.pressed,
      ]}
    >
      <ComputerIconGlyph look={item.look} size={19} color={P.muted} />
      <View style={styles.name}>
        <ComputerNameText machineId={item.machineId} style={styles.label}>
          {item.short}
        </ComputerNameText>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      <View style={[styles.dot, item.connected ? styles.online : styles.offline]} />
      <Text style={styles.status}>{item.status}</Text>
      {count ? <Text style={styles.count}>{count}</Text> : null}
      <Glyph
        name={count ? (selected ? 'chevron-up' : 'chevron-down') : 'check'}
        size={16}
        color={count || selected ? P.primary : 'transparent'}
      />
    </Pressable>
  );
}

const useStyles = themedStyles((P) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 9,
    marginHorizontal: 12,
    borderRadius: 9,
  },
  trigger: { borderWidth: 1, borderColor: P.controlBorder, backgroundColor: P.selectedFill, marginBottom: 6 },
  current: { backgroundColor: P.selectedFill },
  pressed: { backgroundColor: P.pressedFill },
  name: { flex: 1, minWidth: 0 },
  label: { fontSize: 14, fontWeight: '500', color: P.primary },
  detail: { fontSize: 12, color: P.muted, marginTop: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  online: { backgroundColor: P.alert.tip },
  offline: { borderWidth: 1.5, borderColor: P.alert.warning },
  status: { fontSize: 12, color: P.muted },
  count: { fontSize: 13, marginLeft: 5, color: P.primary },
}));
