/**
 * A drawn string inside a `<Text>`, masked like `useWasmMaskedText` while Broadcast mode is on: `<Text><Masked
 * text={title} /></Text>`. For places where a hook can't go (after an early return, inside a `.map`).
 */

import type { ReactElement } from 'react';

import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { maskHomePath } from './mask';
import { useWasmMaskedText } from './wasmMask';

export function Masked({ text, chat }: { text: string | null | undefined; chat?: boolean }): ReactElement {
  return <>{useWasmMaskedText(text ?? '', chat === true ? { chat: true } : undefined)}</>;
}

/**
 * A file path inside a `<Text>`: in Broadcast mode the home folder is drawn as `~` (`maskHomePath`) and the rest is
 * masked like any drawn text. CDXC:ScreenshotMode 2026-12-20 WHY: export paths named the computer's user
 * (`/home/alice/…`, Astra review); the phone doesn't know a remote computer's home folder, so the mask alone missed it.
 */
export function MaskedPath({ path }: { path: string | null | undefined }): ReactElement {
  const broadcastMode = useBroadcastMode();
  const real = path ?? '';
  return <>{useWasmMaskedText(broadcastMode ? maskHomePath(real) : real)}</>;
}
