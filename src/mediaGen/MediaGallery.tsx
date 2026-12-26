/**
 * Media Gen's gallery: two or more columns of everything made, newest first, with what is being made now in front. A
 * tile asks for its small picture only once it is on the screen (`onNeedThumb`).
 */

import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { Masked } from '../broadcast/Masked';
import { Glyph } from '../chat/native/cards/icons';
import { MediaGenCopy } from '../copy/mediaGen';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { MediaGenerationItem, MediaKind } from './api';

/** Asked for and not answered yet: the first tile, with a spinner. */
export type MediaInTheMaking = { kind: MediaKind; prompt: string };

type Tile = { key: string; item: MediaGenerationItem } | { key: string; making: MediaInTheMaking } | { key: string };

const GAP = 10;
const NARROWEST_TILE = 168;

export function mediaKindName(kind: MediaKind): string {
  switch (kind) {
    case 'image':
      return MediaGenCopy.kindPicture;
    case 'edit':
      return MediaGenCopy.kindEdited;
    case 'video':
      return MediaGenCopy.kindVideo;
  }
}

/** Only pictures have a small one to show; a video's tile is its icon. */
export function mediaHasPicture(item: MediaGenerationItem): boolean {
  return item.status === 'completed' && item.kind !== 'video';
}

export default function MediaGallery({
  items,
  making,
  thumbs,
  loading,
  header,
  empty,
  onNeedThumb,
  onOpen,
  onRefresh,
}: {
  items: readonly MediaGenerationItem[];
  making: MediaInTheMaking | null;
  thumbs: Readonly<Record<string, string>>;
  loading: boolean;
  /** Notices over the tiles, scrolling with them. */
  header: ReactElement | null;
  /** Shown in place of the tiles while there are none. */
  empty: ReactElement | null;
  onNeedThumb: (item: MediaGenerationItem) => void;
  onOpen: (item: MediaGenerationItem) => void;
  onRefresh: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [width, setWidth] = useState(0);
  const columns = Math.max(2, Math.floor((width - 32 + GAP) / (NARROWEST_TILE + GAP)));
  const tiles = useMemo(() => {
    const list: Tile[] = items.map((item) => ({ key: item.id, item }));
    if (making !== null) list.unshift({ key: 'making', making });
    // Empty places keep the last row's tiles as wide as the others.
    while (list.length % columns !== 0) list.push({ key: `space-${list.length % columns}` });
    return list;
  }, [items, making, columns]);
  return (
    <FlatList
      // FlatList cannot change its number of columns once drawn.
      key={columns}
      style={styles.list}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      data={tiles}
      numColumns={columns}
      keyExtractor={(tile) => tile.key}
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={8}
      windowSize={5}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={appearance.muted} />}
      {...(header === null ? {} : { ListHeaderComponent: header })}
      {...(empty === null ? {} : { ListEmptyComponent: empty })}
      renderItem={({ item: tile }) => {
        if ('item' in tile)
          return (
            <MediaTile
              styles={styles}
              appearance={appearance}
              item={tile.item}
              uri={thumbs[tile.item.id]}
              onNeedThumb={onNeedThumb}
              onOpen={onOpen}
            />
          );
        if ('making' in tile)
          return (
            <View style={styles.tile} accessibilityLiveRegion="polite">
              <View style={styles.media}>
                <ActivityIndicator color={appearance.muted} />
              </View>
              <View style={styles.words}>
                <Text style={styles.prompt} numberOfLines={2}>
                  <Masked text={tile.making.prompt} />
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {MediaGenCopy.making}
                </Text>
              </View>
            </View>
          );
        return <View style={styles.space} />;
      }}
    />
  );
}

function MediaTile({
  styles,
  appearance,
  item,
  uri,
  onNeedThumb,
  onOpen,
}: {
  styles: ReturnType<typeof createStyles>;
  appearance: Appearance;
  item: MediaGenerationItem;
  uri: string | undefined;
  onNeedThumb: (item: MediaGenerationItem) => void;
  onOpen: (item: MediaGenerationItem) => void;
}) {
  const wanted = uri === undefined && mediaHasPicture(item);
  useEffect(() => {
    if (wanted) onNeedThumb(item);
  }, [wanted, item, onNeedThumb]);
  const failed = item.status === 'failed';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onOpen(item)}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <View style={styles.media}>
        {uri !== undefined ? (
          <Image source={{ uri }} style={styles.picture} resizeMode="cover" />
        ) : (
          <Glyph
            name={failed ? 'photo-off' : item.kind === 'video' ? 'player-play' : 'photo'}
            size={26}
            color={appearance.muted}
          />
        )}
      </View>
      <View style={styles.words}>
        <Text style={styles.prompt} numberOfLines={2}>
          <Masked text={item.prompt} />
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {MediaGenCopy.tileMeta(failed ? MediaGenCopy.didNotWork : mediaKindName(item.kind), item.originComputer)}
        </Text>
      </View>
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    list: { flex: 1 },
    content: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 16, gap: GAP },
    row: { gap: GAP, alignItems: 'stretch' },
    tile: { flex: 1, minWidth: 0, borderRadius: 14, overflow: 'hidden', backgroundColor: appearance.panel },
    pressed: { backgroundColor: appearance.cardActive },
    space: { flex: 1 },
    media: { height: 128, alignItems: 'center', justifyContent: 'center', backgroundColor: appearance.neutralFill },
    picture: { width: '100%', height: '100%' },
    words: { paddingHorizontal: 11, paddingTop: 9, paddingBottom: 11, gap: 3 },
    prompt: { color: appearance.foreground, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    meta: { color: appearance.muted, fontSize: 12, lineHeight: 16 },
  });
