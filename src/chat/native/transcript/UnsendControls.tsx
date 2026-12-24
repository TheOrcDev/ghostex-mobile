/**
 * Unsend beside a message that still waits to leave (desktop native_chat/unsend.rs): the arrow brings it back to the
 * chat box, the countdown sends it now, and the three dots hold Turn off Unsend. The waiting itself is the core's
 * (packages/gx-chat-core/src/composer/unsend.rs).
 *
 * CDXC:SessionChat 2026-12-23 DECISION: User, on Unsend: "with button like 3 dots next to it to "disable undo"". So
 * these three stay visible beside a waiting message, like the two icons of a queued one (CDXC:SessionChat 2026-10-22 in
 * MessageActions.tsx).
 *
 * CDXC:SessionChat 2026-12-24 DECISION: User: "clicking on the timer itself, like hovering on it, should show an up
 * arrow, and if you click on it, it just sends". The phone has no hover, so the countdown is a filled button that
 * always shows Send's arrow beside the seconds, set apart from Unsend so a tap meant for one never lands on the other.
 */

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { t } from '../../../i18n';
import { setUnsendOn } from '../../../settingsSync/unsend';
import { GhostexUiScale } from '../../../theme/palette';
import { useTranscriptEnv, type UnsendingMessage } from './context';
import { Glyph } from './icons';
import { openMessageActionsMenu, type MessageMenuAction } from './transcriptMenuStore';

const RING = 20;
const STROKE = 1.5;
const RADIUS = (RING - STROKE) / 2;
const AROUND = 2 * Math.PI * RADIUS;
const FRAME_MS = 50;

export const turnOffUnsend = (): MessageMenuAction => ({
  label: t('Turn off Unsend'),
  icon: 'circle-off',
  run: () => setUnsendOn(false),
});

function Countdown({ waiting }: { waiting: UnsendingMessage }) {
  const { theme } = useTranscriptEnv();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), FRAME_MS);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, waiting.dueMs - now);
  const share = Math.min(1, left / Math.max(1, waiting.waitMs));
  return (
    <View style={styles.ring}>
      <Svg width={RING} height={RING} style={styles.turned}>
        <Circle
          cx={RING / 2}
          cy={RING / 2}
          r={RADIUS}
          stroke={theme.border}
          strokeWidth={STROKE}
          fill="none"
        />
        <Circle
          cx={RING / 2}
          cy={RING / 2}
          r={RADIUS}
          stroke={theme.muted}
          strokeWidth={STROKE}
          fill="none"
          strokeDasharray={[AROUND, AROUND]}
          strokeDashoffset={-AROUND * (1 - share)}
        />
      </Svg>
      <Text style={[styles.seconds, { color: theme.muted }]} allowFontScaling={false}>
        {Math.max(1, Math.ceil(left / 1000))}
      </Text>
    </View>
  );
}

export function UnsendControls({ waiting, style }: { waiting: UnsendingMessage; style: StyleProp<ViewStyle> }) {
  const { dispatch, theme } = useTranscriptEnv();
  return (
    <View style={[styles.row, style]}>
      <Pressable
        style={styles.button}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 2 }}
        accessibilityRole="button"
        accessibilityLabel={t('Unsend')}
        onPress={() => dispatch({ type: 'unsend', messageId: waiting.id })}
      >
        <Glyph name="arrow-back-up" size={16} color={theme.foreground} />
      </Pressable>
      {waiting.attaching === true ? (
        <View style={styles.button} accessibilityRole="progressbar" accessibilityLabel="Image is being uploaded">
          <ActivityIndicator size={13} color={theme.muted} />
        </View>
      ) : (
        <Pressable
          style={({ pressed }) => [
            styles.sendNow,
            { backgroundColor: theme.mutedInk(pressed ? 0.35 : 0.18) },
          ]}
          hitSlop={{ top: 10, bottom: 10, left: 2, right: 0 }}
          accessibilityRole="button"
          accessibilityLabel={t('Send now')}
          onPress={() => dispatch({ type: 'sendWaitingNow', messageId: waiting.id })}
        >
          <Countdown waiting={waiting} />
          <Glyph name="arrow-up" size={14} color={theme.foreground} strokeWidth={2.4} />
        </Pressable>
      )}
      <Pressable
        style={styles.button}
        hitSlop={{ top: 10, bottom: 10, left: 1, right: 2 }}
        accessibilityRole="button"
        accessibilityLabel={t('More actions')}
        onPress={() => openMessageActionsMenu([turnOffUnsend()])}
      >
        <Glyph name="dots" size={14} color={theme.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  button: { width: 24, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  sendNow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 26,
    marginLeft: 7,
    paddingLeft: 3,
    paddingRight: 6,
    borderRadius: 13,
  },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  turned: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  seconds: { fontSize: GhostexUiScale.textMin, lineHeight: 13, fontVariant: ['tabular-nums'] },
});
