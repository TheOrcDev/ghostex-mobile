/**
 * "Paste a pairing code" sheet (mobile-03-scan.html, `.paste-code-sheet`): a
 * monospace field validated on every keystroke with `readPairingCode`, a hint
 * that names the user and computer the code is for, and a Pair button. Also
 * the path the scanner opens directly when camera access is denied, with a
 * line explaining why.
 */

import { useMemo, useState } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import * as Clipboard from 'expo-clipboard';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { MASK_DOTS, maskUsername } from '../../broadcast/mask';
import { ScanCopy } from '../../copy';
import { isGhostexPairingPayload, readPairingCode, type ReadPairingCodeResult } from '../../machines/pairingCodes';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import BottomSheet from '../common/BottomSheet';
import { CheckGlyph } from './SetupIcons';
import { SETUP_MONOSPACE, SetupButton, useSetupText } from './SetupPrimitives';

export type PasteCodeSheetProps = {
  visible: boolean;
  /** Shown above the field when the scanner could not use the camera. */
  cameraDenied: boolean;
  onClose: () => void;
  /** Called with a code that passed `readPairingCode`. */
  onCode: (code: Exclude<ReadPairingCodeResult, null>) => void;
};

function validityLine(parsed: ReadPairingCodeResult, text: string, broadcastMode: boolean): string {
  if (parsed === null) return isGhostexPairingPayload(text) ? ScanCopy.paste.outdated : ScanCopy.paste.invalid;
  if (parsed.kind === 'easyConnect') {
    const user = broadcastMode ? maskUsername(parsed.code.user) : parsed.code.user;
    return ScanCopy.paste.validEasyConnect(user, parsed.code.name);
  }
  if (parsed.kind === 'tailscale') {
    const user = broadcastMode ? maskUsername(parsed.code.user) : parsed.code.user;
    return ScanCopy.paste.validTailscale(user, parsed.code.name);
  }
  return ScanCopy.paste.validLegacy;
}

export default function PasteCodeSheet({ visible, cameraDenied, onClose, onCode }: PasteCodeSheetProps) {
  const setupText = useSetupText();
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim().length === 0 ? null : readPairingCode(text)), [text]);
  const showHint = text.trim().length > 0;

  const submit = (): void => {
    if (parsed === null) return;
    setText('');
    onCode(parsed);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={setupText.title}>{ScanCopy.paste.title}</Text>
      {cameraDenied ? (
        <Text style={[setupText.small, styles.deniedLine]}>
          {ScanCopy.cameraDenied}{' '}
          <Text style={setupText.accent} onPress={() => void Linking.openSettings().catch(() => undefined)}>
            {ScanCopy.cameraDeniedSettingsLink}
          </Text>
        </Text>
      ) : null}
      <Text style={[setupText.lede, styles.lede]}>
        {ScanCopy.paste.ledePrefix}
        <Text style={setupText.strong}>{ScanCopy.paste.ledeStrong}</Text>
        {ScanCopy.paste.ledeSuffix}
      </Text>
      <View style={styles.field}>
        {broadcastMode ? (
          <>
            <View style={[styles.input, { minHeight: 52, justifyContent: 'center' }]}>
              <Text style={{ color: appearance.muted, fontFamily: SETUP_MONOSPACE, fontSize: 13 }}>
                {text.trim().length > 0 ? MASK_DOTS : 'Code hidden while Broadcast mode is on.'}
              </Text>
            </View>
            <SetupButton
              small
              label="Paste from clipboard"
              onPress={() => {
                void Clipboard.getStringAsync().then((clip) => {
                  if (typeof clip === 'string' && clip.trim().length > 0) setText(clip);
                });
              }}
            />
          </>
        ) : (
          <TextInput
            keyboardAppearance={appearance.light ? 'light' : 'dark'}
            style={styles.input}
            placeholder={ScanCopy.paste.placeholder}
            placeholderTextColor={appearance.muted}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoFocus
            value={text}
            onChangeText={setText}
          />
        )}
        {showHint ? (
          <View style={styles.hintRow}>
            {parsed !== null ? <CheckGlyph size={14} color={appearance.connected} /> : null}
            <Text style={[styles.hint, parsed !== null ? styles.hintOk : styles.hintError]}>
              {validityLine(parsed, text, broadcastMode)}
            </Text>
          </View>
        ) : null}
      </View>
      <SetupButton
        variant="primary"
        label={ScanCopy.paste.button}
        disabled={parsed === null}
        onPress={submit}
        style={styles.button}
      />
      <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={styles.cancel}>
        <Text style={[setupText.small, setupText.dim, setupText.center]}>Cancel</Text>
      </Pressable>
    </BottomSheet>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  deniedLine: {
    marginTop: 8,
    color: appearance.working,
  },
  lede: {
    marginTop: 8,
  },
  field: {
    marginTop: 16,
    gap: 6,
  },
  input: {
    minHeight: 84,
    padding: 12,
    borderRadius: GhostexRadii.control,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    backgroundColor: appearance.background,
    color: appearance.foreground,
    fontFamily: SETUP_MONOSPACE,
    fontSize: 13,
    lineHeight: 18,
    textAlignVertical: 'top',
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hint: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  hintOk: {
    color: appearance.connected,
  },
  hintError: {
    color: appearance.danger,
  },
  button: {
    marginTop: 16,
  },
  cancel: {
    marginTop: 12,
    alignSelf: 'center',
  },
});
