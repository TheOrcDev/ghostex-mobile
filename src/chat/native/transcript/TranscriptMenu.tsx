/**
 * The transcript's menu (desktop `transcript_menu.rs`, React's transcript `ContextMenu`): reference
 * rows for a link, then Copy and Add to Chat. The rows are the core's (`transcriptMenu`, the rules
 * in `packages/gx-chat-core/src/composer/transcript_menu.rs`); this file opens them in a sheet and
 * hands each row's command to the screen, which performs what only it can (`TranscriptMenuHost`).
 *
 * CDXC:SessionChat 2026-10-21 WHY:
 * Desktop opens this menu with a right press and reads the window's text selection. A phone has
 * neither: holding a message opens it with that whole message as the selection, and holding a link
 * opens the link's rows alone, as a right press on a link with nothing selected does on desktop.
 * A hold on a message's words selects them instead and the menu opens from the selection menu's
 * More or from a hold beside the words; the native view gives each hold one owner
 * (`messageSelection.tsx`, `GhostexSelectionMenuView.kt` / `.swift`), which ends the race between
 * a selectable text's own hold and the sheet that kept prose unselectable since 2026-09-25. The
 * selection menu's Add to Chat asks the core for the selection's row
 * (`quote` below), so the quote reads exactly as this menu's Add to Chat. The subagent viewer opens
 * the same menu (user decision 2026-10-12), nested in its own modal.
 *
 * Reply (`replyToSelection`, CDXC:SessionChat 2026-10-29 DECISION on `reply_item` in the core) opens
 * `ReplySheet` once this sheet is gone: iOS cannot present one modal while another slides away.
 *
 * CDXC:SessionChat 2026-11-28 DECISION:
 * The desktop's message menu was split in two (User: "Please let's separate this menu into 2 parts, one that appears when some text is selected and part that appears when [no] text is selected", desktop `native_chat/transcript_menu.rs`), and the user picked "Split on phone too" and "Reply first on phone". A prompt's or reply's menu opened from the selection bar's More shows only the selection rows for the selected words (Copy, Reply, Add to Chat, Save as Boost, in the core's order); one opened by a hold beside the words shows only the message's rows (Copy for its whole text, then its actions), with no separator. Supersedes the menu that stacked the whole message's Copy, Add to Chat and Reply over the message's actions (CDXC:SessionChat 2026-10-21 in `MessageActions.tsx`). Tool commands, side questions, links and pills keep their menus.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { DocsCopy } from '../../../copy';
import { MenuSheet, type MenuRow } from '../composer/MenuSheet';
import { arr, obj, str } from './json';
import { MentionCard } from './MentionCard';
import { dropReplyDrafts, keepReplyDraft, replyDraft, replyDraftScopeOf, SESSION_REPLY_ROW } from '../cards/replyDrafts';
import { ReplySheet, type ReplyAction } from './ReplySheet';
import { closeTranscriptMenu, replySelection, useTranscriptMenuStore } from './transcriptMenuStore';

/**
 * Rows the core runs itself: a sent quote pill's Go to message (its link, `openMarkdownLink`) and
 * Expand text (`expandSentQuote`), CDXC:SessionChat 2026-11-28 in gx-chat-core `composer/quote_pills.rs`.
 */
const CORE_ROW_TYPES: ReadonlySet<string> = new Set(['openMarkdownLink', 'expandSentQuote']);

/** What the screen answers for the menu's rows. */
export type TranscriptMenuHost = {
  /** Whether the phone can perform this command at all; rows it cannot are left out. */
  serves(command: MenuRow): boolean;
  /** Performs a command the core handed back untouched (`copyText`, `host` actions). */
  perform(command: MenuRow): void;
};

/** The composer hides behind a question card, which is when desktop disables Add to Chat. */
function questionActive(document: ChatDocument | null): boolean {
  return document?.questionCard?.visible === true && str(document.prompt, 'kind') === 'question';
}

/**
 * `enabled` is false for the copy the chat screen mounts while the subagent viewer is open: the
 * viewer's modal carries its own copy, since a modal presented from under another one does not show
 * on iOS.
 */
export function TranscriptMenuSheet({
  chat,
  host,
  enabled = true,
}: {
  chat: RustChat;
  host: TranscriptMenuHost;
  enabled?: boolean;
}) {
  const request = useTranscriptMenuStore((state) => state.request);
  const document = chat.state?.document ?? null;
  const active = questionActive(document);
  const { query, queryAsync } = chat;
  const rows = useMemo<MenuRow[] | null>(() => {
    if (request === null || !enabled) return null;
    // A prompt or reply with words selected (the selection bar's More): the selection rows alone,
    // for those words, as desktop's right press with text selected.
    const selectedOnly = request.message && request.selectedWords !== null;
    const selection = selectedOnly ? (request.selectedWords ?? '') : request.selection;
    // A card's session name has no link and no text of its own: its card alone.
    const answer =
      request.href === null && selection.length === 0
        ? []
        : arr(
            query('transcriptMenu', [
              // Only the user's own prompt offers Save as Boost (CDXC:Boosts 2026-12-03 in the core).
              { href: request.href, selection, questionActive: active, agentText: !request.ownPrompt },
            ]),
          );
    const served = answer
      .map((row) => obj(row))
      .filter((row): row is MenuRow => {
        const command = obj(row?.command);
        const type = str(command, 'type');
        return (
          command !== null &&
          (type === 'appendToDraft' ||
            type === 'replyToSelection' ||
            type === 'saveAsBoost' ||
            CORE_ROW_TYPES.has(type) ||
            host.serves(command))
        );
      })
      // The core's Open in Embedded Browser is the phone's one browser row (`openComputerFileInBrowser`).
      .map((row) =>
        str(obj(row.command), 'action') === 'openInBrowser' ? { ...row, label: DocsCopy.openInBrowser } : row,
      );
    if (selectedOnly) return served.length > 0 ? served : null;
    // The message's own actions: the phone shows none of them until the message is held (desktop
    // shows them on hover).
    const own = request.actions.map((action, index) => ({
      label: action.label,
      iconPath: `titlebar/${action.icon}.svg`,
      command: { type: 'messageAction', index },
    }));
    // A prompt or reply held beside its words: its own rows alone, Copy for its whole text first,
    // as desktop's right press with nothing selected (Copy message, then the message's rows).
    if (request.message) {
      const copy = served.filter((row) => str(obj(row.command), 'type') === 'copyText');
      const rows = [...copy, ...own];
      return rows.length > 0 ? rows : null;
    }
    const all = own.length > 0 ? [...served, ...(served.length > 0 ? [{ separator: true }] : []), ...own] : served;
    return all.length > 0 || request.mention !== null ? all : null;
  }, [active, enabled, host, query, request]);
  const homeMachineId = chat.machine?.id ?? null;
  const mention = request?.mention ?? null;
  // The menu belongs to the chat on screen; leaving it drops a request still pending.
  useEffect(() => closeTranscriptMenu, []);
  const composerText = chat.state?.composer.text ?? '';
  // The selection bar's Add to Chat (`addSelectionToChat`): the core's Add to Chat row for those words.
  // Awaited: the core answers a moment later.
  const quote = useCallback(
    (selection: string) => {
      void queryAsync('transcriptMenu', [{ href: null, selection, questionActive: active }]).then((answer) => {
        const row = arr(answer)
          .map((entry) => obj(entry))
          .find((entry) => str(obj(entry?.command), 'type') === 'appendToDraft');
        const text = str(obj(row?.command), 'text');
        if (row?.disabled === true || text.length === 0) return;
        chat.dispatch({ type: 'appendToDraft', text, draft: composerText });
      });
    },
    [active, chat, composerText, queryAsync],
  );
  useEffect(() => {
    if (!enabled) return;
    useTranscriptMenuStore.setState({ quote });
    return () => {
      if (useTranscriptMenuStore.getState().quote === quote) useTranscriptMenuStore.setState({ quote: null });
    };
  }, [enabled, quote]);
  // The Reply sheet's quote (real text for the agent, and the message its words were selected from, which Broadcast
  // mode masks them in), and the one waiting for the menu sheet to finish going away (iOS).
  const [replyQuote, setReplyQuote] = useState<{ real: string; source: string | null } | null>(null);
  const replyAfterDismiss = useRef<Promise<{ real: string; source: string | null }> | null>(null);
  const onMenuDismissed = useCallback(() => {
    const quote = replyAfterDismiss.current;
    replyAfterDismiss.current = null;
    void quote?.then((entry) => {
      if (entry.real.length > 0) setReplyQuote(entry);
    });
  }, []);
  // The Reply row quotes the menu's selection; words selected before More are quoted instead,
  // in the core's own quote (its Reply row for those words).
  const replyQuoteFor = useCallback(
    async (rowQuote: string): Promise<string> => {
      if (request === null) return rowQuote;
      const words = replySelection(request);
      // A message's menu asked the core for the selected words already.
      if (words === request.selection || request.message) return rowQuote;
      const answer = await queryAsync('transcriptMenu', [{ href: null, selection: words, questionActive: active }]);
      const row = arr(answer)
        .map((entry) => obj(entry))
        .find((entry) => str(obj(entry?.command), 'type') === 'replyToSelection');
      return str(obj(row?.command), 'quote') || rowQuote;
    },
    [active, queryAsync, request],
  );
  // The core composes the chat box (`transcriptReply`); Send reply then sends it as Send does.
  const replyScope = replyDraftScopeOf(chat.dispatch);
  const onReply = useCallback(
    (quote: string, reply: string, action: ReplyAction) => {
      setReplyQuote(null);
      // Taken into the chat box: the draft has done its job.
      if (replyScope !== null) dropReplyDrafts(replyScope, [SESSION_REPLY_ROW]);
      void queryAsync('transcriptReply', [{ draft: composerText, quote, reply }]).then((draft) => {
        if (typeof draft !== 'string' || chat.composer === null) return;
        chat.composer.replace(draft);
        if (action === 'send') chat.composer.submit('send');
      });
    },
    [chat.composer, composerText, queryAsync, replyScope],
  );
  const onCommand = useCallback(
    (command: MenuRow): boolean => {
      if (str(command, 'type') === 'messageAction') {
        const index = typeof command.index === 'number' ? command.index : -1;
        useTranscriptMenuStore.getState().request?.actions[index]?.run();
        return false;
      }
      if (str(command, 'type') === 'appendToDraft') {
        const text = str(command, 'text');
        if (text.length > 0) chat.dispatch({ type: 'appendToDraft', text, draft: composerText });
        return false;
      }
      // Save as Boost (gx-chat-core `extras/boosts.rs`): the core saves it on the computer and says so.
      if (str(command, 'type') === 'saveAsBoost') {
        const text = str(command, 'text');
        if (text.length > 0) chat.dispatch({ type: 'saveAsBoost', text });
        return false;
      }
      // A sent quote pill's Go to message and Expand text (gx-chat-core `composer/quote_pills.rs`).
      if (CORE_ROW_TYPES.has(str(command, 'type'))) {
        const href = str(command, 'href');
        if (href.length === 0) return false;
        chat.dispatch(
          str(command, 'type') === 'expandSentQuote'
            ? { type: 'expandSentQuote', href }
            : { type: 'openMarkdownLink', href, external: false },
        );
        return false;
      }
      if (str(command, 'type') === 'replyToSelection') {
        const quote = str(command, 'quote');
        if (quote.length === 0) return false;
        const held = useTranscriptMenuStore.getState().request;
        const source = held !== null && held.selectedWords !== null ? held.selection : null;
        const pending = replyQuoteFor(quote).then((real) => ({ real, source }));
        if (Platform.OS === 'ios') replyAfterDismiss.current = pending;
        else void pending.then(setReplyQuote);
        return false;
      }
      host.perform(command);
      return false;
    },
    [chat, composerText, host, replyQuoteFor],
  );
  return (
    <>
      <MenuSheet
        rows={rows}
        onClose={closeTranscriptMenu}
        onCommand={onCommand}
        onDismissed={onMenuDismissed}
        {...(mention !== null ? { header: <MentionCard target={mention} homeMachineId={homeMachineId} /> } : {})}
      />
      <ReplySheet
        quote={replyQuote?.real ?? null}
        {...(replyQuote?.source != null ? { quoteSource: replyQuote.source } : {})}
        chat={chat}
        onClose={() => setReplyQuote(null)}
        onReply={onReply}
        // The session's one Reply draft, as a question's Reply keeps it (`replyDrafts.ts`).
        initialText={replyScope !== null ? replyDraft(replyScope, SESSION_REPLY_ROW) : ''}
        {...(replyScope !== null
          ? { onChangeText: (text: string) => keepReplyDraft(replyScope, SESSION_REPLY_ROW, text) }
          : {})}
      />
    </>
  );
}
