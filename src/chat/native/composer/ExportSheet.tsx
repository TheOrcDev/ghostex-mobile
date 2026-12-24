/**
 * Export, the phone form of desktop's dialog (`apps/desktop/src/app/window/export_transcript_modal.rs`): what the
 * file includes, then the saved file's path. It opens from More actions > Export.
 *
 * Desktop's Open Location is left out: the file is on the computer.
 *
 * CDXC:TranscriptExport 2026-12-23 DECISION:
 * User (Q2393): "i don't need this handoff interface to be shown i think. we need to just call it export and put it
 * bit hidden in the menus. to actually switch between machines or switch agents it's all done from the machine picker
 * pill or the model picker ui". The sheet only saves the file; the handoff half of 2026-10-31 is gone.
 *
 * CDXC:TranscriptExport 2026-11-03 DECISION:
 * User (Q1150 to Q1159): Include also holds History, as on desktop: a "Whole conversation" switch and, while it is off, a full-width slider row (label and value on one line, the slider under it) over the last 1 to 100 turns, starting on 20 and remembered. Under it the computer's count: "10 of 120 turns · about 9k tokens (the whole is 87k)". The count is `ghostex count-transcript-turns`; a computer from before History has no such verb and its export would ignore `--last-turns`, so History stays hidden there and the export asks for no cut.
 */

import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';

import { MaskedPath } from '../../../broadcast/Masked';
import { SwitchRow } from '../../../components/common/SwitchRow';
import { SLIDER_THUMB_SIZE, SLIDER_TOUCH_HEIGHT, useSliderTouch } from '../../../components/common/useSliderTouch';
import {
  HANDOFF_HISTORY_STOPS,
  handoffHistoryEstimate,
  handoffHistoryLabel,
  handoffHistoryStopIndex,
  handoffIncludeSummary,
  handoffLastTurns,
  parseHandoffPrefs,
  type HandoffHistory,
  type HandoffInclude,
  type HandoffPrefs,
} from '../../../contract/handoff/handoff';
import type { MachineConnectionTarget } from '../../../machines/credentials';
import { countTranscriptTurns, exportTranscript, type TranscriptTurnCount } from '../sessionShell';
import { loadHandoffPrefs, saveHandoffPrefs } from './handoffPrefsStore';
import { Glyph } from './icons';
import { ErrorLine } from '../cards/ErrorLine';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Sheet } from './Sheet';

const TITLE = 'Export';
const DESCRIPTION = 'Ghostex writes this chat to a Markdown file in its exports folder. Pick what to include.';
const INCLUDE = 'Include';
const INCLUDE_NOTHING = 'Messages only';
const INCLUDE_ROWS: readonly { key: keyof HandoffInclude; label: string; description: string }[] = [
  {
    key: 'commands',
    label: 'Commands & output',
    description: 'Terminal commands the agent ran, with the tail of their output.',
  },
  { key: 'patches', label: 'File changes', description: 'The patches the agent applied to files.' },
  { key: 'reasoning', label: 'Reasoning', description: "The agent's own reasoning sections." },
];
const HISTORY = 'History';
const WHOLE_CONVERSATION = 'Whole conversation';
const WHOLE_CONVERSATION_DESCRIPTION = 'Off, the file keeps the last turns and lists what you asked before them.';
const SAVED_AS_MARKDOWN = 'Saved as Markdown';
const EXPORT_FAILED = 'The transcript export failed.';

type Stage =
  | { kind: 'options' }
  | { kind: 'exporting' }
  | { kind: 'done'; path: string }
  | { kind: 'failed'; message: string };

export function ExportSheet({
  visible,
  machine,
  projectId,
  sessionId,
  onClose,
}: {
  visible: boolean;
  machine: MachineConnectionTarget;
  projectId: string;
  sessionId: string;
  onClose: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [stage, setStage] = useState<Stage>({ kind: 'options' });
  const [copied, setCopied] = useState(false);
  const [include, setInclude] = useState<HandoffInclude>({ commands: false, patches: false, reasoning: false });
  const [includeOpen, setIncludeOpen] = useState(false);
  const [history, setHistory] = useState<HandoffHistory>(parseHandoffPrefs(null).history);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  /** The computer's last count and the Include it counted; null for a computer that can't count. */
  const [turnCount, setTurnCount] = useState<{ key: string; count: TranscriptTurnCount | null } | null>(null);
  /** The saved choices. */
  const saved = useRef<HandoffPrefs>(parseHandoffPrefs(null));

  // Each opening starts with the choices the user left.
  useEffect(() => {
    if (!visible) return undefined;
    setStage({ kind: 'options' });
    setCopied(false);
    setPrefsLoaded(false);
    setTurnCount(null);
    let current = true;
    void loadHandoffPrefs().then((prefs) => {
      if (!current) return;
      saved.current = prefs;
      setInclude(prefs.include);
      setIncludeOpen(prefs.includeOpen);
      setHistory(prefs.history);
      setPrefsLoaded(true);
    });
    return () => {
      current = false;
    };
  }, [visible]);

  // History's count, once per Include; the export it estimates writes nothing.
  const includeKey = `${include.commands} ${include.patches} ${include.reasoning}`;
  useEffect(() => {
    if (!visible || !prefsLoaded) return undefined;
    let current = true;
    void countTranscriptTurns(machine, sessionId, projectId, include).then((count) => {
      if (current) setTurnCount({ key: includeKey, count });
    });
    return () => {
      current = false;
    };
    // `includeKey` names the Include this counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, prefsLoaded, includeKey]);

  if (!visible) return null;
  // Shown once the computer has counted, so a computer that would ignore `--last-turns` never shows it.
  const historySupported = turnCount !== null && turnCount.count !== null;
  const historyEstimate =
    turnCount !== null && turnCount.key === includeKey && turnCount.count !== null
      ? handoffHistoryEstimate(history, turnCount.count.turns, turnCount.count.bytes, turnCount.count.lastTurnsBytes)
      : null;
  const includeText =
    INCLUDE_ROWS.filter((row) => include[row.key])
      .map((row) => row.label)
      .join(', ') || INCLUDE_NOTHING;
  const busy = stage.kind === 'exporting';
  const done = stage.kind === 'done';
  const disabled = busy || done;
  const primaryLabel = busy ? 'Exporting…' : stage.kind === 'failed' ? 'Try Again' : 'Export';

  /** Saves Include as it is now. */
  const persist = (changes: Partial<HandoffPrefs>): void => {
    saved.current = { ...saved.current, ...changes };
    saveHandoffPrefs(saved.current);
  };

  const run = (): void => {
    if (disabled) return;
    setStage({ kind: 'exporting' });
    const lastTurns = historySupported ? handoffLastTurns(history) : null;
    void exportTranscript(machine, sessionId, projectId, include, lastTurns).then(
      (path) => setStage({ kind: 'done', path }),
      (error: unknown) => {
        const message = error instanceof Error ? error.message.trim() : '';
        setStage({ kind: 'failed', message: message.length > 0 ? message : EXPORT_FAILED });
      },
    );
  };

  return (
    <Sheet visible onClose={busy ? () => undefined : onClose} title={TITLE} maxHeight="90%">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.description}>{DESCRIPTION}</Text>
        {!done ? (
          <Pressable
            disabled={disabled}
            onPress={() => {
              const next = !includeOpen;
              setIncludeOpen(next);
              persist({ includeOpen: next });
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: includeOpen }}
            style={[styles.includeHeader, disabled ? styles.dim : null]}
          >
            <Glyph name={includeOpen ? 'chevron-down' : 'chevron-right'} size={16} color={P.muted} />
            <Text style={styles.section}>{INCLUDE}</Text>
            <Text style={styles.includeSummary} numberOfLines={1}>
              {historySupported ? handoffIncludeSummary(history, includeText) : includeText}
            </Text>
          </Pressable>
        ) : null}
        {!done && includeOpen && historySupported ? (
          <View style={styles.optionList}>
            <SwitchRow
              value={history.all}
              disabled={disabled}
              onValueChange={(all) => {
                const next = { ...history, all };
                setHistory(next);
                persist({ history: next });
              }}
              label={WHOLE_CONVERSATION}
              style={styles.includeRow}
            >
              <View style={styles.includeText}>
                <Text style={styles.optionText}>{WHOLE_CONVERSATION}</Text>
                <Text style={styles.cardDescription}>{WHOLE_CONVERSATION_DESCRIPTION}</Text>
              </View>
              <Switch
                value={history.all}
                disabled={disabled}
                onValueChange={(all) => {
                  const next = { ...history, all };
                  setHistory(next);
                  persist({ history: next });
                }}
              />
            </SwitchRow>
            {!history.all ? (
              <HistorySlider
                history={history}
                disabled={disabled}
                onChange={(turns) => {
                  const next = { ...history, turns };
                  setHistory(next);
                  persist({ history: next });
                }}
              />
            ) : null}
            {historyEstimate !== null ? <Text style={styles.historyHint}>{historyEstimate}</Text> : null}
          </View>
        ) : null}
        {!done && includeOpen ? (
          <View style={styles.optionList}>
            {INCLUDE_ROWS.map((row) => (
              <SwitchRow
                key={row.key}
                value={include[row.key]}
                disabled={disabled}
                onValueChange={(on) => {
                  const next = { ...include, [row.key]: on };
                  setInclude(next);
                  persist({ include: next });
                }}
                label={row.label}
                style={styles.includeRow}
              >
                <View style={styles.includeText}>
                  <Text style={styles.optionText}>{row.label}</Text>
                  <Text style={styles.cardDescription}>{row.description}</Text>
                </View>
                <Switch
                  value={include[row.key]}
                  disabled={disabled}
                  onValueChange={(on) => {
                    const next = { ...include, [row.key]: on };
                    setInclude(next);
                    persist({ include: next });
                  }}
                />
              </SwitchRow>
            ))}
          </View>
        ) : null}
        {stage.kind === 'failed' ? <ErrorLine message={stage.message} /> : null}
        {stage.kind === 'done' ? (
          <View style={styles.result}>
            <View style={styles.resultTitle}>
              <Glyph name="check" size={16} color="#22c55e" />
              <Text style={styles.resultTitleText}>{SAVED_AS_MARKDOWN}</Text>
            </View>
            <Text selectable style={styles.path}>
              <MaskedPath path={stage.path} />
            </Text>
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <Pressable
          disabled={busy}
          onPress={onClose}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null, busy ? styles.dim : null]}
        >
          <Text style={styles.buttonText}>{done ? 'Done' : 'Cancel'}</Text>
        </Pressable>
        {stage.kind === 'done' ? (
          <Pressable
            onPress={() => {
              void Clipboard.setStringAsync(stage.path).then(() => setCopied(true));
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
          >
            <Text style={styles.buttonText}>{copied ? 'Path Copied' : 'Copy Path'}</Text>
          </Pressable>
        ) : (
          <Pressable
            disabled={disabled}
            onPress={run}
            accessibilityRole="button"
            accessibilityState={{ disabled, busy }}
            style={({ pressed }) => [
              styles.button,
              styles.primary,
              pressed ? styles.pressedPrimary : null,
              disabled ? styles.dim : null,
            ]}
          >
            {busy ? <ActivityIndicator size="small" color={P.send.ink} /> : null}
            <Text style={styles.primaryText} numberOfLines={1}>
              {primaryLabel}
            </Text>
          </Pressable>
        )}
      </View>
    </Sheet>
  );
}

/**
 * History's slider row: the label and its value on one line, the slider under it, snapping to
 * `HANDOFF_HISTORY_STOPS`. The touch handling is `SteppedSlider`'s (`useSliderTouch`), over the
 * stops rather than a linear range and in this sheet's colors.
 */
function HistorySlider({
  history,
  disabled,
  onChange,
}: {
  history: HandoffHistory;
  disabled: boolean;
  onChange: (turns: number) => void;
}) {
  const styles = useStyles();
  const last = HANDOFF_HISTORY_STOPS.length - 1;
  const index = handoffHistoryStopIndex(history.turns);
  const progress = index / last;
  const label = handoffHistoryLabel(history);
  const moveTo = (next: number): void => {
    const turns = HANDOFF_HISTORY_STOPS[Math.min(last, Math.max(0, next))];
    if (turns !== undefined && turns !== history.turns) onChange(turns);
  };
  const { touchTrack } = useSliderTouch({
    value: history.turns,
    progress,
    disabled,
    valueAt: (ratio) => HANDOFF_HISTORY_STOPS[Math.round(ratio * last)] ?? history.turns,
    onChange,
  });
  return (
    <View style={[styles.historyRow, disabled ? styles.dim : null]}>
      <View style={styles.historyHeader}>
        <Text style={styles.optionText}>{HISTORY}</Text>
        <Text style={styles.historyValue}>{label}</Text>
      </View>
      <View
        accessible
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        accessibilityLabel={HISTORY}
        accessibilityRole="adjustable"
        accessibilityState={{ disabled }}
        accessibilityValue={{ min: 0, max: last, now: index, text: label }}
        onAccessibilityAction={(event) => {
          if (disabled) return;
          if (event.nativeEvent.actionName === 'increment') moveTo(index + 1);
          if (event.nativeEvent.actionName === 'decrement') moveTo(index - 1);
        }}
        {...touchTrack}
        style={styles.historyTouch}
      >
        <View pointerEvents="none" style={styles.historyTrack}>
          <View style={[styles.historyFill, { width: `${progress * 100}%` }]} />
        </View>
        <View pointerEvents="none" style={[styles.historyThumb, { left: `${progress * 100}%` }]} />
      </View>
      <View style={styles.historyRange}>
        <Text style={styles.historyRangeText}>{HANDOFF_HISTORY_STOPS[0]}</Text>
        <Text style={styles.historyRangeText}>{HANDOFF_HISTORY_STOPS[last]}</Text>
      </View>
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  content: { paddingHorizontal: 16, paddingBottom: 12, gap: 14 },
  description: { color: P.muted, fontSize: 14, lineHeight: 20 },
  cardDescription: { color: P.muted, fontSize: 12.5, lineHeight: 17 },
  section: { color: P.foreground, fontSize: 13, fontWeight: '600', minWidth: 92 },
  includeHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  includeSummary: { flex: 1, minWidth: 0, color: P.muted, fontSize: 13, textAlign: 'right' },
  includeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  includeText: { flex: 1, minWidth: 0, gap: 2 },
  historyRow: { paddingHorizontal: 12, paddingTop: 6, borderTopWidth: 1, borderTopColor: P.menuBorder },
  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  historyValue: { color: P.muted, fontSize: 14, fontVariant: ['tabular-nums'] },
  historyTouch: { height: SLIDER_TOUCH_HEIGHT, marginHorizontal: 10, justifyContent: 'center' },
  historyTrack: { height: 4, borderRadius: 2, backgroundColor: P.ring, overflow: 'hidden' },
  historyFill: { height: '100%', borderRadius: 2, backgroundColor: P.foreground },
  historyThumb: {
    position: 'absolute',
    width: SLIDER_THUMB_SIZE,
    height: SLIDER_THUMB_SIZE,
    marginLeft: -SLIDER_THUMB_SIZE / 2,
    borderRadius: SLIDER_THUMB_SIZE / 2,
    backgroundColor: P.send.ink,
    borderWidth: 2,
    borderColor: P.foreground,
  },
  historyRange: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  historyRangeText: { color: P.muted, fontSize: 11, fontVariant: ['tabular-nums'] },
  historyHint: { color: P.muted, fontSize: 12.5, lineHeight: 17, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 },
  optionList: { borderRadius: 12, borderWidth: 1, borderColor: P.menuBorder, paddingVertical: 4 },
  optionText: { flex: 1, minWidth: 0, color: P.foreground, fontSize: 15 },
  result: { gap: 6, borderRadius: 12, borderWidth: 1, borderColor: P.border, padding: 12 },
  resultTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  resultTitleText: { color: P.foreground, fontSize: 14, fontWeight: '600' },
  path: { color: P.muted, fontSize: 12.5, lineHeight: 17 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: P.menuBorder,
  },
  button: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: P.neutralFill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  buttonText: { color: P.foreground, fontSize: 14 },
  primary: { backgroundColor: P.send.fill, borderColor: P.send.fill, flexShrink: 1 },
  primaryText: { color: P.send.ink, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  buttonPressed: { backgroundColor: P.neutralFillPressed },
  pressedPrimary: { opacity: 0.85 },
  dim: { opacity: 0.5 },
}));
