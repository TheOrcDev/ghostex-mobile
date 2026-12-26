/**
 * The card on top of Sessions while a newer app must be installed from the store (CDXC:Updates 2026-12-06 in
 * src/updates/storeUpdateCard.ts): what the newer version is, why it matters, one button to the store (or the
 * GitHub APK's download), and × to close it until the next version.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';

import ErrorBoundary from '../../components/common/ErrorBoundary';
import { XGlyph } from '../../components/sessions/icons';
import { useAppUpdateStore } from '../../updates/appUpdateStore';
import { InstallSourceCopy, StoreButtonCopy, type InstallSource } from '../../updates/installSource';
import { dismissStoreUpdateCard, useStoreUpdateCard } from '../../updates/storeUpdateCard';
import { takeUpdateAction } from '../../updates/updateNotice';
import { primaryButtonFills } from '../../theme/palette';
import { isLightBackground, type SidebarAppearance } from '../../theme/sidebarAppearance';
import { useAppearance } from '../../theme/useAppearance';

export const StoreUpdateCardCopy = {
  title: 'Update the Ghostex app',
  body: (version: string, source: InstallSource) => {
    // TestFlight's last build is 11.8.0: its next app is the App Store's, as for an iPhone that can't tell.
    const place = InstallSourceCopy[source === 'testflight' || source === 'iphone' ? 'appStore' : source];
    return `Ghostex ${version} is on ${place}. This version can't get new fixes until you install it.`;
  },
  install: 'Download and install',
  downloading: (percent: number) => `Downloading ${percent}%`,
  dismiss: 'Not now',
} as const;

function Card({ appearance }: { appearance: SidebarAppearance }) {
  const { panel } = useAppearance();
  const action = useStoreUpdateCard();
  const storeError = useAppUpdateStore((state) => state.storeError);
  if (action === null) return null;
  const { source, version, downloadPercent } = action;
  const downloading = downloadPercent !== null;
  const buttonLabel =
    source === 'github' || source === 'development'
      ? downloading
        ? StoreUpdateCardCopy.downloading(downloadPercent)
        : StoreUpdateCardCopy.install
      : StoreButtonCopy[source];
  const fills = primaryButtonFills(isLightBackground(appearance.background));
  return (
    <View style={[styles.card, { backgroundColor: panel, borderColor: 'transparent' }]}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text style={[styles.title, { color: appearance.foreground }]}>{StoreUpdateCardCopy.title}</Text>
          <Text style={[styles.detail, { color: appearance.muted }]}>{StoreUpdateCardCopy.body(version, source)}</Text>
          {storeError !== null ? <Text style={[styles.detail, { color: appearance.muted }]}>{storeError}</Text> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={StoreUpdateCardCopy.dismiss}
          hitSlop={10}
          onPress={() => dismissStoreUpdateCard(version)}
        >
          <XGlyph size={14} color={appearance.muted} />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={downloading}
        onPress={() => takeUpdateAction(action)}
        style={({ pressed }) => [styles.button, { backgroundColor: pressed ? fills.pressed : fills.rest }]}
      >
        <Text style={[styles.buttonText, { color: appearance.foreground }]}>{buttonLabel}</Text>
      </Pressable>
    </View>
  );
}

/** Nothing shows when the update state cannot be read (expo-updates can throw while starting). */
export default function StoreUpdateCard({ appearance }: { appearance: SidebarAppearance }) {
  return (
    <ErrorBoundary name="sessions:store-update-card" renderFallback={() => null}>
      <Card appearance={appearance} />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 8,
    marginHorizontal: 16,
    padding: 14,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  headText: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '500' },
  detail: { fontSize: 13, lineHeight: 18 },
  button: { borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  buttonText: { fontSize: 15, fontWeight: '500' },
});
