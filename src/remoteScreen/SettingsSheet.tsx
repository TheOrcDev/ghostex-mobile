/**
 * Remote screen session settings sheet.
 *
 * - Picture while things move (`Sharp` / `Balanced` / `Smooth`): computer's `remoteScreenQuality`
 *   with live `Now: <fps> frames, <delay> ms.` readout.
 * - Save data: phone preference (720p cap for mobile internet, off at first).
 * - Pointer speed (0.5 to 2.0, starts at 1.0) & Follow the pointer when zoomed (on at first): phone prefs.
 * - Reverse mouse / trackpad scrolling (off at first): phone prefs, for a mouse or trackpad connected to the phone.
 * - When I end the session -> Lock <computer>: phone preference, stored per computer.
 * - Allowed on <computer>: read-only summary of Control, Clipboard, Phone microphone (omitted when
 *   an older computer does not report them).
 */

import { useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { SwitchRow } from '../components/common/SwitchRow';
import { RemoteScreenCopy } from '../copy';
import type { Appearance } from '../theme/useAppearance';
import type { RemoteScreenHostDetails, RemoteScreenQuality } from './hostBridge';
import { POINTER_SPEED_MAX, POINTER_SPEED_MIN, POINTER_SPEED_STEP, clampPointerSpeed } from './preferences';
import {
  ListRow,
  REMOTE_SCREEN_COLORS,
  SectionLabel,
  SectionList,
  SegmentedControl,
  ViewerSheet,
  useRemoteScreenAppearance,
  viewerFg74,
} from './ui';

export type SettingsSheetProps = {
  visible: boolean;
  computerName: string;
  /** Current computer `remoteScreenQuality` (`null` while unknown). */
  quality: RemoteScreenQuality | null;
  /** Live frames per second reported by the viewer page (`null` while unknown). */
  liveFps: number | null;
  /** Live mean delay in ms from `healthz` (`null` while unknown). */
  delayMs: number | null;
  /** Brief inline error if changing quality on the computer failed. */
  qualityError?: string | null;
  saveData: boolean;
  pointerSpeed: number;
  /** Minimum selectable pointer speed (`1.0` on older hosts without native `pointer { speed }`). */
  minPointerSpeed?: number;
  followPointerWhenZoomed: boolean;
  reverseMouseScroll: boolean;
  reverseTrackpadScroll: boolean;
  lockOnEnd: boolean;
  /** True when the computer's own `lockOnEndEnabled` setting is on (forces the Lock row on and read-only). */
  hostLockOnEnd?: boolean;
  hostDetails: RemoteScreenHostDetails | null;
  onChangeQuality: (quality: RemoteScreenQuality) => void;
  onChangeSaveData: (on: boolean) => void;
  onChangePointerSpeed: (speed: number) => void;
  onChangeFollowPointer: (on: boolean) => void;
  onChangeReverseMouse: (on: boolean) => void;
  onChangeReverseTrackpad: (on: boolean) => void;
  onChangeLockOnEnd: (on: boolean) => void;
  onBack: () => void;
  onClose: () => void;
};

export default function SettingsSheet({
  visible,
  computerName,
  quality,
  liveFps,
  delayMs,
  qualityError = null,
  saveData,
  pointerSpeed,
  minPointerSpeed = POINTER_SPEED_MIN,
  followPointerWhenZoomed,
  reverseMouseScroll,
  reverseTrackpadScroll,
  lockOnEnd,
  hostLockOnEnd = false,
  hostDetails,
  onChangeQuality,
  onChangeSaveData,
  onChangePointerSpeed,
  onChangeFollowPointer,
  onChangeReverseMouse,
  onChangeReverseTrackpad,
  onChangeLockOnEnd,
  onBack,
  onClose,
}: SettingsSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [sliderWidth, setSliderWidth] = useState(168);

  const selectedQuality: RemoteScreenQuality = quality ?? 'balanced';
  const qualityOptions = useMemo(
    () =>
      [
        { key: 'sharp' as const, label: RemoteScreenCopy.settings.sharp },
        { key: 'balanced' as const, label: RemoteScreenCopy.settings.balanced },
        { key: 'smooth' as const, label: RemoteScreenCopy.settings.smooth },
      ] as const,
    [],
  );

  const effectiveMinSpeed = Math.max(POINTER_SPEED_MIN, Math.min(POINTER_SPEED_MAX, minPointerSpeed));
  const clampedPointerSpeed = Math.max(effectiveMinSpeed, Math.min(POINTER_SPEED_MAX, pointerSpeed));
  const speedRange = Math.max(POINTER_SPEED_STEP, POINTER_SPEED_MAX - effectiveMinSpeed);
  const speedProgress = Math.max(0, Math.min(1, (clampedPointerSpeed - effectiveMinSpeed) / speedRange));

  const updateSpeedAt = (locationX: number) => {
    if (sliderWidth <= 0) return;
    const ratio = Math.max(0, Math.min(1, locationX / sliderWidth));
    const raw = effectiveMinSpeed + ratio * speedRange;
    const stepped = Math.round(raw / POINTER_SPEED_STEP) * POINTER_SPEED_STEP;
    const next = Math.max(effectiveMinSpeed, clampPointerSpeed(stepped));
    if (next !== pointerSpeed) onChangePointerSpeed(next);
  };

  const handleSliderTouch = (event: GestureResponderEvent) => {
    updateSpeedAt(event.nativeEvent.locationX);
  };

  const handleSliderLayout = (event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setSliderWidth(w);
  };

  const trimmedName = computerName.trim();
  const lockSetOnComputer = hostLockOnEnd === true || hostDetails?.lockOnEndEnabled === true;
  const effectiveLockOnEnd = lockSetOnComputer || lockOnEnd;
  const showAllowed = hostDetails?.reportsAllowedFlags === true;
  const clipboardOn = hostDetails?.clipboardEnabled === true;
  const micStatus =
    hostDetails?.micActive === true
      ? { label: RemoteScreenCopy.settings.statusOn, ok: true }
      : hostDetails?.micEnabled === true
        ? { label: RemoteScreenCopy.settings.statusReady, ok: true }
        : hostDetails?.micEnabled === false
          ? { label: RemoteScreenCopy.settings.statusOff, ok: false }
          : { label: RemoteScreenCopy.settings.statusNotSetUp, ok: false };

  return (
    <ViewerSheet
      visible={visible}
      onClose={onClose}
      onBack={onBack}
      backAccessibilityLabel={RemoteScreenCopy.back}
      title={RemoteScreenCopy.settings.title}
      portraitMaxHeight="91%"
      testID="settings-sheet"
    >
      {/* Picture while things move */}
      <SectionLabel style={styles.firstSectionLabel}>{RemoteScreenCopy.settings.qualityHeading}</SectionLabel>
      <SegmentedControl
        options={qualityOptions}
        selected={selectedQuality}
        onSelect={onChangeQuality}
        accessibilityLabel={RemoteScreenCopy.settings.qualityHeading}
      />
      <Text style={styles.qualityDetail}>
        {RemoteScreenCopy.settings.qualityDetail(selectedQuality)}
        {RemoteScreenCopy.settings.qualityLive(liveFps, delayMs)}
      </Text>
      {qualityError !== null && qualityError.length > 0 ? <Text style={styles.errorNote}>{qualityError}</Text> : null}

      <SectionList flush>
        <SwitchRow
          value={saveData}
          onValueChange={onChangeSaveData}
          label={RemoteScreenCopy.settings.saveDataTitle}
          style={styles.switchRow}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{RemoteScreenCopy.settings.saveDataTitle}</Text>
            <Text style={styles.rowDetail}>{RemoteScreenCopy.settings.saveDataDetail}</Text>
          </View>
          <Switch
            value={saveData}
            onValueChange={onChangeSaveData}
            trackColor={{ false: appearance.control, true: appearance.accent }}
            thumbColor={REMOTE_SCREEN_COLORS.white}
          />
        </SwitchRow>
      </SectionList>

      {/* Pointer */}
      <SectionLabel>{RemoteScreenCopy.settings.pointerHeading}</SectionLabel>
      <SectionList flush>
        <View style={styles.switchRow}>
          <Text style={styles.rowTitle}>{RemoteScreenCopy.settings.speedLabel}</Text>
          <View
            testID="settings-pointer-speed-slider"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={RemoteScreenCopy.settings.speedLabel}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            accessibilityValue={{
              min: effectiveMinSpeed,
              max: POINTER_SPEED_MAX,
              now: clampedPointerSpeed,
              text: `${clampedPointerSpeed.toFixed(1)}×`,
            }}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'increment') {
                onChangePointerSpeed(
                  Math.max(effectiveMinSpeed, clampPointerSpeed(clampedPointerSpeed + POINTER_SPEED_STEP)),
                );
              } else if (event.nativeEvent.actionName === 'decrement') {
                onChangePointerSpeed(
                  Math.max(effectiveMinSpeed, clampPointerSpeed(clampedPointerSpeed - POINTER_SPEED_STEP)),
                );
              }
            }}
            // The thumb and track take no touches of their own, or `locationX` would be measured from them.
            pointerEvents="box-only"
            onLayout={handleSliderLayout}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={handleSliderTouch}
            onResponderMove={handleSliderTouch}
            style={styles.sliderTouch}
          >
            <View style={styles.sliderTrack}>
              <View style={[styles.sliderFill, { width: `${speedProgress * 100}%` }]} />
            </View>
            <View
              style={[
                styles.sliderThumb,
                { left: Math.max(0, Math.min(sliderWidth - 24, speedProgress * (sliderWidth - 24))) },
              ]}
            />
          </View>
        </View>

        <SwitchRow
          value={followPointerWhenZoomed}
          onValueChange={onChangeFollowPointer}
          label={RemoteScreenCopy.settings.followPointerLabel}
          style={styles.switchRow}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{RemoteScreenCopy.settings.followPointerLabel}</Text>
          </View>
          <Switch
            value={followPointerWhenZoomed}
            onValueChange={onChangeFollowPointer}
            trackColor={{ false: appearance.control, true: appearance.accent }}
            thumbColor={REMOTE_SCREEN_COLORS.white}
          />
        </SwitchRow>

        <SwitchRow
          value={reverseMouseScroll}
          onValueChange={onChangeReverseMouse}
          label={RemoteScreenCopy.settings.reverseMouseTitle}
          style={styles.switchRow}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{RemoteScreenCopy.settings.reverseMouseTitle}</Text>
            <Text style={styles.rowDetail}>{RemoteScreenCopy.settings.reverseMouseDetail}</Text>
          </View>
          <Switch
            value={reverseMouseScroll}
            onValueChange={onChangeReverseMouse}
            trackColor={{ false: appearance.control, true: appearance.accent }}
            thumbColor={REMOTE_SCREEN_COLORS.white}
          />
        </SwitchRow>

        <SwitchRow
          value={reverseTrackpadScroll}
          onValueChange={onChangeReverseTrackpad}
          label={RemoteScreenCopy.settings.reverseTrackpadTitle}
          style={styles.switchRow}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{RemoteScreenCopy.settings.reverseTrackpadTitle}</Text>
            <Text style={styles.rowDetail}>{RemoteScreenCopy.settings.reverseTrackpadDetail}</Text>
          </View>
          <Switch
            value={reverseTrackpadScroll}
            onValueChange={onChangeReverseTrackpad}
            trackColor={{ false: appearance.control, true: appearance.accent }}
            thumbColor={REMOTE_SCREEN_COLORS.white}
          />
        </SwitchRow>
      </SectionList>

      {/* When I end the session */}
      <SectionLabel>{RemoteScreenCopy.settings.whenEndHeading}</SectionLabel>
      <SectionList flush>
        <SwitchRow
          value={effectiveLockOnEnd}
          disabled={lockSetOnComputer}
          onValueChange={(next) => {
            if (!lockSetOnComputer) onChangeLockOnEnd(next);
          }}
          label={RemoteScreenCopy.settings.lockComputerLabel(trimmedName)}
          style={[styles.switchRow, lockSetOnComputer && styles.switchRowDisabled]}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{RemoteScreenCopy.settings.lockComputerLabel(trimmedName)}</Text>
            {lockSetOnComputer ? (
              <Text testID="settings-lock-set-on-computer" style={styles.rowDetail}>
                {RemoteScreenCopy.settings.lockSetOnComputer(trimmedName)}
              </Text>
            ) : null}
          </View>
          <Switch
            testID="settings-lock-switch"
            value={effectiveLockOnEnd}
            disabled={lockSetOnComputer}
            onValueChange={lockSetOnComputer ? undefined : onChangeLockOnEnd}
            trackColor={{ false: appearance.control, true: appearance.accent }}
            thumbColor={REMOTE_SCREEN_COLORS.white}
          />
        </SwitchRow>
      </SectionList>

      {/* Allowed on <computer> (read-only; left out if computer does not report it) */}
      {showAllowed ? (
        <>
          <SectionLabel>{RemoteScreenCopy.settings.allowedHeading(trimmedName)}</SectionLabel>
          <SectionList flush>
            <ListRow
              compact
              title={RemoteScreenCopy.settings.allowedClipboard}
              value={clipboardOn ? RemoteScreenCopy.settings.statusOn : RemoteScreenCopy.settings.statusOff}
              valueColor={clipboardOn ? REMOTE_SCREEN_COLORS.good : undefined}
            />
            <ListRow
              compact
              title={RemoteScreenCopy.settings.allowedMic}
              value={micStatus.label}
              valueColor={micStatus.ok ? REMOTE_SCREEN_COLORS.good : undefined}
            />
          </SectionList>
          <Text style={styles.footnote}>{RemoteScreenCopy.settings.allowedFootnote}</Text>
        </>
      ) : null}
    </ViewerSheet>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    firstSectionLabel: {
      marginTop: 6,
    },
    qualityDetail: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 7,
      marginBottom: 9,
      marginHorizontal: 2,
    },
    errorNote: {
      color: appearance.danger,
      fontSize: 12.5,
      lineHeight: 17,
      marginBottom: 8,
      marginHorizontal: 2,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      minHeight: 50,
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    switchRowDisabled: {
      opacity: 0.72,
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
      color: fg74,
      fontSize: 12.5,
      lineHeight: 16,
      marginTop: 1,
    },
    sliderTouch: {
      width: 168,
      height: 36,
      justifyContent: 'center',
    },
    sliderTrack: {
      height: 4,
      borderRadius: 2,
      backgroundColor: appearance.control,
      overflow: 'hidden',
    },
    sliderFill: {
      height: '100%',
      borderRadius: 2,
      backgroundColor: appearance.accent,
    },
    sliderThumb: {
      position: 'absolute',
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: REMOTE_SCREEN_COLORS.white,
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
      elevation: 4,
    },
    footnote: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      marginHorizontal: 2,
    },
  });
};
