/**
 * The chat's Mermaid diagrams, each drawn once: a row asks for its diagram (`useDiagram`), the hidden page
 * (`DiagramDrawer.tsx`) draws them one at a time, and the row shows the finished picture.
 *
 * CDXC:SessionChat 2026-12-24 WHY: a WebView per diagram would stutter the list, because the list takes rows out and
 * puts them back while the reader scrolls. Only one page draws, a row holds a plain picture, and the size of every drawn
 * diagram is remembered so a row that comes back is the right height at once.
 * SEE-ALSO: apps/desktop/src/app/native_chat/mermaid.rs, the desktop's cache and card.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';

export type DrawnDiagram = {
  state: 'drawn';
  /** The drawing itself, for the larger view (`cards/DiagramPreview.tsx`). */
  svg: string;
  /** The diagram's own size in points. */
  width: number;
  height: number;
  /** The painted copy the row shows, a `data:` address; null when this diagram cannot be painted, so the row shows its text. */
  picture: string | null;
};

export type Diagram =
  | { state: 'drawing' }
  | DrawnDiagram
  /** Its text shows instead: Mermaid cannot read it, or (with `again`, when it is tried once more) it was never drawn. */
  | { state: 'text'; again: number | null };

export type DiagramJob = { key: string; source: string; light: boolean };

const DRAWING: Diagram = { state: 'drawing' };
const TEXT: Diagram = { state: 'text', again: null };

/** Mermaid refuses more than this and draws a bomb with "Maximum text size" instead of failing. */
const SOURCE_LIMIT = 50_000;
/** Painted diagrams kept while no row shows them. */
const KEPT = 24;
/** How long after a diagram was given up on it is tried again, once it comes back on screen. */
const TRY_AGAIN_MS = 30_000;

const diagrams = new Map<string, Diagram>();
/** How many rows on screen show each diagram. */
const wanted = new Map<string, { job: DiagramJob; rows: number }>();
const listeners = new Set<() => void>();
let running: string | null = null;

function changed(): void {
  for (const listener of listeners) listener();
}

export function subscribeDiagrams(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function keyOf(source: string, light: boolean): string {
  return `${light ? 'light' : 'dark'}\n${source}`;
}

/** The diagram to draw now: the one asked for last, which is the one the reader just scrolled to. */
export function nextDiagram(): DiagramJob | null {
  if (running !== null) return null;
  const jobs = [...wanted.values()].reverse();
  return jobs.find(({ job }) => diagrams.get(job.key)?.state === 'drawing')?.job ?? null;
}

export function hasDiagramWork(): boolean {
  return running !== null || nextDiagram() !== null;
}

export function diagramStarted(key: string): void {
  running = key;
}

/** `drawn` is null for text Mermaid cannot read. */
export function diagramFinished(key: string, drawn: DrawnDiagram | null): void {
  finish(key, drawn ?? TEXT);
}

/** The page took too long over it or stopped while drawing it. */
export function diagramGivenUp(key: string): void {
  finish(key, { state: 'text', again: Date.now() + TRY_AGAIN_MS });
}

function finish(key: string, diagram: Diagram): void {
  if (running === key) running = null;
  // Set again so the newest is last: the oldest that no row shows is let go first.
  diagrams.delete(key);
  diagrams.set(key, diagram);
  let spare = diagrams.size - KEPT;
  for (const old of [...diagrams.keys()]) {
    if (spare <= 0) break;
    if (wanted.has(old) || old === key) continue;
    diagrams.delete(old);
    spare -= 1;
  }
  changed();
}

/** The page that draws went away before it finished: the diagram waits for the next one. */
export function diagramInterrupted(): void {
  if (running === null) return;
  running = null;
  changed();
}

/** The drawing code could not be loaded (no internet): every waiting diagram shows its text. */
export function diagramsUnavailable(): void {
  running = null;
  const text: Diagram = { state: 'text', again: Date.now() + TRY_AGAIN_MS };
  for (const [key, diagram] of diagrams) if (diagram.state === 'drawing') diagrams.set(key, text);
  changed();
}

function want(job: DiagramJob): () => void {
  const held = wanted.get(job.key);
  // Moved to the end: what was asked for last is drawn first.
  wanted.delete(job.key);
  wanted.set(job.key, { job, rows: (held?.rows ?? 0) + 1 });
  const known = diagrams.get(job.key);
  if (known === undefined || (known.state === 'text' && known.again !== null && Date.now() >= known.again)) {
    diagrams.set(job.key, DRAWING);
  }
  changed();
  return () => {
    const entry = wanted.get(job.key);
    if (entry === undefined) return;
    entry.rows -= 1;
    if (entry.rows > 0) return;
    wanted.delete(job.key);
    // Scrolled past before its turn: not drawn until it is back on screen.
    if (diagrams.get(job.key)?.state === 'drawing' && running !== job.key) diagrams.delete(job.key);
  };
}

/** The diagram of one ```mermaid block. `enabled` is false outside a chat, where nothing draws: its text shows. */
export function useDiagram(source: string, light: boolean, enabled: boolean): Diagram {
  const key = keyOf(source, light);
  const drawable = enabled && source.trim().length > 0 && source.length <= SOURCE_LIMIT;
  const read = useCallback(() => diagrams.get(key) ?? DRAWING, [key]);
  const diagram = useSyncExternalStore(subscribeDiagrams, read);
  useEffect(() => (drawable ? want({ key, source, light }) : undefined), [drawable, key, light, source]);
  return drawable ? diagram : TEXT;
}
