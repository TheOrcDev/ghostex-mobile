/**
 * The live announcement of feed changes: `/api/events?stream=notifications`, a socket
 * for feed changes, lifecycle, approvals, switches and account meter changes. The announcement
 * carries no rows; the phone reads the feed again (`api.rs`: `/api/readNotificationFeed` stays the one
 * projection).
 *
 * Opened only when the computer's `ghostex server endpoint` lists the capability `notificationStream`:
 * a gxserver without that capability treats any `stream` other than `sessionChat` as the whole unfiltered event hub
 * (`server/src/server/ws.rs` at 86b287b1), which would pour every presentation change and chat frame
 * through the SSH forward. Without it the phone polls the feed (`eventSource.ts`).
 */

import type { GxserverLink } from '../chat/rust/machine-link';

export const NOTIFICATION_STREAM_CAPABILITY = 'notificationStream';

/** `GXSERVER_PROTOCOL_VERSION`, as the chat socket speaks it. */
const PROTOCOL_VERSION = 1;
const PROTOCOL_HEADER = 'x-gxserver-protocol-version';

/** React Native's WebSocket constructor, whose third argument the DOM typings do not know. */
type HeaderWebSocket = new (
  url: string,
  protocols: string | string[] | undefined,
  options: { headers: Record<string, string> },
) => WebSocket;

/**
 * Opens the stream; `onChanged` on each feed change, `onClosed` once when it ends, `onStopping` when the
 * computer's gxserver says it is stopping (a restart or an update), `onApproval` for each approval request
 * made or answered there (`approvalRequestsChanged`, which a gxserver since 11.12.0 passes on this socket:
 * CDXC:Security 2026-11-20 in `security/approvalAlerts.ts`), `onInboxChanged` when what waits in its projects changed
 * (`inbox/store.ts`). Returns a close function.
 */
export function openFeedStream(
  link: GxserverLink,
  onChanged: () => void,
  onClosed: () => void,
  onStopping?: () => void,
  onStarted?: () => void,
  onApproval?: (frame: { change?: unknown; request?: unknown }) => void,
  onSwitchRequest?: (frame: { request?: unknown }) => void,
  onMetersChanged?: () => void,
  onInboxChanged?: () => void,
  onRemoteScreenState?: (frame: Record<string, unknown>) => void,
  onOpen?: () => void,
): () => void {
  const url = `ws://127.0.0.1:${link.localPort}/api/events?protocolVersion=${PROTOCOL_VERSION}&stream=notifications`;
  // React Native's WebSocket takes headers, so the token never travels in the URL. The cast holds: React
  // Native's global WebSocket constructor accepts that third options argument, which the DOM typings lack.
  const socket = new (WebSocket as unknown as HeaderWebSocket)(url, undefined, {
    headers: { Authorization: `Bearer ${link.authToken}`, [PROTOCOL_HEADER]: String(PROTOCOL_VERSION) },
  });
  let closed = false;
  const finish = (): void => {
    if (closed) return;
    closed = true;
    onClosed();
  };
  socket.onopen = () => {
    if (closed) return;
    onOpen?.();
  };
  socket.onmessage = (event: WebSocketMessageEvent) => {
    if (typeof event.data !== 'string') return;
    try {
      const frame = JSON.parse(event.data) as { type?: unknown; change?: unknown; request?: unknown } | null;
      // A restarted gxserver may have written rows while it came up; read the feed again then too.
      if (frame?.type === 'notificationFeedChanged' || frame?.type === 'serverStarted') onChanged();
      else if (frame?.type === 'serverStopping') onStopping?.();
      if (frame?.type === 'serverStarted') onStarted?.();
      if (frame?.type === 'approvalRequestsChanged') onApproval?.(frame);
      if (frame?.type === 'accountMetersChanged') onMetersChanged?.();
      if (frame?.type === 'inboxChanged') onInboxChanged?.();
      if (frame?.type === 'switchRequest') onSwitchRequest?.(frame);
      if (frame?.type === 'remoteScreenStateChanged') onRemoteScreenState?.(frame as Record<string, unknown>);
    } catch {
      // Not a frame of this stream.
    }
  };
  socket.onerror = () => {
    // `onclose` follows and does the work.
  };
  socket.onclose = finish;
  return () => {
    finish();
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  };
}
