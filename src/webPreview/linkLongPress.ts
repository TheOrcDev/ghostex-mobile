/**
 * Touch and hold a link in a web page on the phone (a Live page, a site, a dev server) for its menu:
 * Open link in default browser and Copy link.
 *
 * CDXC:Browser 2026-12-12 DECISION:
 * User: "make sure we have ability to open externally everywhere for all links with the right click this is important". The desktop's page menu has "Open link in default browser" (cef/shell/browser_handlers.rs); the phone has no right click and its WebViews turn the system link preview off, so a held link opens this menu instead. The page script only reports which link was held; the phone builds the rows itself, and a link to the computer's own localhost (which the phone's browser cannot reach) offers Copy link only. JavaScript only, so it ships over the air.
 */

/** The message type the page script posts (`window.ReactNativeWebView.postMessage`). */
const LINK_HELD = 'ghostex-link-held';

/** How long a finger stays on a link before its menu opens, as the system link menus do. */
const HOLD_MS = 500;

/**
 * Runs in every page the screen shows. A finger held on a link without moving opens the menu and
 * swallows the tap that would follow, so the link does not also open.
 */
export const LINK_LONG_PRESS_SCRIPT = `(function () {
  try {
    if (window.__ghostexLinkHold) return;
    window.__ghostexLinkHold = true;
    var timer = null, start = null, fired = false;
    var cancel = function () { if (timer !== null) { clearTimeout(timer); timer = null; } };
    var linkOf = function (node) {
      while (node && node.nodeType === 1) {
        if (node.tagName === 'A' && node.href) return node.href;
        node = node.parentNode;
      }
      return null;
    };
    document.addEventListener('touchstart', function (event) {
      cancel();
      fired = false;
      if (event.touches.length !== 1) return;
      var href = linkOf(event.target);
      if (href === null || !/^(https?|mailto):/i.test(href)) return;
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      timer = setTimeout(function () {
        timer = null;
        fired = true;
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: '${LINK_HELD}', href: href }));
      }, ${HOLD_MS});
    }, { passive: true, capture: true });
    document.addEventListener('touchmove', function (event) {
      if (timer === null || start === null) return;
      var touch = event.touches[0];
      if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) cancel();
    }, { passive: true, capture: true });
    document.addEventListener('touchend', cancel, { passive: true, capture: true });
    document.addEventListener('touchcancel', cancel, { passive: true, capture: true });
    var swallow = function (event) {
      if (!fired) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'click') fired = false;
    };
    document.addEventListener('click', swallow, true);
    document.addEventListener('contextmenu', swallow, true);
  } catch (error) {
    // A page that forbids DOM access keeps its links as they are.
  }
})();`;

/** The link a page reported held, or `null` for any other message. */
export function heldLinkFromMessage(data: string): string | null {
  try {
    const message: unknown = JSON.parse(data);
    if (typeof message !== 'object' || message === null) return null;
    const { type, href } = message as { type?: unknown; href?: unknown };
    if (type !== LINK_HELD || typeof href !== 'string') return null;
    return /^(https?|mailto):/i.test(href) && href.length <= 4096 ? href : null;
  } catch {
    return null;
  }
}
