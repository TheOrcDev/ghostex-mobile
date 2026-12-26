/**
 * Settings › About: usage analytics (the switch, what is never sent, and what a computer sends, read from its
 * `/api/telemetryPreview`), starring Ghostex, and the licences of what the app is built from.
 *
 * CDXC:Settings 2026-12-24 DECISION: User (phone Settings page 2) picked "One About page at the end of the list" for Privacy & Analytics, Licences and Star Ghostex on GitHub, and "Its own row on the first screen" for Broadcast mode (BroadcastPage.tsx), which was on Privacy & Analytics.
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  ANALYTICS_DOCS_URL,
  ANALYTICS_PURPOSE_COPY,
  ANALYTICS_TOGGLE_TITLE,
  fetchTelemetryPreview,
  NEVER_SENT_ITEMS,
  readComputerAnalyticsSetting,
  saveComputerAnalyticsSetting,
  setMachineAnalyticsEnabled,
  type ReadAnalyticsSettingResult,
  type TelemetryPreviewResult,
} from '../../analytics/privacy';
import { clearPendingOnboardingSteps } from '../../analytics/onboarding';
import { Glyph } from '../../chat/native/cards/icons';
import { LicencesCopy } from '../../copy';
import { machineDisplayLabel, machineName } from '../../machines/store';
import { useSettingsStore } from '../../settings/store';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import type { RootStackParamList } from '../../navigation/types';
import { SettingsSection } from './SectionBoundary';
import { StarRequestRows } from './StarRequestRows';
import {
  Caption,
  LinkRow,
  SectionHeader,
  SettingsGroup,
  SettingsScreenLayout,
  ToggleRow,
  useSettingsStyles,
} from './SettingsControls';
import { Masked } from '../../broadcast/Masked';

type SyncedSettingState = { kind: 'loading' } | ReadAnalyticsSettingResult;
type PreviewState = { kind: 'idle' } | { kind: 'loading' } | TelemetryPreviewResult;

function statusReasonLabel(reason: string | null): string | null {
  switch (reason) {
    case 'enabled':
      return 'Analytics on';
    case 'onboarding_pending':
      return 'Held until onboarding finishes';
    case 'settings_disabled':
      return 'Off in settings (weekly active count only)';
    case 'env_disabled':
      return 'Stopped completely by DO_NOT_TRACK or GHOSTEX_TELEMETRY_DISABLED';
    case 'client_launch_disabled':
      return 'Stopped completely by --no-analytics';
    case 'remote_helper':
      return 'Off (remote SSH helper)';
    default:
      return null;
  }
}

export default function AboutPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { machine } = useSettingsComputer();
  const localEnabled = useSettingsStore((state) => state.settings.analyticsEnabled);
  const setSetting = useSettingsStore((state) => state.setSetting);

  const [remoteState, setRemoteState] = useState<SyncedSettingState>({ kind: 'loading' });
  const [syncNotice, setSyncNotice] = useState<{ tone: 'info' | 'error'; title: string; detail: string } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewState, setPreviewState] = useState<PreviewState>({ kind: 'idle' });
  const [copiedJson, setCopiedJson] = useState(false);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appearance = useAppearance();
  const settingsStyles = useSettingsStyles();
  const machineId = machine?.id ?? null;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const loadRemoteSetting = useCallback(() => {
    if (machine === null) {
      setRemoteState({ kind: 'offline', message: 'Add a computer to keep this switch the same there.' });
      return () => undefined;
    }
    let live = true;
    setRemoteState({ kind: 'loading' });
    setSyncNotice(null);
    void readComputerAnalyticsSetting(machine).then((next) => {
      if (!live) return;
      setRemoteState(next);
      if (next.kind === 'value') {
        setSetting('analyticsEnabled', next.enabled);
      }
    });
    return () => {
      live = false;
    };
    // Reload when the picked computer changes, not on every store update of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);

  useEffect(() => loadRemoteSetting(), [loadRemoteSetting]);

  // Reset preview when switching computers so we never show another machine's payload.
  useEffect(() => {
    setPreviewState({ kind: 'idle' });
    setCopiedJson(false);
  }, [machineId]);

  const loadPreview = useCallback(async () => {
    if (machine === null) {
      setPreviewState({
        kind: 'offline',
        message: 'Connect a computer to see what it sends.',
      });
      return;
    }
    setPreviewState({ kind: 'loading' });
    setCopiedJson(false);
    const result = await fetchTelemetryPreview(machine);
    setPreviewState(result);
  }, [machine]);

  const handleTogglePreview = useCallback(() => {
    if (previewOpen) {
      setPreviewOpen(false);
      return;
    }
    setPreviewOpen(true);
    void loadPreview();
  }, [previewOpen, loadPreview]);

  const handleToggleAnalytics = useCallback(
    (next: boolean) => {
      setSetting('analyticsEnabled', next);
      if (!next) {
        clearPendingOnboardingSteps();
      }
      if (machine === null) {
        setSyncNotice(null);
        return;
      }

      setMachineAnalyticsEnabled(machine.id, next);
      setRemoteState({ kind: 'value', enabled: next, source: 'sharedSettings' });
      setSyncNotice(null);

      void saveComputerAnalyticsSetting(machine, next).then((result) => {
        if (result.kind === 'saved') {
          if (previewOpen) void loadPreview();
          return;
        }
        setSyncNotice({
          tone: result.kind === 'unsupported' ? 'info' : 'error',
          title:
            result.kind === 'unsupported'
              ? `Active on this phone, update ${machineDisplayLabel(machine)}`
              : `Couldn't sync to ${machineDisplayLabel(machine)}`,
          detail: result.message,
        });
      });
    },
    [machine, setSetting, previewOpen, loadPreview],
  );

  const handleCopyJson = useCallback((jsonText: string) => {
    void Clipboard.setStringAsync(jsonText).then(() => {
      setCopiedJson(true);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedJson(false), 2_000);
    });
  }, []);

  const handleOpenDocs = useCallback(() => {
    void Linking.openURL(ANALYTICS_DOCS_URL).catch(() => undefined);
  }, []);

  const switchValue = remoteState.kind === 'value' ? remoteState.enabled : localEnabled;
  const computerLabel = machine !== null ? machineDisplayLabel(machine) : null;

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:about:analytics">
        <SectionHeader title="Usage analytics" />

        {/* A computer too old to keep the switch in step, and a sync that failed, are about this switch: their cards
            sit in its row (CDXC:Settings 2026-12-09 on `RowCard`). The update card says it once, whether the read or a
            refused save found it. */}
        <ToggleRow
          label={ANALYTICS_TOGGLE_TITLE}
          help={[
            `${ANALYTICS_PURPOSE_COPY}. No personal data is collected, and this phone stops sending at once when you turn it off.`,
            'Off, your computer still sends one anonymous count in a week you use it: a random install ID and that analytics is off. Setting DO_NOT_TRACK=1 or --no-analytics there stops that too.',
          ]}
          value={switchValue}
          onValueChange={handleToggleAnalytics}
          card={[
            machine !== null && (remoteState.kind === 'unsupported' || syncNotice?.tone === 'info')
              ? {
                  tone: 'warning',
                  title: `Update Ghostex on ${machineName(machine)}`,
                  dismissKey: `privacy-analytics-update:${machine.id}`,
                  render: ({ style, dismiss }) => (
                    <UpdateComputerCard
                      machineId={machine.id}
                      detail={`This switch works on this phone, but Ghostex on ${machineName(machine)} is too old to keep it in step with that computer.`}
                      secondaryAction={dismiss}
                      style={style}
                    />
                  ),
                }
              : null,
            syncNotice !== null && (syncNotice.tone === 'error' || machine === null)
              ? {
                  tone: syncNotice.tone === 'error' ? 'error' : 'warning',
                  title: syncNotice.title,
                  detail: syncNotice.detail,
                }
              : null,
          ]}
        />

        {computerLabel !== null && remoteState.kind === 'loading' ? (
          <Caption>Reading {computerLabel}'s setting…</Caption>
        ) : null}
        {computerLabel !== null && remoteState.kind === 'value' ? (
          <Caption>Synced with {computerLabel}.</Caption>
        ) : null}
        {remoteState.kind === 'offline' ? (
          <Caption>
            <Masked text={remoteState.message} />
          </Caption>
        ) : null}
      </SettingsSection>

      <SettingsSection name="settings:about:never-sent">
        <SectionHeader
          title="Never sent"
          help="Every event uses a random ID for this install and a fixed list of fields, which you can read in Ghostex's open-source server code."
        />
        <View style={[settingsStyles.card, styles.neverSentCard]}>
          <View style={styles.pillWrap}>
            {NEVER_SENT_ITEMS.map((item) => (
              <View
                key={item}
                style={[
                  styles.pill,
                  {
                    backgroundColor: appearance.background,
                    borderColor: appearance.border,
                  },
                ]}
              >
                <View style={[styles.pillDot, { backgroundColor: appearance.mutedGlyph }]} />
                <Text style={[styles.pillText, { color: appearance.foreground }]}>{item}</Text>
              </View>
            ))}
          </View>
        </View>
      </SettingsSection>

      <SettingsSection name="settings:about:preview">
        <SectionHeader title="What's sent" />
        <SettingsGroup>
          <LinkRow title="View what's sent" expanded={previewOpen} onPress={handleTogglePreview} />
          <LinkRow title="Read the full list on GitHub" external onPress={handleOpenDocs} />
        </SettingsGroup>

        {previewOpen ? (
          <View style={[settingsStyles.card, styles.previewCard]}>
            {previewState.kind === 'loading' ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={appearance.mutedGlyph} />
                <Text style={settingsStyles.linkDescription}>
                  Reading what {computerLabel ?? 'your computer'} sends…
                </Text>
              </View>
            ) : null}

            {previewState.kind === 'live' ? (
              <>
                <View style={styles.previewHeader}>
                  <View style={styles.previewHeaderText}>
                    <Text style={settingsStyles.linkTitle}>What it sends</Text>
                    <Text style={settingsStyles.linkDescription}>
                      {statusReasonLabel(previewState.statusReason) ?? 'Looking at it sends nothing.'}
                    </Text>
                  </View>
                </View>
                <View
                  style={[
                    styles.jsonContainer,
                    {
                      backgroundColor: appearance.background,
                      borderColor: appearance.border,
                    },
                  ]}
                >
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <Text selectable style={[styles.jsonText, { color: appearance.foreground }]}>
                      <Masked text={previewState.formattedJson} />
                    </Text>
                  </ScrollView>
                </View>
                <View style={styles.previewActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={copiedJson ? 'Copied' : 'Copy'}
                    onPress={() => handleCopyJson(previewState.formattedJson)}
                    style={({ pressed }) => [
                      styles.actionButton,
                      {
                        backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill,
                      },
                    ]}
                  >
                    <Glyph name={copiedJson ? 'check' : 'copy'} size={15} color={appearance.foreground} />
                    <Text style={settingsStyles.cardLabel}>{copiedJson ? 'Copied' : 'Copy'}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Refresh preview"
                    onPress={() => void loadPreview()}
                    style={({ pressed }) => [
                      styles.actionButton,
                      {
                        backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill,
                      },
                    ]}
                  >
                    <Glyph name="refresh" size={15} color={appearance.foreground} />
                    <Text style={settingsStyles.cardLabel}>Refresh</Text>
                  </Pressable>
                </View>
              </>
            ) : null}

            {previewState.kind === 'unsupported' || previewState.kind === 'offline' ? (
              <>
                <Text style={settingsStyles.linkTitle}>What a computer sends</Text>
                <Text style={[styles.disclosureBody, { color: appearance.muted }]}>
                  <Masked text={previewState.message} />
                </Text>
                <Text style={[styles.disclosureBody, { color: appearance.muted }]}>
                  When usage analytics is on, your computer sends a random ID for this install, its system, the Ghostex
                  version, and anonymous counts of the features and screens you use. When it is off, it sends one
                  anonymous count in a week you use it. DO_NOT_TRACK=1 or --no-analytics there stops that too.
                </Text>
                <View style={styles.previewActions}>
                  {machine !== null ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Try again"
                      onPress={() => void loadPreview()}
                      style={({ pressed }) => [
                        styles.actionButton,
                        {
                          backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill,
                        },
                      ]}
                    >
                      <Glyph name="refresh" size={15} color={appearance.foreground} />
                      <Text style={settingsStyles.cardLabel}>Try again</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Read the full list on GitHub"
                    onPress={handleOpenDocs}
                    style={({ pressed }) => [
                      styles.actionButton,
                      {
                        backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill,
                      },
                    ]}
                  >
                    <Glyph name="external-link" size={15} color={appearance.foreground} />
                    <Text style={settingsStyles.cardLabel}>Full list on GitHub</Text>
                  </Pressable>
                </View>
              </>
            ) : null}
          </View>
        ) : null}
      </SettingsSection>

      <SettingsSection name="settings:about:ghostex">
        <SectionHeader title="Ghostex" />
        <SettingsGroup>
          <StarRequestRows />
          <LinkRow
            title={LicencesCopy.pageTitle}
            onPress={() => navigation.navigate('SettingsPage', { page: 'licences' })}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}

const MONOSPACE_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

const styles = StyleSheet.create({
  computer: {
    minHeight: 56,
  },
  disclosureCard: {
    gap: 8,
  },
  disclosureHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  disclosureBody: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  neverSentCard: {
    gap: 10,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: GhostexRadii.pill,
    borderWidth: GhostexStrokeWidth,
  },
  pillDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '500',
  },
  neverSentNote: {
    fontSize: 11.5,
    lineHeight: 16.5,
  },
  previewCard: {
    gap: 10,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewHeaderText: {
    flex: 1,
    gap: 2,
  },
  jsonContainer: {
    borderRadius: GhostexRadii.row,
    borderWidth: GhostexStrokeWidth,
    padding: 10,
    maxHeight: 280,
  },
  jsonText: {
    fontFamily: MONOSPACE_FONT,
    fontSize: 11.5,
    lineHeight: 17,
  },
  previewActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: GhostexRadii.row,
  },
});
