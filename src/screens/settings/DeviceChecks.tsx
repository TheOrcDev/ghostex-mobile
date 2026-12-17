import { type ReactNode, useEffect, useState, useRef } from 'react';
import Svg, { G, Path } from 'react-native-svg';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { checkExistingDeviceLink } from '../../chat/rust/machine-link';
import { useChatGlassFills } from '../../chat/native/transcript/glassFills';
import { transcriptThemeFor } from '../../chat/native/transcript/theme';
import type { ConnectionEntry } from '../../components/sessions/useConnectionEntries';
import { useRemoteScreenEnabled } from '../../remoteScreen/api';
import { linkComputers } from '../../machines/linkComputers';
import * as Clipboard from 'expo-clipboard';
import { removeComputerFromPhone } from '../../machines/removeComputer';
import { isMachineEnabled, machineName, type MachineRecord, useMachinesStore } from '../../machines/store';
import { isDemoMachine } from '../../demo/identity';
import { tailscaleOnPhone } from '../../machines/easyConnectRoute';
import { usePermissionLabels } from '../../components/permissions/usePermissionLabels';
import { useSettingsStore } from '../../settings/store';
import { SwitchRow } from '../../components/common/SwitchRow';
import { ScreenArtBackdrop } from '../../theme/ScreenArtBackdrop';
import { themeColourSettings, useAppearance, useAppearanceIsLight } from '../../theme/useAppearance';
import { Caption, SectionHeader, useSettingsStyles } from './SettingsControls';
import { Masked } from '../../broadcast/Masked';

// Settings follows the app’s light/dark choice even if chat has a separate override.
// Resolve the chat box role for that surface so its text and background stay paired.
function useRemoteCardFill() {
  const light = useAppearanceIsLight();
  const theme = useSettingsStore(({ settings }) => transcriptThemeFor(themeColourSettings(settings), light));
  return useChatGlassFills(theme).composerBackground;
}

type Device = Record<string, unknown>;
type Report = {
  complete?: boolean;
  bound?: string | null;
  checkedAt?: number;
  origin?: string;
  confirmation?: string;
  summary: string;
  devices: Device[];
  warnings?: string[];
};

function field(device: Device, key: string, fallback = 'Unknown') {
  const value = device[key];
  return typeof value === 'string' && value.trim() ? value : fallback;
}

type Edge = { origin: string; source: string; id: string; target: string; device: Device; dest: string };

function deviceName(row: Device) {
  const name = field(row, 'name', '').trim();
  return name && ![row.id, row.serverId, row.machineId].includes(name) ? name : 'Unnamed device';
}

function status(d: Device, stale: boolean) {
  if (stale) return 'Stale';
  switch (d.state) {
    case 'live':
      return 'Channel live';
    case 'recent':
      return 'Recent contact';
    case 'legacy':
      return 'Pair again';
    case 'stale':
      return 'Stale';
    case 'failed':
    case 'partial':
    case 'waiting':
    case 'off':
      return field(d, 'agents');
    default:
      return d.agents === 'Check unavailable'
        ? 'Update needed'
        : d.routeOnly === true && d.routeResult === 'Ghostex answered'
          ? 'Access untested'
          : 'Untested';
  }
}

function route(d: Device) {
  return d.kind !== 'computer'
    ? 'Last contact only'
    : field(d, 'routeResult', d.sessionList === true ? 'Reached' : 'Untested');
}

type StepState = 'passed' | 'failed' | 'notRun';
function proofStep(v: unknown): [StepState, string] {
  return v === true ? ['passed', 'Verified'] : v === false ? ['failed', 'Failed'] : ['notRun', 'Not run'];
}
function reachStep(d: Device): [StepState, string] {
  const v = route(d);
  if (v === 'Reached' || v === 'Ghostex answered') return ['passed', v];
  if (v === 'No response') return ['failed', v];
  return ['notRun', v === 'Untested' ? 'Not run' : v];
}
/** The sentence a connection card leads with: what went wrong and what to do, in the report's words. */
function adviceSentence(d: Device, old: boolean) {
  if (old) return 'These results are out of date. Recheck before relying on them.';
  return field(d, 'fix', '') || field(d, 'detail', '') || 'Not checked yet.';
}

const icons = {
  desktop: 'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm8 13v4m-5 0h10',
  laptop: 'M4 17V6q0-2 2-2h12q2 0 2 2v11M2 17h20l-1 3H3Z',
  screen: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M9 9l7 3-4 1-1 4Z',
  manage: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M14 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  mesh: 'M10 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M2 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M18 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5 16l6-8m2 0 6 8M6 18h12',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5M12 8h.01',
};
function SymbolIcon({ kind, color, size = 18 }: { kind: keyof typeof icons; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={icons[kind]} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function Tool({
  icon,
  title,
  onPress,
  primary = false,
  disabled = false,
}: {
  icon: keyof typeof icons;
  title: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const a = useAppearance();
  // CDXC:RemoteMachines 2026-12-15 DECISION: Soft tint (Q1639): the main action is one step brighter than the others with a hairline border, never a solid accent fill beside plain buttons.
  const color = a.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        borderRadius: 11,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 12,
        gap: 7,
        minHeight: 44,
        flexShrink: 1,
        backgroundColor: primary ? (pressed ? a.primaryFillPressed : a.primaryFill) : a.neutralFill,
        borderWidth: primary ? 1 : 0,
        borderColor: a.border,
        opacity: pressed || disabled ? 0.68 : 1,
      })}
    >
      <SymbolIcon kind={icon} color={color} />
      <Text style={{ flexShrink: 1, fontSize: 14, fontWeight: '600', color }}>{title}</Text>
    </Pressable>
  );
}

// One row of the list under the graph. Rows share one card, split by hairlines.
function ListRow({
  title,
  description,
  onPress,
  first,
  selected,
  expanded,
  badge,
}: {
  title: string;
  description?: string;
  onPress: () => void;
  first: boolean;
  selected?: boolean;
  expanded?: boolean;
  badge?: number;
}) {
  const a = useAppearance(),
    styles = useSettingsStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={badge ? title + ', ' + badge : title}
      accessibilityState={{ selected, expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 48,
          paddingHorizontal: 14,
          paddingVertical: 10,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          borderColor: a.border,
        },
        (pressed || selected) && styles.rowPressed,
      ]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.linkTitle}>{title}</Text>
        {description ? <Text style={styles.linkDescription}>{description}</Text> : null}
      </View>
      {badge ? (
        <Text
          style={{
            minWidth: 24,
            paddingHorizontal: 7,
            paddingVertical: 2,
            borderRadius: 11,
            overflow: 'hidden',
            textAlign: 'center',
            fontSize: 12,
            fontWeight: '600',
            color: a.foreground,
            backgroundColor: a.neutralFill,
          }}
        >
          {badge}
        </Text>
      ) : null}
      <Text
        style={[styles.chevron, expanded !== undefined && { transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }]}
      >
        ›
      </Text>
    </Pressable>
  );
}

// Only an entry saved on this phone can open a screen. A report from another
// computer may draw a route but it never creates a viewer or a pairing target.
export function ForgetComputer({ machine }: { machine: MachineRecord }) {
  const composerBackground = useRemoteCardFill();
  const a = useAppearance(),
    styles = useSettingsStyles();
  const [pending, setPending] = useState<MachineRecord | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const label = usePermissionLabels();
  if (isDemoMachine(machine)) return null;
  const name = label(pending ?? machine, false, undefined, true);
  async function forget() {
    if (!pending || lock.current) return;
    const matches = useMachinesStore.getState().machines.filter((m) => m.id === pending.id);
    if (
      matches.length !== 1 ||
      matches[0].deviceId !== pending.deviceId ||
      matches[0].pairedAt !== pending.pairedAt ||
      machineName(matches[0]) !== machineName(pending) ||
      matches[0].transport !== pending.transport ||
      matches[0].port !== pending.port ||
      matches[0].gxserverPort !== pending.gxserverPort ||
      matches[0].host !== pending.host ||
      matches[0].username !== pending.username
    ) {
      setError(true);
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      await removeComputerFromPhone(pending.id);
      if (useMachinesStore.getState().machines.some((m) => m.id === pending.id)) setError(true);
      else setPending(null);
    } catch {
      setError(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function button(title: string, press: () => void, danger = false) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={press}
        style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}
      >
        <Text style={[styles.linkTitle, danger && { color: a.danger }]}>{title}</Text>
      </Pressable>
    );
  }
  if (!pending)
    return button(
      'Remove computer',
      () => {
        setError(false);
        setPending(machine);
      },
      true,
    );
  return (
    <View style={{ backgroundColor: composerBackground, gap: 8, padding: 12, borderRadius: 12 }}>
      <Text style={styles.linkTitle}>Remove {name}?</Text>
      <Text style={styles.linkDescription}>
        Disconnect and forget this phone’s saved keys and cached lists for {name}. Files, sessions and links between
        computers stay in place. Pair again to reconnect.
      </Text>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.linkDescription}>
          Removal couldn’t be verified. Check the saved entry before trying again.
        </Text>
      ) : null}
      {busy ? (
        <Caption>Removing…</Caption>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {button(error ? 'Back' : 'Cancel', () => setPending(null))}
          {!error ? button('Remove computer', () => void forget(), true) : null}
        </View>
      )}
    </View>
  );
}

function MachineActions({
  entry,
  openScreen,
  openComputer,
}: {
  entry: ConnectionEntry;
  openScreen: (id: string) => void;
  openComputer: (id: string) => void;
}) {
  const a = useAppearance(),
    styles = useSettingsStyles();
  const [showHelp, setShowHelp] = useState(false);
  const reachable = entry.status === 'connected' || entry.status === 'slow';
  const on = useRemoteScreenEnabled(reachable ? entry.machine : null);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <View style={{ flexGrow: 1, flexBasis: 128 }}>
          <Tool
            icon="screen"
            title="Open screen"
            primary
            onPress={() => (on && reachable ? openScreen(entry.machine.id) : setShowHelp(!showHelp))}
          />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 102 }}>
          <Tool icon="manage" title="Manage" onPress={() => openComputer(entry.machine.id)} />
        </View>
      </View>
      <ForgetComputer machine={entry.machine} />
      {showHelp && !(on && reachable) ? (
        <View style={{ gap: 6, padding: 12, backgroundColor: a.neutralFill, borderRadius: 10 }}>
          <Text style={styles.linkTitle}>
            {reachable ? 'Remote screen is off or unavailable' : 'Reconnect this phone first'}
          </Text>
          {reachable ? (
            <>
              <Text style={styles.linkDescription}>
                1 On {entry.name}, open Settings → Devices → Remote screen. Turn on Allow remote screen. Leave agent
                screen access off.
              </Text>
              <Text style={styles.linkDescription}>
                2 On this phone, reopen Devices and tap Open screen. Approve this phone on {entry.name} when prompted.
              </Text>
            </>
          ) : (
            <Text style={styles.linkDescription}>
              Open Manage to check this phone’s connection to {entry.name}, then try again.
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const phoneState = {
  connected: 'Connected',
  slow: 'Slow',
  notConnected: 'Offline',
  connecting: 'Connecting',
  failed: 'Failed',
};
function Network({
  focus,
  setFocus,
  pairs,
  reviewing,
  edges,
  selected,
  stale,
  select,
  origins,
  openComputer,
  entries,
  openScreen,
  checked,
  busy,
  recheck,
  keyButton,
  notice,
}: {
  keyButton: ReactNode;
  notice: ReactNode;
  focus: string;
  setFocus: (s: string) => void;
  pairs: Pair[];
  reviewing: boolean;
  entries: ConnectionEntry[];
  openScreen: (id: string) => void;
  edges: Edge[];
  selected: string;
  stale: boolean;
  select: (id: string) => void;
  origins: Map<string, { name: string; machine: string }>;
  openComputer: (id: string) => void;
  checked: boolean;
  busy: boolean;
  /** Check all shows only while a connection has failed. */
  recheck?: () => void;
}) {
  const composerBackground = useRemoteCardFill();
  const a = useAppearance(),
    styles = useSettingsStyles();
  const [width, setWidth] = useState(300);

  // A registered channel or fallback route alone is not a saved desktop direction.
  const pcs = edges.filter((e) => isSaved(e.device));
  const chosenPair = pairs.find((p) => p.id === selected);
  const nodes = new Map<string, string>();
  const direct = new Map<string, ConnectionEntry>();
  for (const entry of entries) {
    const k = [...origins].find(([, v]) => v.machine === entry.machine.id)?.[0] ?? 'direct:' + entry.machine.id;
    nodes.set(k, entry.name);
    direct.set(k, entry);
  }
  for (const e of pcs) if (!nodes.has(e.dest)) nodes.set(e.dest, e.target);
  const keys = [...nodes.keys()];
  const chosen = edges.find((e) => e.id === selected);
  const active = chosen ? chosen.dest : (keys.find((k) => (direct.get(k)?.machine.id ?? k) === focus) ?? keys[0]);
  const entry = direct.get(active);
  const live = a.connected,
    failed = a.danger;
  const edgeColor = (e: Edge) =>
    stale ? a.muted : e.device.state === 'live' ? live : e.device.state === 'failed' ? failed : a.muted;
  const wide = Math.min(width * 0.415, 164),
    h = 105,
    step = 198;
  const height = (Math.ceil(keys.length / 2) - 1) * step + h;
  const center = (i: number) => {
    const first = keys.length % 2 === 1,
      idx = first ? i + 1 : i;
    return {
      x: first && i === 0 ? width / 2 : idx % 2 === 0 ? wide / 2 : width - wide / 2,
      y: Math.floor(idx / 2) * step + h / 2,
    };
  };
  const grid = Array.from({ length: Math.ceil(width / 16) }, (_, i) => 'M' + (i * 16 + 6) + ' 0v' + height).join(' ');
  const count = keys.length;
  const reach = entries.filter((e) => e.status === 'connected' || e.status === 'slow').length;
  return (
    <View
      style={{
        borderRadius: 18,
        borderColor: a.border,
        borderWidth: 1,
        overflow: 'hidden',
      }}
    >
      <View
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, gap: 8 }}
      >
        <View style={{ gap: 3, flex: 1 }}>
          <Text style={{ fontWeight: '700', fontSize: 18, color: a.foreground }}>
            {count} {count === 1 ? 'computer' : 'computers'}
          </Text>
          <Text style={styles.linkDescription}>{reach} connected to this phone</Text>
        </View>
        {keyButton}
        {recheck ? (
          <Tool
            icon="refresh"
            title={busy ? 'Checking…' : checked ? 'Recheck all' : 'Check all'}
            disabled={busy}
            onPress={recheck}
          />
        ) : null}
      </View>
      {notice ? <View style={{ paddingHorizontal: 12, paddingBottom: 10 }}>{notice}</View> : null}
      <View
        style={{ marginHorizontal: 10, height }}
        onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
      >
        <Svg width={width} height={height}>
          <Path
            d={grid}
            stroke={a.muted}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeDasharray="1 15"
            opacity={0.22}
          />
          {pcs.map((e) => {
            const i = keys.indexOf(e.origin),
              j = keys.indexOf(e.dest);
            if (i < 0 || j < 0 || i === j) return null;
            const p = center(i),
              q = center(j),
              down = Math.sign(q.y - p.y),
              right = Math.sign(q.x - p.x);
            const both = pcs.some((o) => o.dest === e.origin && o.origin === e.dest);
            // Horizontal links use the side ports. Vertical links curve through
            // the space between rows, leaving both arrowheads outside the tiles.
            const offset = both ? 10 : 0;
            const inset = right * wide * 0.18;
            const x1 = down ? p.x + inset - offset * down : p.x + right * (wide / 2 + 3);
            const x2 = down ? q.x - inset - offset * down : q.x - right * (wide / 2 + 3);
            const y1 = down ? p.y + down * (h / 2 + 3) : p.y + offset * right;
            const y2 = down ? q.y - down * (h / 2 + 3) : q.y + offset * right;
            const mid = (y1 + y2) / 2 + (both ? right * 10 : 0);
            const lane = width / 2 - offset * down;
            const d =
              Math.abs(p.y - q.y) > step
                ? `M${x1} ${y1} C${x1} ${y1 + down * 42} ${lane} ${y1 + down * 16} ${lane} ${y1 + down * 60} L${lane} ${y2 - down * 60} C${lane} ${y2 - down * 16} ${x2} ${y2 - down * 42} ${x2} ${y2}`
                : down
                  ? 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + mid + ' ' + x2 + ' ' + mid + ' ' + x2 + ' ' + y2
                  : 'M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2;
            const color = edgeColor(e),
              ux = down ? 0 : right,
              uy = down;
            const sel = e.id === selected || chosenPair?.forward === e.device || chosenPair?.reverse === e.device;
            return (
              <G key={e.id} opacity={(chosen || chosenPair) && !sel ? 0.45 : 1}>
                {sel ? <Path d={d} fill="none" stroke={color} strokeWidth={8} opacity={0.18} /> : null}
                <Path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={sel ? 3 : 2}
                  strokeDasharray={color === a.muted ? '5 5' : undefined}
                />
                <Path
                  d={`M${x2 - ux * 8 - uy * 4} ${y2 - uy * 8 + ux * 4} L${x2} ${y2} L${x2 - ux * 8 + uy * 4} ${y2 - uy * 8 - ux * 4}`}
                  stroke={color}
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                  fill={color}
                />
                <Path d={d} fill="none" stroke="transparent" strokeWidth={20} onPress={() => select(sel ? '' : e.id)} />
              </G>
            );
          })}
        </Svg>
        {pairs.map((pair) => {
          if (!pair.forward || pair.state === 'Unknown') return null;
          const edge = pcs.find((e) => e.device === pair.forward);
          if (!edge) return null;
          const i = keys.indexOf(edge.origin),
            j = keys.indexOf(edge.dest);
          if (i < 0 || j < 0 || i === j) return null;
          const p = center(i),
            q = center(j);
          if (Math.abs(q.y - p.y) > step) return null;
          const diagonal = p.y !== q.y && p.x !== q.x;
          // Split the diagonal selectors when both diagonals meet.
          const dx = diagonal && keys.length > 3 ? Math.sign(p.x - q.x) * 25 * Math.sign(p.y - q.y) : 0;
          const color =
            pair.forward.state === 'failed' || pair.reverse?.state === 'failed'
              ? failed
              : pair.forward.state === 'live' && (!pair.reverse || pair.reverse.state === 'live')
                ? live
                : a.muted;
          return (
            <Pressable
              key={pair.id}
              accessibilityRole="button"
              accessibilityLabel={pairLabel(pair)}
              onPress={() => select(edge.id)}
              style={{
                position: 'absolute',
                width: 38,
                height: 38,
                top: (p.y + q.y) / 2 - 19,
                left: (p.x + q.x) / 2 + dx - 19,
                justifyContent: 'center',
                alignItems: 'center',
                borderRadius: 19,
                borderWidth: pair === chosenPair ? 2 : 1,
                borderColor: pair === chosenPair ? a.accent : a.border,
                backgroundColor: composerBackground,
              }}
            >
              <Text style={{ fontSize: 21, color, transform: [{ rotate: Math.atan2(q.y - p.y, q.x - p.x) + 'rad' }] }}>
                {pair.reverse ? '↔' : '→'}
              </Text>
            </Pressable>
          );
        })}
        {keys.map((key, i) => {
          const { x, y } = center(i),
            pc = direct.get(key),
            current = !reviewing && key === active;
          const state = pc ? phoneState[pc.status] : 'Indirect';
          const color =
            pc?.status === 'connected'
              ? live
              : pc?.status === 'failed'
                ? failed
                : pc?.status === 'slow'
                  ? a.working
                  : a.muted;
          const base = nodes.get(key);
          const name = keys.some((k) => k !== key && nodes.get(k) === base) ? base + ' · ' + (i + 1) : base;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={pc ? name + ', ' + state + ' on this phone' : name + ', indirect'}
              accessibilityState={{ selected: current }}
              onPress={() => {
                setFocus(pc?.machine.id ?? key);
                select('');
              }}
              style={({ pressed }) => ({
                position: 'absolute',
                top: y - h / 2,
                left: x - wide / 2,
                width: wide,
                height: h,
                borderRadius: 13,
                borderWidth: current ? 1.5 : 1,
                borderColor: current ? a.accent : a.border,
                backgroundColor: composerBackground,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                paddingHorizontal: 5,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <SymbolIcon
                kind={pc?.iconDrawing === 'laptop' ? 'laptop' : 'desktop'}
                size={21}
                color={current ? a.accent : a.foreground}
              />
              <Text
                numberOfLines={2}
                maxFontSizeMultiplier={1.2}
                style={{ fontSize: 14, fontWeight: '600', color: a.foreground }}
              >
                {name}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
                <Text maxFontSizeMultiplier={1.25} numberOfLines={1} style={{ fontSize: 12, color }}>
                  {state}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {!reviewing ? (
        <View style={{ padding: 12, gap: 10 }}>
          <View style={{ borderTopWidth: 1, borderColor: a.border, paddingTop: 10, gap: 4 }}>
            <Text style={styles.linkTitle}>{chosen ? chosen.source + ' → ' + chosen.target : nodes.get(active)}</Text>
            {/* The report's routes, reasons and fixes are the computers' words (addresses included): masked like any
                drawn text in Broadcast mode. */}
            <Text style={styles.linkDescription}>
              <Masked
                text={
                  chosen
                    ? field(chosen.device, 'route') + ' · ' + status(chosen.device, stale)
                    : entry
                      ? entry.reason || entry.route || phoneState[entry.status]
                      : 'No direct connection from this phone. Manage this connection on the computer where it was saved.'
                }
              />
            </Text>
          </View>
          {chosen?.device.fix && !stale ? (
            <Text style={styles.linkDescription}>
              <Masked text={field(chosen.device, 'fix')} />
            </Text>
          ) : null}
          {entry && chosen ? <Text style={styles.linkTitle}>{entry.name}</Text> : null}
          {entry ? (
            <MachineActions key={entry.machine.id} entry={entry} openScreen={openScreen} openComputer={openComputer} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

// Native status reads can stall before the HTTP request has a chance to
// start. One late computer must not keep the whole sheet in Checking.
async function withinCheckDeadline<T>(read: Promise<T>, ms = 18_000): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const BUSY_ELSEWHERE = 'Checks already running. Try again shortly.';

/** Computers whose last check failed, or that answered with no report, by name. */
function failures(computers: (ConnectionEntry & { name: string })[], reports: Map<string, Report>): string[] {
  const names = new Set<string>();
  for (const entry of computers) {
    const report = reports.get(entry.machine.id);
    if (!report) continue;
    const reachable = entry.status === 'connected' || entry.status === 'slow';
    if (reachable && !report.devices.length && report.summary !== BUSY_ELSEWHERE) names.add(entry.name);
    if (report.complete === undefined) continue;
    for (const d of report.devices) if (d.state === 'failed') names.add(deviceName(d));
  }
  return [...names];
}

async function readReport(entry: ConnectionEntry): Promise<Report> {
  if (entry.status !== 'connected' && entry.status !== 'slow') {
    return { summary: 'No active route. Open the computer above to check its connection.', devices: [] };
  }
  try {
    const answer = await withinCheckDeadline(checkExistingDeviceLink(entry.machine.id));
    if (answer?.error?.message === BUSY_ELSEWHERE) {
      return { summary: answer.error.message, devices: [] };
    }
    if (answer && answer.error === null) {
      const result = answer.result as Record<string, unknown> | null;
      if (result?.schemaVersion === 1 && Array.isArray(result.devices)) {
        return {
          checkedAt: Date.parse(field(result, 'checkedAt', '')),
          bound: entry.machine.deviceId,
          complete:
            result.checked === true &&
            Array.isArray(result.warnings) &&
            result.warnings.every((w) => typeof w === 'string') &&
            result.devices.every((d) => !!d && typeof d === 'object'),
          origin: field(result, 'origin', ''),
          confirmation: result.agentTrial === true ? field(result, 'confirmation', '') : '',
          summary: `Checked from ${entry.name} · ${field(result, 'checkedAt').slice(11, 16) || 'Unknown'} UTC`,
          devices: result.devices.filter((d) => d && typeof d === 'object'),
          warnings: Array.isArray(result.warnings) ? result.warnings.filter((s) => typeof s === 'string') : [],
        };
      }
    }
  } catch {
    // A missing report must not clear results from other computers or reconnect this one.
  }
  return { summary: 'No report. Check the connection and Ghostex version on this computer.', devices: [] };
}

// CDXC:RemotePairing 2026-12-13. A check can describe a peer, never authorize it.
// Only stable, unique, paired entries on this phone may supply pairing targets.
type Pair = {
  id: string;
  first: ConnectionEntry;
  second: ConnectionEntry;
  forward?: Device;
  reverse?: Device;
  state: 'Both ways' | 'One-way' | 'Missing' | 'Unknown';
  plan?: { from: ConnectionEntry; to: ConnectionEntry; both: boolean; signature: string };
};
function reachable(e: ConnectionEntry) {
  return e.status === 'connected' || e.status === 'slow';
}
function isSaved(d: Device) {
  return d.kind === 'computer' && !!field(d, 'machineId', '') && d.routeOnly !== true;
}
function expired(r: Report) {
  return !r.checkedAt || Math.abs(Date.now() - r.checkedAt) >= 300000;
}
function meshPairs(entries: ConnectionEntry[], reports: Map<string, Report>, stale: boolean): Pair[] {
  const read = (e: ConnectionEntry) => reports.get(e.machine.id);
  function own(e: ConnectionEntry) {
    const r = read(e);
    if (
      stale ||
      !r?.complete ||
      expired(r) ||
      !r.origin ||
      r.devices[0]?.kind !== 'local' ||
      r.devices[0].id !== r.origin ||
      r.bound !== e.machine.deviceId ||
      entries.filter((p) => read(p)?.origin === r.origin).length !== 1
    )
      return;
    return r;
  }
  function direction(r: Report, other: Report): Device | false | undefined {
    const rows = r.devices.slice(1);
    const saved = rows.filter((d) => isSaved(d) && d.serverId === other.origin);
    if (saved.length === 1) return saved[0];
    if (saved.length || !r.warnings || r.warnings.length) return;
    for (const d of rows) {
      if (d.kind === 'phone' || d.kind === 'paired') continue;
      if (
        d.kind !== 'computer' ||
        !field(d, 'serverId', '') ||
        (d.routeOnly === true && d.machineId != null) ||
        (d.serverId === other.origin && (d.machineId != null || d.state === 'waiting' || d.state === 'off'))
      )
        return;
    }
    return false;
  }
  const pairs: Pair[] = [];
  for (const [i, a] of entries.entries())
    for (const b of entries.slice(i + 1)) {
      const left = own(a),
        right = own(b);
      const f = left && right && direction(left, right),
        r = left && right && direction(right, left);
      const state =
        f === undefined || r === undefined ? 'Unknown' : f && r ? 'Both ways' : f || r ? 'One-way' : 'Missing';
      const [first, second] = state === 'One-way' && r ? [b, a] : [a, b];
      const id = JSON.stringify([a.machine.id, b.machine.id].sort());
      const pair: Pair = {
        id,
        first,
        second,
        state,
        forward: (first === a ? f : r) || undefined,
        reverse: (first === a ? r : f) || undefined,
      };
      if (
        (state === 'One-way' || state === 'Missing') &&
        [first, second].every(
          (e) =>
            reachable(e) &&
            isMachineEnabled(e.machine) &&
            e.machine.deviceId &&
            entries.filter((x) => machineName(x.machine) === machineName(e.machine)).length === 1 &&
            entries.filter((x) => x.name === e.name).length === 1 &&
            entries.filter((x) => x.machine.id === e.machine.id).length === 1,
        ) &&
        !['off', 'waiting', 'failed', 'partial', 'stale'].includes(field(pair.forward ?? {}, 'state', ''))
      ) {
        const [from, to] = state === 'Missing' ? [first, second] : [second, first];
        const signature = JSON.stringify([
          state,
          ...[from, to].map((e) => [e.machine.id, e.machine.deviceId, read(e)?.origin, e.name]),
        ]);
        pair.plan = { from, to, signature, both: state === 'Missing' };
      }
      pairs.push(pair);
    }
  return pairs;
}
function pairLabel(p: Pair) {
  return (
    p.state +
    ' · ' +
    p.first.name +
    (p.state === 'Both ways' ? ' ↔ ' : p.state === 'One-way' ? ' → ' : ' · ') +
    p.second.name
  );
}
function directionStatus(row: Device | undefined, known: boolean) {
  if (!row) return known ? 'Not set up' : 'Unverified';
  return (
    'Saved · ' +
    (row.state === 'live'
      ? 'Channel live'
      : row.state === 'failed'
        ? 'Check failed'
        : row.state === 'off'
          ? 'Agent access off'
          : row.state === 'waiting'
            ? 'Approval pending'
            : 'Reachability unverified')
  );
}
export function DeviceChecks({
  entries,
  openComputer,
  openScreen,
}: {
  openScreen: (id: string) => void;
  entries: ConnectionEntry[];
  openComputer: (id: string) => void;
}) {
  const composerBackground = useRemoteCardFill();
  const appearance = useAppearance();
  const styles = useSettingsStyles();
  const [selected, select] = useState('');
  const [focus, setFocus] = useState('');
  const [copied, setCopied] = useState('');
  const [steps, setSteps] = useState<Set<string>>(new Set());
  const identities = JSON.stringify(entries.map(({ machine: m }) => [m.id, m.deviceId, m.pairedAt]));
  const lastIdentities = useRef(identities);
  useEffect(() => {
    if (lastIdentities.current === identities) return;
    lastIdentities.current = identities;
    select('');
    setFocus('');
    setConfirm('');
    setReview(false);
    setDetails(false);
    setReports(new Map());
    setLastFull(0);
    setApproval('');
    setProgress('');
    setOutcomes({});
  }, [identities]);
  const [confirm, setConfirm] = useState('');
  const [trial, setTrial] = useState('');
  const lock = useRef(false);
  const [outcomes, setOutcomes] = useState<Record<string, string>>({});
  const [reports, setReports] = useState<Map<string, Report>>(new Map());
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [lastFull, setLastFull] = useState(0);
  const [phone, setPhone] = useState<string | null>(null);
  useEffect(() => {
    if (!lastFull) return;
    const timeout = setTimeout(() => setStale(true), 300_000);
    return () => clearTimeout(timeout);
  }, [lastFull]);
  const label = usePermissionLabels();
  const computers = entries
    .filter(({ machine }) => !isDemoMachine(machine))
    .map((entry) => ({ ...entry, name: label(entry.machine, false, undefined, true) }));
  const [showHints, setShowHints] = useState(true);
  const [options, setOptions] = useState(false);
  const [legend, setLegend] = useState(false);
  const [hoverKey, setHoverKey] = useState(false);
  const [focusKey, setFocusKey] = useState(false);
  const [details, setDetails] = useState(false);
  const [review, setReview] = useState(false);
  const [all, setAll] = useState(false);
  const [approval, setApproval] = useState('');
  const [progress, setProgress] = useState('');
  const [linking, setLinking] = useState(false);
  const visible = useRef(true);
  useEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
    };
  }, []);
  // CDXC:RemoteMachines 2026-12-15 DECISION: the user picked "Hide checks until something is wrong" (Q1625), on the desktop and the phone alike: Remote checks its computers quietly when it opens and shows Check all and the evidence only when a connection fails.
  const failing = failures(computers, reports);
  const trouble = failing.length > 0;
  const checkRef = useRef<(() => Promise<void>) | null>(null);
  const autoRun = useRef('');
  useEffect(() => {
    if (!computers.length || autoRun.current === identities) return;
    autoRun.current = identities;
    void checkRef.current?.();
  }, [identities, computers.length]);
  useEffect(() => {
    // A finished check that found a failure opens its evidence.
    if (trouble && !busy) setDetails(true);
  }, [trouble, busy]);
  useEffect(() => {
    // While nothing has failed the section never asks for a recheck: it checks again by itself.
    if (stale && !trouble && visible.current) void checkRef.current?.();
  }, [stale, trouble]);
  const pairs = meshPairs(computers, reports, stale || !lastFull || busy);
  const active = pairs.find((p) => p.id === selected);
  const plan = active?.plan;
  const current = useRef('');
  current.current = plan?.signature ?? '';
  const latest = useRef(computers);
  latest.current = computers;
  function pick(key: string) {
    if (lock.current) return;
    select(key);
    setApproval('');
    setReview(false);
    setProgress('');
    setConfirm('');
  }
  async function upgrade() {
    if (lock.current || !visible.current || !plan || approval !== plan.signature || !approval) return;
    lock.current = true;
    setLinking(true);
    setApproval('');
    setConfirm('');
    const { from, to, both, signature } = plan;
    let outcome = 'Request finished. Verify the refreshed directions below.';
    try {
      if (Date.now() - lastFull >= 300000) throw new Error('The reports expired. Review again.');
      setProgress('Verifying the missing direction…');
      // A change while the user was reviewing must never turn an upgrade into
      // a new pairing, or recreate a direction that already works.
      const fresh = new Map(reports);
      await Promise.all([from, to].map(async (e) => fresh.set(e.machine.id, await readReport(e))));
      if (
        !visible.current ||
        Date.now() - lastFull >= 300000 ||
        current.current !== signature ||
        !meshPairs(latest.current, fresh, false).some((p) => p.plan?.signature === signature)
      )
        throw new Error('The reports changed. Review the current directions.');
      await linkComputers(
        { ...from.machine, name: from.name },
        { ...to.machine, name: to.name },
        (step) => setProgress('Adding ' + step.added + ' on ' + step.to + '…'),
        both ? 'both' : 'one',
      );
    } catch (e) {
      outcome = (e instanceof Error ? e.message : 'Pairing stopped.') + ' Existing links stay in place.';
    } finally {
      setLinking(false);
      lock.current = false;
      if (visible.current) await check(undefined, outcome);
    }
  }
  if (!computers.length) return null;

  const check = async (only?: string, message = '') => {
    if (busy || lock.current) return;
    setConfirm('');
    setProgress(message);
    setApproval('');
    setReview(false);
    setDetails(false);
    lock.current = true;
    if (!only) {
      setOutcomes({});
      setReports(new Map());
      setStale(false);
      setLastFull(0);
    } else setOutcomes((old) => ({ ...old, [only]: '' }));
    setBusy(true);

    try {
      const [tailscale, results] = await Promise.all([
        withinCheckDeadline(tailscaleOnPhone()).catch(() => null),
        Promise.all(
          latest.current
            .filter((e) => !only || only === e.machine.id)
            .map(async (entry) => [entry.machine.id, await readReport(entry)] as const),
        ),
      ]);
      setPhone(tailscale == null ? 'Unknown' : tailscale ? 'Up' : 'Down');
      setReports((old) => new Map([...old, ...results]));
      if (results.some(([, r]) => r.complete && expired(r))) setStale(true);
      if (!only) setLastFull(Date.now());
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  checkRef.current = () => check();

  async function run(id: string, report: Report) {
    if (lock.current || busy || stale || confirm !== id || !report.origin || !report.confirmation) return;
    lock.current = true;
    setConfirm('');
    setTrial(id);
    let message = 'No verified reply. Check the connection before trying again.';
    try {
      const answer = await withinCheckDeadline(
        checkExistingDeviceLink(id, { confirmedAgentTrial: report.origin, confirmation: report.confirmation }),
        46000,
      );
      if (answer?.error === null && answer.result && typeof answer.result === 'object')
        message = field(answer.result as Device, 'trialResult', message);
    } catch {
      /* Never retry a turn that may already have run. */
    } finally {
      setOutcomes((old) => ({ ...old, [id]: message }));
      setTrial('');
      lock.current = false;
    }
  }

  const edges: Edge[] = [];
  const origins = new Map<string, { name: string; machine: string }>();
  for (const { machine } of computers) {
    const report = reports.get(machine.id);
    if (!report?.devices.length) continue;
    const source = deviceName(report.devices[0]);
    const sid = report.origin && report.devices[0].id === report.origin ? report.origin : '';
    const origin = sid && !origins.has(sid) ? sid : 'direct:' + machine.id;
    origins.set(origin, { name: source, machine: machine.id });
    for (const d of report.devices.slice(1)) {
      const id = machine.id + ':' + field(d, 'id');
      edges.push({
        origin,
        source,
        id,
        device: d,
        target: deviceName(d),
        dest: d.routeOnly ? id : field(d, 'serverId', id),
      });
    }
  }
  const button = (title: string, act: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={act}
      style={({ pressed }) => [
        {
          minHeight: 44,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: 14,
          borderRadius: 11,
          backgroundColor: appearance.neutralFill,
        },
        pressed && styles.rowPressed,
      ]}
    >
      <Text style={{ fontSize: 14, fontWeight: '600', color: appearance.foreground }}>{title}</Text>
    </Pressable>
  );
  const chosenEdge = edges.find((e) => e.id === selected);
  const focused = origins.get(chosenEdge?.origin ?? '')?.machine ?? (focus || computers[0]?.machine.id);
  const relevant = active ? [active.first.machine.id, active.second.machine.id] : [focused];
  const missing = pairs.filter((p) => p.state === 'Missing' || p.state === 'One-way');
  function selectEdge(id: string) {
    const edge = edges.find((e) => e.id === id);
    const related = edge && pairs.find((p) => [p.forward, p.reverse].includes(edge.device));
    pick(related?.id ?? id);
  }
  const keyOpen = legend || hoverKey || focusKey;
  const keyButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Connection key"
      accessibilityState={{ expanded: keyOpen }}
      onHoverIn={() => setHoverKey(true)}
      onHoverOut={() => setHoverKey(false)}
      onFocus={() => setFocusKey(true)}
      onBlur={() => setFocusKey(false)}
      onPress={() => setLegend(!legend)}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: keyOpen ? appearance.neutralFill : 'transparent',
        opacity: pressed ? 0.68 : 1,
      })}
    >
      <SymbolIcon kind="info" color={appearance.foreground} />
    </Pressable>
  );
  // CDXC:RemoteMachines 2026-12-13 DECISION: the user found Remote "very ugly and disorganized" and asked for a cleanup on desktop and phone. The connection key sits beside Check all, and the pairs, missing connections, details and display options are rows of one list under the graph instead of separate bordered buttons and notes.
  const ready = reports.size > 0 && !stale && !busy && !linking;
  const both = pairs.filter((p) => p.state === 'Both ways').length;
  const rows: { key: string; render: (first: boolean) => ReactNode }[] = [];
  if (ready && !active) {
    for (const p of pairs.filter((p) =>
      review
        ? p.state === 'Missing' || p.state === 'One-way'
        : p.state === 'One-way' || (all && p.state === 'Both ways'),
    ))
      rows.push({
        key: p.id,
        render: (first) => (
          <ListRow first={first} title={pairLabel(p)} selected={p.id === selected} onPress={() => pick(p.id)} />
        ),
      });
    if (!review && both)
      rows.push({
        key: 'both',
        render: (first) => (
          <ListRow
            first={first}
            title={all ? 'Hide two-way pairs' : 'Both ways · ' + both}
            expanded={all}
            onPress={() => setAll(!all)}
          />
        ),
      });
    if (review || missing.length)
      rows.push({
        key: 'review',
        render: (first) => (
          <ListRow
            first={first}
            title={review ? 'Back to all connections' : 'Review missing connections'}
            description={
              !review && showHints
                ? (missing.length === 1 ? '1 pair has' : missing.length + ' pairs have') +
                  ' a missing direction. Nothing connects until you review it.'
                : undefined
            }
            badge={review ? undefined : missing.length}
            onPress={() => {
              pick('');
              setReview(!review);
            }}
          />
        ),
      });
  }
  if (reports.size && trouble)
    rows.push({
      key: 'details',
      render: (first) => (
        <ListRow first={first} title="Connection details" expanded={details} onPress={() => setDetails(!details)} />
      ),
    });
  rows.push({
    key: 'options',
    render: (first) => (
      <ListRow first={first} title="Display options" expanded={options} onPress={() => setOptions(!options)} />
    ),
  });
  if (options)
    rows.push({
      key: 'hints',
      render: () => (
        <SwitchRow
          value={showHints}
          onValueChange={setShowHints}
          label="Show suggestions"
          pressedStyle={styles.rowPressed}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            paddingVertical: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderColor: appearance.border,
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.linkTitle}>Show suggestions</Text>
            <Text style={styles.linkDescription}>
              Only the hint changes. Review stays available. Nothing connects automatically.
            </Text>
          </View>
          <Switch
            value={showHints}
            onValueChange={setShowHints}
            trackColor={{ false: appearance.control, true: appearance.accent }}
            thumbColor={showHints ? (appearance.light ? '#ffffff' : appearance.foreground) : appearance.controlThumb}
            ios_backgroundColor={appearance.control}
          />
        </SwitchRow>
      ),
    });
  return (
    <View style={{ marginHorizontal: -12, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
      <ScreenArtBackdrop baseColor={appearance.background} area="chat" lightOverride={appearance.light} />
      <SectionHeader title="Devices" />
      <Network
        keyButton={keyButton}
        notice={
          keyOpen ? (
            <Caption>
              Arrows show direction. Solid means checked, red means failed and dashed means unverified. One-way and Both
              ways describe saved links. A missing report means unknown.
            </Caption>
          ) : null
        }
        focus={focus}
        setFocus={setFocus}
        entries={computers}
        openScreen={openScreen}
        origins={origins}
        openComputer={openComputer}
        select={selectEdge}
        reviewing={!!active || !!review}
        pairs={pairs}
        edges={edges}
        selected={selected}
        stale={stale}
        checked={reports.size > 0}
        busy={busy || linking}
        recheck={trouble ? () => void check() : undefined}
      />
      <View style={{ gap: 9, marginTop: 8 }}>
        {trouble && !busy && !stale ? (
          <Caption>Connection problem: {failing.join(', ')}. The details are below. Fix it, then recheck.</Caption>
        ) : null}
        {stale && trouble ? <Caption>Stale checks. Recheck before changing a connection.</Caption> : null}
        {progress ? (
          <Text accessibilityLiveRegion="polite" style={styles.linkDescription}>
            <Masked text={progress} />
          </Text>
        ) : null}
        {ready ? (
          <>
            {computers
              .filter(
                (e) =>
                  trouble && (!reports.get(e.machine.id)?.complete || !!reports.get(e.machine.id)?.warnings?.length),
              )
              .map((e) => (
                <Caption key={e.machine.id}>
                  {e.name} · No complete report. Reconnect or update Ghostex there and retry.
                </Caption>
              ))}
            {active ? (
              <View
                style={{
                  padding: 14,
                  gap: 10,
                  backgroundColor: composerBackground,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: appearance.border,
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: '700', color: appearance.foreground }}>
                  {pairLabel(active)}
                </Text>
                <View style={{ gap: 3 }}>
                  <Text style={styles.linkDescription}>
                    {active.first.name} → {active.second.name} ·{' '}
                    {directionStatus(active.forward, active.state !== 'Unknown')}
                  </Text>
                  <Text style={styles.linkDescription}>
                    {active.second.name} → {active.first.name} ·{' '}
                    {directionStatus(active.reverse, active.state !== 'Unknown')}
                  </Text>
                </View>
                {plan ? (
                  <>
                    <Text style={styles.linkDescription}>
                      {plan.both
                        ? 'Review both directions.'
                        : 'Add only ' + plan.from.name + ' → ' + plan.to.name + '. Keep the existing direction.'}{' '}
                      Agent access and screen permissions stay separate.
                    </Text>
                    {approval === plan.signature ? (
                      <>
                        <Text style={styles.linkTitle}>
                          Allow {plan.from.name} to open chats and terminals on {plan.to.name}
                          {plan.both ? ' and the reverse' : ''}?
                        </Text>
                        <Caption>This phone approves the matching request as owner. No agent starts.</Caption>
                        <View style={{ gap: 8, flexDirection: 'row', flexWrap: 'wrap' }}>
                          {button('Cancel', () => void check(undefined, 'Cancelled. Checking both directions.'))}
                          <Tool
                            title={plan.both ? 'Confirm both directions' : 'Confirm return link'}
                            icon="mesh"
                            primary
                            onPress={() => void upgrade()}
                          />
                        </View>
                      </>
                    ) : (
                      <Tool
                        title={plan.both ? 'Review pairing' : 'Connect both ways'}
                        icon="mesh"
                        primary
                        onPress={() => setApproval(plan.signature)}
                      />
                    )}
                  </>
                ) : active.state !== 'Both ways' ? (
                  <Caption>
                    Use a phone paired to both computers. Resolve failed checks, pending approval or duplicate names and
                    recheck.
                  </Caption>
                ) : null}
                {!approval ? button('Back to graph', () => pick('')) : null}
              </View>
            ) : null}
            {review && !missing.length ? (
              <Caption>No gaps confirmed. Incomplete reports never prove that a link is missing.</Caption>
            ) : null}
          </>
        ) : null}
        <View
          style={{
            borderRadius: 14,
            borderWidth: 1,
            borderColor: appearance.border,
            backgroundColor: composerBackground,
            overflow: 'hidden',
          }}
        >
          {rows.map((row, i) => (
            <View key={row.key}>{row.render(i === 0)}</View>
          ))}
        </View>
        {details && trouble && phone ? (
          <Caption>
            This phone · Tailscale <Masked text={phone} />
          </Caption>
        ) : null}
        {details && trouble
          ? edges
              .filter((e) =>
                active
                  ? active.forward === e.device || active.reverse === e.device
                  : chosenEdge
                    ? e === chosenEdge
                    : origins.get(e.origin)?.machine === focused || origins.get(e.dest)?.machine === focused,
              )
              .map(({ id, source, target, device: d, origin }) => {
                const r = reports.get(origins.get(origin)?.machine ?? '');
                const old = stale || !!(r && expired(r));
                const probe = d.probe as Device | undefined;
                const checks: [StepState, string, string][] = [
                  [...reachStep(d), 'Reach ' + target] as [StepState, string, string],
                  [...proofStep(d.sessionList), 'Read its session list'] as [StepState, string, string],
                  [...proofStep(probe?.message), 'Send a test message'] as [StepState, string, string],
                  [...proofStep(probe?.read), 'Read it back'] as [StepState, string, string],
                ];
                const facts = checks
                  .map(([, value, title]) => title.replace(target, 'computer') + ': ' + value)
                  .join('\n');
                const open = steps.has(id);
                const seen =
                  typeof d.lastSeen === 'string'
                    ? field(d, 'lastSeen').slice(0, 16).replace('T', ' ') + ' UTC'
                    : 'never';
                const stepColor = (s: StepState) =>
                  s === 'passed' ? appearance.connected : s === 'failed' ? appearance.danger : appearance.muted;
                // CDXC:RemoteMachines 2026-12-15 DECISION: "One sentence, steps on demand" (Q1638), with the checks drawn as the checklist when expanded, as on the desktop.
                return (
                  <View
                    key={id}
                    style={{
                      padding: 12,
                      gap: 8,
                      backgroundColor: composerBackground,
                      borderRadius: 12,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={[styles.linkTitle, { flexShrink: 1 }]}>
                        {source} → {target}
                      </Text>
                      <Text
                        style={{ fontSize: 13, color: d.state === 'failed' ? appearance.danger : appearance.muted }}
                      >
                        <Masked text={status(d, old)} />
                      </Text>
                    </View>
                    {d.kind === 'computer' ? (
                      <>
                        <Text style={{ fontSize: 14, color: appearance.foreground }}>
                          <Masked text={adviceSentence(d, old)} />
                        </Text>
                        <Caption>
                          Last contact: {seen} · Route: <Masked text={field(d, 'route')} />
                        </Caption>
                        {open ? (
                          <View style={{ gap: 8 }}>
                            {checks.map(([state, value, title]) => (
                              <View key={title} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <View
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: 9,
                                    backgroundColor: stepColor(state),
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: '700', color: appearance.background }}>
                                    {state === 'passed' ? '✓' : state === 'failed' ? '✕' : '–'}
                                  </Text>
                                </View>
                                <Text style={{ flex: 1, fontSize: 14, color: appearance.foreground }}>{title}</Text>
                                <Caption>{value}</Caption>
                              </View>
                            ))}
                            <Caption>These checks don’t run an agent or sign in over SSH.</Caption>
                          </View>
                        ) : null}
                        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                          {button(open ? 'Hide the checks' : 'Show the 4 checks', () =>
                            setSteps((old) => {
                              const next = new Set(old);
                              if (!next.delete(id)) next.add(id);
                              return next;
                            }),
                          )}
                          {button(
                            copied === id ? 'Copied without names or addresses' : 'Copy check results',
                            () =>
                              void Clipboard.setStringAsync('Ghostex' + (old ? ' · Out of date' : '') + '\n' + facts)
                                .then((ok) => setCopied(ok ? id : 'error'))
                                .catch(() => setCopied('error')),
                          )}
                        </View>
                        {copied === 'error' ? <Caption>Clipboard unavailable</Caption> : null}
                      </>
                    ) : (
                      <Caption>
                        <Masked text={field(d, 'route')} /> · <Masked text={route(d)} />
                      </Caption>
                    )}
                  </View>
                );
              })
          : null}
      </View>
      {details &&
        trouble &&
        computers.map(({ machine: { id }, name }) => {
          const report = reports.get(id);
          if (!report || !relevant.includes(id)) return null;
          const local = report.devices[0];
          return (
            <View
              key={id}
              style={{
                gap: 8,
                marginVertical: 10,
                backgroundColor: composerBackground,
                padding: 12,
                borderRadius: 12,
              }}
            >
              <Text style={styles.linkTitle}>{local ? <Masked text={deviceName(local)} /> : name}</Text>
              <Caption>
                <Masked text={report.summary} />
              </Caption>
              {local ? (
                <>
                  <Caption>
                    Local only · Tailscale <Masked text={field(local, 'tailscale')} /> · Easy Connect{' '}
                    <Masked text={field(local, 'easyConnect')} /> · SSH <Masked text={field(local, 'ssh')} />
                  </Caption>
                  {local.fix ? (
                    <Caption>
                      <Masked text={field(local, 'fix')} />
                    </Caption>
                  ) : null}
                  {!busy && !trial && !stale && confirm !== id
                    ? button('Recheck routes from here', () => void check(id))
                    : null}
                  {busy ? null : trial === id ? (
                    <Caption>Testing Codex…</Caption>
                  ) : outcomes[id] ? (
                    <Caption>
                      <Masked text={outcomes[id]} /> Recheck before another test.
                    </Caption>
                  ) : !report.confirmation || stale ? (
                    <Caption>
                      Real agent untested. A current owner connection and supported server are required.
                    </Caption>
                  ) : trial ? null : confirm === id ? (
                    <>
                      <Caption>
                        Run one temporary, read-only Codex turn on {name}? This may use quota and leave logs. No
                        existing chat is used.
                      </Caption>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        {button('Cancel', () => setConfirm(''))}
                        {button('Run once', () => void run(id, report))}
                      </View>
                    </>
                  ) : (
                    button('Test Codex…', () => setConfirm(id))
                  )}
                </>
              ) : null}
              {report.warnings?.map((w, i) => (
                <Caption key={i}>{w}</Caption>
              ))}
            </View>
          );
        })}
    </View>
  );
}
