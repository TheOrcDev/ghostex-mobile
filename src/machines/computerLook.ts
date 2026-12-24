/**
 * How a computer looks wherever its icon shows: the icon's drawing and the letters on it.
 *
 * CDXC:RemoteMachines 2026-12-24 SEE-ALSO: the user's decision ("wish we can add 2 characters to indicate each one like
 * we do for accounts") in packages/gx-core/src/computer_letters.rs, whose suggestions `lettersForSameIcons` copies.
 * What fits is cut by the computer that keeps the letters (`/api/setComputerLetters`), so the phone sends what was typed.
 */

export type ComputerLook = {
  /** A key of `COMPUTER_ICON_DRAWINGS`. */
  readonly drawing: string;
  /** The letters over it, '' without any. */
  readonly letters: string;
};

/** A computer whose own icon is not known. */
export const PLAIN_COMPUTER: ComputerLook = { drawing: 'desktop', letters: '' };

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

/** gx-core `machine_short_names::candidates`: letters to try for a name, best first. */
function nameLetters(name: string): string[] {
  const words = name
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0)
    .map((word) => Array.from(word));
  const firstWord = words[0];
  const first = firstWord?.[0];
  if (firstWord === undefined || first === undefined) return ['PC'];
  const tries: string[] = [];
  const second = words[1]?.[0];
  if (second !== undefined) tries.push(first + second);
  const rest = [...firstWord.slice(1), ...words.slice(1).flat()];
  const consonant = rest.find((ch) => /\p{L}/u.test(ch) && !VOWELS.has(ch.toLowerCase()));
  if (consonant !== undefined) tries.push(first + consonant);
  tries.push(...rest.map((ch) => first + ch));
  tries.push(...['2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => first + digit));
  if (firstWord.length === 1 && words.length === 1) tries.unshift(first);
  return tries.map((letters) => letters.toUpperCase());
}

/** The number of one or two digits in a name that tells it from others best: a two-digit one first. */
function numberIn(name: string): string[] {
  const numbers = name.match(/\d+/g) ?? [];
  const best =
    [...numbers].reverse().find((number) => number.length === 2) ??
    [...numbers].reverse().find((number) => number.length === 1);
  return best === undefined ? [] : [best];
}

/**
 * Letters to suggest, by computer id, for every computer without letters that wears the same icon as another one:
 * the number in its name, else letters of its name, never ones another computer with that icon has or is suggested.
 */
export function lettersForSameIcons(
  computers: readonly { readonly id: string; readonly name: string; readonly look: ComputerLook }[],
): Record<string, string> {
  const suggested: Record<string, string> = {};
  for (const computer of computers) {
    const same = computers.filter((other) => other.id !== computer.id && other.look.drawing === computer.look.drawing);
    if (computer.look.letters.length > 0 || same.length === 0) continue;
    const taken = same.map((other) => (other.look.letters || suggested[other.id] || '').toUpperCase());
    const letters = [...numberIn(computer.name), ...nameLetters(computer.name)].find(
      (candidate) => !taken.includes(candidate.toUpperCase()),
    );
    if (letters !== undefined) suggested[computer.id] = letters;
  }
  return suggested;
}
