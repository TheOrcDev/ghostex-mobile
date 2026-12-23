/**
 * Setup status checklist model and card for a computer's page.
 * Follows the phone's light/dark theme (`useAppearance`). Shows under Connected while anything is
 * missing for Remote screen:
 * - macOS: Remote screen is on, Screen Recording, Accessibility, This phone is allowed (4 rows).
 * - Linux: Remote screen is on, Screen sharing allowed, This phone is allowed (3 rows).
 * - Windows: Remote screen is on, This phone is allowed (2 rows).
 * Automatically hides itself once every row is complete.
 */
import * as Clipboard from 'expo-clipboard';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import { GhostexRadii, GhostexStrokeWidth } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { RemoteScreenEntryModel } from './entryModel';
import { REMOTE_SCREEN_COLORS, RemoteScreenIcon } from './ui';

export type SetupChecklistRow = {
  id: 'enabled' | 'screenRecording' | 'accessibility' | 'portal' | 'phoneAllowed';
  title: string;
  detail: string;
  done: boolean;
  fixStep: string;
};

/** Builds the OS-specific checklist rows. */
export function buildSetupChecklistRows(computerName: string, model: RemoteScreenEntryModel): SetupChecklistRow[] {
  const status = model.status;
  if (status === null) return [];
  const target = computerName || status.computer || 'this computer';
  const stepById = new Map(status.setupSteps.map((s) => [s.id, s]));
  const platform = status.platform.toLowerCase();
  const isMac = platform === 'macos' || stepById.has('screenRecording') || stepById.has('accessibility');
  const isLinux = !isMac && (platform.startsWith('linux') || stepById.has('portal'));

  const enabledDone = status.enabled && status.helperInstalled;
  const phoneAllowedDone = status.deviceApproval.state === 'approved' || status.deviceApproval.state === 'notRequired';

  const helperStep = status.helperInstalled ? undefined : stepById.get('helper');
  const rows: SetupChecklistRow[] = [
    helperStep !== undefined
      ? {
          id: 'enabled',
          title: helperStep.title,
          detail: helperStep.detail,
          done: false,
          fixStep: helperStep.detail,
        }
      : {
          id: 'enabled',
          title: RemoteScreenCopy.setupStepRemoteOn,
          detail: RemoteScreenCopy.setupStepRemoteOnDetail,
          done: enabledDone,
          fixStep:
            stepById.get('enabled')?.detail || `Open Settings > Devices > Remote screen on ${target} and turn it on.`,
        },
  ];

  if (isMac) {
    const screenStep = stepById.get('screenRecording');
    const accessStep = stepById.get('accessibility');
    const screenDone = screenStep ? screenStep.status === 'ready' : status.canSee;
    const accessDone = accessStep ? accessStep.status === 'ready' : status.canControl;
    rows.push(
      // The computer names each row as its own macOS does (server switch.rs); the phone's words
      // are only for an older computer that sends no steps.
      {
        id: 'screenRecording',
        title: screenStep?.title || RemoteScreenCopy.setupStepScreenRecording,
        detail: RemoteScreenCopy.setupStepScreenRecordingDetail,
        done: screenDone,
        fixStep:
          screenStep?.detail ||
          `On ${target}, turn on GhostexScreen in System Settings > Privacy & Security > Screen & System Audio Recording.`,
      },
      {
        id: 'accessibility',
        title: accessStep?.title || RemoteScreenCopy.setupStepAccessibility,
        detail: RemoteScreenCopy.setupStepAccessibilityDetail,
        done: accessDone,
        fixStep:
          accessStep?.detail ||
          `On ${target}, turn on GhostexScreen in System Settings > Privacy & Security > Accessibility (Device Control and Data Access on macOS 27).`,
      },
    );
  } else if (isLinux) {
    const portalStep = stepById.get('portal');
    const portalDone = portalStep ? portalStep.status !== 'missing' : status.canSee;
    rows.push({
      id: 'portal',
      title: RemoteScreenCopy.setupStepPortal,
      detail: RemoteScreenCopy.setupStepPortalDetail,
      done: portalDone,
      fixStep:
        portalStep?.detail || `Allow screen sharing on ${target}'s desktop portal when prompted on first connect.`,
    });
  }

  rows.push({
    id: 'phoneAllowed',
    title: RemoteScreenCopy.setupStepPhoneAllowed,
    detail: RemoteScreenCopy.setupStepPhoneAllowedDetail,
    done: phoneAllowedDone,
    fixStep: `Open the screen from this phone and press Allow once or Always allow on ${target}.`,
  });

  return rows;
}

/** What is left to do on the computer itself; the card shows only while this is above zero. */
export function setupStepsLeft(rows: readonly SetupChecklistRow[]): number {
  // After Allow once the phone is asked about again next time, so that row alone never keeps the card.
  return rows.filter((row) => !row.done && row.id !== 'phoneAllowed').length;
}

export function buildSetupFixStepsText(computerName: string, rows: readonly SetupChecklistRow[]): string {
  const missing = rows.filter((r) => !r.done);
  const items = missing.length > 0 ? missing : rows;
  const header = `Remote screen setup on ${computerName || 'this computer'}:`;
  return [header, ...items.map((r, i) => `${i + 1}. ${r.title}: ${r.fixStep}`)].join('\n');
}

export type SetupStatusCardProps = {
  computerName: string;
  model: RemoteScreenEntryModel;
  /** Optional override for fix steps copied by "Copy the steps". */
  fixStepsOverride?: string | null;
  testID?: string;
};

export function SetupStatusCard({
  computerName,
  model,
  fixStepsOverride,
  testID = 'remote-screen-setup-card',
}: SetupStatusCardProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [copied, setCopied] = useState(false);

  const rows = useMemo(() => buildSetupChecklistRows(computerName, model), [computerName, model]);
  const remaining = setupStepsLeft(rows);

  const copySteps = useCallback(() => {
    const text =
      typeof fixStepsOverride === 'string' && fixStepsOverride.trim().length > 0
        ? fixStepsOverride
        : buildSetupFixStepsText(computerName, rows);
    void Clipboard.setStringAsync(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [computerName, fixStepsOverride, rows]);

  if (model.status === null || rows.length === 0 || remaining === 0) {
    return null;
  }

  return (
    <View testID={testID} style={styles.section}>
      <Text style={styles.sectionLabel}>{RemoteScreenCopy.screenSectionLabel}</Text>
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title}>{RemoteScreenCopy.setupCardTitle(remaining, computerName)}</Text>
          <Text style={styles.subtitle}>
            {RemoteScreenCopy.setupCardSubtitle(model.status.canSee, model.status.canControl)}
          </Text>
        </View>
        {rows.map((row, index) => (
          <View key={row.id} testID={`setup-step-${row.id}`} style={[styles.row, index === 0 ? styles.rowFirst : null]}>
            <View style={styles.iconWrap}>
              {row.done ? (
                <RemoteScreenIcon
                  name="circle-check"
                  size={22}
                  color={appearance.light ? '#1F883D' : REMOTE_SCREEN_COLORS.good}
                  strokeWidth={1.9}
                />
              ) : (
                <RemoteScreenIcon name="circle-dashed" size={22} color={appearance.muted} />
              )}
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{row.title}</Text>
              <Text style={styles.rowDetail}>{row.detail}</Text>
            </View>
          </View>
        ))}
        <View style={styles.buttonWrap}>
          <Pressable
            testID="setup-copy-steps-button"
            accessibilityRole="button"
            accessibilityLabel={copied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyTheSteps}
            onPress={copySteps}
            style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
          >
            <Text style={styles.buttonLabel}>{copied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyTheSteps}</Text>
          </Pressable>
        </View>
      </View>
      <Text style={styles.footer}>{RemoteScreenCopy.setupCardFooter(rows.length)}</Text>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    section: {
      marginTop: 4,
    },
    sectionLabel: {
      color: appearance.muted,
      fontSize: 12,
      fontWeight: '600',
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      marginTop: 14,
      marginBottom: 8,
    },
    card: {
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      borderRadius: GhostexRadii.section,
      paddingTop: 4,
      paddingBottom: 14,
      overflow: 'hidden',
    },
    header: {
      paddingHorizontal: 14,
      paddingTop: 11,
      paddingBottom: 9,
    },
    title: {
      color: appearance.foreground,
      fontSize: 16,
      lineHeight: 21,
      fontWeight: '600',
    },
    subtitle: {
      marginTop: 2,
      color: appearance.muted,
      fontSize: 13,
      lineHeight: 18,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderTopWidth: GhostexStrokeWidth,
      borderTopColor: appearance.border,
    },
    rowFirst: {
      borderTopWidth: 0,
    },
    iconWrap: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
      minWidth: 0,
    },
    rowTitle: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '500',
    },
    rowDetail: {
      marginTop: 1,
      color: appearance.muted,
      fontSize: 13,
      lineHeight: 18,
    },
    buttonWrap: {
      paddingHorizontal: 14,
      paddingTop: 10,
    },
    button: {
      height: 46,
      borderRadius: 10,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    buttonLabel: {
      color: appearance.foreground,
      fontSize: 15,
      fontWeight: '600',
    },
    footer: {
      marginTop: 8,
      paddingHorizontal: 4,
      color: appearance.muted,
      fontSize: 13,
      lineHeight: 18,
    },
  });

export default SetupStatusCard;
