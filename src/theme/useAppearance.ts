import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useSettingsStore, type GhostexSettings } from '../settings/store';
import {
  ATTENTION_ROW_WASH, BLOCKED_CARD_WASH, VOICE_MEMORY_WASH, colorOver, colorWithOpacity, destructiveButtonFills,
  GhostexPalette, mainButtonColours, mixHexColors, neutralButtonFills, primaryButtonFills,
} from './palette';
import {
  appearanceIsLight,
  isLightBackground,
  resolveThemeAreas,
  readableSecondaryText,
  sidebarAppearanceFor,
  type SidebarAppearance,
  type ThemeColourSettings,
} from './sidebarAppearance';
import { isKnownArtworkId } from './artworks';
import { pagePanel } from './panelGlass';
import { useSystemIsLight } from './setupPreview';
import { resolveRoleCss, resolveRoleOverBase, rolesForAppearance } from './themeRoles';

/**
 * The sessions drawer's colors plus the few control tokens a form screen needs.
 * Every drawer token comes from `sidebarAppearanceFor` over the resolved sidebar colour.
 */
export type Appearance = SidebarAppearance & {
  /** A page's own background: see-through over the artwork the navigator draws behind it (`ArtPage.tsx`), else `background`. */
  page: string;
  /** The cards of a page: your sent messages' fill (`panelGlass.ts`), see-through over the artwork. `card` stays solid. */
  panel: string;
  /** The work area colour of the same appearance (chat, a theme-coloured terminal). */
  workArea: string;
  /** Text fields: one step above the page so the field edge reads. */
  input: string;
  /** A text field or small tile on a page: `input`, see-through over the artwork. */
  field: string;
  /** Off-state switch tracks, radio rings and slider tracks. */
  control: string;
  /** Off-state switch thumb. */
  controlThumb: string;
  /** A light page (dark ink), for fills that flip with the theme such as `destructiveButtonFills`. */
  light: boolean;
  /** Secondary text buttons: the neutral fill at rest and pressed (`neutralButtonFills`, no border). */
  neutralFill: string;
  neutralFillPressed: string;
  /** Primary text buttons: one step brighter than `neutralFill`, with `foreground` text (`primaryButtonFills`). */
  primaryFill: string;
  primaryFillPressed: string;
  /** The main button of a box or sheet: a solid fill and the label on it (`mainButtonColours`). */
  mainButton: string;
  mainButtonPressed: string;
  mainButtonText: string;
  /** Selected radios, switches and slider fills, and accent text: the sky accent, a deep blue-grey on a light page. */
  accent: string;
  accentForeground: string;
  danger: string;
  /** The destructive colour as designed (or set under the theme's roles), before `danger` makes it readable on every surface. */
  dangerHue: string;
  dangerFill: string;
  dangerFillPressed: string;
  attention: string;
  working: string;
  connected: string;
  sleeping: string;
};

/** The desktop's light Settings accent (`settings_accent`: #262626 mixed half with #174564). */
const LIGHT_ACCENT = mixHexColors('#262626', '#174564', 50);

let lastResolved: { key: string; appearance: Appearance } | null = null;

/**
 * Resolves the colour settings for one appearance into page colors.
 * Equal inputs return the same object so per-appearance style caches stay warm.
 */
export function resolveAppearance(settings: ThemeColourSettings, light: boolean, art = false): Appearance {
  const activeRoles = rolesForAppearance(settings.themeRoles, light);
  const key = JSON.stringify([
    light,
    art,
    settings.darkThemePreset,
    settings.lightThemePreset,
    settings.customSidebarTitlebarBackgroundTintColor,
    settings.customSidebarTitlebarLightBackgroundTintColor,
    settings.customSidebarTitlebarBackgroundDarknessPercent,
    settings.customSidebarTitlebarLightBackgroundLightnessPercent,
    settings.themeSidebarContrast,
    settings.themeWorkAreaContrast,
    settings.themeSidebarContrastLight,
    settings.themeWorkAreaContrastLight,
    activeRoles,
  ]);
  if (lastResolved !== null && lastResolved.key === key) return lastResolved.appearance;
  const areas = resolveThemeAreas(settings, light);
  const sidebar = sidebarAppearanceFor(areas.sidebar);
  // Desktop `theme_roles.rs` resolves every relative role (`base+N%`) against the appearance's work area base colour.
  const roleBase = areas.workArea;
  const card = resolveRoleOverBase(activeRoles.surface, light, roleBase) ?? sidebar.card;
  const controlSurface = resolveRoleOverBase(activeRoles.control, light, roleBase);
  const cardActive =
    resolveRoleOverBase(activeRoles.selection, light, roleBase) ??
    controlSurface ??
    sidebar.cardActive;
  const border = resolveRoleCss(activeRoles.border, light, roleBase) ?? sidebar.border;
  const fills = neutralButtonFills(light);
  const primaryFills = primaryButtonFills(light);
  const mainButton = mainButtonColours(light);
  const customDanger = resolveRoleOverBase(activeRoles.danger, light, roleBase);
  const dangerBase = customDanger ?? GhostexPalette.DANGER;
  const dangerFills = destructiveButtonFills(dangerBase, light);
  const filled = (...buttonFills: string[]) =>
    [sidebar.background, card].flatMap((base) => buttonFills.map((fill) => colorOver(fill, base)));
  /**
   * What the secondary and coloured text stands on. A primary button carries `foreground` only and a pressed fill lasts
   * for a tap: measured on those bright fills too, every grey and red came out as the same near-white (6bcada15).
   */
  const textSurfaces = [
    sidebar.background,
    card,
    cardActive,
    ...filled(fills.rest, dangerFills.rest),
    colorOver(BLOCKED_CARD_WASH, sidebar.background),
    colorOver(ATTENTION_ROW_WASH, sidebar.background),
    colorOver(VOICE_MEMORY_WASH, sidebar.background),
  ];
  // Keep the desktop's surfaces and fill alphas; honour explicit themeRoles text/accent while preserving readability.
  const baseForeground = resolveRoleOverBase(activeRoles.text, light, roleBase) ?? sidebar.foreground;
  const foreground = readableSecondaryText(baseForeground, light ? '#000000' : '#ffffff', [
    ...textSurfaces,
    ...filled(fills.pressed, primaryFills.rest, primaryFills.pressed, dangerFills.pressed),
  ]);
  const text = (designed: string) => readableSecondaryText(designed, foreground, textSurfaces);
  const baseMuted = resolveRoleOverBase(activeRoles.mutedText, light, roleBase) ?? sidebar.muted;
  const customAccent = resolveRoleOverBase(activeRoles.accent, light, roleBase);
  const accent = customAccent ?? text(light ? LIGHT_ACCENT : GhostexPalette.ACCENT);
  const accentForeground =
    customAccent !== null
      ? isLightBackground(accent)
        ? '#141518'
        : '#ffffff'
      : light
        ? GhostexPalette.FOREGROUND
        : GhostexPalette.ACCENT_FOREGROUND;
  const danger = text(dangerBase);
  const customSuccess = resolveRoleOverBase(activeRoles.success, light, roleBase);
  const customWarning = resolveRoleOverBase(activeRoles.warning, light, roleBase);
  const appearance: Appearance = {
    ...sidebar,
    card,
    page: art ? 'transparent' : sidebar.background,
    panel: pagePanel(activeRoles, light, roleBase, card, art),
    cardActive,
    border,
    foreground,
    muted: text(baseMuted),
    workArea: areas.workArea,
    input: controlSurface ?? mixHexColors(foreground, sidebar.background, 3),
    field: art ? colorWithOpacity(foreground, 7) : (controlSurface ?? mixHexColors(foreground, sidebar.background, 3)),
    control: mixHexColors(foreground, sidebar.background, 22),
    controlThumb: mixHexColors(foreground, sidebar.background, 75),
    light,
    neutralFill: fills.rest,
    neutralFillPressed: fills.pressed,
    primaryFill: primaryFills.rest,
    primaryFillPressed: primaryFills.pressed,
    mainButton: mainButton.rest,
    mainButtonPressed: mainButton.pressed,
    mainButtonText: mainButton.text,
    accent,
    accentForeground,
    danger,
    dangerHue: dangerBase,
    dangerFill: dangerFills.rest,
    dangerFillPressed: dangerFills.pressed,
    attention: text(customAccent ?? GhostexPalette.STATUS_ATTENTION),
    working: text(customWarning ?? GhostexPalette.STATUS_WORKING),
    connected: text(customSuccess ?? GhostexPalette.STATUS_CONNECTED),
    sleeping: text(GhostexPalette.STATUS_SLEEPING),
  };
  lastResolved = { key, appearance };
  return appearance;
}

/** Whether the app draws a still artwork behind its screens in this appearance. */
export function screenArtShown(
  settings: Pick<GhostexSettings, 'showHeaderArtworkBackdrop' | 'windowArt' | 'windowArtLight'>,
  light: boolean,
): boolean {
  return settings.showHeaderArtworkBackdrop && isKnownArtworkId(light ? settings.windowArtLight : settings.windowArt);
}

/** The colour keys of the settings, for a shallow store selector (the drawer, Settings and the chat read the same). */
export function themeColourSettings(settings: GhostexSettings): ThemeColourSettings {
  return {
    darkThemePreset: settings.darkThemePreset,
    lightThemePreset: settings.lightThemePreset,
    customSidebarTitlebarBackgroundTintColor: settings.customSidebarTitlebarBackgroundTintColor,
    customSidebarTitlebarLightBackgroundTintColor: settings.customSidebarTitlebarLightBackgroundTintColor,
    customSidebarTitlebarBackgroundDarknessPercent: settings.customSidebarTitlebarBackgroundDarknessPercent,
    customSidebarTitlebarLightBackgroundLightnessPercent: settings.customSidebarTitlebarLightBackgroundLightnessPercent,
    themeSidebarContrast: settings.themeSidebarContrast,
    themeWorkAreaContrast: settings.themeWorkAreaContrast,
    themeSidebarContrastLight: settings.themeSidebarContrastLight,
    themeWorkAreaContrastLight: settings.themeWorkAreaContrastLight,
    themeRoles: settings.themeRoles,
  };
}

/**
 * CDXC:Theming DECISION: the selected colours reach the settings screens. The theme colours paint every Settings page, the Extra Keys and Agent Hotkeys editors, their navigation headers and the sessions drawer with the same colors, and a change repaints the open page at once.
 *
 * CDXC:Theming WHY: The colours come from the desktop's model (the phone copies the Mac app's theme functions): the saved appearance (System follows the device) picks the dark or light colour settings, and the drawer reads this same hook instead of a second resolver.
 */
export function useAppearance(): Appearance {
  const theme = useSettingsStore(useShallow(({ settings }) => themeColourSettings(settings)));
  const light = useAppearanceIsLight();
  const art = useSettingsStore(({ settings }) => screenArtShown(settings, light));
  return useMemo(() => resolveAppearance(theme, light, art), [theme, light, art]);
}

/**
 * Whether the saved appearance is light (System follows the device, or the Themes page's preview, ./setupPreview.ts): `useAppearance().light` without resolving the
 * colours, for the many Sessions list rows that only pick their ink by it (rows.tsx `useSidebarInk`).
 */
export function useAppearanceIsLight(): boolean {
  const sidebarTheme = useSettingsStore((state) => state.settings.sidebarTheme);
  return appearanceIsLight(sidebarTheme, useSystemIsLight());
}
