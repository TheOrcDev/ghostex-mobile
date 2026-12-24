/**
 * Mobile Resources sheet: parity with the desktop minimal Resources popup (`W582`, `Q1778`–`Q1781`,
 * `Q1787`–`Q1789`), rendered in Ghostex's native-feeling `DialogSheet`. JS-only OTA compatible.
 *
 * CDXC:Mobile 2026-12-24 DECISION: User picked "Fill the empty space in Resources": a row that doesn't open has an icon
 * of what it is where the others have their arrow, and every button is a full finger wide.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Glyph, type GlyphName } from '../../chat/native/cards/icons';
import { showToast } from '../common/appToast';
import { HostedDialogSheet } from '../common/dialog/AlertHost';
import { ComputerLoadCopy } from '../../copy';
import { snoozeComputerLoad } from '../../machines/computerLoad';
import { startComputerLoadFix } from '../../machines/computerLoadFix';
import {
  closeComputerResourcesSheet,
  formatMbCompact,
  readComputerResources,
  runComputerResourcesAction,
  useComputerResourcesSheetStore,
  type ResourceRow,
  type ResourcesSnapshot,
} from '../../machines/computerResources';
import { GhostexRadii } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

const VISIBLE_AGENTS_COLLAPSED = 3;
const KIND_ICON: Record<ResourceRow['kind'], GlyphName> = {
  tmp: 'folder',
  build: 'package',
  app: 'window',
  agent: 'robot',
  orphan: 'terminal-2',
};

export function ComputerResourcesSheet() {
  const machineId = useComputerResourcesSheetStore((state) => state.machineId);
  const computerName = useComputerResourcesSheetStore((state) => state.computerName);
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  const [snapshot, setSnapshot] = useState<ResourcesSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [moreAgentsOpen, setMoreAgentsOpen] = useState(false);
  const [pendingRow, setPendingRow] = useState<Record<string, string>>({});
  const [doneRow, setDoneRow] = useState<Record<string, string>>({});
  const [confirmSleepId, setConfirmSleepId] = useState<string | null>(null);
  const [sleepingIdle, setSleepingIdle] = useState(false);

  const load = useCallback(
    async (fresh: boolean) => {
      if (machineId === null) return;
      setLoading(true);
      setError(null);
      const res = await readComputerResources(machineId, fresh);
      setLoading(false);
      if (res.ok) {
        setSnapshot(res.snapshot);
      } else if (res.unsupported) {
        // Older computer without `/api/readResources`: fall back cleanly to the fix chat.
        const fallbackId = machineId;
        closeComputerResourcesSheet();
        void startComputerLoadFix(fallbackId);
      } else {
        setError(res.error);
      }
    },
    [machineId],
  );

  useEffect(() => {
    if (machineId === null) {
      setSnapshot(null);
      setError(null);
      setExpanded({});
      setMoreAgentsOpen(false);
      setPendingRow({});
      setDoneRow({});
      setConfirmSleepId(null);
      return;
    }
    void load(false);
  }, [machineId, load]);

  const handleStopBuild = async (row: ResourceRow) => {
    if (machineId === null || pendingRow[row.id]) return;
    setPendingRow((p) => ({ ...p, [row.id]: 'Stopping…' }));
    const res = await runComputerResourcesAction(machineId, {
      action: 'stopBuild',
      label: row.title,
      members: row.members ?? [],
      projectId: row.ownerProjectId ?? undefined,
      sessionId: row.ownerSessionId ?? undefined,
    });
    setPendingRow((p) => {
      const next = { ...p };
      delete next[row.id];
      return next;
    });
    if (res.ok) {
      const stoppedCount = typeof res.result.stoppedCount === 'number' ? res.result.stoppedCount : 0;
      const stillRunning = typeof res.result.stillRunning === 'number' ? res.result.stillRunning : 0;
      const bytes = typeof res.result.freedBytes === 'number' ? res.result.freedBytes : 0;
      if (stillRunning > 0) {
        showToast(`Stopped ${stoppedCount} processes; ${stillRunning} still running`);
      } else if (stoppedCount === 0) {
        showToast('Build already finished');
      } else {
        const mb = bytes > 0 ? bytes / (1024 * 1024) : row.memoryMb;
        setDoneRow((d) => ({ ...d, [row.id]: `Stopped · ${formatMbCompact(mb)} freed` }));
      }
      void load(true);
    }
  };

  const handleCleanTmp = async (row: ResourceRow) => {
    if (machineId === null || pendingRow[row.id]) return;
    setPendingRow((p) => ({ ...p, [row.id]: 'Cleaning…' }));
    const res = await runComputerResourcesAction(machineId, { action: 'cleanTmp' });
    setPendingRow((p) => {
      const next = { ...p };
      delete next[row.id];
      return next;
    });
    if (res.ok) {
      const bytes = typeof res.result.freedBytes === 'number' ? res.result.freedBytes : 0;
      setDoneRow((d) => ({ ...d, [row.id]: `${formatMbCompact(bytes / (1024 * 1024))} cleaned` }));
      void load(true);
    }
  };

  const handleRestartAgent = async (row: ResourceRow) => {
    if (machineId === null || pendingRow[row.id] || !row.ownerProjectId || !row.ownerSessionId) return;
    setPendingRow((p) => ({ ...p, [row.id]: 'Restarting…' }));
    const res = await runComputerResourcesAction(machineId, {
      action: 'restartAgent',
      projectId: row.ownerProjectId,
      sessionId: row.ownerSessionId,
      leftoverMembers: row.members ?? [],
    });
    setPendingRow((p) => {
      const next = { ...p };
      delete next[row.id];
      return next;
    });
    if (res.ok) {
      setDoneRow((d) => ({ ...d, [row.id]: 'Restarted' }));
      void load(true);
    }
  };

  const handleSleepSession = async (row: ResourceRow) => {
    if (machineId === null || pendingRow[row.id] || !row.ownerProjectId || !row.ownerSessionId) return;
    const confirmed = confirmSleepId === row.id;
    if (row.nativeChat && row.hasActiveBuild && !confirmed) {
      setConfirmSleepId(row.id);
      return;
    }
    setConfirmSleepId(null);
    setPendingRow((p) => ({ ...p, [row.id]: 'Sleeping…' }));
    const res = await runComputerResourcesAction(machineId, {
      action: 'sleepSession',
      projectId: row.ownerProjectId,
      sessionId: row.ownerSessionId,
      confirmed,
    });
    setPendingRow((p) => {
      const next = { ...p };
      delete next[row.id];
      return next;
    });
    if (res.ok) {
      if (res.result.needsConfirm === true) {
        setConfirmSleepId(row.id);
        showToast('Active build running — tap Sleep again to confirm');
      } else if (res.result.slept === false) {
        showToast('Agent stayed awake');
        void load(true);
      } else {
        setDoneRow((d) => ({ ...d, [row.id]: `Asleep · ${formatMbCompact(row.memoryMb)} freed` }));
        void load(true);
      }
    }
  };

  const handleSleepIdle = async () => {
    if (machineId === null || sleepingIdle) return;
    setSleepingIdle(true);
    const res = await runComputerResourcesAction(machineId, { action: 'sleepIdle' });
    setSleepingIdle(false);
    if (res.ok) {
      const count = typeof res.result.sleptCount === 'number' ? res.result.sleptCount : 0;
      const mb = typeof res.result.estimatedFreedMb === 'number' ? res.result.estimatedFreedMb : 0;
      if (count > 0) {
        showToast(`${count} idle ${count === 1 ? 'agent' : 'agents'} asleep · ${formatMbCompact(mb)} freed`);
      } else {
        showToast('No idle agents to sleep');
      }
      void load(true);
    }
  };

  const handleSnooze2h = async () => {
    if (machineId === null) return;
    const host = snapshot?.machine.computerName || computerName || 'this computer';
    await snoozeComputerLoad(machineId, host, 120);
    showToast(ComputerLoadCopy.snoozed);
    closeComputerResourcesSheet();
  };

  const handleAskAgent = () => {
    if (machineId === null) return;
    const id = machineId;
    closeComputerResourcesSheet();
    void startComputerLoadFix(id);
  };

  const machine = snapshot?.machine;
  const hostTitle = machine?.computerName || computerName || 'Resources';
  const fillPct =
    machine != null && machine.totalRamMb > 0
      ? Math.min(100, Math.max(0, ((machine.usedRamMb || machine.appsAndAgentsMb) / machine.totalRamMb) * 100))
      : 0;
  const amber = appearance.light ? '#a8790a' : '#d2a024';

  const sections = useMemo(() => {
    if (snapshot == null) return [];
    const byKind = (k: ResourceRow['kind']) => snapshot.rows.filter((r) => r.kind === k);
    const out: { label: string; rows: ResourceRow[]; extra?: ResourceRow[] }[] = [];
    const tmp = byKind('tmp');
    if (tmp.length > 0) out.push({ label: 'Temporary files', rows: tmp });
    const builds = byKind('build');
    if (builds.length > 0) out.push({ label: 'Builds', rows: builds });
    const apps = byKind('app');
    if (apps.length > 0) out.push({ label: 'Apps', rows: apps });
    const agents = snapshot.rows.filter((r) => r.kind === 'agent' || r.kind === 'orphan');
    if (agents.length > 0) {
      out.push({
        label: 'Agents',
        rows: agents.slice(0, VISIBLE_AGENTS_COLLAPSED),
        extra: agents.slice(VISIBLE_AGENTS_COLLAPSED),
      });
    }
    return out;
  }, [snapshot]);

  const renderRow = (row: ResourceRow) => {
    const pend = pendingRow[row.id];
    const done = doneRow[row.id];
    const isExp = row.children.length > 0 && !done;
    const isOpen = isExp && expanded[row.id] === true;
    const subtitle =
      pend ??
      done ??
      (confirmSleepId === row.id ? 'Active build running — tap Sleep again to confirm' : row.subtitle);

    return (
      <View
        key={row.id}
        style={[styles.rowCard, pend ? styles.dimmed : null, done ? styles.doneCard : null]}
      >
        <Pressable
          style={styles.rowHeader}
          disabled={!isExp}
          onPress={() => setExpanded((e) => ({ ...e, [row.id]: !e[row.id] }))}
        >
          <View style={styles.chevSlot}>
            {isExp ? (
              <Glyph name={isOpen ? 'chevron-down' : 'chevron-right'} size={16} color={appearance.muted} />
            ) : (
              <Glyph name={KIND_ICON[row.kind]} size={19} color={appearance.muted} />
            )}
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {row.title}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
          {!pend && !done ? (
            <View style={styles.actionRail}>
              {row.canCleanTmp ? (
                <Pressable
                  accessibilityLabel="Clean safe files"
                  onPress={() => void handleCleanTmp(row)}
                  style={styles.iconBtn}
                >
                  <Glyph name="trash" size={18} color={appearance.foreground} />
                </Pressable>
              ) : null}
              {row.canStopBuild ? (
                <Pressable
                  accessibilityLabel="Stop build"
                  onPress={() => void handleStopBuild(row)}
                  style={styles.iconBtn}
                >
                  <Glyph name="player-stop" size={18} color={appearance.danger} />
                </Pressable>
              ) : null}
              {row.canRestartAgent ? (
                <Pressable
                  accessibilityLabel="Restart agent"
                  onPress={() => void handleRestartAgent(row)}
                  style={styles.iconBtn}
                >
                  <Glyph name="refresh" size={18} color={appearance.foreground} />
                </Pressable>
              ) : null}
              {row.canSleep ? (
                <Pressable
                  accessibilityLabel="Sleep agent"
                  onPress={() => void handleSleepSession(row)}
                  style={styles.iconBtn}
                >
                  <Glyph name="moon" size={18} color={appearance.foreground} />
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {!done || row.kind === 'tmp' ? (
            <View style={styles.ramChip}>
              <Text style={styles.ramText}>{formatMbCompact(row.memoryMb)}</Text>
            </View>
          ) : null}
        </Pressable>
        {isOpen ? (
          <View style={styles.childrenBox}>
            {row.children.map((child, idx) => (
              <View key={`${row.id}-c-${idx}`} style={styles.childRow}>
                <Text style={styles.childLabel} numberOfLines={1}>
                  {child.label}
                  {child.pid != null ? `  pid ${child.pid}` : child.subtitle ? `  ${child.subtitle}` : ''}
                </Text>
                <Text style={styles.childRam}>{formatMbCompact(child.memoryMb)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <HostedDialogSheet
      visible={machineId !== null}
      onDismiss={closeComputerResourcesSheet}
      accessibilityLabel={`Resources on ${hostTitle}`}
    >
      <View style={styles.sheet}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Glyph name="device-desktop" size={18} color={appearance.foreground} />
            <Text style={styles.title} numberOfLines={1}>
              {hostTitle}
            </Text>
            {machine?.memoryTight ? <View style={[styles.dot, { backgroundColor: amber }]} /> : null}
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityLabel="Sleep idle agents"
              disabled={!machine || machine.idleSleepCount === 0 || sleepingIdle}
              onPress={() => void handleSleepIdle()}
              style={[
                styles.headerBtn,
                !machine || machine.idleSleepCount === 0 || sleepingIdle ? styles.btnDisabled : null,
              ]}
            >
              <Glyph name="moon" size={18} color={appearance.foreground} />
            </Pressable>
            <Pressable
              accessibilityLabel="Refresh"
              onPress={() => void load(true)}
              style={styles.headerBtn}
            >
              <Glyph name="refresh" size={18} color={appearance.foreground} />
            </Pressable>
            <Pressable
              accessibilityLabel="Close"
              onPress={closeComputerResourcesSheet}
              style={styles.headerBtn}
            >
              <Glyph name="x" size={18} color={appearance.foreground} />
            </Pressable>
          </View>
        </View>

        <View style={styles.meterTrack}>
          <View style={[styles.meterFill, { width: `${fillPct}%` }]} />
        </View>

        {machine != null ? (
          <View style={styles.summaryRow}>
            <Text style={styles.summaryText}>
              {formatMbCompact(machine.appsAndAgentsMb)} / {formatMbCompact(machine.totalRamMb)}
              {machine.swapUsedMb >= 64 ? ` · swap ${formatMbCompact(machine.swapUsedMb)}` : ''}
              {machine.tmpfsIsRam && machine.tmpfsMb >= 64
                ? ` · /tmp ${formatMbCompact(machine.tmpfsMb)}`
                : ''}
            </Text>
            <Text style={styles.summaryMuted}>
              {formatMbCompact(machine.availableRamMb)} free
            </Text>
          </View>
        ) : null}

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {loading && snapshot === null ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={appearance.muted} />
              <Text style={styles.mutedLine}>Reading real memory usage…</Text>
            </View>
          ) : error !== null && snapshot === null ? (
            <View style={styles.centerBox}>
              <Text style={styles.mutedLine}>{error}</Text>
            </View>
          ) : (
            sections.map((sec) => {
              const totalMb = [...sec.rows, ...(sec.extra ?? [])].reduce((s, r) => s + r.memoryMb, 0);
              const extraCount = sec.extra?.length ?? 0;
              const extraMb = (sec.extra ?? []).reduce((s, r) => s + r.memoryMb, 0);
              return (
                <View key={sec.label} style={styles.section}>
                  <View style={styles.secHead}>
                    <Text style={styles.secLabel}>{sec.label}</Text>
                    <Text style={styles.secSum}>{formatMbCompact(totalMb)}</Text>
                  </View>
                  <View style={styles.rowsStack}>
                    {sec.rows.map(renderRow)}
                    {moreAgentsOpen && sec.extra ? sec.extra.map(renderRow) : null}
                    {extraCount > 0 ? (
                      <Pressable
                        onPress={() => setMoreAgentsOpen((v) => !v)}
                        style={styles.moreRow}
                      >
                        <Glyph
                          name={moreAgentsOpen ? 'chevron-down' : 'chevron-right'}
                          size={13}
                          color={appearance.muted}
                        />
                        <Text style={styles.moreLabel}>
                          {moreAgentsOpen ? 'Show fewer' : `${extraCount} more`}
                        </Text>
                        <Text style={styles.moreRam}>{formatMbCompact(extraMb)}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        <View style={styles.footer}>
          {machine?.memoryTight ? (
            <Pressable style={styles.footerBtn} onPress={() => void handleSnooze2h()}>
              <Text style={styles.footerBtnText}>Snooze 2h</Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.footerBtn} onPress={handleAskAgent}>
            <Text style={styles.footerBtnText}>Ask an agent…</Text>
          </Pressable>
        </View>
      </View>
    </HostedDialogSheet>
  );
}

const createStyles = (a: Appearance) =>
  StyleSheet.create({
    sheet: { maxHeight: 560, paddingBottom: 8 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
    },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 },
    title: { fontSize: 15, fontWeight: '700', color: a.foreground, flexShrink: 1 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    headerBtn: {
      width: 44,
      height: 44,
      borderRadius: GhostexRadii.control,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: a.neutralFill,
    },
    btnDisabled: { opacity: 0.4 },
    meterTrack: { height: 3, backgroundColor: a.border, width: '100%' },
    meterFill: { height: '100%', backgroundColor: a.muted },
    summaryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: a.border,
    },
    summaryText: { fontSize: 12, color: a.foreground, fontWeight: '500' },
    summaryMuted: { fontSize: 12, color: a.muted },
    scroll: { maxHeight: 400 },
    scrollContent: { paddingVertical: 12, gap: 12 },
    centerBox: { alignItems: 'center', paddingVertical: 28, gap: 8 },
    mutedLine: { fontSize: 13, color: a.muted },
    section: { gap: 6 },
    secHead: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2 },
    secLabel: { fontSize: 13, fontWeight: '600', color: a.muted },
    secSum: { fontSize: 12, color: a.muted },
    rowsStack: { gap: 7 },
    rowCard: {
      borderRadius: GhostexRadii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: a.border,
      backgroundColor: a.card,
      overflow: 'hidden',
    },
    dimmed: { opacity: 0.35 },
    doneCard: { opacity: 0.55 },
    rowHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 60,
      paddingLeft: 12,
      paddingRight: 10,
      paddingVertical: 7,
      gap: 10,
    },
    chevSlot: { width: 20, alignItems: 'center' },
    rowText: { flex: 1, minWidth: 0, gap: 2 },
    rowTitle: { fontSize: 14, fontWeight: '600', color: a.foreground },
    rowSub: { fontSize: 12, color: a.muted },
    // Bare icons, so a chat's name keeps the room (the filled buttons cut it off).
    actionRail: { flexDirection: 'row', alignItems: 'center' },
    iconBtn: {
      width: 44,
      height: 44,
      borderRadius: GhostexRadii.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ramChip: {
      minWidth: 50,
      alignItems: 'flex-end',
    },
    ramText: { fontSize: 13, fontWeight: '600', color: a.foreground },
    childrenBox: {
      paddingLeft: 42,
      paddingRight: 10,
      paddingBottom: 8,
      gap: 4,
    },
    childRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    childLabel: { flex: 1, fontSize: 12, color: a.muted },
    childRam: { fontSize: 12, color: a.foreground },
    moreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      height: 44,
      borderRadius: GhostexRadii.row,
    },
    moreLabel: { flex: 1, fontSize: 13, color: a.muted },
    moreRam: { fontSize: 12, color: a.muted },
    footer: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
      paddingTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: a.border,
    },
    footerBtn: {
      minHeight: 44,
      paddingHorizontal: 16,
      justifyContent: 'center',
      borderRadius: GhostexRadii.control,
      backgroundColor: a.neutralFill,
    },
    footerBtnText: { fontSize: 14, fontWeight: '500', color: a.foreground },
  });
