/**
 * The Sessions screen's line about a computer that can't connect, is slow, or is still connecting after 5 s
 * (`machineNotice` and `noticeLine` in src/components/sessions/machineNotice.ts hold the rule). It is the only thing
 * above the tabs about computers, and only while one has a problem. It sits in the screen's flow, so the list moves
 * down for it and nothing ever covers its rows; its tap opens the Connections sheet
 * (src/components/sessions/ConnectionsSheet.tsx), which has the full reason, the fix, Retry and Logs.
 *
 * CDXC:RemoteMachines 2026-12-06 DECISION:
 * User: "I dont like seeing the machine icons on the top right here", then (Q717) "Show only on a problem": "Hide the
 * row completely while all computers are connected. If one goes offline, turns slow, or stalls while connecting, show
 * a single quiet alert line above the tabs that opens Connections on tap." Supersedes the 2026-11-12 row of computer
 * icons (Q2739) and the 2026-11-15 rule that left this line out while those icons showed.
 */

import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { noticeLine, type NoticeEntry } from '../../components/sessions/machineNotice';
import { SpinningLoader } from '../../components/sessions/MachineTabs';
import { WarningTriangleIcon } from '../../components/terminal/icons';
import { MachineNoticeCopy } from '../../copy';
import type { SidebarAppearance } from '../../theme/sidebarAppearance';
import { GhostexPalette, SetupPalette } from '../../theme/palette';
import { useWasmMaskedText } from '../../broadcast/wasmMask';

/** A computer connecting this long is said on the line; a quicker connect says nothing. */
const CONNECTING_SHOWN_AFTER_MS = 5_000;

const LINE_HEIGHT = 17;

/**
 * `entries` with each connecting computer left out until it has been connecting for 5 s.
 *
 * CDXC:RemoteMachines 2026-11-12 DECISION:
 * User (Q2739): the Sessions screen says nothing while everything works, and "Connecting to …" only if it takes more
 * than 5 s. Failures always show at once.
 */
export function useShownNotices(entries: readonly NoticeEntry[]): NoticeEntry[] {
  const since = useRef(new Map<string, number>());
  const [, setTick] = useState(0);
  const now = Date.now();
  const connecting = new Set(entries.filter(({ notice }) => notice.kind === 'connecting').map(({ machineId }) => machineId));
  for (const machineId of [...since.current.keys()]) if (!connecting.has(machineId)) since.current.delete(machineId);
  for (const machineId of connecting) if (!since.current.has(machineId)) since.current.set(machineId, now);
  const waiting = [...since.current.values()].filter((at) => now - at < CONNECTING_SHOWN_AFTER_MS);
  const nextDue = waiting.length === 0 ? null : Math.min(...waiting) + CONNECTING_SHOWN_AFTER_MS;
  useEffect(() => {
    if (nextDue === null) return;
    const timer = setTimeout(() => setTick((tick) => tick + 1), Math.max(0, nextDue - Date.now()) + 20);
    return () => clearTimeout(timer);
  }, [nextDue]);
  return entries.filter(
    ({ machineId, notice }) =>
      notice.kind !== 'connecting' || now - (since.current.get(machineId) ?? now) >= CONNECTING_SHOWN_AFTER_MS,
  );
}

/** The clock the "list from 2 min ago" part reads; ticks only while it is shown. */
export function useNoticeClock(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

/** The status row's line while a computer is failing, slow or connecting; null when there is nothing to say. */
export function MachineNoticeLine({
  entries,
  now,
  appearance,
  onPress,
}: {
  entries: readonly NoticeEntry[];
  now: number;
  appearance: SidebarAppearance;
  onPress: () => void;
}) {
  const line = noticeLine(entries, now);
  // A failure line carries the computer's title, which is `user@host` for an unnamed computer (machineDisplayLabel).
  const shownText = useWasmMaskedText(line?.text ?? '');
  if (line === null) return null;
  const failure = line.kind === 'failure';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shownText}
      accessibilityHint={MachineNoticeCopy.detailsHint}
      accessibilityLiveRegion="polite"
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed ? styles.pressed : null]}
    >
      {/* The mark sits in a box as tall as the first text line, centred in it, so it shares the text's centre line. */}
      <View style={styles.mark}>
        {line.kind === 'connecting' ? (
          <SpinningLoader color={appearance.mutedGlyph} size={12} />
        ) : (
          <WarningTriangleIcon size={13} color={failure ? SetupPalette.ERROR : GhostexPalette.STATUS_WORKING} />
        )}
      </View>
      {/* Two lines at most: in the flow it may wrap, so a long computer name never cuts the message. */}
      <Text
        numberOfLines={2}
        style={[
          styles.lineText,
          failure ? styles.failureText : null,
          { color: failure ? appearance.foreground : appearance.muted },
        ]}
      >
        {shownText}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, minHeight: 20, minWidth: 0, paddingVertical: 2 },
  // `includeFontPadding: false` (Android) stops the font's built-in padding pushing the text below its line's centre.
  lineText: { fontSize: 13, lineHeight: LINE_HEIGHT, flexShrink: 1, includeFontPadding: false },
  mark: { height: LINE_HEIGHT, justifyContent: 'center' },
  failureText: { fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
