import { resolveRoleCss, resolveRoleOverBase, type ThemeRoleMap } from './themeRoles';

/**
 * The one look of everything that stands on a page or in a chat: your sent messages, the Inbox, the chat box, and the
 * cards of every page. Chat colours (`chat/native/transcript/theme.ts`) and page colours (`useAppearance.ts`) both take it
 * from here.
 *
 * CDXC:Theming 2026-12-26 DECISION: User, of the phone's Inbox: "I need the background of it to look like the background
 * of the messages that I sent, and it has to have transparency", then of the three strengths shown: "Do C on light mode,
 * and do A on dark mode. Also, I want other things to also match the same transparency ... I want a matching thing for the
 * whole app, so it looks consistent everywhere." So dark keeps the theme's own strength (A) and light is firmer (C).
 */
const LIGHT_STRENGTH = 1.6;
const MOST_SOLID = 0.9;

/** A see-through fill at the strength its appearance shows it with. */
export function glassStrength(fill: string, light: boolean): string {
  if (!light) return fill;
  return fill.replace(/^(rgba\(.*,\s*)([\d.]+)(\s*\))$/u, (_all, head: string, alpha: string, tail: string) => {
    const strong = Math.min(MOST_SOLID, Number(alpha) * LIGHT_STRENGTH);
    return `${head}${Number(Math.max(strong, Number(alpha)).toFixed(3))}${tail}`;
  });
}

/** The chat box fills the built-in looks set: there the box matches the sent messages; one you chose yourself stays. */
const BUILT_IN_CHAT_BOX: ReadonlySet<string> = new Set(['base+5%/45%', 'base+6%/45%']);

export function chatBoxMatchesMessages(roles: ThemeRoleMap): boolean {
  return roles.chatBox === undefined || BUILT_IN_CHAT_BOX.has(roles.chatBox);
}

/**
 * The fill of a page's cards: your sent messages' colour, see-through over the artwork (`art`). A theme that names no
 * colour for your messages keeps its own `card`, or every card would turn the default bubble's blue.
 */
export function pagePanel(roles: ThemeRoleMap, light: boolean, roleBase: string, card: string, art: boolean): string {
  const solid = resolveRoleOverBase(roles.userMessage, light, roleBase);
  if (art) return glassStrength(resolveRoleCss(roles.userMessage, light, roleBase) ?? cardGlass(card), light);
  return solid ?? card;
}

/** A solid card as see-through as a built-in look's messages. */
function cardGlass(card: string): string {
  const value = Number.parseInt(card.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},0.55)`;
}
