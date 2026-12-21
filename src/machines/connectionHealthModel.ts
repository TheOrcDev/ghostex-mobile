/**
 * When a connected computer's link counts as slow (`connectionHealth.ts` measures it). No React Native imports:
 * `bun test` runs this file directly.
 *
 * CDXC:RemoteMachines 2026-11-12 DECISION:
 * User (Q2744): a computer is slow when its round trip stays over 400 ms for 30 s, or its link dropped twice in 5
 * minutes, and it is green again after a minute under the limit. Its icon on the Sessions screen turns yellow while it
 * is slow, so the user can open the Connections sheet and send the logs.
 *
 * CDXC:RemoteMachines 2026-12-17 WHY:
 * Issue #1806: `runSpan` used wall-clock `now - first` with no gap limit or minimum sample count, so two
 * foreground-burst samples separated by 47 s in the background immediately tripped "slow for 30 s", and `slowSince`
 * never cleared across disconnects, reconnects, network changes, or an 8 h background sleep (and a single >400 ms
 * Easy Connect jitter blip wiped out the 60 s recovery clock). Runs now require consecutive foreground samples with no
 * gap past `MAX_SAMPLE_GAP_MS`, recovery tolerates one isolated jitter blip when the latest two probes are fast, and
 * `onAppResume` / `onConnectionReset` drop obsolete samples and stale slow flags.
 */

export const SLOW_ROUND_TRIP_MS = 400;
/** How long the round trip must stay over the limit. */
export const SLOW_FOR_MS = 30_000;
export const DROPS_WINDOW_MS = 5 * 60_000;
export const SLOW_DROPS = 2;
/** How long a slow link must stay under the limit, with no drop, before it is fine again. */
export const CALM_FOR_MS = 60_000;
/** Two samples further apart than this never join into one continuous run (guards background pauses and gaps). */
export const MAX_SAMPLE_GAP_MS = 45_000;
/** Minimum consecutive slow samples required before flagging sustained high round trip. */
export const MIN_SLOW_SAMPLES = 3;
/** Minimum fast samples required in the calm window before clearing a slow link. */
export const MIN_CALM_SAMPLES = 3;
/** After this long in the background, an earlier round-trip slow verdict is stale and re-measured fresh on return. */
export const STALE_SLOW_AWAY_MS = 30_000;
/** Two drops closer than this are one (the chat's cut-off and the list's failure report the same drop). */
const SAME_DROP_MS = 10_000;
const KEEP_SAMPLES_MS = 2 * 60_000;

export type HealthSample = { at: number; ms: number };

export type MachineHealth = {
  samples: HealthSample[];
  drops: number[];
  /** When it last turned slow; null while it is fine. */
  slowSince: number | null;
  slowReason: 'roundTrip' | 'drops' | null;
  /** When it was last fine again: drops before this no longer count. */
  calmSince: number;
};

export function emptyHealth(): MachineHealth {
  return { samples: [], drops: [], slowSince: null, slowReason: null, calmSince: 0 };
}

export function withSample(health: MachineHealth, sample: HealthSample): MachineHealth {
  const samples = [...health.samples.filter((entry) => entry.at > sample.at - KEEP_SAMPLES_MS), sample];
  return { ...health, samples };
}

export function withDrop(health: MachineHealth, at: number): MachineHealth {
  const last = health.drops[health.drops.length - 1];
  if (last !== undefined && at - last < SAME_DROP_MS) return health;
  return { ...health, drops: [...health.drops.filter((drop) => drop > at - DROPS_WINDOW_MS), at] };
}

/** Whether `samples` ends with a continuous run of slow probes lasting at least `SLOW_FOR_MS`. */
function sustainedSlow(samples: readonly HealthSample[], now: number): boolean {
  const newest = samples[samples.length - 1];
  if (newest === undefined || now - newest.at > MAX_SAMPLE_GAP_MS) return false;
  if (newest.ms <= SLOW_ROUND_TRIP_MS) return false;
  let first = newest;
  let count = 1;
  let prevAt = newest.at;
  for (let index = samples.length - 2; index >= 0; index -= 1) {
    const sample = samples[index];
    if (sample === undefined || sample.ms <= SLOW_ROUND_TRIP_MS || prevAt - sample.at > MAX_SAMPLE_GAP_MS) break;
    first = sample;
    prevAt = sample.at;
    count += 1;
  }
  const firstStartedAt = Math.max(0, first.at - first.ms);
  return count >= MIN_SLOW_SAMPLES && newest.at - firstStartedAt >= SLOW_FOR_MS;
}

/**
 * Whether `samples` ends with a continuous calm window lasting at least `CALM_FOR_MS`. Tolerates at most one
 * isolated single-sample jitter blip inside the window as long as the latest two probes are both under the limit.
 */
function calmEnough(samples: readonly HealthSample[], now: number, since: number): boolean {
  const newest = samples[samples.length - 1];
  if (newest === undefined || newest.at < since || now - newest.at > MAX_SAMPLE_GAP_MS) return false;
  if (newest.ms > SLOW_ROUND_TRIP_MS) return false;
  let first = newest;
  let count = 1;
  let slowBlips = 0;
  let prevAt = newest.at;
  let prevWasSlow = false;
  for (let index = samples.length - 2; index >= 0; index -= 1) {
    const sample = samples[index];
    if (sample === undefined || sample.at < since || prevAt - sample.at > MAX_SAMPLE_GAP_MS) break;
    if (sample.ms > SLOW_ROUND_TRIP_MS) {
      if (count < 2 || prevWasSlow || slowBlips >= 1) break;
      slowBlips += 1;
      prevWasSlow = true;
      prevAt = sample.at;
      continue;
    }
    prevWasSlow = false;
    prevAt = sample.at;
    first = sample;
    count += 1;
  }
  const firstStartedAt = Math.max(since, first.at - first.ms);
  return count >= MIN_CALM_SAMPLES && newest.at - firstStartedAt >= CALM_FOR_MS;
}

/** `health` with its slow state brought up to `now`. */
export function evaluateHealth(health: MachineHealth, now: number): MachineHealth {
  const recentDrops = health.drops.filter((drop) => drop > now - DROPS_WINDOW_MS && drop > health.calmSince);
  if (health.slowSince === null) {
    if (sustainedSlow(health.samples, now)) {
      return { ...health, slowSince: now, slowReason: 'roundTrip' };
    }
    if (recentDrops.length >= SLOW_DROPS) return { ...health, slowSince: now, slowReason: 'drops' };
    return health;
  }
  const lastDrop = health.drops[health.drops.length - 1] ?? 0;
  const calm = now - lastDrop >= CALM_FOR_MS && calmEnough(health.samples, now, health.slowSince);
  return calm ? { ...health, slowSince: null, slowReason: null, calmSince: now } : health;
}

/**
 * The connection ended, reconnected, or moved networks: old round-trip samples belong to the previous link.
 * Clears a `roundTrip` slow verdict immediately (the new link is judged fresh), and clears a `drops` verdict once
 * `CALM_FOR_MS` has elapsed since the last drop while keeping recent drops within `DROPS_WINDOW_MS`.
 */
export function onConnectionReset(health: MachineHealth, now: number): MachineHealth {
  const drops = health.drops.filter((drop) => drop > now - DROPS_WINDOW_MS);
  const dropsChanged = drops.length !== health.drops.length;
  const nextDrops = dropsChanged ? drops : health.drops;
  if (health.slowSince === null) {
    if (health.samples.length === 0 && !dropsChanged) return health;
    return { ...health, samples: [], drops: nextDrops };
  }
  if (health.slowReason === 'roundTrip') {
    return { ...health, samples: [], drops: nextDrops, slowSince: null, slowReason: null };
  }
  const lastDrop = drops[drops.length - 1] ?? 0;
  if (now - lastDrop >= CALM_FOR_MS) {
    return { ...health, samples: [], drops: nextDrops, slowSince: null, slowReason: null, calmSince: now };
  }
  if (health.samples.length === 0 && !dropsChanged) return health;
  return { ...health, samples: [], drops: nextDrops };
}

/**
 * The app returned to the foreground after `awayMs` in the background: drops pre-background samples so sleep time
 * never bridges two probes, and clears stale slow flags when the app was away at least `STALE_SLOW_AWAY_MS`.
 */
export function onAppResume(health: MachineHealth, now: number, awayMs: number): MachineHealth {
  const drops = health.drops.filter((drop) => drop > now - DROPS_WINDOW_MS);
  const dropsChanged = drops.length !== health.drops.length;
  const nextDrops = dropsChanged ? drops : health.drops;
  if (awayMs >= STALE_SLOW_AWAY_MS && health.slowSince !== null) {
    if (health.slowReason === 'roundTrip') {
      return { ...health, samples: [], drops: nextDrops, slowSince: null, slowReason: null };
    }
    const lastDrop = drops[drops.length - 1] ?? 0;
    if (now - lastDrop >= CALM_FOR_MS) {
      return { ...health, samples: [], drops: nextDrops, slowSince: null, slowReason: null, calmSince: now };
    }
  }
  if (health.samples.length === 0 && !dropsChanged) return health;
  return { ...health, samples: [], drops: nextDrops };
}

/** The newest round trip measured, or null. */
export function latestRoundTrip(health: MachineHealth | undefined): number | null {
  return health?.samples[health.samples.length - 1]?.ms ?? null;
}

/** Drops in the last 5 minutes. */
export function recentDropCount(health: MachineHealth | undefined, now: number): number {
  return health?.drops.filter((drop) => drop > now - DROPS_WINDOW_MS).length ?? 0;
}
