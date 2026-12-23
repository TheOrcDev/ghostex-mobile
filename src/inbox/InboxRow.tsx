/**
 * The Inbox row at the top of the Sessions list: how many pings wait across every project, and a tap opens the page
 * that lists them (`screens/InboxScreen.tsx`). Its icon and name stand where a project header has its own.
 *
 * CDXC:Inbox 2026-12-23 SEE-ALSO: the user's decisions are in the main repo's
 * apps/desktop/src/app/native_sidebar/inbox_row.rs (the desktop's row): a sidebar row with the name and a pink count
 * of pings only, which stays when nothing waits, and a play
 * button that starts Catch up.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { askColor, tint } from '../chat/native/cards/askCard';
import { Glyph } from '../chat/native/cards/icons';
import { CountBadge } from '../components/common/CountBadge';
import {
  HEADER_CHEVRON_INSET,
  ROW_RADIUS,
  TOUCH_ROW_HEIGHT,
  ds,
  inkStyleSheets,
  inkWash,
  useSidebarInk,
} from '../components/sessions/rows';
import { InboxCopy } from '../copy';
import { useInbox } from './store';
import { startInboxTour } from './tour';

export default function InboxRow({ onOpen }: { onOpen: () => void }) {
  const ink = useSidebarInk();
  const styles = rowStyles(ink);
  const { count, loaded, pings, finished } = useInbox();
  // No computer here has an Inbox: an older Ghostex, or none reached yet.
  if (!loaded) return null;
  const pink = askColor(ink.light);
  return (
    <View style={styles.block}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={InboxCopy.rowLabel(count)}
        testID="inbox-row"
        onPress={onOpen}
        style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      >
        <View style={styles.icon}>
          <Glyph name="inbox" size={ds(16)} color={ink.muted} />
        </View>
        <Text numberOfLines={1} style={styles.title}>
          {InboxCopy.title}
        </Text>
        {count > 0 ? (
          <CountBadge count={count} light={ink.light} scale={1.2} color={pink} backgroundColor={tint(pink, 0.14)} />
        ) : null}
      </Pressable>
      {pings + finished > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={InboxCopy.catchUpAll}
          testID="inbox-row-catch-up"
          onPress={startInboxTour}
          style={({ pressed }) => [styles.play, pressed ? styles.pressed : null]}
        >
          <Glyph name="player-play" size={ds(14)} color={ink.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const rowStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    /** ChiefRow.tsx: a top-level project block's padding, and `SidebarHeaderBox`'s row in it. */
    block: { flexDirection: 'row', alignItems: 'center', paddingLeft: ds(18), marginRight: ds(5), marginBottom: ds(10) },
    row: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      height: TOUCH_ROW_HEIGHT,
      marginLeft: -HEADER_CHEVRON_INSET,
      marginRight: ds(3),
      paddingLeft: ds(5 + 18),
      paddingRight: ds(6),
      gap: ds(10),
      borderRadius: ds(ROW_RADIUS),
    },
    play: {
      width: TOUCH_ROW_HEIGHT,
      height: TOUCH_ROW_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: ds(ROW_RADIUS),
    },
    pressed: { backgroundColor: inkWash(ink, 0.06) },
    icon: { width: ds(16), height: ds(16), alignItems: 'center', justifyContent: 'center' },
    title: { flexShrink: 1, color: ink.text, fontSize: ds(15.55), fontWeight: '300', lineHeight: ds(20) },
  }),
);
