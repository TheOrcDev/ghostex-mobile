/**
 * Send Bug / Feedback on the phone: the computer's pop-up (apps/desktop/src/app/window/feedback_modal/)
 * as a screen. GitHub username on top, the message and its screenshots, the "Collect details with AI to
 * help the developer" switch while a computer is connected, then the Review step that shows the exact issue
 * before it is posted.
 *
 * CDXC:Feedback 2026-10-16 DECISION:
 * User: "Yes, add it to the phone" (asked whether the phone, which had no feedback form, gets Send
 * Bug / Feedback). The phone's form matches the computer's: required GitHub username on top (same
 * shape check, remembered), the message, up to five screenshots picked from the photo library or
 * pasted, and the Review step with "Reported by @name" at the top. It posts to the feedback relay
 * itself (src/feedback/feedbackRelay.ts), so it works with no computer connected; the agent switch
 * shows only while one is, and Start Agent has that computer's gxserver start the feedback agent and
 * opens its chat. The row sits in the Sessions screen's app menu after Settings, since the phone's
 * menu has no Join Discord row.
 *
 * CDXC:Feedback 2026-11-20 DECISION:
 * User: "we need to recommend to people that they update to the latest version before they can post a bug using the Send Bug thingy. If they're not on the latest version, ask them to please upgrade before sending it, to make sure the issue isn't fixed on latest." While the phone knows of a newer app, or a downloaded over-the-air update waits for a restart (the Sessions screen's Update button, src/updates/updateNotice.ts), the form's top says so with an Update now button, and Review / Start Agent turn secondary. Nothing shows while that is unknown (offline, never checked).
 * SEE-ALSO: server/src/feedback/ (the draft rules, the relay post and the feedback agent),
 * src/feedback/ (the phone's copies of those rules), apps/desktop/src/app/window/feedback_modal/.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, type RouteProp, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { chatMachineLink, unreachableMessage } from '../chat/rust/machine-link';
import { ErrorBanner } from '../addProject/primitives';
import ActionSheet, { type ActionSheetItem } from '../components/common/ActionSheet';
import { SetupButton } from '../components/onboarding/SetupPrimitives';
import { FeedbackCopy } from '../copy';
import {
  crashReportText,
  crashSummary,
  crashTimeLabel,
  deleteCrashReport,
  listCrashReports,
  messageWithCrashReport,
  type StoredCrashReport,
} from '../feedback/crashReports';
import {
  feedbackAgentChoice,
  type FeedbackAgentOption,
  type FeedbackAgentOptions,
  type FeedbackAgentPick,
  normalizedPick,
  parseFeedbackAgentOptions,
  readFeedbackAgentPick,
  storeFeedbackAgentPick,
} from '../feedback/feedbackAgent';
import { draftBody, draftTitle, githubUsername } from '../feedback/feedbackDraft';
import {
  FEEDBACK_MAX_IMAGES,
  type FeedbackImage,
  pasteFeedbackImage,
  pickFeedbackImages,
  withoutImage,
} from '../feedback/feedbackImages';
import { feedbackClient, feedbackFooter, feedbackRequest, sendFeedback } from '../feedback/feedbackRelay';
import { installedAppVersion } from '../updates/androidSelfUpdate';
import { takeUpdateAction, useUpdateAction } from '../updates/updateNotice';
import { useInventoryStore } from '../inventory/store';
import { machineName, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { useTerminalStore } from '../terminal/sessions';
import { GhostexPalette, GhostexRadii } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import { readableSecondaryText } from '../theme/sidebarAppearance';
import { Caption, SettingsScreenLayout, ToggleRow, useSettingsStyles } from './settings/SettingsControls';
import { Masked } from '../broadcast/Masked';

/** The GitHub username the last feedback named. */
const GITHUB_USERNAME_KEY = 'feedback.githubUsername.v1';
/** Reading the computer's agents for the Agent row. */
const AGENT_OPTIONS_TIMEOUT_MS = 15_000;
/** Starting the agent uploads the same screenshots a send does. */
const START_AGENT_TIMEOUT_MS = 180_000;

type Step =
  | { kind: 'compose' }
  | { kind: 'review'; title: string; body: string }
  | { kind: 'sent'; issueNumber: number; issueUrl: string };

export default function FeedbackScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'Feedback'>>();
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const local = useMemo(() => createStyles(appearance), [appearance]);

  const machineId = route.params?.machineId;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId));
  const connected = useInventoryStore((state) => {
    if (machineId === undefined) return false;
    const inventory = state.inventoriesByMachineId[machineId];
    return (
      inventory !== undefined &&
      inventory.hasLoaded &&
      !inventory.fromCache &&
      inventory.summary !== null &&
      inventory.lastError === null
    );
  });

  const updateAction = useUpdateAction();
  const [step, setStep] = useState<Step>({ kind: 'compose' });
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState('');
  const [images, setImages] = useState<FeedbackImage[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [collectWithAgent, setCollectWithAgent] = useState(route.params?.collectWithAgent !== false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The crash report attached to this issue, as stored and as the cleaned text it adds. */
  const [crash, setCrash] = useState<{ report: StoredCrashReport; text: string } | null>(null);
  /** The newest stored report, offered as "Attach Crash Report" while none is attached. */
  const [storedCrash, setStoredCrash] = useState<StoredCrashReport | null>(null);
  const [showCrash, setShowCrash] = useState(false);
  const crashReportId = route.params?.crashReportId;
  /** The computer's agents for the Agent row; null while unknown or when its Ghostex has no list. */
  const [agentOptions, setAgentOptions] = useState<FeedbackAgentOptions | null>(null);
  const [agentPick, setAgentPick] = useState<FeedbackAgentPick | null>(null);
  /** The open sheet: the agents, or one agent's models. */
  const [agentSheet, setAgentSheet] = useState<{ kind: 'agents' } | { kind: 'models'; agent: FeedbackAgentOption } | null>(
    null,
  );
  const [showAgentInfo, setShowAgentInfo] = useState(false);

  useEffect(() => {
    void AsyncStorage.getItem(GITHUB_USERNAME_KEY)
      .then((stored) => {
        if (stored !== null) setUsername((current) => (current.length === 0 ? stored : current));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void readFeedbackAgentPick().then(setAgentPick);
  }, []);

  useEffect(() => {
    if (!connected || machine === undefined) return;
    let current = true;
    void (async () => {
      const link = chatMachineLink(machine);
      if ((await link.route()) !== 'socket') return;
      const sent = await link.request('feedbackAgentOptions', {}, AGENT_OPTIONS_TIMEOUT_MS);
      // An older computer has no list: the row stays hidden and the computer picks the agent.
      if (!current || sent.kind !== 'answered' || sent.answer.error !== null) return;
      setAgentOptions(parseFeedbackAgentOptions(sent.answer.result));
    })().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [connected, machine]);

  const agentChoice = agentOptions === null ? null : feedbackAgentChoice(agentOptions, agentPick);
  const pickAgent = useCallback(
    (pick: FeedbackAgentPick | null) => {
      const stored = agentOptions === null ? pick : normalizedPick(agentOptions, pick);
      setAgentPick(stored);
      storeFeedbackAgentPick(stored);
      setAgentSheet(null);
    },
    [agentOptions],
  );

  const attachCrash = useCallback((report: StoredCrashReport) => {
    setCrash({ report, text: crashReportText(report) });
    setMessage((current) => (current.trim().length === 0 ? crashSummary(report) : current));
  }, []);

  useEffect(() => {
    void listCrashReports()
      .then((reports) => {
        const requested = reports.find((report) => report.id === crashReportId);
        if (requested !== undefined) attachCrash(requested);
        setStoredCrash(reports[0] ?? null);
      })
      .catch(() => undefined);
  }, [attachCrash, crashReportId]);

  /** What the issue says after the reporter line: the message, then the cleaned crash report. */
  const fullMessage = crash === null ? message : messageWithCrashReport(message, crash.text);
  const forgetCrash = useCallback(() => {
    if (crash !== null) void deleteCrashReport(crash.report.id).catch(() => undefined);
  }, [crash]);

  const name = githubUsername(username);
  const withAgent = collectWithAgent && connected && machine !== undefined;
  const canContinue = !busy && typeof name === 'string' && message.trim().length > 0;
  const footer = useMemo(() => feedbackFooter(feedbackClient()), []);

  const remember = useCallback(() => {
    if (typeof name === 'string') void AsyncStorage.setItem(GITHUB_USERNAME_KEY, name).catch(() => undefined);
  }, [name]);

  const addImages = useCallback(
    async (source: 'library' | 'clipboard') => {
      setImageError(null);
      try {
        const outcome = source === 'library' ? await pickFeedbackImages(images) : await pasteFeedbackImage(images);
        setImages(outcome.images);
        setImageError(outcome.error);
      } catch (caught) {
        setImageError(caught instanceof Error ? caught.message : String(caught));
      }
    },
    [images],
  );

  const review = useCallback(() => {
    if (!canContinue || typeof name !== 'string') return;
    remember();
    setError(null);
    setStep({ kind: 'review', title: draftTitle(message), body: draftBody(fullMessage, name) });
  }, [canContinue, fullMessage, message, name, remember]);

  const startAgent = useCallback(async () => {
    if (!canContinue || typeof name !== 'string' || machine === undefined) return;
    remember();
    setBusy(true);
    setError(null);
    try {
      const link = chatMachineLink(machine);
      if ((await link.route()) !== 'socket') {
        setError(FeedbackCopy.agentUnsupported(machineName(machine)));
        return;
      }
      const sent = await link.request(
        'startFeedbackAgent',
        {
          app: 'mobile',
          message: fullMessage.trim(),
          githubUsername: name,
          images: images.map((image) => ({ name: image.name, dataBase64: image.dataBase64 })),
          ...(agentChoice?.picked === true
            ? {
                agentId: agentChoice.agent.agentId,
                ...(agentChoice.model !== null ? { model: agentChoice.model.value } : {}),
              }
            : {}),
        },
        START_AGENT_TIMEOUT_MS,
      );
      if (sent.kind !== 'answered') {
        setError(unreachableMessage(machineName(machine)));
        return;
      }
      if (sent.answer.error !== null) {
        setError(sent.answer.error.message);
        return;
      }
      const result = (sent.answer.result ?? {}) as { projectId?: unknown; sessionId?: unknown };
      if (typeof result.sessionId !== 'string' || typeof result.projectId !== 'string') {
        setError(FeedbackCopy.agentNoSession);
        return;
      }
      forgetCrash();
      const sessionKey = useTerminalStore.getState().openChatTab(machine, {
        sessionId: result.sessionId,
        projectId: result.projectId,
        title: 'Bug / Feedback',
      });
      navigation.replace('Terminal', { sessionKey, machineId: machine.id, title: 'Bug / Feedback' });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }, [agentChoice, canContinue, forgetCrash, fullMessage, images, machine, name, navigation, remember]);

  const send = useCallback(async () => {
    if (
      step.kind !== 'review' ||
      typeof name !== 'string' ||
      step.title.trim().length === 0 ||
      step.body.trim().length === 0
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const issue = await sendFeedback(feedbackRequest(step.title, step.body, images, name));
      forgetCrash();
      setStep({ kind: 'sent', ...issue });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }, [forgetCrash, images, name, step]);

  const input = [styles.input, local.input];
  const multiline = [styles.input, local.input, local.multiline];

  if (step.kind === 'sent') {
    return (
      <SettingsScreenLayout>
        <Text style={[styles.linkTitle, local.heading]}>{FeedbackCopy.sentTitle}</Text>
        <Caption>{FeedbackCopy.sentBody(step.issueNumber)}</Caption>
        <Caption>{step.issueUrl}</Caption>
        <View style={local.buttons}>
          <SetupButton label={FeedbackCopy.done} onPress={() => navigation.goBack()} style={local.button} />
          <SetupButton
            label={FeedbackCopy.openIssue}
            variant="primary"
            onPress={() => void Linking.openURL(step.issueUrl)}
            style={local.button}
          />
        </View>
      </SettingsScreenLayout>
    );
  }

  if (step.kind === 'review') {
    const canSend = !busy && step.title.trim().length > 0 && step.body.trim().length > 0;
    return (
      <SettingsScreenLayout intro={FeedbackCopy.reviewIntro}>
        <Text style={styles.cardLabel}>{FeedbackCopy.issueTitleLabel}</Text>
        <TextInput
          keyboardAppearance={appearance.light ? 'light' : 'dark'}
          style={input}
          value={step.title}
          onChangeText={(title) => setStep({ ...step, title })}
          editable={!busy}
          placeholderTextColor={appearance.muted}
        />
        <Text style={[styles.cardLabel, local.spaced]}>{FeedbackCopy.issueBodyLabel}</Text>
        <TextInput
          keyboardAppearance={appearance.light ? 'light' : 'dark'}
          style={[...multiline, local.body]}
          value={step.body}
          onChangeText={(body) => setStep({ ...step, body })}
          editable={!busy}
          multiline
          textAlignVertical="top"
          placeholderTextColor={appearance.muted}
        />
        <Caption>{FeedbackCopy.added(images.length, footer)}</Caption>
        {error !== null ? <ErrorBanner message={error} /> : null}
        <View style={local.buttons}>
          <SetupButton
            label={FeedbackCopy.back}
            disabled={busy}
            onPress={() => {
              setError(null);
              setStep({ kind: 'compose' });
            }}
            style={local.button}
          />
          <SetupButton
            label={FeedbackCopy.send}
            variant="primary"
            busy={busy}
            disabled={!canSend}
            onPress={() => void send()}
            style={local.button}
          />
        </View>
      </SettingsScreenLayout>
    );
  }

  return (
    <SettingsScreenLayout intro={withAgent ? FeedbackCopy.introAgent : FeedbackCopy.intro}>
      {updateAction !== null ? (
        <View style={[local.update, { borderColor: appearance.border }]}>
          <Text style={[styles.cardLabel, local.updateText]}>
            {updateAction.kind === 'restart'
              ? FeedbackCopy.updateReady
              : FeedbackCopy.newerVersion(installedVersion(), updateAction.version)}
          </Text>
          <SetupButton
            label={updateAction.kind === 'restart' ? FeedbackCopy.restartNow : FeedbackCopy.updateNow}
            variant="primary"
            small
            disabled={busy}
            onPress={() => takeUpdateAction(updateAction)}
          />
        </View>
      ) : null}
      <Text style={styles.cardLabel}>{FeedbackCopy.usernameLabel}</Text>
      <TextInput
        keyboardAppearance={appearance.light ? 'light' : 'dark'}
        style={input}
        value={username}
        onChangeText={setUsername}
        placeholder={FeedbackCopy.usernamePlaceholder}
        placeholderTextColor={appearance.muted}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        editable={!busy}
        accessibilityLabel={FeedbackCopy.usernameLabel}
      />
      {name === undefined ? (
        <Text style={[styles.caption, local.error]}>{FeedbackCopy.usernameInvalid}</Text>
      ) : (
        <Caption>{FeedbackCopy.usernameHint}</Caption>
      )}

      <Text style={[styles.cardLabel, local.spaced]}>{FeedbackCopy.messageLabel}</Text>
      <TextInput
        keyboardAppearance={appearance.light ? 'light' : 'dark'}
        style={[...multiline, local.message]}
        value={message}
        onChangeText={setMessage}
        placeholder={FeedbackCopy.messagePlaceholder}
        placeholderTextColor={appearance.muted}
        multiline
        textAlignVertical="top"
        editable={!busy}
        accessibilityLabel={FeedbackCopy.messageLabel}
      />
      {images.length > 0 ? (
        <View style={local.thumbs}>
          {images.map((image) => (
            <View key={image.id} style={[local.thumb, { borderColor: appearance.border }]}>
              <Image source={{ uri: image.previewUri }} style={local.thumbImage} resizeMode="cover" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={FeedbackCopy.removeImage}
                hitSlop={8}
                disabled={busy}
                onPress={() => setImages((current) => withoutImage(current, image.id))}
                style={local.thumbRemove}
              >
                <Text style={local.thumbRemoveLabel}>×</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      <View style={local.buttons}>
        <SetupButton
          label={FeedbackCopy.addScreenshots}
          small
          disabled={busy || images.length >= FEEDBACK_MAX_IMAGES}
          onPress={() => void addImages('library')}
        />
        <SetupButton
          label={FeedbackCopy.pasteImage}
          small
          disabled={busy || images.length >= FEEDBACK_MAX_IMAGES}
          onPress={() => void addImages('clipboard')}
        />
      </View>
      <Caption>{FeedbackCopy.imagesHint}</Caption>
      {imageError !== null ? (
        <Text style={[styles.caption, local.error]}>
          <Masked text={imageError} />
        </Text>
      ) : null}

      {crash !== null ? (
        <View style={local.spaced}>
          <Text style={styles.cardLabel}>{FeedbackCopy.crashAttached}</Text>
          <Caption>{FeedbackCopy.crashAttachedHint(crashTimeLabel(crash.report))}</Caption>
          {withAgent ? <Caption>{FeedbackCopy.crashAgentHint}</Caption> : null}
          {showCrash ? (
            <ScrollView
              style={[local.crash, { borderColor: appearance.border }]}
              nestedScrollEnabled
              accessibilityLabel={FeedbackCopy.crashAttached}
            >
              <Text style={[local.crashText, { color: appearance.muted }]} selectable>
                <Masked text={crash.text} />
              </Text>
            </ScrollView>
          ) : null}
          <View style={local.buttons}>
            <SetupButton
              label={showCrash ? FeedbackCopy.hideCrash : FeedbackCopy.showCrash}
              small
              disabled={busy}
              onPress={() => setShowCrash((shown) => !shown)}
            />
            <SetupButton
              label={FeedbackCopy.removeCrash}
              small
              disabled={busy}
              onPress={() => {
                setCrash(null);
                setShowCrash(false);
              }}
            />
          </View>
        </View>
      ) : storedCrash !== null ? (
        <View style={local.buttons}>
          <SetupButton
            label={FeedbackCopy.attachCrash(crashTimeLabel(storedCrash))}
            small
            disabled={busy}
            onPress={() => attachCrash(storedCrash)}
          />
        </View>
      ) : null}

      {connected && machine !== undefined ? (
        <View style={local.spaced}>
          <ToggleRow label={FeedbackCopy.agentLabel} value={collectWithAgent} onValueChange={setCollectWithAgent} />
          <Caption>{FeedbackCopy.agentDescription}</Caption>
          {collectWithAgent && agentChoice !== null ? (
            <View style={local.agentRow}>
              <View style={local.agentLabel}>
                <View style={local.agentTitle}>
                  <Text style={styles.cardLabel}>{FeedbackCopy.agentPickLabel}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={FeedbackCopy.agentInfoLabel}
                    hitSlop={10}
                    onPress={() => setShowAgentInfo((shown) => !shown)}
                    style={[local.info, { borderColor: appearance.muted }]}
                  >
                    <Text style={[local.infoMark, { color: appearance.muted }]}>i</Text>
                  </Pressable>
                </View>
                {agentChoice.picked ? (
                  <Text style={[styles.caption, { color: appearance.muted }]}>
                    {FeedbackCopy.agentPicked}{' '}
                    <Text style={[local.link, { color: appearance.foreground }]} onPress={() => pickAgent(null)}>
                      {FeedbackCopy.agentUseDefault}
                    </Text>
                  </Text>
                ) : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={FeedbackCopy.agentPillLabel}
                disabled={busy}
                onPress={() => setAgentSheet({ kind: 'agents' })}
                style={[local.pill, { borderColor: appearance.border, opacity: busy ? 0.5 : 1 }]}
              >
                <Text style={[local.pillText, { color: appearance.foreground }]} numberOfLines={1}>
                  {agentChoice.agent.name}
                  {(agentChoice.model?.label ?? agentChoice.agent.usualModel) !== null ? (
                    <Text style={{ color: appearance.muted }}>
                      {` · ${agentChoice.model?.label ?? agentChoice.agent.usualModel}`}
                    </Text>
                  ) : null}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {collectWithAgent && agentChoice !== null && showAgentInfo ? <Caption>{FeedbackCopy.agentInfo}</Caption> : null}
          {collectWithAgent ? null : (
            <View style={local.fixNote}>
              <Text style={local.fixNoteText}>{FeedbackCopy.agentFixNote}</Text>
            </View>
          )}
        </View>
      ) : null}

      {error !== null ? <ErrorBanner message={error} /> : null}
      <View style={local.buttons}>
        <SetupButton label="Cancel" disabled={busy} onPress={() => navigation.goBack()} style={local.button} />
        <SetupButton
          label={withAgent ? FeedbackCopy.startAgent : FeedbackCopy.review}
          variant={updateAction === null ? 'primary' : 'secondary'}
          busy={busy}
          disabled={!canContinue}
          onPress={() => (withAgent ? void startAgent() : review())}
          style={local.button}
        />
      </View>
      {agentOptions !== null && agentChoice !== null ? (
        <ActionSheet
          visible={agentSheet !== null}
          title={agentSheet?.kind === 'models' ? FeedbackCopy.agentModelsTitle(agentSheet.agent.name) : FeedbackCopy.agentSheetTitle}
          items={agentSheetItems(agentOptions, agentChoice, agentSheet, setAgentSheet, pickAgent)}
          onClose={() => setAgentSheet(null)}
        />
      ) : null}
    </SettingsScreenLayout>
  );
}

/** The Agent sheet's rows: the computer's agents, or the models of the agent picked from them. */
function agentSheetItems(
  options: FeedbackAgentOptions,
  choice: ReturnType<typeof feedbackAgentChoice>,
  sheet: { kind: 'agents' } | { kind: 'models'; agent: FeedbackAgentOption } | null,
  open: (sheet: { kind: 'models'; agent: FeedbackAgentOption }) => void,
  pick: (pick: FeedbackAgentPick | null) => void,
): ActionSheetItem[] {
  if (sheet?.kind === 'models') {
    const agent = sheet.agent;
    const same = choice.agent.agentId === agent.agentId;
    return [
      {
        key: '__usual',
        label: FeedbackCopy.agentUsualModel,
        detail: agent.usualModel ?? FeedbackCopy.agentOwnModel(agent.name),
        selected: same && choice.model === null,
        onPress: () => pick({ agentId: agent.agentId, model: null }),
      },
      ...agent.models.map((model) => ({
        key: model.value,
        label: model.label,
        selected: same && choice.model?.value === model.value,
        onPress: () => pick({ agentId: agent.agentId, model: model.value }),
      })),
    ];
  }
  const defaultId = options.defaultAgentId ?? options.agents[0]?.agentId;
  return options.agents.map((agent) => ({
    key: agent.agentId,
    label: agent.name,
    ...(agent.agentId === defaultId ? { detail: FeedbackCopy.agentDefault } : {}),
    selected: choice.agent.agentId === agent.agentId,
    onPress: () =>
      agent.models.length > 0 ? open({ kind: 'models', agent }) : pick({ agentId: agent.agentId, model: null }),
  }));
}

/** The installed app's version, or null where the build cannot say (development builds). */
function installedVersion(): string | null {
  try {
    return installedAppVersion();
  } catch {
    return null;
  }
}

function createStyles(appearance: Appearance) {
  return StyleSheet.create({
    update: {
      borderWidth: 1,
      borderRadius: GhostexRadii.row,
      padding: 12,
      gap: 10,
      marginBottom: 6,
    },
    updateText: {
      fontWeight: '400',
    },
    heading: {
      marginTop: 4,
    },
    input: {
      paddingVertical: 8,
    },
    multiline: {
      paddingTop: 10,
    },
    message: {
      minHeight: 160,
    },
    body: {
      minHeight: 240,
    },
    spaced: {
      marginTop: 10,
      gap: 6,
    },
    /** CDXC:Feedback 2026-12-09 DECISION: the amber "fixed within 1 day" note under the agent switch, shown only while it is off, as on the desktop (apps/desktop/src/app/window/feedback_modal/render.rs). */
    fixNote: {
      borderWidth: 1,
      borderRadius: GhostexRadii.row,
      borderColor: 'rgba(210, 160, 36, 0.35)',
      backgroundColor: 'rgba(210, 160, 36, 0.12)',
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    fixNoteText: {
      fontSize: 13,
      lineHeight: 18,
      color: appearance.foreground,
    },
    error: {
      color: readableSecondaryText(GhostexPalette.DANGER, appearance.foreground, [appearance.background]),
    },
    crash: {
      maxHeight: 220,
      borderWidth: 1,
      borderRadius: GhostexRadii.row,
      padding: 8,
    },
    crashText: {
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
      fontSize: 11,
      lineHeight: 15,
    },
    thumbs: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    thumb: {
      width: 64,
      height: 64,
      borderRadius: GhostexRadii.row,
      borderWidth: 1,
      overflow: 'hidden',
    },
    thumbImage: {
      width: '100%',
      height: '100%',
    },
    thumbRemove: {
      position: 'absolute',
      top: 2,
      right: 2,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: 'rgba(0,0,0,0.6)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumbRemoveLabel: {
      color: '#fff',
      fontSize: 14,
      lineHeight: 16,
    },
    /** The Agent row under the switch: its label with the info mark, and the pill (agent · model). */
    agentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginTop: 4,
    },
    agentLabel: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    agentTitle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    info: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    infoMark: {
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '600',
    },
    link: {
      textDecorationLine: 'underline',
    },
    pill: {
      flexShrink: 1,
      maxWidth: '60%',
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    pillText: {
      fontSize: 13,
      lineHeight: 18,
    },
    buttons: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 10,
    },
    button: {
      flex: 1,
    },
  });
}
