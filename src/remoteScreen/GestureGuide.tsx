/**
 * First-use and on-demand Gesture guide.
 * Opens once per phone after the first live picture arrives, on the tab matching the active input
 * mode, and can be reopened anytime from Controls -> Gestures. Switching tabs inside the guide
 * only switches the displayed rows; it never changes the viewer's active mode.
 */

import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import type { Appearance } from '../theme/useAppearance';
import type { PointerInputMode } from './preferences';
import {
  DeckButton,
  ListRow,
  RemoteScreenIcon,
  SectionList,
  SegmentedControl,
  TrackpadIcon,
  ViewerSheet,
  useRemoteScreenAppearance,
  viewerFg74,
  type RemoteScreenIconName,
} from './ui';

export type GestureGuideProps = {
  visible: boolean;
  /** Current viewer input mode; the guide opens on this tab without mutating it. */
  currentMode: PointerInputMode;
  onDismiss: () => void;
};

export default function GestureGuide({ visible, currentMode, onDismiss }: GestureGuideProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [tab, setTab] = useState<PointerInputMode>(currentMode);

  useEffect(() => {
    if (visible) setTab(currentMode);
  }, [visible, currentMode]);

  const segments = useMemo(
    () =>
      [
        {
          key: 'trackpad' as const,
          label: RemoteScreenCopy.bar.trackpad,
          icon: (color: string) => <TrackpadIcon size={16} color={color} />,
        },
        {
          key: 'touch' as const,
          label: RemoteScreenCopy.bar.touch,
          icon: (color: string) => <RemoteScreenIcon name="hand-finger" size={17} color={color} />,
        },
      ] as const,
    [],
  );

  const rows =
    tab === 'trackpad' ? RemoteScreenCopy.guide.trackpadRows : RemoteScreenCopy.guide.touchRows;

  return (
    <ViewerSheet
      visible={visible}
      onClose={onDismiss}
      title={RemoteScreenCopy.guide.title}
      testID="gesture-guide-sheet"
    >
      <SegmentedControl
        options={segments}
        selected={tab}
        onSelect={setTab}
        accessibilityLabel={RemoteScreenCopy.guide.title}
        style={styles.segments}
      />

      <SectionList>
        {rows.map((row) => (
          <ListRow
            key={`${tab}-${row.what}`}
            icon={row.icon as RemoteScreenIconName}
            iconSize={23}
            iconStrokeWidth={1.7}
            iconSlotWidth={30}
            title={row.what}
            value={row.how}
          />
        ))}
      </SectionList>

      <Text style={styles.note}>{RemoteScreenCopy.guide.note}</Text>

      <DeckButton
        testID="gesture-guide-got-it"
        label={RemoteScreenCopy.gotIt}
        variant="primary"
        radius={12}
        onPress={onDismiss}
      />
    </ViewerSheet>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    segments: {
      marginBottom: 12,
    },
    note: {
      color: viewerFg74(appearance),
      fontSize: 13,
      lineHeight: 18,
      paddingHorizontal: 2,
      paddingBottom: 12,
    },
  });
