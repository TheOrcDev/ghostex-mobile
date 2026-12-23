/**
 * Where Broadcast mode's pill goes while the viewer or the snapshot is open, so that it covers no control of theirs:
 * right below the header, or in landscape, where the viewer has no header, in the corner above the right rail's bar.
 */

import { Platform } from 'react-native';

import type { BroadcastPillPlace } from '../components/common/broadcastPillPlace';
import { REMOTE_SCREEN_LAYOUT, type RemoteScreenLayoutMetrics } from './ui/theme';

const PILL_HEIGHT = 24;
/** Between the pill and our header, or the right rail's bar. */
const GAP = 3;
/** The pill's usual distance from the top of a landscape screen (`BroadcastIndicator.tsx`). */
const LANDSCAPE_TOP = 10;
/** From the corner's pill to the screen's edge: clear of the screen's rounding and of an open right panel's Close. */
const CORNER_GAP = 17;
/** From this side inset on (iPhones with Face ID, from the XR) the pill fits between those two. */
const CORNER_MIN_INSET = 47;
/** Any higher and the screen's rounding cuts the pill: the iPhone minis, and every iPhone with Display Zoom. */
const CORNER_MIN_TOP = 8;

/** A panel over the picture in landscape: beside the left rail (Displays and windows) or beside the right one. */
export type ViewerSidePanel = 'left' | 'right' | null;

/** Right below a header that ends at `bottom`, in the middle between the insets `left` and `right`. */
export function pillBelowHeader(bottom: number, left: number, right: number): BroadcastPillPlace {
  return { top: bottom + GAP, left, right };
}

/** What a portrait sheet leaves free at the top while the pill is there, or a tall one would have it on its grabber. */
export function roomForPill(layout: RemoteScreenLayoutMetrics): number {
  return layout.headerTop + REMOTE_SCREEN_LAYOUT.headerHeight + GAP + PILL_HEIGHT;
}

/**
 * The corner beside the picture and above the right rail's bar, or `null` where it has no room for the pill. Only on
 * iPhones: Android's side inset can be the system's own bar, which lies over the app.
 */
function cornerPlace(layout: RemoteScreenLayoutMetrics): BroadcastPillPlace | null {
  const barTop = (layout.height - REMOTE_SCREEN_LAYOUT.railBarHeight) / 2;
  const top = barTop - GAP - PILL_HEIGHT;
  if (Platform.OS !== 'ios' || layout.rightInset < CORNER_MIN_INSET || top < CORNER_MIN_TOP) return null;
  return { top, right: CORNER_GAP, align: 'right' };
}

/** `null` leaves the pill in its usual place, the top centre. */
export function viewerPillPlace(
  layout: RemoteScreenLayoutMetrics,
  sidePanel: ViewerSidePanel,
): BroadcastPillPlace | null {
  if (!layout.isLandscape) {
    return pillBelowHeader(layout.headerTop + REMOTE_SCREEN_LAYOUT.headerHeight, layout.leftInset, layout.rightInset);
  }
  const corner = cornerPlace(layout);
  if (corner !== null || sidePanel === null) return corner;
  // Over what the open panel leaves of the picture, clear of the panel's own buttons.
  const picture = layout.landscapePictureFrame;
  const panelSpan = REMOTE_SCREEN_LAYOUT.panelWidth + REMOTE_SCREEN_LAYOUT.panelRailGap;
  const railRight = layout.leftRailX + REMOTE_SCREEN_LAYOUT.railWidth;
  return {
    top: Math.max(layout.topInset + 4, LANDSCAPE_TOP),
    left: sidePanel === 'left' ? railRight + panelSpan : picture.x,
    right:
      sidePanel === 'right'
        ? layout.panelRight + REMOTE_SCREEN_LAYOUT.panelWidth
        : layout.width - picture.x - picture.w,
  };
}
