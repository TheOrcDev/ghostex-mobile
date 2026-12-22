/**
 * The Ask-on-Enter compact-before-sending card above the composer.
 *
 * CDXC:SessionChat 2026-11-22 DECISION:
 * User (Q4396, "ask on enter", Q4452 "Build on phone"): when sending on a long chat whose prompt
 * cache has expired, hold the first Send and show a card above the chat box explaining that
 * compacting first saves usage, with:
 * - Primary: "Compact, then send"
 * - Secondary: "Send now" (or tapping Send again)
 * - Two "Don't ask again" options: "This chat" (this chat only) and "Always" (saves
 *   `offerCompactBeforeSending: false` on the connected computer via `disableOfferCompactBeforeSending`),
 *   and Settings, which opens the row that says when it asks.
 *
 * Eligibility and card state live in `packages/gx-chat-core/src/composer/compact_prompt.rs` so
 * desktop, web and phone share the exact rule. Port of desktop `native_chat/compact_prompt.rs`.
 *
 * CDXC:SessionChat 2026-12-22 SEE-ALSO: the card counts down 5 seconds and then runs the user's
 * last pick, shown as "Compacting in 4s" or "Sending in 4s" on the button that will run; a touch
 * anywhere on the card stops it, as the desktop's pointer over the card pauses it (the rule and the
 * user's words are in the core's compact_prompt.rs).
 */

import { useEffect, useRef } from 'react';
import { BackHandler, Platform, Pressable, Text, View } from 'react-native';

import type { UserAction } from '../../rust/actions';
import type { CompactBeforeSendOffer } from '../../rust/document';
import type { RustChatHost } from '../../rust/host';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { ToneButton, ToneCard, ToneDismiss } from './ToneCard';

/** The Settings row that says when the card asks, as Settings search names it. */
export const COMPACT_SETTING_TITLE = 'Offer to compact before sending';

export function CompactPromptCard({
  offer,
  composer,
  dispatch,
}: {
  offer: CompactBeforeSendOffer | null | undefined;
  composer: RustChatHost['composerInput'];
  dispatch: (action: UserAction) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const open = offer !== null && offer !== undefined && offer.open === true;
  const choice = offer?.choice === 'compact' ? 'compact' : 'send';
  const autoRun = open ? (offer?.autoRun ?? null) : null;
  const countdownLabel = open ? (offer?.countdownLabel ?? null) : null;
  const autoRan = useRef<number | null>(null);

  // Android hardware Back closes an open compact prompt instead of leaving the chat.
  useEffect(() => {
    if (!open || Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      composer.dismissCompactPrompt();
      return true;
    });
    return () => subscription.remove();
  }, [composer, open]);

  // The countdown ended with no pick: run the saved one once, as if its button was pressed.
  useEffect(() => {
    if (autoRun === null || autoRan.current === autoRun) return;
    autoRan.current = autoRun;
    composer.clearCompactPromptGuard();
    if (!composer.hasDraftToSend()) {
      composer.dismissCompactPrompt();
      return;
    }
    if (choice === 'send') composer.submit('send', { bypassCompactPrompt: true });
    else composer.submit('compact');
  }, [autoRun, choice, composer]);

  if (!open || offer === null || offer === undefined) return null;

  const size = offer.sizeLabel ?? `${offer.tokensLabel} tokens`;
  const idle = offer.idleLabel ?? '';
  const subtitle = idle.length > 0 ? `${size} · idle ${idle}` : size;

  const onClose = () => {
    composer.dismissCompactPrompt();
  };

  const onDismiss = (scope: 'session' | 'always') => {
    composer.clearCompactPromptGuard();
    dispatch({ type: 'compactPromptDismiss', scope });
  };

  const onSendNow = () => {
    composer.clearCompactPromptGuard();
    if (!composer.hasDraftToSend()) {
      composer.dismissCompactPrompt();
      return;
    }
    composer.submit('send', { bypassCompactPrompt: true });
  };

  const onCompactThenSend = () => {
    composer.clearCompactPromptGuard();
    if (!composer.hasDraftToSend()) {
      composer.dismissCompactPrompt();
      return;
    }
    composer.submit('compact');
  };

  const onSettings = () => {
    composer.dismissCompactPrompt();
    dispatch({ type: 'openAgentSettings', search: COMPACT_SETTING_TITLE });
  };

  const footerLink = (label: string, spoken: string, hint: string, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={hint}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.dismissOption, pressed && { backgroundColor: P.neutralFill }]}
    >
      {({ pressed }) => <Text style={[styles.dismissOptionText, pressed && { color: P.foreground }]}>{label}</Text>}
    </Pressable>
  );

  const dontAskControls = (
    <View key="dont-ask" style={styles.dontAskRow}>
      <Text style={styles.dontAskLabel}>Don't ask again:</Text>
      {footerLink('This chat', "Don't ask again: This chat", 'Stop asking in this chat', () => onDismiss('session'))}
      <Text style={styles.dontAskDot}>·</Text>
      {footerLink(
        'Always',
        "Don't ask again: Always",
        'Never ask in any chat. Settings, Chat, Every agent turns it back on.',
        () => onDismiss('always'),
      )}
      <Text style={styles.dontAskDot}>·</Text>
      {footerLink('Settings', 'Settings for this card', 'Choose when this card asks', onSettings)}
    </View>
  );

  const labelFor = (mode: 'compact' | 'send', label: string) =>
    countdownLabel !== null && countdownLabel.length > 0 && mode === choice ? countdownLabel : label;

  // A touch anywhere on the card stops the countdown; the touch still reaches the card's buttons.
  const holdCountdown = () => {
    if (countdownLabel !== null) dispatch({ type: 'compactPromptHold' });
    return false;
  };

  return (
    <View onStartShouldSetResponderCapture={holdCountdown}>
      <ToneCard
        tone="info"
        icon="arrows-diagonal-minimize"
        title={offer.title}
        detail={subtitle}
        trailing={<ToneDismiss onPress={onClose} />}
        body={[
          <Text key="body" style={styles.bodyText}>
            {offer.detail}
          </Text>,
        ]}
        footerStart={[dontAskControls]}
        footerEnd={[
          <ToneButton key="send-now" label={labelFor('send', 'Send now')} kind="secondary" onPress={onSendNow} />,
          <ToneButton
            key="compact-then-send"
            label={labelFor('compact', 'Compact, then send')}
            icon="arrows-diagonal-minimize"
            kind="primary"
            onPress={onCompactThenSend}
          />,
        ]}
      />
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  bodyText: {
    color: P.muted,
    fontSize: 13.5,
    lineHeight: 19.5,
  },
  dontAskRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 2,
  },
  dontAskLabel: {
    color: P.muted,
    fontSize: 12.5,
    lineHeight: 16,
    paddingRight: 2,
  },
  dismissOption: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
  },
  dismissOptionText: {
    color: P.muted,
    fontSize: 12.5,
    lineHeight: 16,
  },
  dontAskDot: {
    color: P.muted,
    opacity: 0.5,
    fontSize: 12,
  },
}));
