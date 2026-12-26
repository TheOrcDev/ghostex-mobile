/**
 * Settings > Themes: one tap to wear the connected computer's look on the phone.
 *
 * CDXC:Theming 2026-12-01 DECISION: Issue #958 asked for the computer's theme on the paired phone; the
 * user chose "one tap: a button on the phone that copies the connected computer's chat look (theme
 * colours) and leaves the phone's own fonts and size alone". The row reads the selected computer's
 * theme with `fetchComputerTheme` (the same reader as the Copy sheet) and applies its colours, artwork
 * and chat/terminal palettes at once, locally only (like the sheet, never written back to computers);
 * fonts, text size and every other phone setting stay. Undo puts back what the tap replaced. The button names the
 * computer ("Use MacBook Pro's look"), never "this computer" (CDXC:RemoteMachines 2026-11-19).
 *
 * CDXC:Theming 2026-12-24 DECISION: User (phone Settings page 2), of "One row that asks which computer when you have more than one.": with more than one computer the row opens the Copy sheet, which replaces one tap for the selected computer plus an "Other computer…" row.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Glyph } from '../../chat/native/cards/icons';
import { isDemoMachine } from '../../demo/identity';
import { useInventoryStore } from '../../inventory/store';
import { isMachineEnabled, machineName, useMachinesStore, type MachineRecord } from '../../machines/store';
import { useSettingsStore, type GhostexSettings } from '../../settings/store';
import { fetchComputerTheme, type ComputerThemePreview } from '../../theme/computerTheme';
import { colorWithOpacity, GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import { useSettingsStyles } from './SettingsControls';
import { CopyComputerThemeSheet } from './CopyComputerThemeSheet';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import Chevron from '../../components/common/Chevron';

type Applied = {
  readonly machineId: string;
  /** The computer whose look it is. */
  readonly computer: string;
  readonly themeName: string;
  /** The phone's values of the keys the tap replaced, for Undo. */
  readonly before: Partial<GhostexSettings>;
};

type Status =
  | { readonly kind: 'idle' }
  | { readonly kind: 'applying' }
  | { readonly kind: 'applied'; readonly applied: Applied }
  | { readonly kind: 'undone'; readonly machineId: string }
  | { readonly kind: 'error'; readonly message: string };

function isOnline(
  inventory: { summary: unknown; lastError: string | null; hasLoaded?: boolean; fromCache?: boolean } | undefined,
): boolean {
  return (
    inventory !== undefined &&
    inventory.hasLoaded !== false &&
    inventory.fromCache !== true &&
    inventory.summary !== null &&
    inventory.lastError === null
  );
}

/** The computers a look can come from: enabled, not the demo, online ones first. */
function useLookComputers(): { target: MachineRecord | null; online: boolean; count: number } {
  const machines = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  return useMemo(() => {
    const candidates = machines.filter((machine) => isMachineEnabled(machine) && !isDemoMachine(machine));
    const onlineOnes = candidates.filter((machine) => isOnline(inventories[machine.id]));
    const selected = candidates.find((machine) => machine.id === selectedId);
    const target =
      (selected !== undefined && isOnline(inventories[selected.id]) ? selected : undefined) ??
      onlineOnes[0] ??
      selected ??
      candidates[0] ??
      null;
    return { target, online: target !== null && isOnline(inventories[target.id]), count: candidates.length };
  }, [machines, selectedId, inventories]);
}

/** Whether the phone already shows every value in `patch`. */
function phoneMatches(settings: GhostexSettings, patch: Partial<GhostexSettings>): boolean {
  return Object.entries(patch).every(
    ([key, value]) => JSON.stringify(settings[key as keyof GhostexSettings]) === JSON.stringify(value),
  );
}

export function UseComputerLookRow() {
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const settings = useSettingsStore((state) => state.settings);
  const patchSettings = useSettingsStore((state) => state.patchSettings);
  const { target, online, count } = useLookComputers();
  const targetId = target?.id ?? null;
  const name = target !== null ? machineName(target) : '';

  const [preview, setPreview] = useState<ComputerThemePreview | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const asks = count > 1;
  const [asking, setAsking] = useState(false);
  /** The phone's settings when the sheet opened, for Undo after it copied a look. */
  const beforeSheet = useRef<GhostexSettings | null>(null);
  const ask = () => {
    beforeSheet.current = useSettingsStore.getState().settings;
    setAsking(true);
  };
  const copiedInSheet = (computer: string, themeName: string) => {
    const before = beforeSheet.current;
    if (before === null || targetId === null) return;
    const now = useSettingsStore.getState().settings;
    const changed = (Object.keys(now) as (keyof GhostexSettings)[]).filter((key) => now[key] !== before[key]);
    setStatus({
      kind: 'applied',
      applied: {
        machineId: targetId,
        computer,
        themeName,
        before: Object.fromEntries(changed.map((key) => [key, before[key]])) as Partial<GhostexSettings>,
      },
    });
  };

  // Read the computer's look when the page opens (and when the computer changes or comes online) so the
  // swatch shows what a tap will bring. A tap reads it again, so a change made meanwhile is not missed.
  useEffect(() => {
    setPreview(null);
    // A brief online flicker keeps Undo; only another computer starts the row over.
    setStatus((current) =>
      current.kind === 'applying' || (current.kind === 'applied' && current.applied.machineId === targetId)
        ? current
        : { kind: 'idle' },
    );
    if (target === null || !online) return;
    const controller = new AbortController();
    fetchComputerTheme(target, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setPreview(next);
      })
      .catch(() => undefined);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `target` is read through its id.
  }, [targetId, online]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const apply = useCallback(async () => {
    if (target === null || !online) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus({ kind: 'applying' });
    try {
      const fresh = await fetchComputerTheme(target, controller.signal);
      if (controller.signal.aborted) return;
      const current = useSettingsStore.getState().settings;
      const before: Partial<Record<keyof GhostexSettings, unknown>> = {};
      for (const key of Object.keys(fresh.patch) as (keyof GhostexSettings)[]) {
        before[key] = current[key];
      }
      patchSettings(fresh.patch);
      setPreview(fresh);
      setStatus({
        kind: 'applied',
        applied: { machineId: target.id, computer: name, themeName: fresh.themeName, before: before as Partial<GhostexSettings> },
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message.trim()
          : `Could not read ${name}'s look.`;
      setStatus({ kind: 'error', message });
    }
  }, [target, online, name, patchSettings]);

  const undo = (): void => {
    if (status.kind !== 'applied') return;
    patchSettings(status.applied.before);
    setStatus({ kind: 'undone', machineId: status.applied.machineId });
  };

  if (target === null) {
    return (
      <SettingsSearchAnchor label="Use a computer's look">
        <View style={[settingsStyles.row, settingsStyles.rowDisabled]}>
          <ComputerIcon />
          <View style={settingsStyles.linkText}>
            <Text style={settingsStyles.linkTitle}>Use a computer&apos;s look</Text>
            <Text style={settingsStyles.linkDescription}>Connect a computer first, then copy its colours here.</Text>
          </View>
        </View>
      </SettingsSearchAnchor>
    );
  }

  const matches = preview !== null && phoneMatches(settings, preview.patch);
  const applying = status.kind === 'applying';
  const enabled = asks || online;
  const description =
    status.kind === 'applied'
      ? `Now using ${status.applied.computer}'s look${status.applied.themeName !== 'Custom' ? ` (${status.applied.themeName})` : ''}. Your fonts and text size stayed.`
      : status.kind === 'undone'
        ? "This phone's earlier colours are back."
        : status.kind === 'error'
          ? status.message
          : asks
            ? "Copies a computer's colours and artwork to this phone. Your fonts and text size stay."
            : !online
            ? `${name} is offline. Connect to it to copy its colours.`
            : matches
              ? `This phone already uses ${name}'s colours.`
              : `Copies ${name}'s colours and artwork to this phone. Your fonts and text size stay.`;

  const body = (
    <>
      <ComputerIcon />
      <View style={settingsStyles.linkText}>
        <Text style={settingsStyles.linkTitle} numberOfLines={1}>
          {asks ? "Use a computer's look" : `Use ${name}'s look`}
        </Text>
        <Text
          style={[
            settingsStyles.linkDescription,
            status.kind === 'applied' && settingsStyles.linkDescriptionAccent,
            status.kind === 'error' && { color: appearance.danger },
          ]}
        >
          {description}
        </Text>
      </View>
    </>
  );

  return (
    <>
      <SettingsSearchAnchor label="Use a computer's look">
        {status.kind === 'applied' ? (
          // A plain row once applied, so Undo is its own button for VoiceOver and TalkBack (a button inside a
          // button is read as one).
          <View style={settingsStyles.row}>
            {body}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Undo, put back this phone's colours`}
              hitSlop={8}
              onPress={undo}
              style={({ pressed }) => [
                styles.undo,
                { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
              ]}
            >
              <Text style={[styles.undoText, { color: appearance.foreground }]}>Undo</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={asks ? "Use a computer's look" : `Use ${name}'s look`}
            accessibilityHint="Copies the computer's colours to this phone. Fonts and text size stay."
            accessibilityState={{ disabled: !enabled || applying, busy: applying }}
            disabled={!enabled || applying}
            onPress={() => (asks ? ask() : void apply())}
            style={({ pressed }) => [
              settingsStyles.row,
              !enabled && settingsStyles.rowDisabled,
              pressed && settingsStyles.rowPressed,
            ]}
          >
            {body}
            {applying ? (
              <ActivityIndicator size="small" color={appearance.muted} />
            ) : asks ? (
              <Chevron down />
            ) : preview !== null ? (
              <View style={[styles.swatch, { borderColor: colorWithOpacity(appearance.foreground, 18) }]}>
                <View style={[styles.swatchSide, { backgroundColor: preview.sidebar }]} />
                <View style={[styles.swatchMain, { backgroundColor: preview.workArea }]}>
                  <View style={[styles.swatchAccent, { backgroundColor: preview.accent }]} />
                </View>
              </View>
            ) : null}
          </Pressable>
        )}
      </SettingsSearchAnchor>
      <CopyComputerThemeSheet visible={asking} onClose={() => setAsking(false)} onCopied={copiedInSheet} />
    </>
  );
}

function ComputerIcon() {
  const appearance = useAppearance();
  return (
    <View style={[styles.iconBox, { backgroundColor: appearance.cardActive, borderColor: appearance.border }]}>
      <Glyph name="device-desktop" size={17} color={appearance.foreground} />
    </View>
  );
}

const styles = StyleSheet.create({
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: GhostexStrokeWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: {
    width: 48,
    height: 28,
    borderRadius: 6,
    borderWidth: GhostexStrokeWidth,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  swatchSide: {
    width: '34%',
    height: '100%',
  },
  swatchMain: {
    flex: 1,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    padding: 4,
  },
  swatchAccent: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  undo: {
    borderRadius: GhostexRadii.row,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  undoText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
