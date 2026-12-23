/**
 * The Connections sheet: every computer's link, problems first. Computers with the same problem share one box that
 * names it and says what to do once (src/components/sessions/connectionProblems.ts); each computer is a slim row with
 * its live route; the computers that are fine sit in a quiet list below. Opened from the Sessions screen's line about
 * a computer with a problem, or from a computer tab that has one; Logs and Connection settings sit at its foot.
 *
 * CDXC:RemoteMachines 2026-11-12 DECISION:
 * User (Q2740, Q2742): a computer that can't connect shows its own icon red, "and when they click we show the panel
 * that explains the connection stuff and has a button i can click to go switch to tailscale app to enable it on my
 * phone", with Logs to copy or send; a bottom sheet, problems first, was picked over a small card under the icons.
 * Its card per computer was replaced by problem groups on 2026-12-06 (CDXC:RemoteMachines in connectionProblems.ts).
 */

import { useMemo, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import { ConnectionsCopy } from '../../copy';
import { recentDropCount, latestRoundTrip } from '../../machines/connectionHealthModel';
import { machineName } from '../../machines/store';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { GhostexPalette, GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useFoldSheetMaxHeight } from '../common/foldAvoidance';
import { useModalSafeArea } from '../common/modalSafeArea';
import { SetupButton } from '../onboarding/SetupPrimitives';
import { ComputerIconGlyph } from './ComputerIconGlyph';
import { isDemoMachine } from '../../demo/identity';
import { groupConnectionEntries, type ProblemGroup } from './connectionProblems';
import { CloudGlyph, RefreshGlyph, SettingsGlyph } from './icons';
import { SpinningLoader } from './MachineTabs';
import type { ConnectionEntry } from './useConnectionEntries';
import type { LinkStatus } from '../../machines/linkStatus';
import { EasyConnectFallbackSwitch } from '../../screens/machine-form/EasyConnectFallbackSwitch';
import SheetBackdrop from '../common/SheetBackdrop';

export type ConnectionsSheetProps = {
  entries: readonly ConnectionEntry[];
  onClose: () => void;
  onRetry: (machineId: string) => void;
  onOpenTailscale: () => void;
  onRemoteSettings: (machineId: string) => void;
  /** Opens the Logs sheet; `machineId` is the computer it was opened from, null from the foot. */
  onLogs: (machineId: string | null) => void;
  onConnectionSettings: () => void;
  onDeviceChecks: () => void;
};

/**
 * The colour of a computer's link: the dot on its icon in the sheet and its icon in Settings › Connection. The status
 * hue itself (`dangerHue`, the working and connected greens), not the text colours (`danger`, `working`, `connected`)
 * that are lightened until they read as text, which left icons and dots near white on dark art themes.
 */
export function linkStatusColor(status: LinkStatus, appearance: Appearance): string {
  switch (status) {
    case 'failed':
      return appearance.dangerHue;
    case 'slow':
      return GhostexPalette.STATUS_WORKING;
    case 'connected':
      return GhostexPalette.STATUS_CONNECTED;
    default:
      return appearance.muted;
  }
}

/** A computer's icon in its link's colour (the cloud while its icon is unknown). */
export function LinkIcon({ entry, size, color }: { entry: ConnectionEntry; size: number; color: string }) {
  return entry.iconDrawing !== undefined ? (
    <ComputerIconGlyph drawing={entry.iconDrawing} size={size} color={color} />
  ) : (
    <CloudGlyph size={size} color={color} />
  );
}

/** The buttons a problem group's heading carries, and what each computer row's own button does. */
type GroupActions = {
  heading: { label: string; variant: 'primary' | 'secondary'; onPress: () => void; busyLabel?: string } | null;
  row: 'remoteSettings' | 'retry';
};

export default function ConnectionsSheet({
  entries,
  onClose,
  onRetry,
  onOpenTailscale,
  onRemoteSettings,
  onLogs,
  onConnectionSettings,
  onDeviceChecks,
}: ConnectionsSheetProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const safe = useModalSafeArea();
  const foldMaxHeight = useFoldSheetMaxHeight({ avoidsKeyboard: false });
  const counts = {
    failed: entries.filter((entry) => entry.status === 'failed').length,
    slow: entries.filter((entry) => entry.status === 'slow').length,
    fine: entries.filter((entry) => entry.status === 'connected').length,
  };
  const { groups, fine } = groupConnectionEntries(entries);
  const now = Date.now();

  const actionsFor = (group: ProblemGroup): GroupActions => {
    const many = group.entries.length > 1;
    const retryEach = () => group.entries.forEach((entry) => onRetry(entry.machine.id));
    switch (group.kind) {
      case 'tailscaleOff':
        return {
          heading: { label: ConnectionsCopy.openTailscale, variant: 'primary', onPress: onOpenTailscale },
          row: 'remoteSettings',
        };
      case 'slow':
        return {
          heading: {
            label: ConnectionsCopy.sendLogs,
            variant: 'secondary',
            onPress: () => onLogs(many ? null : group.entries[0].machine.id),
          },
          row: 'retry',
        };
      case 'busy':
        return {
          heading: {
            label: many ? ConnectionsCopy.resetAll : ConnectionsCopy.resetConnection,
            variant: 'primary',
            onPress: retryEach,
            busyLabel: ConnectionsCopy.retrying,
          },
          row: 'remoteSettings',
        };
      default:
        return {
          heading: {
            label: many ? ConnectionsCopy.retryAll : ConnectionsCopy.retry,
            variant: 'primary',
            onPress: retryEach,
            busyLabel: ConnectionsCopy.retrying,
          },
          row: 'remoteSettings',
        };
    }
  };

  /** The sentence under a group's title: what to do (a slow computer alone also says how slow). */
  const fixFor = (group: ProblemGroup): string => {
    if (group.kind === 'other') return group.reason ?? '';
    const words = ConnectionsCopy.problems[group.kind];
    const many = group.entries.length > 1;
    if (group.kind === 'slow' && !many) {
      const entry = group.entries[0];
      const roundTrip = latestRoundTrip(entry.health);
      const measure =
        entry.health?.slowReason === 'drops' || roundTrip === null
          ? ConnectionsCopy.slowDrops(Math.max(recentDropCount(entry.health, now), 2))
          : ConnectionsCopy.slowRoundTrip(roundTrip);
      return `${measure} ${words.one}`;
    }
    return many ? words.many : words.one;
  };

  const icon = (entry: ConnectionEntry, dotBorder: string) =>
    entry.status === 'connecting' ? (
      <SpinningLoader color={appearance.mutedGlyph} size={20} />
    ) : (
      <View style={styles.icon}>
        <LinkIcon entry={entry} size={20} color={appearance.foreground} />
        <View
          style={[styles.dot, { backgroundColor: linkStatusColor(entry.status, appearance), borderColor: dotBorder }]}
        />
      </View>
    );

  const row = (entry: ConnectionEntry, first: boolean, trailing: GroupActions['row'] | null) => {
    const name = machineName(entry.machine);
    const quietStatus =
      entry.status === 'connecting' || entry.status === 'notConnected'
        ? `${ConnectionsCopy.status[entry.status]} · `
        : '';
    return (
      <View key={entry.machine.id}>
        <View style={[styles.row, first ? null : styles.rowDivider]}>
          {icon(entry, appearance.card)}
          <View style={styles.rowMain}>
            <Text numberOfLines={1} style={styles.rowName}>
              {name}
            </Text>
            <Text numberOfLines={1} style={styles.rowRoute}>
              {quietStatus}
              <Masked text={entry.route} />
            </Text>
          </View>
          {trailing === 'remoteSettings' ? (
            <IconButton
              label={ConnectionsCopy.remoteSettingsFor(name)}
              onPress={() => onRemoteSettings(entry.machine.id)}
            >
              <SettingsGlyph size={15} color={appearance.foreground} />
            </IconButton>
          ) : trailing === 'retry' ? (
            <IconButton
              label={ConnectionsCopy.retryFor(name)}
              busy={entry.retrying}
              onPress={() => onRetry(entry.machine.id)}
            >
              <RefreshGlyph size={15} color={appearance.foreground} />
            </IconButton>
          ) : null}
        </View>
        {/* Fall back to Easy Connect for this computer (CDXC:RemotePairing 2026-11-13 in
            machines/easyConnectRoute.ts), one line; nothing for a computer that can't. */}
        <EasyConnectFallbackSwitch
          compact
          machine={entry.machine}
          name={name}
          containerStyle={styles.fallback}
          style={styles.fallbackRow}
        />
      </View>
    );
  };

  const group = (problem: ProblemGroup) => {
    const actions = actionsFor(problem);
    const heading = actions.heading;
    const title =
      problem.kind === 'other' ? ConnectionsCopy.problems.other.title : ConnectionsCopy.problems[problem.kind].title;
    return (
      <View key={`${problem.kind}:${problem.reason ?? ''}`} style={styles.box}>
        <View style={styles.groupHead}>
          <View style={styles.groupHeadText}>
            <Text accessibilityRole="header" style={styles.groupTitle}>
              {title}
            </Text>
            <Text selectable={problem.kind === 'other'} style={styles.groupWhy}>
              <Masked text={fixFor(problem)} />
            </Text>
          </View>
          {heading !== null ? (
            <View style={{ alignSelf: 'flex-end', maxWidth: '100%' }}>
              <SetupButton
                small
                variant={heading.variant}
                label={heading.label}
                busy={heading.busyLabel !== undefined && problem.entries.some((entry) => entry.retrying)}
                busyLabel={heading.busyLabel}
                icon={
                  heading.busyLabel !== undefined ? <RefreshGlyph size={13} color={appearance.foreground} /> : undefined
                }
                onPress={heading.onPress}
              />
            </View>
          ) : null}
        </View>
        {problem.entries.map((entry) => row(entry, false, actions.row))}
      </View>
    );
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, safe.frame]}>
        <SheetBackdrop onPress={onClose} hasCloseButton={false} />
        <View
          style={[styles.sheet, safe.sheetFooter, foldMaxHeight !== undefined && { maxHeight: foldMaxHeight }]}
        >
          <View style={styles.grab} />
          <Text accessibilityRole="header" style={styles.title}>
            {ConnectionsCopy.title}
          </Text>
          <Text style={styles.summary}>{ConnectionsCopy.summary(counts)}</Text>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {groups.map(group)}
            {fine.length > 0 && groups.length > 0 ? (
              <Text style={styles.quietTitle}>
                {fine.every((entry) => entry.status === 'connected')
                  ? ConnectionsCopy.connectedList
                  : ConnectionsCopy.othersList}
              </Text>
            ) : null}
            {fine.length > 0 ? (
              <View style={styles.box}>{fine.map((entry, index) => row(entry, index === 0, null))}</View>
            ) : null}
          </ScrollView>
          {entries.some(({ machine }) => !isDemoMachine(machine)) ? (
            <View style={styles.foot}>
              <SetupButton label="Devices" onPress={onDeviceChecks} />
            </View>
          ) : null}
          <View style={styles.foot}>
            <SetupButton label={ConnectionsCopy.logs} onPress={() => onLogs(null)} />
            <SetupButton label={ConnectionsCopy.connectionSettings} onPress={onConnectionSettings} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** A square button with only a glyph (a row's Remote Settings or Retry); `label` is what a screen reader says. */
function IconButton({
  label,
  busy = false,
  onPress,
  children,
}: {
  label: string;
  busy?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const appearance = useAppearance();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 32,
        height: 32,
        borderRadius: GhostexRadii.control,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill,
      })}
    >
      {busy ? <SpinningLoader color={appearance.foreground} size={15} /> : children}
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: appearance.background,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      paddingTop: 8,
      paddingHorizontal: 14,
      maxHeight: '85%',
    },
    grab: {
      alignSelf: 'center',
      width: 36,
      height: 5,
      borderRadius: 3,
      backgroundColor: appearance.border,
      marginBottom: 10,
    },
    title: {
      color: appearance.foreground,
      fontSize: 17,
      fontWeight: '700',
    },
    summary: {
      color: appearance.muted,
      fontSize: 13,
      marginTop: 2,
    },
    list: {
      marginTop: 10,
    },
    listContent: {
      gap: 8,
      paddingBottom: 4,
    },
    box: {
      borderRadius: GhostexRadii.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      backgroundColor: appearance.card,
      overflow: 'hidden',
    },
    groupHead: {
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    groupHeadText: {
      alignSelf: 'stretch',
    },
    groupTitle: {
      color: appearance.foreground,
      fontSize: 15,
      fontWeight: '600',
    },
    groupWhy: {
      color: appearance.muted,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 2,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    rowDivider: {
      borderTopWidth: GhostexStrokeWidth,
      borderTopColor: appearance.border,
    },
    rowMain: {
      flex: 1,
      minWidth: 0,
    },
    rowName: {
      color: appearance.foreground,
      fontSize: 15,
      fontWeight: '500',
    },
    rowRoute: {
      color: appearance.muted,
      fontSize: 12,
      marginTop: 1,
    },
    icon: {
      width: 20,
      height: 20,
    },
    dot: {
      position: 'absolute',
      right: -4,
      bottom: -3,
      width: 12,
      height: 12,
      borderRadius: 6,
      borderWidth: 2,
    },
    fallback: {
      paddingLeft: 42,
      paddingRight: 12,
      paddingBottom: 10,
    },
    fallbackRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    quietTitle: {
      color: appearance.muted,
      fontSize: 12,
      fontWeight: '600',
      marginTop: 6,
      marginHorizontal: 2,
    },
    foot: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 12,
    },
  });
