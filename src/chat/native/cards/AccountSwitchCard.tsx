/**
 * The account-switch card centered over the chat while a Claude or Codex account switch runs,
 * drawn from `accountSwitchCard`. Port of desktop `account_switch_card.rs` (React's
 * `account-switch-card.tsx`): heading and lede, a From / To line per account over its usage
 * tiles, and numbered steps with a moving line under the active one, or the failure with Retry
 * and a close X that dismisses the failed switch in gxserver.
 * A switch in flight blocks the chat behind it; a failed one lets touches through.
 * Half folded like a laptop the card stands below the fold when it fits there, otherwise above it, and with the
 * keyboard up above it; a card taller than its band scrolls inside the band (`useFoldCardPlacement` with the
 * chat's own frame).
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useFoldCardPlacement } from '../../../components/common/foldAvoidance';
import type { RustChat } from '../../rust/useRustChat';
import { AgentMark } from './agentMark';
import { Glyph } from './icons';
import { arr, isTrue, num, obj, str } from './json';
import { colorWithOpacity } from '../../../theme/palette';
import { isLightBackground } from '../../../theme/sidebarAppearance';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { ChatButton, SWEEP_EASING, useLoop } from './primitives';

export function AccountSwitchCard({ chat }: { chat: RustChat }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  // The card covers the chat, not the window: its bands are taken inside the chat's frame.
  const placement = useFoldCardPlacement({ avoidsKeyboard: false, measuresLayer: true });
  const card = obj(chat.state?.document?.accountSwitchCard);
  const appear = useRef(new Animated.Value(0)).current;
  const id = str(card, 'id');
  useEffect(() => {
    if (id.length === 0) return;
    appear.setValue(0);
    Animated.timing(appear, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.poly(5)),
      useNativeDriver: true,
    }).start();
  }, [appear, id]);
  if (card === null) return null;

  const provider = str(card, 'provider') || 'claude';
  const verified = isTrue(card, 'verified');
  const failed = (str(card, 'phase') || 'switching') === 'failed';
  const steps = Array.isArray(card.steps) ? card.steps : null;
  const retry = obj(card.retry);
  const dismissible = isTrue(card, 'dismissible');

  let footer: ReactNode;
  if (steps !== null) {
    footer = (
      <View accessibilityRole="list" style={styles.steps}>
        {steps.map((step, index) => (
          <Step key={index} index={index} step={step} />
        ))}
      </View>
    );
  } else {
    footer = (
      <View accessibilityRole="alert" style={styles.failure}>
        <Text style={styles.failureText}>{str(card, 'failure')}</Text>
        {retry !== null ? (
          <View style={styles.retryRow}>
            <ChatButton
              icon="refresh"
              label="Retry switch"
              disabled={retry.busy === true}
              onPress={() =>
                chat.dispatch({
                  type: 'accounts',
                  request: { operation: 'select', accountId: str(retry, 'accountId') },
                })
              }
            />
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <Animated.View
      pointerEvents={failed ? 'box-none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: appear }]}
    >
      <View
        ref={placement.layerRef}
        onLayout={placement.onLayerLayout}
        style={[styles.layer, placement.style]}
        pointerEvents="box-none"
      >
        <ScrollView
          contentContainerStyle={[styles.scroll, placement.style !== null && styles.scrollInBand]}
          pointerEvents="box-none"
        >
          <Animated.View
            accessibilityLabel="Account switch status"
            onLayout={placement.onCardLayout}
            style={[
              styles.card,
              { transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] },
            ]}
          >
            <View accessibilityRole="text" style={dismissible ? styles.headerWithClose : undefined}>
              <Text style={styles.heading}>{str(card, 'heading')}</Text>
              <Text style={styles.lede}>{str(card, 'lede')}</Text>
            </View>
            {dismissible ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={8}
                onPress={() => chat.dispatch({ type: 'accounts', request: { operation: 'dismissSwitch' } })}
                style={({ pressed }) => [styles.close, pressed && { backgroundColor: P.floatingTile }]}
              >
                <Glyph name="x" size={14} color={P.muted} />
              </Pressable>
            ) : null}
            <Account value={card.from} provider={provider} verified={verified} />
            <Account value={card.to} provider={provider} verified={verified} />
            {footer}
          </Animated.View>
        </ScrollView>
      </View>
    </Animated.View>
  );
}

function Account({ value, provider, verified }: { value: unknown; provider: string; verified: boolean }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const target = isTrue(value, 'target');
  const role = target ? (verified ? 'Active' : 'To') : verified ? 'Previous' : 'From';
  return (
    <View style={styles.account}>
      <View style={styles.accountLine}>
        <AgentMark icon={provider} size={14} />
        <Text style={styles.role}>{role}</Text>
        <Text style={styles.accountLabel} numberOfLines={1}>
          {str(value, 'label')}
        </Text>
        {target && verified ? <Glyph name="check" size={13} color={P.accent} /> : null}
      </View>
      <View style={styles.tiles}>
        {arr(obj(value)?.usage).map((usage, index) => (
          <UsageTile key={index} usage={usage} />
        ))}
      </View>
    </View>
  );
}

function UsageTile({ usage }: { usage: unknown }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const level = str(usage, 'level') || 'unknown';
  const used = num(usage, 'used');
  const strong = level === 'high' || level === 'exhausted';
  const reset = str(usage, 'reset');
  return (
    <View style={[styles.tile, level === 'exhausted' && { borderColor: P.ink(0.35) }]}>
      <View style={styles.tileText}>
        <Text style={styles.tileLabel} numberOfLines={1}>
          {str(usage, 'label')}
        </Text>
        <Text style={styles.tileReset} numberOfLines={1}>
          {reset.length > 0 ? reset : 'No reset yet'}
        </Text>
      </View>
      <Text style={[styles.tilePercent, strong && styles.tilePercentStrong, level === 'unknown' && { color: P.muted }]}>
        {used === null ? '–' : String(Math.round(used))}
        {used !== null ? <Text style={styles.tilePercentSign}>%</Text> : null}
      </Text>
    </View>
  );
}

function Step({ index, step }: { index: number; step: unknown }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const state = str(step, 'state') || 'pending';
  const sweep = useLoop(1600, SWEEP_EASING, state === 'active');
  const [lineWidth, setLineWidth] = useState(0);
  const color = state === 'active' ? P.foreground : state === 'done' ? P.prose : P.muted;
  const accentInk = isLightBackground(P.accent) ? '#141518' : '#ffffff';
  const grow = [1, 1.3, 1.1][index] ?? 1;
  return (
    <View style={[styles.step, { flexGrow: grow }]}>
      <View
        style={[
          styles.stepNumber,
          state === 'active' && { backgroundColor: P.accent, borderColor: 'transparent' },
          state === 'done' && { backgroundColor: colorWithOpacity(P.accent, 18), borderColor: 'transparent' },
        ]}
      >
        {state === 'done' ? (
          <Glyph name="check" size={10} color={P.accent} />
        ) : (
          <Text style={[styles.stepNumberText, state === 'active' && { color: accentInk, fontWeight: '600' }]}>
            {index + 1}
          </Text>
        )}
      </View>
      <Text style={[styles.stepLabel, state === 'active' && styles.stepLabelActive, { color }]} numberOfLines={1}>
        {str(step, 'label')}
      </Text>
      <View
        style={[styles.stepLine, state === 'done' && { backgroundColor: colorWithOpacity(P.accent, 65) }]}
        onLayout={(event) => setLineWidth(event.nativeEvent.layout.width)}
      >
        {state === 'active' ? (
          <Animated.View
            style={[
              styles.stepSweep,
              { width: lineWidth * 0.4 },
              // `gx-account-switch-step-sweep`: a 40% bar crossing from -100% to 250% of its own width.
              {
                transform: [
                  { translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-0.4 * lineWidth, lineWidth] }) },
                ],
              },
            ]}
          />
        ) : null}
      </View>
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  backdrop: {
    backgroundColor: P.modalBackdrop,
    zIndex: 20,
  },
  layer: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
  },
  // Half folded the band already keeps its margins from the fold and the chat's edges.
  scrollInBand: { paddingVertical: 0 },
  card: {
    width: '100%',
    maxWidth: 430,
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.composerBorder,
    backgroundColor: P.floatingSurface,
    shadowColor: '#000',
    shadowOpacity: P.light ? 0.16 : 0.4,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 12 },
  },
  heading: {
    color: P.foreground,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  headerWithClose: {
    paddingRight: 28,
  },
  close: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lede: {
    marginTop: 2,
    color: P.muted,
    fontSize: 12,
    lineHeight: 17,
  },
  account: {
    gap: 6,
  },
  accountLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  role: {
    minWidth: 30,
    color: P.muted,
    fontSize: 11,
    fontWeight: '500',
  },
  accountLabel: {
    flexShrink: 1,
    color: P.foreground,
    fontSize: 12,
    fontWeight: '500',
  },
  tiles: {
    flexDirection: 'row',
    gap: 6,
  },
  tile: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 9,
    overflow: 'hidden',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.composerBorder,
    backgroundColor: P.floatingTile,
  },
  tileText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tileLabel: {
    color: P.foreground,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
  tileReset: {
    color: P.muted,
    fontSize: 11,
    lineHeight: 13,
  },
  tilePercent: {
    color: P.foreground,
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '500',
  },
  tilePercentStrong: {
    color: P.foreground,
    fontWeight: '600',
  },
  tilePercentSign: {
    color: P.muted,
    fontSize: 11,
    fontWeight: '500',
  },
  steps: {
    flexDirection: 'row',
    gap: 6,
    paddingTop: 2,
  },
  step: {
    flexBasis: 0,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 7,
  },
  stepNumber: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: {
    color: P.muted,
    fontSize: 11,
  },
  stepLabel: {
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 15,
  },
  stepLabelActive: {
    fontWeight: '500',
  },
  stepLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: P.ink(P.light ? 0.08 : 0.1),
  },
  stepSweep: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 2,
    backgroundColor: P.accent,
  },
  failure: {
    gap: 10,
  },
  failureText: {
    paddingVertical: 2,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: P.foreground,
    color: P.prose,
    fontSize: 12,
    lineHeight: 17,
  },
  retryRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
}));
