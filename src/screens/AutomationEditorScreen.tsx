/**
 * Creates or edits one automation (Automations › + and an automation's Edit), with the desktop form's fields that fit
 * a phone: name, prompt, project, agent, schedule, mode and Enabled. The rest of the definition (an event trigger, a
 * custom cron expression, the chat a thread runs in, Report to, model and effort) stays as it was
 * (automations/draft.ts). Save is in the header, as in the Agents Hub's editor.
 */

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { saveAutomation } from '../automations/client';
import {
  automationDefinitionFromDraft,
  draftFromAutomation,
  draftTimezone,
  newAutomationDraft,
  newAutomationId,
  repeatUsesTime,
  type AutomationDraft,
  type RepeatPreset,
} from '../automations/draft';
import { describeSchedule } from '../automations/model';
import { announceAutomationSaved } from '../automations/saved';
import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { showDateTimePicker } from '../components/common/dialog/alert';
import { phoneClock } from '../components/common/dialog/DateTimeWheelSheet';
import { AutomationEditorCopy } from '../copy/automationEditor';
import type { RootStackParamList } from '../navigation/types';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SegmentedRow,
  SettingsGroup,
  SettingsPageScrollView,
  ToggleRow,
  useSettingsStyles,
} from './settings/SettingsControls';
import { useAppearanceHeader } from './settings/useAppearanceHeader';
import { machineTargetFor } from './terminal-screen/session-lookups';

type Props = NativeStackScreenProps<RootStackParamList, 'AutomationEditor'>;

const HOUR_MS = 3_600_000;
const FURTHEST_MS = 180 * 24 * HOUR_MS;
const REPEATS: readonly Exclude<RepeatPreset, 'saved'>[] = [
  'every5m',
  'every15m',
  'every30m',
  'hourly',
  'every6h',
  'every12h',
  'daily',
  'weekdays',
  'weekly',
];

/** "09:00" as a moment today, for the wheels and for this phone's way of writing a time. */
function timeToday(time: string): Date {
  const [hour, minute] = time.split(':').map(Number);
  const date = new Date();
  date.setHours(Number.isFinite(hour) ? hour : 9, Number.isFinite(minute) ? minute : 0, 0, 0);
  return date;
}

function wireTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function runAtLabel(iso: string): string {
  const at = new Date(iso);
  const day = at.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
  return `${day}, ${phoneClock(at)}`;
}

/** The first thing still missing, in the order the form asks for it. */
function problemWith(draft: AutomationDraft): string | null {
  if (draft.name.trim().length === 0) return AutomationEditorCopy.missingName;
  if (draft.prompt.trim().length === 0) return AutomationEditorCopy.missingPrompt;
  if (draft.projectId.length === 0) return AutomationEditorCopy.missingProject;
  if (draft.agentId.length === 0) return AutomationEditorCopy.missingAgent;
  if (draft.timing === 'once') {
    if (draft.runAt === null) return AutomationEditorCopy.missingTime;
    if (draft.enabled && !(Date.parse(draft.runAt) > Date.now())) return AutomationEditorCopy.pastTime;
  }
  return null;
}

export default function AutomationEditorScreen({ navigation, route }: Props) {
  const { machineId, automation, agents, projects, projectId, defaultAgentId } = route.params;
  const appearance = useAppearanceHeader();
  const styles = useSettingsStyles();
  const [first] = useState<AutomationDraft>(() => {
    if (automation !== null) return draftFromAutomation(automation);
    // One project to pick from is picked; with more, the scope the list shows is the choice, or none.
    const project =
      projects.find((entry) => entry.projectId === projectId) ?? (projects.length === 1 ? projects[0] : undefined);
    const agent = agents.find((entry) => entry.agentId === defaultAgentId) ?? agents[0];
    return newAutomationDraft(agent?.agentId ?? '', project?.projectId ?? '', project?.canUseWorktrees ?? true);
  });
  const [draft, setDraft] = useState(first);
  const [newId] = useState(newAutomationId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  // The card with what went wrong stands on top of the form.
  useEffect(() => {
    if (error !== null) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [error]);
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const change = (next: Partial<AutomationDraft>): void => {
    setError(null);
    setDraft((was) => ({ ...was, ...next }));
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(first);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const savedRef = useRef(false);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (!dirtyRef.current || savedRef.current) return;
        event.preventDefault();
        setLeaving({ go: () => navigation.dispatch(event.data.action) });
      }),
    [navigation],
  );

  const project = projects.find((entry) => entry.projectId === draft.projectId);
  // A project without worktrees runs in its own folder, so there is no mode to pick.
  const worktrees = project === undefined || project.canUseWorktrees;

  const save = async (): Promise<void> => {
    const problem = problemWith(draft);
    const sent = { ...draft, mode: draft.mode === 'worktree' && !worktrees ? ('local' as const) : draft.mode };
    const definition = problem === null ? automationDefinitionFromDraft(sent, automation, newId) : null;
    if (definition === null) {
      setError(problem ?? AutomationEditorCopy.missingTime);
      return;
    }
    const target = machineTargetFor(machineId);
    if (target === null) {
      setError(AutomationEditorCopy.computerGone);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const state = await saveAutomation(
        target,
        { projectId: draft.projectId, ...(project !== undefined ? { projectPath: project.path } : {}) },
        definition,
      );
      savedRef.current = true;
      announceAutomationSaved({
        machineId,
        state,
        movedFrom: automation !== null && first.projectId !== draft.projectId,
      });
      navigation.goBack();
    } catch (failure) {
      setSaving(false);
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  useLayoutEffect(() => {
    const label = automation === null ? AutomationEditorCopy.create : AutomationEditorCopy.save;
    navigation.setOptions({
      title: automation === null ? AutomationEditorCopy.createTitle : AutomationEditorCopy.editTitle,
      // The swipe back has no question to answer: with changes, the header's back button asks.
      gestureEnabled: !dirty,
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: saving, busy: saving }}
          disabled={saving}
          hitSlop={8}
          onPress={() => void saveRef.current()}
          style={({ pressed }) => [
            local.save,
            { backgroundColor: pressed ? appearance.primaryFillPressed : appearance.primaryFill },
          ]}
        >
          {saving ? <ActivityIndicator size="small" color={appearance.muted} /> : null}
          <Text style={[local.saveLabel, { color: appearance.foreground }]}>{label}</Text>
        </Pressable>
      ),
    });
  }, [appearance, automation, dirty, navigation, saving]);

  /*
   * CDXC:ScreenshotMode 2026-12-25 WHY: a field that can be typed in draws its own text, which no mask reaches. In
   * Broadcast mode a saved prompt shows masked until it is tapped, as the Agents Hub's editor covers a file.
   */
  const broadcasting = useBroadcastMode();
  const [promptShown, setPromptShown] = useState(false);
  const promptCovered = broadcasting && !promptShown && automation !== null;
  const masked = useWasmMaskedTexts([
    ...projects.map((entry) => entry.label),
    error ?? '',
    promptCovered ? draft.prompt : '',
  ]);

  const savedSchedule = automation?.schedule;
  const repeatOptions = [
    // What the presets can't say stays pickable as it is.
    ...(first.repeat === 'saved' && savedSchedule !== undefined
      ? [{ value: 'saved' as RepeatPreset, label: describeSchedule(savedSchedule) }]
      : []),
    ...REPEATS.map((value) => ({ value: value as RepeatPreset, label: AutomationEditorCopy.repeats[value] })),
  ];
  const zone = draftTimezone(automation);
  const foreignZone =
    draft.timing === 'repeat' &&
    repeatUsesTime(draft.repeat) &&
    zone !== 'local' &&
    zone !== Intl.DateTimeFormat().resolvedOptions().timeZone;

  const pickTime = (): void =>
    showDateTimePicker({
      title: AutomationEditorCopy.time,
      timeOnly: true,
      value: timeToday(draft.time),
      min: new Date(),
      max: new Date(),
      onSet: (picked) => change({ time: wireTime(picked) }),
    });
  const pickRunAt = (): void => {
    const now = Date.now();
    const saved = draft.runAt === null ? Number.NaN : Date.parse(draft.runAt);
    showDateTimePicker({
      title: AutomationEditorCopy.runAt,
      value: new Date(saved > now ? saved : now + HOUR_MS),
      min: new Date(now),
      max: new Date(now + FURTHEST_MS),
      onSet: (picked) => change({ runAt: picked.toISOString() }),
    });
  };

  const fieldLabel = (text: string) => <Text style={styles.labelText}>{text}</Text>;
  /** A choice the phone shows and keeps, with where to change it. */
  const fixedChoice = (label: string, value: string, note: string) => (
    <View style={[styles.labelledControl, styles.groupedLine, local.fixed]}>
      {fieldLabel(label)}
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.linkDescription}>{note}</Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <SettingsPageScrollView
        keyboardAware
        scrollRef={scroll}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
      >
        {error !== null ? (
          <NoticeCard tone="error" title={AutomationEditorCopy.saveFailed} detail={masked(error)} alreadyMasked />
        ) : null}

        <SettingsGroup>
          <View style={[styles.labelledControl, styles.groupedLine]}>
            {fieldLabel(AutomationEditorCopy.name)}
            <TextInput
              accessibilityLabel={AutomationEditorCopy.name}
              keyboardAppearance={appearance.light ? 'light' : 'dark'}
              value={draft.name}
              onChangeText={(name) => change({ name })}
              placeholder={AutomationEditorCopy.namePlaceholder}
              placeholderTextColor={appearance.mutedGlyph}
              returnKeyType="done"
              style={styles.input}
            />
          </View>
          <View style={[styles.labelledControl, styles.groupedLine]}>
            {fieldLabel(AutomationEditorCopy.prompt)}
            {promptCovered ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint={AutomationEditorCopy.promptCovered}
                onPress={() => setPromptShown(true)}
                style={[styles.input, local.prompt]}
              >
                <Text style={[local.promptText, { color: appearance.foreground }]} numberOfLines={5}>
                  {masked(draft.prompt)}
                </Text>
                <Text style={styles.linkDescription}>{AutomationEditorCopy.promptCovered}</Text>
              </Pressable>
            ) : (
              <TextInput
                accessibilityLabel={AutomationEditorCopy.prompt}
                keyboardAppearance={appearance.light ? 'light' : 'dark'}
                value={draft.prompt}
                onChangeText={(prompt) => change({ prompt })}
                placeholder={AutomationEditorCopy.promptPlaceholder}
                placeholderTextColor={appearance.mutedGlyph}
                multiline
                textAlignVertical="top"
                style={[styles.input, local.prompt, local.promptText]}
              />
            )}
          </View>
        </SettingsGroup>

        <SettingsGroup>
          <PickerRow
            label={AutomationEditorCopy.project}
            sheetTitle={AutomationEditorCopy.chooseProject}
            unset={AutomationEditorCopy.chooseProject}
            value={draft.projectId}
            options={projects.map((entry) => ({ value: entry.projectId, label: masked(entry.label) }))}
            onChange={(next) => {
              const picked = projects.find((entry) => entry.projectId === next);
              // A new one starts in a worktree wherever the project can have them, as on the desktop.
              const mode =
                automation === null && picked !== undefined && !worktrees && picked.canUseWorktrees
                  ? 'worktree'
                  : draft.mode;
              change({ projectId: next, mode });
            }}
          />
          <PickerRow
            label={AutomationEditorCopy.agent}
            sheetTitle={AutomationEditorCopy.chooseAgent}
            unset={AutomationEditorCopy.chooseAgent}
            value={draft.agentId}
            options={agents.map((entry) => ({ value: entry.agentId, label: entry.label }))}
            onChange={(agentId) => change({ agentId })}
          />
        </SettingsGroup>

        <SettingsGroup>
          {draft.timing === 'event' && savedSchedule !== undefined ? (
            fixedChoice(AutomationEditorCopy.trigger, describeSchedule(savedSchedule), AutomationEditorCopy.triggerNote)
          ) : (
            <SegmentedRow
              label={AutomationEditorCopy.timing}
              value={draft.timing}
              options={(['repeat', 'once'] as const).map((value) => ({
                value,
                label: AutomationEditorCopy.timings[value],
              }))}
              onChange={(timing) => change({ timing })}
            />
          )}
          {draft.timing === 'repeat' ? (
            <PickerRow
              label={AutomationEditorCopy.repeat}
              value={draft.repeat}
              options={repeatOptions}
              onChange={(repeat) => change({ repeat })}
            />
          ) : null}
          {draft.timing === 'repeat' && draft.repeat === 'weekly' ? (
            <PickerRow
              label={AutomationEditorCopy.weekday}
              value={draft.weekday}
              options={AutomationEditorCopy.weekdays.map((label, value) => ({ value, label }))}
              onChange={(weekday) => change({ weekday })}
            />
          ) : null}
          {draft.timing === 'repeat' && repeatUsesTime(draft.repeat) ? (
            <LinkRow
              title={AutomationEditorCopy.time}
              value={phoneClock(timeToday(draft.time))}
              choices
              onPress={pickTime}
            />
          ) : null}
          {draft.timing === 'once' ? (
            <LinkRow
              title={AutomationEditorCopy.runAt}
              value={draft.runAt === null ? AutomationEditorCopy.pickTime : runAtLabel(draft.runAt)}
              choices
              onPress={pickRunAt}
            />
          ) : null}
        </SettingsGroup>
        {foreignZone ? <Caption>{AutomationEditorCopy.timeZone(zone)}</Caption> : null}

        <SettingsGroup>
          {draft.mode === 'thread' ? (
            fixedChoice(AutomationEditorCopy.mode, AutomationEditorCopy.modes.thread, AutomationEditorCopy.threadNote)
          ) : worktrees ? (
            <SegmentedRow
              label={AutomationEditorCopy.mode}
              value={draft.mode}
              options={(['worktree', 'local'] as const).map((value) => ({
                value,
                label: AutomationEditorCopy.modes[value],
              }))}
              onChange={(mode) => change({ mode })}
            />
          ) : null}
          <ToggleRow
            label={AutomationEditorCopy.enabled}
            value={draft.enabled}
            onValueChange={(enabled) => change({ enabled })}
          />
        </SettingsGroup>
      </SettingsPageScrollView>

      <ConfirmDialog
        visible={leaving !== null}
        title={AutomationEditorCopy.leaveAsk}
        body={automation === null ? AutomationEditorCopy.leaveNew : AutomationEditorCopy.leaveDetail(automation.name)}
        confirmLabel={AutomationEditorCopy.leave}
        cancelLabel={AutomationEditorCopy.keepEditing}
        destructive
        onConfirm={() => {
          const then = leaving?.go;
          setLeaving(null);
          savedRef.current = true;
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
  fixed: { gap: 4 },
  prompt: { minHeight: 120, maxHeight: 260, paddingTop: 10, paddingBottom: 10, gap: 6 },
  promptText: { fontSize: 14, lineHeight: 20 },
});
