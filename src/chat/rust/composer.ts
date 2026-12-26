/**
 * The composer text the phone owns, and the composer requests the core addresses to it.
 *
 * On desktop the text field lives in the view (`apps/desktop/src/app/native_chat/state.rs`:
 * `draft`, `draft_id`, `draft_revision`, `composer_ready`, `pending_send`) and the view performs
 * the composer requests the core's effects become (`composerInit`, `composer`,
 * `composerClearExpected`, `draftSubmitted`, `submissionFailed`, `draftReceived`,
 * `returnedPrompt`, `attachmentReferences`, and the `readNativeComposer` read). The phone host
 * keeps that model here, so the native screen only binds a `TextInput` to `text` and reports
 * edits, focus, blur and Send, and every rule about what those mean stays where desktop keeps it.
 *
 * Offsets (`caret`, `selection`) are UTF-16, which is what a JavaScript string index already is.
 */

import type { ChatDocument } from './document';
import { nextDraftVersion, randomUuid } from './host-records';
import type { UserAction } from './actions';
import { endAnswerHoldForSend } from '../native/transcript/answerHold';
import { looksLikeSecret } from './secretLike';
import { unsendMs } from '../../settingsSync/unsend';
import { useTranscriptBottomStore } from '../native/transcript/bottomStore';
import {
  findUploadTokens,
  insertUploadTokens,
  landedReferences,
  nextReferenceLabel,
  referenceNoun,
  replaceUploadToken,
  stripUploadTokens,
  uploadPath,
  type UploadTokenState,
} from './uploadTokens';

/** How long after the first Send of key-looking text a second one is the same tap, not a confirmation. */
const SECOND_SEND_AFTER_MS = 500;

/** A 32-bit FNV-1a hash: the confirmed text is remembered without keeping a copy of it. */
function textHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** What a submission does; `interrupt` is Interrupt & Send. */
export type SubmitMode = 'send' | 'sendNow' | 'queue' | 'compact' | 'handoff' | 'interrupt';

export type SubmitOptions = {
  /** Skip the Ask-on-Enter compact-before-sending hold (used by the card's "Send now" button). */
  bypassCompactPrompt?: boolean;
};

export type ComposerModelState = {
  /** The field's text. */
  text: string;
  /** Where the caret should go after a host replacement, or null to leave it. */
  caret: number | null;
  /** The selection the screen last reported. */
  selection: { start: number; end: number };
  /** Bumped whenever the HOST replaced `text`, so the screen knows to push it into its input. */
  replaceSequence: number;
  /** The replacement came from history recall (desktop makes it undoable differently). */
  fromHistory: boolean;
  clientId: string;
  draftId: string;
  /** The draft revision, bumped per edit; the wire claims `max(1, revision)`. */
  revision: number;
  /** The boot read answered; edits and saves go to the core only from here on. */
  ready: boolean;
  /** A send left the composer and has not settled. Send does not wait for it: the core holds later sends behind it. */
  pendingSend: boolean;
  /**
   * A send pressed while an upload's pills were on their way into the field (uploaded, not written
   * yet): its mode, sent the moment they are in. An upload still uploading does not hold a send:
   * the send takes it along (core `composer/attaching.rs`). Desktop: `composer_attach.rs`.
   */
  heldSend: SubmitMode | null;
  /**
   * Pictures whose upload failed twice (`RustChatHost.attachFiles` tries again once by itself): they stay in the chat
   * box, marked failed, and the next Send uploads them again and takes them along.
   * CDXC:Clipboard 2026-11-15 DECISION (issue #618, Q3274 A): a failed picture never leaves the chat box; Ghostex
   * retries once by itself, then shows it failed; pressing Send again retries the upload (not a tap on the picture).
   */
  failedPictures: readonly FailedPicture[];
  /**
   * The uploads whose stand-in reference is in the text (`uploadTokens.ts`), by token: on their way, or failed.
   * A stand-in whose token is not here was left by an upload this phone no longer runs (the app restarted).
   */
  uploadTokens: Readonly<Record<number, UploadTokenState>>;
  /**
   * The draft (its id and revision) whose first Send was held for looking like a key or token, and when: the field
   * shows a warning while it is unedited, and a second Send at least `SECOND_SEND_AFTER_MS` later posts it
   * (`secretLike.ts`). Desktop: `secret_send_warning.rs`.
   */
  secretHeld: { draftId: string; revision: number; at: number } | null;
};

/**
 * A picture still on the phone whose upload failed (`ComposerModelState.failedPictures`); `token` names its stand-in
 * in the text, which Send's retry lands in place.
 */
export type FailedPicture = { key: number; uri: string; name?: string; error: string; token?: number };

/** A failed picture of a chat box that closed (`ComposerModel.leftPictures`), and whether its stand-in was in the text. */
export type LeftPicture = FailedPicture & { inText: boolean };

export type ComposerHooks = {
  dispatch(action: UserAction): void;
  document(): ChatDocument | null;
  onChange(): void;
  /** Send was pressed while `sendBlockedReason` holds: show the core's `sendBlockedToast`. */
  onSendBlocked(reason: string): void;
  onFocusRequested(): void;
};

export class ComposerModel {
  state: ComposerModelState = {
    text: '',
    caret: null,
    selection: { start: 0, end: 0 },
    replaceSequence: 0,
    fromHistory: false,
    clientId: '',
    draftId: randomUuid(),
    revision: 0,
    ready: false,
    pendingSend: false,
    heldSend: null,
    failedPictures: [],
    uploadTokens: {},
    secretHeld: null,
  };

  /** The last stand-in token handed out (`placeUploads`). */
  private lastUploadToken = 0;

  /**
   * Uploads still on their way into the field: being uploaded, or uploaded with their pills not in
   * the text yet. Counted here, not from the document, which answers a turn later.
   */
  private readonly uploads: { next: number; saving: number[]; claimed: number[]; inserting: number } = {
    next: 0,
    saving: [],
    claimed: [],
    inserting: 0,
  };

  private selectionSent: { text: string; caret: number } | null = null;

  /** Uploads a send took whose stand-in the user had already deleted: they land nowhere (`takeDropped`). */
  private readonly droppedTokens = new Set<number>();

  /** A hash of the key-looking text the user last confirmed with a second Send, so a Retry of it goes at once. */
  private secretConfirmed: number | null = null;
  /**
   * References (`](path)`) to long pastes whose text looks like a key (`longPaste.ts`): the chat box holds only the
   * file's reference, so Send's key warning looks for these too, as desktop's does (`secret_send_warning.rs`).
   */
  private secretReferences: string[] = [];

  /** When the Ask-on-Enter compact prompt opened, to ignore a rapid double-tap on Send. */
  private compactPromptOpenedAt: number | null = null;

  /** The field has the keyboard (`focused`, `blurred`). */
  private hasKeyboard = false;

  /**
   * The text as it was when Send was pressed on a new chat that moves first (`holdText`), kept up with its pictures.
   *
   * CDXC:Drafts 2026-12-26 WHY: the move can take half a minute when its answer is lost, and the box stays open meanwhile, so a half-typed edit went out with the message. What was there at Send goes; the rest stays as the next message, as on the computer.
   */
  private held: string | null = null;

  constructor(private readonly hooks: ComposerHooks) {}

  private set(next: Partial<ComposerModelState>): void {
    this.state = { ...this.state, ...next };
    this.hooks.onChange();
  }

  private version(): { draftId: string; revision: number } {
    return { draftId: this.state.draftId, revision: Math.max(1, this.state.revision) };
  }

  // ---- the screen's input --------------------------------------------------------------------

  /** The user typed (desktop's `InputEvent::Change`). */
  edited(text: string, selection?: { start: number; end: number }): void {
    if (text === this.state.text) {
      if (selection) this.selected(selection);
      return;
    }
    this.set({
      text,
      revision: this.state.revision + 1,
      caret: null,
      ...(selection ? { selection } : {}),
    });
    this.persist();
    if (selection) this.selected(selection);
  }

  /**
   * The caret or selection moved (the screen reports it after every edit too). The core reads it
   * for the `@` / `$` / `/` popup; like `suggestions/window.rs`, an unchanged (text, caret) pair is
   * not sent again.
   */
  selected(selection: { start: number; end: number }): void {
    this.state = { ...this.state, selection };
    const sent = this.selectionSent;
    if (sent !== null && sent.text === this.state.text && sent.caret === selection.end) return;
    this.selectionSent = { text: this.state.text, caret: selection.end };
    this.hooks.dispatch({ type: 'composerSelection', text: this.state.text, caret: selection.end });
  }

  focused(): void {
    this.hasKeyboard = true;
  }

  /** Blur pushes the draft to gxserver, as desktop's `InputEvent::Blur` does. */
  blurred(): void {
    this.hasKeyboard = false;
    this.save();
  }

  /**
   * Where Dictate's words go in the field as it is now: over the selection (at the caret when
   * nothing is selected), or after the text when the field has no keyboard (it has no caret the
   * reader chose then).
   */
  dictationPoint(): { text: string; start: number; end: number } {
    const { text, selection } = this.state;
    if (!this.hasKeyboard) return { text, start: text.length, end: text.length };
    const start = Math.min(selection.start, selection.end, text.length);
    return { text, start, end: Math.min(Math.max(selection.start, selection.end), text.length) };
  }

  holdText(): void {
    this.held = this.state.text;
  }

  heldText(): string | null {
    return this.held;
  }

  /** What the box holds besides `sent`: what was typed after it, or all of it when `sent` itself was edited. */
  typedSince(sent: string): string {
    const { text } = this.state;
    return text.startsWith(sent) ? text.slice(sent.length).trimStart() : text;
  }

  /** Whether an upload's pills are on their way into the field. */
  takingUploads(): boolean {
    return this.uploads.inserting > 0;
  }

  /** Whether a picture of `text` is still going up. */
  uploadsIn(text: string): boolean {
    return findUploadTokens(text).some(({ token }) => this.state.uploadTokens[token] === 'uploading');
  }

  /** Whether the composer currently has non-empty text or attachments that can be sent. */
  hasDraftToSend(): boolean {
    if (this.uploads.saving.length > 0 || this.uploads.inserting > 0 || this.state.failedPictures.length > 0) {
      return true;
    }
    const { text: sent } = stripUploadTokens(this.state.text);
    return sent.trim().length > 0;
  }

  /** Closes an open compact-before-sending card without changing Don't ask again preferences. */
  dismissCompactPrompt(): boolean {
    this.compactPromptOpenedAt = null;
    if (this.hooks.document()?.compactBeforeSend?.open !== true) return false;
    this.hooks.dispatch({ type: 'compactPromptClose' });
    return true;
  }

  /** Clears the rapid-double-tap timer for the compact-before-sending prompt. */
  clearCompactPromptGuard(): void {
    this.compactPromptOpenedAt = null;
  }

  /**
   * Holds a plain Send on a qualifying long, cold chat so the user can choose to compact first
   * (`packages/gx-chat-core/src/composer/compact_prompt.rs`, desktop `native_chat/compact_prompt.rs`).
   */
  private holdCompactBeforeSend(
    mode: Exclude<SubmitMode, 'interrupt'>,
    interrupt: boolean,
    sent: string,
    options?: SubmitOptions,
  ): boolean {
    if (mode !== 'send' || interrupt || options?.bypassCompactPrompt === true) {
      this.compactPromptOpenedAt = null;
      return false;
    }
    if (sent.trimStart().startsWith('/')) {
      return false;
    }
    const offer = this.hooks.document()?.compactBeforeSend ?? null;
    if (offer === null) {
      this.compactPromptOpenedAt = null;
      return false;
    }
    if (offer.open === true) {
      const tooSoon =
        this.compactPromptOpenedAt !== null && Date.now() - this.compactPromptOpenedAt < SECOND_SEND_AFTER_MS;
      if (tooSoon) return true;
      this.compactPromptOpenedAt = null;
      return false;
    }
    this.compactPromptOpenedAt = Date.now();
    this.hooks.dispatch({ type: 'compactPromptOpen' });
    return true;
  }

  /**
   * Send, Queue, Compact, Handoff, or Interrupt & Send (a send that stops the agent's running turn
   * first), with desktop's gates (`native_chat/composer.rs`, `submit`).
   * Returns whether the text left the composer.
   */
  submit(requested: SubmitMode, options?: SubmitOptions): boolean {
    const interrupt = requested === 'interrupt';
    const mode = interrupt || requested === 'sendNow' ? 'send' : requested;
    const document = this.hooks.document();
    const sendNow =
      requested === 'sendNow' ||
      (mode === 'send' && (options?.bypassCompactPrompt === true || document?.compactBeforeSend?.open === true));
    if (!this.state.ready) return false;
    // An upload's pills on their way into the field: the message waits the moment it takes them.
    if (this.uploads.inserting > 0) {
      this.set({ heldSend: requested });
      return false;
    }
    // CDXC:Clipboard 2026-11-09 DECISION: a picture still uploading goes with the message, which
    // leaves now and waits for it in the transcript (core `composer/attaching.rs`, where the
    // user's words are). Even a message of pictures alone.
    const uploading = this.uploads.saving.length > 0;
    // The stand-ins of uploads still on their way never leave: the core writes their landed references where the
    // first one stood (`caret`), the way it writes them at the caret for a send made before the stand-ins existed.
    const { text: sent, firstAt } = stripUploadTokens(this.state.text);
    if (sent.trim().length === 0 && !uploading) return false;
    if (mode !== 'send' && mode !== 'handoff' && document?.queue.capabilities.canQueue !== true) return false;
    const blocked = document?.sendBlockedReason ?? null;
    if (blocked !== null) {
      this.hooks.onSendBlocked(blocked);
      return false;
    }
    if (mode === 'send' && typeof document?.composerCommand === 'string') {
      this.hooks.dispatch({ type: 'completeComposerCommand' });
      return false;
    }
    // Text that looks like a key waits for a second Send of the same, unedited text (`secretLike.ts`). A second Send
    // within half a second is the same tap (a double tap), and a Retry of text already confirmed does not ask again.
    this.secretReferences = this.secretReferences.filter((path) => this.state.text.includes(`](${path})`));
    if ((looksLikeSecret(sent) || this.secretReferences.length > 0) && textHash(sent) !== this.secretConfirmed) {
      const held = this.state.secretHeld;
      const warned = held !== null && held.draftId === this.state.draftId && held.revision === this.state.revision;
      if (!warned || held === null) {
        this.set({ secretHeld: { draftId: this.state.draftId, revision: this.state.revision, at: Date.now() } });
        return false;
      }
      if (Date.now() - held.at < SECOND_SEND_AFTER_MS) return false;
      this.secretConfirmed = textHash(sent);
    }
    // Long chats whose prompt cache expired offer to compact first (`compact_prompt.rs`, Q4396).
    if (requested !== 'sendNow' && this.holdCompactBeforeSend(mode, interrupt, sent, options)) return false;
    // The core strips the stand-ins itself and sends the text as the draft's next revision (gx-chat-core
    // `composer/upload_tokens.rs`): sent here without them under this revision, gxserver refused a draft it had
    // already saved with them ("Two editors changed the same draft revision").
    const submission = {
      type: mode,
      text: this.state.text,
      draftVersion: this.version(),
      unsendMs: unsendMs(),
      // This chat box draws the line a waiting `/clear` shows (`native/composer/ClearArmedLine.tsx`).
      ...(mode === 'send' ? { clearArm: true } : {}),
      ...(sendNow ? { sendNow } : {}),
      ...(interrupt ? { interrupt } : {}),
      ...(uploading ? { caret: firstAt ?? utf16Caret(sent, this.state.selection.end) } : {}),
    } as UserAction;
    if (uploading) {
      this.uploads.claimed.push(...this.uploads.saving.splice(0));
      const kept = new Set(findUploadTokens(this.state.text).map((entry) => entry.token));
      for (const [token, state] of Object.entries(this.state.uploadTokens)) {
        if (state === 'uploading' && !kept.has(Number(token))) this.droppedTokens.add(Number(token));
      }
    }
    this.set({
      pendingSend: true,
      text: '',
      draftId: randomUuid(),
      revision: 1,
      caret: 0,
      replaceSequence: this.state.replaceSequence + 1,
      fromHistory: false,
      uploadTokens: {},
      secretHeld: null,
    });
    // A message sent (not queued) brings the list back to the bottom wherever the reader had
    // scrolled, as desktop's `follow_tail_for_send` (native_chat/answer_anchor.rs, where the reason
    // is); an answer hold keeps its own rule (`answerHold.ts`). Other modes leave the list alone.
    if (mode === 'send' && (sendNow || interrupt || !document?.sendWillQueue) && !endAnswerHoldForSend()) {
      useTranscriptBottomStore.getState().jumpToBottom?.();
    }
    this.hooks.dispatch(submission);
    return true;
  }

  // ---- the core's composer requests ----------------------------------------------------------

  /** `composerInit`: the boot read's client id, draft identity and stored text. */
  init(read: { clientId?: unknown; entry?: unknown }, sessionId: string, left: readonly LeftPicture[] = []): void {
    const entry = (read.entry ?? {}) as { text?: unknown; parked?: unknown; submitted?: unknown; version?: unknown };
    const version = (entry.version ?? {}) as { draftId?: unknown; revision?: unknown };
    // A core that restarted (its page crashed or reloaded) finds the field already ready: what it
    // shows is the draft, however far the last save got, and adding it to the restored copy doubled
    // it. Only text typed before the first boot read answered goes after the restored draft.
    const restarted = this.state.ready;
    const typedBeforeReady = !restarted && this.state.revision > 0 ? this.state.text : null;
    const restored =
      entry.parked === true || entry.submitted === true ? '' : typeof entry.text === 'string' ? entry.text : '';
    const text = restarted ? this.state.text : typedBeforeReady === null ? restored : `${restored}${typedBeforeReady}`;
    this.set({
      clientId: typeof read.clientId === 'string' ? read.clientId : '',
      draftId: typeof version.draftId === 'string' ? version.draftId : nextDraftVersion().draftId,
      revision: typeof version.revision === 'number' ? version.revision : 1,
      ready: true,
      text,
      caret: null,
      replaceSequence: text === this.state.text ? this.state.replaceSequence : this.state.replaceSequence + 1,
    });
    if (!restarted) this.restorePictures(left);
    // The new core gets what the field shows when it is not what the store held.
    if (typedBeforeReady !== null || (restarted && text !== restored)) {
      this.set({ revision: this.state.revision + 1 });
      this.persist();
      this.save();
    }
    // The stash badge and the session-note dot need their first read (`native-composer-chrome.ts`).
    this.hooks.dispatch({ type: 'refreshComposerChrome', sessionId });
  }

  /** The failed pictures the chat box holds as its chat closes: they are on this phone only, so no draft brings them back. */
  leftPictures(): LeftPicture[] {
    const present = new Set(findUploadTokens(this.state.text).map((entry) => entry.token));
    return this.state.failedPictures.map((picture) => ({
      ...picture,
      inText: picture.token !== undefined && present.has(picture.token),
    }));
  }

  /** Puts them back as the chat opens again, but for one whose stand-in left the draft meanwhile (sent or edited elsewhere). */
  private restorePictures(left: readonly LeftPicture[]): void {
    const present = new Set(findUploadTokens(this.state.text).map((entry) => entry.token));
    for (const { inText, key: _key, ...picture } of left) {
      if (!inText || (picture.token !== undefined && present.has(picture.token))) this.uploadFailed(picture);
    }
  }

  /** An upload into the field began (`RustChatHost.attachFiles`); answers the id the core knows it by. */
  uploadStarted(): number {
    this.uploads.next += 1;
    this.uploads.saving.push(this.uploads.next);
    return this.uploads.next;
  }

  /** Whether a send took upload `token` after its stand-in was deleted, so it goes nowhere; asked once. */
  takeDropped(token: number): boolean {
    return this.droppedTokens.delete(token);
  }

  /**
   * Upload `id` ended; with `references` its pills are on their way (`attachmentReferences`),
   * unless a send took it, whose message they go to instead. Answers whether a send had taken it.
   */
  uploadFinished(id: number, references: boolean): boolean {
    const claimed = this.uploads.claimed.indexOf(id);
    if (claimed >= 0) {
      this.uploads.claimed.splice(claimed, 1);
      return true;
    }
    const at = this.uploads.saving.indexOf(id);
    if (at >= 0) this.uploads.saving.splice(at, 1);
    if (references) this.uploads.inserting += 1;
    return false;
  }

  /**
   * A picture's upload failed for good: it stays in the chat box, marked failed (`failedPictures`), and so does its
   * stand-in in the text, when the user kept it.
   */
  uploadFailed(picture: Omit<FailedPicture, 'key'>): void {
    this.uploads.next += 1;
    const token = picture.token;
    const kept = token !== undefined && findUploadTokens(this.state.text).some((entry) => entry.token === token);
    this.set({
      failedPictures: [...this.state.failedPictures, { ...picture, key: this.uploads.next }],
      ...(kept ? { uploadTokens: { ...this.state.uploadTokens, [token]: 'failed' as const } } : {}),
    });
  }

  /**
   * Uploads that just began (a paste, a keyboard image, a drop, a pick): a stand-in reference for each goes in at
   * the caret now, over any selection, and the caret goes after them. Answers each upload's token, in order.
   */
  placeUploads(names: readonly string[]): number[] {
    if (names.length === 0) return [];
    // A stand-in left in a saved draft by an earlier run keeps its number: new ones count on past it.
    for (const entry of findUploadTokens(this.state.text)) this.lastUploadToken = Math.max(this.lastUploadToken, entry.token);
    const uploads = names.map((name) => ({ token: ++this.lastUploadToken, name }));
    const { start, end } = this.state.selection;
    const edit = insertUploadTokens(this.state.text, start, end, uploads);
    const states = { ...this.state.uploadTokens };
    for (const upload of uploads) states[upload.token] = 'uploading';
    this.set({ uploadTokens: states });
    this.write(edit.text, edit.caret);
    // The box takes the keyboard after a pick, as it did when the reference landed.
    this.hooks.onFocusRequested();
    return uploads.map((upload) => upload.token);
  }

  /**
   * The picture `reference` (its whole `[label](path)`) is being uploaded again as `name`, marked up: its reference
   * becomes a stand-in with the same label where it stands, so "Image #2" stays "Image #2". Answers the stand-in's
   * token for `attachFiles`, or null when the reference has left the text.
   */
  replaceWithUpload(reference: string, name: string): number | null {
    const text = this.state.text;
    const start = text.indexOf(reference);
    const label = /^\[((?:\\.|[^\]\\\r\n])*)\]\(/u.exec(reference)?.[1];
    if (start < 0 || label === undefined) return null;
    for (const entry of findUploadTokens(text)) this.lastUploadToken = Math.max(this.lastUploadToken, entry.token);
    const token = ++this.lastUploadToken;
    const standIn = `[${label.trim().length > 0 ? label : nextReferenceLabel(text, referenceNoun(name))}](${uploadPath(token)})`;
    const end = start + reference.length;
    const shift = standIn.length - reference.length;
    const map = (offset: number): number =>
      offset <= start ? offset : offset >= end ? offset + shift : start + standIn.length;
    const { selection } = this.state;
    this.set({
      uploadTokens: { ...this.state.uploadTokens, [token]: 'uploading' },
      selection: { start: map(selection.start), end: map(selection.end) },
    });
    this.write(text.slice(0, start) + standIn + text.slice(end), null);
    return token;
  }

  /** A long paste that looks like a key went in as the file at `path` (its stand-in's, then the landed one). */
  noteSecretReference(path: string): void {
    if (!this.secretReferences.includes(path)) this.secretReferences.push(path);
  }

  /** A failed upload goes up again (Send): its stand-in shows it on its way. */
  retryingUpload(token: number): void {
    this.set({ uploadTokens: { ...this.state.uploadTokens, [token]: 'uploading' } });
  }

  /**
   * Upload `token` landed at `paths`: its stand-in becomes their references where it stands, the caret and the rest
   * of the text untouched. With no paths (or a failed picture's remove button) the stand-in goes. Answers whether
   * the stand-in was still there; one the user deleted keeps the upload out of the text.
   */
  landUpload(token: number, paths: readonly string[]): boolean {
    if (this.held !== null) {
      const inHeld = findUploadTokens(this.held).find((entry) => entry.token === token);
      const references = inHeld !== undefined && paths.length > 0 ? landedReferences(this.held, inHeld, paths) : '';
      this.held = replaceUploadToken(this.held, token, references)?.text ?? this.held;
    }
    const text = this.state.text;
    const standIn = findUploadTokens(text).find((entry) => entry.token === token);
    const states = { ...this.state.uploadTokens };
    delete states[token];
    if (standIn === undefined) {
      this.set({ uploadTokens: states });
      return false;
    }
    const references = paths.length > 0 ? landedReferences(text, standIn, paths) : '';
    const edit = replaceUploadToken(text, token, references);
    if (edit === null) return false;
    const map = (offset: number): number =>
      offset <= edit.start ? offset : offset >= edit.end ? offset + edit.shift : edit.start + references.length;
    const selection = { start: map(this.state.selection.start), end: map(this.state.selection.end) };
    // The field keeps its caret when the chip reads the same ("Image #2" stays "Image #2"): only the hidden
    // destination changed, so the field's text is not touched under the user's typing.
    const sameChip = paths.length === 1 && references.startsWith(`[${standIn.label}](`);
    this.set({ uploadTokens: states, selection });
    this.write(edit.text, sameChip ? null : selection.end);
    return true;
  }

  /**
   * The text set by the phone itself around what the user typed (a stand-in placed or landed): the core and the
   * save get it as an edit, the field shows it, and `caret` (when not null) is where its caret goes.
   */
  private write(text: string, caret: number | null): void {
    this.set({
      text,
      revision: this.state.revision + 1,
      caret,
      fromHistory: false,
      replaceSequence: this.state.replaceSequence + 1,
    });
    if (!this.state.ready) return;
    this.hooks.dispatch({ type: 'editDraft', text, draftVersion: this.version() });
    this.selected(caret !== null ? { start: caret, end: caret } : this.state.selection);
    this.save();
  }

  /**
   * The failed pictures, taken out of the chat box for another upload (Send) or dropped (their remove button, which
   * takes the picture's stand-in out of the text too).
   */
  takeFailedPictures(key?: number): FailedPicture[] {
    const taken = this.state.failedPictures.filter((picture) => key === undefined || picture.key === key);
    if (taken.length === 0) return [];
    this.set({ failedPictures: this.state.failedPictures.filter((picture) => !taken.includes(picture)) });
    if (key !== undefined) {
      for (const picture of taken) if (picture.token !== undefined) this.landUpload(picture.token, []);
    }
    return taken;
  }

  /** The held send goes once the pills it waited for are in. */
  private releaseHeldSend(): void {
    const held = this.state.heldSend;
    if (held === null || this.uploads.inserting > 0) return;
    this.set({ heldSend: null });
    this.submit(held);
  }

  /** `setComposerText` (desktop's `replace_draft`). */
  replace(content: string, caret: number | null, fromHistory: boolean, preserveError = false): void {
    this.set({
      text: content,
      revision: this.state.revision + 1,
      caret: caret ?? content.length,
      fromHistory,
      replaceSequence: this.state.replaceSequence + 1,
    });
    this.hooks.onFocusRequested();
    if (this.state.ready) {
      this.hooks.dispatch({
        type: 'editDraft',
        text: this.state.text,
        draftVersion: this.version(),
        history: fromHistory,
        preserveError,
      });
    }
    // Desktop reports every (text, caret) the field shows (`suggestions/window.rs`); a programmatic
    // value change fires no selection event on iOS, so a picked `@` file kept its popup open.
    const at = this.state.caret ?? content.length;
    this.selected({ start: at, end: at });
    this.save(preserveError);
    // The core wrote an upload's pills into the field.
    if (this.uploads.inserting > 0) {
      this.uploads.inserting -= 1;
      this.releaseHeldSend();
    }
  }

  /** `composerClearExpected`: clear only if the field still holds exactly this text. */
  clearIfUnchanged(text: string): void {
    if (this.state.text === text) this.replace('', null, false);
  }

  /** `returnedPrompt`: the core decides how the returned text merges with what is typed now. */
  returnedPrompt(text: string): void {
    this.hooks.dispatch({ type: 'applyReturned', text, current: this.state.text });
  }

  /** `draftSubmitted`: the send settled; a handoff that took this exact revision clears the field. */
  submitted(method: string, params: Record<string, unknown>): void {
    this.set({ pendingSend: false });
    if (method !== 'handoff') return;
    const version = (params.version ?? {}) as { draftId?: unknown; revision?: unknown };
    if (version.draftId !== this.state.draftId || version.revision !== this.state.revision) return;
    const next = (params.nextVersion ?? {}) as { draftId?: unknown };
    this.set({
      text: '',
      draftId: typeof next.draftId === 'string' ? next.draftId : randomUuid(),
      revision: 1,
      caret: 0,
      replaceSequence: this.state.replaceSequence + 1,
    });
    this.hooks.onFocusRequested();
  }

  /** `submissionFailed`: the core merges the failed text back with what was typed since. */
  failed(text: string): void {
    this.set({ pendingSend: false });
    this.hooks.dispatch({ type: 'restoreSubmission', text, current: this.state.text });
  }

  /** `draftReceived`: a draft from another client replaces the field if it is still untouched. */
  received(params: Record<string, unknown>): void {
    if (params.previous !== this.state.text) return;
    const version = (params.version ?? {}) as { draftId?: unknown; revision?: unknown };
    this.set({
      text: typeof params.content === 'string' ? params.content : '',
      draftId: typeof version.draftId === 'string' ? version.draftId : this.state.draftId,
      revision: typeof version.revision === 'number' ? version.revision : 1,
      caret: null,
      replaceSequence: this.state.replaceSequence + 1,
    });
    this.hooks.onFocusRequested();
  }

  /** `attachmentReferences`: insert pills for machine paths at the current selection. */
  insertAttachments(paths: unknown): void {
    this.hooks.dispatch({
      type: 'insertAttachments',
      paths: Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string') : [],
      text: this.state.text,
      start: this.state.selection.start,
      end: this.state.selection.end,
    });
  }

  // ---- saves ---------------------------------------------------------------------------------

  private persist(): void {
    if (!this.state.ready) return;
    this.hooks.dispatch({ type: 'editDraft', text: this.state.text, draftVersion: this.version() });
  }

  private save(preserveError = false): void {
    if (!this.state.ready) return;
    this.hooks.dispatch({
      type: 'saveDraft',
      content: this.state.text,
      draftVersion: { draftId: this.state.draftId, revision: this.state.revision },
      ...(preserveError ? { preserveError: true } : {}),
    });
  }
}

/** `selection` (a JavaScript string index, UTF-16 already) clamped to `text`. */
function utf16Caret(text: string, selection: number): number {
  return Math.max(0, Math.min(selection, text.length));
}
