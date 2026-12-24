/**
 * Media Gen gallery & quick generator on the phone (JS-only OTA).
 * Reads your unified Media Gen gallery from your main computer and runs generations using the
 * main computer's sealed keys / subscription workers — no keys are ever stored on the phone.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useModalSafeArea } from '../components/common/modalSafeArea';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';

import { ImageViewerModal, type ImageViewerList } from '../chat/native/cards/ImageViewer';
import { Glyph } from '../chat/native/cards/icons';
import { showAlert } from '../components/common/dialog/alert';
import { uploadFailureNotice } from '../components/terminal/uploads';
import { MediaGenCopy } from '../copy/mediaGen';
import type { RootStackParamList } from '../navigation/types';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../machines/store';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import {
  deleteMediaItem,
  estimateVideoCost,
  formatModelSpec,
  generateMedia,
  listMediaHistory,
  readMediaFileDataUri,
  readMediaGen,
  setMediaGenConfig,
  uploadMediaPicture,
  type MediaCatalogModel,
  type MediaGenerationItem,
  type MediaGenSnapshot,
  type MediaKind,
  type MediaPicture,
} from '../mediaGen/api';

type Props = NativeStackScreenProps<RootStackParamList, 'MediaGen'>;

type FilterKind = 'all' | MediaKind;

export default function MediaGenScreen({ navigation, route }: Props) {
  const appearance = useAppearance();
  const palette = {
    background: appearance.background,
    surface: appearance.card,
    surfaceElevated: appearance.cardActive,
    border: appearance.border,
    text: appearance.foreground,
    textMuted: appearance.muted,
    accent: appearance.accent,
  };
  const machines = useMachinesStore((s) => s.machines);
  const enabled = useMemo(() => machines.filter(isMachineEnabled), [machines]);

  const [machineId, setMachineId] = useState<string | undefined>(route.params?.machineId);
  const machine: MachineRecord | undefined = useMemo(
    () => enabled.find((m) => m.id === machineId) ?? enabled[0],
    [enabled, machineId],
  );

  const [snapshot, setSnapshot] = useState<MediaGenSnapshot | null>(null);
  const [items, setItems] = useState<MediaGenerationItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick generate state
  const [kind, setKind] = useState<MediaKind>('image');
  const [prompt, setPrompt] = useState('');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [customModel, setCustomModel] = useState('');
  const [videoDuration, setVideoDuration] = useState<number>(5);
  const [videoResolution, setVideoResolution] = useState<string>('720p');
  /** The picture Edit changes or Video starts from; kept while switching between the two. */
  const [picture, setPicture] = useState<MediaPicture | null>(null);
  const [generating, setGenerating] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // Gallery filter & detail modal
  const [filter, setFilter] = useState<FilterKind>('all');
  const [selectedItem, setSelectedItem] = useState<MediaGenerationItem | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [viewer, setViewer] = useState<ImageViewerList | null>(null);
  /** A gallery picture is on its way at its full size, for the viewer or for Edit. */
  const [readingFull, setReadingFull] = useState(false);

  const loadAll = useCallback(async () => {
    if (!machine) return;
    setLoading(true);
    setError(null);
    const [snapRes, histRes] = await Promise.all([
      readMediaGen(machine),
      listMediaHistory(machine, { kind: filter === 'all' ? undefined : filter, limit: 60 }),
    ]);
    setLoading(false);
    if (!snapRes.ok) {
      setError(snapRes.error);
      return;
    }
    setSnapshot(snapRes.data);
    if (histRes.ok) {
      setItems(histRes.data.items);
      // Fetch thumbnails asynchronously for completed image/edit items.
      const needed = histRes.data.items
        .filter((it) => it.status === 'completed' && it.kind !== 'video')
        .slice(0, 20);
      for (const it of needed) {
        readMediaFileDataUri(machine, it.id, true).then((uri) => {
          if (uri) {
            setThumbs((prev) => (prev[it.id] ? prev : { ...prev, [it.id]: uri }));
          }
        });
      }
    } else if (!snapRes.data.paused) {
      setError(histRes.error);
    }
  }, [machine, filter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const readyProviders = useMemo(() => {
    const set = new Set<string>();
    for (const p of snapshot?.providers ?? []) {
      if (p.ready) set.add(p.id);
    }
    return set;
  }, [snapshot]);

  const modelChoices: MediaCatalogModel[] = useMemo(() => {
    const all = (snapshot?.models ?? []).filter((m) => m.kinds.includes(kind));
    const ready = all.filter((m) => readyProviders.has(m.provider));
    return (ready.length > 0 ? ready : all).slice(0, 8);
  }, [snapshot, kind, readyProviders]);

  const activeDefaultSpec = useMemo(() => {
    if (!snapshot?.config) return '';
    return formatModelSpec(snapshot.config[kind]?.primary);
  }, [snapshot, kind]);

  const effectiveModelSpec = customModel.trim() || selectedModel || activeDefaultSpec;

  const handleGenerate = async (saveAsDefault: boolean) => {
    if (!machine || generating) return;
    if (kind === 'edit' && picture === null) {
      setStatusNote(MediaGenCopy.editNeedsPicture);
      return;
    }
    if (!prompt.trim()) {
      setStatusNote('Type a prompt first.');
      return;
    }
    if (!effectiveModelSpec) {
      setStatusNote(
        kind === 'video'
          ? 'Pick a video model option below (prices vary across OpenRouter, fal.ai, and Google AI Studio).'
          : 'Pick a model below or type any provider:model.',
      );
      return;
    }
    setGenerating(true);
    let inputImages: string[] | undefined;
    if (kind !== 'image' && picture !== null) {
      setStatusNote(MediaGenCopy.uploadingPicture);
      try {
        inputImages = [await uploadMediaPicture(machine, picture)];
      } catch (failure) {
        const notice = uploadFailureNotice(failure, machineName(machine));
        setStatusNote(`${notice.title}. ${notice.message}`);
        setGenerating(false);
        return;
      }
    }
    setStatusNote(`Generating ${kind} with ${effectiveModelSpec}...`);
    if (saveAsDefault) {
      await setMediaGenConfig(machine, { kind, primary: effectiveModelSpec });
    }
    const res = await generateMedia(machine, {
      kind,
      prompt: prompt.trim(),
      model: effectiveModelSpec,
      durationSecs: kind === 'video' ? videoDuration : undefined,
      resolution: kind === 'video' ? videoResolution : undefined,
      inputImages,
      spendApproved: true,
    });
    setGenerating(false);
    if (!res.ok) {
      setStatusNote(res.error);
      return;
    }
    setStatusNote(
      res.data.item.fallbackFrom
        ? `Generated using secondary fallback (main failed: ${res.data.item.fallbackFrom}).`
        : 'Generated and saved to main computer gallery.',
    );
    setPrompt('');
    loadAll();
  };

  const pickPicture = async () => {
    try {
      // Below 1 so iOS hands HEIC photos over as JPEG, which every model reads.
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      const asset = result.canceled ? undefined : result.assets[0];
      if (asset === undefined) return;
      setPicture({ uri: asset.uri, name: asset.uri.split('/').pop() ?? 'picture.jpg' });
      setStatusNote(null);
    } catch {
      showAlert(MediaGenCopy.photosFailedTitle, MediaGenCopy.photosFailed);
    }
  };

  /** The gallery picture at its full size, or null after saying it couldn't be read. */
  const readFull = async (item: MediaGenerationItem): Promise<MediaPicture | null> => {
    if (!machine || readingFull) return null;
    setReadingFull(true);
    const uri = await readMediaFileDataUri(machine, item.id, false);
    setReadingFull(false);
    if (uri === null) {
      showAlert(MediaGenCopy.openFailedTitle, MediaGenCopy.openFailed);
      return null;
    }
    return { uri, name: item.fileName ?? 'picture' };
  };

  const openFullSize = async (item: MediaGenerationItem) => {
    const full = await readFull(item);
    if (full === null) return;
    setViewer({ images: [{ transport: 'data', url: full.uri, fileName: full.name, alt: item.prompt }], index: 0 });
  };

  const editItem = async (item: MediaGenerationItem) => {
    const full = await readFull(item);
    if (full === null) return;
    setPicture(full);
    if (kind !== 'edit') {
      setKind('edit');
      setSelectedModel('');
    }
    setStatusNote(null);
    setSelectedItem(null);
    scrollRef.current?.scrollTo({ y: 0 });
  };

  const handleDelete = (item: MediaGenerationItem) => {
    if (!machine) return;
    Alert.alert('Delete generation?', 'Removes the file from the main computer gallery.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteMediaItem(machine, item.id);
          setSelectedItem(null);
          loadAll();
        },
      },
    ]);
  };

  const safe = useModalSafeArea();
  const s = makeStyles(palette);

  if (!machine) {
    return (
      <View style={s.emptyWrap}>
        <Text style={s.emptyTitle}>No computer connected</Text>
        <Text style={s.emptySub}>Connect a computer first to use Media Gen.</Text>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <ScrollView ref={scrollRef} contentContainerStyle={s.content}>
        {/* Header pills & settings shortcut */}
        <View style={s.headerRow}>
          <View style={s.pillsRow}>
            <View style={s.badge}>
              <Text style={s.badgeText}>
                Main: {snapshot?.mediaMain?.name ?? machineDisplayLabel(machine)}
              </Text>
            </View>
            <View style={s.badge}>
              <Text style={s.badgeText}>
                ${(snapshot?.todaySpendUsd ?? 0).toFixed(2)} / ${(snapshot?.config?.dailyCapUsd ?? 5).toFixed(2)} today
              </Text>
            </View>
          </View>
          <View style={s.pillsRow}>
            {enabled.length > 1 && (
              <Pressable
                style={s.smallBtn}
                onPress={() => {
                  const idx = enabled.findIndex((m) => m.id === machine.id);
                  const next = enabled[(idx + 1) % enabled.length];
                  setMachineId(next.id);
                }}
              >
                <Text style={s.smallBtnText}>Switch computer</Text>
              </Pressable>
            )}
            <Pressable
              style={s.smallBtn}
              onPress={() => navigation.navigate('SettingsPage', { page: 'mediaGen' })}
            >
              <Text style={s.smallBtnText}>Settings</Text>
            </Pressable>
          </View>
        </View>

        {error && (
          <View style={s.errCard}>
            <Text style={s.errText}>{error}</Text>
          </View>
        )}

        {snapshot?.paused && snapshot.pauseMessage && (
          <View style={s.errCard}>
            <Text style={s.errText}>{snapshot.pauseMessage}</Text>
          </View>
        )}

        {/* Quick Generate Card */}
        <View style={s.card}>
          <View style={s.pillsRow}>
            {(['image', 'edit', 'video'] as MediaKind[]).map((k) => (
              <Pressable
                key={k}
                style={[s.pill, kind === k && s.pillActive]}
                onPress={() => {
                  setKind(k);
                  setSelectedModel('');
                  setStatusNote(null);
                }}
              >
                <Text style={[s.pillText, kind === k && s.pillTextActive]}>
                  {k === 'image' ? 'Image' : k === 'edit' ? 'Edit' : 'Video'}
                </Text>
              </Pressable>
            ))}
          </View>

          {kind === 'video' && (
            <View style={s.pillsRow}>
              {[5, 8].map((d) => (
                <Pressable
                  key={d}
                  style={[s.pill, videoDuration === d && s.pillActive]}
                  onPress={() => setVideoDuration(d)}
                >
                  <Text style={[s.pillText, videoDuration === d && s.pillTextActive]}>{d}s</Text>
                </Pressable>
              ))}
              {['480p', '720p', '1080p'].map((r) => (
                <Pressable
                  key={r}
                  style={[s.pill, videoResolution === r && s.pillActive]}
                  onPress={() => setVideoResolution(r)}
                >
                  <Text style={[s.pillText, videoResolution === r && s.pillTextActive]}>{r}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {kind !== 'image' &&
            (picture === null ? (
              <Pressable
                accessibilityRole="button"
                style={[s.smallBtn, s.addPicture]}
                disabled={generating}
                onPress={() => void pickPicture()}
              >
                <Glyph name="photo" size={14} color={palette.text} />
                <Text style={s.smallBtnText}>{MediaGenCopy.addPicture}</Text>
              </Pressable>
            ) : (
              <View style={s.pictureRow}>
                <Image source={{ uri: picture.uri }} style={s.pictureThumb} resizeMode="cover" />
                <View style={s.pictureMain}>
                  <Text style={s.note}>
                    {kind === 'edit' ? MediaGenCopy.editPictureHint : MediaGenCopy.videoPictureHint}
                  </Text>
                  <View style={s.pillsRow}>
                    <Pressable
                      accessibilityRole="button"
                      style={s.smallBtn}
                      disabled={generating}
                      onPress={() => void pickPicture()}
                    >
                      <Text style={s.smallBtnText}>{MediaGenCopy.changePicture}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      style={s.smallBtn}
                      disabled={generating}
                      onPress={() => setPicture(null)}
                    >
                      <Text style={s.smallBtnText}>{MediaGenCopy.removePicture}</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ))}

          <TextInput
            style={s.input}
            placeholder="Describe what to generate..."
            placeholderTextColor={palette.textMuted}
            value={prompt}
            onChangeText={setPrompt}
            multiline
          />

          <Text style={s.label}>
            {kind === 'video'
              ? 'Choose a video model (OpenRouter, fal.ai, Google AI Studio — prices vary):'
              : activeDefaultSpec
                ? `Model (default: ${activeDefaultSpec})`
                : 'No default set — pick a model or type provider:model:'}
          </Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsScroll}>
            {modelChoices.map((m) => {
              const active = effectiveModelSpec === m.spec;
              const price =
                kind === 'video'
                  ? `~$${estimateVideoCost(m, videoDuration, videoResolution).toFixed(2)}`
                  : m.includedInPlan
                    ? 'Included'
                    : m.priceLabel;
              return (
                <Pressable
                  key={m.spec}
                  style={[s.pill, active && s.pillActive]}
                  onPress={() => {
                    setSelectedModel(m.spec);
                    setCustomModel('');
                  }}
                >
                  <Text style={[s.pillText, active && s.pillTextActive]}>
                    {m.label} · {price}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <TextInput
            style={s.inputSingle}
            placeholder="Or type custom provider:model"
            placeholderTextColor={palette.textMuted}
            value={customModel}
            onChangeText={setCustomModel}
            autoCapitalize="none"
            autoCorrect={false}
          />

          <View style={s.actionRow}>
            <Pressable
              style={[s.primaryBtn, generating && s.disabledBtn]}
              disabled={generating || snapshot?.paused}
              onPress={() => handleGenerate(false)}
            >
              {generating ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={s.primaryBtnText}>Generate</Text>
              )}
            </Pressable>
            {!activeDefaultSpec && kind !== 'video' && (
              <Pressable
                style={[s.smallBtn, generating && s.disabledBtn]}
                disabled={generating || snapshot?.paused}
                onPress={() => handleGenerate(true)}
              >
                <Text style={s.smallBtnText}>Save default & Generate</Text>
              </Pressable>
            )}
          </View>

          {statusNote && <Text style={s.note}>{statusNote}</Text>}
        </View>

        {/* Gallery Filter Bar */}
        <View style={s.filterRow}>
          {(['all', 'image', 'edit', 'video'] as FilterKind[]).map((f) => (
            <Pressable
              key={f}
              style={[s.pill, filter === f && s.pillActive]}
              onPress={() => setFilter(f)}
            >
              <Text style={[s.pillText, filter === f && s.pillTextActive]}>
                {f === 'all' ? 'All' : f === 'image' ? 'Images' : f === 'edit' ? 'Edits' : 'Videos'}
              </Text>
            </Pressable>
          ))}
          <Pressable style={s.smallBtn} onPress={loadAll}>
            <Text style={s.smallBtnText}>{loading ? '...' : 'Refresh'}</Text>
          </Pressable>
        </View>

        {/* Gallery Grid */}
        {items.length === 0 ? (
          <View style={s.emptyCard}>
            <Text style={s.emptyTitle}>No generated media yet</Text>
            <Text style={s.emptySub}>
              Every generation from any computer or agent appears here from your main computer gallery.
            </Text>
          </View>
        ) : (
          <View style={s.grid}>
            {items.map((item) => {
              const uri = thumbs[item.id];
              const cost = item.includedInPlan
                ? 'Included'
                : `$${(item.actualCostUsd ?? item.estCostUsd).toFixed(3)}`;
              return (
                <Pressable key={item.id} style={s.tile} onPress={() => setSelectedItem(item)}>
                  <View style={s.tileMedia}>
                    {uri ? (
                      <Image source={{ uri }} style={s.tileImg} resizeMode="cover" />
                    ) : (
                      <Text style={s.tilePlaceholder}>
                        {item.kind === 'video'
                          ? `Video · ${item.durationSecs ?? 5}s`
                          : item.status === 'failed'
                            ? 'Failed'
                            : 'Loading...'}
                      </Text>
                    )}
                  </View>
                  <Text style={s.tilePrompt} numberOfLines={2}>
                    {item.prompt}
                  </Text>
                  <Text style={s.tileMeta} numberOfLines={1}>
                    {item.provider} · {cost} · {item.originComputer}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Item Detail Modal */}
      <Modal
        visible={selectedItem !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedItem(null)}
      >
        <View style={[s.modalBg, safe.frame]}>
          <ScrollView style={s.modalCard} contentContainerStyle={{ padding: 16, paddingBottom: safe.bottom + 16, gap: 10 }}>
            {selectedItem && (
              <>
                <View style={s.modalHeader}>
                  <Text style={s.modalTitle}>Generation details</Text>
                  <Pressable onPress={() => setSelectedItem(null)}>
                    <Text style={s.smallBtnText}>Close</Text>
                  </Pressable>
                </View>
                {thumbs[selectedItem.id] && (
                  <Pressable
                    accessibilityRole="imagebutton"
                    accessibilityLabel={MediaGenCopy.openFullSize}
                    onPress={() => void openFullSize(selectedItem)}
                  >
                    <Image source={{ uri: thumbs[selectedItem.id] }} style={s.modalImg} resizeMode="contain" />
                    <View style={s.fullSize} pointerEvents="none">
                      {readingFull ? (
                        <ActivityIndicator size="small" color={palette.text} />
                      ) : (
                        <Text style={s.smallBtnText}>{MediaGenCopy.openFullSize}</Text>
                      )}
                    </View>
                  </Pressable>
                )}
                <Text style={s.modalPrompt}>{selectedItem.prompt}</Text>
                <Text style={s.tileMeta}>
                  Model: {selectedItem.provider}:{selectedItem.model}
                </Text>
                <Text style={s.tileMeta}>Origin computer: {selectedItem.originComputer}</Text>
                {selectedItem.fallbackFrom && (
                  <Text style={s.tileMeta}>Fallback from: {selectedItem.fallbackFrom}</Text>
                )}
                {selectedItem.filePath && (
                  <Text style={s.tileMeta} numberOfLines={2}>
                    Path: {selectedItem.filePath}
                  </Text>
                )}
                <View style={s.actionRow}>
                  {thumbs[selectedItem.id] && (
                    <Pressable
                      style={[s.smallBtn, readingFull && s.disabledBtn]}
                      disabled={readingFull || generating}
                      onPress={() => void editItem(selectedItem)}
                    >
                      <Text style={s.smallBtnText}>{MediaGenCopy.editThisPicture}</Text>
                    </Pressable>
                  )}
                  {selectedItem.filePath && (
                    <Pressable
                      style={s.smallBtn}
                      onPress={async () => {
                        await Clipboard.setStringAsync(selectedItem.filePath!);
                        setStatusNote('Copied file path.');
                      }}
                    >
                      <Text style={s.smallBtnText}>Copy path</Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={s.smallBtn}
                    onPress={() => {
                      setPrompt(selectedItem.prompt);
                      setSelectedItem(null);
                    }}
                  >
                    <Text style={s.smallBtnText}>Reuse prompt</Text>
                  </Pressable>
                  <Pressable
                    style={[s.smallBtn, { borderColor: '#ef4444' }]}
                    onPress={() => handleDelete(selectedItem)}
                  >
                    <Text style={[s.smallBtnText, { color: '#ef4444' }]}>Delete</Text>
                  </Pressable>
                </View>
              </>
            )}
          </ScrollView>
        </View>
        {/* Inside the details' own Modal: iOS shows a second one only from the first. Save and Share are its buttons. */}
        <ImageViewerModal chat={null} viewer={viewer} onChange={setViewer} />
      </Modal>
    </View>
  );
}

function makeStyles(palette: {
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
}) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    content: { padding: 14, gap: 12, paddingBottom: 32 },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    pillsRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    chipsScroll: { gap: 6, paddingVertical: 4 },
    badge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
    },
    badgeText: { fontSize: 12, color: palette.textMuted },
    smallBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
    },
    smallBtnText: { fontSize: 12.5, color: palette.text, fontWeight: '500' },
    addPicture: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6 },
    pictureRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    pictureThumb: { width: 72, height: 72, borderRadius: 8, backgroundColor: palette.surfaceElevated },
    pictureMain: { flex: 1, gap: 6 },
    fullSize: {
      position: 'absolute',
      right: 8,
      bottom: 8,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surfaceElevated,
    },
    card: {
      padding: 12,
      borderRadius: 12,
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      gap: 10,
    },
    pill: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surfaceElevated,
    },
    pillActive: { borderColor: palette.accent, backgroundColor: palette.surface },
    pillText: { fontSize: 12, color: palette.textMuted },
    pillTextActive: { color: palette.text, fontWeight: '600' },
    input: {
      minHeight: 54,
      padding: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.background,
      color: palette.text,
      fontSize: 14,
    },
    inputSingle: {
      height: 38,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.background,
      color: palette.text,
      fontSize: 13,
    },
    label: { fontSize: 12, color: palette.textMuted },
    actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    primaryBtn: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 8,
      backgroundColor: palette.accent,
      minWidth: 96,
      alignItems: 'center',
    },
    disabledBtn: { opacity: 0.5 },
    primaryBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '600' },
    note: { fontSize: 12.5, color: palette.textMuted },
    errCard: {
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#ef4444',
      backgroundColor: palette.surface,
    },
    errText: { fontSize: 12.5, color: '#ef4444' },
    filterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: {
      width: '48%',
      padding: 8,
      borderRadius: 10,
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      gap: 6,
    },
    tileMedia: {
      height: 120,
      borderRadius: 8,
      backgroundColor: palette.surfaceElevated,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileImg: { width: '100%', height: '100%' },
    tilePlaceholder: { fontSize: 12, color: palette.textMuted },
    tilePrompt: { fontSize: 12.5, color: palette.text, fontWeight: '500' },
    tileMeta: { fontSize: 11.5, color: palette.textMuted },
    emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 6, backgroundColor: palette.background },
    emptyCard: {
      padding: 24,
      borderRadius: 12,
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      alignItems: 'center',
      gap: 6,
    },
    emptyTitle: { fontSize: 15, fontWeight: '600', color: palette.text },
    emptySub: { fontSize: 12.5, color: palette.textMuted, textAlign: 'center' },
    modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
    modalCard: {
      backgroundColor: palette.surface,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      flexGrow: 0,
      maxHeight: '85%',
    },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    modalTitle: { fontSize: 15, fontWeight: '600', color: palette.text },
    modalImg: { width: '100%', height: 220, borderRadius: 10, backgroundColor: palette.background },
    modalPrompt: { fontSize: 14, color: palette.text },
  });
}
