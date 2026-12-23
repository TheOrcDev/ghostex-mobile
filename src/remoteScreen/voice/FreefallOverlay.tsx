/**
 * Compact one-line Freefall status strip shown on other Remote Screen surfaces (Trackpad, Touch,
 * Keyboard) while Freefall is actively working or waiting on a safety confirmation
 * .
 * When both `HeldKeysRibbon` and `FreefallOverlay` are visible, `HeldKeysRibbon` stays on top.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import { GhostexStrokeWidth } from '../../theme/palette';
import type { Appearance } from '../../theme/useAppearance';
import {
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
} from '../ui';
import type { FreefallRemoteState } from './freefallApi';
import { deriveFreefallOverlay, type FreefallOverlayModel } from './freefallOverlayModel';
import { FreefallAppIcon } from './voiceIcons';

export { deriveFreefallOverlay, type FreefallOverlayModel };

const CONFIRM_BG = 'rgba(251,146,60,0.14)';
const CONFIRM_BORDER = 'rgba(251,146,60,0.45)';
const STOP_RED = REMOTE_SCREEN_COLORS.danger;

export type FreefallOverlayProps = {
  state: FreefallRemoteState | null;
  /** Opens the Voice drawer directly on the Freefall tab. */
  onOpenFreefall: () => void;
  /** Stops the running Freefall task (leaves Freefall turned on). */
  onStopTask: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/**
 * Single-row Freefall strip for non-Voice surfaces:
 * - Working: Freefall icon + current step + red Stop button.
 * - Asking: orange tint + ShieldCheck + "Freefall asks first" + primary Answer button.
 */
export default function FreefallOverlay({
  state,
  onOpenFreefall,
  onStopTask,
  style,
  testID = 'freefall-overlay-strip',
}: FreefallOverlayProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const model = useMemo(() => deriveFreefallOverlay(state), [state]);

  if (model.kind === 'hidden') return null;

  const isConfirm = model.kind === 'confirm';

  return (
    <View
      testID={testID}
      style={[styles.strip, isConfirm && styles.stripConfirm, style]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          isConfirm
            ? RemoteScreenVoiceCopy.overlayOpenConfirmLabel
            : RemoteScreenVoiceCopy.overlayOpenWorkingLabel(model.text)
        }
        onPress={onOpenFreefall}
        style={({ pressed }) => [styles.mainArea, pressed && styles.mainAreaPressed]}
      >
        {isConfirm ? (
          <RemoteScreenIcon name="shield-check" size={18} color={REMOTE_SCREEN_COLORS.confirm} />
        ) : (
          <FreefallAppIcon size={20} />
        )}
        <Text
          style={[styles.label, isConfirm && styles.labelConfirm]}
          numberOfLines={1}
          ellipsizeMode="tail"
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {model.text}
        </Text>
      </Pressable>
      {isConfirm ? (
        <Pressable
          testID="freefall-overlay-answer"
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenVoiceCopy.overlayAnswerLabel}
          onPress={onOpenFreefall}
          style={({ pressed }) => [
            styles.actionBtn,
            styles.answerBtn,
            pressed && styles.answerBtnPressed,
          ]}
        >
          <Text
            style={styles.answerText}
            numberOfLines={1}
            maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
          >
            {RemoteScreenVoiceCopy.answer}
          </Text>
        </Pressable>
      ) : (
        <Pressable
          testID="freefall-overlay-stop"
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenVoiceCopy.stopTaskLabel}
          onPress={onStopTask}
          style={({ pressed }) => [styles.actionBtn, pressed && styles.stopBtnPressed]}
        >
          <Text
            style={styles.stopText}
            numberOfLines={1}
            maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
          >
            {RemoteScreenVoiceCopy.stop}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 44,
      borderRadius: 14,
      paddingLeft: 10,
      paddingRight: 7,
      paddingVertical: 6,
      gap: 8,
      backgroundColor: REMOTE_SCREEN_COLORS.stripFill,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    stripConfirm: {
      backgroundColor: CONFIRM_BG,
      borderColor: CONFIRM_BORDER,
    },
    mainArea: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      minHeight: 32,
    },
    mainAreaPressed: {
      opacity: 0.78,
    },
    label: {
      flex: 1,
      minWidth: 0,
      color: appearance.foreground,
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '500',
    },
    labelConfirm: {
      color: appearance.foreground,
      fontWeight: '600',
    },
    actionBtn: {
      height: 32,
      minWidth: 56,
      paddingHorizontal: 12,
      borderRadius: 9,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stopBtnPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    stopText: {
      color: STOP_RED,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
    },
    answerBtn: {
      backgroundColor: appearance.primaryFill,
    },
    answerBtnPressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    answerText: {
      color: appearance.foreground,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
    },
  });
