/**
 * The model sheet's footer buttons and the choice list a button opens: desktop's button tray
 * (`model_menu/render.rs`, `render_model_traits`) and its side list (`model_menu/flyout.rs`). The
 * side list opens as a page of the sheet, so it stays on screen on a narrow phone.
 */

import { Fragment, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Glyph, type GlyphName } from './icons';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { footerLines } from './modelMenuState';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { showAlert } from '../../../components/common/dialog/alert';

/** The glyph beside each value (`render.rs`: brain, chart bars, bolt, map, person). */
const BUTTON_GLYPHS: Record<string, GlyphName> = {
  reasoning: 'brain',
  context: 'chart-bar',
  fast: 'bolt',
  plan: 'map',
  account: 'user',
};

/** Short label shown in the 2-control adaptive tray so neither cell truncates ("Context Window" -> "Context"). */
const SHORT_LABELS: Record<string, string> = {
  reasoning: 'Reasoning',
  context: 'Context',
  fast: 'Fast',
  plan: 'Plan',
  account: 'Account',
};

/** CDXC:SessionChat 2026-12-13 DECISION:
 * Q1587, Q1589: one row, keep values when they fit. The core omits Context unless it can change.
 * Measure the actual text at the phone's font scale. See model_menu/footer.rs on the desktop.
 */
const GAP = 4;
const SIDE = 5;
const ICON = 16;
const HINT = 14;

function compactValues(line: JsonRecord[], room: number, widths: Record<string, number>): Set<string> {
  const compact = new Set<string>();
  const textWidth = (text: string) => (text ? (widths[text] ?? room) : 0);
  const valueWidth = (setting: JsonRecord) => {
    const value = str(setting, 'valueLabel');
    return value ? GAP + textWidth(value) : 0;
  };
  let used = GAP * (line.length - 1);
  for (const setting of line) {
    const glyph = BUTTON_GLYPHS[str(setting, 'icon')];
    used += 2 * SIDE + (glyph ? ICON : textWidth(str(setting, 'label'))) + valueWidth(setting);
    if (str(setting, 'hint')) used += GAP + HINT;
  }
  for (const group of [['fast', 'plan'], ['context'], ['reasoning']]) {
    if (used <= room) break;
    for (const setting of line) {
      const icon = str(setting, 'icon');
      if (group.includes(icon)) {
        compact.add(icon);
        used -= valueWidth(setting);
      }
    }
  }
  return compact;
}

export function ModelMenuTray({
  buttons,
  disabled,
  sessionScope,
  onActivate,
}: {
  /** The footer buttons as drawn: the core's `traits`, the Reasoning one following the highlighted row. */
  buttons: JsonRecord[];
  /** The whole picker waits (`modelMenu.disabled`). */
  disabled: boolean;
  /** A long press is desktop's right-click: the other scope from a tap's (Settings > Chat > Picking a model), only where the agent tells them apart. */
  sessionScope: boolean;
  onActivate: (index: number, secondary: boolean) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [room, setRoom] = useState(0);
  const [widths, setWidths] = useState<Record<string, number>>({});
  if (buttons.length === 0) return null;
  const words = new Set(
    buttons.flatMap((setting) => [
      str(setting, 'valueLabel'),
      BUTTON_GLYPHS[str(setting, 'icon')] ? '' : str(setting, 'label'),
    ]),
  );
  words.delete('');
  return (
    <View style={styles.tray}>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.measure}
      >
        {[...words].map((word) => (
          <Text
            key={word}
            style={styles.measureText}
            onLayout={({ nativeEvent }) => {
              const width = Math.ceil(nativeEvent.layout.width);
              setWidths((old) => (old[word] === width ? old : { ...old, [word]: width }));
            }}
          >
            {word}
          </Text>
        ))}
      </View>
      {footerLines(buttons.map((setting, at) => ({ setting, at }))).map((line, lineIndex) => {
        // CDXC:ModelPicker 2026-12-15 DECISION:
        // User (Q1634, Q1635, Q1647) picked Option A ("Adaptive labeled row") for the model sheet
        // footer: 1 control draws as a full-width labeled menu row, 2 controls draw as two flat
        // labeled halves with a short vertical divider line between them (no boxed frames), and 3+
        // controls keep the compact centered icon bar.
        const isSingle = line.length === 1;
        const isDual = line.length === 2;
        const labeled = isSingle || isDual;
        const compact = labeled
          ? new Set<string>()
          : compactValues(
              line.map(({ setting }) => setting),
              room,
              widths,
            );
        return (
          <View key={lineIndex} style={styles.line} onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}>
            {line.map(({ setting, at }, idx) => {
              const icon = str(setting, 'icon');
              const glyph = BUTTON_GLYPHS[icon];
              const toggle = icon === 'fast' || icon === 'plan';
              const iconOnly = compact.has(icon);
              const on = toggle && str(setting, 'valueLabel') === 'On';
              const label = str(setting, 'label');
              const shortLabel = SHORT_LABELS[icon] ?? label;
              const value = str(setting, 'valueLabel');
              // The core's note behind an ⓘ (Codex keeps Fast for new sessions), so the row stays short (`render.rs`).
              const hint = str(setting, 'hint');
              const off = disabled || isTrue(setting, 'disabled');
              const opensChoices = !toggle && obj(setting.toggle) === null && arr(setting.choices).length > 0;
              const keepsWidth = icon === 'reasoning' || icon === 'context' || toggle;
              const glyphView =
                glyph !== undefined ? (
                  <View style={toggle && !on ? styles.dimIcon : null}>
                    <Glyph name={glyph} size={isDual ? 15 : ICON} color={on ? P.primary : P.ink(0.64)} />
                    {on && iconOnly ? (
                      <View style={styles.check}>
                        <Glyph name="check" size={10} color={P.primary} />
                      </View>
                    ) : null}
                  </View>
                ) : null;
              const hintButton =
                hint.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={hint}
                    hitSlop={8}
                    onPress={() => showAlert(label, hint)}
                  >
                    <Glyph name="info-circle" size={HINT} color={P.ink(0.64)} />
                  </Pressable>
                ) : null;
              return (
                <Fragment key={`${at}:${str(setting, 'id')}`}>
                  {isDual && idx === 1 ? <View style={styles.dualDivider} /> : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={value.length > 0 ? `${label}: ${value}` : label}
                    accessibilityState={{ disabled: off }}
                    disabled={off}
                    onPress={() => onActivate(at, false)}
                    {...(sessionScope ? { onLongPress: () => onActivate(at, true) } : {})}
                    style={({ pressed }) => [
                      styles.button,
                      isSingle
                        ? styles.singleButton
                        : isDual
                          ? styles.dualButton
                          : keepsWidth
                            ? styles.keepsWidth
                            : styles.givesWay,
                      on || pressed ? styles.lit : null,
                      off ? styles.off : null,
                    ]}
                  >
                  {isSingle ? (
                    <>
                      <View style={styles.singleLeft}>
                        {glyphView}
                        <Text style={[styles.labeledName, on ? styles.valueOn : null]} numberOfLines={1}>
                          {label}
                        </Text>
                      </View>
                      <View style={styles.singleRight}>
                        {hintButton}
                        {value ? (
                          <Text
                            style={[styles.labeledValue, on ? styles.valueOn : toggle ? styles.valueMuted : null]}
                            numberOfLines={1}
                          >
                            {value}
                          </Text>
                        ) : null}
                        {opensChoices && !off ? <Glyph name="chevron-right" size={14} color={P.ink(0.5)} /> : null}
                      </View>
                    </>
                  ) : isDual ? (
                    <>
                      <View style={styles.dualLeft}>
                        {glyphView}
                        <Text style={[styles.dualName, on ? styles.valueOn : null]} numberOfLines={1}>
                          {shortLabel}
                        </Text>
                      </View>
                      <View style={styles.dualRight}>
                        {hintButton}
                        {value ? (
                          <Text
                            style={[styles.dualValue, on ? styles.valueOn : toggle ? styles.valueMuted : null]}
                            numberOfLines={1}
                          >
                            {value}
                          </Text>
                        ) : null}
                      </View>
                    </>
                  ) : (
                    <>
                      {glyphView ?? (
                        <Text style={styles.buttonLabel} numberOfLines={1}>
                          {label}
                        </Text>
                      )}
                      {value && !iconOnly ? (
                        <Text
                          style={[styles.value, on ? styles.valueOn : toggle ? styles.valueMuted : null]}
                          numberOfLines={1}
                        >
                          {value}
                        </Text>
                      ) : null}
                      {hintButton}
                    </>
                  )}
                  </Pressable>
                </Fragment>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

/**
 * A footer button's choices (`flyout.rs`): each with its Default tag and the selected one checked. The core's words
 * for Claude's levels (`effort_guide.rs` in gx-chat-core) draw with them: a line on top (`intro`), "Recommended"
 * (`badge`), a note behind an ⓘ (`info`), and Ultracode under a hairline (`setApart`) with its description.
 */
export function ModelMenuChoices({
  setting,
  sessionScope,
  onChoose,
}: {
  setting: JsonRecord;
  sessionScope: boolean;
  onChoose: (choice: JsonRecord, secondary: boolean) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const intro = str(setting, 'intro');
  return (
    <ScrollView contentContainerStyle={styles.choices}>
      {intro.length > 0 ? <Text style={styles.choicesIntro}>{intro}</Text> : null}
      {arr(setting.choices).map((entry, index) => {
        const choice = obj(entry);
        if (choice === null) return null;
        const label = str(choice, 'label');
        const badge = str(choice, 'badge');
        const info = str(choice, 'info');
        const description = str(choice, 'description');
        // Why this chat can't use the level (a coordinator's Max): dimmed, and a tap says so.
        const unavailable = str(choice, 'unavailable');
        const pick = (secondary: boolean) =>
          unavailable.length > 0 ? showAlert(label, unavailable) : onChoose(choice, secondary);
        return (
          <Fragment key={`${index}:${String(choice.value)}`}>
            {isTrue(choice, 'setApart') ? <View style={styles.choiceDivider} /> : null}
            <Pressable
              accessibilityRole="menuitem"
              accessibilityState={{ checked: isTrue(choice, 'selected') }}
              accessibilityHint={unavailable}
              onPress={() => pick(false)}
              {...(sessionScope ? { onLongPress: () => pick(true) } : {})}
              style={({ pressed }) => [
                styles.choice,
                unavailable.length > 0 ? styles.unavailable : pressed ? styles.lit : null,
              ]}
            >
              <View style={styles.choiceBody}>
                <View style={styles.choiceLine}>
                  <Text style={styles.choiceLabel} numberOfLines={1}>
                    {label}
                  </Text>
                  {badge.length > 0 ? <Text style={styles.choiceBadge}>{badge}</Text> : null}
                  {info.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`About ${label}`}
                      hitSlop={12}
                      onPress={() => showAlert(label, info)}
                    >
                      <Glyph name="info-circle" size={16} color={P.ink(0.64)} />
                    </Pressable>
                  ) : null}
                </View>
                {description.length > 0 ? <Text style={styles.choiceDescription}>{description}</Text> : null}
              </View>
              {isTrue(choice, 'isDefault') ? <Text style={styles.defaultTag}>Default</Text> : null}
              {isTrue(choice, 'selected') ? <Glyph name="check" size={17} color={P.menuForeground} /> : null}
            </Pressable>
          </Fragment>
        );
      })}
    </ScrollView>
  );
}

const useStyles = themedStyles((P) => ({
  tray: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: P.ink(0.08),
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 4,
  },
  measure: { position: 'absolute', flexDirection: 'row', overflow: 'hidden', opacity: 0, left: 0, right: 0 },
  measureText: { fontSize: 14, flexShrink: 0 },
  check: { position: 'absolute', bottom: -5, right: -5 },
  line: { flexDirection: 'row', alignItems: 'center', gap: GAP },
  button: {
    flexGrow: 1,
    flexBasis: 'auto',
    height: 40,
    paddingHorizontal: SIDE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GAP,
    borderRadius: 8,
  },
  keepsWidth: { flexShrink: 0 },
  givesWay: { flexShrink: 1, minWidth: 0 },
  singleButton: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    gap: 8,
  },
  singleLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  singleRight: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 },
  dualButton: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    gap: 6,
  },
  dualDivider: {
    width: StyleSheet.hairlineWidth,
    height: 18,
    backgroundColor: P.ink(0.14),
  },
  dualLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
  dualRight: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  labeledName: { color: P.ink(0.64), fontSize: 14, fontWeight: '500', flexShrink: 1, minWidth: 0 },
  labeledValue: { color: P.menuForeground, fontSize: 14, fontWeight: '500' },
  dualName: { color: P.ink(0.64), fontSize: 13, flexShrink: 1, minWidth: 0 },
  dualValue: { color: P.menuForeground, fontSize: 13, fontWeight: '600' },
  lit: { backgroundColor: P.ink(0.11) },
  off: { opacity: 0.42 },
  dimIcon: { opacity: 0.6 },
  buttonLabel: { color: P.ink(0.64), fontSize: 14, flexShrink: 0 },
  value: { color: P.menuForeground, fontSize: 14, flexShrink: 1, minWidth: 0 },
  valueOn: { color: P.primary },
  valueMuted: { color: P.ink(0.64) },
  choices: { paddingHorizontal: 8, paddingBottom: 8, gap: 2 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  unavailable: { opacity: 0.45 },
  choicesIntro: { color: P.ink(0.64), fontSize: 13, lineHeight: 18, paddingHorizontal: 12, paddingBottom: 6 },
  choiceDivider: { height: StyleSheet.hairlineWidth, backgroundColor: P.ink(0.14), marginHorizontal: 12, marginVertical: 4 },
  choiceBody: { flex: 1, minWidth: 0, gap: 2 },
  choiceLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  choiceLabel: { flexShrink: 1, minWidth: 0, color: P.menuForeground, fontSize: 15 },
  choiceBadge: {
    color: P.ink(0.64),
    backgroundColor: P.ink(0.08),
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9,
    overflow: 'hidden',
  },
  choiceDescription: { color: P.ink(0.64), fontSize: 12.5, lineHeight: 17 },
  defaultTag: { color: P.ink(0.64), fontSize: 12, fontWeight: '600' },
}));
