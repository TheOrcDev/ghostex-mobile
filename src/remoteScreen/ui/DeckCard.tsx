/**
 * Deck card, grouped section list, list rows, section labels, and segmented strip shared across
 * Remote screen viewer surfaces.
 */

import { Children, Fragment, useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { GhostexStrokeWidth } from '../../theme/palette';
import type { Appearance } from '../../theme/useAppearance';
import { RemoteScreenIcon, type RemoteScreenIconName } from './icons';
import { REMOTE_SCREEN_COLORS, REMOTE_SCREEN_LAYOUT, useRemoteScreenAppearance, viewerFg55, viewerFg74 } from './theme';

export type DeckCardProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: ViewProps['pointerEvents'];
  testID?: string;
};

/** Rounded-22 lower-half card (`appearance.card`, 1 pt `appearance.border`). */
export function DeckCard({ children, style, pointerEvents, testID }: DeckCardProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View testID={testID} pointerEvents={pointerEvents} style={[styles.deckCard, style]}>
      {children}
    </View>
  );
}

/** Uppercase section label used inside sheets (`12/16`, semibold, 55% foreground). */
export function SectionLabel({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <Text style={[styles.sectionLabel, style]} maxFontSizeMultiplier={1.4}>
      {children}
    </Text>
  );
}

/** Grouped list container with rounded 14 pt corners and hairline dividers between rows. */
export function SectionList({
  children,
  flush = false,
  style,
}: {
  children: ReactNode;
  /** Flush dividers start 14 pt from the left (text-only rows); default 46 pt aligns past icons. */
  flush?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const items = Children.toArray(children);
  return (
    <View style={[styles.list, style]}>
      {items.map((child, index) => (
        <Fragment key={index}>
          {index > 0 ? <View style={[styles.divider, flush ? styles.dividerFlush : styles.dividerInset]} /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}

export type ListRowProps = {
  icon?: RemoteScreenIconName;
  iconNode?: ReactNode;
  iconSize?: number;
  iconColor?: string;
  iconStrokeWidth?: number;
  /** Fixed icon column width (e.g. 30 pt in the Gesture guide so rows align evenly). */
  iconSlotWidth?: number;
  title: string;
  detail?: string;
  value?: string;
  valueColor?: string;
  right?: ReactNode;
  chevron?: boolean;
  compact?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
};

export function ListRow({
  icon,
  iconNode,
  iconSize = 20,
  iconColor,
  iconStrokeWidth = 1.9,
  iconSlotWidth,
  title,
  detail,
  value,
  valueColor,
  right,
  chevron = false,
  compact = false,
  disabled = false,
  destructive = false,
  onPress,
  accessibilityLabel,
  testID,
}: ListRowProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg55 = viewerFg55(appearance);

  const leading =
    iconNode !== undefined ? (
      <View style={iconSlotWidth !== undefined ? [styles.iconSlot, { width: iconSlotWidth }] : undefined}>
        {iconNode}
      </View>
    ) : icon !== undefined ? (
      <View style={iconSlotWidth !== undefined ? [styles.iconSlot, { width: iconSlotWidth }] : undefined}>
        <RemoteScreenIcon
          name={icon}
          size={iconSize}
          color={iconColor ?? (destructive ? REMOTE_SCREEN_COLORS.danger : appearance.foreground)}
          strokeWidth={iconStrokeWidth}
        />
      </View>
    ) : null;

  const content = (
    <>
      {leading}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, destructive && { color: REMOTE_SCREEN_COLORS.danger }]} numberOfLines={2}>
          {title}
        </Text>
        {detail !== undefined && detail.length > 0 ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {value !== undefined && value.length > 0 ? (
        <Text style={[styles.rowValue, valueColor !== undefined ? { color: valueColor } : null]}>{value}</Text>
      ) : null}
      {right}
      {chevron ? <RemoteScreenIcon name="chevron-right" size={16} color={fg55} strokeWidth={2.2} /> : null}
    </>
  );

  if (onPress !== undefined) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={
          accessibilityLabel ??
          [title, detail, value].filter((part) => part !== undefined && part.length > 0).join(', ')
        }
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.row,
          compact && styles.rowCompact,
          pressed && styles.rowPressed,
          disabled && styles.rowDisabled,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View testID={testID} style={[styles.row, compact && styles.rowCompact, disabled && styles.rowDisabled]}>
      {content}
    </View>
  );
}

export type SegmentedOption<K extends string> = {
  key: K;
  label: string;
  icon?: (color: string) => ReactNode;
};

/** Equal-width dark segmented control (36 pt high, radius 10) used in Guide, Clipboard and Settings. */
export function SegmentedControl<K extends string>({
  options,
  selected,
  onSelect,
  accessibilityLabel,
  style,
}: {
  options: readonly SegmentedOption<K>[];
  selected: K;
  onSelect: (key: K) => void;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg74 = viewerFg74(appearance);

  return (
    <View accessibilityRole="tablist" accessibilityLabel={accessibilityLabel} style={[styles.segTrack, style]}>
      {options.map((option) => {
        const active = option.key === selected;
        const ink = active ? appearance.foreground : fg74;
        return (
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={() => onSelect(option.key)}
            style={({ pressed }) => [
              styles.segItem,
              active && styles.segItemActive,
              pressed && !active && styles.segItemPressed,
            ]}
          >
            {option.icon !== undefined ? option.icon(ink) : null}
            <Text
              style={[styles.segLabel, { color: ink }, active && styles.segLabelActive]}
              numberOfLines={1}
              maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    deckCard: {
      borderRadius: REMOTE_SCREEN_LAYOUT.deckRadius,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      overflow: 'hidden',
    },
    sectionLabel: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
      letterSpacing: 0.3,
      color: fg55,
      textTransform: 'uppercase',
      marginTop: 14,
      marginBottom: 7,
      marginHorizontal: 2,
    },
    list: {
      borderRadius: 14,
      backgroundColor: REMOTE_SCREEN_COLORS.listFill,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      overflow: 'hidden',
      marginBottom: 10,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: appearance.border,
    },
    dividerInset: {
      marginLeft: 46,
    },
    dividerFlush: {
      marginLeft: 14,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 50,
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    rowCompact: {
      minHeight: 44,
    },
    rowPressed: {
      backgroundColor: appearance.neutralFill,
    },
    rowDisabled: {
      opacity: 0.4,
    },
    iconSlot: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
      minWidth: 0,
    },
    rowTitle: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '500',
    },
    rowDetail: {
      color: fg74,
      fontSize: 12.5,
      lineHeight: 16,
      fontWeight: '400',
      marginTop: 1,
    },
    rowValue: {
      color: fg74,
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '400',
    },
    segTrack: {
      flexDirection: 'row',
      minHeight: 36,
      borderRadius: 10,
      padding: 3,
      gap: 3,
      backgroundColor: REMOTE_SCREEN_COLORS.segmentTrack,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    segItem: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 30,
      borderRadius: 7,
      paddingHorizontal: 8,
    },
    segItemActive: {
      backgroundColor: REMOTE_SCREEN_COLORS.segmentActive,
    },
    segItemPressed: {
      backgroundColor: 'rgba(255,255,255,0.08)',
    },
    segLabel: {
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '500',
    },
    segLabelActive: {
      fontWeight: '600',
    },
  });
};
