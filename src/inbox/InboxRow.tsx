/**
 * The Inbox row at the top of the Sessions list: how many pings wait across every project, and a tap opens the page
 * that lists them (`screens/InboxScreen.tsx`). Its icon and name stand where a project header has its own.
 *
 * CDXC:Inbox 2026-12-23 SEE-ALSO: the user's decisions are in the main repo's
 * apps/desktop/src/app/native_sidebar/inbox_row.rs (the desktop's row): a sidebar row with the name and a pink count
 * of pings only, which stays when nothing waits.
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

export default function InboxRow({ onOpen }: { onOpen: () => void }) {
  const ink = useSidebarInk();
  const styles = rowStyles(ink);
  const { count, loaded } = useInbox();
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
    </View>
  );
}

const rowStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    /** ChiefRow.tsx: a top-level project block's padding, and `SidebarHeaderBox`'s row in it. */
    block: { paddingLeft: ds(18), marginRight: ds(5), marginBottom: ds(10) },
    row: {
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
    pressed: { backgroundColor: inkWash(ink, 0.06) },
    icon: { width: ds(16), height: ds(16), alignItems: 'center', justifyContent: 'center' },
    title: { flexShrink: 1, color: ink.text, fontSize: ds(15.55), fontWeight: '300', lineHeight: ds(20) },
  }),
);
