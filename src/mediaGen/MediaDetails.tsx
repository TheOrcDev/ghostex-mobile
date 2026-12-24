/**
 * What a tap on a Media Gen tile opens: the picture large, its words, which model made it and where it is saved, and
 * four equal buttons.
 *
 * CDXC:Mobile 2026-12-24 DECISION:
 * User picked "Bigger picture, four buttons" for Media Gen's details on the phone: the picture gets the room, and Edit,
 * Reuse words, Copy path and Delete (red) are four equal buttons under it, in place of a "Generation details" heading,
 * a list of technical lines and small outlined buttons.
 */

import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { Masked } from '../broadcast/Masked';
import { Glyph, type GlyphName } from '../chat/native/cards/icons';
import { ImageViewerModal, type ImageViewerList } from '../chat/native/cards/ImageViewer';
import BottomSheet from '../components/common/BottomSheet';
import { showAlert } from '../components/common/dialog/alert';
import { dialogDangerLabel } from '../components/common/dialog/DialogParts';
import { MediaGenCopy } from '../copy/mediaGen';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { MediaGenerationItem, MediaPicture } from './api';
import { mediaHasPicture } from './MediaGallery';

export default function MediaDetails({
  item,
  thumb,
  modelLabel,
  computer,
  onNeedThumb,
  readFull,
  onEdit,
  onReuse,
  onDelete,
  onClose,
}: {
  item: MediaGenerationItem | null;
  thumb: string | undefined;
  modelLabel: (item: MediaGenerationItem) => string;
  /** The computer that keeps the files. */
  computer: string;
  onNeedThumb: (item: MediaGenerationItem) => void;
  /** The picture at its full size, or null after telling the person it couldn't be read. */
  readFull: (item: MediaGenerationItem) => Promise<MediaPicture | null>;
  onEdit: (picture: MediaPicture) => void;
  onReuse: (item: MediaGenerationItem) => void;
  onDelete: (item: MediaGenerationItem) => void;
  onClose: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { width, height } = useWindowDimensions();
  const [viewer, setViewer] = useState<ImageViewerList | null>(null);
  /** The full-size picture is on its way, for the viewer or for Edit. */
  const [reading, setReading] = useState<'open' | 'edit' | null>(null);
  const [copied, setCopied] = useState(false);
  // The picture asked for last: an answer for one that was closed meanwhile opens nothing.
  const shown = useRef<string | null>(null);
  shown.current = item?.id ?? null;
  useEffect(() => {
    setCopied(false);
    setReading(null);
    if (item !== null && mediaHasPicture(item)) onNeedThumb(item);
  }, [item, onNeedThumb]);

  const read = async (from: 'open' | 'edit') => {
    if (item === null || reading !== null) return;
    setReading(from);
    const full = await readFull(item);
    if (shown.current !== item.id) return;
    setReading(null);
    if (full === null) return;
    if (from === 'edit') onEdit(full);
    else
      setViewer({ images: [{ transport: 'data', url: full.uri, fileName: full.name, alt: item.prompt }], index: 0 });
  };
  const askDelete = () => {
    if (item === null) return;
    showAlert(MediaGenCopy.deleteTitle, MediaGenCopy.deleteMessage(computer), [
      { text: MediaGenCopy.cancel, style: 'cancel' },
      { text: MediaGenCopy.delete, style: 'destructive', onPress: () => onDelete(item) },
    ]);
  };

  const hasPicture = item !== null && mediaHasPicture(item);
  const failed = item?.status === 'failed';
  const path = item?.filePath ?? null;
  return (
    <BottomSheet visible={item !== null} onClose={onClose}>
      {item === null ? null : (
        <>
          {hasPicture ? (
            <Pressable
              accessibilityRole="imagebutton"
              accessibilityLabel={MediaGenCopy.openFullSize}
              onPress={() => void read('open')}
              style={[styles.picture, { height: pictureHeight(item, width - 32, height * 0.45) }]}
            >
              {thumb === undefined ? (
                <ActivityIndicator color={appearance.muted} />
              ) : (
                <Image source={{ uri: thumb }} style={styles.image} resizeMode="contain" />
              )}
              <View style={styles.expand} pointerEvents="none">
                {reading === 'open' ? (
                  <ActivityIndicator size="small" color="#fafafa" />
                ) : (
                  <Glyph name="maximize" size={20} color="#fafafa" />
                )}
              </View>
            </Pressable>
          ) : (
            <View style={[styles.picture, styles.noPicture]}>
              <Glyph name={failed ? 'photo-off' : 'player-play'} size={36} color={appearance.muted} />
            </View>
          )}
          <Text style={styles.prompt} numberOfLines={6} selectable>
            <Masked text={item.prompt} />
          </Text>
          <Text style={styles.facts}>
            {failed ? MediaGenCopy.itemFailed : MediaGenCopy.savedOn(facts(item, modelLabel(item)), computer)}
          </Text>
          {!failed && typeof item.fallbackFrom === 'string' && item.fallbackFrom.length > 0 ? (
            <Text style={styles.facts}>{MediaGenCopy.otherModelUsed}</Text>
          ) : null}
          <View style={styles.actions}>
            {hasPicture ? (
              <Action
                styles={styles}
                icon="photo-edit"
                label={MediaGenCopy.edit}
                color={appearance.foreground}
                busy={reading === 'edit'}
                onPress={() => void read('edit')}
              />
            ) : null}
            <Action
              styles={styles}
              icon="repeat"
              label={MediaGenCopy.reuse}
              color={appearance.foreground}
              onPress={() => onReuse(item)}
            />
            {path !== null ? (
              <Action
                styles={styles}
                icon={copied ? 'check' : 'copy'}
                label={copied ? MediaGenCopy.copied : MediaGenCopy.copyPath}
                color={appearance.foreground}
                onPress={() => void Clipboard.setStringAsync(path).then(() => setCopied(true))}
              />
            ) : null}
            <Action
              styles={styles}
              icon="trash"
              label={MediaGenCopy.delete}
              color={dialogDangerLabel(appearance)}
              onPress={askDelete}
            />
          </View>
        </>
      )}
      {/* Inside this sheet's own Modal: iOS shows a second one only from the first. */}
      <ImageViewerModal chat={null} viewer={viewer} onChange={setViewer} />
    </BottomSheet>
  );
}

function facts(item: MediaGenerationItem, model: string): string {
  const cost = item.actualCostUsd ?? item.estCostUsd;
  // Less than a cent would read as free.
  if (item.includedInPlan || !(cost > 0)) return model;
  return `${model} · $${cost.toFixed(cost < 0.01 ? 3 : 2)}`;
}

/** As high as the whole picture needs at the sheet's width, within what leaves room for the buttons. */
function pictureHeight(item: MediaGenerationItem, width: number, most: number): number {
  const ratio = item.width && item.height ? item.height / item.width : 1;
  return Math.round(Math.max(160, Math.min(width * ratio, most)));
}

function Action({
  styles,
  icon,
  label,
  color,
  busy = false,
  onPress,
}: {
  styles: ReturnType<typeof createStyles>;
  icon: GlyphName;
  label: string;
  color: string;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : <Glyph name={icon} size={21} color={color} />}
      <Text style={[styles.actionLabel, { color }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    picture: {
      borderRadius: 14,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: appearance.neutralFill,
    },
    noPicture: { height: 160 },
    image: { width: '100%', height: '100%' },
    expand: {
      position: 'absolute',
      right: 8,
      bottom: 8,
      width: 44,
      height: 44,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    prompt: { color: appearance.foreground, fontSize: 17, lineHeight: 23, fontWeight: '600', marginTop: 14 },
    facts: { color: appearance.muted, fontSize: 13, lineHeight: 18, marginTop: 4 },
    actions: { flexDirection: 'row', gap: 8, marginTop: 16 },
    action: {
      flex: 1,
      minHeight: 68,
      paddingHorizontal: 4,
      paddingVertical: 8,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: appearance.neutralFill,
    },
    actionPressed: { backgroundColor: appearance.neutralFillPressed },
    actionLabel: { fontSize: 12, lineHeight: 15, textAlign: 'center' },
  });
