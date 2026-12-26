/**
 * Pictures in an answer box (a question form's boxes, the question card, Codex's question strip): the
 * photo button beside the box picks from the photo library, as Reply's does (`transcript/ReplySheet.tsx`),
 * and a picture is uploaded like an attached photo and written into the answer at the caret as the
 * chat box's `[Image #N](path)` reference (gx-chat-core `insert_answer_attachments`). The field shows only
 * the words (`answerText.ts`); each picture is a small tile under it with an x that takes it out again.
 *
 * CDXC:Clipboard 2026-12-24 SEE-ALSO: the user's DECISION on pictures in question notes is in
 * apps/desktop/src/app/native_chat/form_attachments.rs, and the desktop's answer field in
 * answer_attachments.rs. The question card's box (`cards/QuestionCard.tsx`) takes pictures on the phone
 * only: the computer's (question.rs) has no paste.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { create } from 'zustand';

import { AnswerPicturesCopy } from '../../../copy/chatBox';
import type { RustChat } from '../../rust/useRustChat';
import { pickAttachments, type PickedFile } from './attachments';
import { answerOffset, answerPictures, withoutPicture } from './answerText';
import { PictureTile, SavingTile } from './AttachmentPreviews';
import { Glyph } from './icons';
import { obj, type JsonRecord } from './json';

/** The box a picture goes into: the answer it holds now, where its field's caret is, and how it takes a new answer. */
export type AnswerBox = {
  /** The whole answer, its pictures' references included. */
  read(): string;
  /** The field's selection, in the words it shows. */
  selection(): { start: number; end: number } | null;
  /** Takes the whole answer, with the caret at `caret` of it. */
  write(answer: string, caret: number): void;
  /** The message's other boxes, so the picture's number goes on from theirs. */
  others(): string;
  /** The question a one-question card's box answers: a picture saved after it went away is written nowhere. */
  question?: string;
};

export type AnswerPictures = {
  /** What went wrong with the last picture, for the line under the box. */
  error: string | null;
  /** How many pictures are on their way: Send waits for them. */
  saving: number;
  /** Uploads `files` into the box; `failed` is said when they cannot be put in it. */
  add(files: readonly PickedFile[], failed: string): void;
  /** The photo button: the photo library, then `add`. */
  pick(): void;
  fail(message: string): void;
  /** Takes the answer's picture at `index` out of it. */
  remove(index: number): void;
};

export function useAnswerPictures(
  chat: { uploadFiles?: RustChat['uploadFiles']; queryAsync?: RustChat['queryAsync'] },
  box: AnswerBox,
): AnswerPictures {
  const { uploadFiles, queryAsync } = chat;
  const boxRef = useRef(box);
  boxRef.current = box;
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(0);
  /** The card holding the box is no longer drawn. */
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const add = useCallback(
    (files: readonly PickedFile[], failed: string) => {
      if (uploadFiles === undefined || queryAsync === undefined || files.length === 0) return;
      const { question } = boxRef.current;
      const past = () => question !== undefined && (gone.current || boxRef.current.question !== question);
      const original = boxRef.current.read();
      const shown = boxRef.current.selection();
      const start = shown === null ? original.length : answerOffset(original, shown.start);
      const end = shown === null ? original.length : answerOffset(original, shown.end);
      setError(null);
      setSaving((count) => count + files.length);
      uploadFiles(files)
        .then(async (paths) => {
          // The core answers on a later turn. An answer for a text the box no longer shows (typed into, or given a
          // dictation, meanwhile) is asked for again: written as it came it would undo that.
          let asked: string;
          let inserted: JsonRecord | null;
          do {
            if (past()) return;
            asked = boxRef.current.read();
            inserted = obj(
              await queryAsync('insertAnswerAttachments', [
                asked,
                paths,
                original,
                start,
                end,
                boxRef.current.others(),
              ]),
            );
          } while (boxRef.current.read() !== asked);
          if (past()) return;
          if (typeof inserted?.text !== 'string') throw new Error(failed);
          boxRef.current.write(
            inserted.text,
            typeof inserted.caret === 'number' ? inserted.caret : inserted.text.length,
          );
        })
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : failed))
        .finally(() => setSaving((count) => count - files.length));
    },
    [queryAsync, uploadFiles],
  );
  const pick = useCallback(() => {
    pickAttachments('library').then(
      (files) => add(files, AnswerPicturesCopy.notSaved),
      (reason: unknown) => setError(reason instanceof Error ? reason.message : AnswerPicturesCopy.notOpened),
    );
  }, [add]);
  const remove = useCallback((index: number) => {
    const answer = boxRef.current.read();
    const picture = answerPictures(answer)[index];
    if (picture === undefined) return;
    const caret = boxRef.current.selection()?.end;
    const left = withoutPicture(answer, picture);
    boxRef.current.write(left, caret === undefined ? left.length : answerOffset(left, caret));
  }, []);
  return { error, saving, add, pick, fail: setError, remove };
}

/**
 * The pictures in `answer` as the chat box's small tiles: a tap opens one, the x (with `onRemove`) takes it out.
 * An answer already sent shows them the same way without the x.
 *
 * CDXC:Clipboard 2026-12-24 WHY: A picture is a tile here and not the chat box's chip in the text: only the chat
 * box's own field can draw one (`chipText.ts`), and in any other field the reference reads as a raw path.
 */
export function AnswerPictureTiles({
  answer,
  saving = 0,
  onRemove,
  style,
}: {
  answer: string;
  saving?: number;
  onRemove?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const pictures = answerPictures(answer);
  if (pictures.length === 0 && saving === 0) return null;
  const images = pictures.map(({ path, label }) => ({ transport: 'read', path, label, alt: label, copyPath: path }));
  return (
    <View style={[styles.tiles, style]}>
      {pictures.map((picture, index) => (
        <PictureTile
          key={`${picture.path}:${index}`}
          images={images}
          index={index}
          {...(onRemove !== undefined ? { onRemove: () => onRemove(index) } : {})}
        />
      ))}
      {Array.from({ length: saving }, (_, index) => (
        <SavingTile key={`saving:${index}`} label={AnswerPicturesCopy.savingOne} />
      ))}
    </View>
  );
}

/** The photo button beside an answer box. */
export function AddPicturesButton({
  color,
  pressedColor,
  disabled = false,
  onPress,
}: {
  color: string;
  pressedColor: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={AnswerPicturesCopy.add}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        disabled && styles.disabled,
        pressed && { backgroundColor: pressedColor },
      ]}
    >
      <Glyph name="photo" size={18} color={color} />
    </Pressable>
  );
}

/** How many pictures each form is saving, by form id, for the form's Send (`form_images_pending` on desktop). */
const useFormPictures = create<{ [formId: string]: number }>(() => ({}));

/** Counts a form box's running saves on its form while the box is drawn. */
export function useFormPicturesReport(formId: string, saving: number): void {
  useEffect(() => {
    if (saving === 0) return;
    const change = (by: number) =>
      useFormPictures.setState((counts) => ({ [formId]: Math.max(0, (counts[formId] ?? 0) + by) }));
    change(saving);
    return () => change(-saving);
  }, [formId, saving]);
}

export function useFormPicturesSaving(formId: string): boolean {
  return useFormPictures((counts) => (counts[formId] ?? 0) > 0);
}

const styles = StyleSheet.create({
  // Room above for the x, which stands on a tile's corner.
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 8 },
  button: { width: 38, height: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
});
