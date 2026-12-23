/**
 * Run with `bun test src/remoteScreen/mic/micLayout.test.ts`.
 * Uses ambient `bun test` globals typed for `tsc --noEmit` (matching `MicController.test.ts`).
 */
type Matchers = {
  toBe(expected: unknown): void;
  toBeGreaterThan(expected: number): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (actual: unknown) => Matchers;

import { MIC_SUBTITLE_LINE_HEIGHT, MIC_SUBTITLE_LINES, micSubtitleHeight } from './micLayout';

describe('Voice panel: nothing above the pad moves it', () => {
  test('the line under the title always keeps the height of its two lines', () => {
    expect(MIC_SUBTITLE_LINES).toBe(2);
    expect(micSubtitleHeight(1)).toBe(2 * MIC_SUBTITLE_LINE_HEIGHT);
  });

  test('with larger text the kept height grows with it, so a second line still fits', () => {
    expect(micSubtitleHeight(1.5)).toBe(Math.ceil(2 * MIC_SUBTITLE_LINE_HEIGHT * 1.5));
    // Smaller text never shrinks it below two lines at the normal size.
    expect(micSubtitleHeight(0.8)).toBe(2 * MIC_SUBTITLE_LINE_HEIGHT);
  });
});
