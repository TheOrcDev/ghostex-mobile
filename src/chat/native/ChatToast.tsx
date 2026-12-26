/**
 * The chat's notices ("Copied", a link's error, the Inbox's Undo) on the app's shared toast (`appToast.tsx`), and where they
 * stand: at the bottom of the transcript, over the cards and the chat box (`NativeChatScreen.tsx`), as the desktop puts a
 * chat's toast above its Inbox bar or chat box (CDXC:AppModal 2026-12-22 in apps/desktop/src/app/window/toast/placement.rs).
 */

import { useEffect, useRef } from 'react';

import { ToastPlace } from '../../components/common/appToast';
import { noticeShownMs, showToast, type Notice } from '../../components/common/toastStore';
import type { ToastKind } from '../../components/common/toastLook';

/** One toast; a new `id` shows it again even with the same words. */
export type Toast = Pick<Notice, 'id' | 'title' | 'message' | 'error' | 'kind' | 'action' | 'durationMs'> | null;

/** The dot's kind for a chat toast request's `level`. */
export function toastKindOfLevel(level: string | undefined): ToastKind | undefined {
  return level === 'info' || level === 'success' || level === 'warning' || level === 'error' ? level : undefined;
}

/** `active` while the chat is the one in view: a notice that comes while it is not shows for what is left of its time. */
export function ChatToast({ toast, active }: { toast: Toast; active: boolean }) {
  const waits = useRef<{ toast: Toast; since: number; shown: boolean }>({ toast: null, since: 0, shown: false });
  useEffect(() => {
    if (toast === null) return;
    if (waits.current.toast !== toast) waits.current = { toast, since: Date.now(), shown: false };
    if (!active || waits.current.shown) return;
    waits.current.shown = true;
    const { id: _, message, ...options } = toast;
    const left = (noticeShownMs(toast) ?? Infinity) - (Date.now() - waits.current.since);
    if (left > 0) showToast(message, { ...options, ...(left === Infinity ? {} : { durationMs: left }) });
  }, [toast, active]);
  return <ToastPlace active={active} bottom={4} />;
}
