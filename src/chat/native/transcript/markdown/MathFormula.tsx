/**
 * Maths formulas in the phone's chat: `$…$` inside a sentence and `$$…$$` on its own lines
 * (`parse.ts`), typeset by RaTeX in the phone's WebAssembly chat core (`typesetMath`,
 * packages/gx-chat-wasm/src/math.rs) as an SVG of outline paths, drawn with react-native-svg.
 *
 * CDXC:SessionChat 2026-12-03 DECISION:
 * The user picked maths on the phone too (Q5876, "both"), with the desktop's looks: formulas inside sentences and on their own line are both typeset (Q5873, "both"), one on its own line sits in a card like code blocks with a Formula header and Copy (Q5874, "card"), and there is no setting (Q5875, "always on"). A formula shows as written until it is typeset, and stays so when the core cannot read it. Copying a message still copies its LaTeX.
 *
 * SEE-ALSO: apps/desktop/src/app/native_chat/math.rs (the desktop's formulas).
 */

import * as Clipboard from 'expo-clipboard';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { NestedHorizontalScroll } from '../../../../components/common/HorizontalSwipe';
import { wasmCoreBridge } from '../../../rust/wasm-core/bridge';
import { Glyph } from '../icons';
import { MONO_FONT, PROSE_SIZE, type TranscriptTheme } from '../theme';

/** How much larger maths is set than the text around it, as KaTeX and the desktop do (1.21em). */
const MATH_SCALE = 1.21;
/** The most formulas remembered before the memory starts over. */
const REMEMBERED = 400;

type Typeset = { svg: string; width: number; height: number; baseline: number };

/** Every formula typeset so far by what it was typeset as; `null` for one the core could not read. */
const typesetCache = new Map<string, Typeset | null>();
const pending = new Map<string, Promise<Typeset | null>>();

/** `#rgb`, `#rrggbb(aa)` or `rgb(a)(r, g, b…)` as `#rrggbb`, the colour the core takes; null otherwise. */
export function hexColor(color: string): string | null {
  const value = color.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (short !== null) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  const long = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(value);
  if (long !== null) return `#${long[1]!.toLowerCase()}`;
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(value);
  if (rgb !== null) {
    return `#${[rgb[1], rgb[2], rgb[3]]
      .map((channel) =>
        Math.max(0, Math.min(255, Math.round(Number(channel))))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  }
  return null;
}

function typeset(latex: string, display: boolean, fontSize: number, color: string): Promise<Typeset | null> {
  const key = `${display ? 'd' : 'i'}|${fontSize}|${color}|${latex}`;
  if (typesetCache.has(key)) return Promise.resolve(typesetCache.get(key) ?? null);
  const running = pending.get(key);
  if (running !== undefined) return running;
  const request = wasmCoreBridge
    .call({ op: 'typesetMath', args: [JSON.stringify({ latex, display, fontSize, color })] })
    .then(
      (answer) => {
        const ok = (answer as { ok?: Typeset } | null)?.ok;
        return ok !== undefined && typeof ok.svg === 'string' && ok.width > 0 && ok.height > 0 ? ok : null;
      },
      // An older core page without `typesetMath`, or a core that is gone: the formula stays as written.
      () => null,
    )
    .then((result) => {
      pending.delete(key);
      if (typesetCache.size >= REMEMBERED) typesetCache.clear();
      typesetCache.set(key, result);
      return result;
    });
  pending.set(key, request);
  return request;
}

/** The formula typeset, `undefined` while it is being typeset, `null` when it cannot be. */
function useTypeset(latex: string, display: boolean, fontSize: number, color: string): Typeset | null | undefined {
  const hex = hexColor(color) ?? '#000000';
  const key = `${display ? 'd' : 'i'}|${fontSize}|${hex}|${latex}`;
  const [result, setResult] = useState<{ key: string; value: Typeset | null } | null>(() =>
    typesetCache.has(key) ? { key, value: typesetCache.get(key) ?? null } : null,
  );
  useEffect(() => {
    if (result?.key === key) return;
    let live = true;
    void typeset(latex, display, fontSize, hex).then((value) => {
      if (live) setResult({ key, value });
    });
    return () => {
      live = false;
    };
  }, [key, latex, display, fontSize, hex, result?.key]);
  return result?.key === key ? result.value : undefined;
}

/**
 * A formula inside a sentence, drawn inside the sentence's `Text`: its picture's bottom sits on the
 * line's baseline, so it is moved down by its depth to put its own baseline there. Until it is
 * typeset (or when it cannot be) it reads as written, dollars included.
 */
export const InlineMath = memo(function InlineMath({
  latex,
  color,
  fontSize = PROSE_SIZE,
}: {
  latex: string;
  color: string;
  fontSize?: number;
}) {
  const formula = useTypeset(latex, false, fontSize * MATH_SCALE, color);
  if (formula === null || formula === undefined) return <Text style={{ color }}>{`$${latex}$`}</Text>;
  const depth = formula.height - formula.baseline;
  return (
    <View
      accessible
      accessibilityLabel={latex}
      style={{ width: formula.width, height: formula.height, transform: [{ translateY: depth }] }}
    >
      <SvgXml xml={formula.svg} width={formula.width} height={formula.height} />
    </View>
  );
});

/** A formula on its own lines: a card like a code block's, with a Formula header and Copy (its LaTeX). */
export const MathBlock = memo(function MathBlock({
  latex,
  realLatex,
  theme,
  color,
}: {
  latex: string;
  /** Real LaTeX from the same-index math block in the field's twin while Broadcast mode masks `text`; never drawn. */
  realLatex?: string;
  theme: TranscriptTheme;
  color: string;
}) {
  const formula = useTypeset(latex, true, PROSE_SIZE * MATH_SCALE, color);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const copy = () => {
    void Clipboard.setStringAsync(realLatex ?? latex);
    setCopied(true);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  return (
    <View style={[styles.card, { backgroundColor: theme.light ? '#fafafa' : '#171717', borderColor: theme.border }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text numberOfLines={1} style={[styles.headerText, { color: theme.muted }]}>
          Formula
        </Text>
        <Pressable
          hitSlop={6}
          style={styles.action}
          onPress={copy}
          accessibilityRole="button"
          accessibilityLabel="Copy LaTeX"
        >
          <Glyph name={copied ? 'check' : 'copy'} size={14} color={theme.muted} />
        </Pressable>
      </View>
      {formula !== null && formula !== undefined ? (
        // A formula wider than the card scrolls sideways inside it.
        <NestedHorizontalScroll
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          accessible
          accessibilityLabel={latex}
        >
          <SvgXml xml={formula.svg} width={formula.width} height={formula.height} />
        </NestedHorizontalScroll>
      ) : (
        <View style={styles.body}>
          <Text selectable style={[styles.raw, { color }]}>
            {latex}
          </Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  header: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 6,
    borderBottomWidth: 1,
  },
  headerText: { fontFamily: MONO_FONT, fontSize: 11, flexShrink: 1 },
  action: { width: 26, height: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 12 },
  body: { paddingHorizontal: 14, paddingVertical: 12 },
  raw: { fontFamily: MONO_FONT, fontSize: 13 },
});
