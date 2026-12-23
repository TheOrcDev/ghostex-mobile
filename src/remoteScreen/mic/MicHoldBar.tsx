/**
 * `MicHoldBar.tsx`: the Microphone tab inside `VoiceAgentDock`.
 * Covers every state:
 * - Ready: Hold to talk + Keep on + per-computer Shortcuts row.
 * - While holding: `#DC2626` red talk button, live 17-bar level waveform, `#FF8B8B` title.
 * - Kept on: elapsed `M:SS` timer, `Tap to mute` / `Muted. Tap to talk` (zero red when muted).
 * - Not ready: setup checklist (platform-aware macOS / Windows / Linux rows).
 * - `blocked`: phone microphone permission denied/blocked with `Open Settings`.
 * - `muted-by-host`: session-only mute from the computer's share bar (`Muted on <computer>`).
 * - Older computer without microphone support (`micSupported === false`).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { RemoteScreenCopy } from '../../copy';
import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import type { Appearance } from '../../theme/useAppearance';
import {
  DeckButton,
  KeyBadge,
  ListRow,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  SectionList,
  useRemoteScreenAppearance,
  viewerFg55,
  viewerFg74,
} from '../ui';
import { renderShortcutIcon } from './MicShortcutsSheet';
import {
  MIC_RED_FILL,
  MIC_RED_KEEP_BORDER,
  MIC_RED_KEEP_FILL,
  MIC_RED_KEEP_TEXT,
  MIC_RED_TEXT,
  MicWaveform,
} from './MicWaveform';
import { computerHearing } from './micHearingModel';
import { MIC_SUBTITLE_LINE_HEIGHT, MIC_SUBTITLE_LINES, micSubtitleHeight } from './micLayout';
import { formatMicElapsed, isMacPlatform, type MicComputerPlatform, type MicShortcut } from './micShortcutsModel';
import { PTT_RETENTION, type RemoteScreenMicDriverInfo } from './types';
import type { UseRemoteScreenMicResult } from './useRemoteScreenMic';

export type MicHoldBarProps = {
  /** Reactive microphone hook returned by `useRemoteScreenMic`. */
  mic: Pick<
    UseRemoteScreenMicResult,
    | 'status'
    | 'mode'
    | 'isTalking'
    | 'isArmed'
    | 'keptOn'
    | 'keptMuted'
    | 'liveStartedAtMs'
    | 'canTalk'
    | 'level'
    | 'message'
    | 'driverDeviceName'
    | 'driverInstallHint'
    | 'driverSetupUrl'
    | 'pttDown'
    | 'pttUp'
    | 'toggleKeepOn'
    | 'toggleKeepOnMute'
    | 'openPermissionSettings'
    | 'hearing'
    | 'listeners'
    | 'route'
    | 'routeContradicted'
    | 'nobodyListening'
    | 'switchesOnPress'
    | 'elsewhereAfterSwitch'
  > & { controller?: UseRemoteScreenMicResult['controller'] };
  /** Human-readable computer name (e.g. `"MacBook Pro"`). */
  computerName: string;
  /** Host platform (`"macos"`, `"windows"`, `"linux"`), used for setup checklist & shortcut defaults. */
  computerPlatform?: MicComputerPlatform | null;
  /** Whether the connected computer's gxserver supports phone microphone (`false` shows update hint). */
  micSupported?: boolean;
  /** Host's `remoteScreenMic` switch state (for the 2-step setup checklist). */
  micEnabled?: boolean | null;
  /** Host's virtual microphone driver metadata (`micDriver`, for the setup checklist). */
  micDriver?: RemoteScreenMicDriverInfo | null;
  /** Sends a shortcut's key sequence to the computer. */
  onSendShortcut?: (shortcut: MicShortcut) => void;
  /** The buttons to show, or `null` until the computer first answered. */
  shortcuts: readonly MicShortcut[] | null;
  onEditShortcuts: () => void;
  testID?: string;
};

type SetupStepItem = {
  id: string;
  done: boolean;
  title: string;
  detail: string;
};

/** What apps on the computer call the microphone this phone talks into. */
function appsDeviceName(platform: string, deviceName: string | null | undefined): string {
  const name = deviceName?.trim() ?? '';
  // Windows reports the cable's own name; apps there list its recording side.
  if (platform === 'windows' && /cable|vb-audio/i.test(name)) return RemoteScreenMicCopy.setupFootWindowsDevice;
  return name || RemoteScreenMicCopy.setupFootMacDevice;
}

export function MicHoldBar({
  mic,
  computerName,
  computerPlatform,
  micSupported = true,
  micEnabled,
  micDriver,
  onSendShortcut,
  shortcuts,
  onEditShortcuts,
  testID = 'remote-screen-mic-hold-bar',
}: MicHoldBarProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { fontScale } = useWindowDimensions();
  const subtitleHeight = micSubtitleHeight(Math.min(fontScale, REMOTE_SCREEN_LAYOUT.labelMaxScale));
  const fg55 = viewerFg55(appearance);
  const fg74 = viewerFg74(appearance);

  const resolvedPlatform = (micDriver?.platform || computerPlatform || 'macos').toLowerCase();

  // Release any active PTT hold if this view unmounts (e.g. weak-link overlay or tab switch)
  // or becomes disabled while a finger is still down, since RN won't fire onPressOut on unmount.
  const pttHoldingRef = useRef(false);
  const pttUpRef = useRef(mic.pttUp);
  pttUpRef.current = mic.pttUp;
  const pttBlocked =
    !micSupported ||
    mic.status === 'blocked' ||
    mic.status === 'host-disabled' ||
    mic.status === 'driver-missing' ||
    mic.status === 'muted-by-host' ||
    mic.status === 'computer-locked' ||
    mic.status === 'cannot-control' ||
    (!mic.canTalk && !mic.isTalking);

  useEffect(() => {
    if (pttBlocked && pttHoldingRef.current) {
      pttHoldingRef.current = false;
      pttUpRef.current();
    }
  }, [pttBlocked]);

  useEffect(() => {
    return () => {
      if (pttHoldingRef.current) {
        pttHoldingRef.current = false;
        pttUpRef.current();
      }
    };
  }, []);

  // Live 1-second ticker for `On for 0:42. It stays on in every mode.`.
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  useEffect(() => {
    const startMs = mic.liveStartedAtMs;
    if (startMs === null) {
      setElapsedSeconds(0);
      return;
    }
    const update = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [mic.liveStartedAtMs]);

  // 1. Older computer without phone microphone support.
  if (!micSupported) {
    return (
      <View testID={testID} style={styles.root}>
        <View style={styles.stateCenter}>
          <RemoteScreenIcon name="microphone-off" size={28} color={fg55} />
          <Text style={styles.stateTitle}>{RemoteScreenMicCopy.unavailableTitle}</Text>
          <Text style={styles.stateSub}>{RemoteScreenMicCopy.unavailableBody(computerName)}</Text>
        </View>
      </View>
    );
  }

  // 2. Phone OS microphone permission blocked.
  if (mic.status === 'blocked') {
    return (
      <View testID={testID} style={styles.root}>
        <View style={styles.stateCenter}>
          <RemoteScreenIcon name="microphone-off" size={28} color={fg55} />
          <Text style={styles.stateTitle}>{RemoteScreenMicCopy.blockedTitle}</Text>
          <Text style={styles.stateSub}>{RemoteScreenMicCopy.blockedBody}</Text>
          <DeckButton
            testID="mic-open-settings-btn"
            label={RemoteScreenMicCopy.openSettings}
            variant="primary"
            radius={14}
            style={styles.stateAction}
            onPress={() => {
              void mic.openPermissionSettings();
            }}
          />
        </View>
      </View>
    );
  }

  // 3. Computer not ready: `host-disabled` or `driver-missing`.
  if (mic.status === 'host-disabled' || mic.status === 'driver-missing') {
    const switchDone = micEnabled === true || mic.status === 'driver-missing';
    const driverDone = micDriver?.ready === true;
    const steps: SetupStepItem[] = [
      {
        id: 'setting',
        done: switchDone,
        title: RemoteScreenMicCopy.stepTurnOnTitle,
        detail: switchDone ? RemoteScreenMicCopy.stepOn : RemoteScreenMicCopy.stepSettingsPath,
      },
    ];

    if (isMacPlatform(resolvedPlatform)) {
      const needsReload = !driverDone && micDriver?.driverInstalled === true;
      steps.push({
        id: 'macos-driver',
        done: driverDone,
        title: needsReload ? RemoteScreenMicCopy.stepReloadMacTitle : RemoteScreenMicCopy.stepInstallMacTitle,
        detail: driverDone
          ? RemoteScreenMicCopy.stepReady
          : needsReload
            ? RemoteScreenMicCopy.stepReloadMacDetail(computerName)
            : RemoteScreenMicCopy.stepInstallMacDetail,
      });
    } else if (resolvedPlatform === 'windows') {
      const setupUrl = micDriver?.setupUrl || mic.driverSetupUrl || 'https://vb-audio.com/Cable/';
      steps.push({
        id: 'windows-driver',
        done: driverDone,
        title: RemoteScreenMicCopy.stepInstallWinTitle,
        // It installs on the computer, so the phone names the address instead of opening it here.
        detail: driverDone
          ? micDriver?.deviceName || RemoteScreenMicCopy.stepReady
          : RemoteScreenMicCopy.stepInstallWinDetail(
              computerName,
              setupUrl.replace(/^https?:\/\//u, '').replace(/\/$/u, ''),
            ),
      });
    } else if (micDriver?.ready === false) {
      steps.push({
        id: 'linux-sound',
        done: false,
        title: RemoteScreenMicCopy.stepLinuxSoundTitle,
        detail: micDriver.installHint || mic.driverInstallHint || RemoteScreenMicCopy.stepLinuxSoundFallback,
      });
    }

    if (mic.status === 'driver-missing' && steps.every((step) => step.done)) {
      return (
        <View testID={testID} style={styles.root}>
          <View style={styles.stateCenter}>
            <RemoteScreenIcon name="microphone-off" size={28} color={fg55} />
            <Text style={styles.stateTitle}>{RemoteScreenMicCopy.reopenTitle}</Text>
            <Text style={styles.stateSub}>{RemoteScreenMicCopy.reopenBody}</Text>
          </View>
        </View>
      );
    }

    const stepHeading =
      steps.length > 1
        ? RemoteScreenMicCopy.twoStepsHeading(computerName)
        : RemoteScreenMicCopy.oneStepHeading(computerName);

    const footDevice =
      resolvedPlatform === 'windows'
        ? RemoteScreenMicCopy.setupFootWindowsDevice
        : RemoteScreenMicCopy.setupFootMacDevice;

    return (
      <View testID={testID} style={styles.root}>
        <View style={styles.setupHead}>
          <Text style={styles.title}>{stepHeading}</Text>
          <Text style={styles.sub}>{RemoteScreenMicCopy.setupSettingsLine}</Text>
        </View>
        <SectionList style={styles.setupList}>
          {steps.map((step) => (
            <ListRow
              key={step.id}
              testID={`mic-setup-step-${step.id}`}
              iconNode={
                step.done ? (
                  <RemoteScreenIcon name="circle-check" size={22} color={REMOTE_SCREEN_COLORS.good} strokeWidth={1.8} />
                ) : (
                  <RemoteScreenIcon name="circle-dashed" size={22} color={fg55} strokeWidth={1.8} />
                )
              }
              title={step.title}
              detail={step.detail}
            />
          ))}
        </SectionList>
        <Text style={styles.setupFoot}>{RemoteScreenMicCopy.setupFootnote(footDevice)}</Text>
      </View>
    );
  }

  // 4. Muted for this session on the computer's share bar.
  if (mic.status === 'muted-by-host') {
    return (
      <View testID={testID} style={styles.root}>
        <View style={styles.stateCenter}>
          <RemoteScreenIcon name="microphone-off" size={28} color={fg74} />
          <Text style={styles.stateTitle}>{RemoteScreenMicCopy.mutedOnHostTitle(computerName)}</Text>
          <Text style={styles.stateSub}>{RemoteScreenMicCopy.mutedOnHostBody(computerName)}</Text>
        </View>
        {renderShortcutsSection()}
      </View>
    );
  }

  // 5. The computer is locked, or takes no input from this phone.
  if (mic.status === 'computer-locked' || mic.status === 'cannot-control') {
    const locked = mic.status === 'computer-locked';
    return (
      <View testID={testID} style={styles.root}>
        <View style={styles.stateCenter}>
          <RemoteScreenIcon name={locked ? 'lock' : 'eye'} size={26} color={fg55} />
          <Text style={styles.stateTitle}>
            {locked
              ? RemoteScreenCopy.clipboardLockedTitle(computerName)
              : RemoteScreenCopy.cannotControl.title(computerName)}
          </Text>
          <Text style={styles.stateSub}>
            {locked ? RemoteScreenMicCopy.computerLockedMessage : RemoteScreenCopy.cannotControl.body(computerName)}
          </Text>
        </View>
      </View>
    );
  }

  // 6. Ready / Hold to talk / Talking / Kept on / Muted.
  const deviceLabel = appsDeviceName(resolvedPlatform, mic.driverDeviceName);
  const talking = mic.isTalking;
  const keptRed = mic.keptOn && talking;
  const talkDisabled = !mic.canTalk && !talking;

  const titleText = talking
    ? RemoteScreenMicCopy.talkingTitle(computerName)
    : RemoteScreenMicCopy.idleTitle(computerName);

  // What the computer itself reports wins over the usual line: a voice that does not arrive, an
  // app listening to another microphone, who hears you.
  // A problem it reports always shows; who hears you gives way to Keep on's own line.
  const hearing = computerHearing(mic, computerName, deviceLabel);
  const subtitleText =
    (mic.status === 'interrupted' || mic.status === 'error') && mic.message
      ? mic.message
      : hearing !== null && hearing.warning
        ? hearing.text
        : mic.keptOn && talking
          ? RemoteScreenMicCopy.keptOnElapsed(formatMicElapsed(elapsedSeconds))
          : mic.keptOn && mic.keptMuted
            ? RemoteScreenMicCopy.keptMutedSubtitle
            : hearing !== null
              ? hearing.text
              : RemoteScreenMicCopy.heardAsSubtitle(deviceLabel);

  const talkLabel = mic.keptOn
    ? talking
      ? RemoteScreenMicCopy.tapToMute
      : mic.keptMuted
        ? RemoteScreenMicCopy.mutedTapToTalk
        : RemoteScreenMicCopy.starting
    : talking
      ? RemoteScreenMicCopy.letGoToStop
      : mic.status === 'connecting'
        ? RemoteScreenMicCopy.starting
        : RemoteScreenMicCopy.holdToTalk;

  const talkInk = talking ? REMOTE_SCREEN_COLORS.white : appearance.foreground;
  const keepLabel = mic.keptOn ? RemoteScreenMicCopy.keptOn : RemoteScreenMicCopy.keepOn;
  const keepInk = keptRed ? MIC_RED_KEEP_TEXT : appearance.foreground;

  function renderShortcutsSection() {
    if (shortcuts === null) return null;
    return (
      <View style={styles.shortcutsBlock}>
        <View style={styles.shortcutsHeader}>
          <Text style={styles.shortcutsHeading} numberOfLines={1}>
            {RemoteScreenMicCopy.shortcutsHeading(computerName)}
          </Text>
          {shortcuts.length > 0 ? (
            <Pressable
              testID="mic-shortcuts-edit"
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenMicCopy.editShortcutsLabel}
              hitSlop={8}
              onPress={onEditShortcuts}
            >
              <Text style={styles.shortcutsEdit}>{RemoteScreenMicCopy.edit}</Text>
            </Pressable>
          ) : null}
        </View>

        {shortcuts.length === 0 ? (
          <DeckButton
            testID="mic-shortcuts-empty-add"
            label={RemoteScreenMicCopy.addShortcut}
            iconNode={<RemoteScreenIcon name="plus" size={18} color={appearance.foreground} strokeWidth={2} />}
            radius={14}
            onPress={onEditShortcuts}
          />
        ) : (
          <View style={[styles.shortcutsRow, shortcuts.length > 2 && styles.shortcutsGrid]}>
            {shortcuts.map((shortcut) => (
              <Pressable
                key={shortcut.id}
                testID={`mic-shortcut-btn-${shortcut.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${shortcut.label} (${shortcut.keys.join(' ')})`}
                onPress={() => onSendShortcut?.(shortcut)}
                style={({ pressed }) => [
                  styles.shortcutBtn,
                  shortcuts.length > 2 && styles.shortcutBtnGrid,
                  pressed && styles.shortcutBtnPressed,
                ]}
              >
                {renderShortcutIcon(shortcut.icon, 18, appearance.foreground)}
                <Text
                  style={styles.shortcutLabel}
                  numberOfLines={1}
                  maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
                >
                  {shortcut.label}
                </Text>
                <View style={styles.shortcutBadges}>
                  {shortcut.keys.map((key, idx) => (
                    <KeyBadge key={`${key}-${idx}`} label={key} style={styles.shortcutKeyBadge} />
                  ))}
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  }

  return (
    <View testID={testID} style={styles.root}>
      <View style={styles.head}>
        <Text testID="mic-title" style={[styles.title, talking && styles.titleRed]} numberOfLines={1}>
          {titleText}
        </Text>
        <Text
          testID="mic-subtitle"
          style={[styles.sub, { height: subtitleHeight }]}
          numberOfLines={MIC_SUBTITLE_LINES}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {subtitleText}
        </Text>
      </View>

      <View style={styles.controlsRow}>
        <Pressable
          testID="mic-talk-button"
          accessibilityRole="button"
          accessibilityLabel={talkLabel}
          accessibilityState={{ disabled: talkDisabled, selected: talking }}
          disabled={talkDisabled}
          pressRetentionOffset={PTT_RETENTION}
          onPressIn={
            mic.keptOn
              ? undefined
              : () => {
                  pttHoldingRef.current = true;
                  void mic.pttDown();
                }
          }
          onPressOut={
            mic.keptOn
              ? undefined
              : () => {
                  pttHoldingRef.current = false;
                  mic.pttUp();
                }
          }
          onPress={
            mic.keptOn
              ? () => {
                  void mic.toggleKeepOnMute();
                }
              : undefined
          }
          style={({ pressed }) => [
            styles.talkBtn,
            talking && styles.talkBtnRed,
            pressed && !talking && styles.talkBtnPressed,
            talkDisabled && styles.disabled,
          ]}
        >
          <MicWaveform
            active={talking}
            level={mic.level}
            controller={mic.controller}
            color={talkInk}
            variant="portrait"
          />
          <Text
            testID="mic-talk-label"
            style={[styles.talkLabel, { color: talkInk }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.25}
          >
            {talkLabel}
          </Text>
        </Pressable>

        <Pressable
          testID="mic-keep-on-button"
          accessibilityRole="button"
          accessibilityLabel={keepLabel}
          accessibilityState={{ disabled: talkDisabled && !mic.keptOn, selected: mic.keptOn }}
          disabled={talkDisabled && !mic.keptOn}
          onPress={() => {
            void mic.toggleKeepOn();
          }}
          style={({ pressed }) => [
            styles.keepBtn,
            keptRed && styles.keepBtnRed,
            mic.keptOn && mic.keptMuted && styles.keepBtnMuted,
            pressed && !keptRed && styles.keepBtnPressed,
            talkDisabled && !mic.keptOn && styles.disabled,
          ]}
        >
          {mic.keptOn ? (
            <RemoteScreenIcon name="lock" size={24} color={keepInk} strokeWidth={1.9} />
          ) : (
            <RemoteScreenIcon name="lock-open" size={24} color={keepInk} strokeWidth={1.9} />
          )}
          <Text
            testID="mic-keep-on-label"
            style={[styles.keepLabel, { color: keepInk }]}
            numberOfLines={1}
            maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
          >
            {keepLabel}
          </Text>
        </Pressable>
      </View>

      {renderShortcutsSection()}
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    root: {
      flex: 1,
      minHeight: 0,
    },
    head: {
      paddingTop: 12,
      paddingHorizontal: 5,
      paddingBottom: 11,
    },
    setupHead: {
      paddingTop: 16,
      paddingHorizontal: 5,
      paddingBottom: 12,
    },
    title: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '700',
    },
    titleRed: {
      color: MIC_RED_TEXT,
    },
    sub: {
      color: fg74,
      fontSize: 13,
      lineHeight: MIC_SUBTITLE_LINE_HEIGHT,
      marginTop: 2,
    },
    controlsRow: {
      flex: 1,
      minHeight: 112,
      flexDirection: 'row',
      gap: 8,
    },
    talkBtn: {
      flex: 1,
      minWidth: 0,
      borderRadius: 22,
      backgroundColor: appearance.primaryFill,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      paddingHorizontal: 12,
    },
    talkBtnPressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    talkBtnRed: {
      backgroundColor: MIC_RED_FILL,
    },
    talkLabel: {
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '600',
    },
    keepBtn: {
      width: 88,
      borderRadius: 22,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 6,
    },
    keepBtnPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    keepBtnRed: {
      backgroundColor: MIC_RED_KEEP_FILL,
      borderWidth: 1,
      borderColor: MIC_RED_KEEP_BORDER,
    },
    keepBtnMuted: {
      borderWidth: 1,
      borderColor: appearance.border,
    },
    keepLabel: {
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
      textAlign: 'center',
    },
    shortcutsBlock: {
      flexGrow: 0,
    },
    shortcutsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 12,
      paddingHorizontal: 5,
      paddingBottom: 7,
    },
    shortcutsHeading: {
      color: fg55,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
      flex: 1,
      marginRight: 8,
    },
    shortcutsEdit: {
      color: fg74,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
    },
    shortcutsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    shortcutsGrid: {
      flexWrap: 'wrap',
    },
    shortcutBtn: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      height: 48,
      borderRadius: 14,
      backgroundColor: appearance.neutralFill,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
    },
    shortcutBtnGrid: {
      flexBasis: '48%',
      height: 44,
    },
    shortcutBtnPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    shortcutLabel: {
      color: appearance.foreground,
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '600',
      flexShrink: 1,
    },
    shortcutBadges: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      flexShrink: 0,
    },
    shortcutKeyBadge: {
      minWidth: 21,
      height: 22,
      paddingHorizontal: 5,
    },
    setupList: {
      marginBottom: 0,
    },
    setupFoot: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      paddingTop: 12,
      paddingHorizontal: 5,
    },
    stateCenter: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 22,
      gap: 6,
    },
    stateTitle: {
      color: appearance.foreground,
      fontSize: 16,
      lineHeight: 21,
      fontWeight: '700',
      marginTop: 6,
      textAlign: 'center',
    },
    stateSub: {
      color: fg74,
      fontSize: 13.5,
      lineHeight: 19,
      textAlign: 'center',
    },
    stateAction: {
      marginTop: 12,
      paddingHorizontal: 22,
    },
    disabled: {
      opacity: 0.45,
    },
  });
};
