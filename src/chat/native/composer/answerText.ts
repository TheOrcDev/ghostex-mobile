/**
 * An answer box's text as its field shows it: the words, without the picture references
 * (`[Image #N](path)`) the answer carries. The pictures are drawn as tiles under the field
 * (`answerPictures.tsx`), and what the core keeps and sends is always the whole answer.
 *
 * CDXC:Clipboard 2026-12-24 WHY: Read here and not asked of the core (`composerReferences`), which answers a turn
 * later: the field would show the raw path until then. Only the references `insert_answer_attachments` in gx-chat-core
 * writes are read (`Image #N`, the path as it is); any other link stays in the words.
 */

import { diffEdit } from './references';

/** One picture of an answer, with the one space after it: neither shows in the field. */
export type AnswerPicture = { start: number; end: number; label: string; path: string };

const PICTURE = /\[(Image #\d+)\]\(((?:[^()\r\n]|\([^()\r\n]*\))+)\)[^\S\r\n]?/gu;

export function answerPictures(answer: string): AnswerPicture[] {
  return [...answer.matchAll(PICTURE)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    label: match[1] ?? '',
    path: match[2] ?? '',
  }));
}

/** The answer without its pictures. */
export function answerWords(answer: string): string {
  return answer.replace(PICTURE, '');
}

/** The answer without the picture at `[start, end)`; the words read as they did. */
export function withoutPicture(answer: string, picture: AnswerPicture): string {
  return answer.slice(0, picture.start) + answer.slice(picture.end);
}

/** Where `at` of the words is in the answer: after a picture that stands there, so typing goes on behind it. */
export function answerOffset(answer: string, at: number): number {
  let offset = at;
  for (const picture of answerPictures(answer)) {
    if (picture.start > offset) break;
    offset += picture.end - picture.start;
  }
  return Math.min(offset, answer.length);
}

/** Where `offset` of the answer is in its words. */
export function wordsOffset(answer: string, offset: number): number {
  let hidden = 0;
  for (const picture of answerPictures(answer)) {
    if (picture.start >= offset) break;
    hidden += Math.min(picture.end, offset) - picture.start;
  }
  return offset - hidden;
}

/** The answer after its field's words became `words`: the same edit, with every picture kept. */
export function withWords(answer: string, words: string): string {
  const edit = diffEdit(answerWords(answer), words);
  const at = answerOffset(answer, edit.start);
  const rest = answer.slice(at);
  let left = edit.removedEnd - edit.start;
  let kept = '';
  let from = 0;
  for (const picture of [...answerPictures(rest), null]) {
    const run = rest.slice(from, picture?.start ?? rest.length);
    const removed = Math.min(left, run.length);
    left -= removed;
    kept += run.slice(removed);
    if (picture === null) break;
    kept += rest.slice(picture.start, picture.end);
    from = picture.end;
  }
  return answer.slice(0, at) + edit.inserted + kept;
}
