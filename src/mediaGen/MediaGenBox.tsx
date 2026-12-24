/**
 * The box at the bottom of Media Gen, which asks for a picture or a video as a chat's box asks an agent: the picture
 * it starts from, the words, and under them what to make, the model, a video's length and sharpness, and the send
 * arrow. The three choices open as sheets.
 */

import { useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Glyph, type GlyphName } from '../chat/native/cards/icons';
import ActionSheet from '../components/common/ActionSheet';
import BottomSheet from '../components/common/BottomSheet';
import { DialogButton, DialogRow, DialogTitle } from '../components/common/dialog/DialogParts';
import WideSwitch from '../components/common/WideSwitch';
import { SwitchRow } from '../components/common/SwitchRow';
import { MediaGenCopy } from '../copy/mediaGen';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { MediaCatalogModel, MediaKind, MediaPicture } from './api';

export type VideoLook = { seconds: number; resolution: string };

const KIND_ICON: Record<MediaKind, GlyphName> = { image: 'photo', edit: 'wand', video: 'player-play' };
const VIDEO_SECONDS = [5, 8];
const VIDEO_RESOLUTIONS = ['480p', '720p', '1080p'];

function kindLabel(kind: MediaKind): string {
  switch (kind) {
    case 'image':
      return MediaGenCopy.makePicture;
    case 'edit':
      return MediaGenCopy.makeEdit;
    case 'video':
      return MediaGenCopy.makeVideo;
  }
}

export type MediaModels = {
  choices: readonly MediaCatalogModel[];
  /** The model that will be used, as `provider:model`; empty while none is chosen. */
  spec: string;
  label: string;
  price: (model: MediaCatalogModel) => string;
  onPick: (spec: string) => void;
  /** Present while the computer has no usual model for this kind: whether to keep the picked one as that. */
  everyTime?: { on: boolean; onChange: (on: boolean) => void };
};

export default function MediaGenBox({
  kind,
  onKind,
  picture,
  onPickPicture,
  onRemovePicture,
  prompt,
  onPrompt,
  models,
  video,
  onVideo,
  busy,
  paused,
  onSend,
}: {
  kind: MediaKind;
  onKind: (kind: MediaKind) => void;
  picture: MediaPicture | null;
  onPickPicture: () => void;
  onRemovePicture: () => void;
  prompt: string;
  onPrompt: (prompt: string) => void;
  models: MediaModels;
  video: VideoLook;
  onVideo: (video: VideoLook) => void;
  /** One is being made: the words can be typed, the next one waits. */
  busy: boolean;
  paused: boolean;
  onSend: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [sheet, setSheet] = useState<'kind' | 'model' | 'video' | null>(null);
  const [other, setOther] = useState('');
  const close = () => setSheet(null);
  const pickModel = (spec: string) => {
    models.onPick(spec);
    close();
  };
  const ready = prompt.trim().length > 0 && !busy && !paused;
  return (
    <View style={styles.box}>
      {kind === 'image' ? null : picture === null ? (
        <Pressable
          accessibilityRole="button"
          onPress={onPickPicture}
          style={({ pressed }) => [styles.addPicture, pressed && styles.pressed]}
        >
          <Glyph name="photo" size={18} color={appearance.foreground} />
          <Text style={styles.addPictureLabel}>
            {kind === 'edit' ? MediaGenCopy.addPictureToEdit : MediaGenCopy.addPictureToVideo}
          </Text>
        </Pressable>
      ) : (
        <View style={styles.pictureRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={MediaGenCopy.changePicture} onPress={onPickPicture}>
            <Image source={{ uri: picture.uri }} style={styles.picture} resizeMode="cover" />
          </Pressable>
          <Text style={styles.pictureHint}>
            {kind === 'edit' ? MediaGenCopy.editPictureHint : MediaGenCopy.videoPictureHint}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={MediaGenCopy.removePicture}
            onPress={onRemovePicture}
            style={({ pressed }) => [styles.round, pressed && styles.pressed]}
          >
            <Glyph name="x" size={18} color={appearance.muted} />
          </Pressable>
        </View>
      )}
      <TextInput
        style={styles.input}
        value={prompt}
        onChangeText={onPrompt}
        placeholder={
          kind === 'image'
            ? MediaGenCopy.describePicture
            : kind === 'edit'
              ? MediaGenCopy.describeEdit
              : MediaGenCopy.describeVideo
        }
        placeholderTextColor={appearance.muted}
        multiline
      />
      <View style={styles.controls}>
        <Choice
          styles={styles}
          appearance={appearance}
          icon={KIND_ICON[kind]}
          label={kindLabel(kind)}
          name={MediaGenCopy.make}
          onPress={() => setSheet('kind')}
        />
        <Choice
          styles={styles}
          appearance={appearance}
          quiet
          shrinks
          label={models.label}
          name={MediaGenCopy.model}
          onPress={() => setSheet('model')}
        />
        {kind === 'video' ? (
          <Choice
            styles={styles}
            appearance={appearance}
            quiet
            label={`${MediaGenCopy.seconds(video.seconds)} · ${video.resolution}`}
            name={MediaGenCopy.videoLook}
            onPress={() => setSheet('video')}
          />
        ) : null}
        <View style={styles.space} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={MediaGenCopy.send}
          accessibilityState={{ disabled: !ready, busy }}
          disabled={!ready}
          onPress={() => (models.spec.length === 0 ? setSheet('model') : onSend())}
          style={({ pressed }) => [styles.send, pressed && styles.sendPressed, !ready && !busy && styles.off]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={appearance.foreground} />
          ) : (
            <Glyph name="arrow-up" size={21} color={appearance.foreground} />
          )}
        </Pressable>
      </View>

      <ActionSheet
        visible={sheet === 'kind'}
        title={MediaGenCopy.make}
        onClose={close}
        items={(
          [
            ['image', MediaGenCopy.makePictureDetail],
            ['edit', MediaGenCopy.makeEditDetail],
            ['video', MediaGenCopy.makeVideoDetail],
          ] as const
        ).map(([value, detail]) => ({
          key: value,
          label: kindLabel(value),
          detail,
          selected: value === kind,
          onPress: () => {
            onKind(value);
            close();
          },
        }))}
      />
      <BottomSheet visible={sheet === 'model'} onClose={close}>
        <DialogTitle>{MediaGenCopy.chooseModel}</DialogTitle>
        <View style={styles.rows}>
          {models.choices.map((model) => (
            <DialogRow
              key={model.spec}
              label={model.label}
              detail={models.price(model)}
              selected={model.spec === models.spec}
              onPress={() => pickModel(model.spec)}
            />
          ))}
        </View>
        {models.everyTime === undefined ? null : (
          <SwitchRow
            value={models.everyTime.on}
            onValueChange={models.everyTime.onChange}
            label={MediaGenCopy.everyTime}
            style={styles.everyTime}
          >
            <Text style={styles.everyTimeLabel}>{MediaGenCopy.everyTime}</Text>
            <Switch
              value={models.everyTime.on}
              onValueChange={models.everyTime.onChange}
              trackColor={{ false: appearance.control, true: appearance.accent }}
              thumbColor={
                models.everyTime.on ? (appearance.light ? '#ffffff' : appearance.foreground) : appearance.controlThumb
              }
              ios_backgroundColor={appearance.control}
            />
          </SwitchRow>
        )}
        <Text style={styles.heading}>{MediaGenCopy.otherModel}</Text>
        <TextInput
          style={styles.otherModel}
          value={other}
          onChangeText={setOther}
          placeholder={MediaGenCopy.otherModelHint}
          placeholderTextColor={appearance.muted}
          accessibilityLabel={MediaGenCopy.otherModel}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {other.trim().length > 0 ? (
          <DialogButton
            kind="primary"
            label={MediaGenCopy.useOtherModel}
            style={styles.useOther}
            onPress={() => {
              pickModel(other.trim());
              setOther('');
            }}
          />
        ) : null}
      </BottomSheet>
      <BottomSheet visible={sheet === 'video'} onClose={close}>
        <DialogTitle>{MediaGenCopy.videoLook}</DialogTitle>
        <Text style={styles.heading}>{MediaGenCopy.length}</Text>
        <WideSwitch
          accessibilityLabel={MediaGenCopy.length}
          items={VIDEO_SECONDS.map((seconds) => ({ key: String(seconds), label: MediaGenCopy.seconds(seconds) }))}
          selected={String(video.seconds)}
          onSelect={(seconds) => onVideo({ ...video, seconds: Number(seconds) })}
        />
        <Text style={styles.heading}>{MediaGenCopy.sharpness}</Text>
        <WideSwitch
          accessibilityLabel={MediaGenCopy.sharpness}
          items={VIDEO_RESOLUTIONS.map((resolution) => ({ key: resolution, label: resolution }))}
          selected={video.resolution}
          onSelect={(resolution) => onVideo({ ...video, resolution })}
        />
      </BottomSheet>
    </View>
  );
}

/** A word with a small arrow that opens a sheet of choices, as in a chat's box. */
function Choice({
  styles,
  appearance,
  icon,
  label,
  name,
  quiet = false,
  shrinks = false,
  onPress,
}: {
  styles: ReturnType<typeof createStyles>;
  appearance: Appearance;
  icon?: GlyphName;
  label: string;
  /** What is chosen here, read before the choice by a screen reader. */
  name: string;
  quiet?: boolean;
  shrinks?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${label}`}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, shrinks && styles.choiceShrinks, pressed && styles.pressed]}
    >
      {icon === undefined ? null : <Glyph name={icon} size={18} color={appearance.foreground} />}
      <Text style={[styles.choiceLabel, quiet && { color: appearance.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Glyph name="chevron-down" size={15} color={appearance.muted} />
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    box: {
      borderRadius: 18,
      paddingTop: 10,
      paddingBottom: 6,
      paddingHorizontal: 8,
      backgroundColor: appearance.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: appearance.border,
    },
    pressed: { backgroundColor: appearance.neutralFill },
    addPicture: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      marginBottom: 6,
      borderRadius: 12,
      backgroundColor: appearance.neutralFill,
    },
    addPictureLabel: { flexShrink: 1, color: appearance.foreground, fontSize: 14, fontWeight: '500' },
    pictureRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 4, marginBottom: 6 },
    picture: { width: 52, height: 52, borderRadius: 10, backgroundColor: appearance.neutralFill },
    pictureHint: { flex: 1, color: appearance.muted, fontSize: 13, lineHeight: 18 },
    round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    input: {
      minHeight: 40,
      maxHeight: 132,
      paddingHorizontal: 4,
      paddingTop: 8,
      paddingBottom: 8,
      color: appearance.foreground,
      fontSize: 16,
      lineHeight: 21,
      textAlignVertical: 'top',
    },
    controls: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
    choice: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 6, borderRadius: 10 },
    choiceShrinks: { flexShrink: 1, minWidth: 44 },
    choiceLabel: { flexShrink: 1, color: appearance.foreground, fontSize: 14 },
    space: { flex: 1 },
    send: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: appearance.primaryFill,
    },
    sendPressed: { backgroundColor: appearance.primaryFillPressed },
    off: { opacity: 0.4 },
    rows: { gap: 6, marginTop: 14 },
    heading: {
      color: appearance.muted,
      fontSize: 13,
      fontWeight: '600',
      marginTop: 18,
      marginBottom: 8,
      marginHorizontal: 4,
    },
    everyTime: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingHorizontal: 4 },
    everyTimeLabel: { flex: 1, color: appearance.foreground, fontSize: 15 },
    otherModel: {
      height: 46,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: appearance.neutralFill,
      color: appearance.foreground,
      fontSize: 16,
    },
    useOther: { marginTop: 8 },
  });
