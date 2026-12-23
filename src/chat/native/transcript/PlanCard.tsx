/**
 * The plan Claude proposed, kept in the conversation as a one-line card that opens to the whole plan
 * (desktop `native_chat/plan_card.rs`; the user's decision is in gx-chat-core
 * `transcript/plan_card.rs`): the plan icon in the tile, "Plan: <title>", Copy and Save to Markdown
 * at its right end and a chevron. Tapping the line opens the plan under the card's hairline.
 */

import * as Clipboard from 'expo-clipboard';
import { Pressable, Text, View } from 'react-native';

import type { Json } from '../../rust/document';
import { Glyph } from '../cards/icons';
import { useNativeChatUi, useTranscriptEnv } from './context';
import { FoldChevron } from './foldChevron';
import { arr, obj, str, type JsonRecord } from './json';
import { Markdown } from './markdown/Markdown';
import { rememberSaveMarkdown } from './saveMarkdownStore';
import {
  SINGLE_LINE_CARD,
  SINGLE_LINE_HEADER_HEIGHT,
  SINGLE_LINE_TITLE,
  SingleLineTileBox,
  TITLE_ROW_GAP,
  singleLinePressed,
  singleLineShell,
  SingleLineOpenBody,
} from './singleLineCard';
import { useDisclosure } from './state';
import { steadyHold } from './steadyHold';
import { openTranscriptMenu } from './transcriptMenuStore';
import { chatTextSheet } from './chatText';

/** Every plan card in `plans`, stacked. */
export function PlanCards({ plans }: { plans: Json | undefined }) {
  const cards = arr(plans)
    .map((plan) => obj(plan))
    .filter((plan): plan is JsonRecord => plan !== null);
  if (cards.length === 0) return null;
  return (
    <View style={styles.stack}>
      {cards.map((plan) => (
        <PlanCard key={str(plan, 'id')} plan={plan} />
      ))}
    </View>
  );
}

function PlanCard({ plan }: { plan: JsonRecord }) {
  const { theme, dispatch } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const id = str(plan, 'id');
  const [open, toggle] = useDisclosure(disclosures, `plan-card:${id}`);
  const label = str(plan, 'label');
  const text = str(plan, 'text');
  const realText = str(plan, 'realText') || text;
  const save = () => {
    rememberSaveMarkdown(realText);
    dispatch({ type: 'markdownSaveOpen', markdown: realText });
  };
  return (
    <View style={singleLineShell(theme)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={toggle}
        {...(realText.length > 0
          ? steadyHold(() => openTranscriptMenu({ selection: realText, drawnSelection: text }))
          : {})}
        style={({ pressed }) => [styles.header, pressed && singleLinePressed(theme)]}
      >
        <SingleLineTileBox>
          <Glyph
            name="list-check"
            size={SINGLE_LINE_CARD.tile.glyphSize}
            color={theme.ink(SINGLE_LINE_CARD.tile.glyphAlpha)}
          />
        </SingleLineTileBox>
        <Text style={[SINGLE_LINE_TITLE, styles.title, { color: theme.foreground }]} numberOfLines={1}>
          {label}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy"
          hitSlop={6}
          onPress={() => void Clipboard.setStringAsync(realText)}
          style={({ pressed }) => [styles.action, pressed && { backgroundColor: theme.pressed }]}
        >
          <Glyph name="copy" size={14} color={theme.muted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save to Markdown"
          hitSlop={6}
          onPress={save}
          style={({ pressed }) => [styles.action, pressed && { backgroundColor: theme.pressed }]}
        >
          <Glyph name="device-floppy" size={14} color={theme.muted} />
        </Pressable>
        <FoldChevron open={open} size={12} color={theme.muted} />
      </Pressable>
      {open ? (
        <SingleLineOpenBody foldKey={`plan-card:${id}`} onClose={toggle} style={styles.body}>
          <Markdown
            text={str(plan, 'markdown')}
            realText={str(plan, 'realMarkdown') || undefined}
            references={plan.references}
            color={theme.prose}
          />
        </SingleLineOpenBody>
      ) : null}
    </View>
  );
}

const styles = chatTextSheet({
  stack: { gap: 8 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: TITLE_ROW_GAP,
    paddingHorizontal: SINGLE_LINE_CARD.paddingX,
    height: SINGLE_LINE_HEADER_HEIGHT,
  },
  title: { flex: 1, minWidth: 0 },
  action: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10 },
});
