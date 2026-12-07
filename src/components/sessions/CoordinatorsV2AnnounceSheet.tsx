/**
 * One-time phone announcement bottom sheet introducing Coordinators v2.
 *
 * Shown once per connected computer when that computer already has at least one open coordinator
 * (`/api/readCoordinatorsV2Notice` returns `show: true`). Marks itself seen immediately on open
 * (both in local AsyncStorage and on the computer via `/api/dismissCoordinatorsV2Notice`).
 *
 * "Look at the numbers" calls `/api/openCoordinatorsV2NumbersPage` and hands the published page
 * address to the caller so it opens in the phone's built-in page viewer.
 *
 * Strictly JavaScript-only so it ships over the air without touching native runtime versions.
 * Older servers without `/api/readCoordinatorsV2Notice` return an RPC error and are ignored.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Glyph as ComposerGlyph } from '../../chat/native/composer/icons';
import { chatMachineLink, onChatLinkHandshake } from '../../chat/rust/machine-link';
import { isDemoMachine } from '../../demo/identity';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { visualPageAddress, type ComputerAddress } from '../../webPreview/machineLinks';
import BottomSheet from '../common/BottomSheet';

const SEEN_STORAGE_KEY = 'ghostex.coordinatorsV2AnnounceSeen.v1';

const STATS: readonly { label: string; value: string }[] = [
  { label: '68% fewer coordinator tokens', value: '1.48M vs 4.64M' },
  { label: '100% of active tasks tracked', value: 'up from 15% in v1' },
  { label: '0 broken Live pages slipped through', value: '5 rough drafts caught' },
  { label: '76% shorter rulebook', value: '1,989 vs 8,205 words' },
];

async function readSeenMachines(): Promise<Record<string, boolean>> {
  try {
    const raw = await AsyncStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

async function markMachineSeen(machineId: string): Promise<void> {
  try {
    const current = await readSeenMachines();
    if (current[machineId] === true) return;
    current[machineId] = true;
    await AsyncStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage write errors; the server also tracks dismissal.
  }
}

export type CoordinatorsV2AnnounceSheetProps = {
  machine: MachineConnectionTarget | null;
  canPresent: boolean;
  onOpenNumbersPage: (machine: MachineConnectionTarget, page: ComputerAddress) => void;
  onError: (message: string) => void;
};

export function CoordinatorsV2AnnounceSheet({
  machine,
  canPresent,
  onOpenNumbersPage,
  onError,
}: CoordinatorsV2AnnounceSheetProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [target, setTarget] = useState<MachineConnectionTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [handshakeTick, setHandshakeTick] = useState(0);
  const checkedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return onChatLinkHandshake(() => {
      setHandshakeTick((tick) => tick + 1);
    });
  }, []);

  useEffect(() => {
    if (!canPresent || machine === null || isDemoMachine(machine)) {
      return;
    }
    if (checkedRef.current.has(machine.id)) {
      return;
    }
    const link = chatMachineLink(machine);
    if (link.capabilities() === null) {
      return;
    }

    let cancelled = false;
    checkedRef.current.add(machine.id);

    void (async () => {
      const seen = await readSeenMachines();
      if (cancelled || seen[machine.id] === true) return;

      try {
        const read = await link.rpc('readCoordinatorsV2Notice', {}, 8_000);
        if (cancelled) return;
        if (read.error !== null) {
          // Older server without Coordinators v2 rollout endpoint: skip quietly.
          return;
        }
        const payload = (read.result ?? {}) as { show?: unknown; seen?: unknown };
        if (payload.seen === true) {
          await markMachineSeen(machine.id);
          return;
        }
        if (payload.show !== true) {
          return;
        }
        // Mark seen immediately on open so it only appears once per computer.
        await markMachineSeen(machine.id);
        void link.rpc('dismissCoordinatorsV2Notice', {}, 6_000).catch(() => {});
        if (!cancelled) {
          setTarget(machine);
        }
      } catch {
        // Ignore transient disconnect without interrupting the user.
        checkedRef.current.delete(machine.id);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canPresent, handshakeTick, machine]);

  const dismiss = useCallback(() => {
    if (target === null || busy) return;
    const machineId = target.id;
    setTarget(null);
    void markMachineSeen(machineId);
  }, [busy, target]);

  const lookAtNumbers = useCallback(() => {
    if (target === null || busy) return;
    const current = target;
    setBusy(true);
    void (async () => {
      try {
        const link = chatMachineLink(current);
        const answer = await link.rpc('openCoordinatorsV2NumbersPage', {}, 10_000);
        if (answer.error !== null) {
          onError(answer.error.message || 'Could not open the Coordinators v2 numbers page.');
          return;
        }
        const payload = (answer.result ?? {}) as { url?: unknown };
        const url = typeof payload.url === 'string' ? payload.url : '';
        const address = url.length > 0 ? visualPageAddress(url) : null;
        if (address === null) {
          onError('Could not resolve the Coordinators v2 numbers page address.');
          return;
        }
        setTarget(null);
        await markMachineSeen(current.id);
        onOpenNumbersPage(current, address);
      } catch {
        onError('Could not reach this computer to open the numbers page.');
      } finally {
        setBusy(false);
      }
    })();
  }, [busy, onError, onOpenNumbersPage, target]);

  return (
    <BottomSheet visible={target !== null} onClose={dismiss}>
      <View style={styles.wrap}>
        <View style={styles.headRow}>
          <View style={styles.iconTile}>
            <ComposerGlyph name="coordinator-crown-points" size={16} color={appearance.foreground} />
          </View>
          <Text style={styles.title}>Meet Coordinators v2</Text>
        </View>
        <Text style={styles.body}>
          Coordinators are lighter, quieter, and keep your Inbox up to date without waking up for every small step.
        </Text>
        <View style={styles.stats}>
          {STATS.map((row) => (
            <View key={row.label} style={styles.statRow}>
              <Text style={styles.statLabel}>{row.label}</Text>
              <Text style={styles.statValue}>{row.value}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.hint}>
          Existing coordinators stay on v1 until you convert them from your computer's chat toolbar.
        </Text>
        <View style={styles.actions}>
          <Pressable
            onPress={lookAtNumbers}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Look at the numbers"
            style={({ pressed }) => [
              styles.btn,
              styles.btnNeutral,
              busy ? styles.btnDisabled : null,
              pressed ? styles.btnNeutralPressed : null,
            ]}
          >
            <Text style={styles.btnNeutralLabel}>{busy ? 'Opening...' : 'Look at the numbers'}</Text>
          </Pressable>
          <Pressable
            onPress={dismiss}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Done"
            style={({ pressed }) => [styles.btn, styles.btnPrimary, pressed ? styles.btnPrimaryPressed : null]}
          >
            <Text style={styles.btnPrimaryLabel}>Done</Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    wrap: {
      gap: 12,
      paddingTop: 2,
    },
    headRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    iconTile: {
      width: 30,
      height: 30,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: appearance.border,
      backgroundColor: appearance.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: 16.5,
      fontWeight: '600',
      color: appearance.foreground,
    },
    body: {
      fontSize: 13.5,
      lineHeight: 19.5,
      color: appearance.muted,
    },
    stats: {
      gap: 8,
      paddingVertical: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: appearance.border,
    },
    statRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: 8,
    },
    statLabel: {
      fontSize: 12.5,
      fontWeight: '600',
      color: appearance.foreground,
    },
    statValue: {
      fontSize: 12,
      color: appearance.muted,
    },
    hint: {
      fontSize: 12,
      lineHeight: 17,
      color: appearance.muted,
    },
    actions: {
      flexDirection: 'row',
      gap: 8,
      paddingTop: 2,
    },
    btn: {
      flex: 1,
      height: 40,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    btnNeutral: {
      backgroundColor: appearance.neutralFill,
    },
    btnNeutralPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    btnPrimary: {
      backgroundColor: appearance.primaryFill,
    },
    btnPrimaryPressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    btnNeutralLabel: {
      fontSize: 13.5,
      fontWeight: '600',
      color: appearance.foreground,
    },
    btnPrimaryLabel: {
      fontSize: 13.5,
      fontWeight: '600',
      color: appearance.foreground,
    },
    btnDisabled: {
      opacity: 0.5,
    },
  });
