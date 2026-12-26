/**
 * Settings › Chat › Unsend: the switch, and the seconds typed in a box while it is on, as on the computer
 * (settingsSync/unsend.ts). The seconds save when the field is left; a number that does not fit becomes the nearest
 * that does, and anything else goes back to the saved one.
 */

import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { t } from '../../i18n';
import { clampUnsendSeconds, setUnsendOn, setUnsendSeconds, unsendOn, unsendSeconds } from '../../settingsSync/unsend';
import { useSyncedEntriesStore } from '../../settingsSync/syncedEntries';
import { useAppearance } from '../../theme/useAppearance';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { useRowHelp } from './rowHelp';
import { ToggleRow, useRowStyle, useSettingsStyles } from './SettingsControls';

export function UnsendRows() {
  const on = useSyncedEntriesStore(unsendOn);
  const seconds = useSyncedEntriesStore(unsendSeconds);
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  const { button, sheet } = useRowHelp('Unsend for', 'How many seconds a message waits before the agent gets it, from 1 to 60.');
  const [draft, setDraft] = useState(String(seconds));
  useEffect(() => setDraft(String(seconds)), [seconds]);
  const save = () => {
    const typed = Number(draft.trim().replace(',', '.'));
    const next = draft.trim().length > 0 && Number.isFinite(typed) ? clampUnsendSeconds(typed) : seconds;
    setDraft(String(next));
    if (next !== seconds) setUnsendSeconds(next);
  };
  return (
    <>
      <ToggleRow
        label="Unsend"
        help={[
          'Every message you send waits a few seconds before the agent gets it. Tap the arrow beside the message to get it back in the chat box.',
          "Answers to an agent's question go right away. Syncs with your computers.",
        ]}
        value={on}
        onValueChange={setUnsendOn}
      />
      {on ? (
        <>
          <SettingsSearchAnchor label="Unsend for">
            <View style={row}>
              <View style={styles.labelLine}>
                <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.dependent}>
                  ↳
                </Text>
                <Text style={styles.labelText}>{t('Unsend for')}</Text>
                {button}
              </View>
              <TextInput
                keyboardAppearance={appearance.light ? 'light' : 'dark'}
                accessibilityLabel={t('Unsend for')}
                keyboardType="number-pad"
                returnKeyType="done"
                selectTextOnFocus
                maxLength={6}
                style={[
                  styles.rowLabel,
                  local.box,
                  { borderColor: appearance.border, backgroundColor: appearance.control },
                ]}
                value={draft}
                onChangeText={setDraft}
                onSubmitEditing={save}
                onBlur={save}
              />
              <Text style={[styles.rowLabel, local.unit, { color: appearance.muted }]}>{t('seconds')}</Text>
            </View>
          </SettingsSearchAnchor>
          {sheet}
        </>
      ) : null}
    </>
  );
}

const local = StyleSheet.create({
  box: {
    flex: 0,
    minWidth: 56,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    textAlign: 'center',
  },
  unit: { flex: 0, marginLeft: 8 },
});
