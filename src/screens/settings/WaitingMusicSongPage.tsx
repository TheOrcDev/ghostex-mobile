/** Settings › Voice Agent › Song: the pieces the waiting music can play, each with a short preview. */

import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  changeWaitingMusic,
  loadWaitingMusic,
  previewWaitingMusic,
  stopWaitingMusicPreview,
  useWaitingMusicStore,
  WAITING_MUSIC_PIECES,
  type WaitingMusicDownloadState,
  type WaitingMusicPiece,
} from '../../voice/waitingMusic';
import { SettingsSection } from './SectionBoundary';
import { SettingsGroup, SettingsScreenLayout, useRowStyle, useSettingsStyles } from './SettingsControls';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';

export default function WaitingMusicSongPage() {
  const settings = useWaitingMusicStore((state) => state.settings);
  const previewing = useWaitingMusicStore((state) => state.previewing);
  const downloads = useWaitingMusicStore((state) => state.downloads);

  useEffect(() => {
    void loadWaitingMusic();
  }, []);
  // A preview stops when the page is left, covered by another page, or closed.
  useFocusEffect(useCallback(() => stopWaitingMusicPreview, []));

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:waiting-music-song">
        <SettingsGroup>
          {WAITING_MUSIC_PIECES.map((piece) => (
            <MusicPieceRow
              key={piece.id}
              piece={piece}
              selected={settings.piece === piece.id}
              previewing={previewing === piece.id}
              download={downloads[piece.id]}
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}

/**
 * One piece: a tap picks it; Preview plays a few seconds of it (Stop ends that early). A piece not built into the app
 * says on its second line how far its download is, or that it failed (`voice/waitingMusic.ts`, Q5945).
 */
function MusicPieceRow({
  piece,
  selected,
  previewing,
  download,
}: {
  piece: WaitingMusicPiece;
  selected: boolean;
  previewing: boolean;
  download: WaitingMusicDownloadState | undefined;
}) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  const detail =
    download?.kind === 'downloading'
      ? `Downloading, ${Math.round(download.fraction * 100)}%`
      : download?.kind === 'failed'
        ? 'Could not download. It tries again the next time it plays.'
        : piece.author;
  return (
    <SettingsSearchAnchor label={piece.title}>
      <View style={row}>
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ selected }}
          accessibilityLabel={`${piece.title}, by ${piece.author}`}
          style={local.pieceChoice}
          onPress={() => void changeWaitingMusic({ piece: piece.id })}
        >
          <View style={styles.rowText}>
            <Text style={styles.cardLabel}>{piece.title}</Text>
            <Text style={styles.linkDescription}>{detail}</Text>
          </View>
          <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
            {selected && <View style={styles.radioInner} />}
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={previewing ? `Stop the preview of ${piece.title}` : `Preview ${piece.title}`}
          hitSlop={6}
          style={({ pressed }) => [styles.stepperButton, local.previewButton, pressed && styles.rowPressed]}
          onPress={() => (previewing ? stopWaitingMusicPreview() : void previewWaitingMusic(piece.id))}
        >
          <Text style={styles.segmentText}>{previewing ? 'Stop' : 'Preview'}</Text>
        </Pressable>
      </View>
    </SettingsSearchAnchor>
  );
}

const local = StyleSheet.create({
  pieceChoice: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  previewButton: { width: 'auto', minWidth: 76, paddingHorizontal: 12 },
});
