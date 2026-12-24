/**
 * An Excalidraw drawing in the file viewer: the computer's own drawing page (`drawing` in server/src/file_links/pages.rs
 * of the main repo, the one the desktop's Open Externally shows, which saves back), opened for looking first.
 *
 * CDXC:Docs 2026-12-24 DECISION:
 * User, picking from the phone looks page: "Look first, pencil to edit". The file's name stands in the header, the whole
 * drawing fits the screen, and Excalidraw's tools appear only after the pencil. Supersedes the drawing half of the
 * 2026-10-16 pick (the Web preview, with its address bar), noted on docs/openComputerFile.ts.
 *
 * CDXC:Docs 2026-12-24 WHY:
 * The phone does it alone, so it works with every computer that serves the page. The page's HTML is fetched here and
 * given this script before its own, because Android runs the WebView's own before-content script too late to be sure of
 * coming first. The script answers the page's two requests on their way: the drawing it reads opens in Excalidraw's view
 * mode, scrolled and zoomed to fit; what it saves keeps the place and zoom the file had, and moving around without a
 * change saves nothing. Excalidraw's own Alt+R (view mode) is the switch, sent to its container, the element it listens
 * on. A page that stops matching this opens with its tools, as before, and the pencil stays away.
 */

/** What the page tells the app: whether its tools are showing. */
export type DrawingMessage = { type: 'ghostexDrawing'; editing: boolean };

export function parseDrawingMessage(data: string): DrawingMessage | null {
  try {
    const value = JSON.parse(data) as Partial<DrawingMessage> | null;
    return value?.type === 'ghostexDrawing' && typeof value.editing === 'boolean'
      ? { type: 'ghostexDrawing', editing: value.editing }
      : null;
  } catch {
    return null;
  }
}

/** Run in the page: shows Excalidraw's tools, or puts them away. */
export function setDrawingEditingScript(editing: boolean): string {
  return `window.ghostexDrawing && window.ghostexDrawing.setEditing(${editing}); true;`;
}

/** The page's HTML with the script above in front of everything it loads. */
export function drawingPageForPhone(html: string): string {
  const head = `<head><script>${DRAWING_SCRIPT}</script><style>${DRAWING_STYLES}</style>`;
  return html.includes('<head>') ? html.replace('<head>', () => head) : `${head}</head>${html}`;
}

/** View mode keeps a bar with Excalidraw's menu at the bottom; the app's header has the file's actions. */
const DRAWING_STYLES = `.excalidraw--view-mode .App-bottom-bar { display: none !important; }`;

const DRAWING_SCRIPT = `(function () {
  var realFetch = window.fetch.bind(window);
  var kept = null, saved = null, edited = false;
  var MARGIN = 24, MAX_ZOOM = 1.5, MIN_ZOOM = 0.1;
  function signature(data) {
    return JSON.stringify([(data.elements || []).map(function (e) { return [e.id, e.version, e.isDeleted]; }), Object.keys(data.files || {}), (data.appState || {}).viewBackgroundColor, (data.appState || {}).theme]);
  }
  function bounds(elements) {
    var box = null;
    elements.forEach(function (e) {
      if (!e || e.isDeleted || typeof e.x !== 'number') return;
      var xs = [e.x, e.x + (e.width || 0)], ys = [e.y, e.y + (e.height || 0)];
      if (Array.isArray(e.points)) e.points.forEach(function (p) { xs.push(e.x + p[0]); ys.push(e.y + p[1]); });
      if (e.angle) {
        var cx = e.x + (e.width || 0) / 2, cy = e.y + (e.height || 0) / 2;
        var cos = Math.abs(Math.cos(e.angle)), sin = Math.abs(Math.sin(e.angle));
        var hw = ((e.width || 0) * cos + (e.height || 0) * sin) / 2, hh = ((e.width || 0) * sin + (e.height || 0) * cos) / 2;
        xs = [cx - hw, cx + hw]; ys = [cy - hh, cy + hh];
      }
      var left = Math.min.apply(null, xs), right = Math.max.apply(null, xs), top = Math.min.apply(null, ys), bottom = Math.max.apply(null, ys);
      box = box ? [Math.min(box[0], left), Math.min(box[1], top), Math.max(box[2], right), Math.max(box[3], bottom)] : [left, top, right, bottom];
    });
    return box;
  }
  function forLooking(text) {
    var data;
    try { data = text.trim() ? JSON.parse(text) : {}; } catch (error) { return text; }
    if (!data || typeof data !== 'object') return text;
    var state = data.appState && typeof data.appState === 'object' ? data.appState : {};
    kept = { scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom, viewModeEnabled: state.viewModeEnabled };
    var next = Object.assign({}, state, { viewModeEnabled: true });
    var box = bounds(Array.isArray(data.elements) ? data.elements : []);
    if (box) {
      var width = window.innerWidth, height = window.innerHeight;
      var zoom = Math.min(MAX_ZOOM, (width - 2 * MARGIN) / Math.max(1, box[2] - box[0]), (height - 2 * MARGIN) / Math.max(1, box[3] - box[1]));
      zoom = Math.max(MIN_ZOOM, zoom);
      next.zoom = { value: zoom };
      next.scrollX = width / 2 / zoom - (box[0] + box[2]) / 2;
      next.scrollY = height / 2 / zoom - (box[1] + box[3]) / 2;
    }
    data.appState = next;
    return JSON.stringify(data);
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : String((input && input.url) || input);
    var method = String((init && init.method) || 'GET').toUpperCase();
    if (method === 'GET' && /[?&]raw=1(&|$)/.test(url)) {
      return realFetch(input, init).then(function (answer) {
        if (!answer.ok) return answer;
        return answer.text().then(function (text) { return new Response(forLooking(text), { status: 200 }); });
      });
    }
    if (method === 'PUT' && init && typeof init.body === 'string') {
      var data;
      try { data = JSON.parse(init.body); } catch (error) { return realFetch(input, init); }
      var now = signature(data);
      if (!edited) saved = now;
      if (now === saved) return Promise.resolve(new Response('{}', { status: 200 }));
      var state = Object.assign({}, data.appState);
      Object.keys(kept || {}).forEach(function (key) { if (kept[key] === undefined) delete state[key]; else state[key] = kept[key]; });
      data.appState = state;
      return realFetch(input, Object.assign({}, init, { body: JSON.stringify(data, null, 2) })).then(function (answer) {
        if (answer.ok) saved = now;
        return answer;
      });
    }
    return realFetch(input, init);
  };
  function container() { return document.querySelector('.excalidraw-container'); }
  function editing() { var box = container(); return !!box && !box.classList.contains('excalidraw--view-mode'); }
  function tell() { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ghostexDrawing', editing: editing() })); }
  window.ghostexDrawing = {
    setEditing: function (on) {
      var box = container();
      if (!box) return;
      if (on) edited = true;
      if (editing() !== on) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', altKey: true, bubbles: true, cancelable: true }));
      setTimeout(tell, 60);
    }
  };
  var waiting = setInterval(function () {
    if (!document.querySelector('.excalidraw-container canvas')) return;
    clearInterval(waiting);
    setTimeout(tell, 60);
  }, 100);
})();`;
