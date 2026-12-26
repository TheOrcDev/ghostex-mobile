/**
 * The native chat's tones and type: the transcript, the composer and its sheets, and the cards all read this one
 * object (`useTranscriptTheme`), so the whole screen follows the chat's appearance together.
 *
 * Each value is the desktop's `ChatAppearance` (apps/desktop/src/app/native_chat/appearance.rs). Text, status and
 * control roles are fixed per appearance; the surfaces (page, bubble, cards, composer, menus) are the desktop's
 * steps off the chat's own work-area colour, so a theme's colour carries into all of them. Over the phone's former
 * fixed backgrounds (`#0e0e0e` dark, `#fdfdfd` light) the steps land on the values the phone drew before.
 *
 * CDXC:Theming WHY: the phone copies the Mac app's theme functions. The chat's appearance is the
 * Mac's Chat theme (Follow app, System, Light, Dark) and its colours come from the same resolver as Settings.
 */

import { useMemo } from 'react';
import { type ImageStyle, Platform, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { useSettingsStore, type GhostexSettings } from '../../../settings/store';
import { colorOver, colorWithOpacity, destructiveButtonFills, mainButtonColours, mixHexColors, neutralButtonFills, primaryButtonFills } from '../../../theme/palette';
import {
  contentIsLight,
  isLightBackground,
  readableSecondaryText,
  resolveThemeAreas,
  stepTowardHex,
  type ContentColorScheme,
  type SidebarThemeSetting,
  type ThemeColourSettings,
} from '../../../theme/sidebarAppearance';
import { systemIsLightNow, useSystemIsLight } from '../../../theme/setupPreview';
import { resolveRoleCss, resolveRoleOverBase, rolesForAppearance } from '../../../theme/themeRoles';
import { chatBoxMatchesMessages, glassStrength, pagePanel } from '../../../theme/panelGlass';
import { screenArtShown, themeColourSettings } from '../../../theme/useAppearance';

export type TranscriptTheme = {
  light: boolean;
  background: string;
  foreground: string;
  /** Icons, disclosure headings, the user bubble's text (`--chat-primary-foreground`). */
  primary: string;
  /** The answer's running prose. */
  prose: string;
  controlPrimary: string;
  muted: string;
  cardMuted: string;
  border: string;
  /** Tool bodies and file cards (and the user bubble before `userBubble`). */
  input: string;
  /**
   * Your message's bubble: a soft blue tint over the chat background, so your own messages are found at a glance.
   * CDXC:SessionChat 2026-11-15 DECISION (issue #618, Q3270 A): "my own message bubble is nearly the same grey as the
   * background"; the user picked stronger headings plus a soft blue bubble for their own messages.
   */
  userBubble: string;
  /**
   * Your bubble and the chat box as see-through fills (the Your messages and Chat box colours with their own opacity),
   * drawn instead of `userBubble` and `composerBackground` while the theme's artwork shows behind the chat
   * (`useChatGlassFills`). The opaque ones stay for the contrast maths.
   */
  userBubbleGlass: string;
  composerGlass: string;
  /** The chat box's opaque fill, without an artwork behind it. */
  composerSolid: string;
  /** The cards that stand in the chat: your bubble's fill, see-through while an artwork shows behind the chat. */
  panel: string;
  cardBackground: string;
  error: string;
  /** Inline code chips. */
  inlineCodeSurface: string;
  inlineCodeBorder: string;
  /**
   * Reference colours in the transcript, by kind: `transcript` in `reference-visual.json`, the same
   * brighter set the GPUI transcript uses (see `presentations` in native_chat/markdown_links.rs).
   */
  link: {
    url: string;
    file: string;
    folder: string;
    image: string;
    skill: string;
    comment: string;
    message: string;
    boost: string;
    /** A question pointed at (`questionRef`, the answer pills' pink) and a Live page (`pageRef`, a message's blue). */
    questionRef: string;
    pageRef: string;
    /** Words quoted from a message (`quote`, the file pills' colour; core `composer/quote_pills.rs`). */
    quote: string;
  };
  alert: { note: string; tip: string; important: string; warning: string; caution: string };
  diff: { added: string; removed: string; addedRow: string; removedRow: string; rail: string; border: string };
  /** A pressed row. */
  pressed: string;
  /** Behind each occurrence of the query in a matched row's text, and behind the selected one. */
  searchMatch: string;
  searchMatchActive: string;

  /** Hairlines of choice rows and card buttons (`control_border`), and of inputs (`input_border`). */
  controlBorder: string;
  inputBorder: string;
  /**
   * The status card's panel and its footer band (`card_panel`, `card_footer`), and the rows inside a
   * card such as a question's options and note box (`card_row`).
   *
   * CDXC:Theming 2026-10-11 DECISION:
   * User: every chat card is as dark as the page question cards ("yellow + dark all"). Dark mode lifts the panel 3.5%, the rows 1.5% and the footer 2.5% toward white off the background (#161616 / #121212 / #141414 over #0e0e0e), replacing 7% / 3% / 3.3%; light mode is unchanged and its rows keep the input tone.
   * SEE-ALSO: apps/desktop/src/app/native_chat/appearance.rs (the same rule), server/src/visual_pages/kit.rs (the page question cards).
   */
  cardPanel: string;
  cardRow: string;
  cardFooter: string;
  /** A focused field's edge, and the glow around it (`border-ring`, ring at 20%). */
  ring: string;
  ringGlow: string;
  /** The theme accent (`theme_accent_for_variant`), used by the account-switch card. */
  accent: string;
  /** A pressed card, card header or choice. */
  pressedFill: string;
  /**
   * Every secondary text button in the chat's cards, sheets and dialogs: the neutral fill at rest
   * and pressed, no border (`neutralButtonFills`, CDXC:AppModal 2026-10-14 on the desktop's
   * `neutral_button_fills`). Destructive ones (Delete, Remove) take `destructiveFill`, a tint of `error`.
   */
  neutralFill: string;
  neutralFillPressed: string;
  primaryFill: string;
  primaryFillPressed: string;
  /** The main button of a chat popup or sheet (`mainButtonColours`). */
  mainButton: string;
  mainButtonPressed: string;
  mainButtonText: string;
  destructiveFill: string;
  destructiveFillPressed: string;
  /** A selected choice's fill and border (`control_primary` at 10% / 30%). */
  selectedFill: string;
  selectedBorder: string;
  /** The inset well a command or a terminal excerpt sits in. */
  wellFill: string;
  wellBorder: string;
  /** The dimmer behind a modal over the chat (the subagent viewer, the account switch). */
  modalBackdrop: string;
  /** The dimmer behind a composer sheet. */
  sheetBackdrop: string;
  /** The async question dot and spinner ring. */
  asyncDot: string;
  asyncSpinner: string;
  /** The composer card and its border. */
  composerBackground: string;
  composerBorder: string;
  /** Menus, sheets and popovers (`--popover`), their hairline, ink and a pressed row. */
  menu: string;
  menuBorder: string;
  menuForeground: string;
  controlPressed: string;
  grabber: string;
  /** Placeholder text in every field. */
  placeholder: string;
  /** A starred model or prompt. */
  star: string;
  /** Send and Stop (`send_control.rs`; the light pair is the React chat's user decision). */
  send: { fill: string; ink: string; stopFill: string; stopInk: string; stopBorder: string };
  /**
   * Composer reference pill tints: the same brighter set as `link`.
   *
   * CDXC:SessionChat 2026-09-27 DECISION:
   * User: the phone composer's reference pills take the transcript's brighter reference colours. The GPUI composer still uses the dimmer `colors` from `reference-visual.json`.
   */
  reference: Record<string, string>;
  /** The account-switch card's raised surface and its tiles (`account_switch_card.rs`). */
  floatingSurface: string;
  floatingTile: string;
  /** The new-session welcome's agent mark card (card background 12% toward the foreground). */
  markCard: string;
  /** The context meter ring (`context_meter.rs`). */
  meterTrack: string;
  meterFill: string;
  /** The foreground at an alpha: hairlines, washes and quiet fills that must flip with the theme. */
  ink(alpha: number): string;
  /** The muted text colour at an alpha. */
  mutedInk(alpha: number): string;
};

/** The surfaces stepped off the chat's work-area colour (`chatSurfaces`); every other value is fixed per appearance. */
type ChatSurfaceKey =
  | 'background'
  | 'input'
  | 'userBubble'
  | 'border'
  | 'cardBackground'
  | 'cardPanel'
  | 'cardRow'
  | 'cardFooter'
  | 'composerBackground'
  | 'composerBorder'
  | 'controlBorder'
  | 'inputBorder'
  | 'menu'
  | 'wellFill'
  | 'floatingSurface'
  | 'floatingTile'
  | 'markCard';

type ChatRoles = Omit<TranscriptTheme, ChatSurfaceKey | 'userBubbleGlass' | 'composerGlass' | 'composerSolid' | 'panel'>;

const DARK: ChatRoles = {
  light: false,
  foreground: '#fcfcfc',
  primary: '#b4b8c0',
  prose: '#b4b8c0',
  controlPrimary: '#e5e5e5',
  muted: '#9e9e9e',
  cardMuted: '#b4b8bf',
  error: '#ef9999',
  inlineCodeSurface: '#282828',
  inlineCodeBorder: 'rgba(252,252,252,0.18)',
  link: {
    url: '#6cb4ff',
    file: '#9dbcf0',
    folder: '#e3c283',
    image: '#8ed8ab',
    skill: '#a3d9bd',
    comment: '#b4c3ef',
    message: '#7dd3fc',
    boost: '#fbbf24',
    questionRef: '#f472b6',
    pageRef: '#7dd3fc',
    quote: '#9dbcf0',
  },
  alert: { note: '#51a2ff', tip: '#00d492', important: '#c27aff', warning: '#fe9a00', caution: '#ff6467' },
  diff: {
    added: '#94caaa',
    removed: '#e5a0a4',
    addedRow: 'rgba(34,197,94,0.12)',
    removedRow: 'rgba(239,68,68,0.12)',
    rail: 'rgba(158,158,158,0.7)',
    border: 'rgba(158,158,158,0.2)',
  },
  pressed: 'rgba(252,252,252,0.05)',
  searchMatch: 'rgba(250,204,21,0.3)',
  searchMatchActive: 'rgba(249,115,22,0.6)',
  ring: '#737373',
  ringGlow: 'rgba(115,115,115,0.20)',
  accent: '#86d3f8',
  pressedFill: 'rgba(252,252,252,0.06)',
  neutralFill: neutralButtonFills(false).rest,
  neutralFillPressed: neutralButtonFills(false).pressed,
  primaryFill: primaryButtonFills(false).rest,
  primaryFillPressed: primaryButtonFills(false).pressed,
  mainButton: mainButtonColours(false).rest,
  mainButtonPressed: mainButtonColours(false).pressed,
  mainButtonText: mainButtonColours(false).text,
  destructiveFill: destructiveButtonFills('#ef9999', false).rest,
  destructiveFillPressed: destructiveButtonFills('#ef9999', false).pressed,
  selectedFill: 'rgba(229,229,229,0.10)',
  selectedBorder: 'rgba(229,229,229,0.30)',
  wellBorder: 'rgba(255,255,255,0.05)',
  modalBackdrop: 'rgba(0,0,0,0.58)',
  sheetBackdrop: 'rgba(0,0,0,0.5)',
  asyncDot: '#f472b6',
  asyncSpinner: '#d99a62',
  menuBorder: 'rgba(255,255,255,0.10)',
  menuForeground: '#fcfcfc',
  controlPressed: 'rgba(252,252,252,0.08)',
  grabber: 'rgba(255,255,255,0.22)',
  placeholder: 'rgba(158,158,158,0.6)',
  star: '#f6c945',
  send: {
    fill: '#e5e5e5',
    ink: '#171717',
    stopFill: 'transparent',
    stopInk: '#fcfcfc',
    stopBorder: 'rgba(255,255,255,0.14)',
  },
  reference: {
    file: '#9dbcf0',
    folder: '#e3c283',
    image: '#8ed8ab',
    skill: '#a3d9bd',
    url: '#6cb4ff',
    sideChat: '#bdb2f5',
    comment: '#b4c3ef',
    session: '#e4e4e7',
    // A board mention's own tint (`board` in reference-visual.json's `transcript`, desktop `board_mention_link`).
    board: '#5ccfc4',
    // A Boost (`boost` in reference-visual.json's `transcript`, core `extras/boosts.rs`).
    boost: '#fbbf24',
    // A question and a Live page pointed at (`questionRef`, `pageRef` in reference-visual.json's `transcript`).
    questionRef: '#f472b6',
    pageRef: '#7dd3fc',
    quote: '#9dbcf0',
  },
  meterTrack: 'rgba(158,158,158,0.24)',
  meterFill: '#b9b9b9',
  ink: (alpha) => `rgba(252,252,252,${alpha})`,
  mutedInk: (alpha) => `rgba(158,158,158,${alpha})`,
};

const LIGHT: ChatRoles = {
  light: true,
  foreground: '#27272a',
  primary: '#27272a',
  prose: '#4d4d50',
  controlPrimary: '#18181b',
  muted: '#71717b',
  cardMuted: '#71717b',
  error: '#c53030',
  inlineCodeSurface: '#efefef',
  inlineCodeBorder: 'rgba(39,39,42,0.16)',
  link: {
    url: '#1447e6',
    file: '#3f6aa8',
    folder: '#93631a',
    image: '#2a7d4c',
    skill: '#3d7458',
    comment: '#4b5c99',
    message: '#0369a1',
    boost: '#a16207',
    questionRef: '#be185d',
    pageRef: '#0369a1',
    quote: '#3f6aa8',
  },
  alert: { note: '#1447e6', tip: '#009966', important: '#9810fa', warning: '#e17100', caution: '#e7000b' },
  diff: {
    added: '#16803d',
    removed: '#c53030',
    addedRow: 'rgba(34,197,94,0.12)',
    removedRow: 'rgba(239,68,68,0.12)',
    rail: '#e5e5e5',
    border: '#e5e5e5',
  },
  pressed: 'rgba(0,0,0,0.04)',
  searchMatch: 'rgba(250,204,21,0.45)',
  searchMatchActive: 'rgba(249,115,22,0.45)',
  ring: '#9f9fa9',
  ringGlow: 'rgba(159,159,169,0.20)',
  accent: '#262626',
  pressedFill: '#f5f5f5',
  neutralFill: neutralButtonFills(true).rest,
  neutralFillPressed: neutralButtonFills(true).pressed,
  primaryFill: primaryButtonFills(true).rest,
  primaryFillPressed: primaryButtonFills(true).pressed,
  mainButton: mainButtonColours(true).rest,
  mainButtonPressed: mainButtonColours(true).pressed,
  mainButtonText: mainButtonColours(true).text,
  destructiveFill: destructiveButtonFills('#c53030', true).rest,
  destructiveFillPressed: destructiveButtonFills('#c53030', true).pressed,
  selectedFill: 'rgba(24,24,27,0.10)',
  selectedBorder: 'rgba(24,24,27,0.30)',
  wellBorder: '#e5e5e5',
  modalBackdrop: 'rgba(0,0,0,0.38)',
  sheetBackdrop: 'rgba(0,0,0,0.3)',
  asyncDot: '#f472b6',
  asyncSpinner: '#d99a62',
  menuBorder: 'rgba(0,0,0,0.12)',
  menuForeground: '#292929',
  controlPressed: 'rgba(41,41,41,0.06)',
  grabber: 'rgba(0,0,0,0.18)',
  placeholder: 'rgba(113,113,123,0.6)',
  star: '#d97706',
  send: { fill: '#7db8fb', ink: '#ffffff', stopFill: '#f6b5b5', stopInk: '#7a2929', stopBorder: 'transparent' },
  reference: {
    file: '#3f6aa8',
    folder: '#93631a',
    image: '#2a7d4c',
    skill: '#3d7458',
    url: '#1447e6',
    sideChat: '#5a4ab0',
    comment: '#4b5c99',
    session: '#27272a',
    board: '#0f766e',
    boost: '#a16207',
    questionRef: '#be185d',
    pageRef: '#0369a1',
    quote: '#3f6aa8',
  },
  meterTrack: 'rgba(85,85,92,0.24)',
  meterFill: '#8b8b8b',
  ink: (alpha) => `rgba(39,39,42,${alpha})`,
  mutedInk: (alpha) => `rgba(113,113,123,${alpha})`,
};

/** Your bubble's tint (`userBubble`): a calm blue, lighter over a dark chat so it reads as blue, not navy. */
const USER_BUBBLE_BLUE = '#3b82f6';
const USER_BUBBLE_BLUE_DARK = '#4a90d9';

/** The blue tint over `background`: 30% over a dark one, 12% over a light one (the chat's `userBubble`, and the demo chat's). */
export function userBubbleTint(background: string, light: boolean): string {
  return light
    ? mixHexColors(USER_BUBBLE_BLUE, background, 12)
    : mixHexColors(USER_BUBBLE_BLUE_DARK, background, 30);
}

/**
 * The surfaces over the chat's work-area colour `background` (`ChatAppearance::resolve`): dark fills step toward
 * white, light ones toward black, and the light composer and cards a little toward white; menus take the sidebar
 * menu colour of the same appearance (`menu`). The account-switch card's surface and tiles follow
 * `account_switch_card.rs`; the welcome's mark card is the card background 12% toward the foreground.
 */
function chatSurfaces(roles: ChatRoles, background: string, menu: string): Pick<TranscriptTheme, ChatSurfaceKey> {
  const light = roles.light;
  const up = (amount: number): string => stepTowardHex(background, true, amount);
  const down = (amount: number): string => stepTowardHex(background, false, amount);
  const lifted = (dark: number, lightAmount: number): string => (light ? down(lightAmount) : up(dark));
  const cardBackground = light ? up(0.3) : background;
  const cardPanel = up(light ? 0.6 : 0.035);
  const composerBackground = up(light ? 0.3 : 0.03);
  const floatingSurface = light ? cardPanel : composerBackground;
  return {
    background,
    input: lifted(0.03, 0.032),
    // A blue 30% over a dark background, 12% over a light one; a background that is not `#rrggbb` keeps the grey bubble.
    userBubble: !/^#[0-9a-f]{6}$/iu.test(background.trim())
      ? lifted(0.03, 0.032)
      : userBubbleTint(background, light),
    border: lifted(0.062, 0.095),
    cardBackground,
    cardPanel,
    cardRow: lifted(0.015, 0.032),
    cardFooter: up(light ? 0.1 : 0.025),
    composerBackground,
    composerBorder: lifted(0.08, 0.067),
    controlBorder: light ? down(0.095) : 'rgba(255,255,255,0.06)',
    inputBorder: light ? down(0.095) : 'rgba(255,255,255,0.08)',
    menu,
    wellFill: light ? '#f7f7f7' : colorWithOpacity(background, 70),
    floatingSurface,
    floatingTile: light ? stepTowardHex(floatingSurface, false, 0.035) : stepTowardHex(floatingSurface, true, 0.04),
    markCard: mixHexColors(roles.foreground, cardBackground, 12),
  };
}

/** How solid a role's colour is (1 for an opaque one, or none). */
function cssAlpha(css: string | null): number {
  const alpha = /^rgba\(.*,\s*([\d.]+)\s*\)$/u.exec(css ?? '')?.[1];
  return alpha === undefined ? 1 : Number(alpha);
}

/** What the chat's colours read from the settings. */
type ChatThemeSettings = ThemeColourSettings & {
  sidebarTheme: SidebarThemeSetting;
  sessionChatTheme: ContentColorScheme;
};

function chatThemeSettings(settings: GhostexSettings): ChatThemeSettings {
  return {
    ...themeColourSettings(settings),
    sidebarTheme: settings.sidebarTheme,
    sessionChatTheme: settings.sessionChatTheme,
  };
}

/**
 * The few chat themes in use, newest last: the same inputs return the same object, so the per-theme style sheets
 * stay warm, while a Colourfulness drag does not keep every intermediate theme alive.
 */
const themes = new Map<string, TranscriptTheme>();
const KEPT_THEMES = 4;

/** The chat theme for `settings` with the chat drawn light or dark (`light`). */
export function transcriptThemeFor(settings: ThemeColourSettings, light: boolean, art = false): TranscriptTheme {
  const areas = resolveThemeAreas(settings, light);
  const activeRoles = rolesForAppearance(settings.themeRoles, light);
  const key = JSON.stringify([light, art, areas.workArea, areas.menu, activeRoles]);
  let theme = themes.get(key);
  if (theme === undefined) {
    const roles = light ? LIGHT : DARK;
    const baseSurfaces = chatSurfaces(roles, areas.workArea, areas.menu);
    const roleOver = (value: string | undefined): string | null => resolveRoleOverBase(value, light, areas.workArea);
    const roleCss = (value: string | undefined): string | null => resolveRoleCss(value, light, areas.workArea);

    const surfaceOverride = roleOver(activeRoles.surface);
    const controlOverride = roleOver(activeRoles.control);
    const menuOverride = roleOver(activeRoles.menu);
    const userMessageOverride = roleOver(activeRoles.userMessage);
    const chatBoxOverride = roleOver(activeRoles.chatBox);
    const codeBlockOverride = roleOver(activeRoles.codeBlock);
    const borderOverride = roleCss(activeRoles.border);

    const surfaces: Pick<TranscriptTheme, ChatSurfaceKey> = {
      ...baseSurfaces,
      ...(userMessageOverride !== null ? { userBubble: userMessageOverride } : {}),
      ...(chatBoxOverride !== null
        ? {
            composerBackground: chatBoxOverride,
            ...(!light
              ? {
                  floatingSurface: chatBoxOverride,
                  floatingTile: stepTowardHex(chatBoxOverride, true, 0.04),
                }
              : {}),
          }
        : {}),
      ...(surfaceOverride !== null
        ? {
            cardBackground: surfaceOverride,
            cardPanel: surfaceOverride,
            ...(light
              ? {
                  floatingSurface: surfaceOverride,
                  floatingTile: stepTowardHex(surfaceOverride, false, 0.035),
                }
              : {}),
          }
        : {}),
      ...(controlOverride !== null ? { input: controlOverride, cardRow: controlOverride } : {}),
      ...(menuOverride !== null ? { menu: menuOverride } : {}),
      ...(borderOverride !== null
        ? {
            border: borderOverride,
            controlBorder: borderOverride,
            inputBorder: borderOverride,
            composerBorder: borderOverride,
          }
        : {}),
      ...(codeBlockOverride !== null ? { wellFill: codeBlockOverride } : {}),
    };

    const customAccent = roleOver(activeRoles.accent);
    const customLink = roleOver(activeRoles.link) ?? customAccent;
    const customText = roleOver(activeRoles.text);
    const customMuted = roleOver(activeRoles.mutedText);
    const customError = roleOver(activeRoles.danger);
    const customSuccess = roleOver(activeRoles.success);
    const customWarning = roleOver(activeRoles.warning);
    const customFocusRing = roleOver(activeRoles.focusRing) ?? customAccent;

    const inlineCodeSurface = codeBlockOverride ?? controlOverride ?? roles.inlineCodeSurface;
    const errorBase = customError ?? roles.error;
    const destructiveFills = destructiveButtonFills(errorBase, light);

    const backgrounds = [
      surfaces.background, surfaces.input, surfaces.cardBackground, surfaces.cardPanel, surfaces.cardRow,
      surfaces.cardFooter, surfaces.composerBackground, surfaces.menu, surfaces.floatingSurface,
      surfaces.floatingTile, surfaces.markCard, inlineCodeSurface,
      colorOver(roles.neutralFill, surfaces.cardPanel),
      colorOver(roles.neutralFillPressed, surfaces.cardPanel),
      colorOver(destructiveFills.rest, surfaces.cardPanel),
      colorOver(destructiveFills.pressed, surfaces.cardPanel),
      colorOver(roles.selectedFill, surfaces.cardPanel),
    ];
    const foreground = readableSecondaryText(
      customText ?? roles.foreground,
      light ? '#000000' : '#ffffff',
      backgrounds,
    );
    const text = (designed: string) => readableSecondaryText(designed, foreground, backgrounds);
    const accent = customAccent ?? roles.accent;
    const send =
      customAccent !== null
        ? {
            ...roles.send,
            fill: customAccent,
            ink: isLightBackground(customAccent) ? '#141518' : '#ffffff',
          }
        : roles.send;

    const userBubbleGlass = glassStrength(roleCss(activeRoles.userMessage) ?? surfaces.userBubble, light);
    // A theme that names no colour for your messages keeps its own chat box, not the default bubble's blue.
    const boxMatches = activeRoles.userMessage !== undefined && chatBoxMatchesMessages(activeRoles);
    theme = {
      ...roles,
      ...surfaces,
      userBubbleGlass,
      // The chat box looks as your messages do, unless you chose its colour yourself (`panelGlass.ts`).
      composerGlass: boxMatches
        ? userBubbleGlass
        : glassStrength(
            roleCss(activeRoles.chatBox) ??
              colorWithOpacity(surfaces.composerBackground, cssAlpha(roleCss(activeRoles.userMessage)) * 100),
            light,
          ),
      composerSolid: boxMatches ? surfaces.userBubble : surfaces.composerBackground,
      panel: pagePanel(activeRoles, light, areas.workArea, surfaces.cardPanel, art),
      foreground,
      accent,
      send,
      inlineCodeSurface,
      destructiveFill: destructiveFills.rest,
      destructiveFillPressed: destructiveFills.pressed,
      primary: text(customText ?? roles.primary),
      prose: text(customText ?? roles.prose),
      controlPrimary: text(customText ?? roles.controlPrimary),
      muted: text(customMuted ?? roles.muted),
      cardMuted: text(customMuted ?? roles.cardMuted),
      error: text(errorBase),
      menuForeground: text(customText ?? roles.menuForeground),
      placeholder: text(colorOver(roles.placeholder, surfaces.composerBackground)),
      ring: customFocusRing ?? roles.ring,
      ringGlow: customFocusRing !== null ? colorWithOpacity(customFocusRing, 20) : roles.ringGlow,
      link: {
        url: text(customLink ?? roles.link.url),
        file: text(roles.link.file),
        folder: text(roles.link.folder),
        image: text(roles.link.image),
        skill: text(roles.link.skill),
        comment: text(roles.link.comment),
        message: text(customAccent ?? roles.link.message),
        boost: text(roles.link.boost),
        questionRef: text(roles.link.questionRef),
        pageRef: text(customAccent ?? roles.link.pageRef),
        quote: text(roles.link.quote),
      },
      alert: {
        note: text(customLink ?? roles.alert.note),
        tip: text(customSuccess ?? roles.alert.tip),
        important: text(roles.alert.important),
        warning: text(customWarning ?? roles.alert.warning),
        caution: text(customError ?? roles.alert.caution),
      },
      diff: {
        ...roles.diff,
        added: text(customSuccess ?? roles.diff.added),
        removed: text(customError ?? roles.diff.removed),
      },
      reference: Object.fromEntries(Object.entries(roles.reference).map(([refKey, value]) => [refKey, text(value)])),
    };
    if (themes.size >= KEPT_THEMES) themes.delete(themes.keys().next().value!);
  } else {
    themes.delete(key);
  }
  themes.set(key, theme);
  return theme;
}

/** Whether the chat draws light now, outside React (the page links opened from the chat follow it). */
export function chatIsLightNow(): boolean {
  return contentIsLight(useSettingsStore.getState().settings, 'sessionChatTheme', systemIsLightNow());
}

/** The current chat theme, read outside React hooks (for safe fallbacks outside a transcript provider). */
export function currentTranscriptTheme(): TranscriptTheme {
  const { settings } = useSettingsStore.getState();
  const light = chatIsLightNow();
  return transcriptThemeFor(themeColourSettings(settings), light, screenArtShown(settings, light));
}

/**
 * The chat theme for the current settings: Chat theme (Follow app, System, Light, Dark) over the
 * app's colours. Pass `forceLight` when rendering chat text components on a fixed-appearance
 * surface (such as the always-dark remote screen viewer) so light chat ink never lands on a dark
 * card.
 */
export function useTranscriptTheme(forceLight?: boolean): TranscriptTheme {
  const settings = useSettingsStore(useShallow(({ settings }) => chatThemeSettings(settings)));
  const systemLight = useSystemIsLight();
  const light = forceLight ?? contentIsLight(settings, 'sessionChatTheme', systemLight);
  const art = useSettingsStore((state) => screenArtShown(state.settings, light));
  return useMemo(() => transcriptThemeFor(settings, light, art), [settings, light, art]);
}

/**
 * A style sheet built from the chat theme, created once per theme: `const useStyles =
 * themedStyles((t) => ({ ... }))` at module scope, then `const styles = useStyles()` in a component. A sheet lives as
 * long as its theme object. Pass an explicit `themeOverride` when rendering on a fixed-appearance surface.
 */
export function themedStyles<T extends { [P in keyof T]: ViewStyle | TextStyle | ImageStyle }>(
  build: (theme: TranscriptTheme) => T,
): (themeOverride?: TranscriptTheme) => T {
  const sheets = new WeakMap<TranscriptTheme, T>();
  const sheetFor = (theme: TranscriptTheme): T => {
    let sheet = sheets.get(theme);
    if (sheet === undefined) {
      sheet = StyleSheet.create(build(theme));
      sheets.set(theme, sheet);
    }
    return sheet;
  };
  return (themeOverride?: TranscriptTheme) => {
    const current = useTranscriptTheme();
    return sheetFor(themeOverride ?? current);
  };
}

/** The transcript's one prose size and its leading (React: `0.875rem` at `1.625`). */
export const PROSE_SIZE = 14;
export const PROSE_LINE = 22.75;
/** Code inside prose and tool bodies (`--chat-code-size: 0.9em`). */
export const CODE_SIZE = 12.6;
export const CODE_LINE = 20.5;
export const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** The space between the parts of one message row (desktop `MESSAGE_PART_GAP` in transcript.rs). */
export const MESSAGE_PART_GAP = 8;

/** The slot of a chevron or glyph that stands at a row's left (React's `--chat-marker-*`). */
export const MARKER_INSET = 2;
export const MARKER_SLOT = 16;
