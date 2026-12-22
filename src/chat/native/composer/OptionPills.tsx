/**
 * The pills under the composer (`option_pills.rs`): the agent chip naming the bot a Hermes chat
 * talks to, the model pill (with the agent's mark and, for the merged picker, the reasoning suffix),
 * the options pill, the permission mode pill, and the context meter ring. Each pill opens its menu;
 * the menus are the document's rows. A chat in a pane slot (`modelOnly`) shows the agent chip and the
 * model pill alone, the panes mockup's agent and model button; the rest is in the full chat view.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { AGENT_ICONS } from '../../../assets/agentIcons.generated';
import type { ChatDocument } from '../../rust/document';
import { agentAccent } from './agentColors';
import { Glyph, ModeGlyph } from './icons';
import { arr, isTrue, num, obj, str } from './json';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { sessionDetailsRingOf } from '../cards/SessionDetailsSheet';
import { GhostexUiScale } from '../../../theme/palette';

export type PillKind = 'model' | 'options' | 'mode' | 'context';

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

/** The permission mode's glyph and its pastel colour (darkened for the light chat), for the model pill and its sheet. */
export function modeLook(modeValue: string, light: boolean): { mode: 'advance' | 'pause'; color: string } {
  const [mode, color] = MODE_COLORS[modeValue] ?? ['pause', '#d2d4dc'];
  return { mode, color: light ? lightModeColor(color) : color };
}

/**
 * Whether the permission mode rides inside the model pill (layout A, below): the agent has modes and a model pill,
 * in the full chat box. Its sheet then carries the Mode row (`ModelMenuSheet`, or the rows sheet's Mode submenu).
 */
export function modeInModelPill(document: ChatDocument, modelOnly = false): boolean {
  const labels = obj(document.optionLabels);
  return !modelOnly && isTrue(labels, 'showModel') && arr(obj(document.optionMenus)?.mode).length > 0;
}

/** A pill's inner padding (its pressed fill) before its icon or label, per leading pill. */
const PILL_PADDING = 10;
const AGENT_CHIP_PADDING = 8;
const MODE_PILL_PADDING = 7;

/**
 * CDXC:SessionChat 2026-11-14 DECISION:
 * User: the first pill's icon sits as far from the box's left border as Send sits from its right one. The row is pulled
 * left by the padding of whichever pill leads it (the agent chip, the model or options pill, or a lone mode pill), so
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
  if (arr(obj(document.optionMenus)?.mode).length > 0) return MODE_PILL_PADDING;
  return 0;
}

/*
 * CDXC:SessionChat 2026-11-12 DECISION:
 * User picked layout A of the "Phone chat box: a cleaner bottom bar" page (Q2727): the permission mode joins the model
 * pill as a small glyph after the model's name, and the model sheet gets a Mode row at its top; the separate mode pill
 * stays only for an agent with modes and no model pill.
 */
export function OptionPills({
  document,
  onOpen,
  modelOnly = false,
  iconOnly = false,
}: {
  document: ChatDocument;
  onOpen: (kind: PillKind) => void;
  /** The model as its logo alone, so the one-row box keeps room for text (`composerRows.ts`). */
  iconOnly?: boolean;
  /** The compact composer of a chat in a pane: no options, mode or context pill. */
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
  const hasMode = arr(obj(document.optionMenus)?.mode).length > 0;
  const look = modeLook(str(labels, 'modeValue'), P.light);
  const modeInModel = modeInModelPill(document, modelOnly);
  const modeLabel = str(labels, 'mode');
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
            loadingModel
              ? 'Reading model'
              : `Model: ${modelLabel}${modeInModel && modeLabel.length > 0 ? `, mode: ${modeLabel}` : ''}`
          }
          onPress={() => onOpen('model')}
          style={({ pressed }) => [styles.pill, merged ? styles.pillMerged : null, pressed ? styles.pressed : null]}
        >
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
          ) : iconOnly && AgentIcon !== undefined ? null : (
            <Text style={styles.pillText} numberOfLines={1}>
              {modelLabel}
              {suffix.length > 0 ? <Text style={styles.suffix}>{`  ${suffix}`}</Text> : null}
            </Text>
          )}
          {merged && !loadingModel ? badges : null}
          {modeInModel ? (
            <>
              <View style={styles.modeRule} />
              <View style={styles.modeGlyph}>
                <ModeGlyph mode={look.mode} color={look.color} />
              </View>
            </>
          ) : null}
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
      {hasMode && !modelOnly && !modeInModel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={str(labels, 'mode') ? `Mode: ${str(labels, 'mode')}` : 'Mode'}
          onPress={() => onOpen('mode')}
          style={({ pressed }) => [styles.pill, styles.modePill, pressed ? styles.pressed : null]}
        >
          <View style={styles.modeGlyph}>
            <ModeGlyph mode={look.mode} color={look.color} />
          </View>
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
  suffix: { color: P.mutedInk(0.8) },
  skeleton: { height: 10, borderRadius: 5, backgroundColor: P.mutedInk(0.24) },
  modePill: { paddingHorizontal: MODE_PILL_PADDING },
  modeGlyph: { opacity: 0.55 },
  /** The hairline between the model's name and the mode glyph inside the model pill. */
  modeRule: { width: StyleSheet.hairlineWidth * 2, height: 14, marginHorizontal: 2, backgroundColor: P.ink(0.16) },
  ring: { width: 30, height: 30, marginLeft: 4, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  accountMark: { width: 19, height: 19, marginRight: 2, alignItems: 'center', justifyContent: 'center' },
  accountLogo: { ...StyleSheet.absoluteFill, opacity: 0.3, alignItems: 'center', justifyContent: 'center' },
  accountIndicator: { color: P.muted, fontFamily: 'Menlo', fontSize: GhostexUiScale.textMark, fontWeight: '600' },
  accountIndicatorCodex: { color: '#7db8fb' },
}));
