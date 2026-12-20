/**
 * Settings › Connectors: the Connectors Hub map of the computer picked at the top, per workspace (what the hub has,
 * what each agent reaches and how, what reaches an agent two ways), and Connect for its apps in the phone's browser.
 * settings/connectors.ts has the user's decision; the rules stay on the computer.
 */

import { useFocusEffect } from '@react-navigation/native';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { ConnectorsCopy } from '../../copy/connectors';
import { machineDisplayLabel } from '../../machines/store';
import {
  noteConnectorsReading,
  readConnectorsHub,
  readConnectorsMap,
  startConnect,
  useConnectorsComputer,
  type ConnectorsHub,
  type ConnectorsMapAgent,
  type ConnectorsMapWorkspace,
  type ConnectorsReading,
  type ConnectorsMapRow,
  type ConnectorGuide,
} from '../../settings/connectors';
import { openAddComputer } from './openAddComputer';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SegmentedRow,
  SettingsScreenLayout,
} from './SettingsControls';

/** After the browser comes back from a sign-in, the computer may take a few seconds to see the new app. */
const RECHECK_AFTER_RETURN_MS = 4_000;

export default function ConnectorsPage() {
  const { machine, machines, pick } = useConnectorsComputer();
  const [reading, setReading] = useState<ConnectorsReading | null>(null);
  const [hub, setHub] = useState<ConnectorsHub | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  // The app whose Connect is opening, and the last Connect that failed, by app.
  const [opening, setOpening] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<{ app: string; message: string } | null>(null);
  const connecting = useRef(false);
  // The computer shown now, so a read of the one picked before lands nowhere.
  const shown = useRef<string | null>(null);
  shown.current = machine?.id ?? null;

  const read = useCallback(
    async (recheck: boolean) => {
      if (machine === null) return;
      const [map, next] = await Promise.all([readConnectorsMap(machine), readConnectorsHub(machine, recheck)]);
      noteConnectorsReading(machine.id, map);
      if (shown.current !== machine.id) return;
      setReading(map);
      setHub(next);
    },
    [machine],
  );

  useEffect(() => {
    setReading(null);
    setHub(null);
    setConnectError(null);
    setWorkspaceId(null);
  }, [machine]);

  useFocusEffect(
    useCallback(() => {
      void read(true);
    }, [read]),
  );

  // Back from the browser after Connect: read now, and again once Composio has had time to tell the computer.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || !connecting.current) return;
      connecting.current = false;
      void read(true);
      setTimeout(() => void read(false), RECHECK_AFTER_RETURN_MS);
    });
    return () => subscription.remove();
  }, [read]);

  const map = reading?.kind === 'values' ? reading.map : null;
  const workspace = useMemo(
    () => map?.workspaces.find((entry) => entry.workspaceId === workspaceId) ?? map?.workspaces[0] ?? null,
    [map, workspaceId],
  );

  const connect = useCallback(
    async (app: string) => {
      if (machine === null || workspace === null || opening !== null) return;
      setOpening(app);
      setConnectError(null);
      const started = await startConnect(machine, workspace.workspaceId, app);
      setOpening(null);
      if (shown.current !== machine.id) return;
      if (started.kind === 'failed') {
        setConnectError({ app, message: started.message });
        return;
      }
      if (started.kind === 'already') {
        void read(true);
        return;
      }
      connecting.current = true;
      await Linking.openURL(started.url).catch((error: unknown) => {
        connecting.current = false;
        setConnectError({ app, message: error instanceof Error ? error.message : String(error) });
      });
    },
    [machine, workspace, opening, read],
  );

  if (machine === null)
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title="No computer with Connectors"
          detail={ConnectorsCopy.noComputers}
          action={machines.length === 0 ? { label: 'Add a computer', onPress: openAddComputer } : null}
        />
      </SettingsScreenLayout>
    );

  const main = hub?.main ?? null;
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:connectors:computer">
        <PickerRow
          label={ConnectorsCopy.computerLabel}
          options={machines.map((entry) => ({ value: entry.id, label: machineDisplayLabel(entry) }))}
          value={machine.id}
          onChange={pick}
        />
        {map !== null && map.workspaces.length > 1 && workspace !== null ? (
          <PickerRow
            label={ConnectorsCopy.workspaceLabel}
            options={map.workspaces.map((entry) => ({ value: entry.workspaceId, label: entry.name }))}
            value={workspace.workspaceId}
            onChange={setWorkspaceId}
          />
        ) : null}
        {main !== null && !main.thisComputer && main.state === 'there' && main.name.length > 0 ? (
          <Caption>{ConnectorsCopy.mainThere(main.name)}</Caption>
        ) : null}
      </SettingsSection>
      {hub && hub.codexMcpFailures.length > 0 ? (
        <SettingsSection name="settings:connectors:codex-mcp">
          <SectionHeader title="Codex MCP servers" />
          <Caption>Last startup failures on this computer. Each clears when the server starts successfully.</Caption>
          {hub.codexMcpFailures.map(({ name, reason }) => (
            <Caption key={name}>{name} — {reason}</Caption>
          ))}
        </SettingsSection>
      ) : null}
      {main !== null && main.state === 'paused' && main.message !== null ? (
        <NoticeCard title={ConnectorsCopy.mainPaused} detail={main.message} />
      ) : null}
      {reading?.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title={ConnectorsCopy.readFailed}
          detail={reading.message}
          action={{ label: ConnectorsCopy.tryAgain, onPress: () => void read(false) }}
        />
      ) : null}
      {workspace !== null && map !== null ? (
        <WorkspaceMap
          key={JSON.stringify([machine.id, workspace.workspaceId])}
          workspace={workspace}
          signInsReadable={map.signInsReadable}
          hub={hub}
          opening={opening}
          connectError={connectError}
          onConnect={(app) => void connect(app)}
        />
      ) : null}
    </SettingsScreenLayout>
  );
}

function accountName(agent: ConnectorsMapAgent) {
  return agent.agent === 'claude' && agent.label !== 'Claude' ? `Claude · ${agent.label}` : agent.label;
}

function nativeOnly(agent: ConnectorsMapAgent, row: ConnectorsMapRow) {
  return agent.hubIn === 'native' && !row.sources.some((source) => source === 'gh' || source === 'gws');
}

function hasApp(row: ConnectorsMapRow, agent: ConnectorsMapAgent) {
  return (row.cells[agent.id]?.ways.length ?? 0) > 0;
}

function accountRoute(row: ConnectorsMapRow, agent: ConnectorsMapAgent) {
  const cell = row.cells[agent.id];
  if (cell?.twoWays) return ConnectorsCopy.twice;
  if (cell?.ways.includes('claudeAi')) return ConnectorsCopy.claude;
  if (cell?.ways.includes('own')) return ConnectorsCopy.own;
  if (cell?.ways.includes('hub')) return nativeOnly(agent, row) ? ConnectorsCopy.native : ConnectorsCopy.shared;
  return ConnectorsCopy.unavailable;
}

function accessDetail(row: ConnectorsMapRow, agents: ConnectorsMapAgent[]) {
  const lines: string[] = [];
  const add = (label: string, test: (agent: ConnectorsMapAgent) => boolean) => {
    const names = agents.filter(test).map(accountName);
    if (names.length) lines.push(label + ': ' + names.join(', '));
  };
  const shared = ConnectorsCopy.sharedVia(
    row.sources
      .map((source) => (source === 'gh' ? 'GitHub CLI' : source === 'gws' ? 'Google Workspace CLI' : source))
      .join(', '),
  );
  add(shared, (a) => !!row.cells[a.id]?.ways.includes('hub') && !nativeOnly(a, row));
  add(shared + ' · ' + ConnectorsCopy.native, (a) => !!row.cells[a.id]?.ways.includes('hub') && nativeOnly(a, row));
  add(ConnectorsCopy.claude, (a) => !!row.cells[a.id]?.ways.includes('claudeAi'));
  add(ConnectorsCopy.own, (a) => !!row.cells[a.id]?.ways.includes('own'));
  add(ConnectorsCopy.unavailable, (a) => !hasApp(row, a));
  if (agents.some((a) => row.cells[a.id]?.leftOut)) lines.push(ConnectorsCopy.ownWins);
  if (row.twoWays) {
    add(ConnectorsCopy.twice, (a) => !!row.cells[a.id]?.twoWays);
    lines.push(ConnectorsCopy.twiceHint);
  }
  return lines;
}

/**
 * CDXC:Connectors 2026-12-12 DECISION:
 * User (Q31): open by app, allow switching to one account, and explain how to connect each app with Claude accounts in the same list. The selection filters the existing workspace map only. The computer still owns rules and the sign-ins that must finish there.
 */
function WorkspaceMap({
  workspace,
  signInsReadable,
  hub,
  opening,
  connectError,
  onConnect,
}: {
  workspace: ConnectorsMapWorkspace;
  signInsReadable: boolean;
  hub: ConnectorsHub | null;
  opening: string | null;
  connectError: { app: string; message: string } | null;
  onConnect: (app: string) => void;
}) {
  const [view, setView] = useState<'app' | 'account'>('app');
  const [account, setAccount] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState('');
  const agents = workspace.agents;
  const selected = view === 'account' ? (agents.find((a) => a.id === account) ?? agents[0]) : undefined;
  const composio = hub?.composio[workspace.workspaceId];
  // A catalog entry explains setup. Only the existing Composio list and move hints
  // authorize offering the phone's browser flow, never the catalog by itself.
  const options = useMemo(() => {
    const guides = new Map<string, ConnectorGuide>();
    const allowed = new Set<string>();
    const mapped = new Set<string>();
    for (const guide of hub?.catalog ?? []) {
      guides.set(guide.id, guide);
      mapped.add(guide.composioApp);
    }
    const include = (app: string, name: string) => {
      if (!app) return;
      allowed.add(app);
      if (!mapped.has(app) && !guides.has(app)) {
        guides.set(app, { id: app, name, path: 'composio', composioApp: app, why: '' });
      }
    };
    for (const item of composio?.apps ?? []) if (!item.connected) include(item.slug, item.name);
    for (const found of workspace.found) if (found.moveToHub) include(found.moveToHub.app, found.serviceName);
    for (const item of composio?.apps ?? []) if (item.connected) allowed.delete(item.slug);
    return { guides, allowed };
  }, [hub, composio, workspace]);
  const available = Array.from(options.guides.values()).filter(
    (g) =>
      !workspace.rows.some((row) => row.service === g.id && row.inHub) &&
      !composio?.apps.some((app) => app.connected && app.slug === g.composioApp),
  );
  const choice = available.find((g) => g.id === chosen) ?? available[0];
  const setup = (guide: ConnectorGuide) => {
    const app = guide.composioApp;
    const direct = guide.path === 'composio';
    const canConnect = !!composio?.signedIn && options.allowed.has(app);
    const needsSignIn = composio && !composio.signedIn && (direct || guide.path === 'slack');
    return (
      <>
        {guide.why ? <Caption>{guide.why}</Caption> : null}
        {!direct || (!canConnect && !needsSignIn) ? <Caption>{ConnectorsCopy.onComputer}</Caption> : null}
        {canConnect ? (
          <LinkRow
            title={direct ? ConnectorsCopy.connectHere : ConnectorsCopy.connectOther}
            description={
              opening === app
                ? ConnectorsCopy.connectOpening
                : workspace.found.some((f) => f.service === guide.id)
                  ? ConnectorsCopy.fromAgent
                  : ConnectorsCopy.alternative
            }
            external
            onPress={() => onConnect(app)}
            card={
              connectError?.app === app
                ? { tone: 'error', title: ConnectorsCopy.connectFailed, detail: connectError.message }
                : null
            }
          />
        ) : null}
        {needsSignIn ? (
          <Caption>
            {composio.unreadable ? ConnectorsCopy.composioUnreadableDetail : ConnectorsCopy.composioOutDetail}
          </Caption>
        ) : null}
      </>
    );
  };
  const grouped = [true, false].map((available) => {
    const rows = workspace.rows.filter(
      (row) =>
        (selected ? hasApp(row, selected) : agents.length > 0 && agents.every((a) => hasApp(row, a))) === available,
    );
    if (!rows.length) return null;
    const heading = selected
      ? available
        ? ConnectorsCopy.available
        : ConnectorsCopy.unavailable
      : available
        ? ConnectorsCopy.all(agents.length)
        : ConnectorsCopy.specific;
    return (
      <SettingsSection key={heading} name={available ? 'settings:connectors:hub' : 'settings:connectors:agents'}>
        <SectionHeader title={heading} />
        {rows.map((row) => {
          const using = agents.filter((a) => hasApp(row, a));
          const summary = selected
            ? accountRoute(row, selected)
            : row.twoWays
              ? ConnectorsCopy.twice
              : available
                ? undefined
                : using.length === 1
                  ? accountName(using[0])
                  : agents.length
                    ? using.length + '/' + agents.length
                    : undefined;
          const open = expanded === row.service;
          const guide = options.guides.get(row.service);
          return (
            <Fragment key={row.service}>
              <LinkRow
                title={row.name}
                description={summary}
                selected={open}
                onPress={() => {
                  setAdding(false);
                  setExpanded(open ? null : row.service);
                }}
              />
              {open ? (
                <>
                  {using.length === agents.length && using.length > 0 && !row.twoWays ? (
                    <Caption>{ConnectorsCopy.ready}</Caption>
                  ) : null}
                  {accessDetail(row, agents).map((line) => (
                    <Caption key={line}>{line}</Caption>
                  ))}
                  {!row.inHub && guide ? setup(guide) : null}
                </>
              ) : null}
            </Fragment>
          );
        })}
      </SettingsSection>
    );
  });
  return (
    <>
      <SettingsSection name="settings:connectors:view">
        <SegmentedRow<'app' | 'account'>
          label={ConnectorsCopy.view}
          options={[
            { value: 'app', label: ConnectorsCopy.byApp },
            { value: 'account', label: ConnectorsCopy.byAccount },
          ]}
          value={view}
          onChange={(v) => {
            setView(v);
            setExpanded(null);
          }}
        />
        {selected ? (
          <PickerRow
            label={ConnectorsCopy.account}
            options={agents.map((a) => ({ value: a.id, label: accountName(a) }))}
            value={selected.id}
            onChange={(v) => {
              setAccount(v);
              setExpanded(null);
            }}
          />
        ) : null}
        {!signInsReadable ? <Caption>{ConnectorsCopy.signInsHidden}</Caption> : null}
        {!agents.length ? <Caption>{ConnectorsCopy.noAccounts}</Caption> : null}
        {!workspace.rows.length ? (
          <Caption>{available.length ? ConnectorsCopy.appEmpty : ConnectorsCopy.onComputer}</Caption>
        ) : null}
      </SettingsSection>
      {available.length ? (
        <SettingsSection name="settings:connectors:connect">
          <LinkRow
            title={ConnectorsCopy.connectSection}
            description={adding ? ConnectorsCopy.less : ConnectorsCopy.more}
            onPress={() => {
              setAdding(!adding);
              setExpanded(null);
            }}
          />
          {adding && choice ? (
            <>
              <PickerRow
                label={ConnectorsCopy.pickApp}
                options={available.map((g) => ({ value: g.id, label: g.name }))}
                value={choice.id}
                onChange={setChosen}
              />
              {setup(choice)}
            </>
          ) : null}
        </SettingsSection>
      ) : null}
      {grouped}
      <Caption>{ConnectorsCopy.rulesNote}</Caption>
    </>
  );
}
