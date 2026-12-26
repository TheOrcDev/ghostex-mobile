/**
 * The app's `Modal`: React Native's own, with one rule on iOS: only one window moves at a time. Take `Modal` from here,
 * never from React Native, or its window slips past the rule. Android gets React Native's `Modal` unchanged.
 *
 * The rule holds only under the app's root (`App.tsx`), which gives `WindowPages`: this is a shared building block and
 * doesn't know the navigation itself. Drawn anywhere else, a window is React Native's own.
 *
 * - A window opens once no other one is coming or going, and only the windows it stands in are open. One that belongs
 *   to a page also waits for that page to be in front. A window that waits holds up no other.
 * - It closes once iOS has shown it and the windows inside it have gone. They go with it, whoever controls them.
 * - After a window left the tree, the next one waits `LEFT_TREE_MS`, because nobody hears when iOS is done with it.
 * - A window iOS doesn't show is taken back and tried again, `TRIES` times in all.
 * - A page iOS shows as a sheet of its own (`presentation: 'modal'`) takes every window away and reports none of them.
 *   `openSheetPage` has them closed first, and they come back once that page has gone (`useSheetPage`). Their callers
 *   hear nothing of it. While it stands, only its own windows open; whatever closes it for them goes through
 *   `closeSheetPage`.
 *
 * `onDismiss` comes once each time the caller closes the window, also when it never got to show. It is never made up: a
 * window iOS showed and doesn't report as gone only stops holding up the others.
 *
 * CDXC:AppModal 2026-12-23 WHY: iOS shows a window late if it is asked while another one leaves, even if the app has
 * taken it back by then, and otherwise refuses it without a word. Two that move at once leave an empty or unseen window
 * over the app, and it takes every tap until the app is restarted: a window that iOS shows after its caller took it
 * back, one it refused beside another, an outer one that went before the one inside it, or one that iOS took away for a
 * page it shows as a sheet. Every window can meet every other, so the order is kept here and not in each sheet.
 */

import type { NavigationContext } from '@react-navigation/native';
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ContextType } from 'react';
import { Modal, Platform, type ModalProps } from 'react-native';

/** iOS takes about 520 ms to fade or slide a window out. */
const LEFT_TREE_MS = 650;
/** iOS reports a window as shown or gone within about 540 ms. */
const NO_REPORT_MS = 1500;
/** A timer this late means the app itself stood still, and iOS's report may still be waiting behind it. */
const LATE_MS = 250;
const TRIES = 3;

type Pages = typeof NavigationContext;
type Page = ContextType<Pages>;
type Timer = ReturnType<typeof setTimeout>;

type AppWindow = {
  /** The window this one stands in. */
  readonly outer: AppWindow | null;
  /** Sets what React Native's `Modal` gets as `visible`. */
  readonly show: (visible: boolean) => void;
  /** What the caller asks for. */
  asked: boolean;
  phase: 'closed' | 'opening' | 'open' | 'closing';
  /** Whether the caller still has to hear that the window has gone; `late` once iOS has let its time pass. */
  end: 'told' | 'due' | 'late';
  refusals: number;
  /** Runs while iOS owes a report. */
  timer: Timer | null;
  // From the last render:
  animated: boolean;
  /** The page it belongs to; missing for one drawn at the app's root. */
  page: Page;
  pageInFront: () => boolean;
  onDismiss: ModalProps['onDismiss'];
};

/** A page that stands as a sheet of its own. */
type SheetPage = { page: Page };

/** Every mounted window. */
const windows: AppWindow[] = [];
/** What has to wait while iOS may still be taking down a window that left the tree. */
const resting: { opening: Timer | null; closing: Timer | null } = { opening: null, closing: null };
/** Pages iOS shows as a sheet of their own: what waits for the windows to go, and the ones that are there. */
const sheetPages: { coming: (() => void) | null; standing: SheetPage[] } = { coming: null, standing: [] };

function rest(move: keyof typeof resting): void {
  if (resting[move] !== null) clearTimeout(resting[move]);
  resting[move] = setTimeout(() => {
    resting[move] = null;
    settle();
  }, LEFT_TREE_MS);
}

/** Whether iOS can show the window with the pages that stand as sheets: only the front one's own windows. */
function besideSheetPage(window: AppWindow): boolean {
  const front = sheetPages.standing.at(-1);
  if (front === undefined) return true;
  let outermost = window;
  while (outermost.outer !== null) outermost = outermost.outer;
  return outermost.page !== undefined && outermost.page === front.page;
}

/** Whether the window and all it stands in are meant to be open. One closed and asked for again has to go before that. */
function wanted(window: AppWindow): boolean {
  if (sheetPages.coming !== null || !besideSheetPage(window)) return false;
  for (let at: AppWindow | null = window; at !== null; at = at.outer) if (!at.asked || at.end === 'due') return false;
  return true;
}

function standsIn(window: AppWindow, outer: AppWindow): boolean {
  for (let at = window.outer; at !== null; at = at.outer) if (at === outer) return true;
  return false;
}

function mayOpen(window: AppWindow): boolean {
  return (
    window.phase === 'closed' &&
    wanted(window) &&
    window.refusals < TRIES &&
    (window.outer === null ? window.pageInFront() : window.outer.phase === 'open') &&
    windows.every((other) => other.phase === 'closed' || standsIn(window, other))
  );
}

function mayClose(window: AppWindow): boolean {
  return (
    window.phase === 'open' &&
    !wanted(window) &&
    !windows.some((other) => other.phase !== 'closed' && standsIn(other, window))
  );
}

function enter(window: AppWindow, phase: AppWindow['phase']): void {
  window.phase = phase;
  if (window.timer !== null) clearTimeout(window.timer);
  window.timer = null;
}

/** Runs `then` if iOS reports nothing in time. */
function expectReport(window: AppWindow, then: () => void): void {
  const due = Date.now() + NO_REPORT_MS;
  window.timer = setTimeout(() => {
    if (Date.now() - due > LATE_MS) expectReport(window, then);
    else then();
  }, NO_REPORT_MS);
}

function open(window: AppWindow): void {
  enter(window, 'opening');
  window.show(true);
  expectReport(window, () => {
    window.refusals += 1;
    close(window);
  });
}

function close(window: AppWindow): void {
  enter(window, 'closing');
  window.show(false);
  expectReport(window, () => {
    enter(window, 'closed');
    if (window.end === 'due') window.end = 'late';
    settle();
  });
}

function tellEnd(window: AppWindow): void {
  if (window.end === 'told') return;
  window.end = 'told';
  window.onDismiss?.();
}

/** Starts the next move that may start now. */
function settle(): void {
  if (resting.closing === null) windows.filter(mayClose).forEach(close);
  const next = resting.opening === null ? windows.find(mayOpen) : undefined;
  if (next !== undefined) open(next);
  const openPage = sheetPages.coming;
  if (openPage === null || resting.opening !== null || resting.closing !== null) return;
  if (windows.some((window) => window.phase !== 'closed')) return;
  sheetPages.coming = null;
  // Holds the windows until the page is there and says so itself.
  rest('opening');
  openPage();
}

function onAsked(window: AppWindow, asked: boolean): void {
  if (window.asked === asked) return;
  window.asked = asked;
  if (asked) {
    window.refusals = 0;
  } else {
    window.end = 'due';
    if (window.phase === 'closed') tellEnd(window);
  }
  settle();
}

function onShown(window: AppWindow): void {
  if (window.phase !== 'opening') return;
  enter(window, 'open');
  settle();
}

function onGone(window: AppWindow): void {
  // The late report of an earlier close says nothing about a close that has yet to start.
  if (window.phase !== 'closing' && window.end !== 'late') return;
  if (window.phase === 'closing') enter(window, 'closed');
  tellEnd(window);
  settle();
}

function onLeftTree(window: AppWindow): void {
  windows.splice(windows.indexOf(window), 1);
  if (window.phase !== 'closed') {
    rest('closing');
    // Without an animation iOS is done at once, and it shows the next window itself. A window that closes still waits:
    // React Native sends both changes together, and iOS would get the closing one first.
    if (window.animated) rest('opening');
  }
  enter(window, 'closed');
  settle();
}

/** Opens a page iOS shows as a sheet of its own, once the windows have gone. */
export function openSheetPage(open: () => void): void {
  if (Platform.OS !== 'ios') return open();
  sheetPages.coming = open;
  settle();
}

/** Runs `close`, which takes such a page away, once the page's own windows have gone. */
export const closeSheetPage = openSheetPage;

/** For such a page: no window but its own opens while it is there, and none while iOS slides it away. */
export function useSheetPage(): void {
  const page = useContext(useContext(WindowPages) ?? NoPages);
  const [self] = useState<SheetPage>(() => ({ page }));
  useLayoutEffect(() => {
    sheetPages.standing.push(self);
    return () => {
      sheetPages.standing.splice(sheetPages.standing.indexOf(self), 1);
      rest('opening');
    };
  }, [self]);
  useLayoutEffect(() => {
    if (self.page === page) return;
    self.page = page;
    settle();
  }, [self, page]);
}

const NoPages: Pages = createContext<Page>(undefined);
/** Where a window finds the page it belongs to. The app's root gives it, and with it the rule. */
export const WindowPages = createContext<Pages | null>(null);
const OuterWindow = createContext<AppWindow | null>(null);

function OneAtATimeModal({ pages, ...props }: ModalProps & { pages: Pages }) {
  const { visible = true, animationType, onShow, onDismiss, children } = props;
  const outer = useContext(OuterWindow);
  // Missing outside the navigator, as for a question asked from the app's root.
  const page = useContext(pages);
  const [shown, setShown] = useState(false);
  const [self] = useState<AppWindow>(() => ({
    outer,
    show: setShown,
    asked: false,
    phase: 'closed',
    end: 'told',
    refusals: 0,
    timer: null,
    animated: false,
    page: undefined,
    pageInFront: () => true,
    onDismiss: undefined,
  }));

  // Layout effects, so a window that may open at once is there in the same frame as without the rule.
  useLayoutEffect(() => {
    self.animated = animationType === 'fade' || animationType === 'slide';
    self.page = page;
    self.pageInFront = () => page?.isFocused() ?? true;
    self.onDismiss = onDismiss;
  });
  useLayoutEffect(() => {
    windows.push(self);
    return () => onLeftTree(self);
  }, [self]);
  useLayoutEffect(() => onAsked(self, visible === true), [self, visible]);
  useEffect(() => page?.addListener('focus', settle), [page]);

  return (
    <Modal
      {...props}
      visible={shown}
      onShow={(event) => {
        onShow?.(event);
        onShown(self);
      }}
      onDismiss={() => onGone(self)}
    >
      <OuterWindow.Provider value={self}>{children}</OuterWindow.Provider>
    </Modal>
  );
}

function AppModal(props: ModalProps) {
  const pages = useContext(WindowPages);
  return pages === null ? <Modal {...props} /> : <OneAtATimeModal {...props} pages={pages} />;
}

export default Platform.OS === 'ios' ? AppModal : Modal;
