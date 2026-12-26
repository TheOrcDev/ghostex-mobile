/**
 * Settings › Connectors: the Connectors Hub of the computer picked at the top, per workspace. Home lists what needs
 * attention, the apps shared with all agents, what each agent has built in, and the approval rule and sign-ins; an
 * app, an agent and Connect app open in place, with Back (and Android's back) returning home. settings/connectors.ts
 * has the reading and why the rules and most sign-ins stay on the computer.
 *
 * CDXC:Connectors 2026-12-21 DECISION:
 * User picked "A. Connected list" (Q2119): open on the apps agents can use, with Connect app opening a picker;
 * "Grouped by agent" (Q2120): the apps shared with all agents first, then one row per agent for what it brings itself;
 * and "Keep both" (Q2122): when an agent has its own copy of a shared app both load, so nothing warns about loading
 * twice. Replaces the By app / By account views of Q31. The phone shows the same layout and words as the computer's
 * Settings > Connectors.
 */

import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Pressable, Text, View } from 'react-native';

import { Glyph } from '../../chat/native/cards/icons';
import { ConnectorsCopy } from '../../copy/connectors';
import {
  noteConnectorsReading,
  readConnectorsHub,
  readConnectorsMap,
  startConnect,
  useConnectorsComputer,
  type ConnectorGuide,
  type ConnectorRule,
  type ConnectorsHub,
  type ConnectorsMapAgent,
  type ConnectorsMapRow,
  type ConnectorsMapWorkspace,
  type ConnectorsReading,
} from '../../settings/connectors';
import { useAppearance } from '../../theme/useAppearance';
import { openAddComputer } from './openAddComputer';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SettingsGroup,
  SettingsScreenLayout,
  useRowStyle,
  useSettingsStyles,
  ValueRow,
} from './SettingsControls';

/** After the browser comes back from a sign-in, the computer may take a few seconds to see the new app. */
const RECHECK_AFTER_RETURN_MS = 4_000;
/** How many names an agent's row lists before "and N more". */
const NAMES_SHOWN = 4;

type ConnectorsView =
  { kind: 'home' } | { kind: 'app'; service: string } | { kind: 'agent'; agentId: string } | { kind: 'connect' } | { kind: 'rules' };

export default function ConnectorsPage() {
  const { machine, machines } = useConnectorsComputer();
  const [reading, setReading] = useState<ConnectorsReading | null>(null);
  const [hub, setHub] = useState<ConnectorsHub | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [view, setView] = useState<ConnectorsView>({ kind: 'home' });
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
    setView({ kind: 'home' });
  }, [machine]);

  useFocusEffect(
    useCallback(() => {
      void read(true);
    }, [read]),
  );

  // Android's back closes an app, an agent or Connect app before it leaves the page.
  useFocusEffect(
    useCallback(() => {
      if (view.kind === 'home') return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setView({ kind: 'home' });
        return true;
      });
      return () => subscription.remove();
    }, [view.kind]),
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
      {view.kind === 'home' ? (
        <SettingsSection name="settings:connectors:computer">
          {map !== null && map.workspaces.length > 1 && workspace !== null ? (
            <SettingsGroup>
              <PickerRow
                label={ConnectorsCopy.workspaceLabel}
                options={map.workspaces.map((entry) => ({ value: entry.workspaceId, label: entry.name }))}
                value={workspace.workspaceId}
                onChange={(next) => {
                  setWorkspaceId(next);
                  setView({ kind: 'home' });
                }}
              />
            </SettingsGroup>
          ) : null}
          {main !== null && !main.thisComputer && main.state === 'there' && main.name.length > 0 ? (
            <Caption>{ConnectorsCopy.mainThere(main.name)}</Caption>
          ) : null}
        </SettingsSection>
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
        <WorkspaceConnectors
          key={JSON.stringify([machine.id, workspace.workspaceId])}
          workspace={workspace}
          signInsReadable={map.signInsReadable}
          hub={hub}
          view={view}
          onView={setView}
          opening={opening}
          connectError={connectError}
          onConnect={(app) => void connect(app)}
        />
      ) : null}
    </SettingsScreenLayout>
  );
}

function accountName(agent: ConnectorsMapAgent) {
  return agent.savedLogin || (agent.agent === 'claude' && agent.label !== 'Claude')
    ? `Claude · ${agent.label}`
    : agent.label;
}

function reaches(row: ConnectorsMapRow, agent: ConnectorsMapAgent) {
  return (row.cells[agent.id]?.ways.length ?? 0) > 0;
}

function nativeOnly(agent: ConnectorsMapAgent, row: ConnectorsMapRow) {
  return agent.hubIn === 'native' && !row.sources.some((source) => source === 'gh' || source === 'gws');
}

function sourceName(source: string) {
  return source === 'gh' ? 'GitHub CLI' : source === 'gws' ? 'Google Workspace CLI' : source;
}

/** A hub source under its app's name: a server connection named "Linear" or "Linear · acme" would only repeat the app's name, so it reads "its MCP server (acme)". Matches the desktop's `source_under`. */
function sourceUnder(row: ConnectorsMapRow, source: string) {
  if (source === 'gh' || source === 'gws' || source === 'Composio' || source === 'Executor') return sourceName(source);
  if (source === row.name) return ConnectorsCopy.itsServer;
  const prefix = `${row.name} · `;
  return source.startsWith(prefix) ? ConnectorsCopy.itsServerNamed(source.slice(prefix.length)) : source;
}

function throughAll(row: ConnectorsMapRow) {
  return ConnectorsCopy.through(row.sources.map((source) => sourceUnder(row, source)).join(', '));
}

/** How `agent` reaches `row`: every way it has, since an agent's own copy and the shared one both load. */
function route(row: ConnectorsMapRow, agent: ConnectorsMapAgent) {
  const ways = row.cells[agent.id]?.ways ?? [];
  const parts: string[] = [];
  if (ways.includes('hub')) parts.push(nativeOnly(agent, row) ? ConnectorsCopy.wayNative : ConnectorsCopy.wayShared);
  if (ways.includes('claudeAi')) parts.push(ConnectorsCopy.wayClaude(row.name));
  if (ways.includes('own')) parts.push(ConnectorsCopy.wayOwn);
  return parts.length ? parts.join(' · ') : ConnectorsCopy.noAccess;
}

function reach(row: ConnectorsMapRow, agents: ConnectorsMapAgent[]) {
  const count = agents.filter((agent) => reaches(row, agent)).length;
  return agents.length > 0 && count === agents.length
    ? ConnectorsCopy.allAgents
    : ConnectorsCopy.someAgents(count, agents.length);
}

function joinedNames(names: string[]) {
  if (names.length <= NAMES_SHOWN) return names.join(', ');
  return ConnectorsCopy.andMore(names.slice(0, NAMES_SHOWN).join(', '), names.length - NAMES_SHOWN);
}

/** What `agent` brings itself: its login's claude.ai connectors and the servers in its own settings. */
function builtIn(workspace: ConnectorsMapWorkspace, agent: ConnectorsMapAgent) {
  const claudeAi = workspace.rows.filter((row) => row.cells[agent.id]?.ways.includes('claudeAi'));
  const own = workspace.found.filter((found) => found.agentId === agent.id);
  const names = [
    ...new Set([...claudeAi.map((row) => row.name), ...own.map((found) => found.server || found.serviceName)]),
  ];
  return { claudeAi, own, names };
}

/** A row that only says something: a title, a muted line under it, and a value on the right. */
function InfoRow({ title, detail, value }: { title: string; detail?: string; value?: string }) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  return (
    <View style={row} accessible accessibilityLabel={[title, detail, value].filter(Boolean).join(', ')}>
      <View style={styles.linkText}>
        <Text style={styles.cardLabel}>{title}</Text>
        {detail ? <Text style={styles.linkDescription}>{detail}</Text> : null}
      </View>
      {value ? (
        <Text style={[styles.value, { flexShrink: 1, maxWidth: '55%', textAlign: 'right' }]}>{value}</Text>
      ) : null}
    </View>
  );
}

function BackRow({ onPress }: { onPress: () => void }) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={ConnectorsCopy.back}
      style={({ pressed }) => [row, { justifyContent: 'flex-start' }, pressed && styles.rowPressed]}
      onPress={onPress}
    >
      <Glyph name="chevron-left" size={18} color={appearance.mutedGlyph} />
      <Text style={styles.cardLabel}>{ConnectorsCopy.back}</Text>
    </Pressable>
  );
}

function WorkspaceConnectors({
  workspace,
  signInsReadable,
  hub,
  view,
  onView,
  opening,
  connectError,
  onConnect,
}: {
  workspace: ConnectorsMapWorkspace;
  signInsReadable: boolean;
  hub: ConnectorsHub | null;
  view: ConnectorsView;
  onView: (view: ConnectorsView) => void;
  opening: string | null;
  connectError: { app: string; message: string } | null;
  onConnect: (app: string) => void;
}) {
  const agents = workspace.agents;
  const id = workspace.workspaceId;
  const composio = hub?.composio[id];
  // A catalog entry explains setup. Only the existing Composio list and move hints authorize offering the phone's
  // browser flow, never the catalog by itself.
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
  const isShared = (guide: ConnectorGuide) =>
    workspace.rows.some((row) => row.service === guide.id && row.inHub) ||
    !!composio?.apps.some((app) => app.connected && app.slug === guide.composioApp);
  const canConnect = (guide: ConnectorGuide) => !!composio?.signedIn && options.allowed.has(guide.composioApp);
  const connectCard = (guide: ConnectorGuide) =>
    connectError?.app === guide.composioApp
      ? { tone: 'error' as const, title: ConnectorsCopy.connectFailed, detail: connectError.message }
      : null;
  const composioHelp =
    composio && !composio.signedIn ? (
      <Caption>
        {composio.unreadable ? ConnectorsCopy.composioUnreadableDetail : ConnectorsCopy.composioOutDetail}
      </Caption>
    ) : null;
  const home = () => onView({ kind: 'home' });

  if (view.kind === 'app') {
    const row = workspace.rows.find((entry) => entry.service === view.service);
    if (row === undefined) return <BackRow onPress={home} />;
    const found = workspace.found.filter((entry) => entry.service === row.service);
    const moveApp = found.find((entry) => entry.moveToHub)?.moveToHub?.app;
    const guide = options.guides.get(row.service) ?? (moveApp ? options.guides.get(moveApp) : undefined);
    const connections = (hub?.servers[id] ?? []).filter((connection) => connection.service === row.service);
    const cli = hub?.cli[id];
    return (
      <>
        <BackRow onPress={home} />
        <SettingsSection name="settings:connectors:app">
          <SectionHeader title={row.name} />
          <Caption>{row.inHub ? `${reach(row, agents)} · ${throughAll(row)}` : reach(row, agents)}</Caption>
        </SettingsSection>
        {!row.inHub && guide ? (
          <SettingsSection name="settings:connectors:share">
            <SectionHeader title={ConnectorsCopy.shareTitle(row.name)} help={ConnectorsCopy.shareDetail(row.name)} />
            {canConnect(guide) ? (
              <SettingsGroup>
                <LinkRow
                  title={ConnectorsCopy.shareWithAll}
                  description={opening === guide.composioApp ? ConnectorsCopy.connectOpening : undefined}
                  external
                  onPress={() => onConnect(guide.composioApp)}
                  card={connectCard(guide)}
                />
              </SettingsGroup>
            ) : (
              (composioHelp ?? <Caption>{ConnectorsCopy.connectOnComputer}</Caption>)
            )}
          </SettingsSection>
        ) : null}
        <SettingsSection name="settings:connectors:who">
          <SectionHeader title={ConnectorsCopy.whoCanUse} />
          <SettingsGroup>
            {agents.map((agent) => (
              <InfoRow key={agent.id} title={accountName(agent)} value={route(row, agent)} />
            ))}
          </SettingsGroup>
          {!signInsReadable ? <Caption>{ConnectorsCopy.signInsHidden}</Caption> : null}
        </SettingsSection>
        {row.inHub ? (
          <SettingsSection name="settings:connectors:how">
            <SectionHeader title={ConnectorsCopy.howShared} help={ConnectorsCopy.manageOnComputer} />
            <SettingsGroup>
              {row.sources.map((source) => {
                if (source === 'Composio')
                  return <InfoRow key={source} title={ConnectorsCopy.viaComposio} value={ConnectorsCopy.connected} />;
                if (source === 'Executor')
                  return (
                    <InfoRow
                      key={source}
                      title={ConnectorsCopy.viaExecutor}
                      detail={ConnectorsCopy.viaExecutorDetail}
                    />
                  );
                if (source === 'gh' || source === 'gws') {
                  const signIn = source === 'gh' ? cli?.gh : cli?.gws;
                  return (
                    <InfoRow
                      key={source}
                      title={source === 'gh' ? ConnectorsCopy.viaGh : ConnectorsCopy.viaGws}
                      value={signIn?.signedIn === false ? ConnectorsCopy.serverNeedsSignIn : ConnectorsCopy.serverReady}
                    />
                  );
                }
                return null;
              })}
              {connections.map((connection) => (
                <InfoRow
                  key={connection.id}
                  title={connection.name}
                  detail={connection.error || undefined}
                  value={
                    !connection.signedIn
                      ? ConnectorsCopy.serverNeedsSignIn
                      : connection.toolCount !== null
                        ? ConnectorsCopy.serverTools(connection.toolCount)
                        : ConnectorsCopy.serverReady
                  }
                />
              ))}
              {hub === null
                ? row.sources
                    .filter((source) => !['Composio', 'Executor', 'gh', 'gws'].includes(source))
                    .map((source) => <InfoRow key={source} title={source} />)
                : null}
            </SettingsGroup>
          </SettingsSection>
        ) : null}
        {found.length ? (
          <SettingsSection name="settings:connectors:found">
            <SectionHeader title={ConnectorsCopy.inOwnSettings} />
            <SettingsGroup>
              {found.map((entry) => (
                <InfoRow
                  key={`${entry.agentId}:${entry.server}`}
                  title={`${entry.server || entry.serviceName} · ${entry.agentLabel}`}
                  detail={[entry.address, entry.path].filter(Boolean).join(' · ')}
                />
              ))}
            </SettingsGroup>
          </SettingsSection>
        ) : null}
      </>
    );
  }

  if (view.kind === 'agent') {
    const agent = agents.find((entry) => entry.id === view.agentId);
    if (agent === undefined) return <BackRow onPress={home} />;
    const { claudeAi, own } = builtIn(workspace, agent);
    const gets = workspace.rows.filter((row) => row.cells[agent.id]?.ways.includes('hub')).map((row) => row.name);
    const reachLine = !agent.getsHub
      ? ConnectorsCopy.getsNone
      : agent.hubIn === 'native'
        ? ConnectorsCopy.getsNative
        : ConnectorsCopy.getsEvery;
    return (
      <>
        <BackRow onPress={home} />
        <SettingsSection name="settings:connectors:agent">
          <SectionHeader title={accountName(agent)} />
          <Caption>{agent.detail ? `${agent.detail} · ${reachLine}` : reachLine}</Caption>
        </SettingsSection>
        {claudeAi.length ? (
          <SettingsSection name="settings:connectors:own-connectors">
            <SectionHeader title={ConnectorsCopy.ownConnectors} />
            <SettingsGroup>
              {claudeAi.map((row) => (
                <LinkRow
                  key={row.service}
                  title={row.name}
                  description={row.inHub ? ConnectorsCopy.onClaudeAiShared : ConnectorsCopy.onClaudeAi}
                  onPress={() => onView({ kind: 'app', service: row.service })}
                />
              ))}
            </SettingsGroup>
          </SettingsSection>
        ) : null}
        {own.length ? (
          <SettingsSection name="settings:connectors:own-settings">
            <SectionHeader
              title={ConnectorsCopy.inItsSettings}
              help={agent.settingsPath ? ConnectorsCopy.fromFile(agent.settingsPath) : undefined}
            />
            <SettingsGroup>
              {own.map((entry) => (
                <LinkRow
                  key={entry.server}
                  title={entry.server || entry.serviceName}
                  description={[entry.address, entry.path === agent.settingsPath ? '' : entry.path]
                    .filter(Boolean)
                    .join(' · ')}
                  onPress={() => onView({ kind: 'app', service: entry.service })}
                />
              ))}
            </SettingsGroup>
          </SettingsSection>
        ) : null}
        <SettingsSection name="settings:connectors:gets">
          <SectionHeader title={ConnectorsCopy.sharedItGets} />
          <Caption>{gets.length ? joinedNames(gets) : ConnectorsCopy.noneShared}</Caption>
        </SettingsSection>
      </>
    );
  }

  if (view.kind === 'connect') {
    const guides = Array.from(options.guides.values());
    return (
      <>
        <BackRow onPress={home} />
        <SettingsSection name="settings:connectors:connect">
          <SectionHeader title={ConnectorsCopy.connectTitle} help={ConnectorsCopy.connectDetail} />
          <SettingsGroup>
            {guides.map((guide) => {
              if (isShared(guide))
                return (
                  <InfoRow
                    key={guide.id}
                    title={guide.name}
                    detail={guide.why || undefined}
                    value={ConnectorsCopy.added}
                  />
                );
              if (canConnect(guide))
                return (
                  <LinkRow
                    key={guide.id}
                    title={guide.name}
                    description={opening === guide.composioApp ? ConnectorsCopy.connectOpening : guide.why || undefined}
                    external
                    onPress={() => onConnect(guide.composioApp)}
                    card={connectCard(guide)}
                  />
                );
              return (
                <InfoRow
                  key={guide.id}
                  title={guide.name}
                  detail={guide.why || undefined}
                  value={ConnectorsCopy.onYourComputer}
                />
              );
            })}
          </SettingsGroup>
          {composioHelp}
          {guides.some((guide) => !isShared(guide) && !canConnect(guide)) ? (
            <Caption>{ConnectorsCopy.finishOnComputer}</Caption>
          ) : null}
        </SettingsSection>
      </>
    );
  }

  const ruleWord = (rule: ConnectorRule | undefined) =>
    rule === 'allow'
      ? ConnectorsCopy.ruleAllow
      : rule === 'never'
        ? ConnectorsCopy.ruleNever
        : ConnectorsCopy.ruleAsk;

  if (view.kind === 'rules') {
    return (
      <>
        <BackRow onPress={home} />
        <Caption>{ConnectorsCopy.changeOnComputer}</Caption>
        {(hub?.rules[id]?.apps ?? []).map((app) => (
          <SettingsSection key={app.key} name={`settings:connectors:rules:${app.key}`}>
            <SectionHeader title={app.name} />
            <SettingsGroup>
              {app.everything ? (
                <ValueRow
                  label={ConnectorsCopy.allowedEverything}
                  help={ConnectorsCopy.allowedEverythingDetail}
                  value={ConnectorsCopy.allowedOn}
                />
              ) : null}
              {app.tools.map((tool) => (
                <ValueRow key={tool.key} label={tool.name} value={ruleWord(tool.rule)} />
              ))}
            </SettingsGroup>
          </SettingsSection>
        ))}
      </>
    );
  }

  // Home.
  const failures = hub?.codexMcpFailures ?? [];
  const waiting = (hub?.servers[id] ?? []).filter((connection) => !connection.signedIn);
  const main = hub?.main ?? null;
  const paused = main !== null && (main.state === 'paused' || main.state === 'older') ? main.message : null;
  const attention = failures.length > 0 || waiting.length > 0 || !!composio?.unreadable || paused !== null;
  const shared = workspace.rows.filter((row) => row.inHub);
  const agentRows = agents
    .map((agent) => ({ agent, ...builtIn(workspace, agent) }))
    .filter((entry) => entry.names.length);
  const rules = hub?.rules[id];
  const cli = hub?.cli[id];
  const executor = hub?.executor ?? null;
  const signIns = [
    composio ? (composio.signedIn ? ConnectorsCopy.composioOn : ConnectorsCopy.composioOff) : null,
    executor?.installed && executor.signedIn ? ConnectorsCopy.executorOn : null,
    executor?.installed && !executor.signedIn && executor.local ? ConnectorsCopy.executorHere : null,
    cli?.gh?.installed ? (cli.gh.signedIn ? ConnectorsCopy.ghOn : ConnectorsCopy.ghOff) : null,
    cli?.gws?.signedIn ? ConnectorsCopy.gwsOn : null,
  ].filter((part): part is string => part !== null);
  const allowedApps = rules?.apps ?? [];
  const ruleExplain =
    rules?.default === 'allow'
      ? ConnectorsCopy.explainAllow
      : rules?.default === 'never'
        ? ConnectorsCopy.explainNever
        : ConnectorsCopy.explainAsk;
  return (
    <>
      {options.guides.size > 0 ? (
        <SettingsSection name="settings:connectors:connect-app">
          <SettingsGroup>
            <LinkRow title={ConnectorsCopy.connectApp} onPress={() => onView({ kind: 'connect' })} />
          </SettingsGroup>
        </SettingsSection>
      ) : null}
      {attention ? (
        <SettingsSection name="settings:connectors:attention">
          <SectionHeader title={ConnectorsCopy.needsAttention} />
          {paused !== null ? <NoticeCard title={ConnectorsCopy.mainPaused} detail={paused} /> : null}
          {composio?.unreadable ? (
            <NoticeCard title={ConnectorsCopy.composioSignIn} detail={ConnectorsCopy.composioSignInDetail} />
          ) : null}
          {waiting.map((connection) => (
            <NoticeCard
              key={connection.id}
              title={ConnectorsCopy.serverSignIn(connection.name)}
              detail={ConnectorsCopy.serverSignInDetail}
            />
          ))}
          {failures.map(({ name, reason }) => (
            <NoticeCard
              key={name}
              title={ConnectorsCopy.codexFailed(name)}
              detail={ConnectorsCopy.codexFailedDetail(reason)}
            />
          ))}
        </SettingsSection>
      ) : null}
      <SettingsSection name="settings:connectors:hub">
        <SectionHeader title={ConnectorsCopy.shared} />
        {shared.length ? (
          <SettingsGroup>
            {shared.map((row) => (
              <LinkRow
                key={row.service}
                title={row.name}
                description={`${reach(row, agents)} · ${throughAll(row)}`}
                onPress={() => onView({ kind: 'app', service: row.service })}
              />
            ))}
          </SettingsGroup>
        ) : null}
        {!shared.length ? <Caption>{ConnectorsCopy.sharedEmpty}</Caption> : null}
      </SettingsSection>
      {agentRows.length ? (
        <SettingsSection name="settings:connectors:agents">
          <SectionHeader title={ConnectorsCopy.builtIn} />
          <SettingsGroup>
            {agentRows.map(({ agent, names }) => (
              <LinkRow
                key={agent.id}
                title={accountName(agent)}
                description={joinedNames(names)}
                onPress={() => onView({ kind: 'agent', agentId: agent.id })}
              />
            ))}
          </SettingsGroup>
        </SettingsSection>
      ) : null}
      {!signInsReadable ? <Caption>{ConnectorsCopy.signInsHidden}</Caption> : null}
      <SettingsSection name="settings:connectors:approvals">
        <SectionHeader title={ConnectorsCopy.approvals} help={ConnectorsCopy.changeOnComputer} />
        <SettingsGroup>
          <ValueRow
            label={ConnectorsCopy.whenChanges}
            help={
              rules && rules.toolRules > 0 && allowedApps.length === 0
                ? [ruleExplain, ConnectorsCopy.toolRules(rules.toolRules)]
                : ruleExplain
            }
            value={ruleWord(rules?.default)}
          />
          {allowedApps.length > 0 ? (
            <LinkRow
              title={ConnectorsCopy.allowedTitle}
              description={joinedNames(allowedApps.map((app) => app.name))}
              onPress={() => onView({ kind: 'rules' })}
            />
          ) : null}
          {signIns.length ? <InfoRow title={ConnectorsCopy.signIns} detail={signIns.join(' · ')} /> : null}
        </SettingsGroup>
      </SettingsSection>
    </>
  );
}
