/**
 * Shared styles and color constants for the Remote screen Voice & Agent drawer.
 */

import { StyleSheet } from 'react-native';

import { GhostexStrokeWidth } from '../../theme/palette';
import type { Appearance } from '../../theme/useAppearance';
import { REMOTE_SCREEN_COLORS, REMOTE_SCREEN_LAYOUT, viewerFg55, viewerFg74 } from '../ui';

export const CONFIRM_BG = 'rgba(251,146,60,0.08)';
export const CONFIRM_BORDER = 'rgba(251,146,60,0.35)';
export const STOP_RED = REMOTE_SCREEN_COLORS.danger;
export const HANGUP_RED = '#DC2626';
export const HANGUP_RED_PRESSED = '#B91C1C';

export const dockStaticStyles = StyleSheet.create({
  tabIconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeDot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});

export function createVoiceDockStyles(appearance: Appearance) {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    portraitDeck: {
      flex: 1,
    },
    portraitDeckPositioned: {
      position: 'absolute',
      zIndex: 12,
    },
    sheetDangerGroup: {
      marginTop: 12,
    },
    landscapePanel: {
      position: 'absolute',
      width: REMOTE_SCREEN_LAYOUT.panelWidth,
      borderRadius: REMOTE_SCREEN_LAYOUT.sheetRadius,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      overflow: 'hidden',
      zIndex: 20,
    },
    vd: {
      flex: 1,
      padding: 9,
    },
    vdLandscape: {
      paddingTop: 10,
      paddingHorizontal: 12,
      paddingBottom: 12,
    },
    segControl: {
      minHeight: 38,
      borderRadius: 14,
      padding: 4,
    },
    tabBody: {
      flex: 1,
      minHeight: 0,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 32,
      paddingTop: 9,
      paddingBottom: 5,
      paddingLeft: 5,
      paddingRight: 3,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      flexShrink: 0,
    },
    statusTitle: {
      flex: 1,
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '700',
    },
    smallPill: {
      height: 30,
      paddingHorizontal: 12,
      borderRadius: 9,
      backgroundColor: appearance.neutralFill,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    dotsPill: {
      paddingHorizontal: 7,
      minWidth: 32,
    },
    smallPillPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    smallPillText: {
      color: appearance.foreground,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
    },
    permBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: 'rgba(255,180,84,0.12)',
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 7,
      marginBottom: 4,
    },
    permBannerText: {
      flex: 1,
      color: REMOTE_SCREEN_COLORS.slow,
      fontSize: 12.5,
      lineHeight: 16,
      fontWeight: '500',
    },
    rowsScroll: {
      flex: 1,
      minHeight: 0,
    },
    rowsContent: {
      paddingVertical: 3,
      paddingHorizontal: 5,
      gap: 2,
    },
    emptyRowsHint: {
      color: fg55,
      fontSize: 13.5,
      lineHeight: 19,
      paddingVertical: 10,
    },
    lineRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 9,
      paddingVertical: 4,
    },
    whoSlot: {
      width: 24,
      minHeight: 19,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    whoYou: {
      color: fg55,
      fontSize: 12,
      lineHeight: 19,
      fontWeight: '600',
    },
    lineText: {
      flex: 1,
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '400',
    },
    lineTextBold: {
      flex: 1,
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '600',
    },
    lineTextSecondary: {
      flex: 1,
      color: fg74,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '400',
    },
    lineTextMuted: {
      flex: 1,
      color: fg55,
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '400',
    },
    tinySpinner: {
      transform: [{ scale: 0.72 }],
    },
    errorRow: {
      paddingHorizontal: 6,
      paddingVertical: 4,
    },
    errorInline: {
      color: STOP_RED,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '500',
    },
    hintLine: {
      color: fg55,
      fontSize: 12.5,
      lineHeight: 17,
      textAlign: 'center',
      paddingBottom: 6,
    },
    sayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingTop: 6,
    },
    agentTypeRow: {
      paddingTop: 4,
      paddingBottom: 8,
    },
    sayInput: {
      flex: 1,
      height: 44,
      borderRadius: 22,
      backgroundColor: 'rgba(255,255,255,0.07)',
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      paddingHorizontal: 16,
      color: appearance.foreground,
      fontSize: 15,
    },
    sayCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: appearance.primaryFill,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    sayCirclePressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    sayCircleRecording: {
      backgroundColor: HANGUP_RED,
    },
    cuaDriverCard: {
      borderRadius: 12,
      backgroundColor: appearance.neutralFill,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 6,
    },
    cuaDriverTitle: {
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '700',
    },
    cuaDriverBody: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 2,
    },
    confirmCard: {
      borderRadius: 12,
      backgroundColor: CONFIRM_BG,
      borderWidth: 1,
      borderColor: CONFIRM_BORDER,
      paddingHorizontal: 14,
      paddingVertical: 13,
      marginTop: 6,
    },
    confirmHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    confirmTextCol: {
      flex: 1,
      minWidth: 0,
    },
    confirmTitle: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '700',
    },
    confirmSummary: {
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 19,
      marginTop: 2,
    },
    confirmButtons: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 12,
    },
    confirmBtn: {
      flex: 1,
      minHeight: 46,
    },
    offWrap: {
      flex: 1,
      justifyContent: 'space-between',
    },
    centeredPane: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      gap: 6,
    },
    centeredTitle: {
      color: appearance.foreground,
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '700',
      textAlign: 'center',
      marginTop: 10,
    },
    centeredSubtitle: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    centeredCta: {
      marginTop: 14,
      paddingHorizontal: 26,
    },
    offFootNote: {
      color: fg55,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
      paddingBottom: 9,
    },
    agentFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingTop: 6,
    },
    agentMuteBtn: {
      flex: 1,
      minHeight: 56,
    },
    hangupCircle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: HANGUP_RED,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    hangupCirclePressed: {
      backgroundColor: HANGUP_RED_PRESSED,
    },
    agentHoldBtn: {
      flex: 1.35,
      height: 56,
      borderRadius: 14,
      backgroundColor: appearance.primaryFill,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 12,
    },
    agentHoldBtnActive: {
      backgroundColor: appearance.primaryFillPressed,
    },
    agentHoldLabel: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
    },
    disabled: {
      opacity: 0.4,
    },
  });
}

export type VoiceDockStyles = ReturnType<typeof createVoiceDockStyles>;
