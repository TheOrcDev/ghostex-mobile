/**
 * How "Waiting for you" stands while the app runs: which session's card is in front, and whether the user tucked it into
 * its line. Kept outside the dock, which leaves the screen whenever another one is in front.
 */

import { create } from 'zustand';

type WaitingCardState = {
  /** The key of the card in front (`attachSessionKey`); null before one was shown. */
  front: string | null;
  tucked: boolean;
};

export const useWaitingCard = create<WaitingCardState>(() => ({ front: null, tucked: false }));
