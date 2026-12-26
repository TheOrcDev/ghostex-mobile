/**
 * Whether and how well a name holds the words typed in the search: lowercase, without accents, every word there, whole
 * words before the starts of words before the inside of them. The computer's message search compares text the same way,
 * so a name found here and a message found there agree.
 *
 * CDXC:Sessions 2026-12-25 SEE-ALSO: packages/gx-core/src/text_search/ (fold.rs, matching.rs) and `Matcher` in
 * packages/gx-core/src/quick_access/search_rows.rs in the main repo, which this copies.
 */

import { withinOneEdit } from '../screens/settings/search/fuzzyMatch';

/** Where words are in a text, as string index ranges. */
export type Ranges = [number, number][];

const PLAIN = /^[\x00-\x7f]*$/u;
/** Kana, ideographs, Hangul syllables and punctuation: already as they are compared. */
const AS_IS = /[\u2000-\u2bff\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;
/** Accents, vowel points and tone marks. */
const ACCENTS =
  /[\u0300-\u036f\u0483-\u0487\u0591-\u05c7\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/gu;
const LETTER = /[\p{L}\p{N}]/u;
/** Longer queries are cut to this. */
const QUERY_MAX_CHARS = 200;

function foldCharacter(character: string): string {
  if (character <= '\x7f') return character.toLowerCase();
  if (AS_IS.test(character)) return character;
  return character.normalize('NFKD').replace(ACCENTS, '').toLowerCase();
}

export function fold(text: string): string {
  if (PLAIN.test(text)) return text.toLowerCase();
  // One composed form first, or a Korean name typed as separate letters would not match its syllables.
  let out = '';
  for (const character of text.normalize('NFC')) out += foldCharacter(character);
  return out;
}

/** The words and quoted phrases a query looks for, folded, with the quotes iPhone keyboards type made plain. */
export function searchTerms(query: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  let space = false;
  const flush = (): void => {
    if (current.length > 0) out.push(current);
    current = '';
    space = false;
  };
  for (const typed of Array.from(query).slice(0, QUERY_MAX_CHARS)) {
    const character = typed === '\u2018' || typed === '\u2019' ? "'" : /[\u201c\u201d]/u.test(typed) ? '"' : typed;
    if (character === '"') {
      flush();
      inQuotes = !inQuotes;
    } else if (/\s/u.test(character)) {
      if (!inQuotes) flush();
      else if (current.length > 0) space = true;
    } else {
      current += space ? ` ${character}` : character;
      space = false;
    }
  }
  flush();
  return out.map(fold).filter((term) => term.length > 0);
}

/** A name with its folded form, so a key press compares it without folding it again. */
export type Name = { text: string; folded: string };

export function nameOf(text: string): Name {
  const trimmed = text.trim();
  return { text: trimmed, folded: fold(trimmed) };
}

/** A name that only differs by a letter from what was typed. */
export const NEARLY = 0.4;

export class Matcher {
  readonly terms: readonly string[];
  private readonly phrase: string | null;
  private readonly letters: string[][];

  constructor(query: string) {
    this.terms = searchTerms(query);
    this.phrase = this.terms.length > 1 ? this.terms.join(' ') : null;
    this.letters = this.terms.map((term) => Array.from(term));
  }

  get empty(): boolean {
    return this.terms.length === 0;
  }

  /** 1 when every word is a whole word of `folded`, 0.8 when one only starts a word, 0.3 inside one; null without one. */
  quality(folded: string): number | null {
    let quality = 1;
    for (const term of this.terms) {
      let best = 0;
      for (let at = folded.indexOf(term); at >= 0 && best < 1; at = folded.indexOf(term, at + term.length)) {
        const starts = at === 0 || !LETTER.test(folded[at - 1]!);
        const end = at + term.length;
        const ends = end >= folded.length || !LETTER.test(folded[end]!);
        best = Math.max(best, starts ? (ends ? 1 : 0.8) : 0.3);
      }
      if (best === 0) return null;
      quality = Math.min(quality, best);
    }
    return this.phrase !== null && folded.includes(this.phrase) ? quality + 0.25 : quality;
  }

  /**
   * How well a folded name, or the name with the words beside it, holds the typed words: over 1 when the name alone
   * does. Any name passes when nothing is typed.
   */
  score(name: string, beside = ''): number | null {
    const [first] = this.terms;
    if (first === undefined) return 1;
    const own = this.quality(name);
    if (own !== null) return 1 + own + (name.startsWith(first) ? 0.1 : 0);
    if (beside.length === 0 || !this.terms.some((term) => beside.includes(term))) return null;
    const both = this.quality(`${name}\n${beside}`);
    return both === null ? null : 0.5 * both;
  }

  /** Whether each typed word is in the folded name, or one letter off a word of it. */
  nearly(name: string): boolean {
    let words: string[][] | null = null;
    return this.terms.every((term, index) => {
      if (name.includes(term)) return true;
      const letters = this.letters[index]!;
      if (letters.length < 4) return false;
      words ??= name
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 3)
        .map((word) => Array.from(word));
      return words.some((word) => withinOneEdit(word, letters));
    });
  }

  /** Where the typed words are in `text`, merged. */
  marks(text: string): Ranges {
    if (this.empty) return [];
    let folded = text.toLowerCase();
    let origin: number[] | null = null;
    if (!PLAIN.test(text)) {
      folded = '';
      origin = [];
      let at = 0;
      for (const character of text) {
        folded += foldCharacter(character);
        while (origin.length < folded.length) origin.push(at);
        at += character.length;
      }
    }
    const ranges: Ranges = [];
    for (const term of this.terms) {
      for (let at = folded.indexOf(term); at >= 0; at = folded.indexOf(term, at + term.length)) {
        const last = at + term.length - 1;
        if (origin === null) ranges.push([at, last + 1]);
        else {
          const end = origin[last]!;
          ranges.push([origin[at]!, end + String.fromCodePoint(text.codePointAt(end)!).length]);
        }
      }
    }
    ranges.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
    const merged: Ranges = [];
    for (const range of ranges) {
      const last = merged[merged.length - 1];
      if (last !== undefined && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range);
    }
    return merged;
  }
}
