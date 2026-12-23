/**
 * Always-dark appearance, palette tokens, and responsive portrait/landscape/wide layout metrics
 * for the Remote screen viewer and every sheet/deck mounted inside it.
 * The viewer is always dark (`resolveAppearance(settings, false)`), even when the phone uses a
 * light theme, so chrome and sheets beside the black video frame never glare.
 */

import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { useVerticalBarSpace } from '../../components/common/verticalBar/VerticalBarArea';
import { BOTTOM_BAR_ITEMS_HEIGHT, BOTTOM_BAR_LABEL_MAX_SCALE } from '../../screens/sessions-screen/BottomBar';
import { useSettingsStore } from '../../settings/store';
import { colorWithOpacity } from '../../theme/palette';
import { resolveAppearance, themeColourSettings, type Appearance } from '../../theme/useAppearance';

/** Shared design tokens for the Remote screen viewer and its sheets. */
export const REMOTE_SCREEN_COLORS = {
  page: '#000000',
  glassFill: 'rgba(255,255,255,0.12)',
  glassFillPressed: 'rgba(255,255,255,0.20)',
  glassBorder: 'rgba(255,255,255,0.20)',
  listFill: 'rgba(255,255,255,0.045)',
  stripFill: 'rgba(255,255,255,0.055)',
  segmentTrack: 'rgba(255,255,255,0.06)',
  segmentActive: 'rgba(255,255,255,0.17)',
  keyBadgeFill: 'rgba(255,255,255,0.12)',
  keyPressed: 'rgba(255,255,255,0.36)',
  dimBackdrop: 'rgba(0,0,0,0.55)',
  good: '#63D17A',
  slow: '#FFB454',
  confirm: '#FB923C',
  danger: '#FF7B72',
  live: '#EF4444',
  modifierOneShot: '#007AFF',
  modifierLocked: '#AF52DE',
  modifierLockedBorder: 'rgba(255,255,255,0.70)',
  modifierHeld: '#FFB454',
  modifierHeldText: '#1A1204',
  white: '#FFFFFF',
} as const;

export const REMOTE_SCREEN_LAYOUT = {
  headerHeight: 44,
  headerSideGap: 12,
  headerGap: 8,
  pictureGapBelowHeader: 10,
  maxPortraitPictureHeight: 300,
  deckGap: 12,
  deckRadius: 22,
  barHeight: BOTTOM_BAR_ITEMS_HEIGHT,
  barSideGap: 12,
  barRadius: 22,
  railWidth: 64,
  railBarWidth: 60,
  railBarItemHeight: 60,
  /** The five items of the right rail's bar with its gaps, padding and border. */
  railBarHeight: 5 * 60 + 4 * 2 + 2 * 4 + 2 * 1,
  railInsetGap: 3,
  panelWidth: 328,
  panelVerticalMargin: 10,
  panelRailGap: 8,
  sheetRadius: 20,
  dialogRadius: 10,
  wideMinWidth: 600,
  minTouchTarget: 44,
  labelMaxScale: BOTTOM_BAR_LABEL_MAX_SCALE,
  modeTransitionMs: 220,
} as const;

/** Default MacBook screen aspect ratio (1728 x 1117) until the computer reports its own size. */
export const DEFAULT_DESKTOP_ASPECT = 1728 / 1117;

/** Always-dark viewer appearance, independent of the phone's light/dark theme setting. */
export function useRemoteScreenAppearance(): Appearance {
  const theme = useSettingsStore(useShallow(({ settings }) => themeColourSettings(settings)));
  return useMemo(() => resolveAppearance(theme, false), [theme]);
}

/** Foreground ink at 74% opacity for secondary details and subtitles. */
export function viewerFg74(appearance: Appearance): string {
  return colorWithOpacity(appearance.foreground, 74);
}

/** Foreground ink at 55% opacity for hints, chevrons and section labels. */
export function viewerFg55(appearance: Appearance): string {
  return colorWithOpacity(appearance.foreground, 55);
}

/** Accent tint (24%) used for active states such as Release. */
export function viewerActiveFill(appearance: Appearance): string {
  return colorWithOpacity(appearance.accent, 24);
}

/** Surface colour for sheets and side panels (`appearance.input`, matching `BottomSheet`). */
export function viewerSheetSurface(appearance: Appearance): string {
  return appearance.input;
}

export type PictureFrame = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type RemoteScreenLayoutMetrics = {
  width: number;
  height: number;
  /** True for landscape phones and any wide window / iPad (>= 600 pt wide). */
  isLandscape: boolean;
  topInset: number;
  bottomInset: number;
  leftInset: number;
  rightInset: number;
  /** Portrait header top offset (`insets.top + 3`). */
  headerTop: number;
  /** Portrait picture box top offset (`insets.top + 3 + 44 + 10`, 104 on iPhone 15). */
  pictureTop: number;
  /** Portrait picture height for Trackpad / Keyboard / Voice modes (capped at 300 pt). */
  portraitPictureHeight: number;
  /** Portrait bottom bar distance from the bottom edge (`max(insets.bottom + 6, 12)`). */
  barBottom: number;
  /** Distance from bottom edge to the bottom of the portrait deck / touch box. */
  deckBottom: number;
  /** Top of the portrait deck card in Trackpad / Voice modes. */
  deckTop: number;
  /** Available height for the portrait deck card. */
  deckHeight: number;
  /** Picture box in portrait Trackpad mode. */
  trackpadPictureFrame: PictureFrame;
  /** Picture box in portrait Touch mode (spans down to 12 pt above the bottom bar). */
  touchPictureFrame: PictureFrame;
  /** Left rail X coordinate in landscape. */
  leftRailX: number;
  /** Right rail distance from the right edge in landscape. */
  rightRailRight: number;
  /** Picture box fitted between the left and right rails in landscape. */
  landscapePictureFrame: PictureFrame;
  /** Distance from the right edge to the right-side panel in landscape. */
  panelRight: number;
};

export function computeRemoteScreenLayout({
  width,
  height,
  topInset,
  bottomInset,
  leftInset,
  rightInset,
  desktopAspect = DEFAULT_DESKTOP_ASPECT,
}: {
  width: number;
  height: number;
  topInset: number;
  bottomInset: number;
  leftInset: number;
  rightInset: number;
  desktopAspect?: number;
}): RemoteScreenLayoutMetrics {
  const safeAspect = Number.isFinite(desktopAspect) && desktopAspect > 0.2 ? desktopAspect : DEFAULT_DESKTOP_ASPECT;
  const isLandscape = width >= REMOTE_SCREEN_LAYOUT.wideMinWidth || width > height;

  const headerTop = topInset + 3;
  const pictureTop = headerTop + REMOTE_SCREEN_LAYOUT.headerHeight + REMOTE_SCREEN_LAYOUT.pictureGapBelowHeader;
  const barBottom = Math.max(bottomInset + 6, REMOTE_SCREEN_LAYOUT.barSideGap);
  const deckBottom = barBottom + REMOTE_SCREEN_LAYOUT.barHeight + REMOTE_SCREEN_LAYOUT.deckGap;

  const portraitAvailableW = Math.max(1, width - leftInset - rightInset);
  const rawPortraitPicH = Math.round(portraitAvailableW / safeAspect);
  const maxBudgetForDeck = Math.max(140, height - pictureTop - deckBottom - 160);
  const portraitPictureHeight = Math.max(
    140,
    Math.min(REMOTE_SCREEN_LAYOUT.maxPortraitPictureHeight, rawPortraitPicH, maxBudgetForDeck),
  );
  const deckTop = pictureTop + portraitPictureHeight + REMOTE_SCREEN_LAYOUT.deckGap;
  const deckHeight = Math.max(0, height - deckTop - deckBottom);
  const touchPictureHeight = Math.max(portraitPictureHeight, height - pictureTop - deckBottom);

  const trackpadPictureFrame: PictureFrame = {
    x: leftInset,
    y: pictureTop,
    w: portraitAvailableW,
    h: portraitPictureHeight,
  };
  const touchPictureFrame: PictureFrame = {
    x: leftInset,
    y: pictureTop,
    w: portraitAvailableW,
    h: touchPictureHeight,
  };

  const leftRailX = leftInset + REMOTE_SCREEN_LAYOUT.railInsetGap;
  const rightRailRight = rightInset + REMOTE_SCREEN_LAYOUT.railInsetGap;
  const railSpanLeft = leftRailX + REMOTE_SCREEN_LAYOUT.railWidth + 6;
  const railSpanRight = rightRailRight + REMOTE_SCREEN_LAYOUT.railWidth + 6;
  const landscapeBoxW = Math.max(120, width - railSpanLeft - railSpanRight);
  const landscapePictureFrame: PictureFrame = {
    x: railSpanLeft,
    y: 0,
    w: landscapeBoxW,
    h: height,
  };
  const panelRight = rightRailRight + REMOTE_SCREEN_LAYOUT.railWidth + REMOTE_SCREEN_LAYOUT.panelRailGap;

  return {
    width,
    height,
    isLandscape,
    topInset,
    bottomInset,
    leftInset,
    rightInset,
    headerTop,
    pictureTop,
    portraitPictureHeight,
    barBottom,
    deckBottom,
    deckTop,
    deckHeight,
    trackpadPictureFrame,
    touchPictureFrame,
    leftRailX,
    rightRailRight,
    landscapePictureFrame,
    panelRight,
  };
}

export function useRemoteScreenLayout(desktopAspect: number = DEFAULT_DESKTOP_ASPECT): RemoteScreenLayoutMetrics {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const verticalBar = useVerticalBarSpace();

  return useMemo(
    () =>
      computeRemoteScreenLayout({
        width,
        height,
        topInset: insets.top,
        bottomInset: insets.bottom,
        leftInset: Math.max(insets.left, verticalBar.left),
        rightInset: Math.max(insets.right, verticalBar.right),
        desktopAspect,
      }),
    [
      width,
      height,
      insets.top,
      insets.bottom,
      insets.left,
      insets.right,
      verticalBar.left,
      verticalBar.right,
      desktopAspect,
    ],
  );
}
