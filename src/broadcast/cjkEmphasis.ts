/**
 * Bold and italics next to Chinese, Japanese and Korean text, as the desktop's Markdown parser reads them.
 *
 * CDXC:ScreenshotMode 2026-12-26 WHY: CommonMark's rule for where `*` opens and closes counts on spaces between words, so
 * `**注意：**请先保存` stayed plain text with its asterisks. The desktop's copy of markdown-rs lets a `*` run with such a
 * character on either side also open before punctuation and close after it (maddada/Ghostex#2442); the hidden text must
 * find the same structure. `_` and `~` keep CommonMark's rule, and so does text without such characters. The run itself is
 * still read by micromark's own construct, which this only widens, so no package is added (that would block over-the-air
 * updates).
 * SEE-ALSO: `.dependencies/markdown-rs/src/util/char.rs` (`is_cjk`, the same ranges) and `src/construct/attention.rs` in
 * the main repository.
 */

import type { gfm } from 'micromark-extension-gfm';

import { isWhitespace } from './screenSpans';

const ASTERISK = 42;

const CJK_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x11ff], // Hangul Jamo
  [0x2e80, 0xa4cf], // Radicals, CJK punctuation, kana, bopomofo, ideographs, Yi
  [0xa960, 0xa97f], // Hangul Jamo Extended-A
  [0xac00, 0xd7ff], // Hangul syllables, Jamo Extended-B
  [0xf900, 0xfaff], // Compatibility ideographs
  [0xfe10, 0xfe1f], // Vertical forms
  [0xfe30, 0xfe6f], // Compatibility and small forms
  [0xff00, 0xffef], // Half-width and full-width forms
  [0x1aff0, 0x1b16f], // Kana supplements
  [0x1f200, 0x1f2ff], // Enclosed ideographs
  [0x20000, 0x3ffff], // Supplementary ideographs
  [0xe0100, 0xe01ef], // Variation selectors after ideographs
];

function isCjk(character: string | undefined): boolean {
  const code = character?.codePointAt(0);
  return code !== undefined && CJK_RANGES.some(([first, last]) => code >= first && code <= last);
}

/** The last character of `text`, both halves of a surrogate pair. */
function lastCharacter(text: string): string | undefined {
  return Array.from(text.slice(-2)).pop();
}

/** The micromark extension for one parse of `source` (its `*` runs look at the characters around them there). */
export function cjkEmphasis(source: string): ReturnType<typeof gfm> {
  // micromark drops a byte order mark and counts its offsets from after it.
  const text = source.replace(/^\u{feff}/u, '');
  return {
    text: {
      [ASTERISK]: {
        name: 'cjkEmphasis',
        tokenize(effects, ok, nok) {
          const constructs = [this.parser.constructs.text?.[ASTERISK] ?? []].flat();
          const attention = constructs.find(construct => construct.name === 'attention');
          if (attention === undefined) return nok;
          return effects.attempt(
            attention,
            code => {
              const token = this.events[this.events.length - 1]![1];
              const start = token.start.offset;
              const before = lastCharacter(text.slice(Math.max(start - 2, 0), start));
              const after = Array.from(text.slice(token.end.offset, token.end.offset + 2))[0];
              if (isCjk(before) || isCjk(after)) {
                // Next to anything but a space, only the punctuation rule kept a run from opening or closing.
                if (after !== undefined && !isWhitespace(after)) token._open = true;
                if (before !== undefined && !isWhitespace(before)) token._close = true;
              }
              return ok(code);
            },
            nok
          );
        },
      },
    },
  };
}
