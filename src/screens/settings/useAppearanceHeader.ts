import { useLayoutEffect } from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../../navigation/types';
import { useIsArtPage } from '../../theme/artPages';
import { useStatusBarStyle } from '../../theme/statusBar';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

/**
 * Paints the calling screen's navigation header, scene and status bar ink with the current
 * appearance and repaints them whenever the colours change. The layout effect applies the colors
 * before the pushed screen is first drawn.
 *
 * With `overArt` the screen paints the theme's artwork itself (`ScreenArtBackdrop` from its top edge), so the header
 * turns transparent and floats over it, as the Sessions screen's title row does, instead of a solid band across the
 * artwork; the screen then keeps its content below the header (`useHeaderHeight`). A page the navigator draws the artwork behind (`ArtPage.tsx`) needs neither.
 */
export function useAppearanceHeader({ overArt: ownArt = false }: { overArt?: boolean } = {}): Appearance {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const appearance = useAppearance();
  const artPage = useIsArtPage(useRoute().name);
  const overArt = ownArt || artPage;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerStyle: { backgroundColor: overArt ? 'transparent' : appearance.background },
      headerTransparent: overArt,
      // Undefined keeps the navigator's own default for screens without artwork.
      headerShadowVisible: overArt ? false : undefined,
      headerTintColor: appearance.foreground,
      contentStyle: { backgroundColor: appearance.background },
    });
  }, [navigation, appearance, overArt]);
  useStatusBarStyle(appearance.light);
  return appearance;
}
