/**
 * What the page sheet adds to a published page and reads back from it: a tap on a picture opens the
 * chat's image viewer over the sheet with every picture of the page, and the page keeps its own scroll
 * position on its gxserver so reopening the page goes back to where the reader was.
 *
 * CDXC:SessionChat 2026-10-23 DECISION:
 * Asked whether the phone's page sheet should keep its scroll position through the desktop's new
 * gxserver route instead of an in-memory map, the user answered "Yes"; asked whether the phone should
 * also take the desktop's in-page picture viewer, "No, keep the phone's own viewer". So the page's
 * script saves and restores its position through `/visual/<id>/scroll` exactly like the desktop's
 * (server/src/visual_pages/scroll.rs): the position is shared with the computer's page window and
 * outlasts app restarts, and a page from a computer whose gxserver predates the route (404) just
 * opens at the top. Pictures still go to the phone's own viewer through `ReactNativeWebView.postMessage`.
 * SEE-ALSO: apps/desktop/src/app/window/visual_page_modal/page_script.js (the desktop's page script).
 * Which pictures count and the scroll memory match it; change the two together.
 */

import type { ChatImage } from './overlayStore';
import { MAX_BLURRED_DATA_URI_CHARS, type BlurredArtwork } from './pageArtBackdrop';

/**
 * Added to every document the sheet loads (before the content where the WebView can, and again once
 * it has loaded; the flag keeps it to one copy). The WebView's own scroll restoration on reload is
 * turned off: the page goes back to its saved position itself, after a Refresh too. Pictures inside links,
 * buttons, form controls and the question kit's choices keep doing what the page made them do; so
 * does a tap the page handled itself (`defaultPrevented`). `blob:` pictures and data URIs that are
 * not base64 are turned into base64 data URIs here, where they can still be read, and SVG pictures
 * into PNGs, which the phone's image view can draw. The WebView tells the app nothing when the page
 * calls `window.close()`, which a page in the sheet does once its answers are sent, so the script
 * turns that into a message. It also tells the app when the page starts sending its answers, and
 * when gxserver refused them, so a page reloaded meanwhile sends them again ({@link resendScript}).
 */
export const PAGE_SCRIPT = `(() => {
  if (window.top !== window || window.__ghostexPageSheetScript) return;
  Object.defineProperty(window, '__ghostexPageSheetScript', { value: true });
  try { history.scrollRestoration = 'manual'; } catch (_) {}
  const send = (message) => { try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (_) {} };
  window.__gxPhoneVideo = (m) => {
    if (m.type === 'liveVideo' && (m.action === 'browser' || m.action === 'player') &&
        (!navigator.userActivation || navigator.userActivation.isActive)) send(m);
  };
  // The page closes itself once its answers are sent (gx-floating=1); the WebView reports no close.
  window.close = () => send({ type: 'close' });
  // The page's Send and Archive hand their answers to the app, which keeps and posts them while the
  // sheet closes on the tap (pageAnswers.ts; \`handOff\` in server/src/visual_pages/theme.rs). Answers
  // larger than gxserver takes (1 MiB) stay with the page, which posts them and shows the refusal.
  // \`__ghostexHostChange\` takes "Ask for changes" the same way (\`requestChanges\` there); its body
  // may bring pictures the page had not saved yet, so it has room for a few.
  const offer = (name, limit, take) =>
    Object.defineProperty(window, name, {
      value: (message) => {
        if (window.__gxWaiting) {
          send({ type: 'waitingBlocked' });
          return false;
        }
        try {
          const parsed = JSON.parse(message);
          if (!parsed || typeof parsed.body !== 'string' || new Blob([parsed.body]).size > limit) return false;
          take({ path: String(parsed.path || ''), body: parsed.body, title: String(parsed.title || '') }, parsed);
          return true;
        } catch (_) {
          return false;
        }
      },
    });
  // What was typed last goes along, for the page when the send is cancelled (Cancel in PageAnswersWaiting.tsx).
  offer('__ghostexHostSubmit', 1024 * 1024, (sent) => {
    let draft = null;
    let editedAt = null;
    try {
      draft = ghostex.__pending();
      editedAt = ghostex.__pendingAt();
    } catch (_) {}
    send({ type: 'submit', ...sent, draft, editedAt });
  });
  offer('__ghostexHostChange', 24 * 1024 * 1024, (sent, parsed) =>
    send({ type: 'change', ...sent, changeId: String(parsed.changeId || ''), note: String(parsed.note || '') }),
  );
  // "Ask for changes" opens the app's own chat box under the page (PageChangeBox.tsx). The page says it
  // was asked for and brings the reader's answers so far; it hears nothing of the box but its state.
  Object.defineProperty(window, '__ghostexHostChangeBox', {
    value: (message) => {
      try {
        const parsed = JSON.parse(message);
        if (!parsed || (parsed.type !== 'askChanges' && parsed.type !== 'askChangesAnswers') || message.length > 24 * 1024 * 1024) return false;
        send({ type: parsed.type, path: String(parsed.path || ''), title: String(parsed.title || ''), toggle: parsed.toggle === true, answers: parsed.answers });
        return true;
      } catch (_) {
        return false;
      }
    },
  });
  // A page that was set up before this ran hears that the app has a box (visual_pages/kit/setup.js).
  window.dispatchEvent(new Event('ghostexHostChangeBox'));
  // The page's theme for the sheet's ⋯ menu (Dark, Light), which holds the page's switch
  // (\`window.__ghostexTheme\`, server/src/visual_pages/kit.rs): sent once the kit is up and again
  // whenever the page's theme changes. A page from an older gxserver has no such call and sends nothing.
  let themeSent = '';
  const sendTheme = () => {
    let state = null;
    try { state = window.__ghostexTheme && typeof window.__ghostexTheme.state === 'function' ? window.__ghostexTheme.state() : null; } catch (_) {}
    if (!state) return;
    const key = state.theme + ':' + (state.switchable ? 1 : 0);
    if (key === themeSent) return;
    themeSent = key;
    send({ type: 'theme', theme: state.theme, switchable: state.switchable === true });
  };
  try {
    new MutationObserver(sendTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-gx-theme', 'data-gx-theme-from'] });
  } catch (_) {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(sendTheme, 0), { once: true });
  else setTimeout(sendTheme, 0);
  window.addEventListener('load', sendTheme);
  // The page's Send (server/src/visual_pages/theme.rs \`ghostex.submit\`) posts to its \`/answers\`:
  // the app keeps the answers until the page closes, or gxserver refused them for good.
  const pageFetch = window.fetch && window.fetch.bind(window);
  if (pageFetch) {
    window.fetch = (input, init) => {
      if (window.__gxWaiting) return pageFetch(input, init);
      const raw = typeof input === 'string' ? input : (input && (input.href || input.url)) || '';
      const url = String(raw).split(/[?#]/)[0];
      const posting = init && String(init.method || '').toUpperCase() === 'POST' && typeof init.body === 'string';
      if (!posting || !/\\/visual\\/[0-9a-f]{32}\\/answers$/.test(url)) return pageFetch(input, init);
      send({ type: 'sending', body: init.body });
      return pageFetch(input, init).then((response) => {
        if (!response.ok && response.status !== 409 && response.status < 500) send({ type: 'sendEnded' });
        return response;
      });
    };
  }
  const SKIP = 'a[href],button,label,summary,select,input,textarea,[role=button],[role=link],[role=radio],[role=checkbox],[role=option],[onclick],[contenteditable],gx-option,gx-questions .gx-choice,[data-gx-no-viewer]';
  const sourceOf = (img) => img.currentSrc || img.src || '';
  const viewable = (img) => {
    if (!(img instanceof HTMLImageElement) || !img.isConnected || !img.complete || !img.naturalWidth) return false;
    if (img.closest(SKIP)) return false;
    const box = img.getBoundingClientRect();
    return box.width >= 24 && box.height >= 24 && (/^(data:image\\/|https:|blob:)/i.test(sourceOf(img)) || isPageAsset(sourceOf(img)));
  };
  // A picture gxserver split out of the page as it served it (\`?gx-assets=1\`,
  // server/src/visual_pages/assets.rs). It loads with CORS, so \`raster\` can read it.
  const isPageAsset = (src) => /^https?:\\/\\/[^/]+\\/visual\\/[0-9a-f]{32}\\/asset\\/[0-9a-f]{32}$/i.test(src);
  const nameOf = (src) => {
    if (/^data:/i.test(src)) {
      const type = ((/^data:image\\/([a-z0-9.+-]+)/i.exec(src) || [])[1] || 'png').toLowerCase();
      return 'image.' + ({ jpeg: 'jpg', 'svg+xml': 'svg' }[type] || type);
    }
    try { return decodeURIComponent(new URL(src).pathname.split('/').pop()) || 'image'; } catch (_) { return 'image'; }
  };
  const raster = (img) => {
    try {
      const scale = Math.min(4, Math.max(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    } catch (_) { return null; }
  };
  const readable = (img) => {
    const src = sourceOf(img);
    // The phone's image view draws no SVG, so a vector picture is handed over as a PNG.
    if (/^data:image\\/svg/i.test(src) || /^https:[^?#]*\\.svg(?:[?#]|$)/i.test(src)) return raster(img);
    if (/^https:/i.test(src) || /^data:[^,]*;base64,/i.test(src)) return src;
    if (/^data:/i.test(src)) {
      const comma = src.indexOf(',');
      try { return src.slice(0, comma) + ';base64,' + btoa(unescape(encodeURIComponent(decodeURIComponent(src.slice(comma + 1))))); } catch (_) { return null; }
    }
    return raster(img);
  };
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const tapped = event.target;
    if (!viewable(tapped)) return;
    event.preventDefault();
    const images = [];
    let index = -1;
    for (const img of document.images) {
      if (!viewable(img)) continue;
      const src = readable(img);
      if (!src) continue;
      if (img === tapped) index = images.length;
      images.push({ src, name: nameOf(src) });
    }
    if (index >= 0) send({ type: 'images', index, images });
  });
  // Scroll memory: the page keeps its position on its gxserver, the desktop page window's route.
  // A gxserver older than the route answers 404, and the page simply opens at the top.
  const pagePath = location.pathname.replace(/\\/+$/, '');
  const scrollUrl = /^\\/visual\\/[0-9a-f]{32}$/.test(pagePath) ? pagePath + '/scroll' : null;
  if (!scrollUrl) return;
  let savedY = null, saveTimer = 0, restoring = null, readerMoved = false;
  const saveScroll = (leaving) => {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (restoring || window.__gxWaiting) return;
    const y = Math.round(scrollY);
    if (y === savedY) return;
    savedY = y;
    const body = JSON.stringify({ y });
    if (leaving && navigator.sendBeacon && navigator.sendBeacon(scrollUrl, body)) return;
    fetch(scrollUrl, { method: 'POST', body, keepalive: true }).catch(() => {});
  };
  // Tried again for a few seconds while pictures and fonts still grow the page.
  const scrollBack = (y) => {
    let tries = 0, timer = 0;
    restoring = () => { clearTimeout(timer); restoring = null; };
    const go = () => {
      scrollTo({ left: scrollX, top: y, behavior: 'instant' });
      if (Math.abs(scrollY - y) > 1 && ++tries < 30) timer = setTimeout(go, 100);
      else if (restoring) restoring();
    };
    go();
  };
  for (const kind of ['wheel', 'keydown', 'pointerdown', 'touchstart']) {
    addEventListener(kind, () => { readerMoved = true; if (restoring) restoring(); }, { passive: true, capture: true });
  }
  addEventListener('scroll', () => {
    if (restoring) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveScroll, 400);
  }, { passive: true });
  addEventListener('pagehide', () => saveScroll(true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveScroll(true); });
  fetch(scrollUrl)
    .then((response) => (response.ok ? response.json() : null))
    .then((answer) => {
      const y = answer && Number.isFinite(answer.y) ? Math.max(0, answer.y) : 0;
      if (savedY === null) savedY = y;
      if (y <= 0 || readerMoved) return;
      const start = () => { if (!readerMoved) scrollBack(y); };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
      else start();
    })
    .catch(() => {});
})();
true;`;

/** The most pictures one tap hands the viewer. */
const IMAGES_MAX = 200;

/** What a box's microphone asks (`pageDictation.ts`): start or stop, cancel, or Restore after a cancel. */
export type PageDictateAction = 'toggle' | 'cancel' | 'restore';

export type PageMessage =
  | { type: 'liveVideo'; action: 'browser' | 'player'; url: string; id: number }
  /** The reader tapped picture `index` of `images` (image values the chat's viewer reads). */
  | { type: 'images'; images: ChatImage[]; index: number }
  /** The page as it stands was painted ({@link PAINTED_SCRIPT}). */
  | { type: 'painted' }
  /** A waiting preloaded page finished laying out or hit an HTTP error ({@link PAGE_LAID_OUT_SCRIPT}). */
  | { type: 'laidOut'; status: 'ready' | 'failed' }
  /** A waiting preloaded page tried to submit or mutate before the reader reached it. */
  | { type: 'waitingBlocked' }
  /** The page asked to close (`window.close()`). */
  | { type: 'close' }
  /** The page handed over its answers (`__ghostexHostSubmit`): `body` is what it would post to `/answers`. */
  | {
      type: 'submit';
      path: string;
      body: string;
      title: string;
      /** What it had not saved on its computer yet, and the time of its last edit. */
      draft: Record<string, unknown> | null;
      editedAt: number | null;
    }
  /** The page handed over a request for a change (`__ghostexHostChange`): `body` is what it would post to `/request-changes`. */
  | { type: 'change'; path: string; body: string; title: string; changeId: string; note: string }
  /**
   * "Ask for changes" was pressed (`toggle`: with the page's own button, which also closes the box), or the reader's
   * answers changed since; `answers` is what goes along with the request.
   */
  | { type: 'askChanges' | 'askChangesAnswers'; path: string; title: string; toggle: boolean; answers: unknown }
  /** Whether the page has Ask for changes beside its Submit (`askMenuScript`, PageSheet.tsx). */
  | { type: 'askPlace'; inBar: boolean }
  /** The page started sending its answers (`body` is what it posts to `/answers`). */
  | { type: 'sending'; body: string }
  /** gxserver refused the answers (anything but stored, already stored, or a 5xx). */
  | { type: 'sendEnded' }
  /** What the page had not saved yet ({@link PENDING_DRAFT_SCRIPT}), `null` when nothing. */
  | { type: 'draft'; draft: Record<string, unknown> | null; editedAt: number | null }
  /** A box's microphone was pressed, Escape cancelled it, or Restore was pressed (`pageDictation.ts`). */
  | { type: 'dictate'; action: PageDictateAction }
  /** A softened JPEG of the active theme artwork generated once in the WebView (`pageArtBackdrop.ts`). */
  | ({ type: 'blurredArt' } & BlurredArtwork)
  /** The page's theme and whether the reader may switch it (the ⋯ menu's theme row). */
  | { type: 'theme'; theme: 'dark' | 'light'; switchable: boolean };

/**
 * Asks the page for its draft that has not reached gxserver yet (`ghostex.__pending()`,
 * server/src/visual_pages/theme.rs) and the time of its last edit (`__pendingAt()`), when the sheet
 * closes, the page moves to a new phone port or the app goes to the background, so nothing typed
 * during a dropped link goes with the WebView (pageDrafts.ts keeps it). A page from an older gxserver
 * has no such calls and answers `null`.
 */
export const PENDING_DRAFT_SCRIPT = `(() => {
  let draft = null;
  let editedAt = null;
  try { draft = window.ghostex && typeof ghostex.__pending === 'function' ? ghostex.__pending() : null; } catch (_) {}
  try { editedAt = draft && typeof ghostex.__pendingAt === 'function' ? ghostex.__pendingAt() : null; } catch (_) {}
  try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'draft', draft, editedAt })); } catch (_) {}
})();
true;`;

/**
 * Refresh's reload. The page dropped the `gx-floating=1` the sheet opened it with from its address
 * (the page bootstrap in server/src/visual_pages/theme.rs), so a plain reload left a page that no
 * longer closes the sheet once its answers are sent: the mark is put back first, after the page saved
 * its draft, as the desktop's window reloads (apps/desktop/src/app/window/visual_page_modal/source.rs).
 */
export const RELOAD_SCRIPT = `(() => {
  try { if (window.ghostex && typeof ghostex.__flush === 'function') ghostex.__flush(); } catch (_) {}
  try {
    if (document.documentElement.hasAttribute('data-gx-floating')) {
      history.replaceState(history.state, '', location.pathname + location.search + '#gx-floating=1');
    }
  } catch (_) {}
  location.reload();
})();
true;`;

/**
 * {@link RELOAD_SCRIPT} while the page still shows itself `answered` or not: one that has followed by
 * itself stays, and one sent again from here says what came of it ("Nothing changed").
 */
export const reloadShowingScript = (answered: boolean): string =>
  `if (!!(window.ghostex && ghostex.answered) === ${answered}) { ${RELOAD_SCRIPT} }
true;`;

/**
 * Sends again the answers a page was still sending when it reloaded (the link dropped and the page
 * moved to a new phone port, or Refresh): `body` is what the page posted to `/answers`. Answers the
 * first try already stored come back as already sent (409), which a page in the sheet counts as
 * sent, so either way the page closes the sheet once gxserver has them. A page from an older
 * gxserver without `ghostex.submit` is left as it is.
 *
 * CDXC:SessionStatus 2026-11-26 DECISION:
 * User: "I wanted it to be gone as soon as I answer", on the phone and the computer. A Send the
 * link dropped in the middle of is not forgotten when the sheet reloads: the sheet sends it again
 * and closes once it is confirmed, without the reader pressing Send twice.
 */
export function resendScript(body: string): string {
  return `(() => {
  try {
    const answers = JSON.parse(${JSON.stringify(body)}).answers;
    if (window.ghostex && typeof ghostex.submit === 'function') ghostex.submit(answers).catch(() => {});
  } catch (_) {}
})();
true;`;
}

/**
 * What the page hears of the app's "Ask for changes" box: whether it is open, that its request went, or that the
 * page shows its own (`ChangeBoxState` in apps/desktop/src/app/page_change_box.rs in the Ghostex repo).
 */
export function changeBoxScript(state: 'open' | 'cancelled' | 'asked' | 'unavailable'): string {
  return `window.__ghostexKit&&window.__ghostexKit.changeBox&&window.__ghostexKit.changeBox('${state}');true;`;
}

/** Sets the page's theme from the sheet's ⋯ menu (`window.__ghostexTheme`, server/src/visual_pages/kit.rs). */
export function setThemeScript(theme: 'dark' | 'light'): string {
  return `(() => {
  try { if (window.__ghostexTheme) window.__ghostexTheme.set(${JSON.stringify(theme)}); } catch (_) {}
})();
true;`;
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** One message from the page's script; anything else the page sends is ignored. */
export function readPageMessage(payload: string): PageMessage | null {
  let message: Record<string, unknown> | null;
  try {
    message = record(JSON.parse(payload));
  } catch {
    return null;
  }
  if (message === null) return null;
  if (message.type === 'liveVideo') {
    const { action, url, id } = message;
    if (
      (action !== 'browser' && action !== 'player') ||
      typeof url !== 'string' ||
      typeof id !== 'number' ||
      !Number.isSafeInteger(id) ||
      id < 1
    )
      return null;
    return { type: 'liveVideo', action, url, id };
  }
  if (message.type === 'images') {
    const tapped = message.index;
    if (typeof tapped !== 'number' || !Number.isInteger(tapped) || !Array.isArray(message.images)) return null;
    const images: ChatImage[] = [];
    let index: number | null = null;
    message.images.forEach((entry, at) => {
      const image = record(entry);
      const src = typeof image?.src === 'string' ? image.src : '';
      const transport = src.startsWith('data:image/') ? 'data' : src.startsWith('https://') ? 'url' : null;
      if (transport === null || images.length >= IMAGES_MAX) return;
      if (at === tapped) index = images.length;
      images.push({ transport, url: src, fileName: typeof image?.name === 'string' ? image.name : 'image' });
    });
    return index === null ? null : { type: 'images', images, index };
  }
  if (message.type === 'draft') {
    const editedAt =
      typeof message.editedAt === 'number' && Number.isFinite(message.editedAt) ? message.editedAt : null;
    return { type: 'draft', draft: record(message.draft), editedAt };
  }
  if (message.type === 'sending') return typeof message.body === 'string' ? { type: 'sending', body: message.body } : null;
  if (message.type === 'sendEnded') return { type: 'sendEnded' };
  if (message.type === 'submit') {
    if (typeof message.path !== 'string' || typeof message.body !== 'string') return null;
    return {
      type: 'submit',
      path: message.path,
      body: message.body,
      title: typeof message.title === 'string' ? message.title : '',
      draft: record(message.draft),
      editedAt: typeof message.editedAt === 'number' && Number.isFinite(message.editedAt) ? message.editedAt : null,
    };
  }
  if (message.type === 'change') {
    if (typeof message.path !== 'string' || typeof message.body !== 'string') return null;
    if (typeof message.changeId !== 'string' || message.changeId.length === 0) return null;
    return {
      type: 'change',
      path: message.path,
      body: message.body,
      title: typeof message.title === 'string' ? message.title : '',
      changeId: message.changeId,
      note: typeof message.note === 'string' ? message.note : '',
    };
  }
  if (message.type === 'askChanges' || message.type === 'askChangesAnswers') {
    if (typeof message.path !== 'string') return null;
    return {
      type: message.type,
      path: message.path,
      title: typeof message.title === 'string' ? message.title : '',
      toggle: message.toggle === true,
      answers: message.answers,
    };
  }
  if (message.type === 'askPlace') return { type: 'askPlace', inBar: message.inBar === true };
  if (message.type === 'dictate') {
    return message.action === 'toggle' || message.action === 'cancel' || message.action === 'restore'
      ? { type: 'dictate', action: message.action }
      : null;
  }
  if (message.type === 'blurredArt') {
    const { artId, sha256, dataUri, width, height } = message;
    if (
      typeof artId !== 'string' ||
      typeof sha256 !== 'string' ||
      typeof dataUri !== 'string' ||
      !dataUri.startsWith('data:image/jpeg;base64,') ||
      dataUri.length > MAX_BLURRED_DATA_URI_CHARS ||
      typeof width !== 'number' ||
      !Number.isInteger(width) ||
      width < 1 ||
      width > 640 ||
      typeof height !== 'number' ||
      !Number.isInteger(height) ||
      height < 1 ||
      height > 640
    ) {
      return null;
    }
    return { type: 'blurredArt', artId, sha256, dataUri, width, height };
  }
  if (message.type === 'theme') {
    return {
      type: 'theme',
      theme: message.theme === 'light' ? 'light' : 'dark',
      switchable: message.switchable === true,
    };
  }
  if (message.type === 'painted') return { type: 'painted' };
  if (message.type === 'laidOut') {
    return message.status === 'ready' || message.status === 'failed'
      ? { type: 'laidOut', status: message.status }
      : null;
  }
  if (message.type === 'waitingBlocked') return { type: 'waitingBlocked' };
  return message.type === 'close' ? { type: 'close' } : null;
}

/**
 * Installed before content loads so a preloaded or parked page stays silent, still, and inert while
 * `window.__gxWaiting` is true: blocks audio/video playback, Web Audio, speech synthesis, CSS/Web
 * Animations, requestAnimationFrame loops, dialogs/popups, and mutation network calls (/answers,
 * /request-changes, /draft, /scroll, beacons). `setWaitingScript(false)` wakes everything cleanly
 * and refreshes cross-device drafts (`ghostex.__refresh()`) the frame the reader reaches the page.
 */
export function pageSleepGuardScript(initialWaiting: boolean): string {
  const initial = initialWaiting ? 'true' : 'false';
  return `(() => {
  if (window.top !== window || window.__gxSleepGuardInstalled) return;
  Object.defineProperty(window, '__gxSleepGuardInstalled', { value: true });
  window.__gxWaiting = ${initial};
  const CSS =
    'html[data-gx-sleeping],html[data-gx-sleeping] *,html[data-gx-sleeping] *::before,html[data-gx-sleeping] *::after{' +
    'animation-play-state:paused!important;transition-duration:0s!important;scroll-behavior:auto!important}';
  const ensureStyle = () => {
    const root = document.documentElement;
    if (!root) return false;
    if (window.__gxWaiting) root.setAttribute('data-gx-sleeping', '');
    else root.removeAttribute('data-gx-sleeping');
    if (!document.getElementById('__gx-sleep-style')) {
      const style = document.createElement('style');
      style.id = '__gx-sleep-style';
      style.textContent = CSS;
      (document.head || root).appendChild(style);
    }
    return true;
  };
  if (!ensureStyle()) {
    try {
      new MutationObserver((_, observer) => {
        if (ensureStyle()) observer.disconnect();
      }).observe(document, { childList: true });
    } catch (_) {}
  }
  try {
    const proto = Document.prototype;
    const hiddenDesc = Object.getOwnPropertyDescriptor(proto, 'hidden');
    const visDesc = Object.getOwnPropertyDescriptor(proto, 'visibilityState');
    if (hiddenDesc && hiddenDesc.get) {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get() { return window.__gxWaiting ? true : hiddenDesc.get.call(this); },
      });
    }
    if (visDesc && visDesc.get) {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return window.__gxWaiting ? 'hidden' : visDesc.get.call(this); },
      });
    }
  } catch (_) {}
  const post = (msg) => {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); } catch (_) {}
  };
  const origPlay = typeof HTMLMediaElement === 'function' ? HTMLMediaElement.prototype.play : null;
  const parkMedia = (el, shouldResume) => {
    if (!(el instanceof HTMLMediaElement)) return;
    if (el.dataset.gxWasMuted === undefined) el.dataset.gxWasMuted = el.muted ? '1' : '0';
    el.muted = true;
    try { el.pause(); } catch (_) {}
    if (shouldResume || el.autoplay) el.dataset.gxRests = '1';
  };
  if (origPlay) {
    HTMLMediaElement.prototype.play = function () {
      if (window.__gxWaiting) {
        parkMedia(this, true);
        return Promise.resolve();
      }
      return origPlay.apply(this, arguments);
    };
  }
  const onMediaEvent = (event) => {
    if (!window.__gxWaiting) return;
    const target = event.target;
    if (target instanceof HTMLMediaElement) {
      parkMedia(target, true);
      try { if (target.currentTime > 0 && target.autoplay) target.currentTime = 0; } catch (_) {}
    }
  };
  document.addEventListener('play', onMediaEvent, true);
  document.addEventListener('playing', onMediaEvent, true);
  const audioContexts = new Set();
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Orig = window[name];
    if (typeof Orig !== 'function') continue;
    const Wrapped = function (...args) {
      const ctx = new Orig(...args);
      audioContexts.add(ctx);
      if (window.__gxWaiting) {
        try { ctx.suspend().catch(() => {}); } catch (_) {}
      }
      return ctx;
    };
    Wrapped.prototype = Orig.prototype;
    try { Object.setPrototypeOf(Wrapped, Orig); } catch (_) {}
    try { window[name] = Wrapped; } catch (_) {}
    const origResume = Orig.prototype && Orig.prototype.resume;
    if (typeof origResume === 'function') {
      Orig.prototype.resume = function () {
        if (window.__gxWaiting) {
          this.__gxWantsResume = true;
          return Promise.resolve();
        }
        return origResume.apply(this, arguments);
      };
    }
  }
  try {
    if (window.speechSynthesis && typeof window.speechSynthesis.speak === 'function') {
      const origSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis);
      window.speechSynthesis.speak = function (u) {
        if (window.__gxWaiting) return;
        return origSpeak(u);
      };
    }
  } catch (_) {}
  const origFocus = typeof HTMLElement === 'function' ? HTMLElement.prototype.focus : null;
  if (origFocus) {
    HTMLElement.prototype.focus = function () {
      if (window.__gxWaiting) return;
      return origFocus.apply(this, arguments);
    };
  }
  document.addEventListener(
    'focusin',
    (event) => {
      if (!window.__gxWaiting) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        try { target.blur(); } catch (_) {}
      }
    },
    true,
  );
  for (const [fn, ret] of [['alert', undefined], ['confirm', false], ['prompt', null], ['open', null], ['print', undefined]]) {
    const orig = window[fn];
    if (typeof orig !== 'function') continue;
    window[fn] = function (...args) {
      if (window.__gxWaiting) return ret;
      return orig.apply(this, args);
    };
  }
  const origRaf = window.requestAnimationFrame.bind(window);
  const origCancelRaf = window.cancelAnimationFrame.bind(window);
  let nextFakeId = 1;
  const queuedRafs = new Map();
  window.requestAnimationFrame = (cb) => {
    if (!window.__gxWaiting) return origRaf(cb);
    const id = -(nextFakeId++);
    queuedRafs.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    if (id < 0) {
      queuedRafs.delete(id);
      return;
    }
    origCancelRaf(id);
  };
  const urlOf = (input) =>
    typeof input === 'string'
      ? input
      : input && typeof input.href === 'string'
        ? input.href
        : input && typeof input.url === 'string'
          ? input.url
          : String(input || '');
  const isSubmitPath = (raw) => /\\/visual\\/[0-9a-f]{32}\\/(?:answers|request-changes)(?:$|[?#])/i.test(String(raw || ''));
  const isMutationPath = (raw) => /\\/visual\\/[0-9a-f]{32}\\/(?:answers|request-changes|draft|scroll|image|notice)(?:$|[?#])/i.test(String(raw || ''));
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (window.__gxWaiting) {
        const rawUrl = urlOf(input);
        const method = String((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
        if (method !== 'GET' && method !== 'HEAD' && isMutationPath(rawUrl)) {
          if (isSubmitPath(rawUrl)) post({ type: 'waitingBlocked' });
          return Promise.reject(new Error('Page is waiting'));
        }
      }
      return origFetch(input, init);
    };
  }
  if (typeof XMLHttpRequest === 'function') {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__gxMethod = String(method || 'GET').toUpperCase();
      this.__gxUrl = urlOf(url);
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      if (window.__gxWaiting && this.__gxMethod !== 'GET' && this.__gxMethod !== 'HEAD' && isMutationPath(this.__gxUrl)) {
        if (isSubmitPath(this.__gxUrl)) post({ type: 'waitingBlocked' });
        try { this.abort(); } catch (_) {}
        return;
      }
      return origSend.apply(this, arguments);
    };
  }
  if (navigator && typeof navigator.sendBeacon === 'function') {
    const origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => {
      if (window.__gxWaiting) {
        if (isSubmitPath(urlOf(url))) post({ type: 'waitingBlocked' });
        return false;
      }
      return origBeacon(url, data);
    };
  }
  const pausedAnims = new Set();
  const parkExisting = () => {
    if (!window.__gxWaiting) return;
    ensureStyle();
    if (document.activeElement instanceof HTMLElement) {
      try { document.activeElement.blur(); } catch (_) {}
    }
    document.querySelectorAll('audio,video').forEach((el) => {
      if (!el.paused) parkMedia(el, true);
      else if (el.autoplay) parkMedia(el, false);
    });
    audioContexts.forEach((ctx) => {
      try {
        if (ctx.state === 'running') {
          ctx.__gxWantsResume = true;
          ctx.suspend().catch(() => {});
        }
      } catch (_) {}
    });
    try {
      if (window.speechSynthesis) {
        if (typeof window.speechSynthesis.cancel === 'function') window.speechSynthesis.cancel();
        if (typeof window.speechSynthesis.pause === 'function') window.speechSynthesis.pause();
      }
    } catch (_) {}
    try {
      if (typeof document.getAnimations === 'function') {
        document.getAnimations().forEach((anim) => {
          if (anim.playState === 'running') {
            anim.pause();
            pausedAnims.add(anim);
          }
        });
      }
    } catch (_) {}
  };
  if (window.__gxWaiting) {
    parkExisting();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', parkExisting, { once: true });
    window.addEventListener('load', parkExisting, { once: true });
  }
  window.__gxSetWaiting = (waiting) => {
    const next = !!waiting;
    const was = !!window.__gxWaiting;
    window.__gxWaiting = next;
    ensureStyle();
    if (next) {
      if (document.activeElement instanceof HTMLElement) {
        try { document.activeElement.blur(); } catch (_) {}
      }
      parkExisting();
      if (!was) {
        try { document.dispatchEvent(new Event('visibilitychange')); } catch (_) {}
      }
    } else {
      try {
        const live = typeof document.getAnimations === 'function' ? new Set(document.getAnimations()) : null;
        pausedAnims.forEach((anim) => {
          if (!live || live.has(anim)) {
            try { anim.play(); } catch (_) {}
          }
        });
        pausedAnims.clear();
      } catch (_) {}
      document.querySelectorAll('audio,video').forEach((el) => {
        if (el.dataset.gxWasMuted !== undefined) {
          el.muted = el.dataset.gxWasMuted === '1';
          delete el.dataset.gxWasMuted;
        }
        if (el.dataset.gxRests !== undefined) {
          delete el.dataset.gxRests;
          try { el.play().catch(() => {}); } catch (_) {}
        }
      });
      audioContexts.forEach((ctx) => {
        if (ctx.__gxWantsResume) {
          delete ctx.__gxWantsResume;
          try { ctx.resume().catch(() => {}); } catch (_) {}
        }
      });
      const pending = Array.from(queuedRafs.values());
      queuedRafs.clear();
      for (const cb of pending) origRaf(cb);
      if (was) {
        try {
          if (window.ghostex && typeof ghostex.__refresh === 'function') ghostex.__refresh();
        } catch (_) {}
        try { document.dispatchEvent(new Event('visibilitychange')); } catch (_) {}
      }
    }
  };
})();
true;`;
}

/** Puts a live page to rest (`true`) or wakes it (`false`) in place without reloading. */
export function setWaitingScript(waiting: boolean): string {
  return `window.__gxSetWaiting&&window.__gxSetWaiting(${waiting ? 'true' : 'false'});true;`;
}

/**
 * Answers once a waiting preloaded page is laid out with its fonts, images, and blurred backdrop
 * decoded (capped at 1.2s), or `failed` on HTTP >= 400. Does not depend on `requestAnimationFrame`
 * so it finishes reliably even while hidden and paused. Twin of desktop `PAGE_LAID_OUT_SCRIPT`.
 */
export const PAGE_LAID_OUT_SCRIPT = `(async () => {
  if (location.protocol === 'about:' || window.__gxLaidOutStarted) return;
  window.__gxLaidOutStarted = true;
  const post = (status) => { try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'laidOut', status })); } catch (_) {} };
  try {
    const nav = performance.getEntriesByType('navigation')[0];
    if (nav && typeof nav.responseStatus === 'number' && nav.responseStatus >= 400) {
      post('failed');
      return;
    }
  } catch (_) {}
  const late = new Promise((done) => setTimeout(done, 1200));
  const loaded = (async () => {
    if (document.readyState !== 'complete') await new Promise((done) => addEventListener('load', done, { once: true }));
    if (document.fonts && document.fonts.ready) await document.fonts.ready.catch(() => {});
    await Promise.all(
      Array.from(document.images, (img) =>
        img.complete
          ? img.decode().catch(() => {})
          : new Promise((done) => {
              img.addEventListener('load', () => img.decode().catch(() => {}).finally(done), { once: true });
              img.addEventListener('error', done, { once: true });
            }),
      ),
    );
    const art = /url\\("(.+)"\\)/.exec(document.documentElement.style.getPropertyValue('--gx-glass-picture'));
    if (art) {
      const picture = new Image();
      picture.src = art[1];
      await picture.decode().catch(() => {});
    }
  })();
  await Promise.race([loaded, late]);
  post('ready');
})();
true;`;

/**
 * Answers once the loaded page is painted. A load ends before that (Android even says so as it starts), and each changed
 * frame is drawn only after the one before it was painted whole, hence the speck that changes a few times.
 * A web view paints only what is on screen: a page loaded out of sight has nothing drawn yet.
 */
export const PAINTED_SCRIPT = `(() => {
  if (location.protocol === 'about:') return;
  const paint = () => {
    const speck = document.createElement('i');
    speck.setAttribute('aria-hidden', 'true');
    speck.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none';
    document.documentElement.appendChild(speck);
    let frame = 0;
    const next = () => {
      speck.style.background = frame % 2 ? 'rgba(0,0,0,.01)' : 'rgba(0,0,0,.02)';
      if (++frame === 4) speck.remove();
      if (frame < 7) return requestAnimationFrame(next);
      try { window.ReactNativeWebView.postMessage('{"type":"painted"}'); } catch (_) {}
    };
    // The artwork behind the page is decoded apart from the page's own drawing.
    const art = /url\\("(.+)"\\)/.exec(document.documentElement.style.getPropertyValue('--gx-glass-picture'));
    const start = () => requestAnimationFrame(next);
    if (!art) return start();
    const picture = new Image();
    picture.src = art[1];
    picture.decode().then(start, start);
  };
  if (document.readyState === 'complete') paint();
  else addEventListener('load', paint, { once: true });
})();
true;`;

/** The page's id when `path` is a page gxserver serves (`/visual/<32 hex>`). */
export function pageIdOfPath(path: string): string | null {
  const match = /^\/visual\/([0-9a-fA-F]{32})(?=[/?#]|$)/u.exec(path);
  return match?.[1]?.toLowerCase() ?? null;
}
