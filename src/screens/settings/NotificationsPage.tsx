/**
 * Settings > Notifications (was Sounds): one master switch and separate Sound, Silent or Off choices for
 * Approvals, Questions (with an Include worker questions sub-switch while Questions is not Off), Waiting,
 * Finished, Errors and Workers, plus the older-computer notice when a push computer predates separate kinds,
 * the delivery text, test notification, quiet the phone while at a computer, hide project names and the attention
 * sound with the Agent finished and Agent needs you sounds. When the master switch is off, the per-kind controls
 * stay hidden (while keeping their stored choices). When the phone blocks notifications the page says so and leads to
 * its settings, because the system asks only once (iOS) or twice (Android).
 * Android says a few things in its own words (`AndroidNotificationsCopy`: no Live Activity, no widgets, Do Not Disturb
 * instead of Focus) and also controls which chats the ongoing notification lists.
 *
 * The delivery text follows what the app knows: while an enabled computer confirmed it accepted this phone's push
 * registration, and while the stored record that says so is not read yet, it says a computer that accepted this
 * phone can also notify while Ghostex is closed, with no promise that a push arrives; otherwise the text for a
 * running app.
 */

import { Fragment, useCallback, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { RootStackParamList } from '../../navigation/types';
import { NotificationChoicesCopy, NotificationSoundsCopy, NotificationsCopy } from '../../copy';
import { AndroidNotificationsCopy } from '../../copy/androidNotifications';
import { enabledMachines, machineDisplayLabel, useMachinesStore } from '../../machines/store';
import {
  askForNotificationsOnce,
  refreshNotificationPermission,
  useAttentionFeedStore,
} from '../../notifications/feedStore';
import { NOTIFICATIONS_SUPPORTED, postTestNotification } from '../../notifications/notificationCentre';
import {
  hasAnySoundChoice,
  olderComputerNotice,
  type AlertChoice,
  type AlertKindKey,
  type NotificationSettings,
  testNotificationSound,
  withAlertChoices,
} from '../../notifications/settings';
import { LIVE_ACTIVITY_SUPPORTED } from '../../notifications/liveActivity';
import { soundLabel } from '../../notifications/sounds';
import { useSettingsStore } from '../../settings/store';
import { SidebarPalette } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import { LiveActivityRows } from './LiveActivityRows';
import {
  Caption,
  LinkRow,
  NoticeCard,
  RowWithCard,
  SectionHeader,
  SegmentedRow,
  SettingBoolChoice,
  SettingsGroup,
  SettingsScreenLayout,
  SettingToggle,
  ToggleRow,
  useRowStyle,
  useSettingsStyles,
} from './SettingsControls';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';

const ANDROID = Platform.OS === 'android';
/** The page's words that name the system or what only one of them has. */
const SettingsWords = ANDROID ? AndroidNotificationsCopy : NotificationsCopy.settings;
const ChoiceWords = ANDROID ? AndroidNotificationsCopy : NotificationChoicesCopy;

type KindDot = 'approval' | 'question' | 'waiting' | 'error';

/** Status dot colour for each kind card, keeping card titles strictly neutral in both dark and light appearances. */
function kindDotColor(dot: KindDot, light: boolean): string {
  switch (dot) {
    case 'approval':
      return SidebarPalette.ROW_APPROVAL;
    case 'question':
      return light ? '#BE185D' : SidebarPalette.ROW_QUESTION;
    case 'waiting':
      return light ? '#0369A1' : SidebarPalette.ROW_ATTENTION;
    case 'error':
      return SidebarPalette.ROW_FAILED;
  }
}

/** The choice rows in urgency order: Approvals, Questions, Waiting, Finished, Errors, Workers. */
const KIND_ROWS: readonly { key: AlertKindKey; label: string; detail: string; dot?: KindDot }[] = [
  {
    key: 'approvals',
    label: NotificationChoicesCopy.approvals,
    detail: ChoiceWords.approvalsDetail,
    dot: 'approval',
  },
  {
    key: 'questions',
    label: NotificationChoicesCopy.questions,
    detail: NotificationChoicesCopy.questionsDetail,
    dot: 'question',
  },
  {
    key: 'waiting',
    label: NotificationChoicesCopy.waiting,
    detail: NotificationChoicesCopy.waitingDetail,
    dot: 'waiting',
  },
  { key: 'finished', label: NotificationChoicesCopy.finished, detail: NotificationChoicesCopy.finishedDetail },
  {
    key: 'errors',
    label: NotificationChoicesCopy.errors,
    detail: NotificationChoicesCopy.errorsDetail,
    dot: 'error',
  },
  {
    key: 'threadReports',
    label: NotificationChoicesCopy.threadReports,
    detail: NotificationChoicesCopy.threadReportsDetail,
  },
];

const KINDS_HELP = [
  'Silent shows a notice without a sound. A kind that is off stays quiet even when an agent waits; the bell still shows it.',
  'Security notices always show. Nothing notifies for a session that is open on screen.',
];

/** When an alert can arrive: from a computer that took this phone's push registration, or only while the app runs. */
const DELIVERY_HELP = ANDROID
  ? {
      pushing:
        'A computer that accepted this phone also notifies you while Ghostex is closed. Android decides when a notification arrives, and one can come late or not at all, for example while battery saving limits Ghostex.',
      running:
        'Ghostex can notify you only while it runs. If you exit it or Android stops it, the bell on the Sessions screen shows what needs you when you open it again.',
    }
  : {
      pushing:
        'A computer that accepted this iPhone for push also notifies you while Ghostex is closed. iOS decides when a push arrives, and one can come late.',
      running:
        'Ghostex can notify you only while it runs. Once iOS pauses it, the bell on the Sessions screen shows what needs you when you open it again.',
    };

const CHOICE_OPTIONS: readonly { value: AlertChoice; label: string }[] = [
  { value: 'sound', label: NotificationChoicesCopy.choiceSound },
  { value: 'silent', label: NotificationChoicesCopy.choiceSilent },
  { value: 'off', label: NotificationChoicesCopy.choiceOff },
];

/** One kind: its name (with optional status dot) over Sound, Silent and Off. Shown only while master is on. */
function KindChoice({
  label,
  detail,
  dot,
  value,
  onChange,
}: {
  label: string;
  detail: string;
  dot?: KindDot;
  value: AlertChoice;
  onChange: (value: AlertChoice) => void;
}) {
  const appearance = useAppearance();
  return (
    <SegmentedRow
      label={label}
      help={detail}
      lead={
        dot !== undefined ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[local.kindDot, { backgroundColor: kindDotColor(dot, appearance.light) }]}
          />
        ) : null
      }
      options={CHOICE_OPTIONS}
      value={value}
      onChange={onChange}
    />
  );
}

/**
 * Settings › Notifications › Send a test notification: a local notice in 5 seconds, with sound when any kind is Sound,
 * the sound of a kind set to Sound.
 */
function TestNotification({ settings }: { settings: NotificationSettings }) {
  const [outcome, setOutcome] = useState<'sent' | 'failed' | null>(null);
  const withSound = hasAnySoundChoice(settings.choices);
  const send = () => {
    const copy = NotificationChoicesCopy;
    void postTestNotification(copy.testTitle, copy.testBody, testNotificationSound(settings.choices))
      .then(() => setOutcome('sent'))
      .catch(() => setOutcome('failed'));
  };
  return (
    <>
      <SettingsGroup>
        <RowWithCard
          card={
            outcome === 'failed'
              ? {
                  tone: 'error',
                  title: NotificationChoicesCopy.testFailedTitle,
                  detail: ChoiceWords.testFailed,
                }
              : null
          }
        >
          <TestNotificationRow withSound={withSound} onPress={send} />
        </RowWithCard>
      </SettingsGroup>
      {outcome === 'sent' ? <Caption>{NotificationChoicesCopy.testSent}</Caption> : null}
    </>
  );
}

function TestNotificationRow({ withSound, onPress }: { withSound: boolean; onPress: () => void }) {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  return (
    <SettingsSearchAnchor label={NotificationChoicesCopy.test}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [row, pressed && styles.rowPressed]}
      >
        <Text style={styles.rowLabel}>{NotificationChoicesCopy.test}</Text>
        <Text style={styles.value}>
          {withSound ? NotificationChoicesCopy.testWithSound : NotificationChoicesCopy.testSilent}
        </Text>
      </Pressable>
    </SettingsSearchAnchor>
  );
}

function AgentNotifications() {
  const notifications = useSettingsStore((state) => state.settings.notifications);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const permission = useAttentionFeedStore((state) => state.permission);
  const pushComputers = useAttentionFeedStore((state) => state.pushComputers);
  const legacySplitComputers = useAttentionFeedStore((state) => state.legacySplitComputers);
  const machines = useMachinesStore((state) => state.machines);
  const enabled = enabledMachines({ machines });
  const pushing = pushComputers === null || enabled.some((machine) => pushComputers.includes(machine.id));
  const olderComputers = olderComputerNotice(
    notifications,
    enabled.map((machine) => ({ id: machine.id, label: machineDisplayLabel(machine) })),
    legacySplitComputers,
    pushComputers,
  );
  const copy = NotificationsCopy.settings;
  // On Android a permission taken away in its settings can read as one that can still be asked for.
  const blocked = permission === 'denied' || (ANDROID && notifications.enabled && permission === 'undetermined');

  useFocusEffect(
    useCallback(() => {
      void refreshNotificationPermission();
    }, []),
  );

  const set = (next: Partial<NotificationSettings>) => setSetting('notifications', { ...notifications, ...next });
  const setMaster = (on: boolean) => {
    // Turned on before the one-time ask ever ran (it was dismissed): this is the ask.
    if (on && notifications.askedAt === undefined) void askForNotificationsOnce();
    else set({ enabled: on });
  };
  const choose = (key: AlertKindKey, choice: AlertChoice) =>
    setSetting('notifications', withAlertChoices(notifications, { ...notifications.choices, [key]: choice }));

  return (
    <>
      {olderComputers !== null ? (
        <NoticeCard tone="info" title={olderComputers.title} detail={olderComputers.detail} />
      ) : null}
      <SectionHeader title={copy.sectionAgents} />
      {/* The phone blocking notifications is about this switch: its warning sits in the switch's row, with no Dismiss
          because the switches do nothing until it is fixed (CDXC:Settings 2026-12-09 on `RowCard`). */}
      <SettingsGroup>
        <ToggleRow
          label={copy.master}
          help={[pushing ? DELIVERY_HELP.pushing : DELIVERY_HELP.running, ChoiceWords.quietHours]}
          value={notifications.enabled}
          onValueChange={setMaster}
          card={
            blocked
              ? {
                  tone: 'warning',
                  title: SettingsWords.blockedTitle,
                  detail: SettingsWords.blockedText,
                  action: { label: SettingsWords.openSettings, onPress: () => void Linking.openSettings() },
                }
              : null
          }
        />
        <SettingToggle
          settingKey="quietPhoneWhileActive"
          label={copy.quietWhileAtComputerToggle}
          help={SettingsWords.quietWhileAtComputerCaption}
        />
        {/* On the iPhone this switch is under Live Activity, which Android does not have. */}
        {ANDROID ? (
          <SettingToggle
            settingKey="liveActivitySessionNames"
            label={AndroidNotificationsCopy.sessionNamesToggle}
            help={AndroidNotificationsCopy.sessionNamesCaption}
          />
        ) : null}
        <SettingToggle
          settingKey="hideProjectNames"
          label={copy.hideProjectNamesToggle}
          help={SettingsWords.hideProjectNamesCaption}
        />
      </SettingsGroup>
      {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): the kinds show only while the
          master switch is on, no longer dimmed. */}
      {notifications.enabled ? (
        <>
          <SectionHeader title={NotificationChoicesCopy.sectionKinds} help={KINDS_HELP} />
          <SettingsGroup>
            {KIND_ROWS.map((row) => (
              <Fragment key={row.key}>
                <KindChoice
                  label={row.label}
                  detail={row.detail}
                  dot={row.dot}
                  value={notifications.choices[row.key]}
                  onChange={(choice) => choose(row.key, choice)}
                />
                {row.key === 'questions' && notifications.choices.questions !== 'off' ? (
                  <ToggleRow
                    label={NotificationChoicesCopy.workerQuestions}
                    help={NotificationChoicesCopy.workerQuestionsDetail}
                    dependent
                    value={notifications.workerQuestions}
                    onValueChange={(next) => set({ workerQuestions: next })}
                  />
                ) : null}
              </Fragment>
            ))}
          </SettingsGroup>
          <TestNotification settings={notifications} />
        </>
      ) : null}
    </>
  );
}

function AlertsFor() {
  const copy = NotificationsCopy.settings;
  const alertsFor = useSettingsStore((state) => state.settings.attentionAlertsFor);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return (
    <SegmentedRow
      label={copy.alertsFor}
      help={[
        'All: when any agent finishes. Needs you only: when one asks you something, waits for approval, or ends with Blocked or Needs you.',
        "A coordinator's threads finishing stay quiet under both.",
      ]}
      options={[
        { value: 'all', label: copy.alertsForAll },
        { value: 'needsYou', label: copy.alertsForNeedsYou },
      ]}
      value={alertsFor}
      onChange={(next) => setSetting('attentionAlertsFor', next)}
    />
  );
}

/**
 * Agent finished sound and Agent needs you sound, each opening its list (Q5431). They choose the attention sound and
 * the sound of notifications set to Sound; on Android they show only while one of the two is on (CDXC:Settings
 * 2026-11-14, dependent rows hidden).
 */
function SoundRows() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const settings = useSettingsStore((state) => state.settings);
  const notifying = NOTIFICATIONS_SUPPORTED && (!ANDROID || settings.notifications.enabled);
  if (!notifying && !settings.doneNotificationSound) return null;
  const help = notifying ? NotificationSoundsCopy.caption : NotificationSoundsCopy.captionWithoutNotifications;
  return (
    <>
      <LinkRow
        title={NotificationSoundsCopy.finished}
        dependent={!notifying}
        value={soundLabel(settings.finishedSound)}
        onPress={() => navigation.navigate('SettingsPage', { page: 'finishedSound' })}
      />
      <LinkRow
        title={NotificationSoundsCopy.needsYou}
        help={help}
        dependent={!notifying}
        value={soundLabel(settings.needsYouSound)}
        onPress={() => navigation.navigate('SettingsPage', { page: 'needsYouSound' })}
      />
    </>
  );
}

export default function NotificationsPage() {
  const copy = NotificationsCopy.settings;
  return (
    <SettingsScreenLayout>
      {NOTIFICATIONS_SUPPORTED ? <AgentNotifications /> : null}
      {NOTIFICATIONS_SUPPORTED ? <SectionHeader title={copy.sectionSound} /> : null}
      <SettingsGroup>
        <SettingToggle settingKey="doneNotificationSound" label={copy.sound} help={copy.soundDetail} />
        <SoundRows />
        <AlertsFor />
        {ANDROID ? (
          <SettingBoolChoice
            settingKey="ongoingNeedsYouOnly"
            label={copy.ongoingNotification}
            help="The notification Android keeps while Ghostex is connected. It lists every session, or only the ones that need you."
            choices={[
              [copy.fullList, false],
              [copy.alertsForNeedsYou, true],
            ]}
          />
        ) : null}
      </SettingsGroup>
      {LIVE_ACTIVITY_SUPPORTED ? <LiveActivityRows /> : null}
    </SettingsScreenLayout>
  );
}

const local = StyleSheet.create({
  kindDot: { width: 8, height: 8, borderRadius: 4 },
});
