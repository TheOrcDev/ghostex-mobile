import { useEffect, useState, useRef } from 'react';
import Svg, { G, Path } from 'react-native-svg';
import { Pressable, Text, View } from 'react-native';

import { checkExistingDeviceLink } from '../../chat/rust/machine-link';
import { linkStatusColor } from '../../components/sessions/ConnectionsSheet';
import type { ConnectionEntry } from '../../components/sessions/useConnectionEntries';
import { useRemoteScreenEnabled } from '../../remoteScreen/api';
import { linkComputers } from '../../machines/linkComputers';
import { isMachineEnabled, machineName } from '../../machines/store';
import { isDemoMachine } from '../../demo/identity';
import { tailscaleOnPhone } from '../../machines/easyConnectRoute';
import { useAppearance } from '../../theme/useAppearance';
import { Caption, LinkRow, SectionHeader, useSettingsStyles } from './SettingsControls';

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

// A keyed component never carries another machine’s permission while waiting
// for status. It only offers the standard viewer through the existing route.
function ScreenAction({ entry, openScreen }: { entry: ConnectionEntry; openScreen: (id: string) => void }) {
  const [showHelp, setShowHelp] = useState(false);
  const reachable = entry.status === 'connected' || entry.status === 'slow';
  const on = useRemoteScreenEnabled(reachable ? entry.machine : null);
  return (
    <>
      <LinkRow
        title="Open screen"
        description={
          on && reachable
            ? 'The owner may need to allow this phone.'
            : 'Screen control is off or unavailable. See setup steps.'
        }
        onPress={() => (on && reachable ? openScreen(entry.machine.id) : setShowHelp(!showHelp))}
      />
      {showHelp ? (
        <Caption>
          On {entry.name}, open Settings → Remote → Remote screen and turn on Allow remote screen. Leave agent screen
          access off. Return here and reopen the computer. Choose Allow once on {entry.name} when prompted.
        </Caption>
      ) : null}
    </>
  );
}

function Network({
  edges,
  selected,
  stale,
  select,
  origins,
  openComputer,
  entries,
  openScreen,
}: {
  entries: ConnectionEntry[];
  openScreen: (id: string) => void;
  edges: Edge[];
  selected: string;
  stale: boolean;
  select: (id: string) => void;
  origins: Map<string, { name: string; machine: string }>;
  openComputer: (machineId: string) => void;
}) {
  const a = useAppearance(),
    styles = useSettingsStyles();
  const live = a.light ? '#087053' : linkStatusColor('connected', a),
    failed = linkStatusColor('failed', a);
  const [width, setWidth] = useState(300);
  const [focus, setFocus] = useState('');
  const pcs = edges.filter((e) => e.device.kind === 'computer');
  const nodes = new Map<string, string>();
  for (const [k, v] of origins) nodes.set(k, v.name);
  for (const e of pcs)
    if (!nodes.has(e.dest))
      nodes.set(e.dest, e.device.routeOnly ? field(e.device, 'route') + ' · ' + e.target : e.target);
  const keys = [...nodes.keys()];
  const active = nodes.has(focus) ? focus : keys[0];
  const chosen = origins.get(active);
  const direct = entries.find((e) => e.machine.id === chosen?.machine);
  const wide = Math.min(width * 0.385, 175),
    h = 68,
    step = 123;
  const height = (Math.ceil(keys.length / 2) - 1) * step + h;
  const center = (i: number) => {
    const first = keys.length % 2 === 1;
    const idx = first ? i + 1 : i;
    return {
      x: first && i === 0 ? width / 2 : idx % 2 === 0 ? wide / 2 : width - wide / 2,
      y: Math.floor(idx / 2) * step + h / 2,
    };
  };
  if (!keys.length) return null;
  return (
    <View style={{ gap: 10 }} onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}>
      <View style={{ height, width: '100%' }}>
        <Svg width={width} height={height}>
          {pcs.map((e) => {
            const i = keys.indexOf(e.origin),
              j = keys.indexOf(e.dest);
            if (i < 0 || j < 0 || i === j) return null;
            const p = center(i),
              q = center(j),
              dx = q.x - p.x,
              dy = q.y - p.y;
            const length = Math.hypot(dx, dy) || 1,
              ux = dx / length,
              uy = dy / length;
            const side = pcs.some((o) => o.dest === e.origin && o.origin === e.dest) ? 7 : 0;
            const pad = Math.min((wide / 2 + 3) / (Math.abs(ux) || 0.001), (h / 2 + 3) / (Math.abs(uy) || 0.001));
            const x = q.x - pad * ux - side * uy,
              y = q.y - pad * uy + side * ux;
            const d = 'M ' + (p.x + pad * ux - side * uy) + ' ' + (p.y + pad * uy + side * ux) + ' L ' + x + ' ' + y;
            const color = stale
              ? a.muted
              : e.device.state === 'live'
                ? live
                : e.device.state === 'failed'
                  ? failed
                  : a.muted;
            return (
              <G key={e.id}>
                <Path
                  d={d}
                  stroke={color}
                  strokeWidth={selected === e.id ? 3 : 1.8}
                  strokeDasharray={color === a.muted ? '5 4' : undefined}
                />
                <Path
                  d={`M${x - ux * 7 - uy * 4} ${y - uy * 7 + ux * 4} L${x} ${y} L${x - ux * 7 + uy * 4} ${y - uy * 7 - ux * 4}`}
                  stroke={color}
                  strokeWidth={2}
                  fill="none"
                />
                <Path
                  d={d}
                  stroke="transparent"
                  strokeWidth={20}
                  onPress={() => {
                    setFocus(e.dest);
                    select(e.id === selected ? '' : e.id);
                  }}
                />
              </G>
            );
          })}
        </Svg>
        {keys.map((key, i) => {
          const { x, y } = center(i);
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: key === active }}
              onPress={() => {
                setFocus(key);
                select('');
              }}
              style={{
                position: 'absolute',
                top: y - h / 2,
                left: x - wide / 2,
                width: wide,
                height: h,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: key === active ? a.accent : a.border,
                backgroundColor: a.control,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 5,
              }}
            >
              <Text numberOfLines={3} style={[styles.linkDescription, { color: a.foreground, textAlign: 'center' }]}>
                {nodes.get(key)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.linkDescription}>
        <Text style={{ color: live }}>Live</Text>
        {'  ·  '}
        <Text style={{ color: failed }}>Failed</Text> · Grey means no live proof
      </Text>
      {direct ? <ScreenAction key={direct.machine.id} entry={direct} openScreen={openScreen} /> : null}
      {chosen ? (
        <LinkRow
          title={`Manage ${chosen.name}`}
          description="Edit the connection or link to another computer."
          onPress={() => openComputer(chosen.machine)}
        />
      ) : (
        <Caption>No direct report from this device. Check the route below.</Caption>
      )}
      {edges
        .filter((e) => e.id === selected)
        .map((e) => (
          <Text key={e.id} style={styles.linkTitle}>
            {e.source} → {e.target} · {field(e.device, 'route')} · {status(e.device, stale)}
          </Text>
        ))}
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
      <LinkRow
        title={busy ? 'Checking…' : reports.size ? 'Recheck all' : 'Check all'}
        description="Check saved routes from connected computers. No agent starts."
        onPress={() => void check()}
      />
      {stale ? <Caption>Over five minutes old. Recheck for current results.</Caption> : null}
      {phone && !busy ? (
        <Caption>This phone · Tailscale {phone} · Incoming agent access does not apply.</Caption>
      ) : null}
      {origins.size ? (
        <View style={{ gap: 12, marginVertical: 10 }}>
          <Network
            entries={computers}
            openScreen={openScreen}
            origins={origins}
            openComputer={openComputer}
            select={select}
            edges={edges}
            selected={selected}
            stale={stale}
          />
          {computers.length > 1 && !linking && !busy ? (
            <>
              {button(autoMesh ? 'Auto-mesh · On' : 'Auto-mesh · Off', () => {
                setAutoMesh(!autoMesh);
                setReview('');
              })}
              {autoMesh && candidates.length > 0 ? (
                <Caption>
                  {candidates.length === 1 ? '1 suggested pair' : candidates.length + ' suggested pairs'}. Only this
                  phone’s paired computers with current reports are included.
                </Caption>
              ) : null}
              {review !== signature || !review ? (
                button('Connect all', () => setReview(signature))
              ) : (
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
              )}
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
                <Text style={styles.linkTitle}>
                  {source} → {target}
                </Text>
                <Text style={[styles.linkDescription, { color: appearance.foreground }]}>
                  {field(d, 'route')} · {route(d)}
                  {status(d, stale) === route(d) ? '' : ` · ${status(d, stale)}`}
                </Text>
                {d.kind === 'computer' ? (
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
            {report.warnings?.map((w, i) => <Caption key={i}>{w}</Caption>)}
          </View>
        );
      })}
    </>
  );
}
