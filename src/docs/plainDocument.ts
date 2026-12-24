/**
 * The file viewer's pages for files that are not documents: plain text and source code as wrapped
 * monospace, numbered source for the project file browser, and a picture at the screen's width (pinch to
 * zoom, double-tap for its actual size). The text and picture pages are written beside the mirrored file
 * like the Markdown page, so the picture loads by its own relative name.
 */

import { GhostexPalette } from '../theme/palette';
import { isLightBackground, readableSecondaryText, type SidebarAppearance } from '../theme/sidebarAppearance';
import { FILE_VIEWER_CODE_SIZE } from './textSizes';

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/gu, (character) => `&#${character.charCodeAt(0)};`);
}

/** The document viewer's CSS roles, resolved from the same appearance as its native chrome. */
export function documentAppearanceStyles(appearance: SidebarAppearance): string {
  const light = isLightBackground(appearance.background);
  const accent = readableSecondaryText(GhostexPalette.ACCENT, appearance.foreground, [appearance.background, appearance.card]);
  const danger = readableSecondaryText(GhostexPalette.DANGER, appearance.foreground, [appearance.background]);
  return `:root { color-scheme: ${light ? 'light' : 'dark'}; --gx-page: ${appearance.background}; --gx-card: ${appearance.card}; --gx-active: ${appearance.cardActive}; --gx-text: ${appearance.foreground}; --gx-muted: ${appearance.muted}; --gx-border: ${appearance.border}; --gx-accent: ${accent}; --gx-danger: ${danger}; }`;
}

/** Repaints only the generated viewer pages, never an authored HTML file. */
export function documentAppearanceScript(appearance: SidebarAppearance): string {
  return `(function(){var style=document.getElementById('ghostex-document-theme');if(style)style.textContent=${JSON.stringify(documentAppearanceStyles(appearance))};})();true;`;
}

function shell(title: string, styles: string, body: string, appearance: SidebarAppearance): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=8, viewport-fit=cover">
<meta name="color-scheme" content="${isLightBackground(appearance.background) ? 'light' : 'dark'}">
<title>${escapeHtml(title)}</title>
<style id="ghostex-document-theme">${documentAppearanceStyles(appearance)}</style>
<style>${BASE_STYLES}${styles}</style>
</head>
<body>
${body}
</body>
</html>`;
}

/** Text the viewer shows as written, long lines wrapped so the phone never scrolls sideways. */
export function renderTextDocument(text: string, title: string, appearance: SidebarAppearance): string {
  return shell(title, TEXT_STYLES, `<pre class="plain-text">${escapeHtml(text)}</pre>`, appearance);
}

/**
 * Source as the project file browser shows it (the design): monospace with
 * line numbers, lines kept whole and scrolled sideways so indentation stays readable; the numbers are not
 * selected with the text. `line` (1-based) is marked, as the desktop marks a search result it opens
 * (`SOURCE_LINE_SCRIPT` brings it into view).
 */
export function renderSourceDocument(
  text: string,
  title: string,
  appearance: SidebarAppearance,
  line?: number,
): string {
  const lines = text.split(/\r?\n/u);
  // A file's closing newline ends its last line; it opens no line of its own.
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const numbered = lines
    .map((words, index) => {
      const row = `<span class="ln">${index + 1}</span>${escapeHtml(words)}`;
      return index + 1 === line ? `<span id="found-line">${row}</span>` : row;
    })
    .join('\n');
  return shell(title, sourceStyles(String(lines.length).length), `<pre class="source">${numbered}</pre>`, appearance);
}

/** Run by the app in a source page opened at a line: the line in the middle of the screen, from its start. */
export const SOURCE_LINE_SCRIPT = `(function () { var line = document.getElementById('found-line'); if (line) line.scrollIntoView({ block: 'center', inline: 'start' }); })(); true;`;

/**
 * A page holding one picture; `fileName` is its name in the same folder.
 *
 * CDXC:Docs 2026-10-24 DECISION:
 * User: "i can't zoom in here into this png this is very annoying", and "pinch" for the phone too. The picture opens at the screen's width (never past its own size) and scrolls down like a document, pinch zooms (the page allows up to 8x), and a double-tap switches between that and the picture's actual size around the tapped spot, as a double-click does in the desktop's Files.
 * SEE-ALSO: apps/desktop/src/app/native_docs/picture_zoom.rs (the desktop's picture zoom).
 */
export function renderImageDocument(fileName: string, title: string, appearance: SidebarAppearance): string {
  return shell(
    title,
    IMAGE_STYLES,
    `<main class="picture"><img src="${escapeHtml(encodeURIComponent(fileName))}" alt="${escapeHtml(title)}"></main>` +
      `<script>${IMAGE_SCRIPT}</script>`,
    appearance,
  );
}

/**
 * The double-tap: the page's own double-tap zoom is off (`touch-action: manipulation`, pinch still
 * works), so two quick taps near each other switch the picture between fitted and actual size and
 * scroll the tapped spot back under the finger.
 */
const IMAGE_SCRIPT = `(function () {
  var main = document.querySelector('.picture');
  var img = main.querySelector('img');
  var lastTap = 0, lastX = 0, lastY = 0, lastTouch = 0;
  function toggle(x, y) {
    var before = img.getBoundingClientRect();
    if (!before.width || !before.height) return;
    var fx = Math.min(Math.max((x - before.left) / before.width, 0), 1);
    var fy = Math.min(Math.max((y - before.top) / before.height, 0), 1);
    main.classList.toggle('actual');
    var after = img.getBoundingClientRect();
    window.scrollTo(window.scrollX + after.left + fx * after.width - x, window.scrollY + after.top + fy * after.height - y);
  }
  document.addEventListener('touchend', function (event) {
    if (event.touches.length || event.changedTouches.length !== 1) return;
    var touch = event.changedTouches[0];
    var now = Date.now();
    lastTouch = now;
    if (now - lastTap < 300 && Math.hypot(touch.clientX - lastX, touch.clientY - lastY) < 30) {
      event.preventDefault();
      lastTap = 0;
      toggle(touch.clientX, touch.clientY);
      return;
    }
    lastTap = now;
    lastX = touch.clientX;
    lastY = touch.clientY;
  }, { passive: false });
  document.addEventListener('dblclick', function (event) {
    if (Date.now() - lastTouch > 800) toggle(event.clientX, event.clientY);
  });
})();`;

/**
 * A page that plays one video or audio file from `src` (the computer's stream, `mediaStream.ts`).
 * A file the phone cannot decode, or a stream that stopped answering, says so in the page.
 */
export function renderMediaDocument(kind: 'video' | 'audio', src: string, title: string, appearance: SidebarAppearance): string {
  const source = escapeHtml(src);
  const player =
    kind === 'video'
      ? `<video controls playsinline preload="metadata" src="${source}"></video>`
      : `<audio controls preload="metadata" src="${source}"></audio>`;
  return shell(
    title,
    MEDIA_STYLES,
    `<main class="media media-${kind}">${player}<p class="media-name">${escapeHtml(title)}</p>` +
      `<p class="media-error" hidden>This file can't play on the phone. Reload to try again, or open it on the computer.</p></main>` +
      `<script>(function () { var player = document.querySelector('video, audio'); player.addEventListener('error', function () { document.querySelector('.media-error').hidden = false; }); })();</script>`,
    appearance,
  );
}

const BASE_STYLES = `
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--gx-page); color: var(--gx-text); }
`;

const TEXT_STYLES = `
.plain-text {
  box-sizing: border-box;
  margin: 0;
  padding: 16px 14px calc(48px + env(safe-area-inset-bottom));
  font: ${FILE_VIEWER_CODE_SIZE}px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 4;
}
`;

/** The numbered source page's styles; the numbers' column is as wide as the last line's number. */
function sourceStyles(numberDigits: number): string {
  return `
.source {
  box-sizing: border-box;
  width: max-content;
  min-width: 100%;
  margin: 0;
  padding: 12px 14px calc(48px + env(safe-area-inset-bottom));
  font: ${FILE_VIEWER_CODE_SIZE}px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  white-space: pre;
  tab-size: 4;
}
.ln {
  display: inline-block;
  width: ${numberDigits}ch;
  margin-right: 14px;
  text-align: right;
  color: var(--gx-muted);
  -webkit-user-select: none;
  user-select: none;
}
#found-line { background: var(--gx-active); box-shadow: 0 0 0 3px var(--gx-active); border-radius: 2px; }
`;
}

const IMAGE_STYLES = `
.picture {
  box-sizing: border-box;
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.picture { touch-action: manipulation; }
.picture.actual { display: block; }
.picture.actual img { display: block; max-width: none; margin: 0 auto; }
.picture img {
  max-width: 100%;
  height: auto;
  background: repeating-conic-gradient(var(--gx-card) 0% 25%, var(--gx-active) 0% 50%) 50% / 16px 16px;
}
`;

const MEDIA_STYLES = `
.media {
  box-sizing: border-box;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 16px 16px calc(16px + env(safe-area-inset-bottom));
}
.media video { width: 100%; max-height: 80vh; background: #000; border-radius: 8px; }
.media audio { width: 100%; }
.media-name { margin: 0; color: var(--gx-muted); font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; overflow-wrap: anywhere; text-align: center; }
.media-error { margin: 0; color: var(--gx-danger); font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; text-align: center; }
`;
