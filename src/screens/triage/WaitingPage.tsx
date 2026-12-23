/**
 * A Live page opened from the waiting card: the chat's own page sheet (`PageSheet.tsx`) over the Sessions screen,
 * without the chat. The session's chat core names the page's address and marks a page that only waits to be seen
 * (`jumpToQuestion`), and serves the sheet's menu; the page sends its answers to its computer itself.
 *
 * CDXC:Sessions 2026-12-24 DECISION: User, of the card's "Open Live page", which opened the session with the page over
 * it: "It doesn't need to take me to the chat, okay? ... a full-screen takeover that just shows me the live page directly
 * when I click on "Open Live Page" from this "Waiting for You" view." Closing it leaves the reader on the Sessions screen.
 */

import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useRef, useState } from 'react';

import { PageSheet } from '../../chat/native/cards';
import { readExportedPage, shareExportedPage } from '../../chat/native/cards/pageExport';
import { usePageLinks } from '../../chat/native/cards/pageLinks';
import { toastKindOfLevel } from '../../chat/native/ChatToast';
import type { ChatViewRequest } from '../../chat/rust/effects';
import { acquireRustChatHost } from '../../chat/rust/host';
import { useRustChat } from '../../chat/rust/useRustChat';
import { showToast } from '../../components/common/appToast';
import { visualPageAddress, type ComputerAddress } from '../../webPreview/machineLinks';
import type { TriageTarget } from './useTriageData';

const show = (message: string, error: boolean, title?: string): void => {
  showToast(message, { error, ...(title !== undefined ? { title } : {}) });
};

export type WaitingPageProps = {
  target: TriageTarget;
  /** The page's id in the chat's list of questions. */
  page: string;
  onClose: () => void;
};

export default function WaitingPage({ target, page: id, onClose }: WaitingPageProps) {
  const chat = useRustChat(target);
  const [page, setPage] = useState<ComputerAddress | null>(null);
  const latest = useRef({ target, onClose });
  latest.current = { target, onClose };

  useEffect(() => {
    const { host, release } = acquireRustChatHost(latest.current.target);
    let opened = false;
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
    host.dispatch({ type: 'jumpToQuestion', id });
    return () => {
      giveBack();
      release();
    };
  }, [id]);

  const change = useCallback((next: ComputerAddress | null): void => {
    if (next === null) latest.current.onClose();
    else setPage(next);
  }, []);
  const openLink = usePageLinks(target.machine, target.projectId, change, show);
  return (
    <PageSheet
      chat={chat}
      machine={target.machine}
      page={page}
      starredPages={chat.state?.document?.starredPages ?? []}
      inChat={false}
      onClose={onClose}
      onOpenLink={openLink}
    />
  );
}
