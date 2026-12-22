/**
 * Usage's Cost and Tokens tabs: the computer's Usage dashboard stacked for a phone (usage_window/render.rs,
 * `render_dashboard`). The period, the computers and agents it counts, the total, the chart, agents, computers, the
 * totals, cost or tokens by type, and the breakdown by model, day or computer. Every paired computer is asked for its
 * own sums (`costSummary.ts`) and they are added together, so the numbers match the computer's Usage.
 *
 * Touch only: press and drag on the chart to read a day (`UsageChart`); tap a model to open its details in a sheet
 * (`ModelSheet`), where Set price edits the user's own price.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Line, Polygon, Polyline } from 'react-native-svg';

import { AGENT_ICONS } from '../assets/agentIcons.generated';
import { COMMAND_ICONS } from '../assets/tablerIcons.generated';
import ActionSheet from '../components/common/ActionSheet';
import SegmentedStrip from '../components/common/SegmentedStrip';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { NO_BAR_INSETS } from '../components/common/verticalBar/layout';
import { UsageCopy } from '../copy';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import { useComputerUpdateAction } from '../machines/UpdateComputerCard';
import { machineTargetFor } from '../screens/terminal-screen/session-lookups';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { GhostexRadii } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';

import {
  bucketLabel,
  buildCostView,
  byType,
  computerFigures,
  computerPhase,
  figure,
  money,
  readCostSummary,
  setOwnPrice,
  share,
  stillReading,
  sumCost,
  sumTokens,
  sumValue,
  tokens,
  USAGE_PERIODS,
  type ComputerAnswer,
  type CostView as CostViewModel,
  type ModelRow,
  type PriceEntry,
  type SavedAnswer,
  type Sum,
  type UsageAgent,
  type UsageAgentInfo,
  type UsageComputer,
  type UsageMetric,
  type UsagePeriod,
} from './costSummary';
import ModelSheet from './ModelSheet';
import { pruneSavedAnswers, readSavedAnswer, saveAnswer } from './savedAnswers';
import TypeBar from './TypeBar';
import UsageChart, { agentLineColor } from './UsageChart';
import { usageProviderIconColor, usageProviderIconId } from './usageMeters';

/** While a computer is still reading its records, it is asked again this often. */
const ASK_AGAIN_MS = 3_000;
const PADDING = 12;

type Breakdown = 'model' | 'day' | 'computer';

export default function CostView({
  metric,
  horizontalInset,
  barEdges,
}: {
  metric: UsageMetric;
  horizontalInset: { left: number; right: number };
  /** Full screen: the list scrolls under the side bar to the window's edges, as Limits does. */
  barEdges: boolean;
}) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const padding = useMemo(
    () => ({ paddingLeft: PADDING + horizontalInset.left, paddingRight: PADDING + horizontalInset.right }),
    [horizontalInset.left, horizontalInset.right],
  );
  const edges = useScrollToBarEdges(padding, barEdges ? null : NO_BAR_INSETS);
  const machines = useMachinesStore((state) => state.machines);
  const paired = useMemo(() => machines.filter((machine) => machine.disabled !== true), [machines]);
  // The computers asked, as a key that only changes when one is paired, removed or turned off (a connection's
  // status changing the store asks nothing again).
  const pairedKey = paired.map((machine) => machine.id).join('\n');
  // Every computer still paired, turned off or not: saved figures of the others are removed (savedAnswers.ts). An
  // empty list is the store before it has loaded, so nothing is removed then.
  const machinesKey = machines.map((machine) => machine.id).join('\n');
  useEffect(() => {
    if (machinesKey.length > 0) void pruneSavedAnswers(machinesKey.split('\n'));
  }, [machinesKey]);
  const [period, setPeriod] = useState<UsagePeriod>(30);
  const [answers, setAnswers] = useState<Record<string, ComputerAnswer>>({});
  // Null: every computer (and one paired later).
  const [onlyComputer, setOnlyComputer] = useState<string | null>(null);
  // Null: every agent (and one a computer starts sending later).
  const [onlyAgent, setOnlyAgent] = useState<UsageAgent | null>(null);
  const [breakdown, setBreakdown] = useState<Breakdown>('model');
  const [slot, setSlot] = useState<number | null>(null);
  const [sheet, setSheet] = useState<{ model: string; agent: UsageAgent; editing: boolean } | null>(null);
  const [picker, setPicker] = useState<'computers' | 'agents' | null>(null);
  // Each computer's last counted answer for this period, shown while it is read again (savedAnswers.ts).
  const [saved, setSaved] = useState<Record<string, SavedAnswer>>({});
  // The Computers card opened or folded by hand; null follows the reading (open until all are counted).
  const [cardOpen, setCardOpen] = useState<boolean | null>(null);
  const chartTouched = useRef(false);
  const generation = useRef(0);

  /** Asks one computer, again while it is still reading its records, unless a newer ask replaced this one. */
  const askOne = useCallback(
    (id: string, ticket: number, fresh: boolean) => {
      const target = machineTargetFor(id);
      if (target === null) {
        setAnswers((current) => ({ ...current, [id]: { kind: 'failed', message: UsageCopy.noConnection } }));
        return;
      }
      readCostSummary(target, period, fresh).then(
        (state) => {
          if (ticket !== generation.current) return;
          setAnswers((current) => ({ ...current, [id]: state }));
          if (state.kind === 'ready' && state.answer.status !== 'scanning') {
            // A counted answer is the one shown next time while this computer is read.
            const entry = { at: Date.now(), answer: state.answer };
            setSaved((current) => ({ ...current, [id]: entry }));
            saveAnswer(id, period, entry);
          }
          if (stillReading(state)) setTimeout(() => ticket === generation.current && askOne(id, ticket, false), ASK_AGAIN_MS);
        },
        (error: unknown) => {
          if (ticket !== generation.current) return;
          const message = error instanceof Error ? error.message : String(error);
          setAnswers((current) => ({ ...current, [id]: { kind: 'failed', message } }));
        },
      );
    },
    [period],
  );

  const ask = useCallback(
    (refresh: boolean) => {
      generation.current += 1;
      const ticket = generation.current;
      const ids = pairedKey.length === 0 ? [] : pairedKey.split('\n');
      // Every computer is read again; until it answers, its last counted answer for this period shows.
      setAnswers(Object.fromEntries(ids.map((id) => [id, { kind: 'loading' } as const])));
      setCardOpen(null);
      for (const id of ids) {
        void readSavedAnswer(id, period).then((entry) => {
          if (ticket !== generation.current || entry === null) return;
          // An answer that came in meanwhile is newer.
          setSaved((current) => (current[id] !== undefined && current[id]!.at > entry.at ? current : { ...current, [id]: entry }));
        });
        askOne(id, ticket, refresh);
      }
    },
    [pairedKey, period, askOne],
  );

  /** Try again on a computer that did not answer. */
  const retry = useCallback(
    (id: string) => {
      setAnswers((current) => ({ ...current, [id]: { kind: 'loading' } }));
      askOne(id, generation.current, false);
    },
    [askOne],
  );

  // Another period's saved answers are not this one's.
  useEffect(() => setSaved({}), [period]);

  useEffect(() => {
    setSlot(null);
    ask(false);
    return () => {
      generation.current += 1;
    };
  }, [ask]);

  const computers: UsageComputer[] = useMemo(
    () =>
      paired.map((machine) => ({
        id: machine.id,
        name: machineDisplayLabel(machine),
        state: answers[machine.id] ?? { kind: 'loading' },
        saved: saved[machine.id] ?? null,
      })),
    [paired, answers, saved],
  );
  const chosen = useMemo(
    () =>
      new Set(
        onlyComputer !== null && paired.some((m) => m.id === onlyComputer) ? [onlyComputer] : paired.map((m) => m.id),
      ),
    [onlyComputer, paired],
  );
  const view = useMemo(
    () => buildCostView(computers, chosen, onlyAgent, metric),
    [computers, chosen, onlyAgent, metric],
  );
  const total = sumValue(view.total, metric);
  const model =
    sheet === null
      ? null
      : (view.models.find((row) => row.model === sheet.model && row.agent.id === sheet.agent) ?? null);

  const savePrice = useCallback(
    async (name: string, price: PriceEntry | null) => {
      // Every computer that answered prices the model the same way, as the computer's prices editor does.
      const targets = computers
        .filter((computer) => computer.state.kind === 'ready')
        .flatMap((computer) => {
          const target = machineTargetFor(computer.id);
          return target === null ? [] : [target];
        });
      const results = await Promise.allSettled(targets.map((target) => setOwnPrice(target, name, price)));
      const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      ask(false);
      if (failed !== undefined) throw failed.reason instanceof Error ? failed.reason : new Error(String(failed.reason));
    },
    [computers, ask],
  );

  const chosenComputers = computers.filter((computer) => chosen.has(computer.id));
  const hasFigures = chosenComputers.some((computer) => computerFigures(computer) !== null);
  const anyReading = chosenComputers.some((computer) => computerPhase(computer) === 'reading');
  const unpriced = view.total.unpriced;
  const middle = view.buckets[Math.floor((view.buckets.length - 1) / 2)];

  if (broadcastMode) {
    return (
      <ScrollView style={[styles.scroll, edges.scroll]} contentContainerStyle={[styles.content, padding, edges.content]}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Hidden in Broadcast mode</Text>
          <Text style={[styles.note, styles.flush]}>
            Spend and token totals are hidden while Broadcast mode is on. Turn Broadcast mode off to view usage details.
          </Text>
        </View>
      </ScrollView>
    );
  }

  return (
    <>
      <ScrollView
        style={[styles.scroll, edges.scroll]}
        contentContainerStyle={[styles.content, padding, edges.content]}
        onScrollBeginDrag={() => setSlot(null)}
        onTouchStart={() => {
          // A touch anywhere but the chart puts its readout away.
          if (!chartTouched.current) setSlot(null);
          chartTouched.current = false;
        }}
      >
        <View style={styles.periodRow}>
          <View style={styles.bleed}>
            <SegmentedStrip
              items={USAGE_PERIODS.map((days) => ({ key: String(days), label: UsageCopy.period[days] }))}
              selected={String(period)}
              onSelect={(key) => setPeriod(Number(key) as UsagePeriod)}
              accessibilityLabel={UsageCopy.periodLabel}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={UsageCopy.refreshCost}
            hitSlop={4}
            onPress={() => ask(true)}
            style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}
          >
            <COMMAND_ICONS.refresh size={17} color={appearance.foreground} />
          </Pressable>
        </View>
        <View style={styles.pickers}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPicker('computers')}
            style={({ pressed }) => [styles.pick, pressed && styles.pressed]}
          >
            <Text style={styles.pickLabel} numberOfLines={1}>
              {chosen.size === paired.length && paired.length !== 1
                ? UsageCopy.allComputers
                : (computers.find((c) => chosen.has(c.id))?.name ?? UsageCopy.allComputers)}
            </Text>
            <Text style={styles.chevron}>▾</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPicker('agents')}
            style={({ pressed }) => [styles.pick, pressed && styles.pressed]}
          >
            <Text style={styles.pickLabel} numberOfLines={1}>
              {onlyAgent === null
                ? UsageCopy.allAgents
                : (view.catalog.find((agent) => agent.id === onlyAgent)?.name ?? UsageCopy.allAgents)}
            </Text>
            <Text style={styles.chevron}>▾</Text>
          </Pressable>
        </View>
        <ComputersCard
          computers={chosenComputers}
          view={view}
          metric={metric}
          open={cardOpen}
          onToggle={setCardOpen}
          onRetry={retry}
          styles={styles}
        />
        {/* Grey shapes of the figures while a computer is read; with none left to read (all out of date or not
            answering), the card alone says why and no figures show, never $0. */}
        {!hasFigures && anyReading ? <Placeholders styles={styles} /> : null}
        {hasFigures ? (
          <>
            <View style={styles.totalBlock}>
              <Text style={styles.big}>{figure(total, metric)}</Text>
              <Text style={styles.sub}>{UsageCopy.totalLine(view.sessions, metric === 'cost')}</Text>
              {view.includesSaved ? <Text style={[styles.note, styles.flush]}>{UsageCopy.notLatest}</Text> : null}
              {metric === 'cost' && unpriced > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const first = view.models.find((row) => !row.priced);
                    if (first !== undefined) setSheet({ model: first.model, agent: first.agent.id, editing: true });
                  }}
                >
                  <Text style={[styles.note, styles.flush]}>
                    {UsageCopy.unpricedNote(share(unpriced, sumTokens(view.total)), tokens(sumTokens(view.total)))}{' '}
                    <Text style={styles.link}>{UsageCopy.setPrices}</Text>
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.cardTitle}>{UsageCopy.chartTitle(metric, view.hourly)}</Text>
                {view.agents.map((row) => (
                  <View key={row.agent.id} style={styles.legend}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: agentLineColor(row.agent, appearance.light, appearance.muted) },
                      ]}
                    />
                    <Text style={styles.legendLabel}>{row.agent.name}</Text>
                  </View>
                ))}
              </View>
              <UsageChart view={view} metric={metric} touchedRef={chartTouched} selected={slot} onSelect={setSlot} />
              {view.buckets.length > 0 ? (
                <View style={styles.axis}>
                  <Text style={styles.axisLabel}>{bucketLabel(view.buckets[0]!)}</Text>
                  {middle !== undefined && view.buckets.length > 2 ? (
                    <Text style={styles.axisLabel}>{bucketLabel(middle)}</Text>
                  ) : null}
                  <Text style={styles.axisLabel}>{bucketLabel(view.buckets[view.buckets.length - 1]!)}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.section}>{UsageCopy.agentsHead}</Text>
            <View style={styles.list}>
              {view.agents.map((row, index) => {
                const value = sumValue(row.sum, metric);
                const other =
                  metric === 'tokens' ? money(sumCost(row.sum)) : UsageCopy.tokenCount(tokens(sumTokens(row.sum)));
                return (
                  <ListRow
                    key={row.agent.id}
                    first={index === 0}
                    icon={<AgentLogo agent={row.agent} />}
                    name={row.agent.name}
                    meta={`${share(value, total)} · ${other} · ${UsageCopy.sessions(row.sessions)}`}
                    value={figure(value, metric)}
                    styles={styles}
                  />
                );
              })}
            </View>
            <View style={styles.tiles}>
              <Tile label={UsageCopy.tile.processedTokens} value={tokens(sumTokens(view.total))} styles={styles} />
              <Tile label={UsageCopy.tile.cacheSavings} value={money(view.total.savings)} styles={styles} />
              <Tile label={UsageCopy.tile.cachedInput} value={tokens(view.total.cacheRead)} styles={styles} />
              <Tile
                label={UsageCopy.tile.uncachedInput}
                value={tokens(view.total.input + view.total.cacheWrite)}
                styles={styles}
              />
              <Tile label={UsageCopy.tile.output} value={tokens(view.total.output)} styles={styles} />
              <Tile label={UsageCopy.tile.sessions} value={String(view.sessions)} styles={styles} />
            </View>
            <Text style={styles.section}>{metric === 'tokens' ? UsageCopy.tokensByType : UsageCopy.costByType}</Text>
            <TypeBar
              parts={byType(view.total).map(([key, cost, count]) => [key, metric === 'tokens' ? count : cost])}
            />
            <View style={styles.bleed}>
              <SegmentedStrip
                items={(['model', 'day', 'computer'] as const).map((key) => ({
                  key,
                  label: key === 'day' && view.hourly ? UsageCopy.breakdown.hour : UsageCopy.breakdown[key],
                }))}
                selected={breakdown}
                onSelect={setBreakdown}
                accessibilityLabel={UsageCopy.breakdownLabel}
              />
            </View>
            <Breakdowns
              view={view}
              metric={metric}
              breakdown={breakdown}
              onModel={(row) => setSheet({ model: row.model, agent: row.agent.id, editing: false })}
              styles={styles}
            />
          </>
        ) : null}
      </ScrollView>
      <ModelSheet
        model={model}
        metric={metric}
        hourly={view.hourly}
        totalCost={sumCost(view.total)}
        ownPrice={model === null ? null : (view.ownPrices[model.model.toLowerCase()] ?? null)}
        listPrice={model === null ? null : (view.listPrices[model.model] ?? null)}
        startEditing={sheet?.editing === true}
        onSave={savePrice}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={picker === 'computers'}
        title={UsageCopy.computersHead}
        onClose={() => setPicker(null)}
        items={[
          {
            key: 'all',
            label: UsageCopy.allComputers,
            selected: onlyComputer === null,
            onPress: () => {
              setOnlyComputer(null);
              setPicker(null);
            },
          },
          ...computers.map((computer) => ({
            key: computer.id,
            label: computer.name,
            selected: onlyComputer === computer.id,
            onPress: () => {
              setOnlyComputer(computer.id);
              setPicker(null);
            },
          })),
        ]}
      />
      <ActionSheet
        visible={picker === 'agents'}
        title={UsageCopy.agentsHead}
        onClose={() => setPicker(null)}
        items={[
          { key: 'all', agent: null, label: UsageCopy.allAgents },
          ...view.catalog.map((agent) => ({ key: `agent:${agent.id}`, agent: agent.id, label: agent.name })),
        ].map((choice) => ({
          key: choice.key,
          label: choice.label,
          selected: choice.agent === onlyAgent,
          onPress: () => {
            setOnlyAgent(choice.agent);
            setPicker(null);
          },
        }))}
      />
    </>
  );
}

/** Claude, Codex and Antigravity keep the logo Limits draws them with; any other agent takes the icon its computer sent. */
const LIMITS_LOGOS = new Set(['claude', 'codex', 'antigravity']);

function AgentLogo({ agent }: { agent: UsageAgentInfo }) {
  const appearance = useAppearance();
  const id = usageProviderIconId(LIMITS_LOGOS.has(agent.id) ? agent.id : agent.icon);
  const Icon = AGENT_ICONS[id];
  return Icon === undefined ? null : (
    <Icon size={15} color={usageProviderIconColor(id, appearance.light, appearance.foreground)} />
  );
}

/**
 * The Computers card at the top of Cost and Tokens: the one place each chosen computer's state shows (a spinner while
 * it is read, its figure once counted, Update or Try again when it can't be counted), under a first line that sums
 * them up. It folds once all are counted; tapping the first line opens or folds it.
 *
 * CDXC:AgentProviders 2026-12-05 DECISION: User picked option C of the Usage loading mockups ("Computers card at the
 * top"), on the computer and the phone: the Computers list moves to the top and replaces the notes above the
 * figures; grey placeholders shaped like the figures show until a computer answers; nothing shows twice, so the
 * computer picker lists no state (usage_window/render.rs `render_computers_card`).
 */
function ComputersCard({
  computers,
  view,
  metric,
  open,
  onToggle,
  onRetry,
  styles,
}: {
  computers: UsageComputer[];
  view: CostViewModel;
  metric: UsageMetric;
  open: boolean | null;
  onToggle: (open: boolean) => void;
  onRetry: (id: string) => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const appearance = useAppearance();
  if (computers.length === 0) return null;
  const reading = computers.filter((computer) => computerPhase(computer) === 'reading');
  const counted = computers.filter((computer) => computerPhase(computer) === 'counted').length;
  const allCounted = counted === computers.length;
  const shown = open ?? !allCounted;
  const summary =
    reading.length === 1
      ? UsageCopy.cardReadingOne(reading[0]!.name)
      : reading.length > 1
        ? UsageCopy.cardReadingSome(reading.length)
        : allCounted
          ? computers.length === 1
            ? UsageCopy.cardCountedOne(computers[0]!.name)
            : UsageCopy.cardCountedAll(computers.length)
          : UsageCopy.cardCountedSome(counted, computers.length);
  const summaryIcon =
    reading.length > 0 ? (
      <ActivityIndicator size="small" color={appearance.muted} />
    ) : allCounted ? (
      <Text style={[styles.stateGlyph, styles.good]}>✓</Text>
    ) : (
      <Text style={[styles.stateGlyph, styles.warm]}>!</Text>
    );
  return (
    <View style={styles.list}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${summary}. ${shown ? UsageCopy.hideComputers : UsageCopy.showComputers}`}
        onPress={() => onToggle(!shown)}
        style={({ pressed }) => [styles.cardRow, pressed && styles.pressed]}
      >
        <View style={styles.stateIcon}>{summaryIcon}</View>
        <Text style={[styles.rowName, styles.grow]} numberOfLines={1}>
          {summary}
        </Text>
        <Text style={styles.chevron}>{shown ? '▴' : '▾'}</Text>
      </Pressable>
      {shown
        ? computers.map((computer) => (
            <ComputerRow
              key={computer.id}
              computer={computer}
              sum={view.computers.find((entry) => entry.id === computer.id)?.sum}
              metric={metric}
              onRetry={onRetry}
              styles={styles}
            />
          ))
        : null}
    </View>
  );
}

function ComputerRow({
  computer,
  sum,
  metric,
  onRetry,
  styles,
}: {
  computer: UsageComputer;
  /** Its figures (live, or saved while it is read); undefined when it adds none. */
  sum: Sum | undefined;
  metric: UsageMetric;
  onRetry: (id: string) => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const appearance = useAppearance();
  const phase = computerPhase(computer);
  const value = sum === undefined ? null : figure(sumValue(sum, metric), metric);
  const partial = computer.state.kind === 'ready' && computer.state.answer.status === 'partial';
  return (
    <View style={[styles.cardRow, styles.divided]}>
      <View style={styles.stateIcon}>
        {phase === 'reading' ? (
          <ActivityIndicator size="small" color={appearance.muted} />
        ) : phase === 'counted' ? (
          <Text style={[styles.stateGlyph, styles.good]}>✓</Text>
        ) : phase === 'outdated' ? (
          <Text style={[styles.stateGlyph, styles.warm]}>!</Text>
        ) : (
          <Text style={[styles.stateGlyph, styles.mutedGlyph]}>×</Text>
        )}
      </View>
      <View style={styles.rowMain}>
        <Text style={styles.computerName} numberOfLines={1}>
          {computer.name}
        </Text>
        {partial ? <Text style={styles.rowMeta}>{UsageCopy.partialRow}</Text> : null}
      </View>
      {phase === 'counted' ? <Text style={styles.rowValue}>{value ?? ''}</Text> : null}
      {phase === 'reading' ? (
        computer.saved !== null && value !== null ? (
          // Its last saved figure, said to be not the latest.
          <View style={styles.savedFigure}>
            <Text style={styles.rowSmall}>
              {UsageCopy.savedAgo(Math.floor((Date.now() - computer.saved.at) / 60_000))}
            </Text>
            <Text style={styles.savedValue}>{value}</Text>
          </View>
        ) : (
          <Text style={styles.rowMeta}>{UsageCopy.reading}</Text>
        )
      ) : null}
      {phase === 'outdated' ? (
        <>
          <Text style={styles.warnText}>{UsageCopy.needsUpdate}</Text>
          <UpdateButton machineId={computer.id} styles={styles} />
        </>
      ) : null}
      {phase === 'failed' ? (
        <>
          <Text
            style={styles.warnText}
            accessibilityHint={computer.state.kind === 'failed' ? computer.state.message : undefined}
          >
            {UsageCopy.didntAnswer}
          </Text>
          <RowButton label={UsageCopy.tryAgain} onPress={() => onRetry(computer.id)} styles={styles} />
        </>
      ) : null}
    </View>
  );
}

/** Update on a computer whose Ghostex is too old: the same update the "Update Ghostex on a computer" cards start. */
function UpdateButton({ machineId, styles }: { machineId: string; styles: ReturnType<typeof createStyles> }) {
  const { action, updating } = useComputerUpdateAction(machineId);
  if (action === null) return null;
  return (
    <RowButton
      // The status read the hook starts on its own is not an update: it keeps saying Update, disabled meanwhile.
      label={updating ? UsageCopy.updating : UsageCopy.update}
      onPress={action.onPress}
      disabled={action.busy === true || action.disabled === true}
      styles={styles}
    />
  );
}

function RowButton({
  label,
  onPress,
  disabled = false,
  styles,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.rowButton, pressed && styles.pressed]}
    >
      <Text style={[styles.rowButtonLabel, disabled && styles.mutedGlyph]}>{label}</Text>
    </Pressable>
  );
}

/** The total, the chart and the Agents list as grey shapes until a computer answers. */
function Placeholders({ styles }: { styles: ReturnType<typeof createStyles> }) {
  return (
    <View accessible accessibilityLabel={UsageCopy.loadingCost} style={styles.placeholders}>
      <View style={styles.totalBlock}>
        <View style={[styles.block, { width: 150, height: 32 }]} />
        <View style={[styles.block, { width: 170, height: 12, marginTop: 6 }]} />
      </View>
      <ChartSkeleton styles={styles} />
      <View style={styles.list}>
        {[0, 1, 2].map((index) => (
          <View key={index} style={[styles.row, index > 0 && styles.divided]}>
            <View style={[styles.block, { width: 18, height: 18 }]} />
            <View style={styles.rowMain}>
              <View style={[styles.block, { width: '45%', height: 12 }]} />
              <View style={[styles.block, { width: '75%', height: 10 }]} />
            </View>
            <View style={[styles.block, { width: 52, height: 14 }]} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** The chart skeleton's two lines: base height, swing and pace, each a share of the plot's height. */
const SKELETON_LINES: [number, number, number][] = [
  [0.58, 0.12, 0.55],
  [0.28, 0.07, 0.8],
];
const SKELETON_POINTS = 24;
/** UsageChart's plot height. */
const SKELETON_HEIGHT = 150;

/**
 * The chart until a computer answers: a skeleton laid out as the loaded chart card is (title and
 * legend, the gridlines, two soft lines over their area and the dates), in the placeholders' grey.
 *
 * CDXC:AgentProviders 2026-12-05 DECISION:
 * User, of the flat grey box that stood for the chart while Usage loads: it should be a skeleton of the real chart, shaped like the loaded one: faint title and legend dots, the axis stubs and gridlines, a couple of soft placeholder lines and area, and the date stubs, all in the same muted placeholder colour, matching the computer's (usage_window/render.rs `placeholder_chart`). The phone's chart has no figures up its side, so its skeleton has none either.
 */
function ChartSkeleton({ styles }: { styles: ReturnType<typeof createStyles> }) {
  const appearance = useAppearance();
  const [width, setWidth] = useState(0);
  const h = SKELETON_HEIGHT;
  const grid = [0, 1, 2, 3].map((i) => 2 + (i * (h - 8)) / 3);
  const lines = SKELETON_LINES.map(([base, swing, pace]) =>
    Array.from({ length: SKELETON_POINTS }, (_, i) => {
      const share = base + swing * Math.sin(i * pace) + swing * 0.5 * Math.sin(i * pace * 2.3 + 1);
      return `${((i * width) / (SKELETON_POINTS - 1)).toFixed(1)},${(h * (1 - share)).toFixed(1)}`;
    }).join(' '),
  );
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={[styles.block, { width: 72, height: 13 }]} />
        {[40, 36, 52].map((legendWidth) => (
          <View key={legendWidth} style={styles.legend}>
            <View style={[styles.dot, { backgroundColor: appearance.neutralFill }]} />
            <View style={[styles.block, { width: legendWidth, height: 10 }]} />
          </View>
        ))}
      </View>
      <View style={{ height: h }} onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={h}>
            {grid.map((gy) => (
              <Line key={gy} x1={0} x2={width} y1={gy} y2={gy} stroke={appearance.border} strokeWidth={1} />
            ))}
            {lines.map((points) => (
              <Polygon key={`area-${points}`} points={`0,${h} ${points} ${width},${h}`} fill={appearance.neutralFill} fillOpacity={0.55} />
            ))}
            {lines.map((points) => (
              <Polyline
                key={`line-${points}`}
                points={points}
                fill="none"
                stroke={appearance.neutralFill}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          </Svg>
        ) : null}
      </View>
      <View style={styles.axis}>
        {[0, 1, 2].map((index) => (
          <View key={index} style={[styles.block, { width: 40, height: 9 }]} />
        ))}
      </View>
    </View>
  );
}

function Breakdowns({
  view,
  metric,
  breakdown,
  onModel,
  styles,
}: {
  view: CostViewModel;
  metric: UsageMetric;
  breakdown: Breakdown;
  onModel: (row: ModelRow) => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const appearance = useAppearance();
  const total = sumValue(view.total, metric);
  if (breakdown === 'model') {
    const top = Math.max(0, ...view.models.map((row) => sumValue(row.sum, metric))) || 1;
    return (
      <View style={styles.list}>
        {view.models.map((row, index) => {
          const value = sumValue(row.sum, metric);
          const count = sumTokens(row.sum);
          return (
            <Pressable
              key={`${row.agent.id}:${row.model}`}
              accessibilityRole="button"
              onPress={() => onModel(row)}
              style={({ pressed }) => [styles.row, index > 0 && styles.divided, pressed && styles.pressed]}
            >
              <AgentLogo agent={row.agent} />
              <View style={styles.rowMain}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {row.model}
                </Text>
                {metric === 'cost' && !row.priced && sumCost(row.sum) === 0 ? (
                  <Text style={styles.rowMeta}>{UsageCopy.noKnownPrice}</Text>
                ) : (
                  <View style={styles.shareTrack}>
                    <View style={[styles.shareFill, { width: `${(value / top) * 100}%` }]} />
                  </View>
                )}
              </View>
              <View style={styles.rowValues}>
                <Text style={styles.rowValue}>
                  {metric === 'cost' && !row.priced && sumCost(row.sum) === 0
                    ? UsageCopy.unpriced
                    : figure(value, metric)}
                </Text>
                <Text style={styles.rowSmall}>
                  {metric === 'cost'
                    ? `${share(value, total)} · ${tokens(count)}`
                    : `${share(value, total)} · ${money(sumCost(row.sum))}`}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  if (breakdown === 'day') {
    return (
      <View style={styles.list}>
        {view.days.map((day, index) => {
          const parts = view.agents.map((row) => [row.agent, day.byAgent[row.agent.id]] as const);
          const sum = parts.reduce((acc, [, s]) => acc + (s === undefined ? 0 : sumValue(s, metric)), 0);
          const other = parts.reduce(
            (acc, [, s]) => acc + (s === undefined ? 0 : metric === 'tokens' ? sumCost(s) : sumTokens(s)),
            0,
          );
          return (
            <View key={day.bucket} style={[styles.row, index > 0 && styles.divided]}>
              <View style={styles.rowMain}>
                <Text style={styles.rowName}>{bucketLabel(day.bucket)}</Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {parts
                    .map(([agent, s]) => `${agent.name} ${figure(s === undefined ? 0 : sumValue(s, metric), metric)}`)
                    .join(' · ')}
                </Text>
              </View>
              <View style={styles.rowValues}>
                <Text style={styles.rowValue}>{figure(sum, metric)}</Text>
                <Text style={styles.rowSmall}>{metric === 'tokens' ? money(other) : tokens(other)}</Text>
              </View>
            </View>
          );
        })}
      </View>
    );
  }
  // The computers that add figures; the Computers card above says why any other one doesn't.
  return (
    <View style={styles.list}>
      {view.computers.map(({ id, name, sum }, index) => (
        <ListRow
          key={id}
          first={index === 0}
          icon={<COMMAND_ICONS.deviceDesktop size={15} color={appearance.muted} />}
          name={name}
          meta={`${share(sumValue(sum, metric), total)} · ${metric === 'tokens' ? money(sumCost(sum)) : UsageCopy.tokenCount(tokens(sumTokens(sum)))}`}
          value={figure(sumValue(sum, metric), metric)}
          styles={styles}
        />
      ))}
    </View>
  );
}

function ListRow({
  first,
  icon,
  name,
  meta,
  value,
  styles,
}: {
  first: boolean;
  icon: ReactNode;
  name: string;
  meta: string;
  value: string;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={[styles.row, !first && styles.divided]}>
      {icon}
      <View style={styles.rowMain}>
        <Text style={styles.rowName} numberOfLines={1}>
          {name}
        </Text>
        {meta.length > 0 ? (
          <Text style={styles.rowMeta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function Tile({ label, value, styles }: { label: string; value: string; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.tileValue}>{value}</Text>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    scroll: { flex: 1, backgroundColor: appearance.background },
    content: { paddingTop: 4, paddingBottom: 28, gap: 12 },
    bleed: { marginHorizontal: -PADDING },
    periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    refresh: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    pressed: { backgroundColor: appearance.cardActive },
    pickers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    pick: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: '100%',
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    pickLabel: { flexShrink: 1, color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    chevron: { color: appearance.muted, fontSize: 12 },
    totalBlock: { gap: 2, paddingHorizontal: 4 },
    big: { color: appearance.foreground, fontSize: 32, fontWeight: '700' },
    sub: { color: appearance.muted, fontSize: 13 },
    note: { color: appearance.muted, fontSize: 12, lineHeight: 17, paddingHorizontal: 4 },
    /** Inside the total block, which is already inset. */
    flush: { paddingHorizontal: 0 },
    link: { color: appearance.foreground, textDecorationLine: 'underline' },
    card: { gap: 8, padding: 12, borderRadius: GhostexRadii.section, backgroundColor: appearance.card },
    cardHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
    cardTitle: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    legend: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    legendLabel: { color: appearance.muted, fontSize: 12 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    axis: { flexDirection: 'row', justifyContent: 'space-between' },
    axisLabel: { color: appearance.muted, fontSize: 11 },
    section: {
      color: appearance.muted,
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      paddingHorizontal: 4,
      marginBottom: -4,
    },
    list: { borderRadius: GhostexRadii.section, backgroundColor: appearance.card, overflow: 'hidden' },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 10,
      paddingHorizontal: 12,
      minHeight: 52,
    },
    divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: appearance.border },
    rowMain: { flex: 1, minWidth: 0, gap: 3 },
    rowName: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    rowMeta: { color: appearance.muted, fontSize: 12 },
    rowValues: { alignItems: 'flex-end', gap: 2 },
    rowValue: { color: appearance.foreground, fontSize: 14, fontWeight: '700' },
    rowSmall: { color: appearance.muted, fontSize: 11 },
    shareTrack: { height: 4, borderRadius: 2, backgroundColor: appearance.control, overflow: 'hidden' },
    shareFill: { height: 4, borderRadius: 2, backgroundColor: appearance.muted },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: {
      flexBasis: '47%',
      flexGrow: 1,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: GhostexRadii.card,
      backgroundColor: appearance.card,
    },
    tileLabel: { color: appearance.muted, fontSize: 12 },
    tileValue: { color: appearance.foreground, fontSize: 18, fontWeight: '700', marginTop: 2 },
    /** The Computers card's rows: lower than a list row, as the computer's card draws them. */
    cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 12 },
    grow: { flex: 1, minWidth: 0 },
    stateIcon: { width: 18, alignItems: 'center' },
    stateGlyph: { fontSize: 15, fontWeight: '700' },
    good: { color: appearance.light ? '#2f8a4e' : '#5bbf7a' },
    warm: { color: appearance.light ? '#a8650f' : '#e2a03f' },
    mutedGlyph: { color: appearance.muted },
    computerName: { color: appearance.foreground, fontSize: 14 },
    warnText: { color: appearance.light ? '#a8650f' : '#e2a03f', fontSize: 13 },
    savedFigure: { alignItems: 'flex-end', gap: 1 },
    savedValue: { color: appearance.muted, fontSize: 14, fontWeight: '600' },
    rowButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    rowButtonLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    placeholders: { gap: 12 },
    block: { borderRadius: 6, backgroundColor: appearance.neutralFill },
  });
