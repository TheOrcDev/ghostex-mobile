/**
 * Sentences the computer sends finished, in English, often with a name already in them. `sentWords` finds which of
 * `sentences` a text was made from (`{name}` stands for what the computer filled in) and gives it in the phone's
 * language; a text that is none of them comes back as it is. The desktop does the same through packages/i18n/src/sent.rs.
 */
import { t } from '../i18n';

export function sentWords(sentences: readonly string[], text: string): string {
  if (sentences.includes(text)) return t(text);
  let best: { sentence: string; names: Record<string, string> } | null = null;
  for (const sentence of sentences) {
    const names = filledIn(sentence, text);
    // The longest: "A safety check stopped {model}" also fits what a longer sentence says.
    if (names !== null && (best === null || sentence.length > best.sentence.length)) best = { sentence, names };
  }
  if (best === null) return text;
  const { sentence, names } = best;
  return t(sentence).replace(/\{(\w+)\}/g, (place, name: string) => names[name] ?? place);
}

/** What stands in `text` at each `{name}` of `sentence`, or null when it is another sentence. */
function filledIn(sentence: string, text: string): Record<string, string> | null {
  const pieces = sentence.split(/\{(\w+)\}/);
  const start = pieces[0] ?? '';
  if (pieces.length === 1 || !text.startsWith(start)) return null;
  const names: Record<string, string> = {};
  let rest = text.slice(start.length);
  for (let at = 1; at < pieces.length; at += 2) {
    const words = pieces[at + 1] ?? '';
    const last = at + 2 >= pieces.length;
    const end = last ? rest.length - words.length : rest.indexOf(words);
    if (end <= 0 || (last && !rest.endsWith(words))) return null;
    names[pieces[at] ?? ''] = rest.slice(0, end);
    rest = rest.slice(end + words.length);
  }
  return names;
}
