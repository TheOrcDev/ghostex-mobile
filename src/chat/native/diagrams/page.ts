/**
 * The two pages a chat's diagrams use: the hidden one that draws them, with the Mermaid the Files viewer loads
 * (`MERMAID_MODULE_FOLDER`), and the larger view of one finished drawing, which runs no script at all.
 *
 * CDXC:SessionChat 2026-12-24 WHY: a diagram is text an agent wrote, so Mermaid runs in its strict mode (no HTML or
 * clicks from the text) under a policy that loads nothing but Mermaid itself. Labels are drawn as SVG text, not HTML:
 * a picture with HTML inside cannot be painted on an iPhone.
 */

import { MERMAID_MODULE_FOLDER } from '../../../docs/markdownDocument';
import { newScriptNonce } from '../../../docs/pageRules';

/** The painted copy's limits in pixels: a phone's width and the card's tallest picture, on a 3x screen. */
const PICTURE_WIDTH = 1200;
const PICTURE_HEIGHT = 1440;
const PICTURE_SCALE = 3;

export type DrawerMessage =
  | { type: 'ready' }
  | { type: 'broken'; key: string }
  | { type: 'drawn'; key: string; svg: string; width: number; height: number; picture: string | null };

/** Draws one diagram per `gxDraw({ key, source, light })` and posts a `DrawerMessage` for it. */
export function diagramDrawerPage(): string {
  const nonce = newScriptNonce();
  const policy = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' ${MERMAID_MODULE_FOLDER}`,
    "style-src 'unsafe-inline'",
    'img-src data:',
  ].join('; ');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>#holder { width: 720px; }</style></head>
<body><div id="holder"></div>
<script type="module" nonce="${nonce}">
import mermaid from ${JSON.stringify(`${MERMAID_MODULE_FOLDER}mermaid.esm.min.mjs`)};
const holder = document.getElementById('holder');
const post = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
let theme = '';
let count = 0;
function use(next) {
  if (theme === next) return;
  theme = next;
  mermaid.initialize({
    startOnLoad: false,
    theme,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    htmlLabels: false,
    fontFamily: 'sans-serif',
    flowchart: { htmlLabels: false },
    class: { htmlLabels: false },
  });
}
async function paint(text, width, height) {
  const scale = Math.min(${PICTURE_SCALE}, ${PICTURE_WIDTH} / width, ${PICTURE_HEIGHT} / height);
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
window.gxDraw = async ({ key, source, light }) => {
  try {
    use(light ? 'default' : 'dark');
    await mermaid.parse(source);
    count += 1;
    const { svg } = await mermaid.render('gx-diagram-' + count, source, holder);
    holder.innerHTML = svg;
    const drawing = holder.querySelector('svg');
    const box = drawing.viewBox.baseVal;
    const shown = drawing.getBoundingClientRect();
    const width = box && box.width > 0 ? box.width : shown.width;
    const height = box && box.height > 0 ? box.height : shown.height;
    if (!(width > 0 && height > 0)) throw new Error('empty');
    drawing.setAttribute('width', String(width));
    drawing.setAttribute('height', String(height));
    drawing.style.maxWidth = '';
    const text = new XMLSerializer().serializeToString(drawing);
    let picture = null;
    try { picture = await paint(text, width, height); } catch {}
    post({ type: 'drawn', key, svg: text, width, height, picture });
  } catch {
    post({ type: 'broken', key });
  }
  holder.innerHTML = '';
};
post({ type: 'ready' });
</script></body></html>`;
}

/** One finished drawing, fitted to the screen; the page pinches and pans like any page. */
export function diagramViewPage(svg: string, background: string): string {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=10, user-scalable=yes">
<style>
html, body { margin: 0; height: 100%; background: ${background}; }
body { box-sizing: border-box; padding: 16px; }
body > svg { display: block; width: 100%; height: 100%; max-width: none; }
</style></head><body>${svg}</body></html>`;
}
