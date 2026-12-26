import { useMemo } from 'react';

import { useHasScreenArtBackdrop } from '../../../theme/ScreenArtBackdrop';
import { useTranscriptTheme, type TranscriptTheme } from './theme';

export type ChatGlassFills = {
  /** Your sent messages, and everything of the Inbox. */
  userBubble: string;
  /** The chat box. */
  composerBackground: string;
};

/**
 * The one source of the fills your bubble, the Inbox and the chat box are drawn with: see-through while the theme's
 * artwork shows behind the screen, so the artwork shows through them as it does on the computer, else the opaque ones
 * (the same colour over the plain chat background).
 *
 * The Inbox takes `userBubble` everywhere: its line over the Sessions list (`InboxLine.tsx`), its bar and list over the
 * chat box (`WorkCards.tsx`), the Inbox page and Catch up. The strength per appearance and the rest of the app's cards are in
 * `theme/panelGlass.ts`. Nothing of it picks a colour of its own.
 *
 * CDXC:Theming 2026-12-26 DECISION: User, of the phone's Inbox: "I need the background of it to look like the background
 * of the messages that I sent, and it has to have transparency on the header and on the actual area for the inbox. Also,
 * the chat box has more transparency than it". So the Inbox has the sent message's fill and corners, and no border.
 *
 * CDXC:Theming 2026-12-05 SEE-ALSO: packages/settings-catalog/src/data/themes.rs (`CLEAN_THEME_FILLS`) and
 * defaults.rs (`themeRoles`) in the Ghostex repository hold the built-in see-through values and the user's words.
 */
export function chatGlassFills(theme: TranscriptTheme, art: boolean): ChatGlassFills {
  return art
    ? { userBubble: theme.userBubbleGlass, composerBackground: theme.composerGlass }
    : { userBubble: theme.userBubble, composerBackground: theme.composerSolid };
}

export function useChatGlassFills(theme: TranscriptTheme): ChatGlassFills {
  return chatGlassFills(theme, useHasScreenArtBackdrop(theme.light));
}

/** The same fills for a screen that follows the app's appearance, not the chat's: over its artwork, and solid. */
export function useScreenGlassFills(light: boolean): { glass: ChatGlassFills; solid: ChatGlassFills } {
  const theme = useTranscriptTheme(light);
  return useMemo(() => ({ glass: chatGlassFills(theme, true), solid: chatGlassFills(theme, false) }), [theme]);
}
