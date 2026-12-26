/**
 * How the transcript's folds move: every fold that opens or shuts through the disclosure store
 * (`state.ts`), a Quiet View line, a tool call card or group, a "Worked for" turn, a thought, an
 * answers card, eases its height over the next layout, as the desktop's folds do
 * (`native_chat/disclosure_motion.rs`) and as the Session details sheet already does
 * (`cards/SessionDetailsSheet.tsx`). LayoutAnimation runs natively, so a long transcript pays
 * nothing per frame in JavaScript. Nothing moves while the system asks for reduced motion.
 *
 * CDXC:SessionChat 2026-11-12 DECISION: User, of an opened Quiet View line and the "2 tool calls"
 * card under it: "make expand / collapse of this and all similar ones animate please".
 */

import { AccessibilityInfo, LayoutAnimation, Platform } from 'react-native';

/** The fold's duration, the desktop's `toggleMs` (gx-chat-core `visual/worked-fold-animation.json`). */
export const FOLD_MS = 200;
/** How long after its toggle a fold's new layout may still take to start easing: a heavy one on an older iPhone. */
const LAYOUT_WAIT_MS = 1500;

let easingUntil = 0;

let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled()
  .then((value) => {
    reduceMotion = value;
  })
  .catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
  reduceMotion = value;
});

/** Eases the layout change a fold's toggle is about to cause. */
export function animateNextFold(): void {
  if (reduceMotion) return;
  // React Native eases layouts on the iPhone only (`enableLayoutAnimationsOnAndroid` is off).
  if (Platform.OS === 'ios') easingUntil = Date.now() + LAYOUT_WAIT_MS + FOLD_MS;
  LayoutAnimation.configureNext(LayoutAnimation.create(FOLD_MS, 'easeInEaseOut', 'opacity'));
}

/**
 * Whether a fold is easing now, or about to: what is drawn has not reached the layout that measuring reports yet.
 *
 * CDXC:SessionChat 2026-12-26 WHY:
 * On the iPhone, opening the finished work above a reply that had just arrived left the chat empty. The hold on that
 * reply (`replyArrival.ts`) jumped the list to where the taller row's top would be, past everything drawn so far.
 * `maintainVisibleContentPosition` then kept still an older row that was still easing up, which added the row's whole
 * growth to the offset a second time. A scroll that eases along stays inside the row, whose lower end does not move.
 */
export function foldIsEasing(): boolean {
  return Date.now() < easingUntil;
}
