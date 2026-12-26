/**
 * A Live page in Catch up through the Inbox (`screens/inbox/`): the chat's own page sheet (`PageSheet.tsx`), without the
 * chat. The Inbox names the page's address, or the session's chat core does (`jumpToQuestion`), marking a
 * page that only waits to be seen; the core serves the sheet's menu, and the page sends its answers to its computer itself.
 *
 * CDXC:Sessions 2026-12-24 DECISION: User, of "Open Live page", which opened the session with the page over it: "It
 * doesn't need to take me to the chat, okay?" They said it of the cards that stood over the Sessions screen; Catch up,
 * which the Inbox line opens in their place, keeps to it.
 */

import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useRef, useState } from 'react';

import { PageSheet, type InlinePage, type PagePlace } from '../../chat/native/cards';
import { readExportedPage, shareExportedPage } from '../../chat/native/cards/pageExport';
import { usePageLinks } from '../../chat/native/cards/pageLinks';
import { toastKindOfLevel } from '../../chat/native/ChatToast';
import type { ChatViewRequest } from '../../chat/rust/effects';
import { acquireRustChatHost } from '../../chat/rust/host';
import { useRustChat } from '../../chat/rust/useRustChat';
import { showToast } from '../../components/common/appToast';
import { visualPageAddress, type ComputerAddress } from '../../webPreview/machineLinks';
import type { MachineConnectionTarget } from '../../machines/credentials';

const show = (message: string, error: boolean, title?: string): void => {
  showToast(message, { error, ...(title !== undefined ? { title } : {}) });
};

/** The chat a page is open in. */
export type PageTarget = {
  /** `machineId:sessionId`, the terminal store's session key. */
  key: string;
  machine: MachineConnectionTarget;
  projectId: string;
  sessionId: string;
};

/** The page's id in its chat, and its address when the Inbox named it. */
export type OpenedPage = { id: string; url?: string };

export type WaitingPageProps = {
  target: PageTarget;
  page: OpenedPage;
  /** Shows it in a card of its opener's screen: Catch up through the Inbox (`screens/inbox/`). */
  inside?: PagePlace;
  inline?: InlinePage;
  /** Preloaded or parked out of sight: skips acquiring the chat host until the reader reaches it. */
  waiting?: boolean;
  onWaitingState?: (state: 'ready' | 'failed') => void;
  onClose: () => void;
};

export default function WaitingPage({
  target,
  page: { id, url },
  inside,
  inline,
  waiting = false,
  onWaitingState,
  onClose,
}: WaitingPageProps) {
  const chat = useRustChat(waiting ? null : target);
  const [page, setPage] = useState<ComputerAddress | null>(() => (url === undefined ? null : visualPageAddress(url)));
  const latest = useRef({ target, onClose, inline });
  latest.current = { target, onClose, inline };

  useEffect(() => {
    if (waiting) return undefined;
    const { host, release } = acquireRustChatHost(latest.current.target);
    let opened = url !== undefined;
    const giveBack = host.takeViewRequests((request: ChatViewRequest) => {
      if (request.kind === 'open' && request.target.kind === 'url') {
        const address = visualPageAddress(request.target.url);
        if (address === null) return;
        opened = true;
        setPage(address);
      } else if (request.kind === 'copy') {
        void Clipboard.setStringAsync(request.text);
      } else if (request.kind === 'toast') {
        const kind = toastKindOfLevel(request.level);
        showToast(request.message, {
          error: request.level === 'error',
          ...(request.title !== undefined ? { title: request.title } : {}),
          ...(request.action !== undefined ? { action: request.action } : {}),
          ...(kind !== undefined ? { kind } : {}),
        });
        // The page is no longer in the chat: its words say so.
        if (!opened) latest.current.onClose();
      } else if (request.kind === 'hostAction' && request.action === 'pageExported') {
        const exported = readExportedPage(request.params);
        if (exported === null) return;
        void shareExportedPage(exported).then(
          (done) => {
            if (done !== null) show(done, false, 'Page exported');
          },
          (failure: unknown) =>
            show(failure instanceof Error ? failure.message : String(failure), true, 'Could not export the page'),
        );
      }
    });
    // With its address the page is there before its chat has loaded.
    if (url === undefined) host.dispatch({ type: 'jumpToQuestion', id });
    return () => {
      giveBack();
      release();
    };
  }, [id, url, waiting]);

  const change = useCallback((next: ComputerAddress | null): void => {
    if (next !== null) setPage(next);
    // Inline the page is still there when the reader is back from where its link went.
    else if (latest.current.inline === undefined) latest.current.onClose();
  }, []);
  const openLink = usePageLinks(target.machine, target.projectId, change, show);
  return (
    <PageSheet
      chat={chat}
      machine={target.machine}
      page={page}
      sentFrom={{ projectId: target.projectId, sessionId: target.sessionId }}
      starredPages={chat.state?.document?.starredPages ?? []}
      inside={inside}
      inline={inline}
      waiting={waiting}
      onWaitingState={onWaitingState}
      onClose={onClose}
      onOpenLink={openLink}
    />
  );
}
