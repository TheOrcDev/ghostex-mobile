/**
 * The sheet a chat page card (`ghostex show`) opens on the phone: the published page over the whole
 * screen with a slim bar for its title, Refresh, a ⋯ menu (`CardMoreMenu.tsx`), Hide and Close, the phone form of the desktop's floating
 * page window. The page comes from the computer's gxserver through the chat's own forward
 * (`webPreview/machineLinks.ts`) and wears the chat's theme from its first paint. Like the desktop's
 * window it closes once the page's answers are sent (CDXC:SessionChat 2026-10-11 on
 * apps/desktop/src/app/window/visual_page_modal.rs). Half folded like a laptop the page, with its loading and
 * failure states (Retry), ends 8 pt above the fold under the bar: the page is the computer's content with controls of
 * its own that the app cannot move off the knick, so it keeps to the upper screen, where the keyboard never comes.
 *
 * CDXC:SessionChat 2026-10-23 DECISION:
 * User answered "Yes, after the desktop" when asked whether the phone's page gets the desktop page window's features (the 2026-10-22 decisions on apps/desktop/src/app/window/visual_page_modal.rs): tapping a picture in the page opens the chat's image viewer over the page with every picture of the page, the page is harder to lose, reopening it goes back to where it was scrolled, and a Refresh button appears when its file changed on the computer. Asked how Android's back closes the sheet, the user picked "Two presses within 2 seconds"; asked whether pages published with `ghostex show --browser` also open here, "Yes, every page opens in the sheet" (unlike the desktop, which sends those to the browser).
 *
 * CDXC:SessionChat 2026-10-23 WHY:
 * The phone has no "outside" to click, so the desktop's two clicks away became: no swipe-to-dismiss, Close in the bar closes at once, and Android's back (the button or the edge swipe) only arms the sheet for `CLOSE_ARMED_FOR_MS` while the bar says "Press back again to close"; a second back within that time closes it. The file check runs only over the warm chat link (plain HTTP through the forward), never as an SSH exec every two seconds, which would take the computer's few SSH command slots from the terminals; a computer without the warm link gets no Refresh.
 * SEE-ALSO: apps/desktop/src/app/window/visual_page_modal/source.rs (the desktop's check and Refresh), server/src/visual_pages/source.rs (the two routes).
 */

import { Masked } from '../../../broadcast/Masked';
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';
import Animated from 'react-native-reanimated';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Modal from '../../../components/common/AppModal';
import KeyboardAvoidingContainer from '../../../components/common/keyboard/KeyboardAvoidingContainer';
import { useModalSafeArea } from '../../../components/common/modalSafeArea';
import * as IntentLauncher from 'expo-intent-launcher';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

import { GhostexNative } from '../../../../modules/ghostex-native/src';
import { useKeyboardTop } from '../../../components/common/keyboard/keyboardFrame';
import { foldUpperHalfInset } from '../../../components/common/verticalBar/layout';
import { useLaptopFold } from '../../../components/common/verticalBar/laptopFold';
import { WebPreviewCopy } from '../../../copy';
import type { MachineConnectionTarget } from '../../../machines/credentials';
import { describeForwardFailure, type WebPreviewFailure } from '../../../webPreview/forwards';
import {
  holdComputerForward,
  openComputerForward,
  passiveVisualPageForward,
  releaseComputerForward,
  withPageTheme,
  type ComputerAddress,
} from '../../../webPreview/machineLinks';
import { invalidatePreparedPage } from '../../../inbox/pagesAhead';
import { LOOPBACK_HOST, localPreviewUrl, parseHttpUrl } from '../../../webPreview/urls';
import { chatMachineLink } from '../../rust/machine-link';
import type { RustChat } from '../../rust/useRustChat';
import { chatIsLightNow, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { animateNextFold } from '../transcript/foldMotion';
import { Glyph } from './icons';
import { ImageViewerModal, type ImageViewerList } from './ImageViewer';
import { CardMoreMenu, joinMenus, pageMenuRows } from './CardMoreMenu';
import type { MenuRow } from '../composer/MenuSheet';
import { useMachineShares, useShareLinksSupported } from '../../../sharing/api';
import { ShareLinkSheet } from '../../../sharing/ShareLinkSheet';
import { useHeldLinkMenu } from '../../../webPreview/HeldLinkMenu';
import { LINK_LONG_PRESS_SCRIPT } from '../../../webPreview/linkLongPress';
import { queuePageAnswers, queuePageChange, type PageSentFrom, type PageTyped } from './pageAnswers';
import { PageChangeBox, answersOf, pageChangePlace, type PageChangeAnswers, type PageChangePlace } from './PageChangeBox';
import { forgetUnsavedDraft, hasUnsavedDraft, keepUnsavedDraft, sendUnsavedDraft } from './pageDrafts';
import { PAGE_DICTATION_SCRIPT, usePageDictation } from './pageDictation';
import { SHEET_BAR_MIN_HEIGHT, SHEET_BAR_PADDING_LEFT, SHEET_TITLE_SIZE } from './pageSheetSize';
import { PageArtBackdropView } from './PageArtBackdropView';
import { usePageArtBackdrop, type PageOrigin, type SheetSize } from './pageArtBackdrop';
import {
  PAGE_LAID_OUT_SCRIPT,
  PAGE_SCRIPT,
  PAINTED_SCRIPT,
  PENDING_DRAFT_SCRIPT,
  RELOAD_SCRIPT,
  pageSleepGuardScript,
  reloadShowingScript,
  changeBoxScript,
  pageIdOfPath,
  readPageMessage,
  resendScript,
  setThemeScript,
  setWaitingScript,
} from './pageSheetScript';
import { AlertOutlet, closeOrCancelAlert } from '../../../components/common/dialog/AlertHost';
import { showAlert } from '../../../components/common/dialog/alert';
import { useHoldAutoReload } from '../../../updates/reloadRestore';

/** How long the first back press keeps the sheet armed for a second one to close it. */
const CLOSE_ARMED_FOR_MS = 2_000;
/**
 * Adaptive polling for whether the Live page's source file changed on the computer: starts at 2 s
 * (matching the desktop) so a freshly edited page shows Refresh promptly, then backs off to 5 s
 * and 10 s while unchanged, already flagged as changed, or transiently unreachable; paused
 * completely while the app is not active.
 */
const SOURCE_CHECK_FAST_MS = 2_000;
const SOURCE_CHECK_MEDIUM_MS = 5_000;
/** How soon after Take back answer the page asks whether it went through. */
const ANSWER_MOVES_MS = 700;
const SOURCE_CHECK_SLOW_MS = 10_000;
const SOURCE_CHECK_FAST_CHECKS = 5;
const SOURCE_CHECK_MEDIUM_CHECKS = 15;
const SOURCE_CHECK_TIMEOUT_MS = 10_000;
const REFRESH_TIMEOUT_MS = 30_000;
/** How long the page has to hand over the draft it had not saved, when it closes or moves port. */
const PENDING_DRAFT_TIMEOUT_MS = 800;
/** The page's answer to `PENDING_DRAFT_SCRIPT`: its unsaved draft and the time of its last edit. */
type PendingDraft = { draft: Record<string, unknown> | null; editedAt: number | null };
/** Cap on waiting for a first-time artwork blur pass before revealing the loaded page. */
const FIRST_BLUR_WAIT_MS = 350;
/** Cap on waiting for a loaded page to say it is painted. */
const PAINTED_WAIT_MS = 6000;
/** Right padding of the sheet's top bar (`styles.bar.paddingRight`). */
const SHEET_BAR_PADDING_RIGHT = 8;
/** Touch target width of the sheet's Close button (`styles.close.width`). */
const CLOSE_BUTTON_WIDTH = 40;
/** Size of the Close `×` glyph (`<Glyph name="x" size={CLOSE_GLYPH_SIZE} />`). */
const CLOSE_GLYPH_SIZE = 18;
/**
 * Rightmost painted coordinate of `GLYPHS.x` (`M18 6l-12 12`, `strokeWidth: 1.8`, round cap) in
 * its 24x24 viewBox (`icons.tsx`).
 */
const CLOSE_GLYPH_RIGHT_EDGE = 18 + 1.8 / 2;
/**
 * Distance from the sheet's right edge to the visual right edge of the Close `×` glyph, handed to
 * the page as `gx-controls-inset` so floating page chips (`.gx-outside-bar`) line up right under
 * the `×` instead of the bar's outer padding.
 */
const CLOSE_VISUAL_RIGHT_INSET =
  Math.round(
    (SHEET_BAR_PADDING_RIGHT +
      (CLOSE_BUTTON_WIDTH - CLOSE_GLYPH_SIZE) / 2 +
      ((24 - CLOSE_GLYPH_RIGHT_EDGE) / 24) * CLOSE_GLYPH_SIZE) *
      1000,
  ) / 1000;

/**
 * Whether a navigation replaces the page rather than loading into a sub-frame: Android reports no
 * flag (it only asks for the top frame), and on iOS a `target=_blank` link has no target frame.
 * The same rule as the Web preview's (`WebPreviewScreen.tsx`).
 */
function isTopNavigation(request: ShouldStartLoadRequest & { hasTargetFrame?: boolean }): boolean {
  return request.isTopFrame !== false || request.hasTargetFrame === false;
}

const withoutFragment = (url: string): string => url.split('#')[0] ?? url;

/**
 * A page's link to another HTML file beside it, which the page itself follows in place through its
 * gxserver (`/visual/<id>/link?href=…`, server/src/visual_pages/linked.rs and the page bootstrap in
 * theme.rs); gxserver answers with a redirect to that file's own page.
 *
 * CDXC:SessionChat 2026-11-20 DECISION:
 * User, asked whether a Live page's links to the other pages of its set (a cover page and its decks)
 * should switch pages inside the phone's page view, as they do in the desktop's page window: yes. The
 * sheet lets the page go to that route and, once it lands on the other page, opens that page as its
 * own (`onOpenLink`), so Refresh, Hide, the title and the drafts kept while offline all belong to the
 * page on screen rather than to the one the card opened. Older phones send the route out as a link.
 */
const PAGE_LINK_PATH = /^\/visual\/[0-9a-f]{32}\/link\?/u;

/**
 * Asks the page for Ask for changes left of its Submit (`data-gx-ask-bar`), and hears whether it has it there
 * (`askPlace`); this sheet's ⋯ menu offers it only when it does not. A page of an older computer, which would put it
 * in a ⋯ menu of its own, is told that this sheet's menu has it, so it does not show a second time.
 *
 * CDXC:SessionChat 2026-12-23 SEE-ALSO: server/src/visual_pages/kit/send_bar.js in the Ghostex repo
 * (`askInMenu`, `askInBar`; the user's choices are the DECISIONs there and in kit/setup.js).
 */
function askMenuScript(inMenu: boolean): string {
  const change = inMenu ? 'setAttribute("data-gx-ask-menu","")' : 'removeAttribute("data-gx-ask-menu")';
  return `(() => {
  const page = document.documentElement;
  page.${change};
  page.setAttribute("data-gx-ask-bar","");
  const kit = window.__ghostexKit;
  const inBar = !!(kit && typeof kit.askInBar === "function" && kit.askInBar());
  window.ReactNativeWebView.postMessage(JSON.stringify({ type: "askPlace", inBar }));
})();true;`;
}

/**
 * `path` asking the page for no Dark / Light switch of its own, which the sheet's ⋯ menu holds
 * (`?gx-theme-menu=1`, server/src/visual_pages/serve.rs `THEME_MENU_QUERY`), and for its large
 * pictures as their own files the WebView caches, which the page script's viewer takes
 * (`?gx-assets=1`, server/src/visual_pages/assets.rs). A gxserver from before either ignores it.
 */
function withThemeMenuQuery(path: string): string {
  const hash = path.indexOf('#');
  let base = hash < 0 ? path : path.slice(0, hash);
  const fragment = hash < 0 ? '' : path.slice(hash);
  for (const wanted of ['gx-theme-menu=1', 'gx-assets=1']) {
    if (!new RegExp(`[?&]${wanted}(&|$)`, 'u').test(base)) base = `${base}${base.includes('?') ? '&' : '?'}${wanted}`;
  }
  return `${base}${fragment}`;
}

/**
 * The page through the phone's forward on `localPort`, in the chat's theme. `gx-floating=1`: the
 * page closes itself once its answers are sent, as in the desktop's window. `gx-controls=right`
 * and `gx-controls-inset` align floating page chips (`.gx-outside-bar`) with the visual right edge
 * of the sheet's Close `×` glyph.
 */
function sheetUri(page: ComputerAddress, localPort: number): string {
  const themed = withPageTheme(withThemeMenuQuery(page.path), chatIsLightNow() ? 'light' : 'dark');
  const separator = themed.includes('#') ? '&' : '#';
  return localPreviewUrl(
    page.scheme,
    localPort,
    `${themed}${separator}gx-floating=1&gx-controls=right&gx-controls-inset=${CLOSE_VISUAL_RIGHT_INSET}`,
  );
}

/** What a page drawn inside another sheet needs from the chat around it (Catch up, `CatchUpPageCard.tsx`). */
export type PageHost = {
  chat: RustChat;
  machine: MachineConnectionTarget;
  sentFrom: PageSentFrom;
  starredPages: readonly string[];
  onOpenLink: (url: string) => void;
};

export const PageHostContext = createContext<PageHost | null>(null);

/** The place of a page drawn inside another sheet: no window and no bar of its own. */
export type PagePlace = {
  /** The sheet whose backdrop the page continues, and the page's corner in it. */
  sheetSize: SheetSize;
  pageOrigin: PageOrigin;
  /** The card's own light layer over the sheet's backdrop, which the page's tint takes in. */
  wash: string;
  /** The page is laid out, or could not be opened: its card may show it. */
  onReady: () => void;
  /** Set while the page is open: hands over what was typed and not saved yet, before it goes. */
  leaving: RefObject<(() => Promise<void>) | null>;
};

export type PageSheetProps = {
  chat: RustChat;
  machine: MachineConnectionTarget;
  /** The page on the computer (`/visual/<id>` on its gxserver), or `null` while closed. */
  page: ComputerAddress | null;
  /** The chat the page is open in: what is sent from the page and has to wait shows there (`PageAnswersWaiting.tsx`). */
  sentFrom?: PageSentFrom;
  onClose: () => void;
  /**
   * Hide: the sheet closes as Close does and the page waits as a pill in the chat's pills bar
   * (`hiddenPages.ts`), named by `title`, the page's own title as the sheet shows it. Without it
   * the sheet has no Hide.
   */
  onHide?: (title: string) => void;
  /**
   * A link the page followed, written as the computer would (`http://127.0.0.1:<port>/…`). The
   * opener decides whether it replaces the page, goes to the phone's browser, or closes the sheet
   * and opens elsewhere, as the desktop's page window sends the page's links out.
   */
  onOpenLink: (url: string) => void;
  /** The pages starred in this chat (the document's `starredPages`), for the ⋯ menu's Star or Unstar. */
  starredPages?: readonly string[];
  /** Draws the page in its parent's room instead of over the whole screen. */
  inside?: PagePlace;
  inline?: InlinePage;
  /**
   * Preloaded or parked out of sight (`inbox/pagesAhead.ts`): silent, animations paused, blocks
   * submits/navigation/dialogs/dictation, skips source polling, and resolves forwards passively without
   * dialing offline computers or waking sleeping Cloud Boxes. Flips to `false` in place on promotion.
   */
  waiting?: boolean;
  /** Reports preload readiness or failure while `waiting` is true. */
  onWaitingState?: (state: 'ready' | 'failed') => void;
};

/**
 * With `inside`: what the page has more as one item of Catch up through the Inbox (`screens/inbox/`), whose screen
 * has no other menu for it.
 */
export type InlinePage = {
  /** The line over the page, around its Refresh and its ⋯. */
  head: (tools: ReactNode) => ReactNode;
  /** How far the page itself has come in under it. */
  shown: ComponentProps<typeof Animated.View>['style'];
  /** The ⋯ menu's first rows, and what runs the command of one. */
  rows: MenuRow[];
  onRow: (command: MenuRow) => void;
  /** The "Ask for changes" box opened under the page, or closed. */
  onChangeBox: (open: boolean) => void;
  /** The page is opened to ask for a change: the box is there from the start. */
  asks: boolean;
};

export function PageSheet({
  chat,
  machine,
  page,
  sentFrom,
  starredPages,
  inside,
  inline,
  waiting = false,
  onWaitingState,
  onClose,
  onHide,
  onOpenLink,
}: PageSheetProps) {
  useHoldAutoReload(page !== null && !waiting, 'live-page');
  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;
  const onWaitingStateRef = useRef(onWaitingState);
  onWaitingStateRef.current = onWaitingState;
  const waitingReportedRef = useRef<'ready' | 'failed' | null>(null);
  const reportWaiting = useCallback((state: 'ready' | 'failed') => {
    if (waitingReportedRef.current === state) return;
    // Once a waiting load failed, ignore any later ready signal for the same load.
    if (waitingReportedRef.current === 'failed') return;
    waitingReportedRef.current = state;
    onWaitingStateRef.current?.(state);
  }, []);
  const styles = useStyles();
  const P = useTranscriptTheme();
  const safe = useModalSafeArea();
  const windowDims = useWindowDimensions();
  const canShare = useShareLinksSupported(machine);
  const { pages: sharedPages } = useMachineShares(machine.id);
  const [shareOpen, setShareOpen] = useState(false);
  // Laptop pose: the page area's bottom edge in the window (the sheet covers the window from its top), so the page
  // ends above the fold.
  const fold = useLaptopFold();
  const keyboardTop = useKeyboardTop();
  const [pageBottom, setPageBottom] = useState<number | null>(null);
  const [measuredSheetSize, setMeasuredSheetSize] = useState<SheetSize | null>(null);
  const [measuredPageOrigin, setMeasuredPageOrigin] = useState<PageOrigin | null>(null);
  const sheetSize = useMemo<SheetSize>(
    () => inside?.sheetSize ?? measuredSheetSize ?? { width: windowDims.width, height: windowDims.height },
    [inside?.sheetSize, measuredSheetSize, windowDims.width, windowDims.height],
  );
  const pageOrigin = useMemo<PageOrigin>(
    () =>
      inside?.pageOrigin ??
      measuredPageOrigin ?? { x: safe.page.paddingLeft, y: safe.page.paddingTop + SHEET_BAR_MIN_HEIGHT },
    [inside?.pageOrigin, measuredPageOrigin, safe.page.paddingLeft, safe.page.paddingTop],
  );
  const webviewRef = useRef<WebView<object>>(null);
  // The machine record is rebuilt on every connection the inventory records; only its id matters.
  const machineRef = useRef(machine);
  machineRef.current = machine;
  const sentFromRef = useRef(sentFrom);
  sentFromRef.current = sentFrom;
  const pageId = page === null ? null : pageIdOfPath(page.path);

  const [attempt, setAttempt] = useState(0);
  const [uri, setUri] = useState<string | null>(null);
  const uriRef = useRef<string | null>(null);
  const localPortRef = useRef<number | null>(null);
  const [failure, setFailure] = useState<WebPreviewFailure | null>(null);
  const [pageLoaded, setPageLoaded] = useState(false);
  /** The page itself is on screen, not only loaded: until then the sheet's own surface covers it. */
  const [painted, setPainted] = useState(false);
  /** True once `PAGE_LAID_OUT_SCRIPT` confirmed the waiting page finished laying out. */
  const [laidOut, setLaidOut] = useState(false);
  const [loadEnds, setLoadEnds] = useState(0);
  const [blurWaitExpired, setBlurWaitExpired] = useState(false);
  const [title, setTitle] = useState('');
  const [pictures, setPictures] = useState<ImageViewerList | null>(null);
  const [armed, setArmed] = useState(false);
  const [changed, setChanged] = useState(false);
  const [canSnooze, setCanSnooze] = useState(true);
  const [canAskForChanges, setCanAskForChanges] = useState(false);
  /** The page has Ask for changes beside its Submit, so the ⋯ menu does not. */
  const [askInPage, setAskInPage] = useState(false);
  const [canWithdraw, setCanWithdraw] = useState(false);
  /** Where the reader's answer is, for the menu's Take back answer; null while none was given. */
  const [answer, setAnswer] = useState<'sent' | 'takenBack' | null>(null);
  const answerRef = useRef<'sent' | 'takenBack' | null>(null);
  const [sourceCheckEpoch, setSourceCheckEpoch] = useState(0);
  /** The page's theme while the reader may switch it (the ⋯ menu's theme row), as the page says. */
  const [pageTheme, setPageTheme] = useState<'dark' | 'light' | null>(null);
  useEffect(() => setPageTheme(null), [pageId]);
  useEffect(() => setAskInPage(false), [pageId]);
  /** The page's "Ask for changes" box, under it (`PageChangeBox.tsx`). */
  const [changeBox, setChangeBox] = useState<PageChangePlace | null>(null);
  const [changeAnswers, setChangeAnswers] = useState<PageChangeAnswers>({});
  const [changeFocus, setChangeFocus] = useState(0);
  const openingBox = useRef(false);
  const [pageHeight, setPageHeight] = useState(0);
  useEffect(() => {
    openingBox.current = false;
    setChangeBox(null);
  }, [page, pageId]);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  const artBackdrop = usePageArtBackdrop({
    open: page !== null,
    light: P.light,
    baseColor: P.background,
    sheetSize,
    pageOrigin,
    ...(inside !== undefined ? { wash: inside.wash } : {}),
  });
  const receiveBlurredArt = artBackdrop.receiveBlurredArt;
  // Hold the loading overlay briefly if the page finished before a first-time artwork blur returned,
  // so both the header bar and the page reveal on the exact same blurred JPEG with no flash or seam.
  useEffect(() => {
    if (!pageLoaded || !artBackdrop.active || artBackdrop.blurred !== null || blurWaitExpired) return undefined;
    const timer = setTimeout(() => setBlurWaitExpired(true), FIRST_BLUR_WAIT_MS);
    return () => clearTimeout(timer);
  }, [pageLoaded, artBackdrop.active, artBackdrop.blurred, blurWaitExpired]);
  const artReady = !artBackdrop.active || artBackdrop.blurred !== null || blurWaitExpired;
  const loading = !pageLoaded || !painted || !artReady;
  const onReady = inside?.onReady;
  useEffect(() => {
    if (!loading || failure !== null) onReady?.();
  }, [loading, failure, onReady]);
  // Push backdrop updates (rotation, theme/dimming changes, or first-time blur completion) into the live page.
  useEffect(() => {
    if (uri === null) return;
    webviewRef.current?.injectJavaScript(artBackdrop.glassScript);
  }, [uri, artBackdrop.glassKey, artBackdrop.glassScript]);
  // Sync waiting/waking state in place when promoted (`true -> false`) or parked for Undo (`false -> true`).
  useEffect(() => {
    if (waiting) {
      setChangeBox(null);
      setPictures(null);
      setShareOpen(false);
    }
    if (uri === null || !pageLoaded) return;
    webviewRef.current?.injectJavaScript(setWaitingScript(waiting));
  }, [uri, pageLoaded, waiting]);
  // Waiting pages check full layout without relying on `requestAnimationFrame` (which is paused while hidden).
  useEffect(() => {
    if (!waiting || !pageLoaded || !artReady || laidOut) return undefined;
    webviewRef.current?.injectJavaScript(PAGE_LAID_OUT_SCRIPT);
    return undefined;
  }, [waiting, pageLoaded, artReady, laidOut, loadEnds]);
  // Asked after the artwork went into the page (the effect above), so that it is part of what is painted.
  useEffect(() => {
    if (waiting || !pageLoaded || !artReady || painted) return undefined;
    webviewRef.current?.injectJavaScript(PAINTED_SCRIPT);
    const timer = setTimeout(() => setPainted(true), PAINTED_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting, pageLoaded, artReady, painted, loadEnds]);
  // The page's text boxes dictate only while the reader sees the page (`pageDictation.ts`).
  const dictation = usePageDictation(
    machine,
    webviewRef,
    !waiting && page !== null && uri !== null && appActive && pictures === null,
  );
  const askDictation = dictation.asked;
  const beforeContentScript = useMemo(
    () =>
      [
        pageSleepGuardScript(waiting),
        PAGE_SCRIPT,
        dictation.available ? PAGE_DICTATION_SCRIPT : null,
        artBackdrop.glassScript,
      ]
        .filter((part): part is string => part !== null)
        .join('\n'),
    [waiting, dictation.available, artBackdrop.glassScript],
  );
  const afterContentScript = useMemo(
    () =>
      `${PAGE_SCRIPT}\n${artBackdrop.glassScript}\n${LINK_LONG_PRESS_SCRIPT}\n${askMenuScript(canAskForChanges)}\nif(window.__gxWaiting){if(window.__gxSetWaiting)window.__gxSetWaiting(true);${PAGE_LAID_OUT_SCRIPT}}\ntrue;`,
    [artBackdrop.glassScript, canAskForChanges],
  );
  useEffect(() => {
    if (uri === null || !pageLoaded) return;
    webviewRef.current?.injectJavaScript(askMenuScript(canAskForChanges));
  }, [uri, pageLoaded, canAskForChanges]);
  /** Takes the page's answer to {@link PENDING_DRAFT_SCRIPT} while one is awaited. */
  const draftReplyRef = useRef<((reply: PendingDraft | null) => void) | null>(null);
  /** The page as it is open now handed over a draft that is kept (pageDrafts.ts). */
  const keptFromPageRef = useRef(false);
  /** The answers the page is sending, until it closes or gxserver refused them ({@link resendScript}). */
  const sendingRef = useRef<string | null>(null);
  /** Tracks whether active forward resolution has already been started for the current `(attempt, page, pageId)`. */
  const activeForwardStartedRef = useRef(false);
  const heldForwardRef = useRef<{ machineId: string; remotePort: number } | null>(null);

  // Opening (or reopening) a page: passive forward when waiting (never dials or wakes Cloud Boxes),
  // full `openComputerForward` when active. Preserves `uri` across `waiting` flips!
  useEffect(() => {
    setUri(null);
    uriRef.current = null;
    localPortRef.current = null;
    setFailure(null);
    setPageLoaded(false);
    setPainted(false);
    setLaidOut(false);
    setBlurWaitExpired(false);
    setTitle('');
    setPictures(null);
    setArmed(false);
    sendingRef.current = null;
    keptFromPageRef.current = false;
    waitingReportedRef.current = null;
    activeForwardStartedRef.current = false;
    if (page === null) {
      setMeasuredSheetSize(null);
      setMeasuredPageOrigin(null);
      return undefined;
    }
    let live = true;
    const target = machineRef.current;
    const finishForward = async (localPort: number, gxserver: boolean) => {
      if (!live || uriRef.current !== null) return;
      if (!gxserver) {
        holdComputerForward(target.id, page.remotePort);
        if (!live || uriRef.current !== null) {
          void releaseComputerForward(target.id, page.remotePort);
          return;
        }
        heldForwardRef.current = { machineId: target.id, remotePort: page.remotePort };
      }
      if (!live || uriRef.current !== null) return;
      if (!waitingRef.current && pageId !== null) await sendUnsavedDraft(target.id, pageId);
      if (!live || uriRef.current !== null) return;
      const next = sheetUri(page, localPort);
      localPortRef.current = localPort;
      uriRef.current = next;
      setUri(next);
    };
    if (waitingRef.current) {
      void (async () => {
        // Never mutate/flush a pending unsaved draft or dial during background prefetch.
        if (pageId !== null && (await hasUnsavedDraft(target.id, pageId))) {
          if (live && waitingRef.current) reportWaiting('failed');
          return;
        }
        const passive = await passiveVisualPageForward(target, page);
        if (!live) return;
        if (passive === null) {
          if (waitingRef.current) reportWaiting('failed');
          return;
        }
        await finishForward(passive.localPort, passive.gxserver);
      })().catch(() => {
        if (live && waitingRef.current) reportWaiting('failed');
      });
    } else {
      activeForwardStartedRef.current = true;
      openComputerForward(target, page)
        .then(({ localPort, gxserver }) => finishForward(localPort, gxserver))
        .catch((error: unknown) => {
          if (live) setFailure(describeForwardFailure(page.remotePort, error, false));
        });
    }
    return () => {
      live = false;
      const held = heldForwardRef.current;
      heldForwardRef.current = null;
      if (held !== null) void releaseComputerForward(held.machineId, held.remotePort);
    };
  }, [attempt, page, pageId, reportWaiting]);

  // If a waiting page was promoted to active before its passive forward resolved (or after passive
  // returned null), seamlessly run the normal active forward opener without resetting a loaded URI.
  useEffect(() => {
    if (waiting || page === null || uriRef.current !== null || activeForwardStartedRef.current) return undefined;
    activeForwardStartedRef.current = true;
    let live = true;
    const target = machineRef.current;
    openComputerForward(target, page)
      .then(async ({ localPort, gxserver }) => {
        if (!gxserver) {
          holdComputerForward(target.id, page.remotePort);
          if (!live) {
            void releaseComputerForward(target.id, page.remotePort);
            return;
          }
          heldForwardRef.current = { machineId: target.id, remotePort: page.remotePort };
        }
        if (!live || uriRef.current !== null) return;
        if (pageId !== null) await sendUnsavedDraft(target.id, pageId);
        if (!live || uriRef.current !== null) return;
        const next = sheetUri(page, localPort);
        localPortRef.current = localPort;
        uriRef.current = next;
        setUri(next);
      })
      .catch((error: unknown) => {
        if (live && uriRef.current === null) {
          activeForwardStartedRef.current = false;
          setFailure(describeForwardFailure(page.remotePort, error, false));
        }
      });
    return () => {
      live = false;
      if (uriRef.current === null) activeForwardStartedRef.current = false;
    };
  }, [waiting, page, pageId]);

  // Reset source flags only when switching pages, not on background/foreground transitions.
  useEffect(() => {
    setChanged(false);
    setCanSnooze(true);
    setCanAskForChanges(false);
    setCanWithdraw(false);
  }, [page, pageId]);

  // Asks the page's gxserver whether the file it was published from changed, only while active and on screen.
  useEffect(() => {
    if (page === null || pageId === null || !appActive || waiting) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unchangedChecks = 0;
    const link = chatMachineLink(machineRef.current);
    const nextDelay = (alreadyChanged: boolean, transientError: boolean): number => {
      if (alreadyChanged || transientError) return SOURCE_CHECK_SLOW_MS;
      unchangedChecks += 1;
      if (unchangedChecks <= SOURCE_CHECK_FAST_CHECKS) return SOURCE_CHECK_FAST_MS;
      if (unchangedChecks <= SOURCE_CHECK_MEDIUM_CHECKS) return SOURCE_CHECK_MEDIUM_MS;
      return SOURCE_CHECK_SLOW_MS;
    };
    const check = async (): Promise<void> => {
      if (!live) return;
      let alreadyChanged = false;
      let transientError = false;
      const route = await link.route();
      if (!live) return;
      // An older Ghostex, or an sshd without forwarding: no Refresh rather than an exec a turn.
      if (route === 'legacy') return;
      if (route === 'socket') {
        const answer = await link.rpc('readVisualPageSource', { pageId }, SOURCE_CHECK_TIMEOUT_MS);
        if (!live) return;
        if (answer.error !== null) {
          // gxserver refused (no such page, or a gxserver older than the route): ask no more.
          if (answer.error.code !== 'unreachable' && answer.error.code !== 'serverStarting') return;
          transientError = true;
        } else {
          const status = (answer.result ?? {}) as {
            refreshable?: unknown;
            changed?: unknown;
            questionsLeft?: unknown;
            canAskForChanges?: unknown;
            canWithdraw?: unknown;
            answerState?: unknown;
          };
          if (typeof status.questionsLeft === 'boolean') setCanSnooze(status.questionsLeft);
          if (typeof status.canAskForChanges === 'boolean') setCanAskForChanges(status.canAskForChanges);
          if (typeof status.canWithdraw === 'boolean') setCanWithdraw(status.canWithdraw);
          const now = status.answerState === 'sent' || status.answerState === 'takenBack' ? status.answerState : null;
          // Taken back or put back, here or on another device: the page shows it at once.
          if (answerRef.current !== null && now !== null && answerRef.current !== now) {
            invalidatePreparedPage(machineRef.current.id, pageId);
            webviewRef.current?.injectJavaScript(reloadShowingScript(now === 'takenBack'));
          }
          answerRef.current = now;
          setAnswer(now);
          // A page published without its file's path (an older `ghostex show`) never changes.
          if (status.refreshable !== true && typeof status.questionsLeft !== 'boolean') return;
          alreadyChanged = status.refreshable === true && status.changed === true;
          if (!refreshingRef.current) setChanged(alreadyChanged);
        }
      }
      timer = setTimeout(() => void check(), nextDelay(alreadyChanged, transientError));
    };
    timer = setTimeout(() => void check(), 50);
    return () => {
      live = false;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [page, pageId, appActive, waiting, sourceCheckEpoch]);

  /**
   * Keeps what the page typed but has not saved on its computer yet (pageDrafts.ts), asking the page
   * for it (`ghostex.__pending()` and its edit time); a page that does not answer in time keeps nothing.
   */
  const keepPendingDraft = useCallback(async (): Promise<void> => {
    const webview = webviewRef.current;
    if (webview === null || page === null || pageId === null) return;
    const pending = await new Promise<PendingDraft | null>((resolve) => {
      const timer = setTimeout(() => {
        draftReplyRef.current = null;
        resolve(null);
      }, PENDING_DRAFT_TIMEOUT_MS);
      draftReplyRef.current = (reply) => {
        clearTimeout(timer);
        draftReplyRef.current = null;
        resolve(reply);
      };
      webview.injectJavaScript(PENDING_DRAFT_SCRIPT);
    });
    if (pending === null) return;
    if (pending.draft !== null) {
      keepUnsavedDraft(machineRef.current, page, pageId, pending.draft, pending.editedAt);
      keptFromPageRef.current = true;
    } else if (keptFromPageRef.current) {
      // The page saved everything since, so the copy it handed over is old news.
      keptFromPageRef.current = false;
      forgetUnsavedDraft(machineRef.current.id, pageId);
    }
  }, [page, pageId]);

  /**
   * The app going to the background may be the last chance before it is closed: what the page has
   * not saved yet is kept on the phone (pageDrafts.ts) and sent when the link or the page is back.
   */
  useEffect(() => {
    if (!appActive && !waiting) void keepPendingDraft();
  }, [appActive, waiting, keepPendingDraft]);

  /**
   * The link to the computer came back. The page's forward is opened again (nothing else may have yet)
   * on the phone port it had (GhostexPortForward.kt), so the page carries on and sends the drafts and
   * answers it kept trying (server/src/visual_pages/theme.rs). When that port was taken meanwhile, the
   * page moves to the new one, taking along what it had typed but not saved.
   */
  useEffect(() => {
    if (page === null || pageId === null || waiting) return undefined;
    let live = true;
    const target = machineRef.current;
    const subscription = GhostexNative.addListener('onConnectionState', (event) => {
      if (event.machineId !== target.id || event.state !== 'connected') return;
      void (async () => {
        const { localPort } = await openComputerForward(target, page);
        if (!live || localPortRef.current === null || localPortRef.current === localPort) return;
        localPortRef.current = localPort;
        await keepPendingDraft();
        await sendUnsavedDraft(target.id, pageId);
        if (!live || localPortRef.current !== localPort) return;
        const next = sheetUri(page, localPort);
        uriRef.current = next;
        setUri(next);
      })().catch(() => undefined);
    });
    return () => {
      live = false;
      subscription.remove();
    };
  }, [page, pageId, waiting, keepPendingDraft]);

  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), CLOSE_ARMED_FOR_MS);
    return () => clearTimeout(timer);
  }, [armed]);

  /** Closes once the page handed over what it has not saved yet, which is then sent on its own. */
  const close = useCallback(() => {
    setPictures(null);
    const target = machineRef.current;
    void keepPendingDraft().then(() => {
      onClose();
      if (pageId !== null) void sendUnsavedDraft(target.id, pageId);
    });
  }, [keepPendingDraft, onClose, pageId]);

  /**
   * The page's Send or Archive, or its request for a change: it goes to the phone's queue
   * (pageAnswers.ts) and the sheet closes now. What the page was still saving goes with it.
   */
  const handOff = useCallback(
    (
      path: string,
      body: string,
      pageTitle: string,
      change: { id: string; note: string } | null,
      typed: PageTyped | null,
    ) => {
      if (page === null || pageId === null || pageIdOfPath(path) !== pageId) return;
      setPictures(null);
      sendingRef.current = null;
      const shown = title.length > 0 ? title : pageTitle;
      const kept = {
        ...(typed === null ? {} : { typed }),
        ...(sentFromRef.current === undefined ? {} : { from: sentFromRef.current }),
      };
      if (change === null) queuePageAnswers(machineRef.current, page, pageId, body, shown, kept);
      else queuePageChange(machineRef.current, page, pageId, body, shown, change, kept);
      // The Inbox card behind the sheet has gone on to the next item by the time the sheet moves.
      requestAnimationFrame(onClose);
    },
    [onClose, page, pageId, title],
  );

  /** Hide: closes the same way, then leaves the page as a pill (`hiddenPages.ts`). */
  const hide = useCallback(() => {
    if (onHide === undefined) return;
    setPictures(null);
    const target = machineRef.current;
    const shown = title.length > 0 ? title : 'Live page';
    void keepPendingDraft().then(() => {
      onHide(shown);
      if (pageId !== null) void sendUnsavedDraft(target.id, pageId);
    });
  }, [keepPendingDraft, onHide, pageId, title]);

  const closeChangeBox = useCallback(() => {
    animateNextFold();
    setChangeBox(null);
    webviewRef.current?.injectJavaScript(changeBoxScript('cancelled'));
  }, []);

  const changeBoxOpen = changeBox !== null;
  const onChangeBox = inline?.onChangeBox;
  useEffect(() => onChangeBox?.(changeBoxOpen), [changeBoxOpen, onChangeBox]);
  // A sheet's own `onRequestClose` does this; inline, Android's back closes the box before it leaves the screen.
  useEffect(() => {
    if (inline === undefined || !changeBoxOpen) return undefined;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      closeChangeBox();
      return true;
    });
    return () => back.remove();
  }, [inline === undefined, changeBoxOpen, closeChangeBox]);

  /** The page's "Ask for changes" button or menu row, and its newer answers while the box is open. */
  const changeBoxAsked = useCallback(
    (message: { type: string; path: string; toggle: boolean; answers: unknown }) => {
      if (page === null || pageId === null || pageIdOfPath(message.path) !== pageId) return;
      const asks = message.type === 'askChanges';
      if (changeBox !== null) {
        if (asks && message.toggle) {
          closeChangeBox();
          return;
        }
        setChangeAnswers(answersOf(message.answers));
        // Again after the page was loaded anew under the open box.
        webviewRef.current?.injectJavaScript(changeBoxScript('open'));
        if (asks) setChangeFocus((count) => count + 1);
        return;
      }
      if (!asks || openingBox.current) return;
      openingBox.current = true;
      setChangeAnswers(answersOf(message.answers));
      void pageChangePlace(machineRef.current, page, pageId)
        .catch(() => null)
        .then((place) => {
          // Closed, or another page, meanwhile.
          if (!openingBox.current) return;
          openingBox.current = false;
          webviewRef.current?.injectJavaScript(changeBoxScript(place === null ? 'unavailable' : 'open'));
          if (place === null) return;
          animateNextFold();
          setChangeBox(place);
          setChangeFocus((count) => count + 1);
        });
    },
    [changeBox, closeChangeBox, page, pageId],
  );

  const askNow = useRef(changeBoxAsked);
  askNow.current = changeBoxAsked;
  const asks = inline?.asks === true;
  useEffect(() => {
    if (asks && !waiting && pageId !== null)
      askNow.current({ type: 'askChanges', path: `/visual/${pageId}`, toggle: false, answers: {} });
  }, [asks, waiting, pageId]);

  /** Android's back: the first one arms, a second within `CLOSE_ARMED_FOR_MS` closes. */
  const backPressed = useCallback(() => {
    if (changeBox !== null) closeChangeBox();
    else if (armed) close();
    else setArmed(true);
  }, [armed, changeBox, close, closeChangeBox]);

  /** Publishes the file again under the same address, then reloads where the reader was. */
  const refresh = useCallback(async () => {
    if (pageId === null || refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    const answer = await chatMachineLink(machineRef.current).rpc('refreshVisualPage', { pageId }, REFRESH_TIMEOUT_MS);
    refreshingRef.current = false;
    setRefreshing(false);
    if (answer.error !== null) {
      showAlert('The page could not be refreshed', answer.error.message);
      return;
    }
    setChanged(false);
    setSourceCheckEpoch((epoch) => epoch + 1);
    webviewRef.current?.injectJavaScript(RELOAD_SCRIPT);
  }, [pageId]);

  const shouldStartLoad = useCallback(
    (request: ShouldStartLoadRequest): boolean => {
      if (!isTopNavigation(request)) return true;
      const current = uriRef.current;
      if (current !== null && withoutFragment(request.url) === withoutFragment(current)) return true;
      // Waiting pages never open links, external apps, or linked pages before the reader reaches them.
      if (waitingRef.current) return /^about:/iu.test(request.url);
      const parsed = parseHttpUrl(request.url);
      if (parsed === null) {
        if (/^(about|data|blob|javascript):/iu.test(request.url)) return true;
        // mailto:, tel: and the like belong to the phone's own apps.
        void Linking.openURL(request.url).catch(() => undefined);
        return false;
      }
      // An address through the page's own forward is the computer's gxserver, as the page wrote it.
      const localPort = localPortRef.current;
      const onForward = page !== null && parsed.host === LOOPBACK_HOST && parsed.port === localPort;
      // A link to another page of its set: the page goes there itself (`PAGE_LINK_PATH`).
      if (onForward && PAGE_LINK_PATH.test(parsed.pathAndQuery)) return true;
      const url = onForward
        ? `${parsed.scheme}://${LOOPBACK_HOST}:${page.remotePort}${parsed.pathAndQuery}`
        : request.url;
      onOpenLink(url);
      return false;
    },
    [onOpenLink, page],
  );

  /**
   * The page landed on another page of its set (`PAGE_LINK_PATH`) without the redirect passing
   * {@link shouldStartLoad} (where a platform does not ask for redirects): that page becomes the
   * sheet's own.
   */
  const followLinkedPage = useCallback(
    (url: string) => {
      if (waitingRef.current) return;
      const parsed = parseHttpUrl(url);
      if (page === null || parsed === null || PAGE_LINK_PATH.test(parsed.pathAndQuery)) return;
      if (parsed.host !== LOOPBACK_HOST || parsed.port !== localPortRef.current) return;
      const landed = pageIdOfPath(parsed.pathAndQuery);
      if (landed === null || landed === pageId) return;
      onOpenLink(`${parsed.scheme}://${LOOPBACK_HOST}:${page.remotePort}${withoutFragment(parsed.pathAndQuery)}`);
    },
    [onOpenLink, page, pageId],
  );

  // Touch and hold a link for Open link in default browser and Copy link (webPreview/linkLongPress.ts).
  const heldLinkMenu = useHeldLinkMenu();
  const received = useCallback(
    (event: WebViewMessageEvent) => {
      if (!waitingRef.current && heldLinkMenu.takeMessage(event.nativeEvent.data)) return;
      const message = readPageMessage(event.nativeEvent.data);
      if (message === null) return;
      if (message.type === 'laidOut') {
        if (message.status === 'ready') {
          setLaidOut(true);
          setPainted(true);
          if (waitingRef.current) reportWaiting('ready');
        } else if (waitingRef.current) {
          reportWaiting('failed');
        }
        return;
      }
      if (message.type === 'waitingBlocked') {
        if (waitingRef.current) reportWaiting('failed');
        return;
      }
      if (waitingRef.current) {
        // Only passive metadata and draft flushes are accepted while hidden; any submit/change/sending
        // attempt from an unseen page evicts it and leaves it out of background preload.
        if (message.type === 'blurredArt') receiveBlurredArt(message);
        else if (message.type === 'theme') setPageTheme(message.switchable ? message.theme : null);
        else if (message.type === 'askPlace') setAskInPage(message.inBar);
        else if (message.type === 'painted') setPainted(true);
        else if (message.type === 'draft') draftReplyRef.current?.({ draft: message.draft, editedAt: message.editedAt });
        else if (message.type === 'submit' || message.type === 'change' || message.type === 'sending') {
          reportWaiting('failed');
        }
        return;
      }
      if (message.type === 'liveVideo') {
        // Keep the sheet (and its private forward) alive while the reader switches apps.
        const uri = uriRef.current;
        if (!uri) return;
        const open = async () => {
          const current = new URL(uri);
          // Live pages are sandboxed, so Android names their origin "null"; iOS gives the page's address.
          const from = event.nativeEvent.url;
          if (from !== 'null' && new URL(from).origin !== current.origin) return;
          if (message.action === 'browser') {
            // React Native's URL has no setter for the hash; the sheet's own settings are in it.
            await Linking.openURL(`${withoutFragment(uri)}#watch-${message.id}`);
            return;
          }
          const video = new URL(message.url);
          if (video.username || video.password || video.href.length > 8192) return;
          if (video.origin === current.origin) {
            if (!/^\/visual\/video\/[a-f0-9]{32}\/[^/]+$/.test(video.pathname)) return;
          } else if (video.protocol !== 'https:') return;
          if (Platform.OS === 'android') {
            await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
              data: video.href,
              type: 'video/*',
            });
          } else {
            // iOS hands a direct movie URL to its browser's system media player.
            await Linking.openURL(video.href);
          }
        };
        void open().catch(() => showAlert('Couldn’t open the video', 'Try opening the Live page in your browser.'));
        return;
      }
      if (message.type === 'images') setPictures({ images: message.images, index: message.index });
      else if (message.type === 'painted') {
        setPainted(true);
      }
      else if (message.type === 'draft') draftReplyRef.current?.({ draft: message.draft, editedAt: message.editedAt });
      else if (message.type === 'sending') sendingRef.current = message.body;
      else if (message.type === 'sendEnded') sendingRef.current = null;
      else if (message.type === 'submit') {
        const { draft, editedAt } = message;
        handOff(message.path, message.body, message.title, null, draft === null ? null : { draft, editedAt });
      } else if (message.type === 'change')
        handOff(message.path, message.body, message.title, { id: message.changeId, note: message.note }, null);
      else if (message.type === 'askChanges' || message.type === 'askChangesAnswers') changeBoxAsked(message);
      else if (message.type === 'askPlace') setAskInPage(message.inBar);
      else if (message.type === 'dictate') askDictation(message.action);
      else if (message.type === 'blurredArt') receiveBlurredArt(message);
      else if (message.type === 'theme') setPageTheme(message.switchable ? message.theme : null);
      else {
        close();
      }
    },
    [askDictation, changeBoxAsked, close, handOff, heldLinkMenu, receiveBlurredArt, reportWaiting],
  );

  const leaving = inside?.leaving;
  useEffect(() => {
    if (leaving === undefined || waiting) return undefined;
    const target = machineRef.current;
    const leave = async () => {
      await keepPendingDraft();
      if (pageId !== null) void sendUnsavedDraft(target.id, pageId);
    };
    leaving.current = leave;
    return () => {
      if (leaving.current === leave) leaving.current = null;
    };
  }, [leaving, waiting, keepPendingDraft, pageId]);

  const webViewSource = useMemo(() => (uri === null ? undefined : { uri }), [uri]);

  if (page === null) return null;
  const retry = () => setAttempt((current) => current + 1);
  // What the page leaves free above the area's bottom: the laptop pose's lower half, or the keyboard.
  // CDXC:SessionChat 2026-12-24 WHY: Android does not resize this modal for its keyboard (keyboardFrame.ts), and a
  // web view older than its own keyboard support tells the page nothing either, so the page's Submit bar would sit
  // behind the keyboard: the page ends at the keyboard's top instead. iOS tells the page (`visualViewport`), which
  // lifts its bar itself, and the chat box under the page keeps above the keyboard through its own container.
  // SEE-ALSO: `liftBar` in the main repo's server/src/visual_pages/kit/send_bar.js.
  const keyboardInset =
    Platform.OS === 'android' && changeBox === null && pageBottom !== null && keyboardTop !== null
      ? Math.max(0, pageBottom - keyboardTop)
      : 0;
  const pageInset = pageBottom === null ? 0 : Math.max(foldUpperHalfInset(fold, pageBottom), keyboardInset);
  const tools = (
    <>
      {changed || refreshing ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh the page"
          accessibilityHint="The page's file changed on the computer"
          disabled={refreshing}
          onPress={() => void refresh()}
          hitSlop={6}
          style={({ pressed }) => [styles.refresh, pressed && { opacity: 0.8 }]}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={P.background} />
          ) : (
            <Glyph name="refresh" size={14} color={P.background} />
          )}
          <Text style={styles.refreshText}>{refreshing ? 'Refreshing…' : 'Refresh'}</Text>
        </Pressable>
      ) : null}
      {pageId !== null ? (
        // The rows are `CardMoreMenu.tsx` `pageMenuRows`; a snoozed or dismissed page's sheet closes.
        <CardMoreMenu
          rows={joinMenus(
            inline?.rows ?? [],
            pageMenuRows(pageId, {
              // Inline the screen has its own Snooze, and Dismiss is one of the item's rows.
              snooze: canSnooze && inline === undefined,
              dismiss: canWithdraw && inline === undefined,
              starred: starredPages?.includes(pageId) ?? false,
              shared: canShare ? sharedPages.has(pageId) : null,
              title,
              theme: pageTheme,
              askForChanges: canAskForChanges && !askInPage,
              answer,
            }),
          )}
          onTheme={(theme) => {
            webviewRef.current?.injectJavaScript(setThemeScript(theme));
            setPageTheme(theme);
          }}
          onAskForChanges={() => {
            webviewRef.current?.injectJavaScript(
              'window.__ghostexKit&&window.__ghostexKit.openChangeBox&&window.__ghostexKit.openChangeBox();true;',
            );
          }}
          onDismissed={close}
          // Its computer says where the answer is a moment later.
          onAnswerMoved={() => {
            invalidatePreparedPage(machineRef.current.id, pageId);
            setTimeout(() => setSourceCheckEpoch((epoch) => epoch + 1), ANSWER_MOVES_MS);
          }}
          dispatch={(action) =>
            inline?.rows.some((row) => row.command === action) ? inline.onRow(action) : chat.dispatch(action)
          }
          color={P.primary}
          onSnoozed={close}
          onShare={canShare ? () => setShareOpen(true) : undefined}
        />
      ) : null}
    </>
  );
  const pageArea = (
    <View
      style={styles.page}
      onLayout={(event) => {
        const { x, y, height } = event.nativeEvent.layout;
        setPageBottom(y + height);
        setMeasuredPageOrigin((prev) => (prev?.x === x && prev.y === y ? prev : { x, y }));
        if (changeBox === null) setPageHeight(height);
      }}
    >
      <View testID="page-area" style={[styles.page, pageInset > 0 && { marginBottom: pageInset }]}>
        {webViewSource !== undefined ? (
          <WebView<object>
            ref={webviewRef}
            source={webViewSource}
            originWhitelist={['http://*', 'https://*']}
            style={[
              styles.webview,
              artBackdrop.active && styles.transparent,
              artBackdrop.active && loading && !waiting && styles.webviewLoading,
            ]}
            injectedJavaScriptBeforeContentLoaded={beforeContentScript}
            injectedJavaScript={afterContentScript}
            onMessage={received}
            onShouldStartLoadWithRequest={shouldStartLoad}
            onLoadStart={() => {
              setFailure(null);
              // A page loaded anew did not hand over the draft that is kept: that it has nothing open says nothing.
              keptFromPageRef.current = false;
            }}
            onLoadEnd={(event) => {
              const loadedUrl = event.nativeEvent.url ?? '';
              if (loadedUrl.length > 0 && /^about:/iu.test(loadedUrl)) return;
              setPageLoaded(true);
              setLoadEnds((count) => count + 1);
              // Re-apply waiting/waking state in case `waiting` flipped while the document was loading.
              webviewRef.current?.injectJavaScript(setWaitingScript(waitingRef.current));
              // A Send still on its way when the page reloaded goes again, so the sheet closes
              // once the computer has the answers.
              const sending = sendingRef.current;
              if (!waitingRef.current && sending !== null) webviewRef.current?.injectJavaScript(resendScript(sending));
            }}
            onNavigationStateChange={(state) => {
              // Until the page has said its title, it is the page's address (Android leaves the `http://` off).
              const pageTitle = state.title ?? '';
              setTitle(pageTitle.includes(state.url.replace(/^https?:\/\/|[?#].*$/gu, '')) ? '' : pageTitle);
              followLinkedPage(state.url);
            }}
            onHttpError={(event) => {
              const { statusCode, url } = event.nativeEvent;
              if (statusCode < 400) return;
              const current = uriRef.current;
              if (current !== null && withoutFragment(url) !== withoutFragment(current)) return;
              if (waitingRef.current) reportWaiting('failed');
            }}
            onError={(event) => {
              event.preventDefault();
              // A link this sheet sent elsewhere comes back as a cancelled load, not a failure.
              const { code, description } = event.nativeEvent;
              if (code === -999 || description.includes('ERR_ABORTED')) return;
              if (waitingRef.current) {
                reportWaiting('failed');
                return;
              }
              setFailure({
                message: WebPreviewCopy.forwardedPageFailed(page.remotePort),
                hint: WebPreviewCopy.connectionLostHint,
              });
            }}
            onRenderProcessGone={() => {
              if (waitingRef.current) {
                reportWaiting('failed');
                return;
              }
              setFailure({
                message: WebPreviewCopy.forwardedPageFailed(page.remotePort),
                hint: WebPreviewCopy.connectionLostHint,
              });
            }}
            onContentProcessDidTerminate={() => {
              if (waitingRef.current) {
                reportWaiting('failed');
                return;
              }
              setFailure({
                message: WebPreviewCopy.forwardedPageFailed(page.remotePort),
                hint: WebPreviewCopy.connectionLostHint,
              });
            }}
            renderError={() => <View style={[styles.webview, artBackdrop.active && styles.transparent]} />}
            // CDXC:SessionChat 2026-12-12 DECISION: User (Live pages Q1413): a Live page's videos play inside the page on the phone, as on the computer; without these iOS opens its fullscreen player on Play and Android's fullscreen button does nothing.
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction
            // CDXC:SessionChat 2026-12-26 WHY: Android's web view otherwise zooms a page out until everything on it fits. A page whose viewport line lacks `initial-scale`, with a wide table the page kit has not fitted yet, stood as a thin column on the left for seconds and then jumped to full width. gxserver completes that line too (server/src/visual_pages/fit.rs); this keeps pages right from a computer without that.
            scalesPageToFit={false}
            // Links the page opens leave through `onOpenLink`, never as a window of their own.
            setSupportMultipleWindows={false}
            allowsLinkPreview={false}
            webviewDebuggingEnabled={__DEV__}
          />
        ) : null}
        {failure !== null ? (
          <View style={[styles.state, artBackdrop.active && styles.transparent]}>
            <Text style={styles.stateBody}>
              <Masked text={failure.message} />
            </Text>
            {failure.hint.length > 0 ? (
              <Text style={styles.stateHint}>
                <Masked text={failure.hint} />
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={retry}
              style={({ pressed }) => [styles.retry, pressed && { backgroundColor: P.input }]}
            >
              <Text style={styles.retryText}>{WebPreviewCopy.retryButton}</Text>
            </Pressable>
          </View>
        ) : loading && !waiting ? (
          <View style={[styles.state, artBackdrop.active && styles.transparent]} pointerEvents="none">
            <ActivityIndicator color={P.muted} />
          </View>
        ) : null}
      </View>
    </View>
  );
  const changeBoxUnder = changeBox !== null ? (
      <PageChangeBox
        key={changeBox.pageId}
        place={changeBox}
        title={title.length > 0 ? title : 'Live page'}
        answers={changeAnswers}
        {...(sentFrom === undefined ? {} : { sentFrom })}
        room={Math.round((pageHeight || windowDims.height) * 0.6)}
        focusRequestId={changeFocus}
        onSent={() => {
          webviewRef.current?.injectJavaScript(changeBoxScript('asked'));
          setPictures(null);
          sendingRef.current = null;
          onClose();
        }}
        onCancel={closeChangeBox}
      />
    ) : null;
  const shareSheet =
    canShare && pageId !== null ? (
      <ShareLinkSheet
        visible={shareOpen}
        machine={machine}
        target={{ kind: 'page', pageId, title: title.length > 0 ? title : 'Live page' }}
        onClose={() => setShareOpen(false)}
      />
    ) : null;
  if (inside !== undefined) {
    return (
      <KeyboardAvoidingContainer enabled={changeBox !== null && Platform.OS === 'android'} style={styles.page}>
        {inline?.head(tools)}
        {inline === undefined ? pageArea : <Animated.View style={[styles.page, inline.shown]}>{pageArea}</Animated.View>}
        {changeBoxUnder}
        <ImageViewerModal chat={chat} viewer={pictures} onChange={setPictures} />
        {inline === undefined ? null : shareSheet}
        {heldLinkMenu.menu}
      </KeyboardAvoidingContainer>
    );
  }
  const sheet = (
    <KeyboardAvoidingContainer
      // The chat box under the page keeps the bottom inset, and on iPhone the keyboard's lift, itself.
      enabled={changeBox !== null && Platform.OS === 'android'}
      style={[styles.sheet, safe.page, changeBox !== null && { paddingBottom: 0 }]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setMeasuredSheetSize((prev) => (prev?.width === width && prev.height === height ? prev : { width, height }));
      }}
    >
      <PageArtBackdropView art={artBackdrop} />
      <View style={[styles.bar, artBackdrop.active && { borderBottomColor: P.ink(0.09) }]}>
        <View style={styles.heading}>
          {title.length > 0 ? (
            <Text numberOfLines={1} style={styles.title}>
              {/* The page's own title, read from the WebView, not from the masked chat document. */}
              <Masked text={title} />
            </Text>
          ) : null}
          {armed ? (
            <Text numberOfLines={1} style={styles.detail}>
              Press back again to close
            </Text>
          ) : null}
        </View>
        {tools}
        {onHide !== undefined ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hide page"
            accessibilityHint="Keeps the page as a pill above the chat box"
            onPress={hide}
            hitSlop={6}
            style={({ pressed }) => [styles.close, pressed && { backgroundColor: P.input }]}
          >
            <Glyph name="window-minimize" size={18} color={P.primary} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close page"
          onPress={close}
          hitSlop={6}
          style={({ pressed }) => [styles.close, pressed && { backgroundColor: P.input }]}
        >
          <Glyph name="x" size={CLOSE_GLYPH_SIZE} color={P.primary} />
        </Pressable>
      </View>
      {pageArea}
      {changeBoxUnder}
    </KeyboardAvoidingContainer>
  );
  const over = (
    <>
      <ImageViewerModal chat={chat} viewer={pictures} onChange={setPictures} />
      {shareSheet}
      {heldLinkMenu.menu}
    </>
  );
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={closeOrCancelAlert(backPressed)}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {sheet}
      {/* Inside the sheet's modal so it opens over the page, which stays open underneath. */}
      {over}
      <AlertOutlet active />
    </Modal>
  );
}

const useStyles = themedStyles((P) => ({
  sheet: { flex: 1, backgroundColor: P.background, overflow: 'hidden' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: SHEET_BAR_MIN_HEIGHT,
    paddingLeft: SHEET_BAR_PADDING_LEFT,
    paddingRight: SHEET_BAR_PADDING_RIGHT,
    borderBottomWidth: 1,
    borderBottomColor: P.border,
  },
  heading: { flex: 1, minWidth: 0, justifyContent: 'center' },
  title: { color: P.foreground, fontSize: SHEET_TITLE_SIZE, fontWeight: '600', includeFontPadding: false },
  detail: { color: P.foreground, fontSize: 12, includeFontPadding: false },
  refresh: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: P.controlPrimary,
  },
  refreshText: { color: P.background, fontSize: 12.5, fontWeight: '600' },
  close: { width: CLOSE_BUTTON_WIDTH, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  page: { flex: 1 },
  webview: { flex: 1, backgroundColor: P.background },
  transparent: { backgroundColor: 'transparent' },
  webviewLoading: { opacity: 0.01 },
  state: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 28,
    backgroundColor: P.background,
  },
  stateBody: { color: P.foreground, fontSize: 14, textAlign: 'center' },
  stateHint: { color: P.muted, fontSize: 12.5, textAlign: 'center' },
  retry: {
    marginTop: 6,
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: P.foreground, fontSize: 13, fontWeight: '600' },
}));
