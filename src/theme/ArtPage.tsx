/**
 * Every page drawn over the theme's artwork, as the Sessions list, the Inbox and the chat are: the navigator wraps each
 * page once (`screenLayout` in App.tsx), its header floats see-through over the artwork, and what the page holds starts
 * below the header as before. Pages use `appearance.page` for their own background and `appearance.panel` for their cards.
 */
import { useHeaderHeight } from '@react-navigation/elements';
import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { useIsArtPage } from './artPages';
import { ScreenArtBackdrop } from './ScreenArtBackdrop';
import { useAppearance } from './useAppearance';

export function ArtPage({ route, children }: { route: string; children: ReactElement }) {
  const appearance = useAppearance();
  const art = useIsArtPage(route);
  const headerHeight = useHeaderHeight();
  // The same tree with and without an artwork, so switching one never starts the page over.
  return (
    <View style={styles.fill}>
      {art ? <ScreenArtBackdrop baseColor={appearance.background} area="sidebar" /> : null}
      <View style={[styles.fill, art ? { paddingTop: headerHeight } : null]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
