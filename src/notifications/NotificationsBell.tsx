/**
 * The bell on the Sessions screen (its entry from the list): opens the Notifications list and carries the number of
 * unread notifications in it as a figure, not as a colour alone, as the desktop's bell does: every online computer's
 * unread rows, an open approval counted as unread (`useFeedPanel`, the list's own rows, so the two never count
 * differently). An offline computer's rows leave the number until it is back, as they leave the list.
 */

import { useMemo } from 'react';
import { useAppearance } from '../theme/useAppearance';
import { StyleSheet, Text, View } from 'react-native';

import { NotificationsCopy } from '../copy';

import { BellGlyph } from './icons';
import { useFeedPanel } from './useFeedPanel';
import { GhostexUiScale } from '../theme/palette';

export type BellCount = { count: number; lastKnown: boolean };

/** The unseen unread notifications across every online computer. */
export function useNeedsYouCount(): BellCount {
  const count = useFeedPanel().unseenCount;
  return useMemo(() => ({ count, lastKnown: false }), [count]);
}

export function bellLabel({ count, lastKnown }: BellCount): string {
  if (count === 0) return NotificationsCopy.bell;
  return lastKnown ? NotificationsCopy.bellLastKnown(count) : NotificationsCopy.feed.unreadBell(count);
}

/** The count bubble over a header icon's top right: the bell's, and a sidebar extension's mode button's. */
export function HeaderCountBubble({ label, fill, ink }: { label: string; fill: string; ink: string }) {
  return (
    <View style={[styles.badge, { backgroundColor: fill }]}>
      <Text style={[styles.badgeText, { color: ink }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** The bell glyph with its count badge; the label is the caller's (`bellLabel`). */
export function BellWithCount({ size, color, count }: { size: number; color: string; count: BellCount }) {
  const appearance = useAppearance();
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <BellGlyph size={size} color={color} />
      {count.count > 0 ? (
        <HeaderCountBubble
          label={`${count.count > 99 ? '99+' : String(count.count)}${count.lastKnown ? '?' : ''}`}
          fill={appearance.danger}
          ink={appearance.accentForeground}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -7,
    right: -9,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: GhostexUiScale.textBellCount, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
