/** Line height of the line under the Voice panel's title (`MicHoldBar` styles `sub`). */
export const MIC_SUBTITLE_LINE_HEIGHT = 18;
/** The line under the title shows at most this many lines. */
export const MIC_SUBTITLE_LINES = 2;

/**
 * The height the line under the title always keeps, at the text size it is drawn at (React Native
 * scales `lineHeight` with the text): its words change while you talk, the talk pad below never
 * moves.
 *
 * CDXC:RemoteScreen 2026-12-22 WHY: the line grew from one line to two when the press began (showing who hears you), which shifted the talk pad under the user's finger. Reserving two lines keeps everything above the pad fixed.
 */
export function micSubtitleHeight(fontScale: number): number {
  return Math.ceil(MIC_SUBTITLE_LINES * MIC_SUBTITLE_LINE_HEIGHT * Math.max(1, fontScale));
}
