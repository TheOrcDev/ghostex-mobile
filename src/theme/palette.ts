/** A filled button's background at rest and while pressed. */
export type ButtonFills = { rest: string; pressed: string };

/**
 * The neutral filled button every secondary text button uses: a wash of the ink (white in dark,
 * black in light) over whatever it sits on, with no border.
 *
 * CDXC:AppModal 2026-10-14 SEE-ALSO: `neutral_button_fills` and `destructive_button_fills` in apps/desktop/src/app/window/native_modal_kit/palette.rs hold the user's decision (no outline buttons, always filled) and the same alphas.
 */
export function neutralButtonFills(light: boolean): ButtonFills {
  return light
    ? { rest: 'rgba(0,0,0,0.07)', pressed: 'rgba(0,0,0,0.15)' }
    : { rest: 'rgba(255,255,255,0.10)', pressed: 'rgba(255,255,255,0.18)' };
}

/**
 * The neutral filled primary button: one step brighter/stronger than `neutralButtonFills`, with normal foreground text.
 * Matches desktop `primary_button_fills_for` in apps/desktop/src/app/window/native_modal_kit/palette.rs.
 */
export function primaryButtonFills(light: boolean): ButtonFills {
  return light
    ? { rest: 'rgba(0,0,0,0.16)', pressed: 'rgba(0,0,0,0.26)' }
    : { rest: 'rgba(255,255,255,0.20)', pressed: 'rgba(255,255,255,0.32)' };
}

/** The main button of a box or sheet: a solid fill and the ink on it. */
export type MainButtonColours = ButtonFills & { text: string };

/**
 * The one main button of a box or sheet (Save, Add, Turn on): the ink colour as a solid fill, with the page's colour as
 * its label.
 *
 * CDXC:PhoneDialogs 2026-12-24 DECISION: User picked "White main button" from the pictures: the main button of every phone box is white with a near-black label, so it stands out at once from Cancel. On a light theme it turns around: near-black with a light label. Delete and Stop never take it (`DialogParts.tsx`).
 */
export function mainButtonColours(light: boolean): MainButtonColours {
  return light
    ? { rest: '#18181b', pressed: '#3f3f46', text: '#fafafa' }
    : { rest: '#fafafa', pressed: '#d4d4d8', text: '#18181b' };
}

/** The filled destructive button (Remove, Delete): a tint of the destructive colour under its label. */
export function destructiveButtonFills(destructive: string, light: boolean): ButtonFills {
  return light
    ? { rest: colorWithOpacity(destructive, 10), pressed: colorWithOpacity(destructive, 22) }
    : { rest: colorWithOpacity(destructive, 18), pressed: colorWithOpacity(destructive, 32) };
}

/**
 * GhostexPalette design tokens.
 * Source of truth: docs/specs/sessions-drawer.md §0.
 */
export const GhostexPalette = {
  /** Page, navigation header, drawer + dialog surface; pill chip fill. */
  BACKGROUND: '#0B0B0B',
  /** Primary text, icons. */
  FOREGROUND: '#FAFAFA',
  /** Secondary text, headers, empty rows. */
  MUTED: '#B5B5B5',
  /** 1dp strokes on cards/pills (white 14%). */
  BORDER: 'rgba(255,255,255,0.14)',
  /** Session row bg (inactive). */
  CARD: '#191919',
  /** Active row fill, state cards, buttons. */
  CARD_ACTIVE: '#262626',
  /** Inputs: one step above the page so the field edge reads. */
  INPUT_BACKGROUND: '#141414',
  /** Accent: active-row stroke, focused dot, selection highlights (never buttons). */
  ACCENT: '#7DD3FC',
  /** Contrasting ink over ACCENT highlights. */
  ACCENT_FOREGROUND: '#181818',
  /** Destructive labels. */
  DANGER: '#E85C5C',
  /** Secondary text buttons: the neutral fill at rest and pressed (`neutralButtonFills`). */
  NEUTRAL_FILL: neutralButtonFills(false).rest,
  NEUTRAL_FILL_PRESSED: neutralButtonFills(false).pressed,
  /** Primary text buttons: one step brighter than `NEUTRAL_FILL` (`primaryButtonFills`). */
  PRIMARY_FILL: primaryButtonFills(false).rest,
  PRIMARY_FILL_PRESSED: primaryButtonFills(false).pressed,
  /** Destructive text buttons: a tint of DANGER at rest and pressed (`destructiveButtonFills`). */
  DANGER_FILL: destructiveButtonFills('#E85C5C', false).rest,
  DANGER_FILL_PRESSED: destructiveButtonFills('#E85C5C', false).pressed,
  /** Attention + done dot (blue, NOT green). Matches desktop --attention-dot. */
  STATUS_ATTENTION: '#95D7F6',
  /** Working dot (amber). Matches the desktop session-card working dot. */
  STATUS_WORKING: '#FFB454',
  /** Sleep icon/dot tint. */
  STATUS_SLEEPING: '#6E7684',
  /** Connected service status. */
  STATUS_CONNECTED: '#63D17A',
  /** Error dot (red). Matches desktop lifecycle-error dot. */
  STATUS_ERROR: '#FF6B6B',
  /** Terminal surface background fallback ("Aizen Dark" port later). */
  TERMINAL_BACKGROUND: '#000000',
} as const;

/**
 * The Befehlspad over the terminal (the designs): light glass keys
 * that keep the terminal readable behind them, the accent when open or pressed, the key bar's one-shot blue and
 * locked purple for modifiers, and the keyboard-coloured panel of a layer in the keyboard's place.
 */
export const CommandPadPalette = {
  GLASS: 'rgba(255,255,255,0.17)',
  GLASS_STRONG: 'rgba(255,255,255,0.25)',
  GLASS_PRESSED: 'rgba(255,255,255,0.34)',
  GLASS_LINE: 'rgba(255,255,255,0.16)',
  /** With Reduce Transparency on: the glass as a solid fill at rest, for Enter, and pressed. */
  GLASS_OPAQUE: '#3A3A3C',
  GLASS_OPAQUE_STRONG: '#48484A',
  GLASS_OPAQUE_PRESSED: '#5A5A5E',
  /** The face of a disabled control on the solid backplate (the backplate itself stays opaque). */
  FACE_DISABLED: 'rgba(250,250,250,0.4)',
  ACTIVE_FILL: 'rgba(125,211,252,0.24)',
  MODIFIER_ONE_SHOT: '#007AFF',
  MODIFIER_LOCKED: '#AF52DE',
  MODIFIER_LOCKED_LINE: 'rgba(255,255,255,0.7)',
  LAYER_PANEL: '#2B2B2D',
  PILL: 'rgba(255,255,255,0.08)',
  PILL_PRESSED: 'rgba(255,255,255,0.18)',
  PILL_HELD: 'rgba(255,255,255,0.22)',
  PILL_LINE: 'rgba(255,255,255,0.3)',
  CHIP_FILL: 'rgba(255,255,255,0.1)',
  EDITOR_LINE: 'rgba(255,255,255,0.12)',
  SELECTION: 'rgba(125,211,252,0.45)',
} as const;

/**
 * Sessions-list tokens ported from the desktop gpui sidebar CSS
 * (packages/core-ui/styles/theme.css, groups.css, session-cards.css) so the mobile
 * drawer renders the same look as the macOS sidebar.
 */
export const SidebarPalette = {
  /** Session card / row text (--app-foreground). */
  FOREGROUND: '#C8CDD5',
  /** Secondary text (--app-muted). */
  MUTED: '#747B85',
  /** Project group title: mix(--app-foreground 74%, --app-muted 26%). */
  GROUP_TITLE: '#B2B8C0',
  /** Queued-prompt badge yellow (desktop decorations.rs #f6c945); not the row's Delayed Send clock. */
  DELAYED_SEND_CLOCK: '#F6C945',
  /*
   * Session-row status, the dark-theme values of the desktop sidebar row
   * (apps/desktop/src/app/native_sidebar/status.rs, sessions.rs, icons.rs).
   */
  /** Working dot, 8dp (status.rs WORKING_COLOR). */
  ROW_WORKING: '#C68A06',
  /** Attention dot, 7dp. */
  ROW_ATTENTION: '#95D7F6',
  /** Background shell or monitor dot, 8dp (status.rs background_work_color). */
  ROW_BACKGROUND_WORK: '#B4B8BF',
  /** Failed dot, 8dp (status.rs FAILED_COLOR): the session's program reported an error. */
  ROW_FAILED: '#EF4444',
  /** Pending question dot, 6dp (status.rs question_indicator). */
  ROW_QUESTION: '#F472B6',
  /** Waiting-for-approval dot (status.rs APPROVAL_COLOR, the failed red): an agent stuck on a permission prompt. */
  ROW_APPROVAL: '#EF4444',
  /** Relative time and timer countdown. */
  ROW_TIME: '#A6A6A6',
  /** The same text on a sleeping session. */
  ROW_TIME_SLEEPING: '#686868',
  /** Delayed Send leading clock, 18dp (icons.rs). */
  ROW_DELAYED_SEND_CLOCK: '#F4CE6B',
  /** A coordinator row's crown in place of its agent logo, 13dp, white like the Codex logo (threads.rs COORDINATOR_COLOR_DARK). */
  ROW_COORDINATOR_CROWN: '#FFFFFF',
  /** The tree line from a coordinator down to its threads (threads.rs thread_connector, dark). */
  ROW_THREAD_LINE: '#4A4A4A',
  /** Close After Done leading clock, 18dp (icons.rs). */
  ROW_CLOSE_AFTER_DONE_CLOCK: '#F2A2A2',
  /*
   * A work-mode card's chip glyphs (apps/desktop/src/app/native_sidebar/work_chips.rs): GitHub's
   * PR and issue colors and Linear's workflow-state colors.
   */
  WORK_OPEN: '#3FB950',
  WORK_DRAFT: '#8B949E',
  WORK_MERGED: '#A371F7',
  WORK_CLOSED: '#F85149',
  WORK_PENDING: '#D29922',
  WORK_STARTED: '#F2C94C',
  WORK_REVIEW: '#4CB782',
  WORK_DONE: '#5E6AD2',
  WORK_LINEAR: '#7C84F0',
  /** Failed queued-prompt badge red (desktop decorations.rs #ff6b6b). */
  ERROR_DOT: '#FF6B6B',
  /** Remote sleeping-row dot: mix(--app-muted 86%, --app-foreground 14%). */
  SLEEP_DOT: '#808791',
  /** Sleeping row content opacity (desktop .session[data-sleeping]). */
  SLEEP_OPACITY: 0.52,
  /** Collection header base surface behind the color tint (#141414). */
  COLLECTION_SURFACE: '#141414',
  /** Desktop accent (--app-button-background). */
  ACCENT: '#7DA4F8',
  /** Header square-button fill: color-mix(--app-card-active 88%, transparent). */
  HEADER_BUTTON_BG: 'rgba(42,42,42,0.88)',
  /** Header square-button border: --app-border (white 11%) at 92%. */
  HEADER_BUTTON_BORDER: 'rgba(255,255,255,0.10)',
  /** Neutral header button icon. */
  HEADER_BUTTON_ICON: '#AAB0B8',
  /** Context menu surface: mix(--app-card #252525 92%, #000 8%). */
  MENU_BG: '#222222',
  /** Context menu hover/selected row (--app-context-menu-hover-background). */
  MENU_HOVER: '#202020',
  /** Context menu border: --app-border at 88%. */
  MENU_BORDER: 'rgba(255,255,255,0.10)',
  /** Context menu divider: --app-border at 70%. */
  MENU_DIVIDER: 'rgba(255,255,255,0.08)',
  /** Danger rows in context menus (desktop #ff7b72). */
  MENU_DANGER: '#FF7B72',
} as const;

/** Shared semantic washes: text adaptation and the painted surface read the same values. */
export const ATTENTION_ROW_WASH = colorWithOpacity(SidebarPalette.ROW_ATTENTION, 9);
export const BLOCKED_CARD_WASH = colorWithOpacity(SidebarPalette.ROW_FAILED, 12);
export const VOICE_MEMORY_HUE = '#A78BFA';
export const VOICE_MEMORY_WASH = colorWithOpacity(VOICE_MEMORY_HUE, 10);

export type GhostexPaletteToken = keyof typeof GhostexPalette;

/**
 * Setup-flow tokens (Welcome, Choose, Scan, Connected and the machine screens
 * that follow them), ported from docs/2026-09-03/mobile-setup/shared.css so
 * the phone matches the desktop Kanban / Automate look: #0b0b0b page,
 * #141414 panels, #191919 cards, hairline borders, one accent used sparingly.
 * Kept separate from GhostexPalette so screens that were not restyled keep
 * their exact look.
 */
export const SetupPalette = {
  PAGE: '#0b0b0b',
  PANEL: '#141414',
  CARD: '#191919',
  CARD_HOVER: '#202020',
  /** Filled chip / step-number background. */
  MUTED_BG: '#242424',
  BORDER: 'rgba(255,255,255,0.08)',
  BORDER_STRONG: 'rgba(255,255,255,0.14)',
  FOREGROUND: '#f4f4f5',
  MUTED: '#a3a3a3',
  DIM: '#6f6f74',
  ACCENT: '#86d3f8',
  /** Accent at 12% / 30%: the recommended card's icon fill and border. */
  ACCENT_FILL: 'rgba(134,211,248,0.12)',
  ACCENT_BORDER: 'rgba(134,211,248,0.3)',
  OK: '#63d17a',
  WARN: '#ffb454',
  ERROR: '#ff6b6b',
  ERROR_BORDER: 'rgba(255,107,107,0.4)',
  /** Secondary button: the neutral fill at rest and pressed (`neutralButtonFills`). */
  NEUTRAL_FILL: neutralButtonFills(false).rest,
  NEUTRAL_FILL_PRESSED: neutralButtonFills(false).pressed,
  /** Primary button: white fill, near-black label. */
  PRIMARY_BUTTON: '#f4f4f5',
  PRIMARY_BUTTON_FOREGROUND: '#111111',
  /** Bottom-sheet backdrop. */
  BACKDROP: 'rgba(0,0,0,0.55)',
  /** Sheet grabber pill. */
  GRABBER: '#3a3a3a',
} as const;

/**
 * The app's small UI scale, the same three corners as the desktop (`native_modal_kit/scale.rs`):
 * 6dp for tabs, rows, menu items and small buttons; 10dp for menus, popovers, cards and dialogs;
 * 18dp for the chat bubbles only.
 *
 * CDXC:DesignSystem 2026-12-08 DECISION:
 * User picked "A small scale, applied to the ten most visible places" on the UI consistency
 * decision page: three corner sizes, one hover wash and one focus ring, on the desktop and here.
 */
export const GhostexUiScale = {
  small: 6,
  panel: 10,
  chat: 18,
  /**
   * The smallest text the app draws, like the desktop's 11px `UI_TEXT_MIN` (`native_modal_kit/scale.rs`).
   * Every other size keeps what it was designed at.
   *
   * CDXC:DesignSystem 2026-12-12 DECISION:
   * User, after a 13pt floor raised every small text: "i want all to be back to as they were before but i still dont want super tiny text so maybe we should have a minimum?", then picked "Back as before, nothing under 11px". Every size the floor raised is back as it was; what was under 11 stops at 11. Supersedes the same day's 13pt floor.
   */
  textMin: 11,
  /**
   * The account number over an agent's logo in the chat's model pill (`textMark`), the number on
   * the Inbox bell's badge (`textBellCount`) and the times in the chat and the Inbox (`textTime`; a
   * Compact footer's time is half a point smaller), like the desktop's `UI_TEXT_MARK`,
   * `UI_TEXT_BELL_COUNT` and `UI_TEXT_TIME`.
   *
   * CDXC:DesignSystem 2026-12-12 DECISION:
   * User: "they should be smaller by 2px pls these are too big actually" and "the font for num of notificataions bubble is too big pls reduce size like it used to be. same for the sizes of times in these spots".
   */
  textMark: 11,
  textBellCount: 11,
  textTime: 12,
} as const;

/** Radii from the UI scale: rows, inputs and controls small; cards and sections panel-sized; pills fully rounded. */
export const GhostexRadii = {
  card: GhostexUiScale.panel,
  row: GhostexUiScale.small,
  input: GhostexUiScale.small,
  /** Setup-flow controls (buttons, inputs, small icon tiles). */
  control: GhostexUiScale.small,
  /** Setup-flow sections (cards, row groups, callouts). */
  section: GhostexUiScale.panel,
  /** "Fully rounded" pill/chip radius. */
  pill: 999,
} as const;

/** Stroke width for card/pill borders (1dp). */
export const GhostexStrokeWidth = 1;

/**
 * Session-row status dot color, matching the desktop session-card mapping:
 * working→amber; attention/done→blue; error→red; sleep→grey; idle→no dot
 * (null hides the dot exactly like the desktop's opacity-0 idle state).
 */
export function statusDotColor(displayStatus: string, _isFocused: boolean): string | null {
  if (displayStatus === 'working') return GhostexPalette.STATUS_WORKING;
  if (displayStatus === 'attention' || displayStatus === 'done') {
    return GhostexPalette.STATUS_ATTENTION;
  }
  if (displayStatus === 'error') return GhostexPalette.STATUS_ERROR;
  if (displayStatus === 'sleep' || displayStatus === 'sleeping') {
    return SidebarPalette.SLEEP_DOT;
  }
  return null;
}

/**
 * Blend a collection color over a base surface at the given mix percentage,
 * mirroring the desktop's color-mix(in srgb, color N%, base) collection tints.
 * Accepts "#rrggbb"; "transparent" (or unparseable) returns the base.
 */
export function mixHexColors(color: string, base: string, colorPercent: number): string {
  const parse = (hex: string): [number, number, number] | null => {
    const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
    if (match === null) return null;
    const value = parseInt(match[1], 16);
    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
  };
  const top = parse(color);
  const bottom = parse(base);
  if (top === null || bottom === null) return base;
  const ratio = Math.max(0, Math.min(100, colorPercent)) / 100;
  const channel = (index: number): number => Math.round(top[index] * ratio + bottom[index] * (1 - ratio));
  return `#${[channel(0), channel(1), channel(2)].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

/** Scale a color's alpha without changing its RGB channels or dimming child content. */
export function colorWithOpacity(color: string, opacityPercent: number): string {
  const multiplier = Math.max(0, Math.min(100, opacityPercent)) / 100;
  const hexMatch = /^#([0-9a-f]{6})$/iu.exec(color.trim());
  if (hexMatch !== null) {
    const value = Number.parseInt(hexMatch[1], 16);
    return `rgba(${(value >> 16) & 0xff},${(value >> 8) & 0xff},${value & 0xff},${multiplier})`;
  }

  const rgbaMatch =
    /^rgba\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d*\.?\d+)\s*\)$/iu.exec(
      color.trim(),
    );
  if (rgbaMatch !== null) {
    const alpha = Math.max(0, Math.min(1, Number.parseFloat(rgbaMatch[4]))) * multiplier;
    return `rgba(${rgbaMatch[1]},${rgbaMatch[2]},${rgbaMatch[3]},${alpha})`;
  }

  throw new Error(`Unsupported color format: ${color}`);
}

/**
 * `fill` (`#rrggbb`, or `rgba(...)` as `colorWithOpacity` and the button fills write it) as it shows painted over the
 * opaque `#rrggbb` `base`: the one colour text on that wash is drawn on, for measuring its contrast.
 */
export function colorOver(fill: string, base: string): string {
  const hex = /^#[0-9a-f]{6}$/iu;
  if (!hex.test(base.trim())) throw new Error(`Unsupported base colour: ${base}`);
  if (hex.test(fill.trim())) return mixHexColors(fill, base, 100);
  const rgba = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d*\.?\d+)\s*\)$/iu.exec(fill.trim());
  if (rgba === null) throw new Error(`Unsupported color format: ${fill}`);
  const top = `#${rgba
    .slice(1, 4)
    .map((channel) => Number(channel).toString(16).padStart(2, '0'))
    .join('')}`;
  return mixHexColors(top, base, Number.parseFloat(rgba[4]) * 100);
}
