/**
 * The page that plays one sound or video file from the computer, for the file viewer: the video at the top or the
 * sound's waves, a line to drag, the times, and a large play button between jumps of 10 seconds. The page is loaded
 * with the stream's own address as its base (`docs/page.ts`), so it may read the sound for its waves.
 *
 * CDXC:Docs 2026-12-24 DECISION: User picked "Big player" from the pictures: "A large play button, jumps of 10 seconds, and a line you can drag. Sound shows its waves." The file's name stands only in the header. The phone app has no player of its own to do this natively (that needs a new app build), so the page draws the controls over the phone's web player.
 */

import type { SidebarAppearance } from '../theme/sidebarAppearance';
import { documentShell, escapeHtml } from './plainDocument';

const icon = (body: string, size: number, filled = false): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" ${
    filled
      ? 'fill="currentColor"'
      : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'
  }>${body}</svg>`;

/** Tabler `player-play` and `player-pause` (filled), `rewind-backward-10`, `rewind-forward-10`, `maximize`, `music`. */
const PLAY = icon('<path d="M6 4v16a1 1 0 0 0 1.524 .852l13 -8a1 1 0 0 0 0 -1.704l-13 -8a1 1 0 0 0 -1.524 .852z"/>', 30, true);
const PAUSE = icon(
  '<path d="M9 4h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2z"/><path d="M17 4h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2z"/>',
  30,
  true,
);
const BACK_10 = icon(
  '<path d="M7 9l-3 -3l3 -3"/><path d="M15.997 17.918a6.002 6.002 0 0 0 -.997 -11.918h-11"/><path d="M6 14v6"/><path d="M9 15.5v3a1.5 1.5 0 0 0 3 0v-3a1.5 1.5 0 0 0 -3 0z"/>',
  24,
);
const FORWARD_10 = icon(
  '<path d="M17 9l3 -3l-3 -3"/><path d="M8 17.918a5.997 5.997 0 0 1 -5 -5.918a6 6 0 0 1 6 -6h11"/><path d="M12 14v6"/><path d="M15 15.5v3a1.5 1.5 0 0 0 3 0v-3a1.5 1.5 0 0 0 -3 0z"/>',
  24,
);
const FULL_SCREEN = icon(
  '<path d="M4 8v-2a2 2 0 0 1 2 -2h2"/><path d="M4 16v2a2 2 0 0 0 2 2h2"/><path d="M16 4h2a2 2 0 0 1 2 2v2"/><path d="M16 20h2a2 2 0 0 0 2 -2v-2"/>',
  22,
);
const MUSIC = icon(
  '<path d="M3 17a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M13 17a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M9 17v-13h10v13"/><path d="M9 8h10"/>',
  44,
);

export type PlayerLabels = {
  play: string;
  pause: string;
  back: string;
  forward: string;
  position: string;
  fullScreen: string;
  /** A file the phone cannot decode, or a stream that stopped answering. */
  failed: string;
};

/** The player for the file at `src`, the computer's stream (`mediaStream.ts`). */
export function renderPlayerPage(
  kind: 'video' | 'audio',
  src: string,
  title: string,
  appearance: SidebarAppearance,
  labels: PlayerLabels,
): string {
  const source = escapeHtml(src);
  const picture =
    kind === 'video'
      ? // `#t` makes the iPhone show the first picture before Play.
        `<div class="picture"><video playsinline preload="metadata" src="${source}#t=0.001"></video>` +
        `<button type="button" class="full" aria-label="${escapeHtml(labels.fullScreen)}" hidden>${FULL_SCREEN}</button></div>`
      : `<div class="waves" aria-hidden="true"></div><audio preload="metadata" src="${source}"></audio>`;
  return documentShell(
    title,
    STYLES,
    `<main class="player ${kind}">${picture}<div class="controls">` +
      `<div class="seek" role="slider" tabindex="0" aria-label="${escapeHtml(labels.position)}" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><div class="line"><div class="done"></div></div><div class="knob"></div></div>` +
      `<div class="times"><span class="now">0:00</span><span class="end"></span></div>` +
      `<div class="buttons"><button type="button" class="jump back" aria-label="${escapeHtml(labels.back)}">${BACK_10}</button>` +
      `<button type="button" class="play" aria-label="${escapeHtml(labels.play)}">${PLAY}</button>` +
      `<button type="button" class="jump forward" aria-label="${escapeHtml(labels.forward)}">${FORWARD_10}</button></div>` +
      `<p class="failed" role="alert" hidden>${escapeHtml(labels.failed)}</p></div></main>` +
      `<script>${script(labels)}</script>`,
    appearance,
  );
}

const STYLES = `
html, body { height: 100%; }
body { overflow: hidden; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
.player { box-sizing: border-box; height: 100%; display: flex; flex-direction: column; padding-bottom: env(safe-area-inset-bottom); }
.picture { position: relative; flex: 0 1 auto; min-height: 0; display: flex; justify-content: center; background: #000; }
.picture video { display: block; width: 100%; max-height: 100%; min-height: 0; object-fit: contain; }
.full { position: absolute; right: 6px; bottom: 6px; width: 44px; height: 44px; border-radius: 22px; background: rgba(0,0,0,.55); color: #fff; }
.waves { box-sizing: border-box; height: 148px; padding: 38px 24px; display: flex; align-items: center; justify-content: space-between; color: var(--gx-muted); }
.waves.none { justify-content: center; }
.waves i { flex: none; width: 3px; border-radius: 1.5px; background: var(--gx-text); opacity: .3; }
.waves i.on { opacity: 1; }
.controls { flex: none; box-sizing: border-box; width: 100%; max-width: 560px; margin: 0 auto; padding: 2px 24px 24px; }
.seek { position: relative; height: 44px; touch-action: none; outline: none; }
.line { position: absolute; left: 0; right: 0; top: 20px; height: 4px; border-radius: 2px; overflow: hidden; }
.line::before, .jump::before { content: ''; position: absolute; top: 0; right: 0; bottom: 0; left: 0; background: var(--gx-text); opacity: .22; }
.done { position: relative; width: 0; height: 100%; background: var(--gx-text); }
.knob { position: absolute; left: 0; top: 15px; width: 14px; height: 14px; margin-left: -7px; border-radius: 7px; background: var(--gx-text); }
.seek:focus-visible .knob { box-shadow: 0 0 0 3px var(--gx-page), 0 0 0 5px var(--gx-text); }
.times { display: flex; justify-content: space-between; margin-top: -8px; color: var(--gx-muted); font-variant-numeric: tabular-nums; }
.buttons { display: flex; align-items: center; justify-content: center; gap: 28px; margin-top: 10px; }
button { display: flex; align-items: center; justify-content: center; padding: 0; border: 0; cursor: pointer; }
button[hidden] { display: none; }
.jump { position: relative; overflow: hidden; width: 48px; height: 48px; border-radius: 24px; background: none; color: var(--gx-text); }
.jump::before { opacity: .11; }
.play { width: 64px; height: 64px; border-radius: 32px; background: var(--gx-text); color: var(--gx-page); }
button:active { opacity: .7; }
.failed { margin: 18px 0 0; color: var(--gx-danger); text-align: center; }
.player.broken .buttons, .player.broken .seek, .player.broken .times { opacity: .35; pointer-events: none; }
`;

/** The largest sound read for its waves: the whole file is fetched and decoded for them, up to about ten minutes. */
const WAVES_MAX_BYTES = 10 * 1024 * 1024;

function script(labels: PlayerLabels): string {
  return `(function () {
  var one = function (name) { return document.querySelector(name); };
  var media = one('video, audio'), player = one('.player'), play = one('.play'), seek = one('.seek'), knob = one('.knob');
  var done = one('.done'), now = one('.now'), end = one('.end'), waves = one('.waves'), full = one('.full');
  var PLAY = ${JSON.stringify(PLAY)}, PAUSE = ${JSON.stringify(PAUSE)}, bars = [], dragging = false, wanted = 0, ask = 0;
  function clock(seconds) {
    var whole = Math.max(0, Math.floor(seconds || 0)), minutes = Math.floor(whole / 60), hours = Math.floor(minutes / 60);
    var two = function (value) { return (value < 10 ? '0' : '') + value; };
    return hours ? hours + ':' + two(minutes % 60) + ':' + two(whole % 60) : minutes + ':' + two(whole % 60);
  }
  function length() { return isFinite(media.duration) ? media.duration : 0; }
  function draw() {
    var all = length(), at = dragging ? wanted : Math.min(media.currentTime, all || media.currentTime), part = all ? Math.min(1, at / all) : 0;
    done.style.width = part * 100 + '%';
    knob.style.left = part * 100 + '%';
    now.textContent = clock(at);
    end.textContent = all ? clock(all) : '';
    seek.setAttribute('aria-valuemax', Math.round(all));
    seek.setAttribute('aria-valuenow', Math.round(at));
    seek.setAttribute('aria-valuetext', clock(at) + ' / ' + clock(all));
    for (var i = 0; i < bars.length; i++) bars[i].className = i < part * bars.length ? 'on' : '';
  }
  function state() {
    var going = !media.paused && !media.ended;
    play.innerHTML = going ? PAUSE : PLAY;
    play.setAttribute('aria-label', going ? ${JSON.stringify(labels.pause)} : ${JSON.stringify(labels.play)});
    cancelAnimationFrame(ask);
    (function step() { draw(); if (!media.paused && !media.ended) ask = requestAnimationFrame(step); })();
  }
  function go(seconds) { media.currentTime = Math.min(Math.max(0, seconds), length() || 0); draw(); }
  ['play', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'seeked'].forEach(function (name) { media.addEventListener(name, state); });
  media.addEventListener('error', function () { player.classList.add('broken'); one('.failed').hidden = false; });
  play.addEventListener('click', function () {
    if (media.paused || media.ended) { var started = media.play(); if (started && started.catch) started.catch(function () {}); }
    else media.pause();
  });
  one('.back').addEventListener('click', function () { go(media.currentTime - 10); });
  one('.forward').addEventListener('click', function () { go(media.currentTime + 10); });
  function drag(event) {
    var box = seek.getBoundingClientRect();
    wanted = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * length();
    draw();
  }
  seek.addEventListener('pointerdown', function (event) { dragging = true; seek.setPointerCapture(event.pointerId); drag(event); });
  seek.addEventListener('pointermove', function (event) { if (dragging) drag(event); });
  seek.addEventListener('pointerup', function () { if (!dragging) return; dragging = false; go(wanted); });
  seek.addEventListener('pointercancel', function () { dragging = false; draw(); });
  seek.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowLeft') go(media.currentTime - 5);
    else if (event.key === 'ArrowRight') go(media.currentTime + 5);
  });
  if (full) {
    media.addEventListener('click', function () { play.click(); });
    media.addEventListener('loadedmetadata', function () { full.hidden = !(media.webkitSupportsFullscreen || document.fullscreenEnabled); });
    full.addEventListener('click', function () {
      if (media.webkitEnterFullscreen) media.webkitEnterFullscreen();
      else if (media.requestFullscreen) media.requestFullscreen();
    });
  }
  function noWaves() { waves.classList.add('none'); waves.innerHTML = ${JSON.stringify(MUSIC)}; }
  if (waves) fetch(media.src).then(function (answer) {
    if (!answer.ok || !(Number(answer.headers.get('content-length')) <= ${WAVES_MAX_BYTES})) { if (answer.body) answer.body.cancel(); throw new Error('size'); }
    return answer.arrayBuffer();
  }).then(function (bytes) {
    var Context = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    return new Context(1, 8000, 8000).decodeAudioData(bytes);
  }).then(function (sound) {
    var samples = sound.getChannelData(0), count = Math.max(20, Math.min(110, Math.floor((waves.clientWidth - 48) / 6))), each = samples.length / count, highs = [], top = 0;
    for (var i = 0; i < count; i++) {
      var high = 0;
      for (var j = Math.floor(i * each); j < Math.floor((i + 1) * each); j++) high = Math.max(high, Math.abs(samples[j]));
      highs.push(high); top = Math.max(top, high);
    }
    if (!top) { noWaves(); return; }
    highs.forEach(function (high) { var bar = document.createElement('i'); bar.style.height = Math.max(4, 72 * high / top) + 'px'; waves.appendChild(bar); bars.push(bar); });
    draw();
  }).catch(noWaves);
  state();
})();`;
}
