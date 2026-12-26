/**
 * Antigravity's sign-in on the Accounts screen: the computer runs `agy acp --login` and this card opens its page in
 * the phone's browser, takes the code the page's last step shows and sends it to that sign-in (`agentSignInCode`, as
 * the phone's chat card does). Then it says Checking the code…, Connected, or why it didn't work.
 *
 * CDXC:AgentProviders 2026-12-01 DECISION: Q230 ("Allow it, Switch Google account stays on the computer"): the paired
 * phone's Accounts screen gets Antigravity's Sign in with the code box (mockups p1–p6 in
 * docs/2026-12-01/settings-accounts-code-box/mockups/); Q232: the phone's button says Finish. With the phone's link
 * to the computer down the code is not sent another way: the box keeps it and says to reconnect and press Finish again.
 * The code stays in the box only (never stored or logged) and empties once it went in.
 * Q326 ("Computer only"): a Switch Google account the computer runs stays there from start to finish, so for one the
 * card only says it is happening on the computer: no page, no code box, no Cancel.
 * SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/accounts/antigravity_sign_in.rs (the computer's pane),
 * src/chat/native/cards/NoticeCard.tsx (`SignInCodeBox`, the chat card's box).
 */

import { useMemo, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { MASK_DOTS } from '../broadcast/mask';
import { useWasmMaskedText } from '../broadcast/wasmMask';
import { AccountsCopy } from '../copy';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { GhostexUiScale, GhostexRadii } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';

import type { AntigravitySignIn } from './client';

/** Settings > Accounts' "Needs sign-in" amber on the computer (settings_modal/tabs/accounts/widgets.rs). */
export const NEEDS_SIGN_IN_AMBER = { dark: '#fcd34d', light: '#b45309' } as const;

/** What the card shows: the computer's sign-in, or that it just signed in. */
export type AntigravityCardState = { kind: 'signIn'; signIn: AntigravitySignIn } | { kind: 'connected' };

export function AntigravitySignInCard({
  card,
  computer,
  sending,
  error,
  reconnect,
  onOpenPage,
  onFinish,
  onCancel,
  onTryAgain,
  onClose,
}: {
  card: AntigravityCardState;
  computer: string;
  /** A code is on its way. */
  sending: boolean;
  /** Why the last start or code was refused. */
  error: string | null;
  /** The error is the link-down line ("Reconnect to …, then press Finish again."): the box keeps its code. */
  reconnect: boolean;
  onOpenPage: (url: string) => void;
  /** Sends `code`; resolves true once it went in (the box then empties). */
  onFinish: (code: string) => Promise<boolean>;
  onCancel: () => void;
  onTryAgain: () => void;
  onClose: () => void;
}) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [code, setCode] = useState('');
  const amber = appearance.light ? NEEDS_SIGN_IN_AMBER.light : NEEDS_SIGN_IN_AMBER.dark;
  const shownSignInError = useWasmMaskedText(
    card.kind !== 'connected' && card.signIn.state === 'failed' ? card.signIn.error : '',
  );
  const shownFormError = useWasmMaskedText(error ?? '');

  if (card.kind === 'connected') {
    return (
      <View style={styles.card}>
        <Text style={styles.strong}>{AccountsCopy.signingInOn(computer)}</Text>
        <Text style={styles.body}>{AccountsCopy.connected}</Text>
        <Pressable accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.quietButton}>
          <Text style={styles.quietLabel}>{AccountsCopy.done}</Text>
        </Pressable>
      </View>
    );
  }

  const signIn = card.signIn;
  if (signIn.state === 'failed') {
    return (
      <View style={styles.card} accessibilityRole="alert">
        <Text style={styles.strong}>
          {signIn.codeFailure === 'refused' ? AccountsCopy.codeDidntWork : AccountsCopy.didntFinish}
        </Text>
        <Text style={styles.body}>
          {signIn.error.length > 0 ? shownSignInError : AccountsCopy.failed}
        </Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={onTryAgain}
            style={({ pressed }) => [styles.neutralButton, pressed && styles.neutralPressed]}
          >
            <Text style={styles.neutralLabel}>{AccountsCopy.tryAgain}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" hitSlop={6} onPress={onClose} style={styles.quietButton}>
            <Text style={styles.quietLabel}>{AccountsCopy.close}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (signIn.switching) {
    return (
      <View style={styles.card}>
        <Text style={styles.strong}>{AccountsCopy.switchingTitle}</Text>
        <Text style={styles.paragraph}>{AccountsCopy.antigravitySwitching(computer)}</Text>
      </View>
    );
  }

  const checking = signIn.state === 'checking';
  const canFinish = code.trim().length > 0 && !sending;
  const finish = () => {
    const typed = code.trim();
    if (typed.length === 0 || sending) return;
    void onFinish(typed).then((sent) => {
      if (sent) setCode('');
    });
  };
  return (
    <View style={styles.card}>
      <Text style={styles.strong}>{AccountsCopy.signingInOn(computer)}</Text>
      {checking ? (
        <View style={styles.checking}>
          <ActivityIndicator size="small" color={appearance.muted} />
          <Text style={styles.paragraph}>{AccountsCopy.checkingCode}</Text>
        </View>
      ) : (
        <>
          <Text style={styles.paragraph}>{AccountsCopy.antigravityOpenAndPaste}</Text>
          {signIn.url.length > 0 ? (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => onOpenPage(signIn.url)}
                style={({ pressed }) => [styles.neutralButton, pressed && styles.neutralPressed]}
              >
                <Text style={styles.neutralLabel}>{AccountsCopy.openPage}</Text>
              </Pressable>
              <View style={styles.codeLine}>
                {broadcastMode ? (
                  <>
                    <View style={[styles.input, { justifyContent: 'center' }]}>
                      <Text style={[styles.mono, { color: appearance.muted, fontSize: 14 }]}>
                        {code.trim().length > 0 ? MASK_DOTS : 'Hidden in Broadcast mode'}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        void Clipboard.getStringAsync().then((clip) => {
                          if (typeof clip === 'string' && clip.trim().length > 0) setCode(clip);
                        });
                      }}
                      style={({ pressed }) => [styles.neutralButton, pressed && styles.neutralPressed]}
                    >
                      <Text style={styles.neutralLabel}>Paste</Text>
                    </Pressable>
                  </>
                ) : (
                  <TextInput
                    value={code}
                    onChangeText={setCode}
                    onSubmitEditing={finish}
                    placeholder={AccountsCopy.pasteCode}
                    placeholderTextColor={appearance.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    importantForAutofill="no"
                    returnKeyType="done"
                    style={[styles.input, styles.mono]}
                  />
                )}
                <Pressable
                  accessibilityRole="button"
                  disabled={!canFinish}
                  onPress={finish}
                  style={({ pressed }) => [
                    styles.neutralButton,
                    styles.finish,
                    pressed && styles.neutralPressed,
                    !canFinish && styles.dim,
                  ]}
                >
                  <Text style={styles.neutralLabel}>{AccountsCopy.finish}</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <Text style={styles.paragraph}>{AccountsCopy.waitingForPage}</Text>
          )}
        </>
      )}
      {error !== null ? (
        <Text style={reconnect ? [styles.paragraph, { color: amber }] : styles.body}>{shownFormError}</Text>
      ) : null}
      <Pressable accessibilityRole="button" hitSlop={6} onPress={onCancel} style={styles.quietButton}>
        <Text style={styles.quietLabel}>{AccountsCopy.cancel}</Text>
      </Pressable>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    card: { gap: 10, padding: 12, borderRadius: GhostexUiScale.chat, backgroundColor: appearance.panel },
    strong: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    body: { color: appearance.foreground, fontSize: 13, lineHeight: 18 },
    paragraph: { color: appearance.muted, fontSize: 13, lineHeight: 18 },
    checking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    codeLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    neutralButton: {
      alignSelf: 'flex-start',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    finish: { alignSelf: 'auto' },
    neutralPressed: { backgroundColor: appearance.neutralFillPressed },
    neutralLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    quietButton: { alignSelf: 'flex-start', paddingVertical: 4 },
    quietLabel: { color: appearance.muted, fontSize: 13, fontWeight: '600' },
    dim: { opacity: 0.45 },
    input: {
      flex: 1,
      minHeight: 36,
      paddingHorizontal: 10,
      borderRadius: GhostexRadii.input,
      backgroundColor: appearance.field,
      color: appearance.foreground,
      fontSize: 14,
    },
    mono: { fontFamily: 'monospace' },
  });
