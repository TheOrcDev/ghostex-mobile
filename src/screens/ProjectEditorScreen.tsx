/**
 * A project's name and icon (Edit Project in its menu), as the desktop's Edit Project window has them.
 *
 * CDXC:Icons 2026-12-25 SEE-ALSO: apps/desktop/src/app/window/edit_project_modal.rs, and the DECISION in
 * packages/gx-protocol/src/project_icon.rs.
 */

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import type { ProjectIconChoice } from '../commands/ghostexCli';
import PictureShrinker, { pickSquarePicture } from '../components/common/PictureShrinker';
import { ColorDots, IconGrid } from '../components/common/LookPickers';
import SegmentedStrip from '../components/common/SegmentedStrip';
import { ProjectTile } from '../components/sessions/ProjectTile';
import { ProjectPicture, useProjectPictureUri, useSidebarInk } from '../components/sessions/rows';
import { spaceIconColor } from '../components/sessions/SpaceTabs';
import { isChosenIcon, NO_PROJECT_ICON, type GhostexProjectIcon } from '../contract/mobileSummary';
import { ProjectEditorCopy } from '../copy/projectEditor';
import { chosenIconUri, useChosenIconUri } from '../inventory/projectIcons';
import { useInventoryStore } from '../inventory/store';
import { useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { findProjectLogo, saveProjectEdit, takeRefusedEdit, type FoundLogo } from '../projects/projectEdit';
import { SPACE_COLORS, SPACE_COLOR_TILE_ICON } from '../spaces/spaceDocument';
import { SPACE_ICONS } from '../spaces/spaceIcons';
import { NoticeCard, SettingsGroup, SettingsPageScrollView, useSettingsStyles } from './settings/SettingsControls';
import { useAppearanceHeader } from './settings/useAppearanceHeader';

type Props = NativeStackScreenProps<RootStackParamList, 'ProjectEditor'>;
type Kind = 'automatic' | 'letter' | 'icon' | 'picture';

const PROJECT_ICONS = SPACE_ICONS.filter(([id]) => id !== SPACE_COLOR_TILE_ICON);
/** The first colour is the letter's own, stored as none. */
const GRAY = SPACE_COLORS[0][0];
const PREVIEW = 36;
const PICTURE_SIDE = 128;
/**
 * CDXC:Icons 2026-12-26 WHY: the picture travels as an argument of `ghostex project-icon`, and Windows starts no
 * program whose whole command line is over 32,767 characters. This leaves room for the rest of it, also when the
 * command goes through WSL.
 */
const PICTURE_MAX_CHARS = 24_000;

const KINDS: readonly Kind[] = ['automatic', 'letter', 'icon', 'picture'];

function choiceOf(icon: GhostexProjectIcon): ProjectIconChoice {
  if (icon.letter) return { kind: 'letter', color: icon.glyphColor };
  if (icon.glyph.length > 0) return { kind: 'tabler', icon: icon.glyph, color: icon.glyphColor };
  // "" while a picture kept by ref has not arrived: the page then shows it once it does, and leaves it as it is.
  if (isChosenIcon(icon)) return { kind: 'image', dataUrl: chosenIconUri(icon) };
  return { kind: 'automatic' };
}

const kindOf = (choice: ProjectIconChoice): Kind =>
  choice.kind === 'tabler' ? 'icon' : choice.kind === 'image' ? 'picture' : choice.kind;

export default function ProjectEditorScreen({ navigation, route }: Props) {
  const { machineId, projectId } = route.params;
  const appearance = useAppearanceHeader();
  const styles = useSettingsStyles();
  const ink = useSidebarInk();
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId));
  const project = useInventoryStore((state) =>
    state.inventoriesByMachineId[machineId]?.summary?.projects.find((entry) => entry.projectId === projectId),
  );
  // The list may refresh while the page is open; the page keeps what it opened on.
  const [opened] = useState(() => {
    const icon = project?.icon ?? NO_PROJECT_ICON;
    const stored = { name: project?.name ?? '', choice: choiceOf(icon), icon };
    const refused = takeRefusedEdit(machineId, projectId);
    return { ...stored, shownName: refused?.name ?? stored.name, shown: refused?.icon ?? stored.choice };
  });
  const { shown } = opened;
  const [name, setName] = useState(opened.shownName);
  const [kind, setKind] = useState<Kind>(kindOf(shown));
  const [glyph, setGlyph] = useState(shown.kind === 'tabler' ? shown.icon : PROJECT_ICONS[0][0]);
  const [color, setColor] = useState(shown.kind === 'tabler' || shown.kind === 'letter' ? shown.color : '');
  const [picture, setPicture] = useState(shown.kind === 'image' ? shown.dataUrl : '');
  const [shrinking, setShrinking] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [logo, setLogo] = useState<{ found: FoundLogo; picture: string }>({ found: { kind: 'looking' }, picture: '' });
  const chosenPicture = useChosenIconUri(opened.icon);
  const shownPicture = picture || (opened.choice.kind === 'image' ? chosenPicture : '');
  const listPicture = useProjectPictureUri({ ...opened.icon, imageDataUrl: '', chosenIconRef: '', letter: false, glyph: '' });

  const look = useCallback(async (): Promise<void> => {
    if (machine === undefined) return;
    setLogo((last) => ({ ...last, found: { kind: 'looking' } }));
    setLogo(await findProjectLogo(machine, projectId));
  }, [machine, projectId]);
  const lookRef = useRef(look);
  lookRef.current = look;
  useEffect(() => void lookRef.current(), []);

  const save = (): void => {
    const trimmed = name.trim();
    const choice: ProjectIconChoice =
      kind === 'automatic'
        ? { kind }
        : kind === 'letter'
          ? { kind, color }
          : kind === 'icon'
            ? { kind: 'tabler', icon: glyph, color }
            : { kind: 'image', dataUrl: picture };
    if (machine === undefined) return setError(ProjectEditorCopy.computerGone);
    if (trimmed.length === 0) return setError(ProjectEditorCopy.missingName);
    const icon = JSON.stringify(choice) === JSON.stringify(opened.choice) ? null : choice;
    if (icon?.kind === 'image' && icon.dataUrl.length === 0) return setError(ProjectEditorCopy.missingPicture);
    if (trimmed !== opened.name || icon !== null) {
      const again = (): void => navigation.navigate('ProjectEditor', route.params);
      void saveProjectEdit(machine, projectId, opened.name, { name: trimmed, icon }, again);
    }
    navigation.goBack();
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  const busy = shrinking !== null;
  useLayoutEffect(() => {
    navigation.setOptions({
      title: ProjectEditorCopy.title,
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ProjectEditorCopy.save}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          hitSlop={8}
          onPress={() => saveRef.current()}
          style={({ pressed }) => [
            local.save,
            { backgroundColor: pressed ? appearance.primaryFillPressed : appearance.primaryFill },
          ]}
        >
          <Text style={[local.saveLabel, { color: appearance.foreground }]}>{ProjectEditorCopy.save}</Text>
        </Pressable>
      ),
    });
  }, [appearance, busy, navigation]);

  const file = logo.found.kind === 'file' ? logo.found.file : '';
  const masked = useWasmMaskedTexts([file, name]);
  const foundLine =
    logo.found.kind === 'file'
      ? ProjectEditorCopy.found(masked(file))
      : {
          looking: ProjectEditorCopy.looking,
          builtIn: ProjectEditorCopy.builtIn,
          none: ProjectEditorCopy.noLogo,
          unknown: ProjectEditorCopy.unknown,
        }[logo.found.kind];

  const foundPicture = logo.found.kind === 'none' ? '' : logo.picture || listPicture;
  const colored = kind === 'letter' || kind === 'icon';
  const tile = (
    <ProjectTile
      title={masked(name)}
      glyph={kind === 'icon' ? glyph : ''}
      color={colored ? color : ''}
      size={PREVIEW}
      light={ink.light}
    />
  );
  const button = (label: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        local.button,
        { backgroundColor: pressed ? appearance.primaryFillPressed : appearance.primaryFill },
        disabled && local.dimmed,
      ]}
    >
      <Text style={[local.buttonLabel, { color: appearance.foreground }]}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <SettingsPageScrollView keyboardAware contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {error.length > 0 ? <NoticeCard tone="error" title={error} /> : null}
        <SettingsGroup>
          <View style={[styles.labelledControl, styles.groupedLine]}>
            <Text style={styles.labelText}>{ProjectEditorCopy.name}</Text>
            <View style={local.nameRow}>
              <ProjectPicture
                uri={kind === 'automatic' ? foundPicture : kind === 'picture' ? shownPicture : ''}
                size={PREVIEW}
                fallback={tile}
              />
              <TextInput
                accessibilityLabel={ProjectEditorCopy.name}
                keyboardAppearance={appearance.light ? 'light' : 'dark'}
                value={name}
                onChangeText={(next) => {
                  setError('');
                  setName(next);
                }}
                placeholder={ProjectEditorCopy.namePlaceholder}
                placeholderTextColor={appearance.mutedGlyph}
                maxLength={256}
                returnKeyType="done"
                style={[styles.input, local.nameInput]}
              />
            </View>
            <Text style={styles.linkDescription}>{ProjectEditorCopy.nameHint}</Text>
          </View>
          <View style={[styles.labelledControl, styles.groupedLine]}>
            <Text style={styles.labelText}>{ProjectEditorCopy.icon}</Text>
            <View style={local.kinds}>
              <SegmentedStrip
                items={KINDS.map((key) => ({ key, label: ProjectEditorCopy[key] }))}
                selected={kind}
                onSelect={(next) => {
                  setError('');
                  setKind(next);
                }}
                accessibilityLabel={ProjectEditorCopy.icon}
                dense
              />
            </View>
            {kind === 'automatic' ? (
              <>
                <Text style={styles.linkDescription}>{foundLine}</Text>
                {button(ProjectEditorCopy.lookAgain, () => void look(), logo.found.kind === 'looking')}
              </>
            ) : null}
            {colored ? (
              <ColorDots
                color={color || GRAY}
                onPick={(next) => setColor(next === GRAY ? '' : next)}
                appearance={appearance}
              />
            ) : null}
            {kind === 'icon' ? (
              <IconGrid
                all={PROJECT_ICONS}
                picked={glyph}
                onPick={setGlyph}
                color={spaceIconColor(color || GRAY, ink)}
                appearance={appearance}
              />
            ) : null}
            {kind === 'picture'
              ? button(
                  shownPicture.length > 0 ? ProjectEditorCopy.replacePicture : ProjectEditorCopy.choosePicture,
                  () => {
                    setError('');
                    void pickSquarePicture().then(setShrinking, () => setError(ProjectEditorCopy.badPicture));
                  },
                  busy,
                )
              : null}
          </View>
        </SettingsGroup>
      </SettingsPageScrollView>
      {shrinking !== null ? (
        <PictureShrinker
          source={shrinking}
          side={PICTURE_SIDE}
          maxChars={PICTURE_MAX_CHARS}
          keepsClear
          onDone={(small) => {
            setShrinking(null);
            if (small === null) setError(ProjectEditorCopy.badPicture);
            else setPicture(small);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  save: { borderRadius: 7, paddingHorizontal: 12, paddingVertical: 5 },
  saveLabel: { fontSize: 13, fontWeight: '600' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nameInput: { flex: 1 },
  // The strip brings a page's side margin of its own.
  kinds: { marginHorizontal: -12, marginVertical: 4 },
  button: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', marginTop: 4 },
  buttonLabel: { fontSize: 14, fontWeight: '500' },
  dimmed: { opacity: 0.5 },
});
