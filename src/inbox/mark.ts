/** The icon of an Inbox item and its colour, on the Inbox screen and on the card above the bottom bar. */

import { answeredColor, askColor } from '../chat/native/cards/askCard';
import type { GlyphName } from '../chat/native/cards/icons';
import { reviewColor, reviewIcon } from '../chat/native/cards/InboxStatuses';
import { SidebarPalette } from '../theme/palette';
import type { InboxItem } from './list';

export function inboxMark(item: InboxItem, light: boolean): { name: GlyphName; color: string } {
  const pink = askColor(light);
  if (item.review !== null) return { name: reviewIcon(item.review), color: reviewColor(light) };
  if (item.finished) return { name: 'circle-check', color: answeredColor(light) };
  switch (item.kind) {
    case 'approval':
      return { name: 'shield-alert', color: SidebarPalette.ROW_APPROVAL };
    case 'page':
      return { name: 'file', color: pink };
    case 'todo':
      return { name: 'checkbox', color: pink };
    case 'blocked':
      return { name: 'barrier-block', color: pink };
    case 'wait':
      return { name: 'clock', color: pink };
    default:
      return { name: 'help-circle', color: pink };
  }
}
