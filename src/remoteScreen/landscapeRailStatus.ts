/**
 * Pure presentation resolver shared by the portrait header pill second line and the landscape
 * left-rail status line under Close. Kept free of React Native imports so `bun test` can verify
 * state priority directly.
 */

export type ViewerStatusLineInput = {
  layout: 'portrait' | 'landscape';
  releaseNotice: string | null;
  statusOverride?: { text: string; dotColor: string } | null;
  micTalking: boolean;
  disconnected: boolean;
  isStale: boolean;
  staleAgeSecs: number | null;
  controlHolderName: string | null;
  viewOnly: boolean;
  /** A weak link costs the person frames and sharpness now (`connectionHealth.ts` `linkSimplifiesPicture`). */
  pictureSimplified: boolean;
  isZoomed?: boolean;
  zoomPercent?: number;
  sourceLabel?: string;
  delayText: string | null;
  labels: {
    notConnected: string;
    reconnecting: string;
    pictureOld: (secs: number) => string;
    staleAgeShort: (secs: number) => string;
    otherHasControl: (holder: string) => string;
    viewOnlyShort: string;
    /** The cause and the loss, for the pill: "Slow link · picture simplified". */
    pictureSimplified: string;
    /** The loss alone, for the narrow landscape rail. */
    pictureSimplifiedShort: string;
    percent: (pct: number) => string;
  };
};

export type ViewerStatusLine =
  | { kind: 'mic' }
  | {
      kind: 'text';
      text: string;
      showDot: boolean;
      tone: 'normal' | 'warn' | 'danger';
    };

export function resolveViewerStatusLine(input: ViewerStatusLineInput): ViewerStatusLine {
  if (input.releaseNotice !== null && input.releaseNotice.length > 0) {
    return { kind: 'text', text: input.releaseNotice, showDot: false, tone: 'normal' };
  }
  if (input.micTalking) {
    return { kind: 'mic' };
  }
  if (input.layout === 'portrait' && input.statusOverride != null) {
    return { kind: 'text', text: input.statusOverride.text, showDot: true, tone: 'normal' };
  }
  if (input.disconnected) {
    return {
      kind: 'text',
      text: input.layout === 'landscape' ? input.labels.reconnecting : input.labels.notConnected,
      showDot: true,
      tone: 'danger',
    };
  }
  if (input.isStale) {
    const secs = Math.max(1, Math.round(input.staleAgeSecs ?? 1));
    return {
      kind: 'text',
      text: input.layout === 'landscape' ? input.labels.staleAgeShort(secs) : input.labels.pictureOld(secs),
      showDot: true,
      tone: 'warn',
    };
  }
  if (input.layout === 'landscape') {
    if (input.controlHolderName !== null) {
      return {
        kind: 'text',
        text: input.labels.otherHasControl(input.controlHolderName),
        showDot: true,
        tone: 'normal',
      };
    }
    if (input.viewOnly) {
      return { kind: 'text', text: input.labels.viewOnlyShort, showDot: true, tone: 'normal' };
    }
    if (input.pictureSimplified) {
      return { kind: 'text', text: input.labels.pictureSimplifiedShort, showDot: true, tone: 'warn' };
    }
    return { kind: 'text', text: input.delayText ?? '…', showDot: true, tone: 'normal' };
  }

  // The loss replaces the delay: a small delay beside "Slow link" read as a contradiction.
  if (input.pictureSimplified) {
    return { kind: 'text', text: input.labels.pictureSimplified, showDot: true, tone: 'warn' };
  }
  const parts: string[] = [];
  if (input.delayText !== null) parts.push(input.delayText);
  if (input.viewOnly) {
    parts.push(input.labels.viewOnlyShort);
  } else if (input.isZoomed) {
    parts.push(input.labels.percent(input.zoomPercent ?? 100));
  } else if (input.sourceLabel && input.sourceLabel.length > 0) {
    parts.push(input.sourceLabel);
  }
  return {
    kind: 'text',
    text: parts.join(' · '),
    showDot: true,
    tone: 'normal',
  };
}

export type LandscapeRailBottomMode = 'mic' | 'none' | 'control' | 'ask' | 'trackpad';

export function resolveLandscapeRailBottomMode(input: {
  hasMicRail: boolean;
  isStale: boolean;
  viewOnly: boolean;
  controlHolderName: string | null;
  hostReadOnly: boolean;
  mode: 'trackpad' | 'touch';
}): LandscapeRailBottomMode {
  if (input.hasMicRail) return 'mic';
  if (input.isStale) return 'none';
  if (input.viewOnly || input.controlHolderName !== null) {
    return input.hostReadOnly ? 'ask' : 'control';
  }
  return input.mode === 'trackpad' ? 'trackpad' : 'none';
}
