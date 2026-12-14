import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppearanceHeader } from '../screens/settings/useAppearanceHeader';
import { ScreenArtBackdrop, useHasScreenArtBackdrop } from './ScreenArtBackdrop';
import { useAppearanceIsLight, type Appearance } from './useAppearance';

/**
 * The desktop Settings window's look on a phone screen: the theme's artwork under the theme colour, with the page
 * painting nothing and its cards as faint washes of the ink with a hairline (4.5% white and 8% edges in dark mode,
 * 3.5% black in light mode), as the desktop draws Settings over an artwork (`SettingsPalette::over_artwork`).
 * Without an artwork the screen keeps its plain theme colour and opaque cards.
 *
 * CDXC:DesignSystem 2026-12-14 DECISION: User, of the desktop's flat grey panels next to the Settings window: "it
 * looks much better here ... pls adjust this everywhere", then picked the phone's Remote, Automations and Usage
 * screens on the backdrop page (W461). Those screens take this look.
 * SEE-ALSO: apps/desktop/src/app/helpers/settings_backdrop.rs in the Ghostex repository.
 */
export function settingsGlassAppearance(appearance: Appearance): Appearance {
  const ink = appearance.light ? '0,0,0' : '255,255,255';
  return {
    ...appearance,
    background: 'transparent',
    card: `rgba(${ink},${appearance.light ? 0.035 : 0.045})`,
    cardActive: `rgba(${ink},0.08)`,
    border: `rgba(${ink},0.08)`,
  };
}

/**
 * The screen's header follows the appearance (floating clear over the artwork when one shows). `appearance` is the
 * screen's own colours, `content` the ones its page and cards draw with (`settingsGlassAppearance` over an artwork).
 */
export function useSettingsBackdrop(): { appearance: Appearance; content: Appearance; overArt: boolean } {
  const overArt = useHasScreenArtBackdrop(useAppearanceIsLight());
  const appearance = useAppearanceHeader({ overArt });
  return { appearance, content: overArt ? settingsGlassAppearance(appearance) : appearance, overArt };
}

/** The screen root: the theme colour, the artwork over it, and the content under a header that floats over it. */
export function SettingsBackdropScreen({
  appearance,
  overArt,
  children,
}: {
  appearance: Appearance;
  overArt: boolean;
  children: ReactNode;
}) {
  const headerHeight = useHeaderHeight();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: appearance.background }]} edges={['bottom']}>
      <ScreenArtBackdrop baseColor={appearance.background} area="sidebar" lightOverride={appearance.light} />
      <View style={[styles.container, overArt ? { paddingTop: headerHeight } : null]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: 'hidden' },
});
