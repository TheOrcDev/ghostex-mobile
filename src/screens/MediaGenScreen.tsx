/**
 * Media Gen on the phone: everything your computers made, and a box at the bottom to ask for more. The gallery and the
 * making are the main computer's, with its sealed keys and subscriptions: no key is ever stored on the phone.
 *
 * CDXC:Mobile 2026-12-24 DECISION:
 * User picked "Like writing a chat message" for this screen: the pictures fill it, and a new one is asked for in a box
 * at the bottom, as in a chat (`mediaGen/MediaGenBox.tsx`), with what is spent today and one filter above them and the
 * settings as the gear. Replaces a form of outlined pills and fields that took the first screen, with the gallery below.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '../chat/native/cards/icons';
import ActionSheet from '../components/common/ActionSheet';
import { showAlert } from '../components/common/dialog/alert';
import HeaderButton from '../components/common/HeaderButton';
import KeyboardAvoidingContainer from '../components/common/keyboard/KeyboardAvoidingContainer';
import { useKeyboardTop } from '../components/common/keyboard/keyboardFrame';
import { useStackScreenRail } from '../components/common/verticalBar/stackRail';
import { uploadFailureNotice } from '../components/terminal/uploads';
import { MediaGenCopy } from '../copy/mediaGen';
import { isMachineEnabled, machineName, useMachinesStore, type MachineRecord } from '../machines/store';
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
import MediaDetails from '../mediaGen/MediaDetails';
import MediaGallery, { type MediaInTheMaking } from '../mediaGen/MediaGallery';
import MediaGenBox, { type VideoLook } from '../mediaGen/MediaGenBox';
import type { RootStackParamList } from '../navigation/types';
import { pickSettingsComputer, useSettingsComputer } from '../settings/settingsComputer';
import { useAppearance, type Appearance } from '../theme/useAppearance';

type Props = NativeStackScreenProps<RootStackParamList, 'MediaGen'>;

type FilterKind = 'all' | MediaKind;

function filterLabel(filter: FilterKind): string {
  switch (filter) {
    case 'all':
      return MediaGenCopy.showAll;
    case 'image':
      return MediaGenCopy.showPictures;
    case 'edit':
      return MediaGenCopy.showEdits;
    case 'video':
      return MediaGenCopy.showVideos;
  }
}

export default function MediaGenScreen({ navigation, route }: Props) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardTop() !== null;
  const machines = useMachinesStore((s) => s.machines);
  const enabled = useMemo(() => machines.filter(isMachineEnabled), [machines]);
  // The computer Settings shows, unless it was opened from a chat (User, phone Settings page 3: "on the same one").
  const { machine: settingsMachine } = useSettingsComputer();
  const [machineId, setMachineId] = useState<string | undefined>(route.params?.machineId ?? settingsMachine?.id);
  const machine: MachineRecord | undefined = useMemo(
    () => enabled.find((m) => m.id === machineId) ?? enabled[0],
    [enabled, machineId],
  );

  const [snapshot, setSnapshot] = useState<MediaGenSnapshot | null>(null);
  const [items, setItems] = useState<MediaGenerationItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [kind, setKind] = useState<MediaKind>('image');
  const [prompt, setPrompt] = useState('');
  /** The model picked here for this kind; empty means the computer's usual one. */
  const [pickedModel, setPickedModel] = useState('');
  const [everyTime, setEveryTime] = useState(false);
  const [video, setVideo] = useState<VideoLook>({ seconds: 5, resolution: '720p' });
  /** The picture Edit changes or Video starts from; kept while switching between the two. */
  const [picture, setPicture] = useState<MediaPicture | null>(null);
  const [making, setMaking] = useState<MediaInTheMaking | null>(null);
  const [problem, setProblem] = useState<{ title: string; detail?: string } | null>(null);

  const [filter, setFilter] = useState<FilterKind>('all');
  const [selectedItem, setSelectedItem] = useState<MediaGenerationItem | null>(null);
  const [sheet, setSheet] = useState<'filter' | 'computer' | null>(null);

  const openSettings = useCallback(() => {
    if (machine) pickSettingsComputer(machine.id);
    navigation.navigate('SettingsPage', { page: 'mediaGen' });
  }, [machine, navigation]);
  const headerEntries = useMemo(
    () => [
      {
        key: 'settings',
        label: MediaGenCopy.settings,
        icon: (size: number) => <Glyph name="settings" size={size} color={appearance.foreground} />,
        onPress: openSettings,
      },
    ],
    [appearance, openSettings],
  );
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <>
          {headerEntries.map((entry) => (
            <HeaderButton key={entry.key} label={entry.label} icon={entry.icon(20)} onPress={entry.onPress} />
          ))}
        </>
      ),
    });
  }, [headerEntries, navigation]);
  useStackScreenRail(useMemo(() => ({ entries: headerEntries, reserveKeyboard: true }), [headerEntries]));

  // An answer that comes after the computer or the filter changed is for what is no longer shown.
  const asked = useRef(0);
  const loadAll = useCallback(async () => {
    if (!machine) return;
    const ask = ++asked.current;
    setLoading(true);
    setError(null);
    const [snapRes, histRes] = await Promise.all([
      readMediaGen(machine),
      listMediaHistory(machine, { kind: filter === 'all' ? undefined : filter, limit: 60 }),
    ]);
    if (ask !== asked.current) return;
    setLoading(false);
    if (!snapRes.ok) {
      setError(snapRes.error);
      return;
    }
    setSnapshot(snapRes.data);
    if (histRes.ok) setItems(histRes.data.items);
    else if (!snapRes.data.paused) setError(histRes.error);
  }, [machine, filter]);
  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const askedThumbs = useRef(new Set<string>());
  const needThumb = useCallback(
    (item: MediaGenerationItem) => {
      if (!machine || askedThumbs.current.has(item.id)) return;
      askedThumbs.current.add(item.id);
      void readMediaFileDataUri(machine, item.id, true).then((uri) => {
        if (uri !== null) setThumbs((prev) => ({ ...prev, [item.id]: uri }));
        // Not answered: the tile may ask again when it comes back on the screen.
        else askedThumbs.current.delete(item.id);
      });
    },
    [machine],
  );

  const modelChoices: MediaCatalogModel[] = useMemo(() => {
    const ready = new Set((snapshot?.providers ?? []).filter((p) => p.ready).map((p) => p.id));
    const all = (snapshot?.models ?? []).filter((m) => m.kinds.includes(kind));
    const usable = all.filter((m) => ready.has(m.provider));
    return usable.length > 0 ? usable : all;
  }, [snapshot, kind]);
  const modelLabel = (spec: string): string =>
    snapshot?.models.find((m) => m.spec === spec)?.label ?? spec.slice(spec.indexOf(':') + 1);

  const usualModel = snapshot === null ? '' : formatModelSpec(snapshot.config?.[kind]?.primary);
  const modelSpec = pickedModel || usualModel;
  const pickKind = (next: MediaKind) => {
    if (next === kind) return;
    setKind(next);
    setPickedModel('');
    setEveryTime(false);
    setProblem(null);
  };

  const send = async () => {
    const words = prompt.trim();
    if (!machine || making !== null || words.length === 0 || modelSpec.length === 0) return;
    if (kind === 'edit' && picture === null) {
      setProblem({ title: MediaGenCopy.editNeedsPicture });
      return;
    }
    const sent = { kind, prompt, picture: kind === 'image' ? null : picture };
    setProblem(null);
    setMaking({ kind, prompt: words });
    setPrompt('');
    if (sent.picture !== null) setPicture(null);
    /** What was asked comes back into the box, unless something new is already there. */
    const failed = (title: string, detail: string) => {
      setMaking(null);
      setProblem({ title, detail });
      setPrompt((current) => (current.length > 0 ? current : sent.prompt));
      setPicture((current) => current ?? sent.picture);
    };
    let inputImages: string[] | undefined;
    if (sent.picture !== null) {
      try {
        inputImages = [await uploadMediaPicture(machine, sent.picture)];
      } catch (failure) {
        const notice = uploadFailureNotice(failure, machineName(machine));
        failed(notice.title, notice.message);
        return;
      }
    }
    if (everyTime && usualModel.length === 0) await setMediaGenConfig(machine, { kind, primary: modelSpec });
    const res = await generateMedia(machine, {
      kind,
      prompt: words,
      model: modelSpec,
      durationSecs: kind === 'video' ? video.seconds : undefined,
      resolution: kind === 'video' ? video.resolution : undefined,
      inputImages,
      spendApproved: true,
    });
    if (!res.ok) {
      failed(MediaGenCopy.failedTitle, res.error);
      return;
    }
    await loadAll();
    setMaking(null);
  };

  const pickPicture = async () => {
    try {
      // Below 1 so iOS hands HEIC photos over as JPEG, which every model reads.
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      const asset = result.canceled ? undefined : result.assets[0];
      if (asset === undefined) return;
      setPicture({ uri: asset.uri, name: asset.uri.split('/').pop() ?? 'picture.jpg' });
      setProblem(null);
    } catch {
      showAlert(MediaGenCopy.photosFailedTitle, MediaGenCopy.photosFailed);
    }
  };

  const readFull = async (item: MediaGenerationItem): Promise<MediaPicture | null> => {
    const uri = machine ? await readMediaFileDataUri(machine, item.id, false) : null;
    if (uri === null) {
      showAlert(MediaGenCopy.openFailedTitle, MediaGenCopy.openFailed);
      return null;
    }
    return { uri, name: item.fileName ?? 'picture' };
  };

  if (!machine) {
    return (
      <View style={[styles.root, styles.centre]}>
        <Text style={styles.emptyTitle}>{MediaGenCopy.noComputerTitle}</Text>
        <Text style={styles.emptyDetail}>{MediaGenCopy.noComputer}</Text>
      </View>
    );
  }

  const paused = snapshot?.paused === true;
  const notices = [
    ...(error !== null ? [{ key: 'error', title: error }] : []),
    ...(paused && snapshot?.pauseMessage ? [{ key: 'paused', title: snapshot.pauseMessage }] : []),
  ];
  return (
    <KeyboardAvoidingContainer
      style={[styles.root, { paddingBottom: keyboardOpen ? 8 : Math.max(12, insets.bottom) }]}
    >
      <View style={styles.top}>
        {enabled.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${MediaGenCopy.chooseComputer}, ${machineName(machine)}`}
            onPress={() => setSheet('computer')}
            style={({ pressed }) => [styles.choice, styles.computer, pressed && styles.pressed]}
          >
            <Text style={styles.choiceLabel} numberOfLines={1}>
              {machineName(machine)}
            </Text>
            <Glyph name="chevron-down" size={16} color={appearance.muted} />
          </Pressable>
        ) : null}
        <Text style={styles.spent} numberOfLines={1}>
          {snapshot === null
            ? ''
            : MediaGenCopy.spent(
                `$${(snapshot.todaySpendUsd ?? 0).toFixed(2)}`,
                `$${(snapshot.config?.dailyCapUsd ?? 5).toFixed(2)}`,
              )}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${MediaGenCopy.show}, ${filterLabel(filter)}`}
          onPress={() => setSheet('filter')}
          style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
        >
          <Text style={styles.choiceLabel} numberOfLines={1}>
            {filterLabel(filter)}
          </Text>
          <Glyph name="chevron-down" size={16} color={appearance.muted} />
        </Pressable>
      </View>
      <MediaGallery
        items={items}
        making={making}
        thumbs={thumbs}
        loading={loading}
        onNeedThumb={needThumb}
        onOpen={setSelectedItem}
        onRefresh={() => void loadAll()}
        header={
          notices.length === 0 ? null : (
            <>
              {notices.map((notice) => (
                <View key={notice.key} style={styles.notice} accessibilityLiveRegion="polite">
                  <Text style={styles.noticeText}>{notice.title}</Text>
                </View>
              ))}
            </>
          )
        }
        empty={
          loading || notices.length > 0 ? null : (
            <View style={styles.centre}>
              <Text style={styles.emptyTitle}>{MediaGenCopy.emptyTitle}</Text>
              <Text style={styles.emptyDetail}>{MediaGenCopy.empty}</Text>
            </View>
          )
        }
      />
      <View style={styles.bottom}>
        {problem === null ? null : (
          <View style={[styles.notice, styles.problem]} accessibilityLiveRegion="polite">
            <View style={styles.problemWords}>
              <Text style={styles.problemTitle}>{problem.title}</Text>
              {problem.detail === undefined ? null : <Text style={styles.problemDetail}>{problem.detail}</Text>}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={MediaGenCopy.dismiss}
              onPress={() => setProblem(null)}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Glyph name="x" size={18} color={appearance.muted} />
            </Pressable>
          </View>
        )}
        <MediaGenBox
          kind={kind}
          onKind={pickKind}
          picture={picture}
          onPickPicture={() => void pickPicture()}
          onRemovePicture={() => setPicture(null)}
          prompt={prompt}
          onPrompt={setPrompt}
          models={{
            choices: modelChoices,
            spec: modelSpec,
            label: modelSpec.length === 0 ? MediaGenCopy.chooseModel : modelLabel(modelSpec),
            price: (model) =>
              model.includedInPlan
                ? MediaGenCopy.included
                : kind === 'video'
                  ? MediaGenCopy.about(`$${estimateVideoCost(model, video.seconds, video.resolution).toFixed(2)}`)
                  : model.priceLabel,
            onPick: setPickedModel,
            ...(usualModel.length === 0 && kind !== 'video'
              ? { everyTime: { on: everyTime, onChange: setEveryTime } }
              : {}),
          }}
          video={video}
          onVideo={setVideo}
          busy={making !== null}
          paused={paused}
          onSend={() => void send()}
        />
      </View>

      <MediaDetails
        item={selectedItem}
        thumb={selectedItem === null ? undefined : thumbs[selectedItem.id]}
        modelLabel={(item) => modelLabel(`${item.provider}:${item.model}`)}
        computer={snapshot?.mediaMain?.name ?? machineName(machine)}
        onNeedThumb={needThumb}
        readFull={readFull}
        onEdit={(full) => {
          pickKind('edit');
          setPicture(full);
          setProblem(null);
          setSelectedItem(null);
        }}
        onReuse={(item) => {
          setPrompt(item.prompt);
          setSelectedItem(null);
        }}
        onDelete={(item) => {
          setSelectedItem(null);
          void deleteMediaItem(machine, item.id).then(loadAll);
        }}
        onClose={() => setSelectedItem(null)}
      />
      <ActionSheet
        visible={sheet === 'filter'}
        title={MediaGenCopy.show}
        onClose={() => setSheet(null)}
        items={(['all', 'image', 'edit', 'video'] as const).map((value) => ({
          key: value,
          label: filterLabel(value),
          selected: value === filter,
          onPress: () => {
            setFilter(value);
            setSheet(null);
          },
        }))}
      />
      <ActionSheet
        visible={sheet === 'computer'}
        title={MediaGenCopy.chooseComputer}
        onClose={() => setSheet(null)}
        items={enabled.map((entry) => ({
          key: entry.id,
          label: machineName(entry),
          machineId: entry.id,
          selected: entry.id === machine.id,
          onPress: () => {
            setMachineId(entry.id);
            setSheet(null);
          },
        }))}
      />
    </KeyboardAvoidingContainer>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: appearance.page },
    top: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 8 },
    computer: { marginLeft: -8, flexShrink: 1, maxWidth: '45%' },
    choice: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderRadius: 10 },
    choiceLabel: { flexShrink: 1, color: appearance.muted, fontSize: 14 },
    pressed: { backgroundColor: appearance.neutralFill },
    spent: { flex: 1, minWidth: 0, color: appearance.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
    centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 6 },
    emptyTitle: { color: appearance.foreground, fontSize: 16, fontWeight: '600', textAlign: 'center' },
    emptyDetail: { color: appearance.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
    bottom: { paddingHorizontal: 12, paddingTop: 8 },
    notice: { padding: 12, borderRadius: 12, backgroundColor: appearance.neutralFill },
    noticeText: { color: appearance.foreground, fontSize: 14, lineHeight: 20 },
    problem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingRight: 4, marginBottom: 8 },
    problemWords: { flex: 1, minWidth: 0, paddingVertical: 8, gap: 2 },
    problemTitle: { color: appearance.foreground, fontSize: 14, lineHeight: 19, fontWeight: '600' },
    problemDetail: { color: appearance.muted, fontSize: 13, lineHeight: 18 },
    close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  });
