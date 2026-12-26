/**
 * One Machines card (`.mach` in docs/2026-09-03/mobile-setup/mobile-07-machines.html):
 * the computer's icon with its letters (a cloud while it is unknown), name + status badge (the only place its state is coloured), the one-line
 * "how / what's wrong" detail, and a chevron. Tap opens the computer's page; a left
 * swipe shrinks the card to reveal Remove at its right edge while the icon, name and
 * badge stay put (SwipeRevealRow). Tapping an open card closes it instead.
 */

import { readableSecondaryText } from '../../theme/sidebarAppearance';
import { useMemo, useRef, useState } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ComputerIconGlyph } from '../../components/sessions/ComputerIconGlyph';
import { ChevronRightGlyph, CloudGlyph, DownloadGlyph, TrashGlyph } from '../../components/sessions/icons';
import { MachinesCopy } from '../../copy/machines';
import type { AppUpdateView } from '../../machines/appUpdate';
import { useComputerTabIcon } from '../../machines/computerIcons';
import { GhostexUiScale, GhostexRadii, GhostexStrokeWidth, SetupPalette } from '../../theme/palette';
import { MACHINE_STATUS_BADGE_LABEL, MACHINE_STATUS_COLOR, type MachineCardStatus } from './machineCardModel';
import SwipeRevealRow, { SWIPE_REVEAL_WIDTH, type SwipeRevealRowMethods } from './SwipeRevealRow';
import { ComputerNameText } from '../../broadcast/ComputerName';

function StatusBadge({ status }: { status: MachineCardStatus }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const color = MACHINE_STATUS_COLOR[status];
  const labelColor = readableSecondaryText(color, appearance.foreground, [appearance.card, appearance.cardActive]);
  const tinted = status === 'connected' || status === 'failed';
  return (
    <View style={[styles.badge, tinted ? { borderColor: `${color}4d` } : null]}>
      <View style={[styles.badgeDot, { backgroundColor: color }]} />
      <Text numberOfLines={1} style={[styles.badgeLabel, tinted ? { color: labelColor } : null]}>
        {MACHINE_STATUS_BADGE_LABEL[status]}
      </Text>
    </View>
  );
}

const UPDATE_TONE_COLOR: Record<AppUpdateView['tone'], string> = {
  muted: SetupPalette.DIM,
  warning: SetupPalette.WARN,
  success: SetupPalette.OK,
};

/** The card's Ghostex line, and its Update button while an update is available (`tile_update_line`, `tile_update_button`). */
export type MachineCardUpdate = {
  line: string;
  view: AppUpdateView;
  onUpdate: () => void;
};

/** Optional action button shown inside a connected computer's card (`Open screen` / `Set up screen`). */
export type MachineCardScreenAction = {
  label: string;
  primary: boolean;
  hint?: string | null;
  onPress: () => void;
};

export default function MachineCard({
  machineId,
  title,
  detail,
  status,
  use,
  update,
  note,
  screenAction,
  onPress,
  onRemove,
}: {
  /** The saved computer the card is for, so its own name stays readable (src/broadcast/ComputerName.tsx). */
  machineId: string;
  title: string;
  detail: string;
  status: MachineCardStatus;
  /** Whether it is free for agents or in use, in its own words (machines/computerUse.ts). */
  use?: string | null;
  update?: MachineCardUpdate | null;
  /** A one-time line about this computer (older entries hidden or merged), in the detail style. */
  note?: string | null;
  screenAction?: MachineCardScreenAction | null;
  onPress: () => void;
  onRemove: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const look = useComputerTabIcon(machineId);
  const installLabel =
    update?.view.updateAvailable === true ? (update.view.action?.label ?? MachinesCopy.update) : null;
  const row = useRef<SwipeRevealRowMethods>(null);
  const [open, setOpen] = useState(false);
  const closeThen = (action: () => void) => (): void => {
    row.current?.close();
    action();
  };
  return (
    <SwipeRevealRow
      ref={row}
      style={styles.row}
      onOpenChange={setOpen}
      actions={
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={MachinesCopy.swipe.remove}
            onPress={closeThen(onRemove)}
            style={[styles.action, styles.actionRemove]}
          >
            <TrashGlyph size={16} color="#ffffff" />
            <Text style={[styles.actionLabel, styles.actionRemoveLabel]}>{MachinesCopy.swipe.remove}</Text>
          </Pressable>
      }
    >
      <View style={styles.card}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[title, MACHINE_STATUS_BADGE_LABEL[status], use].filter(Boolean).join(', ')}
          onPress={open ? () => row.current?.close() : onPress}
          style={({ pressed }) => [styles.cardHeader, pressed ? styles.cardPressed : null]}
        >
          <View style={styles.iconTile}>
            {look === undefined ? (
              <CloudGlyph size={20} color={appearance.muted} />
            ) : (
              <ComputerIconGlyph look={look} size={20} color={appearance.muted} />
            )}
          </View>
          <View style={styles.text}>
            <View style={styles.titleRow}>
              <ComputerNameText machineId={machineId} numberOfLines={1} style={styles.title}>
                {title}
              </ComputerNameText>
              <StatusBadge status={status} />
            </View>
            <Text numberOfLines={1} style={styles.detail}>
              {detail}
            </Text>
            {use != null ? (
              <Text numberOfLines={1} style={styles.detail}>
                {use}
              </Text>
            ) : null}
            {update != null ? (
              <Text numberOfLines={1} style={[styles.detail, { color: readableSecondaryText(UPDATE_TONE_COLOR[update.view.tone], appearance.foreground, [appearance.background, appearance.card, appearance.cardActive]) }]}>
                {update.line}
              </Text>
            ) : null}
            {note != null ? (
              <Text numberOfLines={2} style={styles.detail}>
                {note}
              </Text>
            ) : null}
          </View>
          {update?.view.busy === true ? <ActivityIndicator size="small" color={appearance.muted} /> : null}
          {installLabel !== null && update?.view.busy !== true ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={installLabel}
              disabled={update?.view.action?.enabled === false}
              onPress={update?.onUpdate}
              hitSlop={6}
              style={({ pressed }) => [styles.updateButton, pressed ? styles.updateButtonPressed : null]}
            >
              <DownloadGlyph size={14} color={appearance.foreground} />
              <Text style={styles.updateLabel}>{MachinesCopy.update}</Text>
            </Pressable>
          ) : null}
          <ChevronRightGlyph size={16} color={appearance.muted} />
        </Pressable>
        {screenAction != null ? (
          <View style={styles.screenActionWrap}>
            <Pressable
              testID={screenAction.primary ? 'machine-card-open-screen' : 'machine-card-setup-screen'}
              accessibilityRole="button"
              accessibilityLabel={`${screenAction.label}, ${title}`}
              accessibilityHint={screenAction.hint ?? undefined}
              onPress={open ? () => row.current?.close() : screenAction.onPress}
              style={({ pressed }) => [
                styles.screenButton,
                screenAction.primary
                  ? { backgroundColor: appearance.foreground, opacity: pressed ? 0.85 : 1 }
                  : {
                      backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill,
                    },
              ]}
            >
              <Text
                style={[
                  styles.screenButtonLabel,
                  { color: screenAction.primary ? appearance.card : appearance.foreground },
                ]}
              >
                {screenAction.label}
              </Text>
            </Pressable>
            {screenAction.hint != null && screenAction.hint.length > 0 ? (
              <Text testID="machine-card-screen-hint" style={styles.screenHint}>
                {screenAction.hint}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </SwipeRevealRow>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  row: {
    borderRadius: GhostexRadii.section,
  },
  card: {
    backgroundColor: appearance.panel,
    borderWidth: GhostexStrokeWidth,
    borderColor: 'transparent',
    borderRadius: GhostexUiScale.chat,
    overflow: 'hidden',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  cardPressed: {
    backgroundColor: appearance.cardActive,
  },
  screenActionWrap: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  screenButton: {
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  screenButtonLabel: {
    fontSize: 15.5,
    fontWeight: '600',
  },
  screenHint: {
    marginTop: 6,
    color: appearance.muted,
    fontSize: 12.5,
    lineHeight: 17,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: appearance.cardActive,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  /**
   * Keeps the name readable when the row is swiped open: the name shrinks to its minimum and the badge
   * past it is clipped by the row.
   *
   * CDXC:Mobile 2026-10-26 WHY: the badge must not shrink too. With both the name and the badge
   * shrinkable, Yoga gave them widths in the millions once the swiped-open row was narrower than
   * their minimums, so the name was laid out at full length and painted across the Edit button.
   */
  title: {
    flexShrink: 1,
    minWidth: 72,
    color: appearance.foreground,
    fontSize: 15,
    fontWeight: '600',
  },
  detail: {
    marginTop: 2,
    color: appearance.muted,
    fontSize: 12.5,
  },
  updateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: GhostexRadii.control,
    backgroundColor: appearance.neutralFill,
  },
  updateButtonPressed: {
    backgroundColor: appearance.cardActive,
  },
  updateLabel: {
    color: appearance.foreground,
    fontSize: 12.5,
    fontWeight: '600',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: GhostexRadii.pill,
    backgroundColor: appearance.cardActive,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    flexShrink: 0,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeLabel: {
    color: appearance.muted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  action: {
    width: SWIPE_REVEAL_WIDTH / 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  actionRemove: {
    backgroundColor: appearance.dangerFill,
  },
  actionLabel: {
    color: appearance.foreground,
    fontSize: 12,
    fontWeight: '600',
  },
  actionRemoveLabel: {
    color: appearance.foreground,
  },
});
