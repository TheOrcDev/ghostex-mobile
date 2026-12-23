/**
 * The Sessions screen's Update button: a small accent pill in the top bar, shown only while there is an
 * update to take. A downloaded over-the-air update restarts into it; a newer app downloads and opens
 * the installer (GitHub APK) or opens its store page (Google Play, TestFlight, App Store). While the
 * APK downloads, the pill shows the percent.
 *
 * CDXC:Updates 2026-11-12 DECISION: the user: "on the home screen, in the menu, you are showing me
 * there's an update, but there is nothing that indicates that there's an update at the top of the app.
 * I think we just need a download button there. [...] We need to show this update button even when
 * there is an OTA, so I click it to reload the app. Let's not show 'Settings: Update available.' in the
 * menu." The menu no longer carries the notice; this button is the one place on the screen.
 * Since 2026-12-06 it steps aside while the Update the Ghostex app card offers the same newer app
 * (CDXC:Updates 2026-12-06 in src/updates/storeUpdateCard.ts) and returns once that card is closed.
 * SEE-ALSO: src/updates/updateNotice.ts, src/screens/settings/UpdatesPage.tsx.
 */

import { useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, type ViewInstance } from 'react-native';

import ErrorBoundary from '../../components/common/ErrorBoundary';
import { useReportedWidth } from '../../components/common/verticalBar/VerticalBarArea';
import { DownloadGlyph, LoaderGlyph, RefreshGlyph } from '../../components/sessions/icons';
import type { Appearance } from '../../theme/useAppearance';
import { useAppearance } from '../../theme/useAppearance';
import { useStoreUpdateCard } from '../../updates/storeUpdateCard';
import { takeUpdateAction, updateActionLabel, useUpdateAction, type UpdateAction } from '../../updates/updateNotice';

export const UpdateButtonCopy = { label: 'Update' } as const;

/** The pill's glyph, for the side bar's entry too. */
export function UpdateActionGlyph({ action, size, color }: { action: UpdateAction; size: number; color: string }) {
  if (action.kind === 'restart') return <RefreshGlyph size={size} color={color} />;
  if (action.downloadPercent !== null) return <LoaderGlyph size={size} color={color} />;
  return <DownloadGlyph size={size} color={color} />;
}

/** Told the room the button takes in its row, 0 while it does not show. */
type UpdateButtonProps = { onWidth?: (width: number) => void };

function UpdatePill({ onWidth }: UpdateButtonProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const action = useUpdateAction();
  // The Update the Ghostex app card shows the same action while it is up (src/updates/storeUpdateCard.ts).
  const cardShown = useStoreUpdateCard() !== null;
  // Routine over-the-air updates apply quietly on a break or next launch without showing the
  // header pill (Q2154 `return-after-break`); urgent OTAs (`--urgent`) and native store/APK
  // updates still surface the pill right away.
  const shown = action !== null && !cardShown && (action.kind !== 'restart' || action.urgent);
  const pillRef = useRef<ViewInstance | null>(null);
  const onLayout = useReportedWidth(pillRef, shown, 2 * PILL_MARGIN, onWidth);
  if (!shown) return null;
  const downloading = action.kind === 'newApp' && action.downloadPercent !== null;
  return (
    <Pressable
      ref={pillRef}
      onLayout={onLayout}
      accessibilityRole="button"
      accessibilityLabel={updateActionLabel(action)}
      disabled={downloading}
      hitSlop={8}
      style={({ pressed }) => [styles.pill, pressed ? styles.pressed : null]}
      onPress={() => takeUpdateAction(action)}
    >
      <UpdateActionGlyph action={action} size={15} color={appearance.foreground} />
      <Text style={styles.label} numberOfLines={1}>
        {downloading ? `${action.downloadPercent}%` : UpdateButtonCopy.label}
      </Text>
    </Pressable>
  );
}

/** Nothing shows when the update state cannot be read (expo-updates can throw while starting). */
export function UpdateButton({ onWidth }: UpdateButtonProps) {
  return (
    <ErrorBoundary name="sessions:update-button" renderFallback={() => null}>
      <UpdatePill onWidth={onWidth} />
    </ErrorBoundary>
  );
}

const PILL_MARGIN = 4;

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 30,
      paddingHorizontal: 10,
      marginHorizontal: PILL_MARGIN,
      borderRadius: 15,
      backgroundColor: appearance.primaryFill,
    },
    pressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    label: {
      color: appearance.foreground,
      fontSize: 13,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
  });
