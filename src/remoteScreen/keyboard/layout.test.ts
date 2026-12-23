/**
 * Geometry invariants for the Keys / ABC switch key and the keyboard-sized keys page.
 * Run with `bun test src/remoteScreen/keyboard/layout.test.ts`.
 */

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeGreaterThanOrEqual(expected: number): void;
  toBeLessThanOrEqual(expected: number): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

import {
  LANDSCAPE_ACCESSORY_HEIGHT,
  PORTRAIT_ACCESSORY_HEIGHT,
  computeKeyboardDockHeight,
  computeKeysPageMetrics,
  computeLandscapeKeyboardPictureFrame,
  computeSlimTrackpadFrame,
} from './layout';

describe('keyboard dock and keys page layout invariants', () => {
  test('portrait: switching between system keyboard and keys page keeps the exact same dock height', () => {
    const iphone16Pro = { width: 402, height: 874, isLandscape: false, bottomInset: 34 };
    const measuredKbTop = 566; // 308 pt tall iOS keyboard
    const systemDock = computeKeyboardDockHeight(iphone16Pro, 'system', measuredKbTop, null, 308);
    const keysDock = computeKeyboardDockHeight(iphone16Pro, 'keys', null, null, 308);

    expect(systemDock).toBe(308);
    expect(keysDock).toBe(308);

    const page = computeKeysPageMetrics(iphone16Pro, keysDock);
    expect(page.keyHeight).toBe(44);
    expect(page.needsScroll).toBe(false);

    // While switching Keys -> ABC before iOS reports the live keyboard frame, hold the
    // remembered height so the strip does not drop to 0 pt and jump back up.
    const transitioningDock = computeKeyboardDockHeight(iphone16Pro, 'system', null, null, 308, undefined, true);
    expect(transitioningDock).toBe(308);
    // Without the transition flag (e.g. hardware Bluetooth keyboard with 0 height), stay at 0.
    expect(computeKeyboardDockHeight(iphone16Pro, 'system', null, null, 308)).toBe(0);
  });

  test('landscape: switching between system keyboard and keys page keeps the picture frame unchanged', () => {
    const iphone15Land = { width: 852, height: 393, isLandscape: true, bottomInset: 21 };
    const measuredKbTop = 213; // 180 pt tall landscape keyboard
    const systemFrame = computeLandscapeKeyboardPictureFrame(iphone15Land, 'system', measuredKbTop, null, 180);
    const keysFrame = computeLandscapeKeyboardPictureFrame(iphone15Land, 'keys', null, null, 180);

    expect(systemFrame).toEqual({
      x: 0,
      y: 0,
      w: 852,
      h: 393 - (180 + LANDSCAPE_ACCESSORY_HEIGHT),
    });
    expect(keysFrame).toEqual(systemFrame);

    const page = computeKeysPageMetrics(iphone15Land, 180);
    expect(page.keyHeight).toBeGreaterThanOrEqual(36);
    expect(page.keyHeight).toBeLessThanOrEqual(40);
  });

  test('small phones (375x667 portrait and 667x375 landscape) clamp cleanly without clipping', () => {
    const sePortrait = { width: 375, height: 667, isLandscape: false, bottomInset: 0 };
    const seDock = computeKeyboardDockHeight(sePortrait, 'keys', null, null, 0);
    expect(seDock).toBeGreaterThanOrEqual(216);
    const seMetrics = computeKeysPageMetrics(sePortrait, seDock);
    expect(seMetrics.compactPortrait).toBe(true);
    expect(seMetrics.keyHeight).toBeGreaterThanOrEqual(34);
    expect(seMetrics.keyHeight).toBeLessThanOrEqual(44);
    expect(seMetrics.needsScroll).toBe(false);

    // Even at minimum 216 pt iPhone SE keyboard height, all 4 rows fit with zero clipping.
    const seMin = computeKeysPageMetrics(sePortrait, 216);
    expect(seMin.keyHeight).toBe(35);
    expect(seMin.needsScroll).toBe(false);

    const seLand = { width: 667, height: 375, isLandscape: true, bottomInset: 0 };
    const seLandDock = computeKeyboardDockHeight(seLand, 'keys', null, null, 0);
    expect(seLandDock).toBeGreaterThanOrEqual(168);
    const seLandFrame = computeLandscapeKeyboardPictureFrame(seLand, 'keys', null, null, seLandDock);
    expect(seLandFrame?.h ?? 0).toBeGreaterThanOrEqual(80);
  });

  test('slim trackpad is hidden on 375x667 small phone and never overlaps the strip or keyboard', () => {
    // Real 375x667 iPhone SE portrait layout: pictureTop = 77, portraitPictureHeight = 242 -> bottom = 319.
    const seLayout = {
      height: 667,
      isLandscape: false,
      pictureTop: 77,
      portraitPictureHeight: 242,
    };
    expect(computeSlimTrackpadFrame(seLayout, 227, PORTRAIT_ACCESSORY_HEIGHT)).toBe(null);
    expect(computeSlimTrackpadFrame(seLayout, 216, PORTRAIT_ACCESSORY_HEIGHT)).toBe(null);

    // On iPhone 16 Pro (402x874, pictureTop=119, picH=260 -> bottom=379), slim pad fits strictly above the strip.
    const proLayout = {
      height: 874,
      isLandscape: false,
      pictureTop: 119,
      portraitPictureHeight: 260,
    };
    const slim = computeSlimTrackpadFrame(proLayout, 308, PORTRAIT_ACCESSORY_HEIGHT);
    expect(slim).toEqual({ top: 388, height: 67 });
    // Strictly above strip top (874 - 308 - 103 = 463) with 8 pt gap.
    expect((slim?.top ?? 0) + (slim?.height ?? 0)).toBeLessThanOrEqual(874 - 308 - PORTRAIT_ACCESSORY_HEIGHT - 8);
  });
});
