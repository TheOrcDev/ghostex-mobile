/**
 * A computer's activity log over the Notifications list: what the "Check this was you" cards are about. The bell on
 * the computer opens the same log in Settings > Permissions. Read only: Remove device stays on the card.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Masked } from '../broadcast/Masked';
import BottomSheet from '../components/common/BottomSheet';
import { NoticeCard } from '../components/common/NoticeCard';
import { SetupButton, StatusDot } from '../components/onboarding/SetupPrimitives';
import { ActivityLogCopy } from '../copy/activityLog';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import { GhostexStrokeWidth } from '../theme/palette';
import { useAppearance } from '../theme/useAppearance';
import { readActivityLog, type ActivityEntry, type ActivityLog } from './activityLog';

function outcomeWords(outcome: string): string {
  const words: Readonly<Record<string, string>> = ActivityLogCopy.outcomes;
  return words[outcome] ?? ActivityLogCopy.outcomes.recorded;
}

/** "Done · Asked by Pixel 9 · … · 24 Dec, 14:46", in the computer's order. */
function entryDetail(entry: ActivityEntry): string {
  const when = new Date(entry.atMs).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return [
    outcomeWords(entry.outcome),
    entry.askedBy === null ? null : `${ActivityLogCopy.askedBy} ${entry.askedBy}`,
    entry.target,
    entry.reason,
    when,
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

export default function ActivityLogSheet({ machineId, onClose }: { machineId: string | null; onClose: () => void }) {
  const appearance = useAppearance();
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId));
  const [log, setLog] = useState<ActivityLog | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    if (machine === undefined) return undefined;
    let live = true;
    setLog(null);
    void readActivityLog(machine)
      .catch((): ActivityLog => ({ kind: 'failed' }))
      .then((read) => {
        if (live) setLog(read);
      });
    return () => {
      live = false;
    };
    // The record's identity changes with every list refresh; its id names the computer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine?.id, attempt]);

  const dot = (outcome: string) =>
    outcome === 'done' || outcome === 'approved'
      ? appearance.connected
      : outcome === 'pending' || outcome === 'refused' || outcome === 'failed'
        ? appearance.danger
        : appearance.muted;

  return (
    <BottomSheet visible={machineId !== null} onClose={onClose}>
      <View style={styles.header}>
        <View style={styles.titles}>
          <Text accessibilityRole="header" style={[styles.title, { color: appearance.foreground }]}>
            {ActivityLogCopy.title}
          </Text>
          {machine !== undefined ? (
            <Text style={[styles.detail, { color: appearance.muted }]}>
              <Masked text={machineDisplayLabel(machine)} />
            </Text>
          ) : null}
        </View>
        <SetupButton small label={ActivityLogCopy.close} onPress={onClose} />
      </View>
      {log === null ? (
        <View style={styles.reading}>
          <ActivityIndicator size="small" color={appearance.muted} />
          <Text style={[styles.detail, { color: appearance.muted }]}>{ActivityLogCopy.reading}</Text>
        </View>
      ) : log.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title={ActivityLogCopy.failedTitle}
          detail={ActivityLogCopy.failed}
          action={{ label: ActivityLogCopy.tryAgain, onPress: retry }}
        />
      ) : log.kind === 'older' ? (
        <NoticeCard title={ActivityLogCopy.olderTitle} detail={ActivityLogCopy.older} />
      ) : (
        <>
          {log.changed ? (
            <NoticeCard tone="error" title={ActivityLogCopy.changedTitle} detail={ActivityLogCopy.changed} />
          ) : null}
          {log.entries.length === 0 ? (
            <Text style={[styles.detail, { color: appearance.muted }]}>{ActivityLogCopy.empty}</Text>
          ) : null}
          {log.entries.map((entry, index) => (
            <View
              key={entry.key}
              style={[
                styles.entry,
                index > 0 && { borderTopWidth: GhostexStrokeWidth, borderTopColor: appearance.border },
              ]}
            >
              <View style={styles.dot}>
                <StatusDot color={dot(entry.outcome)} />
              </View>
              <View style={styles.titles}>
                <Text style={[styles.summary, { color: appearance.foreground }]}>
                  <Masked text={entry.summary.length > 0 ? entry.summary : ActivityLogCopy.untitled} />
                </Text>
                <Text style={[styles.detail, { color: appearance.muted }]}>
                  <Masked text={entryDetail(entry)} />
                </Text>
              </View>
            </View>
          ))}
        </>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  titles: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 17, fontWeight: '600' },
  reading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 16 },
  entry: { flexDirection: 'row', gap: 10, paddingVertical: 10 },
  // Beside the first line of the entry.
  dot: { paddingTop: 6 },
  summary: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  detail: { fontSize: 12.5, lineHeight: 17 },
});
