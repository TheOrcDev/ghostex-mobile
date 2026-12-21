/**
 * Moving a Limits card on the phone (UsageView.tsx): hold a card, drag it and let go over another card, and it takes that
 * card's place, as the computer's Usage > Limits moves cards (apps/desktop/src/app/window/usage_window/limits_drag.rs).
 * The finger and the list's frame are both window coordinates measured at the drop, so the page's scroll is in them; a
 * drop outside the list, or back on the card itself, moves nothing. The new order is saved on the computer, which keeps
 * it for every client (CDXC:AgentProviders 2026-12-08 in gx-chat-core `menus/limits_cards.rs`).
 */

/** A frame in window coordinates (`measureInWindow`). */
export type WindowFrame = { x: number; y: number; width: number; height: number };

/** A card's place inside the list (its `onLayout`). */
export type CardFrame = { y: number; height: number };

/**
 * The key of the card under the finger (the gap under a card counts as that card's), or null when the finger is outside
 * the list.
 */
export function cardUnderFinger(
  keys: readonly string[],
  cards: ReadonlyMap<string, CardFrame>,
  list: WindowFrame,
  finger: { x: number; y: number },
): string | null {
  if (finger.x < list.x || finger.x > list.x + list.width) return null;
  if (finger.y < list.y || finger.y > list.y + list.height) return null;
  const y = finger.y - list.y;
  let under: { key: string; top: number } | null = null;
  for (const key of keys) {
    const card = cards.get(key);
    if (card === undefined || card.y > y) continue;
    if (under === null || card.y > under.top) under = { key, top: card.y };
  }
  return under?.key ?? null;
}

/** `keys` with `dragged` moved into `target`'s place; null when the drop moves nothing. */
export function orderAfterDrop(keys: readonly string[], dragged: string, target: string): string[] | null {
  if (dragged === target) return null;
  const from = keys.indexOf(dragged);
  const to = keys.indexOf(target);
  if (from < 0 || to < 0) return null;
  const order = keys.slice();
  order.splice(from, 1);
  order.splice(to, 0, dragged);
  return order;
}
