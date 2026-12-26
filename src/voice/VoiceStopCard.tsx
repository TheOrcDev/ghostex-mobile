/**
 * "Stop this one?" above the call's buttons: the voice agent isn't sure which chat to stop. One chat: its name, what it
 * is doing, Stop and Cancel. Several: a row each with its own Stop, then Cancel. Saying yes (or which one) does the
 * same.
 *
 * CDXC:VoiceMode 2026-12-24 SEE-ALSO: when the agent asks is the user's DECISION in server/src/voice_agent/control.rs
 * (Ghostex repo); apps/desktop/src/app/voice_agent/panel_confirm_card.rs draws the same card on the computer.
 */

import { useIsFocused } from '@react-navigation/native';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Masked } from '../broadcast/Masked';
import { ANSWER_TOUCH, useAnswerGuard } from '../chat/native/cards/AnswerGuard';
import { VoiceStopCardCopy } from '../copy/voiceStopCard';
import { GhostexRadii } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import { answerStopCard, useVoiceStore } from './conversation';
import type { VoiceStopChoice } from './stopCard';

export function VoiceStopCard() {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const card = useVoiceStore((state) => (state.phase === 'live' ? state.stopCard : null));
  // A newer card puts other chats in the same place, and what a Stop sends names only its chat.
  const chats = card?.choices.map((choice) => choice.session) ?? [];
  const guard = useAnswerGuard(card?.id ?? '', chats, useIsFocused());
  if (card === null) return null;
  const one = card.choices.length === 1;
  const busy = card.stopping !== null;

  const names = (choice: VoiceStopChoice) => (
    <View style={styles.names}>
      <Text style={styles.name} numberOfLines={one ? 2 : 1}>
        <Masked text={choice.title} chat />
      </Text>
      {choice.detail.length > 0 ? (
        <Text style={styles.detail} numberOfLines={1}>
          <Masked text={choice.detail} />
        </Text>
      ) : null}
    </View>
  );
  const stop = (choice: VoiceStopChoice) => (
    <Pressable
      {...ANSWER_TOUCH}
      key="stop"
      accessibilityRole="button"
      accessibilityLabel={one ? VoiceStopCardCopy.stop : `${VoiceStopCardCopy.stop} ${choice.title}`}
      accessibilityState={{ disabled: busy, busy: card.stopping === choice.session }}
      disabled={busy}
      style={({ pressed }) => [styles.button, one && styles.wide, styles.stop, (pressed || busy) && styles.dimmed]}
      onPress={guard.press(() => void answerStopCard(choice))}
    >
      <Text style={[styles.buttonText, styles.stopText]}>{VoiceStopCardCopy.stop}</Text>
    </Pressable>
  );
  const cancel = (
    <Pressable
      {...ANSWER_TOUCH}
      key="cancel"
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      style={({ pressed }) => [styles.button, styles.wide, (pressed || busy) && styles.dimmed]}
      onPress={guard.press(() => void answerStopCard(null))}
    >
      <Text style={styles.buttonText}>{VoiceStopCardCopy.cancel}</Text>
    </Pressable>
  );

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.title}>{one ? VoiceStopCardCopy.one : VoiceStopCardCopy.several}</Text>
      {one ? (
        names(card.choices[0]!)
      ) : (
        <ScrollView style={styles.choices} contentContainerStyle={styles.choicesContent} alwaysBounceVertical={false}>
          {card.choices.map((choice) => (
            <View key={choice.session} style={styles.choice}>
              {names(choice)}
              {stop(choice)}
            </View>
          ))}
        </ScrollView>
      )}
      {card.failed ? <Text style={styles.failed}>{VoiceStopCardCopy.failed}</Text> : null}
      <View style={styles.actions}>
        {one ? stop(card.choices[0]!) : null}
        {cancel}
      </View>
      <Text style={styles.hint}>{one ? VoiceStopCardCopy.sayYes : VoiceStopCardCopy.sayWhich}</Text>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    card: {
      marginHorizontal: 16,
      marginTop: 8,
      borderRadius: GhostexRadii.section,
      borderWidth: 1,
      borderColor: appearance.border,
      backgroundColor: appearance.card,
      padding: 14,
      gap: 10,
    },
    title: { color: appearance.foreground, fontSize: 16, fontWeight: '700' },
    // Three and a half rows, so a longer list shows that it goes on.
    choices: { maxHeight: 182, flexGrow: 0 },
    choicesContent: { gap: 6 },
    choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46 },
    names: { flex: 1, gap: 2 },
    name: { color: appearance.foreground, fontSize: 16 },
    detail: { color: appearance.muted, fontSize: 14 },
    failed: { color: appearance.danger, fontSize: 14, fontWeight: '600' },
    actions: { flexDirection: 'row', gap: 10 },
    button: {
      minHeight: 44,
      paddingHorizontal: 18,
      borderRadius: GhostexRadii.section,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    wide: { flex: 1 },
    stop: { backgroundColor: appearance.dangerFill },
    buttonText: { color: appearance.foreground, fontSize: 16, fontWeight: '600' },
    stopText: { color: appearance.danger },
    dimmed: { opacity: 0.6 },
    hint: { color: appearance.muted, fontSize: 14 },
  });
