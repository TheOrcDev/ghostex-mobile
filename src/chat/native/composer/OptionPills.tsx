/**
 * The pills under the composer (`option_pills.rs`): the agent chip naming the bot a Hermes chat
 * talks to, the model pill (with the agent's mark and, for the merged picker, the reasoning suffix),
 * the options pill, and the context meter ring. Each pill opens its menu; the menus are the document's
 * rows. The permission mode is a row of the model list (`ModelMenuSheet`, or the rows sheet's Mode
 * submenu). A chat in a pane slot (`modelOnly`) shows the agent chip and the model pill alone, the
 * panes mockup's agent and model button; the rest is in the full chat view.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { AGENT_ICONS } from '../../../assets/agentIcons.generated';
import type { ChatDocument } from '../../rust/document';
import { agentAccent } from './agentColors';
import { Glyph } from './icons';
import { arr, isTrue, num, obj, str, type JsonRecord } from './json';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { sessionDetailsRingOf } from '../cards/SessionDetailsSheet';
import { GhostexUiScale } from '../../../theme/palette';

export type PillKind = 'model' | 'options' | 'context';

/** Codex's permission modes take the colour of the Claude mode closest to them (`option_pills.rs`). */
const MODE_COLORS: Record<string, [mode: 'advance' | 'pause', color: string]> = {
  'accept-edits': ['advance', '#d3bff8'],
  'auto-edits': ['advance', '#d3bff8'],
  auto: ['advance', '#f6daa0'],
  'approve-for-me': ['advance', '#f6daa0'],
  bypass: ['advance', '#ffb6c5'],
  'full-access': ['advance', '#ffb6c5'],
  manual: ['pause', '#d2d4dc'],
  'ask-for-approval': ['pause', '#d2d4dc'],
  ask: ['pause', '#d2d4dc'],
  plan: ['pause', '#a6ddd8'],
  'read-only': ['pause', '#a6ddd8'],
};

/** The pastel mode glyphs darkened for the light chat, as `option_pills.rs` does (x0.525). */
function lightModeColor(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number): string =>
    Math.round(((value >> shift) & 0xff) * 0.525)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

/** The permission mode's glyph and its pastel colour (darkened for the light chat), for the model list's Mode row. */
export function modeLook(modeValue: string, light: boolean): { mode: 'advance' | 'pause'; color: string } {
  const [mode, color] = MODE_COLORS[modeValue] ?? ['pause', '#d2d4dc'];
  return { mode, color: light ? lightModeColor(color) : color };
}

/** The current mode's name. While a restart waits the core's label also holds the note, which has a line of its own. */
export function modeName(labels: JsonRecord | null): string {
  const label = str(labels, 'mode');
  const note = str(labels, 'modeNote');
  if (note.length === 0 || !label.endsWith(note)) return label;
  return label.slice(0, -note.length).replace(/ · $/, '');
}

/** Whether the model list carries the Mode row: the agent has modes, in the full chat box and in a pane's. */
export function hasModeRow(document: ChatDocument): boolean {
  return isTrue(obj(document.optionLabels), 'showModel') && arr(obj(document.optionMenus)?.mode).length > 0;
}

/** A pill's inner padding (its pressed fill) before its icon or label, per leading pill. */
const PILL_PADDING = 10;
const AGENT_CHIP_PADDING = 8;

/**
 * CDXC:SessionChat 2026-11-14 DECISION:
 * User: the first pill's icon sits as far from the box's left border as Send sits from its right one. The row is pulled
 * left by the padding of whichever pill leads it (the agent chip, the model or options pill), so
 * its icon starts at the card's inset and its pressed fill reaches out past it.
 */
export function optionPillsLeadIn(document: ChatDocument, modelOnly = false): number {
  const labels = obj(document.optionLabels);
  if (str(obj(labels?.agentChip), 'name').length > 0) return AGENT_CHIP_PADDING;
  if (isTrue(labels, 'showModel')) return PILL_PADDING;
  if (modelOnly) return 0;
  const merged = obj(document.modelMenu) !== null;
  if (isTrue(labels, 'showOptions') && !merged && document.composerOverflow?.optionsOverflowed !== true) {
    return PILL_PADDING;
  }
  return 0;
}

/*
 * CDXC:SessionChat 2026-12-23 DECISION:
 * User, of the permission mode's glyph in the chat box: "Move the mode into the model list". The pill shows the model
 * and its effort only ("we have to keep effort shown please always": the name is cut first), and the mode is the model
 * list's Mode row. Supersedes the glyph inside the model pill (layout A, 2026-11-12, Q2727).
 */
export function OptionPills({
  document,
  onOpen,
  modelOnly = false,
}: {
  document: ChatDocument;
  onOpen: (kind: PillKind) => void;
  /** The compact composer of a chat in a pane: no options or context pill. */
  modelOnly?: boolean;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const labels = obj(document.optionLabels);
  const modelMenu = obj(document.modelMenu);
  const merged = modelMenu !== null;
  const optionsOverflowed = document.composerOverflow?.optionsOverflowed === true;
  const modelLabel =
    (merged ? str(obj(modelMenu?.pill), 'label') : '') || str(labels, 'modelDisplay') || str(labels, 'model');
  const loadingModel = modelLabel.length === 0;
  const suffix = merged && !loadingModel ? str(obj(modelMenu?.pill), 'suffix') : '';
  const agentIcon = str(labels, 'agentIcon');
  const AgentIcon = agentIcon.length > 0 ? AGENT_ICONS[agentIcon] : undefined;
  // The core moves the agent's mark from the model pill into this chip (`agent_chip` on desktop).
  const agentChip = obj(labels?.agentChip);
  const chipName = str(agentChip, 'name');
  const chipIcon = str(agentChip, 'icon');
  const indicator = str(labels, 'accountIndicator');
  const optionsLabel = str(labels, 'options');
  // While the chat has the Session details panel its ring in the pill strip is the context meter
  // (`PillsStrip.tsx`), so this one steps aside; a computer that cannot serve the panel keeps it.
  const context = sessionDetailsRingOf(document) === null ? obj(document.contextMeter) : null;
  const badges = (
    <>
      {isTrue(labels, 'fast') ? <Glyph name="bolt" size={13} color={P.primary} /> : null}
      {isTrue(labels, 'plan') ? <Glyph name="map" size={13} color={P.primary} /> : null}
    </>
  );
  return (
    <View style={styles.row}>
      {chipName.length > 0 ? (
        <View style={styles.agentChip} accessibilityLabel={`Agent: ${chipName}`}>
          <View
            style={[
              styles.agentTile,
              { backgroundColor: chipIcon.length > 0 ? agentAccent(chipIcon, P.light) : P.muted },
            ]}
          >
            <Text style={styles.agentInitial}>{Array.from(chipName)[0]}</Text>
          </View>
          <Text style={styles.agentName} numberOfLines={1}>
            {chipName}
          </Text>
        </View>
      ) : null}
      {isTrue(labels, 'showModel') ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            loadingModel ? 'Reading model' : `Model: ${modelLabel}${suffix.length > 0 ? `, ${suffix}` : ''}`
          }
          onPress={() => onOpen('model')}
          style={({ pressed }) => [styles.pill, merged ? styles.pillMerged : null, pressed ? styles.pressed : null]}
        >
          {/* CDXC:AgentProviders 2026-12-24 DECISION: User: "we moved the number/letters outside of the icon and it's not
              nice". The account's letters sit on a larger, faded logo, as in the computer's chat box (option_pills.rs).
              Supersedes the letters beside the logo of 2026-12-23 (Q2389 A). */}
          {AgentIcon !== undefined ? (
            indicator.length > 0 ? (
              <View style={styles.accountMark}>
                <View style={styles.accountLogo}>
                  <AgentIcon size={19} color={agentAccent(agentIcon, P.light)} />
                </View>
                <Text style={[styles.accountIndicator, agentIcon === 'codex' ? styles.accountIndicatorCodex : null]}>
                  {indicator}
                </Text>
              </View>
            ) : (
              <AgentIcon size={14} color={agentAccent(agentIcon, P.light)} />
            )
          ) : null}
          {loadingModel ? (
            <View style={[styles.skeleton, { width: 52 }]} />
          ) : (
            <>
              <Text style={styles.pillText} numberOfLines={1}>
                {modelLabel}
              </Text>
              {suffix.length > 0 ? (
                <Text style={[styles.pillText, styles.suffix]} numberOfLines={1}>
                  {suffix}
                </Text>
              ) : null}
            </>
          )}
          {merged && !loadingModel ? badges : null}
          <Glyph name="chevron-down" size={12} color={P.primary} />
        </Pressable>
      ) : null}
      {isTrue(labels, 'showOptions') && !merged && !optionsOverflowed && !modelOnly ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={optionsLabel.length > 0 ? `Options: ${optionsLabel}` : 'Reading options'}
          disabled={optionsLabel.length === 0}
          onPress={() => onOpen('options')}
          style={({ pressed }) => [styles.pill, pressed ? styles.pressed : null]}
        >
          {optionsLabel.length === 0 ? (
            <View style={[styles.skeleton, { width: 36 }]} />
          ) : (
            <Text style={styles.pillText} numberOfLines={1}>
              {optionsLabel}
            </Text>
          )}
          {optionsLabel.length > 0 ? badges : null}
          <Glyph name="chevron-down" size={12} color={P.primary} />
        </Pressable>
      ) : null}
      {context !== null && !optionsOverflowed && !modelOnly && document.composerRow?.hideContextRing !== true ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={str(context, 'label')}
          onPress={() => onOpen('context')}
          style={({ pressed }) => [styles.ring, pressed ? styles.pressed : null]}
        >
          <ContextRing percentage={num(context, 'usedPercentage') ?? 0} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The context meter's ring (`context_meter.rs`, `ring`): a muted track and the used arc. */
export function ContextRing({ percentage }: { percentage: number }) {
  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  const fraction = Math.min(1, Math.max(0, percentage / 100));
  const P = useTranscriptTheme();
  return (
    <Svg width={17} height={17} viewBox="0 0 17 17">
      <Circle cx={8.5} cy={8.5} r={radius} stroke={P.meterTrack} strokeWidth={2} fill="none" />
      {fraction > 0 ? (
        <Circle
          cx={8.5}
          cy={8.5}
          r={radius}
          stroke={P.meterFill}
          strokeWidth={2}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference * fraction} ${circumference}`}
          transform="rotate(-90 8.5 8.5)"
        />
      ) : null}
    </Svg>
  );
}

const useStyles = themedStyles((P) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 1, minWidth: 0 },
  agentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 24,
    paddingHorizontal: AGENT_CHIP_PADDING,
    flexShrink: 0,
  },
  agentTile: { width: 14, height: 14, borderRadius: 3, alignItems: 'center', justifyContent: 'center' },
  agentInitial: { color: '#111111', fontSize: 11, fontWeight: '700' },
  agentName: { color: P.primary, fontSize: 13, fontWeight: '500' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    paddingHorizontal: PILL_PADDING,
    borderRadius: 15,
    maxWidth: 160,
    flexShrink: 1,
    minWidth: 0,
  },
  // The merged pill's cap on desktop (`option_pills.rs`), so the suffix gives way at the same width.
  pillMerged: { maxWidth: 248 },
  pressed: { backgroundColor: P.border },
  pillText: { color: P.primary, fontSize: 13, flexShrink: 1 },
  /** The effort never gives way: the model's name is cut before it. */
  suffix: { color: P.mutedInk(0.8), marginLeft: 3, flexShrink: 0 },
  skeleton: { height: 10, borderRadius: 5, backgroundColor: P.mutedInk(0.24) },
  ring: { width: 30, height: 30, marginLeft: 4, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  accountMark: { width: 19, height: 19, marginRight: 2, alignItems: 'center', justifyContent: 'center' },
  accountLogo: { ...StyleSheet.absoluteFill, opacity: 0.3, alignItems: 'center', justifyContent: 'center' },
  accountIndicator: { color: P.muted, fontFamily: 'Menlo', fontSize: GhostexUiScale.textMark, fontWeight: '600' },
  accountIndicatorCodex: { color: '#7db8fb' },
}));
