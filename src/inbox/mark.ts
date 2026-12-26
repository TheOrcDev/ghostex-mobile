/** The icon of an Inbox item and its colour, on the Inbox screen and on the card above the bottom bar. */

import { answeredColor, askColor } from '../chat/native/cards/askCard';
import type { GlyphName } from '../chat/native/cards/icons';
import { toneLook } from '../chat/native/cards/ToneCard';
import { reviewColor, reviewIcon, suggestionIcon } from '../chat/native/cards/InboxStatuses';
import { SidebarPalette } from '../theme/palette';
import type { InboxItem } from './list';

/** Nobody waits for a suggestion: its mark is quiet, as in the chat. */
export const suggestionColor = (light: boolean): string => (light ? '#747B85' : '#a3a3a3');

export function inboxMark(item: InboxItem, light: boolean): { name: GlyphName; color: string } {
  const pink = askColor(light);
  if (item.review !== null) return { name: reviewIcon(item.review), color: reviewColor(light) };
  if (item.finished) return { name: 'circle-check', color: answeredColor(light) };
  switch (item.kind) {
    case 'secret':
      return { name: 'lock', color: toneLook('approval', light).hue ?? SidebarPalette.ROW_APPROVAL };
    case 'approval':
      return { name: 'shield-alert', color: SidebarPalette.ROW_APPROVAL };
    case 'page':
      return { name: 'file', color: pink };
    case 'todo':
      return { name: 'checkbox', color: pink };
    case 'suggestion':
      return { name: suggestionIcon(item.suggestion ?? {}), color: suggestionColor(light) };
    case 'blocked':
      return { name: 'barrier-block', color: pink };
    case 'wait':
      return { name: 'clock', color: pink };
    default:
      return { name: 'help-circle', color: pink };
  }
}
