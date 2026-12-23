/**
 * Pure, framework-agnostic connection health state machine and WebView telemetry parser for
 * Remote screen (`voxl` worker `health` / `stats` messages).
 *
 * Kept free of React and React Native imports so headless hooks and `bun test` share the exact
 * same classification logic for latency, stale-frame input pause, weak-link detection, and
 * Cellular 720p suggestions.
 */

export type RemoteScreenStaleReason =
  | 'disconnected'
  | 'connecting'
  | 'hidden'
  | 'frame-age'
  | 'decode-stall'
  | 'high-latency'
  | null;

export type RemoteScreenHealthTier = 'connecting' | 'good' | 'fair' | 'poor' | 'stale' | 'disconnected';

export type RemoteScreenCodecFamily = 'hevc' | 'h264' | 'unknown';

export type RemoteScreenConnectionHealth = {
  tier: RemoteScreenHealthTier;
  connected: boolean;
  stale: boolean;
  staleReason: RemoteScreenStaleReason;
  weakLink: boolean;
  /** The weak link costs the person frames and sharpness right now ([`linkSimplifiesPicture`]). */
  pictureSimplified: boolean;
  inputPaused: boolean;
  frameAgeMs: number;
  rttMs: number;
  netQueueMs: number;
  decodeP95Ms: number;
  encodeMs: number;
  e2eP50Ms: number;
  e2eP95Ms: number;
  fps: number;
  kbps: number;
  targetKbps: number;
  deliveredKbps: number;
  codec: string | null;
  codecFamily: RemoteScreenCodecFamily;
  encoder: string | null;
  hw: boolean;
  zeroCopy: boolean;
  hevcSupported: boolean;
  staleTransitions: number;
  staleRejectedInput: number;
  /** This weak spell has simplified the picture at least once ([`trackWeakSpell`]). */
  weakSpellSimplified: boolean;
  /** True when the live link is constrained enough that switching to Cellular 720p will help. */
  suggestCellular: boolean;
  updatedAtMs: number | null;
};

export type ParsedWebViewHealth = {
  source: 'health' | 'stats';
  stale: boolean;
  staleReason: RemoteScreenStaleReason;
  weakLink: boolean;
  hasExplicitWeakLink: boolean;
  /** The computer's own word on whether the picture is simplified; `null` from older computers. */
  pictureSimplified: boolean | null;
  inputPaused: boolean;
  frameAgeMs: number;
  rttMs: number;
  netQueueMs: number;
  decodeP95Ms: number;
  encodeMs: number;
  e2eP50Ms: number;
  e2eP95Ms: number;
  fps: number;
  kbps: number;
  targetKbps: number;
  deliveredKbps: number;
  codec: string | null;
  encoder: string | null;
  hw: boolean;
  zeroCopy: boolean;
  hevcSupported: boolean;
  staleTransitions: number;
  staleRejectedInput: number;
};

const KNOWN_STALE_REASONS: ReadonlySet<Exclude<RemoteScreenStaleReason, null>> = new Set([
  'disconnected',
  'connecting',
  'hidden',
  'frame-age',
  'decode-stall',
  'high-latency',
]);

export const INITIAL_CONNECTION_HEALTH: RemoteScreenConnectionHealth = {
  tier: 'connecting',
  connected: false,
  stale: true,
  staleReason: 'connecting',
  weakLink: false,
  pictureSimplified: false,
  inputPaused: true,
  frameAgeMs: 0,
  rttMs: 0,
  netQueueMs: 0,
  decodeP95Ms: 0,
  encodeMs: 0,
  e2eP50Ms: 0,
  e2eP95Ms: 0,
  fps: 0,
  kbps: 0,
  targetKbps: 0,
  deliveredKbps: 0,
  codec: null,
  codecFamily: 'unknown',
  encoder: null,
  hw: false,
  zeroCopy: false,
  hevcSupported: false,
  staleTransitions: 0,
  staleRejectedInput: 0,
  weakSpellSimplified: false,
  suggestCellular: false,
  updatedAtMs: null,
};

function readNum(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function readStr(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function parseStaleReason(value: unknown): RemoteScreenStaleReason {
  if (typeof value !== 'string' || value.length === 0) return null;
  return KNOWN_STALE_REASONS.has(value as Exclude<RemoteScreenStaleReason, null>)
    ? (value as Exclude<RemoteScreenStaleReason, null>)
    : null;
}

export function classifyCodecFamily(codec: string | null, encoder?: string | null): RemoteScreenCodecFamily {
  const probe = `${codec ?? ''} ${encoder ?? ''}`.toLowerCase();
  if (probe.includes('hev1') || probe.includes('hvc1') || probe.includes('hevc') || probe.includes('h265')) {
    return 'hevc';
  }
  if (probe.includes('avc1') || probe.includes('h264') || probe.includes('x264')) {
    return 'h264';
  }
  return 'unknown';
}

function linkOnlyLatencyMs(input: {
  e2eP95Ms: number;
  decodeP95Ms?: number;
  hasExplicitWeakLink?: boolean;
}): number {
  if (input.decodeP95Ms !== undefined && input.decodeP95Ms > 0) {
    return Math.max(0, input.e2eP95Ms - input.decodeP95Ms);
  }
  // When the worker already sent an explicit link-only `weakLink` boolean, do not treat raw
  // `e2eP95Ms` (which includes local decode time) as a slow link.
  return input.hasExplicitWeakLink ? 0 : input.e2eP95Ms;
}

export function classifyHealthTier(input: {
  stale: boolean;
  staleReason: RemoteScreenStaleReason;
  weakLink: boolean;
  hasExplicitWeakLink?: boolean;
  rttMs: number;
  netQueueMs?: number;
  decodeP95Ms?: number;
  e2eP95Ms: number;
  targetKbps: number;
  isCellularActive?: boolean;
}): RemoteScreenHealthTier {
  if (input.staleReason === 'disconnected') return 'disconnected';
  if (input.staleReason === 'connecting') return 'connecting';
  if (input.stale) return 'stale';
  if (input.weakLink) return 'poor';
  // When the viewer page sends an explicit `weakLink` decision (with its own onset/clear
  // hysteresis and codec-switch grace), let that single decision govern 'poor' instead of
  // second-guessing it from a slow first frame or transient spike.
  if (input.hasExplicitWeakLink) {
    return input.rttMs >= 50 ? 'fair' : 'good';
  }
  const poorKbps = input.isCellularActive ? 700 : 1800;
  const fairKbps = input.isCellularActive ? 1000 : 3500;
  const netQueueMs = input.netQueueMs ?? 0;
  const linkLatencyMs = linkOnlyLatencyMs(input);
  const legacyLowKbps =
    input.targetKbps > 0 && input.targetKbps <= poorKbps && (input.rttMs === 0 || input.rttMs >= 45);
  if (netQueueMs >= 50 || linkLatencyMs >= 180 || legacyLowKbps) {
    return 'poor';
  }
  const legacyFairKbps =
    input.targetKbps > 0 && input.targetKbps <= fairKbps && (input.rttMs === 0 || input.rttMs >= 30);
  if (input.rttMs >= 50 || netQueueMs >= 25 || linkLatencyMs >= 90 || legacyFairKbps) {
    return 'fair';
  }
  return 'good';
}

/** Decoded frames a second from which the picture counts as moving (a spinner or a clock stays under it). */
export const MOVING_FPS = 8;

/**
 * Whether the link costs the person something right now: on a weak link, things that move come
 * with fewer frames and less sharpness. Newer computers report this explicitly; for older
 * ones the phone treats a weak link as simplifying only while the picture moves. A still screen loses nothing.
 *
 * CDXC:RemoteScreen 2026-12-22 WHY: showing "Slow link" continuously on a healthy 20 ms home Wi-Fi
 * link with a crisp still picture is noisy and misleading. A notice about the link shows only while
 * the user actually loses frames or sharpness, and names what changed (Moonlight warns on dropped
 * frames only; WebRTC's `qualityLimitationReason` is "bandwidth" only while it holds the picture back).
 */
export function linkSimplifiesPicture(health: {
  weakLink: boolean;
  pictureSimplified: boolean | null;
  fps: number;
}): boolean {
  if (health.pictureSimplified !== null) return health.pictureSimplified;
  return health.weakLink && health.fps >= MOVING_FPS;
}

/**
 * Whether the current weak spell has simplified the picture: set the first time it does, kept
 * through reading pauses and a frozen picture, and over once the link is fine again or a new
 * stream starts. The offer of a smaller picture stands for as long as this holds.
 *
 * CDXC:RemoteScreen 2026-12-22 WHY: tied to the notice, "Use a smaller picture" went 2 s after
 * scrolling stopped, just as the person reached for it, and a tap landing after it goes to the
 * trackpad beneath as a click on the computer. The notice says what is lost now; the offer answers
 * the link, which is as slow as before. Material 3 keeps a snackbar with an action until it is acted
 * on, and Moonlight keeps "Slow connection to PC / Reduce your bitrate" up until the connection
 * reports okay again.
 */
export function trackWeakSpell(
  spellSimplified: boolean,
  health: { weakLink: boolean; staleReason: RemoteScreenStaleReason },
  pictureSimplified: boolean,
): boolean {
  if (!health.weakLink) return false;
  if (health.staleReason === 'disconnected' || health.staleReason === 'connecting') return false;
  return spellSimplified || pictureSimplified;
}

export function shouldSuggestCellular(
  input: {
    staleReason: RemoteScreenStaleReason;
    weakLink: boolean;
    hasExplicitWeakLink?: boolean;
    rttMs: number;
    netQueueMs?: number;
    decodeP95Ms?: number;
    e2eP95Ms: number;
    targetKbps: number;
  },
  isCellularPresetActive: boolean,
): boolean {
  if (isCellularPresetActive) return false;
  if (input.staleReason === 'disconnected' || input.staleReason === 'connecting' || input.staleReason === 'hidden') {
    return false;
  }
  if (input.weakLink || input.staleReason === 'high-latency') return true;
  if (input.hasExplicitWeakLink) return false;
  const netQueueMs = input.netQueueMs ?? 0;
  const linkLatencyMs = linkOnlyLatencyMs(input);
  const legacyLowKbps =
    input.targetKbps > 0 && input.targetKbps <= 1800 && (input.rttMs === 0 || input.rttMs >= 45);
  return netQueueMs >= 50 || linkLatencyMs >= 180 || legacyLowKbps;
}

/**
 * Parses a raw `WebView` `onMessage` payload (JSON string or object). Returns `null` for
 * unrelated messages so it composes cleanly alongside host bar / touch / mic handlers.
 */
export function parseWebViewHealthMessage(raw: unknown): ParsedWebViewHealth | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.startsWith('{')) return null;
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof obj !== 'object' || obj === null) return null;
  const rec = obj as Record<string, unknown>;
  if (rec.t !== 'health' && rec.t !== 'stats') return null;
  // Plain `{ t: 'stats', fps, kbps, decodeMs }` payloads lack staleness/RTT fields and must never
  // overwrite an active stale-frame or weak-link lock.
  if (
    rec.t === 'stats' &&
    typeof rec.stale !== 'boolean' &&
    typeof rec.staleReason !== 'string' &&
    typeof rec.inputPaused !== 'boolean' &&
    typeof rec.weakLink !== 'boolean' &&
    typeof rec.rttMs !== 'number' &&
    typeof rec.e2eP95Ms !== 'number'
  ) {
    return null;
  }

  const staleReason = parseStaleReason(rec.staleReason);
  const stale = typeof rec.stale === 'boolean' ? rec.stale : staleReason !== null;
  const inputPaused = typeof rec.inputPaused === 'boolean' ? rec.inputPaused : stale;
  const rttMs = readNum(rec.rttMs);
  const netQueueMs = readNum(rec.netQueueMs);
  const decodeP95Ms = readNum(rec.decodeP95Ms);
  const e2eP95Ms = readNum(rec.e2eP95Ms);
  const targetKbps = readNum(rec.targetKbps);
  const hasExplicitWeakLink = typeof rec.weakLink === 'boolean';
  const linkLatencyMs = linkOnlyLatencyMs({ e2eP95Ms, decodeP95Ms, hasExplicitWeakLink });
  const weakLink = hasExplicitWeakLink
    ? (rec.weakLink as boolean)
    : netQueueMs >= 50 ||
      linkLatencyMs >= 180 ||
      (targetKbps > 0 && targetKbps <= 1800 && (rttMs === 0 || rttMs >= 45));

  return {
    source: rec.t,
    stale,
    staleReason,
    weakLink,
    hasExplicitWeakLink,
    pictureSimplified: typeof rec.pictureSimplified === 'boolean' ? rec.pictureSimplified : null,
    inputPaused,
    frameAgeMs: readNum(rec.frameAgeMs),
    rttMs,
    netQueueMs,
    decodeP95Ms,
    encodeMs: readNum(rec.encodeMs),
    e2eP50Ms: readNum(rec.e2eP50Ms),
    e2eP95Ms,
    fps: readNum(rec.fps),
    kbps: readNum(rec.kbps),
    targetKbps,
    deliveredKbps: readNum(rec.deliveredKbps),
    codec: readStr(rec.codec),
    encoder: readStr(rec.encoder),
    hw: rec.hw === true,
    zeroCopy: rec.zeroCopy === true,
    hevcSupported: rec.hevcSupported === true,
    staleTransitions: Math.floor(readNum(rec.staleTransitions)),
    staleRejectedInput: Math.floor(readNum(rec.staleRejectedInput)),
  };
}

export function reduceConnectionHealth(
  prev: RemoteScreenConnectionHealth,
  parsed: ParsedWebViewHealth,
  nowMs: number,
  options: { isCellularActive?: boolean } = {},
): RemoteScreenConnectionHealth {
  const codec = parsed.codec ?? prev.codec;
  const encoder = parsed.encoder ?? prev.encoder;
  const targetKbps =
    parsed.targetKbps > 0 ? parsed.targetKbps : parsed.source === 'health' ? 0 : prev.targetKbps;
  const deliveredKbps = parsed.deliveredKbps > 0 ? parsed.deliveredKbps : prev.deliveredKbps;
  const tier = classifyHealthTier({
    stale: parsed.stale,
    staleReason: parsed.staleReason,
    weakLink: parsed.weakLink,
    hasExplicitWeakLink: parsed.hasExplicitWeakLink,
    rttMs: parsed.rttMs,
    netQueueMs: parsed.netQueueMs,
    decodeP95Ms: parsed.decodeP95Ms,
    e2eP95Ms: parsed.e2eP95Ms,
    targetKbps,
    isCellularActive: options.isCellularActive === true,
  });
  const connected = parsed.staleReason !== 'disconnected';
  const pictureSimplified = !parsed.stale && linkSimplifiesPicture(parsed);
  const weakSpellSimplified = trackWeakSpell(prev.weakSpellSimplified, parsed, pictureSimplified);
  // A smaller picture is offered once the link has cost something, for the rest of the weak spell.
  const suggestCellular =
    weakSpellSimplified &&
    !parsed.stale &&
    shouldSuggestCellular(
      {
        staleReason: parsed.staleReason,
        weakLink: parsed.weakLink,
        hasExplicitWeakLink: parsed.hasExplicitWeakLink,
        rttMs: parsed.rttMs,
        netQueueMs: parsed.netQueueMs,
        decodeP95Ms: parsed.decodeP95Ms,
        e2eP95Ms: parsed.e2eP95Ms,
        targetKbps,
      },
      options.isCellularActive === true,
    );

  return {
    tier,
    connected,
    stale: parsed.stale,
    staleReason: parsed.staleReason,
    weakLink: parsed.weakLink,
    pictureSimplified,
    inputPaused: parsed.inputPaused,
    frameAgeMs: parsed.frameAgeMs,
    rttMs: parsed.rttMs,
    netQueueMs: parsed.netQueueMs,
    decodeP95Ms: parsed.decodeP95Ms,
    encodeMs: parsed.encodeMs,
    e2eP50Ms: parsed.e2eP50Ms,
    e2eP95Ms: parsed.e2eP95Ms,
    fps: parsed.fps,
    kbps: parsed.kbps,
    targetKbps,
    deliveredKbps,
    codec,
    codecFamily: classifyCodecFamily(codec, encoder),
    encoder,
    hw: parsed.hw,
    zeroCopy: parsed.zeroCopy,
    hevcSupported: parsed.hevcSupported,
    staleTransitions: parsed.staleTransitions,
    staleRejectedInput: parsed.staleRejectedInput,
    weakSpellSimplified,
    suggestCellular,
    updatedAtMs: nowMs,
  };
}
