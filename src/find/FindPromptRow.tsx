/**
 * One Find result: the matched prompt with its matches highlighted, then the
 * agent, how long ago the session was active, and its title and project, the
 * terminal picker's two-line shape. The star at the end stars the prompt in
 * place; tapping the row opens the prompt screen.
 */

import { memo, useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import { StarGlyph } from '../components/sessions/icons';
import { FindPromptsCopy } from '../copy';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { promptLineSegments } from './findFormat';
import { FIND_STAR_COLOR, type FindStyles } from './findStyles';
import type { FindPromptRow as FindPromptRowData } from './promptSearch';

export type FindPromptRowProps = {
  row: FindPromptRowData;
  timeLabel: string;
  styles: FindStyles;
  /** Unstarred star outline. */
  dimColor: string;
  onOpen: (row: FindPromptRowData) => void;
  onToggleFavorite: (row: FindPromptRowData) => void;
};

function FindPromptRow({ row, timeLabel, styles, dimColor, onOpen, onToggleFavorite }: FindPromptRowProps) {
  const broadcastMode = useBroadcastMode();
  const segments = broadcastMode ? null : promptLineSegments(row.text, row.highlights);
  const rawPrompt = useMemo(() => row.text.replace(/\s+/g, ' ').trim(), [row.text]);
  const maskInputs = useMemo(() => [rawPrompt, row.title, row.projectName], [rawPrompt, row.projectName, row.title]);
  const maskText = useWasmMaskedTexts(maskInputs, { chat: true });
  const maskedPrompt = broadcastMode ? maskText(rawPrompt) : '';
  const shownTitle = maskText(row.title);
  const shownProject = maskText(row.projectName);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.agent}: ${(broadcastMode ? maskedPrompt : row.text).slice(0, 120)}`}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
      onPress={() => onOpen(row)}
    >
      <View style={styles.rowBody}>
        <Text style={styles.rowPrompt} numberOfLines={2}>
          {segments === null
            ? maskedPrompt
            : segments.map((segment, position) =>
                segment.highlighted ? (
                  <Text key={position} style={styles.match}>
                    {segment.text}
                  </Text>
                ) : (
                  segment.text
                ),
              )}
        </Text>
        <View style={styles.rowMeta}>
          <Text style={[styles.rowAgent, row.agentColor ? { color: row.agentColor } : null]}>{row.agent}</Text>
          <Text style={styles.rowDetail} numberOfLines={1}>
            {timeLabel}
            {'  '}
            {shownTitle}
            {shownProject.length > 0 ? ` • ${shownProject}` : ''}
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.favorite ? FindPromptsCopy.unfavorite : FindPromptsCopy.favorite}
        accessibilityState={{ selected: row.favorite }}
        hitSlop={4}
        style={styles.starButton}
        onPress={() => onToggleFavorite(row)}
      >
        <StarGlyph size={18} color={row.favorite ? FIND_STAR_COLOR : dimColor} filled={row.favorite} />
      </Pressable>
    </Pressable>
  );
}

export default memo(FindPromptRow);
