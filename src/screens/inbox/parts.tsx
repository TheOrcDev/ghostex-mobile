/** What the Inbox and its Catch up share: a project's icon, the colours of the counts, and Catch up's own button. */

import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { answeredColor, askColor, tint } from '../../chat/native/cards/askCard';
import { Glyph, type GlyphName } from '../../chat/native/cards/icons';
import { reviewColor } from '../../chat/native/cards/InboxStatuses';
import { CountBadge } from '../../components/common/CountBadge';
import { LetterTile, ProjectIcon } from '../../components/sessions/rows';
import { suggestionColor } from '../../inbox/mark';
import type { InboxRun } from '../../inbox/run';
import { useInventoryStore } from '../../inventory/store';
import { GhostexRadii } from '../../theme/palette';
import type { Appearance } from '../../theme/useAppearance';

export const TILE = 20;

/** The project's own icon as the Sessions list draws it, or its letter. */
export function InboxProjectIcon({
  project,
  title,
}: {
  project: { machineId: string; projectId: string };
  title: string;
}) {
  const icon = useInventoryStore(
    (state) =>
      state.inventoriesByMachineId[project.machineId]?.summary?.projects.find(
        (entry) => entry.projectId === project.projectId,
      )?.icon,
  );
  return icon === undefined ? (
    <LetterTile title={title} size={TILE} />
  ) : (
    <ProjectIcon icon={icon} title={title} size={TILE} />
  );
}

/** Urgent's mark, in a tile like a project's, so its head stands on the same line as theirs. */
export function UrgentTile({ light }: { light: boolean }) {
  const pink = askColor(light);
  return (
    <View style={[styles.tile, { backgroundColor: tint(pink, 0.16) }]}>
      <Glyph name="flame-filled" size={14} color={pink} />
    </View>
  );
}

/** The suggestions' mark, in the same tile. */
export function SuggestionsTile({ light }: { light: boolean }) {
  const color = suggestionColor(light);
  return (
    <View style={[styles.tile, { backgroundColor: tint(color, 0.16) }]}>
      <Glyph name="bulb" size={14} color={color} />
    </View>
  );
}

/** How much a folded project, or Urgent, holds of each: what asks, what waits for a review, what finished. */
export function InboxCounts({
  pings,
  review,
  finished,
  light,
}: {
  pings: number;
  review: number;
  finished: number;
  light: boolean;
}) {
  const counts = [
    [pings, askColor(light)],
    [review, reviewColor(light)],
    [finished, answeredColor(light)],
  ] as const;
  return counts.map(([count, color], index) =>
    count > 0 ? (
      <CountBadge key={index} count={count} light={light} color={color} backgroundColor={tint(color, 0.14)} />
    ) : null,
  );
}

/** The run's words as they may be shown (Broadcast mode). */
export function useRunMask(run: InboxRun): (text: string) => string {
  return useWasmMaskedTexts(
    useMemo(
      () => [
        run.startTitle(),
        run.lastDone?.words ?? '',
        ...run.projects.map((project) => project.name),
        ...run.entries.flatMap(({ item }) => [
          item.title,
          item.from,
          item.detail,
          item.refused,
          item.copies,
          item.why?.text ?? '',
          item.secret?.replied ?? '',
          item.review?.what ?? '',
          ...Object.values(item.allows ?? {}),
          ...[...(item.answers ?? []), ...item.choices].flatMap((answer) => [answer.label, answer.description ?? '']),
        ]),
      ],
      [run],
    ),
  );
}

/** Catch up's buttons: Start, the bar under an item, the end. */
export function RunButton({
  label,
  glyph,
  primary = false,
  disabled = false,
  grow = true,
  appearance,
  onPress,
  testID,
}: {
  label: string;
  glyph?: GlyphName;
  primary?: boolean;
  disabled?: boolean;
  /** Shares its row's width with the buttons beside it. */
  grow?: boolean;
  appearance: Appearance;
  onPress: () => void;
  testID?: string;
}): ReactNode {
  const [rest, pressed] = primary
    ? [appearance.primaryFill, appearance.primaryFillPressed]
    : [appearance.neutralFill, appearance.neutralFillPressed];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={(state) => [
        styles.button,
        grow && styles.grow,
        { backgroundColor: state.pressed ? pressed : rest },
        disabled && styles.disabled,
      ]}
    >
      {glyph !== undefined ? <Glyph name={glyph} size={16} color={appearance.foreground} /> : null}
      <Text
        numberOfLines={1}
        style={[styles.label, { color: appearance.foreground, fontWeight: primary ? '600' : '500' }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { width: TILE, height: TILE, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: GhostexRadii.card,
  },
  // From the width of its words, so four of them keep every word on a narrow phone.
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', paddingHorizontal: 8 },
  disabled: { opacity: 0.45 },
  label: { fontSize: 15, flexShrink: 1 },
});
