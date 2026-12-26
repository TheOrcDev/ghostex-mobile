/**
 * Ask Ghostex AI's welcome card, the phone's copy of desktop `native_chat/chief_welcome.rs` (the rules are gx-chat-core
 * `extras/chief_welcome.rs`): the clipboard ghost, then First steps for a new user or the live status and prompts once
 * they are set up. A step, chip or prompt fills the chat box; the ask card only focuses it. One column on a phone; the
 * chips wrap.
 *
 * CDXC:Chief 2026-11-21 DECISION (gx-chat-core `extras/chief_welcome.rs`): the approved spec cos-welcome-card-v3. The
 * ghost floats, waves and blinks, and holds still while the phone asks for reduced motion.
 */

import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import type { ChiefWelcome as ChiefWelcomeCard, ChiefWelcomePrompt } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { useChatShown } from '../chatShown';
import { Glyph, type GlyphName } from '../composer/icons';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { GHOST_ARMS, GHOST_BODY, GHOST_EYES } from './chiefGhost';

/** The amber of the "needs you" dot. */
const NEEDS_YOU = '#e5a33a';

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => live && setReduced(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

function useAppActive(): boolean {
  const [active, setActive] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return active;
}

/**
 * Discrete arm keyframes matching the desktop's 4000 ms wave beat: two swings across 0..1600 ms,
 * then resting at arm 0 for 2534 ms until the next swing starts at 4067 ms.
 */
const WAVE_INITIAL_DELAY_MS = 67;
const WAVE_STEPS: readonly (readonly [arm: number, holdMs: number])[] = [
  [1, 133],
  [2, 133],
  [3, 134],
  [2, 133],
  [1, 133],
  [0, 134],
  [1, 133],
  [2, 133],
  [3, 134],
  [2, 133],
  [1, 133],
  [0, 2534],
];

/** Discrete eye keyframes matching the desktop's 4600 ms blink beat (4140 ms open, 460 ms blink). */
const BLINK_STEPS: readonly (readonly [eyes: keyof typeof GHOST_EYES, holdMs: number])[] = [
  ['open', 4140],
  ['half', 92],
  ['closed', 230],
  ['half', 138],
];

function Ghost({ size }: { size: number }) {
  const reducedMotion = useReducedMotion();
  const shown = useChatShown();
  const appActive = useAppActive();
  const animate = shown && appActive && !reducedMotion;
  const [arm, setArm] = useState(0);
  const [eyes, setEyes] = useState<keyof typeof GHOST_EYES>('open');
  const lift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!animate) {
      setArm(0);
      setEyes('open');
      lift.setValue(0);
      return undefined;
    }
    let cancelled = false;
    let waveTimer: ReturnType<typeof setTimeout> | null = null;
    let blinkTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleWave = (index: number) => {
      const [nextArm, holdMs] = WAVE_STEPS[index];
      setArm(nextArm);
      waveTimer = setTimeout(() => {
        if (!cancelled) {
          scheduleWave((index + 1) % WAVE_STEPS.length);
        }
      }, holdMs);
    };
    const scheduleBlink = (index: number) => {
      const [nextEyes, holdMs] = BLINK_STEPS[index];
      setEyes(nextEyes);
      blinkTimer = setTimeout(() => {
        if (!cancelled) {
          scheduleBlink((index + 1) % BLINK_STEPS.length);
        }
      }, holdMs);
    };
    waveTimer = setTimeout(() => {
      if (!cancelled) {
        scheduleWave(0);
      }
    }, WAVE_INITIAL_DELAY_MS);
    blinkTimer = setTimeout(() => {
      if (!cancelled) {
        scheduleBlink(1);
      }
    }, BLINK_STEPS[0][1]);
    lift.setValue(0);
    const float = Animated.loop(
      Animated.sequence([
        Animated.timing(lift, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(lift, { toValue: 0, duration: 1700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    float.start();
    return () => {
      cancelled = true;
      if (waveTimer !== null) clearTimeout(waveTimer);
      if (blinkTimer !== null) clearTimeout(blinkTimer);
      float.stop();
    };
  }, [animate, lift]);
  const layer = { position: 'absolute' as const, top: 0, left: 0 };
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View
        style={{ width: size, height: size, transform: [{ translateY: Animated.multiply(lift, -4) }] }}
      >
        <SvgXml xml={GHOST_ARMS[arm] ?? GHOST_ARMS[0]} width={size} height={size} style={layer} />
        <SvgXml xml={GHOST_BODY} width={size} height={size} style={layer} />
        <SvgXml xml={GHOST_EYES[eyes]} width={size} height={size} style={layer} />
      </Animated.View>
    </View>
  );
}

export function ChiefWelcome({ chat, card }: { chat: RustChat; card: ChiefWelcomeCard }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  // On a new line after anything already typed, never replacing it.
  const fill = (text: string) => {
    const typed = (chat.state?.composer.text ?? '').trimEnd();
    chat.composer?.replace(typed.length > 0 ? `${typed}\n${text}` : text);
  };
  const focus = () => chat.composer?.replace(chat.state?.composer.text ?? '');
  const newUser = card.card === 'newUser';
  const done = card.steps.filter((step) => step.done).length;
  const glyph = (name: string) => name as GlyphName;
  const prompt = (row: ChiefWelcomePrompt, kind: 'chip' | 'prompt') => (
    <Pressable
      key={row.fill}
      accessibilityRole="button"
      accessibilityLabel={row.label}
      onPress={() => fill(row.fill)}
      style={({ pressed }) => [kind === 'chip' ? styles.chip : styles.prompt, pressed ? styles.pressed : null]}
    >
      <Glyph name={glyph(row.icon)} size={kind === 'chip' ? 13 : 15} color={P.ink(kind === 'chip' ? 0.65 : 0.7)} />
      <Text style={kind === 'chip' ? styles.chipText : styles.promptText} numberOfLines={1}>
        {row.label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.region}>
      <Ghost size={newUser ? 92 : 88} />
      <Text style={styles.title}>{card.title}</Text>
      {card.line ? <Text style={styles.line}>{card.line}</Text> : null}
      {card.status !== null ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => card.status !== null && fill(card.status.fill)}
          style={({ pressed }) => [styles.status, pressed ? styles.pressed : null]}
        >
          <View style={[styles.dot, { backgroundColor: card.status.attention ? NEEDS_YOU : P.muted }]} />
          <Text style={styles.statusText}>
            {card.status.text}
            {card.status.needs !== null ? (
              <>
                {' · '}
                <Text style={styles.statusNeeds}>{card.status.needs}</Text>
              </>
            ) : null}
          </Text>
        </Pressable>
      ) : null}
      {newUser ? (
        <View style={styles.steps}>
          <View style={[styles.clip, { backgroundColor: P.light ? '#2b2b33' : P.ink(0.22) }]} />
          <View style={styles.stepsHead}>
            <Text style={styles.stepsTitle}>First steps</Text>
            <Text style={styles.stepsCount}>{`${done} of ${card.steps.length}`}</Text>
          </View>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${(done / Math.max(1, card.steps.length)) * 100}%` }]} />
          </View>
          {card.steps.map((step) => (
            <Pressable
              key={step.fill}
              accessibilityRole="button"
              accessibilityLabel={step.label}
              accessibilityState={{ checked: step.done }}
              onPress={() => fill(step.fill)}
              style={({ pressed }) => [styles.step, pressed ? styles.pressed : null]}
            >
              <View style={step.done ? styles.markDone : styles.mark}>
                {step.done ? <Glyph name="check" size={11} color={P.background} /> : null}
              </View>
              <Text style={step.done ? styles.stepDone : styles.stepText} numberOfLines={1}>
                {step.label}
              </Text>
              {step.done ? null : <Glyph name="chevron-right" size={13} color={P.ink(0.35)} />}
            </Pressable>
          ))}
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={card.askTitle}
        onPress={focus}
        style={({ pressed }) => [styles.ask, pressed ? styles.askPressed : null]}
      >
        <Glyph name="message-circle" size={18} color={P.ink(0.85)} />
        <View style={styles.askWords}>
          <Text style={styles.askTitle}>{card.askTitle}</Text>
          <Text style={styles.askDetail}>{card.askDetail}</Text>
        </View>
        <Glyph name="chevron-right" size={15} color={P.ink(0.55)} />
      </Pressable>
      {newUser ? null : <View style={styles.prompts}>{card.prompts.map((row) => prompt(row, 'prompt'))}</View>}
      {/* The new user's four asks and Report a bug; on the set-up card Report a bug alone. */}
      {card.chips.length > 0 ? (
        <View style={styles.chips}>{card.chips.map((chip) => prompt(chip, 'chip'))}</View>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  region: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 28,
  },
  title: { fontSize: 22, lineHeight: 27, fontWeight: '600', color: P.foreground },
  line: { marginTop: -6, maxWidth: 380, textAlign: 'center', fontSize: 14, lineHeight: 20, color: P.muted },
  status: {
    marginTop: -4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: P.ink(P.light ? 0.06 : 0.07),
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 12.5, color: P.muted },
  statusNeeds: { fontWeight: '600', color: P.foreground },
  steps: {
    width: '100%',
    maxWidth: 440,
    marginTop: 4,
    paddingTop: 16,
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderRadius: 18,
    backgroundColor: P.light ? 'rgba(255,255,255,0.55)' : P.ink(0.04),
    borderWidth: 1,
    borderColor: P.ink(0.08),
  },
  clip: { position: 'absolute', top: -6, alignSelf: 'center', width: 36, height: 10, borderRadius: 4 },
  stepsHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingHorizontal: 8 },
  stepsTitle: { flex: 1, fontSize: 13, fontWeight: '600', color: P.foreground },
  stepsCount: { fontSize: 12, color: P.muted },
  bar: {
    height: 3,
    borderRadius: 2,
    marginHorizontal: 8,
    marginTop: 8,
    marginBottom: 6,
    overflow: 'hidden',
    backgroundColor: P.ink(0.07),
  },
  barFill: { height: '100%', borderRadius: 2, backgroundColor: P.ink(0.55) },
  step: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 8, paddingVertical: 9, borderRadius: 10 },
  mark: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: P.mutedInk(0.7) },
  markDone: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.ink(0.85),
  },
  stepText: { flex: 1, fontSize: 13.5, fontWeight: '500', color: P.foreground },
  stepDone: { flex: 1, fontSize: 13.5, fontWeight: '500', color: P.muted, textDecorationLine: 'line-through' },
  ask: {
    width: '100%',
    maxWidth: 440,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: P.ink(P.light ? 0.08 : 0.1),
    borderWidth: 1,
    borderColor: P.ink(P.light ? 0.13 : 0.14),
  },
  askPressed: { backgroundColor: P.ink(P.light ? 0.16 : 0.18) },
  askWords: { flex: 1, minWidth: 0 },
  askTitle: { fontSize: 14, fontWeight: '600', color: P.foreground },
  askDetail: { marginTop: 1, fontSize: 12, color: P.muted },
  chips: { maxWidth: 440, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: P.composerBorder,
  },
  chipText: { fontSize: 12.5, fontWeight: '500', color: P.foreground },
  prompts: { width: '100%', maxWidth: 440, gap: 8 },
  prompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: P.light ? 'rgba(255,255,255,0.55)' : P.ink(0.04),
    borderWidth: 1,
    borderColor: P.ink(0.08),
  },
  promptText: { flexShrink: 1, fontSize: 13, fontWeight: '500', color: P.foreground },
  pressed: { opacity: 0.7 },
}));
