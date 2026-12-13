/**
 * The model sheet's footer buttons and the choice list a button opens: desktop's button tray
 * (`model_menu/render.rs`, `render_model_traits`) and its side list (`model_menu/flyout.rs`). The
 * side list opens as a page of the sheet, so it stays on screen on a narrow phone.
 */

import { useState } from 'react';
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
        const compact = compactValues(
          line.map(({ setting }) => setting),
          room,
          widths,
        );
        return (
          <View key={lineIndex} style={styles.line} onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}>
            {line.map(({ setting, at }) => {
              const icon = str(setting, 'icon');
              const glyph = BUTTON_GLYPHS[icon];
              const toggle = icon === 'fast' || icon === 'plan';
              const iconOnly = compact.has(icon);
              const on = toggle && str(setting, 'valueLabel') === 'On';
              const label = str(setting, 'label');
              const value = str(setting, 'valueLabel');
              // The core's note behind an ⓘ (Codex keeps Fast for new sessions), so the row stays short (`render.rs`).
              const hint = str(setting, 'hint');
              const off = disabled || isTrue(setting, 'disabled');
              const keepsWidth = icon === 'reasoning' || icon === 'context' || toggle;
              return (
                <Pressable
                  key={`${at}:${str(setting, 'id')}`}
                  accessibilityRole="button"
                  accessibilityLabel={value.length > 0 ? `${label}: ${value}` : label}
                  accessibilityState={{ disabled: off }}
                  disabled={off}
                  onPress={() => onActivate(at, false)}
                  {...(sessionScope ? { onLongPress: () => onActivate(at, true) } : {})}
                  style={({ pressed }) => [
                    styles.button,
                    keepsWidth ? styles.keepsWidth : styles.givesWay,
                    on || pressed ? styles.lit : null,
                    off ? styles.off : null,
                  ]}
                >
                  {glyph !== undefined ? (
                    <View style={toggle && !on ? styles.dimIcon : null}>
                      <Glyph name={glyph} size={ICON} color={on ? P.primary : P.ink(0.64)} />
                      {on && iconOnly ? (
                        <View style={styles.check}>
                          <Glyph name="check" size={10} color={P.primary} />
                        </View>
                      ) : null}
                    </View>
                  ) : (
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
                  {hint.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={hint}
                      hitSlop={8}
                      onPress={() => showAlert(label, hint)}
                    >
                      <Glyph name="info-circle" size={HINT} color={P.ink(0.64)} />
                    </Pressable>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

/** A footer button's choices (`flyout.rs`): each with its Default tag and the selected one checked. */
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
  return (
    <ScrollView contentContainerStyle={styles.choices}>
      {arr(setting.choices).map((entry, index) => {
        const choice = obj(entry);
        if (choice === null) return null;
        return (
          <Pressable
            key={`${index}:${String(choice.value)}`}
            accessibilityRole="menuitem"
            accessibilityState={{ checked: isTrue(choice, 'selected') }}
            onPress={() => onChoose(choice, false)}
            {...(sessionScope ? { onLongPress: () => onChoose(choice, true) } : {})}
            style={({ pressed }) => [styles.choice, pressed ? styles.lit : null]}
          >
            <Text style={styles.choiceLabel} numberOfLines={1}>
              {str(choice, 'label')}
            </Text>
            {isTrue(choice, 'isDefault') ? <Text style={styles.defaultTag}>Default</Text> : null}
            {isTrue(choice, 'selected') ? <Glyph name="check" size={17} color={P.menuForeground} /> : null}
          </Pressable>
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
  line: { flexDirection: 'row', gap: GAP },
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
    borderRadius: 8,
  },
  choiceLabel: { flex: 1, minWidth: 0, color: P.menuForeground, fontSize: 15 },
  defaultTag: { color: P.ink(0.64), fontSize: 12, fontWeight: '600' },
}));
