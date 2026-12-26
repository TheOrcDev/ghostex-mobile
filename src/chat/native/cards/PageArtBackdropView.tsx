/**
 * The softened theme picture behind a Live page's sheet and behind Catch up, under its tint
 * (`pageArtBackdrop.ts`): what a page in the sheet paints too, so the two read as one surface.
 */

import { Image, Platform, StyleSheet, View } from 'react-native';

import type { PageArtBackdropState } from './pageArtBackdrop';

export function PageArtBackdropView({ art }: { art: PageArtBackdropState }) {
  if (!art.active) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {art.blurred !== null && art.rect !== null ? (
        <Image
          source={{ uri: art.blurred.dataUri }}
          resizeMode="stretch"
          fadeDuration={0}
          style={{
            position: 'absolute',
            left: art.rect.x,
            top: art.rect.y,
            width: art.rect.width,
            height: art.rect.height,
          }}
        />
      ) : art.rawSource !== null ? (
        <Image
          source={art.rawSource}
          resizeMode="cover"
          blurRadius={Platform.OS === 'ios' ? 30 : 25}
          fadeDuration={0}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: art.tint }]} />
    </View>
  );
}
