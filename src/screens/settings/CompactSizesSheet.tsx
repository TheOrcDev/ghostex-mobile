/**
 * What the i beside Offer to compact before sending opens: the choices, and the size Automatic asks
 * at for each agent. The desktop's dialog, with the same words.
 *
 * CDXC:SessionChat 2026-12-22 DECISION:
 * User (Q2299): "i want a button like i next to this setting dropdown when clicked opens a modal
 * inside the settings explainning the different optinos and how auto works for claude/codex etc
 * other agents". Of a table of each agent's own size beside the size Automatic asks at: "i think
 * this table is sort of useless?" (Q2302), so Automatic is a line per agent.
 * SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/agents/compact_sizes.rs (the words),
 * packages/gx-chat-core/src/composer/compact_prompt.rs (the rule behind the sizes below).
 */

import { useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import BottomSheet from '../../components/common/BottomSheet';
import { t } from '../../i18n';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

export function CompactSizesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  const part = (title: string, body: ReactNode) => (
    <View style={styles.part}>
      <Text accessibilityRole="header" style={styles.partTitle}>
        {t(title)}
      </Text>
      {body}
    </View>
  );
  const choice = (name: string, words: string) => (
    <View style={styles.choice}>
      <Text style={styles.choiceName}>{t(name)}</Text>
      <Text style={styles.text}>{words}</Text>
    </View>
  );

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View style={styles.root}>
        <View style={styles.head}>
          <Text accessibilityRole="header" style={styles.title}>
            {t('When Ghostex offers to compact')}
          </Text>
          <Text style={styles.text}>
            {t(
              'After a long break (an hour for Claude, 30 minutes for the other agents) the agent reads the whole chat again. In a big chat, Ghostex first asks if you want to compact it.',
            )}
          </Text>
        </View>
        {part(
          'What you can pick',
          <>
            {choice('Automatic', t('Asks at a size that fits each agent, shown below.'))}
            {choice(
              '200K to 500K',
              t(
                'Asks once a chat reaches that size, for every agent. An agent that compacts by itself earlier seldom gets there.',
              ),
            )}
            {choice('Never', t('Never asks. Your message is just sent.'))}
          </>,
        )}
        {part(
          'How Automatic works',
          <>
            <Text style={styles.text}>
              {t(
                'Every agent compacts a chat by itself when it gets too full. Automatic asks close to that size.',
              )}
            </Text>
            {choice(
              'Claude',
              t('Asks at {size} in a 1M chat, the same size Claude compacts at by itself.').replace('{size}', '367K'),
            )}
            {choice(
              'Codex',
              t('Asks at {size} in a 272K chat, before Codex compacts by itself at {own}.')
                .replace('{size}', '196K')
                .replace('{own}', '245K'),
            )}
            {choice(
              'Other agents',
              t('Asks at 80% of the size each one compacts at by itself, never under 100K or over 500K.'),
            )}
          </>,
        )}
        {part(
          'Why 367K for Claude',
          <>
            <Text style={styles.text}>
              {t(
                "It is Claude Code's own number, not one Ghostex picked. Claude's automatic size is 400K in a 1M chat, and it keeps 33K of that free. Claude has usually compacted by then, so you will seldom be asked.",
              )}
            </Text>
            <Text style={styles.text}>
              {t(
                "If you changed Claude's size with /autocompact, Automatic doesn't know about it. Pick a size here instead.",
              )}
            </Text>
          </>,
        )}
      </View>
    </BottomSheet>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    root: { gap: 20, paddingTop: 2 },
    head: { gap: 6 },
    title: { color: appearance.foreground, fontSize: 16, fontWeight: '600' },
    part: { gap: 8 },
    partTitle: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    text: { color: appearance.muted, fontSize: 13, lineHeight: 19 },
    choice: { gap: 1 },
    choiceName: { color: appearance.foreground, fontSize: 14 },
  });
