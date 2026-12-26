/**
 * The chat's full-screen previews that the renderer opens itself, not the core: the image viewer
 * (a transcript image or thumbnail was tapped), the table preview (a table's expand button) and the
 * larger diagram (a diagram was tapped). Desktop keeps the first two as view state on `NativeChatView` (`image_viewer`, `table_preview`);
 * nothing about them is in the document.
 *
 * Transcript rows call `openChatImageViewer` / `openChatTablePreview` / `openChatDiagramPreview`;
 * `NativeChatOverlays` draws whichever is open and closes them when the chat screen goes away.
 */

import { create } from 'zustand';

import { subscribeMaskGeneration } from '../../../broadcast/wasmMask';
import { isBroadcastModeOn } from '../../../settingsSync/broadcastMode';
import { useSyncedEntriesStore } from '../../../settingsSync/syncedEntries';

/** One image as the document projects it (`images` on a message): `transport` is `url`, `data`,
 * `read` or `none`; `read` images are fetched with the `loadImage` action. */
export type ChatImage = {
  transport?: string;
  url?: string;
  path?: string;
  label?: string;
  alt?: string;
  copyPath?: string;
  fileName?: string;
  /** The chat box's own picture: its whole reference in the draft (`[label](path)`), which Mark up's Save replaces. */
  draftReference?: string;
  [key: string]: unknown;
};

export type TablePreviewSource = { source: string; realSource?: string };
/** `svg` is the finished drawing, `source` what its Copy takes. */
export type DiagramPreviewSource = { svg: string; source: string };

type OverlayState = {
  imageViewer: { images: ChatImage[]; index: number } | null;
  tablePreview: TablePreviewSource | null;
  diagramPreview: DiagramPreviewSource | null;
};

export const useChatOverlayStore = create<OverlayState>(() => ({
  imageViewer: null,
  tablePreview: null,
  diagramPreview: null,
}));

/** Opens the full-size viewer on `images[index]`; the rest of the list is next / previous. */
export function openChatImageViewer(images: readonly ChatImage[], index: number): void {
  if (images.length === 0) return;
  useChatOverlayStore.setState({
    imageViewer: { images: [...images], index: Math.min(Math.max(0, index), images.length - 1) },
  });
}

/** Opens the larger preview of a Markdown table (its source, delimiter row included; `realSource` is the twin for Copy, never drawn). */
export function openChatTablePreview(source: string, realSource?: string): void {
  useChatOverlayStore.setState({ tablePreview: realSource !== undefined ? { source, realSource } : { source } });
}

/** Opens a drawn Mermaid diagram full screen; `source` is its real text for Copy, never drawn. */
export function openChatDiagramPreview(svg: string, source: string): void {
  useChatOverlayStore.setState({ diagramPreview: { svg, source } });
}

export function closeChatOverlays(): void {
  useChatOverlayStore.setState({ imageViewer: null, tablePreview: null, diagramPreview: null });
}

const staleListeners = new Set<() => void>();

/** For previews drawn outside a chat (`MarkdownBox`): `close` runs when Broadcast mode closes the chat's own. */
export function onPreviewsStale(close: () => void): () => void {
  staleListeners.add(close);
  return () => {
    staleListeners.delete(close);
  };
}

function closeStalePreviews(): void {
  closeChatOverlays();
  for (const close of [...staleListeners]) close();
}

/*
 * CDXC:ScreenshotMode 2026-12-19 WHY: an open preview keeps the text it was opened with, so a table opened before
 * Broadcast mode was turned on elsewhere kept showing its email (Astra seventh check). A preview is closed whenever
 * Broadcast mode flips or its private values change; opened again, it carries the text as drawn now.
 */
let broadcastMode = isBroadcastModeOn();
useSyncedEntriesStore.subscribe(() => {
  const next = isBroadcastModeOn();
  if (next === broadcastMode) return;
  broadcastMode = next;
  closeStalePreviews();
});
subscribeMaskGeneration(() => {
  if (isBroadcastModeOn()) closeStalePreviews();
});
