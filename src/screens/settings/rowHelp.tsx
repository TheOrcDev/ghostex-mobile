/**
 * A setting's explanation: an i after its name that opens a sheet with two or three plain sentences.
 *
 * CDXC:Settings 2026-12-24 DECISION: User (phone Settings pages, Q2451), after "I hate the text at the bottom there. It's like explaining the whole world for you. It must need to be like a button to read": picked "An i on each row": "Tap it and a sheet opens with two or three plain sentences. Rows that explain themselves get no i." So no paragraph stands under a setting; a line that says what is happening now (reading, waiting, failed) still shows.
 */

import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Glyph } from '../../chat/native/cards/icons';
import BottomSheet from '../../components/common/BottomSheet';
import { t } from '../../i18n';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

/** The words behind a row's i, one string per paragraph; or what the i opens instead of the sheet. */
export type RowHelp = string | readonly string[] | (() => void);

export function HelpSheet({
  visible,
  title,
  paragraphs,
  onClose,
}: {
  visible: boolean;
  title: string;
  paragraphs: readonly string[];
  onClose: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View style={styles.root}>
        <Text accessibilityRole="header" style={styles.title}>
          {t(title)}
        </Text>
        {paragraphs.map((paragraph) => (
          <Text key={paragraph} style={styles.text}>
            {t(paragraph)}
          </Text>
        ))}
      </View>
    </BottomSheet>
  );
}

const NO_HELP = { button: null, sheet: null, action: undefined } as const;

/**
 * A row's i (`button`, drawn after its name), the sheet it opens, and the same as a screen reader's action (`action`):
 * a row that is one button or switch swallows the i inside it there. All empty for a row without help.
 */
export function useRowHelp(
  title: string,
  help: RowHelp | undefined,
): { button: ReactNode; sheet: ReactNode; action: { label: string; run: () => void } | undefined } {
  const appearance = useAppearance();
  const [state, setState] = useState<'never' | 'open' | 'closed'>('never');
  if (help === undefined) return NO_HELP;
  const run = typeof help === 'function' ? help : () => setState('open');
  return {
    button: (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('What this does')}: ${t(title)}`}
        hitSlop={HIT}
        onPress={run}
        style={({ pressed }) => [infoStyle, pressed && { opacity: 0.6 }]}
      >
        <Glyph name="info-circle" size={16} color={appearance.muted} />
      </Pressable>
    ),
    // Built on the first tap: a page has a few dozen of these.
    sheet:
      typeof help === 'function' || state === 'never' ? null : (
        <HelpSheet
          visible={state === 'open'}
          title={title}
          paragraphs={typeof help === 'string' ? [help] : help}
          onClose={() => setState('closed')}
        />
      ),
    action: { label: t('What this does'), run },
  };
}

const HIT = { top: 11, bottom: 11, left: 6, right: 10 };
const infoStyle = { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' } as const;

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    root: { gap: 10, paddingTop: 2 },
    title: { color: appearance.foreground, fontSize: 17, fontWeight: '600' },
    text: { color: appearance.foreground, fontSize: 15, lineHeight: 22 },
  });
