import { useEffect, useState, useRef } from 'react';
import Svg, { G, Path } from 'react-native-svg';
import { Pressable, Text, View } from 'react-native';

import { checkExistingDeviceLink } from '../../chat/rust/machine-link';
import { mixHexColors } from '../../theme/palette';
import type { ConnectionEntry } from '../../components/sessions/useConnectionEntries';
import { useRemoteScreenEnabled } from '../../remoteScreen/api';
import { linkComputers } from '../../machines/linkComputers';
import { isMachineEnabled, machineName } from '../../machines/store';
import { isDemoMachine } from '../../demo/identity';
import { tailscaleOnPhone } from '../../machines/easyConnectRoute';
import { useAppearance } from '../../theme/useAppearance';
import { Caption, SectionHeader, useSettingsStyles } from './SettingsControls';

type Device = Record<string, unknown>;
type Report = {
  complete?: boolean;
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
const proof = (v: unknown) => (v === true ? 'verified' : v === false ? 'failed' : 'untested');

const icons = {
  desktop: 'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm8 13v4m-5 0h10',
  laptop: 'M4 17V6q0-2 2-2h12q2 0 2 2v11M2 17h20l-1 3H3Z',
  screen: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M9 9l7 3-4 1-1 4Z',
  manage: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M14 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  mesh: 'M10 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M2 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M18 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5 16l6-8m2 0 6 8M6 18h12',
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
  const color = primary ? a.accentForeground : a.foreground;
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
        backgroundColor: primary ? a.accent : a.neutralFill,
        opacity: pressed || disabled ? 0.68 : 1,
      })}
    >
      <SymbolIcon kind={icon} color={color} />
      <Text style={{ flexShrink: 1, fontSize: 14, fontWeight: '600', color }}>{title}</Text>
    </Pressable>
  );
}

// Only an entry saved on this phone can open a screen. A report from another
// computer may draw a route but it never creates a viewer or a pairing target.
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
      {showHelp && !(on && reachable) ? (
        <View style={{ gap: 6, padding: 12, backgroundColor: a.neutralFill, borderRadius: 10 }}>
          <Text style={styles.linkTitle}>
            {reachable ? 'Screen sharing is off or unavailable' : 'Reconnect this phone first'}
          </Text>
          {reachable ? (
            <>
              <Text style={styles.linkDescription}>
                1 On {entry.name}, open Settings → Remote → Remote screen. Turn on Allow remote screen. Leave agent
                screen access off.
              </Text>
              <Text style={styles.linkDescription}>
                2 On this phone, reopen Remote and tap Open screen. Approve this phone on {entry.name} when prompted.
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
}: {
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
  recheck: () => void;
}) {
  const a = useAppearance(),
    styles = useSettingsStyles();
  const [width, setWidth] = useState(300);
  const [focus, setFocus] = useState('');
  const pcs = edges.filter((e) => e.device.kind === 'computer');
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
    h = 88,
    step = 160;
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
      style={{ borderRadius: 18, borderColor: a.border, borderWidth: 1, overflow: 'hidden', backgroundColor: a.card }}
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
        <Tool
          icon="refresh"
          title={busy ? 'Checking…' : checked ? 'Recheck all' : 'Check all'}
          disabled={busy}
          onPress={recheck}
        />
      </View>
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
            const sel = e.id === selected;
            return (
              <G key={e.id} opacity={chosen && !sel ? 0.45 : 1}>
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
        {keys.map((key, i) => {
          const { x, y } = center(i),
            pc = direct.get(key),
            current = key === active;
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
                backgroundColor: mixHexColors(current ? a.accent : a.foreground, a.background, current ? 14 : 6),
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
                numberOfLines={1}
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
      <View style={{ padding: 12, gap: 10 }}>
        {pcs.length ? (
          <View
            style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', gap: 9 }}
          >
            <Text style={{ fontSize: 12, color: a.muted }}>Arrows</Text>
            {[
              [live, 'Live'],
              [failed, 'Failed'],
              [a.muted, 'Unverified'],
            ].map(([color, label]) => (
              <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View
                  style={{
                    width: 16,
                    borderTopWidth: 2,
                    borderStyle: label === 'Unverified' ? 'dashed' : 'solid',
                    borderColor: color,
                  }}
                />
                <Text style={{ color: a.muted, fontSize: 12 }}>{label}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.linkDescription}>
            {busy
              ? 'Checking saved routes…'
              : checked
                ? 'No routes reported between computers.'
                : 'Check all shows connections between computers. No agent starts.'}
          </Text>
        )}
        <View style={{ borderTopWidth: 1, borderColor: a.border, paddingTop: 10, gap: 4 }}>
          <Text style={styles.linkTitle}>{chosen ? chosen.source + ' → ' + chosen.target : nodes.get(active)}</Text>
          <Text style={styles.linkDescription}>
            {chosen
              ? field(chosen.device, 'route') + ' · ' + status(chosen.device, stale)
              : entry
                ? entry.reason || entry.route || phoneState[entry.status]
                : 'No direct connection from this phone. Check the route below.'}
          </Text>
        </View>
        {chosen?.device.fix && !stale ? (
          <Text style={styles.linkDescription}>{field(chosen.device, 'fix')}</Text>
        ) : null}
        {entry && chosen ? <Text style={styles.linkTitle}>{entry.name}</Text> : null}
        {entry ? (
          <MachineActions key={entry.machine.id} entry={entry} openScreen={openScreen} openComputer={openComputer} />
        ) : null}
      </View>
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

async function readReport(entry: ConnectionEntry): Promise<Report> {
  if (entry.status !== 'connected' && entry.status !== 'slow') {
    return { summary: 'No active route. Open the computer above to check its connection.', devices: [] };
  }
  try {
    const answer = await withinCheckDeadline(checkExistingDeviceLink(entry.machine.id));
    if (answer?.error?.message === 'Checks already running. Try again shortly.') {
      return { summary: answer.error.message, devices: [] };
    }
    if (answer && answer.error === null) {
      const result = answer.result as Record<string, unknown> | null;
      if (result?.schemaVersion === 1 && Array.isArray(result.devices)) {
        return {
          complete: result.checked === true && result.devices.every((d) => !!d && typeof d === 'object'),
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

// Only this phone's own paired, enabled computers are candidates. A row
// supplied by a peer is never a credential or a device to connect to.
function meshPairs(entries: ConnectionEntry[], reports: Map<string, Report>) {
  const paired = entries.filter(
    ({ machine, status }) =>
      isMachineEnabled(machine) && !!machine.deviceId && (status === 'connected' || status === 'slow'),
  );
  const reportFor = (e: ConnectionEntry) => reports.get(e.machine.id);
  const clear = (e: ConnectionEntry) => {
    const r = reportFor(e);
    return (
      !!r?.complete &&
      !!r.origin &&
      r.devices[0]?.kind === 'local' &&
      r.devices[0].id === r.origin &&
      paired.filter((other) => reportFor(other)?.origin === r.origin).length === 1 &&
      paired.filter((other) => other.name === e.name).length === 1 &&
      !r.warnings?.length &&
      r.devices
        .slice(1)
        .every(
          (d) =>
            d.kind === 'phone' ||
            (d.kind === 'computer' &&
              !!field(d, 'serverId', '') &&
              d.routeOnly !== true &&
              d.state !== 'waiting' &&
              d.state !== 'off'),
        )
    );
  };
  const safe = paired.filter(clear);
  const pairs: [ConnectionEntry, ConnectionEntry][] = [];
  for (const [i, a] of safe.entries())
    for (const b of safe.slice(i + 1)) {
      const left = reportFor(a),
        right = reportFor(b);
      if (!left || !right || left.origin === right.origin) continue;
      if (
        left.devices.some((d) => d.serverId === right.origin || d.id === right.origin) ||
        right.devices.some((d) => d.serverId === left.origin || d.id === left.origin)
      )
        continue;
      pairs.push([a, b]);
    }
  return pairs;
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
  const appearance = useAppearance();
  const styles = useSettingsStyles();
  const [selected, select] = useState('');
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
  const computers = entries
    .filter(({ machine }) => !isDemoMachine(machine))
    .map((entry) => ({ ...entry, name: machineName(entry.machine) }));
  const [autoMesh, setAutoMesh] = useState(true);
  const [review, setReview] = useState('');
  const [progress, setProgress] = useState('');
  const [linking, setLinking] = useState(false);
  const visible = useRef(true);
  useEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
    };
  }, []);
  const candidates = stale || !lastFull || busy ? [] : meshPairs(computers, reports);
  const signature = JSON.stringify(
    candidates.map((pair) =>
      pair.map((e) => [e.machine.id, e.machine.deviceId, reports.get(e.machine.id)?.origin, e.name]),
    ),
  );
  const currentPlan = useRef(signature);
  currentPlan.current = signature;
  async function connectAll() {
    if (
      !visible.current ||
      lock.current ||
      !review ||
      review !== signature ||
      !candidates.length ||
      Date.now() - lastFull > 300000
    )
      return;
    lock.current = true;
    setLinking(true);
    setReview('');
    setConfirm('');
    let completed = 0;
    try {
      for (const [a, b] of candidates) {
        if (!visible.current || currentPlan.current !== signature || Date.now() - lastFull > 300000)
          throw new Error('Check all again for fresh reports.');
        setProgress(`Connecting ${a.name} and ${b.name}…`);
        await linkComputers({ ...a.machine, name: a.name }, { ...b.machine, name: b.name }, (step) =>
          setProgress(`Adding ${step.added} on ${step.to}…`),
        );
        completed++;
      }
      setProgress('Pairing finished. Recheck all to verify access.');
    } catch (error) {
      setProgress(
        `${completed} pairs completed. ${error instanceof Error ? error.message : 'Pairing stopped.'} Existing links stay in place. Check each direction before retrying.`,
      );
    } finally {
      setLinking(false);
      setStale(true);
      lock.current = false;
    }
  }
  if (!computers.length) return null;

  const check = async (only?: string) => {
    if (busy || lock.current) return;
    select('');
    setConfirm('');
    setProgress('');
    setReview('');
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
          computers
            .filter((e) => !only || only === e.machine.id)
            .map(async (entry) => [entry.machine.id, await readReport(entry)] as const),
        ),
      ]);
      setPhone(tailscale == null ? 'Unknown' : tailscale ? 'Up' : 'Down');
      setReports((old) => new Map([...old, ...results]));
      if (!only) setLastFull(Date.now());
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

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
    const sid = field(report.devices[0], 'serverId', report.origin || '');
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
      onPress={act}
      style={({ pressed }) => [
        { paddingHorizontal: 12, paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderColor: appearance.border },
        pressed && styles.rowPressed,
      ]}
    >
      <Text style={styles.linkTitle}>{title}</Text>
    </Pressable>
  );
  return (
    <>
      <SectionHeader title="Remote" />
      <Network
        entries={computers}
        openScreen={openScreen}
        origins={origins}
        openComputer={openComputer}
        select={select}
        edges={edges}
        selected={selected}
        stale={stale}
        checked={reports.size > 0}
        busy={busy}
        recheck={() => void check()}
      />
      {stale ? <Caption>Over five minutes old. Recheck for current results.</Caption> : null}
      {phone && !busy ? <Caption>This phone · Tailscale {phone}</Caption> : null}
      {origins.size ? (
        <View style={{ gap: 12, marginVertical: 10 }}>
          {computers.length > 1 && !linking && !busy ? (
            <>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <Pressable
                  accessibilityRole="switch"
                  accessibilityLabel="Auto-mesh"
                  accessibilityState={{ checked: autoMesh }}
                  onPress={() => {
                    setAutoMesh(!autoMesh);
                    setReview('');
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 }}
                >
                  <View
                    style={{
                      borderRadius: 15,
                      width: 38,
                      height: 23,
                      padding: 3,
                      backgroundColor: autoMesh ? appearance.accent : appearance.control,
                      alignItems: autoMesh ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <View
                      style={{
                        width: 17,
                        height: 17,
                        borderRadius: 9,
                        backgroundColor: autoMesh ? appearance.accentForeground : appearance.controlThumb,
                      }}
                    />
                  </View>
                  <Text style={styles.linkTitle}>Auto-mesh</Text>
                </Pressable>
                <Tool
                  title="Connect all"
                  icon="mesh"
                  onPress={() => setReview(signature)}
                  disabled={review === signature}
                />
              </View>
              {autoMesh && candidates.length > 0 && !review ? (
                <Caption>
                  {candidates.length === 1 ? '1 suggested pair' : candidates.length + ' suggested pairs'} · Review
                  before connecting.
                </Caption>
              ) : null}
              {review === signature && !!review ? (
                <View style={{ gap: 9, padding: 12, borderWidth: 1, borderColor: appearance.border, borderRadius: 10 }}>
                  {candidates.length ? (
                    <>
                      <Text style={styles.linkTitle}>Connect these computers both ways?</Text>
                      {candidates.map(([a, b]) => (
                        <Caption key={JSON.stringify([a.machine.id, b.machine.id])}>
                          {a.name} ↔ {b.name}
                        </Caption>
                      ))}
                      <Caption>
                        Each can open the other’s chats and terminals. New computers may allow agent access. Confirm
                        only computers you own and recognize. Each side still enforces its approvals.
                      </Caption>
                      {button('Confirm these pairs', () => void connectAll())}
                    </>
                  ) : (
                    <Caption>
                      No eligible new pairs. Recheck all on a phone paired to both. Manage an existing one-way link from
                      the computer’s page. Unverified or disabled records are skipped.
                    </Caption>
                  )}
                  {button('Back to graph', () => setReview(''))}
                </View>
              ) : null}
            </>
          ) : null}
          {progress ? <Caption>{progress}</Caption> : null}
          <Text style={styles.linkTitle}>Connection results · {edges.length}</Text>
          {edges.map(({ source, target, id, device: d }) => {
            const open = selected === id;
            const probe = (d.probe ?? {}) as Device;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                onPress={() => select(open ? '' : id)}
                style={({ pressed }) => [
                  {
                    gap: 5,
                    borderRadius: 10,
                    borderWidth: 1,
                    padding: 12,
                    borderColor: open ? appearance.accent : appearance.border,
                  },
                  pressed && styles.rowPressed,
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: stale
                        ? appearance.muted
                        : d.state === 'live'
                          ? appearance.connected
                          : d.state === 'failed'
                            ? appearance.danger
                            : appearance.muted,
                    }}
                  />
                  <Text style={[styles.linkTitle, { flex: 1 }]}>
                    {source} → {target}
                  </Text>
                  <Text style={{ color: appearance.muted, fontSize: 17 }}>{open ? '−' : '+'}</Text>
                </View>
                <Text style={[styles.linkDescription, { color: appearance.foreground }]}>
                  {field(d, 'route')} · {route(d)}
                  {status(d, stale) === route(d) ? '' : ` · ${status(d, stale)}`}
                </Text>
                {open && d.kind === 'computer' ? (
                  <Text style={styles.linkDescription}>
                    List {proof(d.sessionList)} · Test message {proof(probe.message)} · Read back {proof(probe.read)}
                  </Text>
                ) : null}
                {d.fix ? <Text style={styles.linkDescription}>{field(d, 'fix')}</Text> : null}
                {open ? (
                  <Text style={styles.linkDescription}>
                    {field(d, 'detail', '')} {'\n'}Last seen {field(d, 'lastSeen')}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
          <Caption>
            Channel live means Ghostex read the session list and verified a temporary message. SSH login and real agents
            are separate.
          </Caption>
        </View>
      ) : null}
      {computers.map(({ machine: { id }, name }) => {
        const report = reports.get(id);
        if (!report) return null;
        const local = report.devices[0];
        return (
          <View key={id} style={{ gap: 8, marginVertical: 10 }}>
            <Text style={styles.linkTitle}>{local ? deviceName(local) : name}</Text>
            <Caption>{report.summary}</Caption>
            {local ? (
              <>
                <Caption>
                  Local only · Tailscale {field(local, 'tailscale')} {field(local, 'address', '')} · Easy Connect{' '}
                  {field(local, 'easyConnect')} · SSH {field(local, 'ssh')}
                </Caption>
                {local.fix ? <Caption>{field(local, 'fix')}</Caption> : null}
                {!busy && !trial && !stale && confirm !== id
                  ? button('Recheck routes from here', () => void check(id))
                  : null}
                {busy ? null : trial === id ? (
                  <Caption>Testing Codex…</Caption>
                ) : outcomes[id] ? (
                  <Caption>{outcomes[id]} Recheck before another test.</Caption>
                ) : !report.confirmation || stale ? (
                  <Caption>Real agent untested. A current owner connection and supported server are required.</Caption>
                ) : trial ? null : confirm === id ? (
                  <>
                    <Caption>
                      Run one temporary, read-only Codex turn on {name}? This may use quota and leave logs. No existing
                      chat is used.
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
    </>
  );
}
