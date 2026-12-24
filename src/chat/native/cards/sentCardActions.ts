/**
 * A History card's actions (desktop `native_chat/sent_history.rs` `sent_card_menu_rows`), in the desktop ⋯ menu's
 * order and groups: Copy reference and Reference in chat, then Jump to message and Put back in the chat box, then
 * Rewind to here and Fork from here. History's long-press buttons (`SentHistorySheet.tsx`) and Read message's ⋯
 * (`BeingBuilt.tsx`) both come from here, so the two never drift apart.
 */
import * as Clipboard from 'expo-clipboard';

import type { UserAction } from '../../rust/actions';
import type { SentHistoryItem } from '../../rust/document';
import type { MenuRow } from '../composer/MenuSheet';
import type { GlyphName } from './icons';

export type SentCardActionKey = 'copyReference' | 'referenceInChat' | 'jump' | 'putBack' | 'rewind' | 'fork';

export type SentCardAction = {
  key: SentCardActionKey;
  label: string;
  icon: GlyphName;
  /** The group it sits in; the menu draws a line between groups. */
  group: number;
  /** True when the place it was chosen from stays open (Copy reference). */
  keepOpen: boolean;
};

export type SentCardContext = {
  dispatch: (action: UserAction) => void;
  fork: ((messageId: string) => void) | null;
  canFork: boolean;
  canRewind: boolean;
  /** The chat box's words now, for Put back. */
  draft: string;
};

export function sentCardActions(item: SentHistoryItem, context: Pick<SentCardContext, 'canFork' | 'canRewind'>) {
  const actions: SentCardAction[] = [];
  if (item.referenceLink)
    actions.push({ key: 'copyReference', label: 'Copy reference', icon: 'hash', group: 0, keepOpen: true });
  if (item.referencePill)
    actions.push({ key: 'referenceInChat', label: 'Reference in chat', icon: 'quote', group: 0, keepOpen: false });
  actions.push({ key: 'jump', label: 'Jump to message', icon: 'arrow-up-right', group: 1, keepOpen: false });
  // A message that only answered a page has no words of its own to put back.
  if (item.draft.length > 0)
    actions.push({ key: 'putBack', label: 'Put back in the chat box', icon: 'pencil', group: 1, keepOpen: false });
  if (context.canRewind && !item.beforeChange)
    actions.push({ key: 'rewind', label: 'Rewind to here', icon: 'arrow-back-up', group: 2, keepOpen: false });
  if (context.canFork)
    actions.push({ key: 'fork', label: 'Fork from here', icon: 'git-branch', group: 2, keepOpen: false });
  return actions;
}

export function runSentCardAction(key: SentCardActionKey, item: SentHistoryItem, context: SentCardContext) {
  const { dispatch } = context;
  switch (key) {
    case 'copyReference':
      void Clipboard.setStringAsync(item.referenceLink ?? '');
      return;
    case 'referenceInChat':
      dispatch({ type: 'appendToDraft', text: item.referencePill ?? '', inline: true });
      return;
    case 'jump':
      dispatch({ type: 'sentHistoryJump', messageId: item.id, timestamp: item.timestamp });
      return;
    case 'putBack':
      dispatch({ type: 'appendToDraft', text: item.draft, draft: context.draft });
      return;
    case 'rewind':
      dispatch({ type: 'rewindOpen', messageId: item.id, prompt: item.copyText });
      return;
    case 'fork':
      context.fork?.(item.id);
      return;
  }
}

/** The actions as `MenuSheet` rows, a line between groups; a row's command is `{sentCardAction: key}`. */
export function sentCardMenuRows(actions: SentCardAction[]): MenuRow[] {
  const rows: MenuRow[] = [];
  actions.forEach((action, index) => {
    if (index > 0 && actions[index - 1]?.group !== action.group) rows.push({ separator: true });
    rows.push({
      label: action.label,
      iconPath: `titlebar/${action.icon}.svg`,
      command: { sentCardAction: action.key },
    });
  });
  return rows;
}
