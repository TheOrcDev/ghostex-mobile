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

import { useCallback, useState, type ReactNode } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Linking, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { SwitchRow as RowToggle } from '../../components/common/SwitchRow';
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
import { soundLabel } from '../../notifications/sounds';
import { useSettingsStore } from '../../settings/store';
import { GhostexStrokeWidth, SidebarPalette } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import {
  Caption,
  LinkRow,
  NoticeCard,
  RowWithCard,
  SectionHeader,
  SegmentedRow,
  SettingsScreenLayout,
  SettingBoolChoice,
  SettingToggle,
  useRowFrame,
  useRowStyle,
  useSettingsStyles,
  type RowCards,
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

const CHOICE_OPTIONS: readonly { value: AlertChoice; label: string }[] = [
  { value: 'sound', label: NotificationChoicesCopy.choiceSound },
  { value: 'silent', label: NotificationChoicesCopy.choiceSilent },
  { value: 'off', label: NotificationChoicesCopy.choiceOff },
];

/** One kind: its name (with optional status dot) and detail, over Sound, Silent and Off. Shown only while master is on. */
function KindChoice({
  label,
  detail,
  dot,
  value,
  onChange,
  children,
}: {
  label: string;
  detail: string;
  dot?: KindDot;
  value: AlertChoice;
  onChange: (value: AlertChoice) => void;
  children?: ReactNode;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  return (
    <SettingsSearchAnchor label={label}>
      <View style={styles.card}>
        <View style={local.kindText}>
          <View style={local.kindTitleRow}>
            {dot !== undefined ? (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[local.kindDot, { backgroundColor: kindDotColor(dot, appearance.light) }]}
              />
            ) : null}
            <Text style={[styles.cardLabel, local.kindTitleText]}>{label}</Text>
          </View>
          <Text style={[local.detail, { color: appearance.muted }]}>{detail}</Text>
        </View>
        <SegmentedRow label={label} options={CHOICE_OPTIONS} value={value} onChange={onChange} />
        {children}
      </View>
    </SettingsSearchAnchor>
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

type SwitchRowProps = {
  label: string;
  detail?: string;
  value: boolean;
  disabled?: boolean;
  nested?: boolean;
  onValueChange: (value: boolean) => void;
  /** A warning about this switch, inside its row (the master switch's "Blocked in iOS Settings" or "Blocked in Android Settings"). */
  card?: RowCards;
};

/** A Settings switch row that dims while disabled, on the shared row so a tap anywhere on it toggles. */
function SwitchRow({ card, ...props }: SwitchRowProps) {
  return card === undefined ? (
    <SwitchRowBody {...props} />
  ) : (
    <RowWithCard card={card}>
      <SwitchRowBody {...props} />
    </RowWithCard>
  );
}

function SwitchRowBody({
  label,
  detail,
  value,
  disabled = false,
  nested = false,
  onValueChange,
}: Omit<SwitchRowProps, 'card'>) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  const { info } = useRowFrame();
  return (
    <SettingsSearchAnchor label={label}>
      <RowToggle
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        label={label}
        style={[
          nested ? [local.subSwitch, { borderTopColor: appearance.border }] : row,
          disabled && styles.rowDisabled,
        ]}
        pressedStyle={styles.rowPressed}
      >
        <View style={local.label}>
          <Text style={styles.cardLabel}>{label}</Text>
          {detail !== undefined ? <Text style={[local.detail, { color: appearance.muted }]}>{detail}</Text> : null}
        </View>
        {info}
        <Switch
          value={value}
          disabled={disabled}
          onValueChange={onValueChange}
          trackColor={{ false: appearance.control, true: appearance.accent }}
          thumbColor={value ? (appearance.light ? '#ffffff' : appearance.foreground) : appearance.controlThumb}
          ios_backgroundColor={appearance.control}
        />
      </RowToggle>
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
      <SwitchRow
        label={copy.master}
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
      <Caption>{pushing ? ChoiceWords.pushCaption : SettingsWords.limit}</Caption>
      {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): the kinds show only while the
          master switch is on, no longer dimmed. */}
      {notifications.enabled ? (
        <>
          <SectionHeader title={NotificationChoicesCopy.sectionKinds} />
          {KIND_ROWS.map((row) => (
            <KindChoice
              key={row.key}
              label={row.label}
              detail={row.detail}
              dot={row.dot}
              value={notifications.choices[row.key]}
              onChange={(choice) => choose(row.key, choice)}
            >
              {row.key === 'questions' && notifications.choices.questions !== 'off' ? (
                <SwitchRow
                  nested
                  label={NotificationChoicesCopy.workerQuestions}
                  detail={NotificationChoicesCopy.workerQuestionsDetail}
                  value={notifications.workerQuestions}
                  onValueChange={(next) => set({ workerQuestions: next })}
                />
              ) : null}
            </KindChoice>
          ))}
          <Caption>{ChoiceWords.kindsCaption}</Caption>
          <Caption>{ChoiceWords.quietHours}</Caption>
          <TestNotification settings={notifications} />
        </>
      ) : null}
      <SettingToggle settingKey="quietPhoneWhileActive" label={copy.quietWhileAtComputerToggle} />
      <Caption>{SettingsWords.quietWhileAtComputerCaption}</Caption>
      {/* On the iPhone this switch is on the Live Activity page, which Android does not have. */}
      {ANDROID ? (
        <>
          <SettingToggle settingKey="liveActivitySessionNames" label={AndroidNotificationsCopy.sessionNamesToggle} />
          <Caption>{AndroidNotificationsCopy.sessionNamesCaption}</Caption>
        </>
      ) : null}
      <SettingToggle settingKey="hideProjectNames" label={copy.hideProjectNamesToggle} />
      <Caption>{SettingsWords.hideProjectNamesCaption}</Caption>
    </>
  );
}

function AlertsFor() {
  const copy = NotificationsCopy.settings;
  const alertsFor = useSettingsStore((state) => state.settings.attentionAlertsFor);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return (
    <>
      <SegmentedRow
        label={copy.alertsFor}
        options={[
          { value: 'all', label: copy.alertsForAll },
          { value: 'needsYou', label: copy.alertsForNeedsYou },
        ]}
        value={alertsFor}
        onChange={(next) => setSetting('attentionAlertsFor', next)}
      />
      <Caption>{copy.alertsForDetail}</Caption>
    </>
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
  const notifying = !ANDROID || settings.notifications.enabled;
  if (!notifying && !settings.doneNotificationSound) {
    return <Caption>{NotificationsCopy.settings.soundDetail}</Caption>;
  }
  return (
    <>
      <LinkRow
        title={NotificationSoundsCopy.finished}
        description={soundLabel(settings.finishedSound)}
        onPress={() => navigation.navigate('SettingsPage', { page: 'finishedSound' })}
      />
      <LinkRow
        title={NotificationSoundsCopy.needsYou}
        description={soundLabel(settings.needsYouSound)}
        onPress={() => navigation.navigate('SettingsPage', { page: 'needsYouSound' })}
      />
      <Caption>
        {notifying ? NotificationSoundsCopy.caption : NotificationSoundsCopy.captionWithoutNotifications}
      </Caption>
    </>
  );
}

export default function NotificationsPage() {
  const copy = NotificationsCopy.settings;
  return (
    <SettingsScreenLayout>
      {NOTIFICATIONS_SUPPORTED ? <AgentNotifications /> : null}
      {NOTIFICATIONS_SUPPORTED ? <SectionHeader title={copy.sectionSound} /> : null}
      <SettingToggle settingKey="doneNotificationSound" label={copy.sound} />
      <SoundRows />
      <AlertsFor />
      {ANDROID ? (
        <SettingBoolChoice
          settingKey="ongoingNeedsYouOnly"
          label={copy.ongoingNotification}
          choices={[
            [copy.fullList, false],
            [copy.alertsForNeedsYou, true],
          ]}
        />
      ) : null}
    </SettingsScreenLayout>
  );
}

const local = StyleSheet.create({
  label: { flex: 1, gap: 2, paddingVertical: 4 },
  detail: { fontSize: 12 },
  kindText: { gap: 2 },
  kindTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  kindTitleText: { fontWeight: '600' },
  kindDot: { width: 8, height: 8, borderRadius: 4 },
  subSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingTop: 10,
    gap: 10,
    borderTopWidth: GhostexStrokeWidth,
    borderRadius: 6,
  },
});
