import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { PROSE_LINE } from '../transcript/theme';

// CDXC:Coordinators 2026-12-21 DECISION: In every phone Inbox section the mark
// sits beside the first title line, even when the title wraps.
export function InboxRowIcon({ children }: { children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  return <View style={[inboxRow.icon, { height: PROSE_LINE * fontScale }]}>{children}</View>;
}

export const inboxRow = StyleSheet.create({
  // Leave room at the panel edge for the phone's side handle. Only the title
  // column gives up width to the count and age.
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingRight: 10 },
  icon: { width: 14, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0 },
});
