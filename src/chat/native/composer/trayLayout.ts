/**
 * How wide each part of the new chat's bar is drawn: whole while they all fit, else some go down to
 * their icon, and what still does not fit is cut. The same rule as desktop's
 * `apps/desktop/src/app/native_chat/tray_layout.rs`; `WorktreeTray.tsx` measures the parts and draws
 * what this decides.
 */

/** One part's width whole, the least it may be with some of its words, and as its icon alone. */
export type BarPart = { natural: number; min: number; iconOnly: number };

const sum = (widths: number[]): number => widths.reduce((total, width) => total + width, 0);

/** Cuts the widest down first, to one common level, until they fit in `room`, never below each one's `min`. */
function shrink(widths: number[], mins: number[], room: number): number[] {
  const at = (level: number): number[] => widths.map((width, index) => Math.min(width, Math.max(level, mins[index]!)));
  let low = 0;
  let high = Math.max(0, ...widths);
  if (sum(at(low)) > room) return at(low);
  for (let step = 0; step < 40; step += 1) {
    const middle = (low + high) / 2;
    if (sum(at(middle)) > room) high = middle;
    else low = middle;
  }
  return at(low);
}

/**
 * Each part's width in `available` points. `iconsFirst` are the parts that may be their icon alone,
 * in the order they give up their words. `available` of zero or less is a bar not measured yet:
 * every part whole.
 */
export function fitBar(parts: BarPart[], iconsFirst: number[], available: number): number[] {
  const widths = parts.map((part) => part.natural);
  if (available <= 0 || sum(widths) <= available) return widths;
  const mins = parts.map((part) => part.min);
  // A part that is all the bar has keeps its words, cut.
  for (const index of parts.length > 1 ? iconsFirst : []) {
    widths[index] = parts[index]!.iconOnly;
    mins[index] = parts[index]!.iconOnly;
    if (sum(widths) <= available) return widths;
  }
  return shrink(widths, mins, available);
}
