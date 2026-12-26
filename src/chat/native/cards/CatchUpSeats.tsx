/**
 * The bar under every card of Catch up, a chat's and the full Inbox's: five seats of the same width on all of them, so
 * the button that goes on stays under the thumb.
 *
 * CDXC:Coordinators 2026-12-26 DECISION:
 * User: "seen button here moves around so i can't just tap in the same spot always", and of six ways picked "Five fixed seats": Later, Snooze, Reply, Open or Dismiss, and last Seen or Next. What a card doesn't have is dimmed, not gone. The last seat never approves or answers.
 * SEE-ALSO: the main repo's packages/gx-chat-core/src/extras/inbox_catch_up/seats.rs (which seat says what) and apps/desktop native_chat/inbox_catch_up/seats.rs.
 */

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ANSWER_TOUCH } from './AnswerGuard';
import { GhostexRadii } from '../../../theme/palette';

export type CatchUpSeat = {
  label: string;
  /** What a screen reader says, where the word on the seat is a short one. */
  says?: string;
  /** None: the card has nothing for this seat, which stays in its place, dimmed. */
  onPress?: () => void;
  onLongPress?: () => void;
  /** What the card is mostly for. */
  main?: boolean;
  testID?: string;
};

export type SeatColors = {
  foreground: string;
  fill: string;
  fillPressed: string;
  mainFill: string;
  mainFillPressed: string;
};

/** `null` keeps a seat's place with nothing in it. */
export function CatchUpSeats({
  seats,
  colors,
  maxWidth,
}: {
  seats: readonly (CatchUpSeat | null)[];
  colors: SeatColors;
  maxWidth?: number;
}): ReactNode {
  return (
    <View style={[styles.bar, maxWidth !== undefined && { maxWidth }]}>
      {seats.map((seat, place) => {
        const width = place === seats.length - 1 ? styles.last : styles.seat;
        if (seat === null) return <View key={place} style={width} />;
        const off = seat.onPress === undefined;
        return (
          <Pressable
            {...ANSWER_TOUCH}
            key={place}
            accessibilityRole="button"
            accessibilityLabel={seat.says ?? seat.label}
            accessibilityState={{ disabled: off }}
            disabled={off}
            testID={seat.testID}
            onPress={seat.onPress}
            onLongPress={seat.onLongPress}
            style={({ pressed }) => [
              width,
              styles.button,
              {
                backgroundColor:
                  seat.main === true
                    ? pressed
                      ? colors.mainFillPressed
                      : colors.mainFill
                    : pressed
                      ? colors.fillPressed
                      : colors.fill,
              },
              off && styles.off,
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.label, { color: colors.foreground, fontWeight: seat.main === true ? '600' : '500' }]}
            >
              {seat.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  // Equal shares of the row, whatever the words: none of them moves another.
  seat: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, paddingHorizontal: 4 },
  last: { flexGrow: 1.25, flexShrink: 1, flexBasis: 0, minWidth: 0, paddingHorizontal: 4 },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: GhostexRadii.card,
  },
  off: { opacity: 0.4 },
  label: { fontSize: 14 },
});
