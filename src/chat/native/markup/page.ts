/**
 * Mark up's drawing page: one canvas that shows a picture and takes crops, arrows, boxes and text. The buttons around
 * it are the app's (`PictureMarkup.tsx`), which calls `gx.*` here; the page answers with a {@link MarkUpMessage}.
 *
 * CDXC:GhostexCapture 2026-12-24 WHY: the phone has no picture editor of its own (its screenshot editor belongs to the
 * system and opens only on a screenshot just taken), and drawing on pixels natively would need a new app build. A canvas
 * in a WebView goes out over the air. Tools, colours, and mark sizes follow the desktop's Capture editor.
 * SEE-ALSO: apps/desktop/src/app/ghostex_capture/editor/model.rs, apps/desktop/src/app/native_chat/picture_markup.rs
 */

import { newScriptNonce } from '../../../docs/pageRules';

export type MarkUpTool = 'crop' | 'arrow' | 'box' | 'text';

export type MarkUpMessage =
  | { type: 'ready' }
  | { type: 'opened' }
  /** The phone cannot show this picture on a canvas. */
  | { type: 'unreadable' }
  /** How many steps Undo can take back. */
  | { type: 'steps'; count: number }
  /** The Text tool was tapped somewhere: the app brings the keyboard, and the words appear there as they are typed. */
  | { type: 'typing' }
  | { type: 'saved'; mediaType: string; base64: string }
  | { type: 'notSaved' };

/** The longest side the marked picture keeps: a bigger photo is made smaller, as agents read it smaller anyway. */
const LONGEST_SIDE = 3000;

export function markUpPage(background: string): string {
  const nonce = newScriptNonce();
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
html, body { margin: 0; height: 100%; overflow: hidden; background: ${background}; }
canvas { display: block; width: 100vw; height: 100vh; touch-action: none; }
</style></head><body><canvas id="view"></canvas>
<script nonce="${nonce}">
'use strict';
const view = document.getElementById('view');
const post = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
const PAD = 14;      // room around the picture for the crop's corners
const GRAB = 28;     // how near a finger counts as on a corner or an edge
const TEXT_FILL = 'rgba(0,0,0,.72)';
let parts = [];
let picture = null;  // a canvas holding the picture at the size it will be saved in
let jpeg = false;
let tool = 'arrow', color = '#ef4444';
let marks = [], crop = null, past = [];
let gesture = null, pending = null, queued = false;
// While text is typed: how big the picture was before the keyboard came, and how far it is moved up for the text.
let held = null, caret = 0, blink = 0, caretOn = true;

const full = () => ({ x: 0, y: 0, w: picture.width, h: picture.height });
const region = () => (tool === 'crop' || crop === null ? full() : crop);
// Mark sizes follow the picture's longest side, so they read the same on a small and a large one.
const unit = () => Math.max(picture.width, picture.height) / 400;

function placing() {
  const r = region();
  const w = view.clientWidth, h = view.clientHeight;
  if (held !== null && pending !== null && r.h * held.scale > h - PAD * 2) {
    // The keyboard takes half the screen: the picture keeps its size, so the text stays readable, and moves instead.
    const high = r.h * held.scale, near = 44;
    const mark = (pending.at.y - r.y) * held.scale;
    held.y = clamp(held.y, h - PAD - high, PAD);
    held.y = Math.min(held.y, h - near - mark);
    held.y = Math.max(held.y, near - mark);
    held.y = clamp(held.y, h - PAD - high, PAD);
    return { r, scale: held.scale, x: (w - r.w * held.scale) / 2, y: held.y };
  }
  const scale = Math.max(0.001, Math.min((w - PAD * 2) / r.w, (h - PAD * 2) / r.h, 3));
  return { r, scale, x: (w - r.w * scale) / 2, y: (h - r.h * scale) / 2 };
}
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
function pointOf(event, inside) {
  const at = placing();
  const x = (event.clientX - at.x) / at.scale + at.r.x;
  const y = (event.clientY - at.y) / at.scale + at.r.y;
  return inside
    ? { x: clamp(x, at.r.x, at.r.x + at.r.w), y: clamp(y, at.r.y, at.r.y + at.r.h) }
    : { x, y };
}

function drawArrow(c, mark) {
  const u = unit();
  const angle = Math.atan2(mark.to.y - mark.from.y, mark.to.x - mark.from.x);
  const length = Math.hypot(mark.to.x - mark.from.x, mark.to.y - mark.from.y);
  const head = Math.min(9 * u, length);
  const neck = { x: mark.to.x - Math.cos(angle) * head * 0.8, y: mark.to.y - Math.sin(angle) * head * 0.8 };
  c.beginPath();
  c.moveTo(mark.from.x, mark.from.y);
  c.lineTo(neck.x, neck.y);
  c.stroke();
  c.beginPath();
  c.moveTo(mark.to.x, mark.to.y);
  for (const side of [-1, 1])
    c.lineTo(mark.to.x - Math.cos(angle + side * 0.46) * head, mark.to.y - Math.sin(angle + side * 0.46) * head);
  c.closePath();
  c.fill();
}
function drawText(c, mark) {
  const u = unit();
  const size = 9 * u, line = size * 1.25, pad = 2.5 * u;
  c.font = '600 ' + size + 'px sans-serif';
  c.textBaseline = 'middle';
  const lines = mark.text.split('\\n');
  const w = Math.max(...lines.map((text) => c.measureText(text).width)) + pad * 2;
  const h = lines.length * line + pad * 2;
  // Kept inside the picture: a word put near the edge moves in rather than losing its end.
  const r = crop === null ? full() : crop;
  const x = Math.max(r.x, Math.min(mark.at.x, r.x + r.w - w));
  const y = Math.max(r.y, Math.min(mark.at.y - h / 2, r.y + r.h - h));
  c.fillStyle = TEXT_FILL;
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, 2 * u);
  else c.rect(x, y, w, h);
  c.fill();
  c.fillStyle = mark.color;
  lines.forEach((text, index) => c.fillText(text, x + pad, y + pad + line * (index + 0.5)));
  if (mark !== pending || !caretOn) return;
  c.fillStyle = '#ffffff';
  c.fillRect(x + pad + c.measureText(mark.text.slice(0, caret)).width, y + pad, Math.max(0.5 * u, 1.5 / placing().scale), line);
}
function drawMarks(c) {
  const u = unit();
  for (const mark of pending === null ? marks : [...marks, pending]) {
    c.strokeStyle = c.fillStyle = mark.color;
    c.lineWidth = 1.6 * u;
    c.lineCap = c.lineJoin = 'round';
    if (mark.kind === 'arrow') drawArrow(c, mark);
    else if (mark.kind === 'box') c.strokeRect(mark.x, mark.y, mark.w, mark.h);
    else if (mark.text.length > 0 || mark === pending) drawText(c, mark);
  }
}
function drawCrop(c, at) {
  const r = crop === null ? full() : crop;
  const x = at.x + r.x * at.scale, y = at.y + r.y * at.scale, w = r.w * at.scale, h = r.h * at.scale;
  c.fillStyle = 'rgba(0,0,0,.6)';
  c.beginPath();
  c.rect(at.x, at.y, at.r.w * at.scale, at.r.h * at.scale);
  c.rect(x, y, w, h);
  c.fill('evenodd');
  c.strokeStyle = '#ffffff';
  c.lineWidth = 1;
  c.strokeRect(x, y, w, h);
  c.lineWidth = 4;
  c.lineCap = 'round';
  const arm = Math.min(20, w / 3, h / 3);
  for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    c.beginPath();
    c.moveTo(cx + sx * arm, cy);
    c.lineTo(cx, cy);
    c.lineTo(cx, cy + sy * arm);
    c.stroke();
  }
}
function draw() {
  queued = false;
  if (picture === null) return;
  const ratio = window.devicePixelRatio || 1;
  const w = Math.round(view.clientWidth * ratio), h = Math.round(view.clientHeight * ratio);
  if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
  const c = view.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, view.clientWidth, view.clientHeight);
  const at = placing();
  c.save();
  c.beginPath();
  c.rect(at.x, at.y, at.r.w * at.scale, at.r.h * at.scale);
  c.clip();
  c.translate(at.x, at.y);
  c.scale(at.scale, at.scale);
  c.translate(-at.r.x, -at.r.y);
  c.drawImage(picture, 0, 0);
  drawMarks(c);
  c.restore();
  if (tool === 'crop') drawCrop(c, at);
}
function redraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(draw);
}
function startTyping() {
  const at = placing();
  held = { scale: at.scale, y: at.y };
  caret = 0;
  caretOn = true;
  blink = setInterval(() => { caretOn = !caretOn; redraw(); }, 530);
}
function stopTyping() {
  clearInterval(blink);
  held = null;
  pending = null;
}
function step() {
  past.push({ marks: [...marks], crop });
  post({ type: 'steps', count: past.length });
}

function cropGrab(event) {
  const at = placing();
  const r = crop === null ? full() : crop;
  const x = at.x + r.x * at.scale, y = at.y + r.y * at.scale, w = r.w * at.scale, h = r.h * at.scale;
  const nearX = event.clientX > x - GRAB && event.clientX < x + w + GRAB;
  const nearY = event.clientY > y - GRAB && event.clientY < y + h + GRAB;
  if (!nearX || !nearY) return null;
  const from = { left: Math.abs(event.clientX - x), right: Math.abs(event.clientX - x - w), top: Math.abs(event.clientY - y), bottom: Math.abs(event.clientY - y - h) };
  const side = {
    x: Math.min(from.left, from.right) > GRAB ? 0 : from.left <= from.right ? -1 : 1,
    y: Math.min(from.top, from.bottom) > GRAB ? 0 : from.top <= from.bottom ? -1 : 1,
  };
  return { kind: 'crop', side, start: { ...r }, from: pointOf(event, false), before: crop, moved: false };
}
function cropMove(event) {
  const p = pointOf(event, false);
  const dx = p.x - gesture.from.x, dy = p.y - gesture.from.y;
  const s = gesture.start, side = gesture.side;
  const least = Math.min(48 / placing().scale, picture.width, picture.height);
  let left = s.x, top = s.y, right = s.x + s.w, bottom = s.y + s.h;
  if (side.x === 0 && side.y === 0) {
    left = clamp(s.x + dx, 0, picture.width - s.w);
    top = clamp(s.y + dy, 0, picture.height - s.h);
    right = left + s.w;
    bottom = top + s.h;
  }
  if (side.x < 0) left = clamp(s.x + dx, 0, right - least);
  if (side.x > 0) right = clamp(right + dx, left + least, picture.width);
  if (side.y < 0) top = clamp(s.y + dy, 0, bottom - least);
  if (side.y > 0) bottom = clamp(bottom + dy, top + least, picture.height);
  if (!gesture.moved) {
    gesture.moved = true;
    step();
  }
  crop = { x: Math.round(left), y: Math.round(top), w: Math.round(right - left), h: Math.round(bottom - top) };
}

view.addEventListener('pointerdown', (event) => {
  if (picture === null || gesture !== null || !event.isPrimary) return;
  event.preventDefault();
  view.setPointerCapture(event.pointerId);
  if (tool === 'crop') {
    gesture = cropGrab(event);
    return;
  }
  const from = pointOf(event, true);
  if (tool === 'text') {
    if (held === null) startTyping();
    pending = { kind: 'text', at: from, text: pending !== null && pending.kind === 'text' ? pending.text : '', color };
    post({ type: 'typing' });
    redraw();
    return;
  }
  gesture = { kind: tool, from };
});
view.addEventListener('pointermove', (event) => {
  if (gesture === null || !event.isPrimary) return;
  if (gesture.kind === 'crop') cropMove(event);
  else {
    const from = gesture.from, to = pointOf(event, true);
    const long = Math.hypot(to.x - from.x, to.y - from.y) * placing().scale >= 8;
    if (!long) pending = null;
    else if (gesture.kind === 'arrow') pending = { kind: 'arrow', from, to, color };
    else pending = { kind: 'box', x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y), color };
  }
  redraw();
});
function finish(event) {
  if (gesture === null || !event.isPrimary) return;
  const drawn = gesture.kind !== 'crop' && event.type === 'pointerup' ? pending : null;
  if (gesture.kind !== 'crop') pending = null;
  gesture = null;
  if (drawn !== null) {
    step();
    marks.push(drawn);
  }
  redraw();
}
view.addEventListener('pointerup', finish);
view.addEventListener('pointercancel', finish);
window.addEventListener('resize', redraw);

window.gx = {
  part(text) { parts.push(text); },
  async open(mediaType) {
    const image = new Image();
    image.src = 'data:' + mediaType + ';base64,' + parts.join('');
    parts = [];
    try {
      await image.decode();
      const scale = Math.min(1, ${LONGEST_SIDE} / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      if (!(canvas.width > 0 && canvas.height > 0)) throw new Error('empty');
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      picture = canvas;
      jpeg = /jpe?g|hei[cf]/i.test(mediaType);
      draw();
      post({ type: 'opened' });
    } catch {
      post({ type: 'unreadable' });
    }
  },
  tool(next) { tool = next; stopTyping(); redraw(); },
  color(next) {
    color = next;
    if (pending !== null) pending.color = next;
    redraw();
  },
  undo() {
    const last = past.pop();
    if (last === undefined) return;
    marks = last.marks;
    crop = last.crop;
    post({ type: 'steps', count: past.length });
    redraw();
  },
  // The words as they are typed, then put down (or left out when there are none).
  words(text) {
    if (pending === null || pending.kind !== 'text') return;
    pending.text = text;
    caret = text.length;
    caretOn = true;
    redraw();
  },
  // The keyboard's caret moved in what was typed.
  caret(at) { caret = at; caretOn = true; redraw(); },
  place(keep) {
    if (pending === null || pending.kind !== 'text') return;
    const mark = { ...pending, text: pending.text.trim() };
    stopTyping();
    if (keep && mark.text.length > 0) { step(); marks.push(mark); }
    redraw();
  },
  save() {
    try {
      const r = crop === null ? full() : crop;
      const canvas = document.createElement('canvas');
      canvas.width = r.w;
      canvas.height = r.h;
      const c = canvas.getContext('2d');
      c.translate(-r.x, -r.y);
      c.drawImage(picture, 0, 0);
      drawMarks(c);
      const mediaType = jpeg ? 'image/jpeg' : 'image/png';
      const data = canvas.toDataURL(mediaType, 0.92);
      if (!data.startsWith('data:' + mediaType + ';base64,')) throw new Error('empty');
      post({ type: 'saved', mediaType, base64: data.slice(data.indexOf(',') + 1) });
    } catch {
      post({ type: 'notSaved' });
    }
  },
};
post({ type: 'ready' });
</script></body></html>`;
}
