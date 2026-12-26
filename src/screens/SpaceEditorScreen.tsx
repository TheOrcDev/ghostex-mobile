/**
 * Creates or edits one Space (a Space tile's long press): its name, colour, icon and projects. The desktop's Space
 * editor has the first three; its projects are put in by dragging and from their own menus, which the phone has not,
 * so they are ticked here. What only the computer can set (an uploaded logo, following the first project) stays until
 * an icon is picked.
 *
 * The form opens on what the list already knows and saves onto the document the computer has then
 * (spaces/spacesClient.ts), so nothing waits to open and a change made on the computer meanwhile is kept.
 */

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import { Glyph } from '../chat/native/cards/icons';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { ColorDots, IconGrid } from '../components/common/LookPickers';
import { ProjectIcon, useSidebarInk } from '../components/sessions/rows';
import { spaceIconColor } from '../components/sessions/SpaceTabs';
import { SpaceEditorCopy } from '../copy/spaceEditor';
import { useInventoryStore } from '../inventory/store';
import { machineName, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { spaceChoices, type SpaceChoice } from '../spaces/spaceChoices';
import { createSpace, deleteSpace, editSpace } from '../spaces/spacesClient';
import { DEFAULT_SPACE_ICON, SPACE_COLORS } from '../spaces/spaceDocument';
import { SPACE_ICONS } from '../spaces/spaceIcons';
import { useSpacesStore } from '../spaces/store';
import {
  Caption,
  NoticeCard,
  SettingsGroup,
  SettingsPageScrollView,
  useSettingsStyles,
} from './settings/SettingsControls';
import { useAppearanceHeader } from './settings/useAppearanceHeader';
import { machineTargetFor } from './terminal-screen/session-lookups';

type Props = NativeStackScreenProps<RootStackParamList, 'SpaceEditor'>;

const choiceId = (choice: SpaceChoice): string => `${choice.key.kind}:${choice.key.id}`;

export default function SpaceEditorScreen({ navigation, route }: Props) {
  const { machineId, listMachineId, spaceId, workspaceId } = route.params;
  const appearance = useAppearanceHeader();
  const styles = useSettingsStyles();
  const ink = useSidebarInk();
  const machines = useMachinesStore((state) => state.machines);
  const machine = machines.find((entry) => entry.id === machineId);
  const summary = useInventoryStore((state) => state.inventoriesByMachineId[machineId]?.summary ?? null);
  // The list may refresh while the form is open; the form keeps what it opened on.
  const [opened] = useState(() => {
    const space = spaceId === null ? undefined : summary?.sidebarSpaces.spaces[spaceId];
    const choices = summary === null ? [] : spaceChoices(summary, workspaceId);
    return {
      choices,
      name: space?.name ?? '',
      color: space?.color ?? SPACE_COLORS[(summary?.sidebarSpaces.order.length ?? 0) % SPACE_COLORS.length][0],
      icon: space?.icon ?? DEFAULT_SPACE_ICON,
      look:
        space?.iconSource === 'firstProject'
          ? ('project' as const)
          : space?.logo !== undefined || space?.logoRef !== undefined
            ? ('logo' as const)
            : ('icon' as const),
      members: new Set(choices.filter((choice) => spaceId !== null && choice.spaceId === spaceId).map(choiceId)),
    };
  });
  const [name, setName] = useState(opened.name);
  const [color, setColor] = useState<string>(opened.color);
  const [pickedIcon, setPickedIcon] = useState<string | null>(null);
  const [members, setMembers] = useState<ReadonlySet<string>>(opened.members);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  const [deleteAsked, setDeleteAsked] = useState(false);
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  // The card with what went wrong stands on top of the form.
  useEffect(() => {
    if (error !== null) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [error]);

  const shownIcon = pickedIcon ?? (opened.look === 'icon' ? opened.icon : null);
  const dirty =
    name !== opened.name ||
    color !== opened.color ||
    pickedIcon !== null ||
    members.size !== opened.members.size ||
    [...members].some((id) => !opened.members.has(id));
  const doneRef = useRef(false);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (!dirtyRef.current || doneRef.current) return;
        event.preventDefault();
        setLeaving({ go: () => navigation.dispatch(event.data.action) });
      }),
    [navigation],
  );

  /** Runs one change on the computer, then shows the list with it. */
  const run = async (what: 'save' | 'delete', failed: string, work: () => Promise<string | null>): Promise<void> => {
    setBusy(what);
    setError(null);
    try {
      const shown = await work();
      const store = useInventoryStore.getState();
      const record = useMachinesStore.getState().machines.find((entry) => entry.id === machineId);
      // The list reads the change before the form closes; a slow computer's shows it at its next refresh.
      if (record !== undefined) {
        await Promise.race([
          store.refreshMachineFresh(record).catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, 4000)),
        ]);
      }
      if (shown !== null) useSpacesStore.getState().selectSpace(listMachineId, shown);
      doneRef.current = true;
      navigation.goBack();
    } catch (failure) {
      setBusy(null);
      setError({ title: failed, detail: failure instanceof Error ? failure.message : String(failure) });
    }
  };

  const save = async (): Promise<void> => {
    const failed = spaceId === null ? SpaceEditorCopy.createFailed : SpaceEditorCopy.saveFailed;
    const target = machineTargetFor(machineId);
    if (name.trim().length === 0 || target === null) {
      setError({ title: failed, detail: target === null ? SpaceEditorCopy.computerGone : SpaceEditorCopy.missingName });
      return;
    }
    const keysOf = (keep: (id: string) => boolean) =>
      opened.choices.filter((choice) => keep(choiceId(choice))).map((choice) => choice.key);
    const edit = {
      name,
      color,
      icon: pickedIcon,
      added: keysOf((id) => members.has(id) && !opened.members.has(id)),
      removed: keysOf((id) => !members.has(id) && opened.members.has(id)),
    };
    await run('save', failed, async () => {
      if (spaceId === null) return createSpace(target, edit, workspaceId);
      if (dirty) await editSpace(target, spaceId, edit);
      return null;
    });
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  const remove = async (): Promise<void> => {
    setDeleteAsked(false);
    const target = machineTargetFor(machineId);
    if (spaceId === null) return;
    if (target === null) {
      setError({ title: SpaceEditorCopy.deleteFailed, detail: SpaceEditorCopy.computerGone });
      return;
    }
    await run('delete', SpaceEditorCopy.deleteFailed, async () => {
      await deleteSpace(target, spaceId);
      return null;
    });
  };

  useLayoutEffect(() => {
    const label = spaceId === null ? SpaceEditorCopy.create : SpaceEditorCopy.save;
    navigation.setOptions({
      title: spaceId === null ? SpaceEditorCopy.createTitle : SpaceEditorCopy.editTitle,
      // The swipe back has no question to answer: with changes, the header's back button asks.
      gestureEnabled: !dirty,
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: busy !== null, busy: busy === 'save' }}
          disabled={busy !== null}
          hitSlop={8}
          onPress={() => void saveRef.current()}
          style={({ pressed }) => [
            local.save,
            { backgroundColor: pressed ? appearance.primaryFillPressed : appearance.primaryFill },
          ]}
        >
          {busy === 'save' ? <ActivityIndicator size="small" color={appearance.muted} /> : null}
          <Text style={[local.saveLabel, { color: appearance.foreground }]}>{label}</Text>
        </Pressable>
      ),
    });
  }, [appearance, busy, dirty, navigation, spaceId]);

  const computerName = machine === undefined ? '' : machineName(machine);
  const masked = useWasmMaskedTexts([
    ...opened.choices.flatMap((choice) => [choice.name, choice.projectNames.join(', '), choice.spaceName ?? '']),
    opened.name,
    computerName,
    error?.detail ?? '',
  ]);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <SettingsPageScrollView
        keyboardAware
        scrollRef={scroll}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
      >
        {error !== null ? (
          <NoticeCard tone="error" title={error.title} detail={masked(error.detail)} alreadyMasked />
        ) : null}

        <SettingsGroup>
          <View style={[styles.labelledControl, styles.groupedLine]}>
            <Text style={styles.labelText}>{SpaceEditorCopy.name}</Text>
            <TextInput
              accessibilityLabel={SpaceEditorCopy.name}
              keyboardAppearance={appearance.light ? 'light' : 'dark'}
              value={name}
              onChangeText={(next) => {
                setError(null);
                setName(next);
              }}
              placeholder={SpaceEditorCopy.namePlaceholder}
              placeholderTextColor={appearance.mutedGlyph}
              maxLength={256}
              returnKeyType="done"
              style={styles.input}
            />
          </View>
          <View style={[styles.labelledControl, styles.groupedLine]}>
            <Text style={styles.labelText}>{SpaceEditorCopy.color}</Text>
            <ColorDots color={color} onPick={setColor} appearance={appearance} />
          </View>
          <View style={[styles.labelledControl, styles.groupedLine]}>
            <Text style={styles.labelText}>{SpaceEditorCopy.icon}</Text>
            {shownIcon === null ? (
              <Text style={styles.linkDescription}>
                {opened.look === 'logo' ? SpaceEditorCopy.keepsLogo : SpaceEditorCopy.followsProject}
              </Text>
            ) : null}
            <IconGrid
              all={SPACE_ICONS}
              picked={shownIcon}
              onPick={(id) => setPickedIcon(id === opened.icon && opened.look === 'icon' ? null : id)}
              color={spaceIconColor(color, ink)}
              appearance={appearance}
            />
          </View>
        </SettingsGroup>

        <Text accessibilityRole="header" style={styles.sectionHeader}>
          {machines.length > 1 && computerName.length > 0
            ? SpaceEditorCopy.projectsOn(masked(computerName))
            : SpaceEditorCopy.projects}
        </Text>
        <Caption>{opened.choices.length === 0 ? SpaceEditorCopy.noProjects : SpaceEditorCopy.projectsHint}</Caption>
        {opened.choices.length > 0 ? (
          <SettingsGroup>
            {opened.choices.map((choice, index) => {
              const id = choiceId(choice);
              const on = members.has(id);
              const elsewhere = !on && choice.spaceId !== undefined && choice.spaceId !== spaceId;
              const detail = [
                choice.projectNames.length > 0 ? masked(choice.projectNames.join(', ')) : '',
                elsewhere ? SpaceEditorCopy.inSpace(masked(choice.spaceName ?? '')) : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <Pressable
                  key={id}
                  accessibilityRole="checkbox"
                  accessibilityLabel={masked(choice.name)}
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    const next = new Set(members);
                    if (!next.delete(id)) next.add(id);
                    setMembers(next);
                  }}
                  style={({ pressed }) => [
                    index > 0 && styles.groupedLine,
                    local.project,
                    pressed && styles.rowPressed,
                  ]}
                >
                  {choice.project !== undefined ? (
                    <ProjectIcon icon={choice.project.icon} title={masked(choice.name)} size={20} />
                  ) : (
                    <Glyph name="folder" size={20} color={appearance.muted} />
                  )}
                  <View style={local.projectText}>
                    <Text style={[local.projectName, { color: appearance.foreground }]} numberOfLines={1}>
                      {masked(choice.name)}
                    </Text>
                    {detail.length > 0 ? (
                      <Text style={styles.linkDescription} numberOfLines={1}>
                        {detail}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={[
                      local.check,
                      { borderColor: on ? appearance.accent : appearance.mutedGlyph },
                      on && { backgroundColor: appearance.accent },
                    ]}
                  >
                    {on ? <Glyph name="check" size={14} color={appearance.accentForeground} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </SettingsGroup>
        ) : null}

        {spaceId !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy !== null, busy: busy === 'delete' }}
            disabled={busy !== null}
            onPress={() => setDeleteAsked(true)}
            style={({ pressed }) => [
              local.delete,
              { backgroundColor: pressed ? appearance.dangerFillPressed : appearance.dangerFill },
            ]}
          >
            {busy === 'delete' ? <ActivityIndicator size="small" color={appearance.danger} /> : null}
            <Text style={[local.deleteLabel, { color: appearance.danger }]}>{SpaceEditorCopy.delete}</Text>
          </Pressable>
        ) : null}
      </SettingsPageScrollView>

      <ConfirmDialog
        visible={deleteAsked}
        title={SpaceEditorCopy.deleteAsk}
        body={SpaceEditorCopy.deleteDetail}
        confirmLabel={SpaceEditorCopy.delete}
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setDeleteAsked(false)}
      />
      <ConfirmDialog
        visible={leaving !== null}
        title={SpaceEditorCopy.leaveAsk}
        body={spaceId === null ? SpaceEditorCopy.leaveNew : SpaceEditorCopy.leaveDetail(masked(opened.name))}
        confirmLabel={SpaceEditorCopy.leave}
        cancelLabel={SpaceEditorCopy.keepEditing}
        destructive
        onConfirm={() => {
          const then = leaving?.go;
          setLeaving(null);
          doneRef.current = true;
          then?.();
        }}
        onCancel={() => setLeaving(null)}
      />
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  save: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  saveLabel: { fontSize: 13, fontWeight: '600' },
  project: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  projectText: { flex: 1, minWidth: 0, gap: 2 },
  projectName: { fontSize: 15 },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  delete: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: 9,
    marginTop: 12,
  },
  deleteLabel: { fontSize: 15, fontWeight: '600' },
});
