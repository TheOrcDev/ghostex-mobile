/**
 * Usage full screen: the Sessions bottom bar's Usage button (for the chosen computer), or a usage pane's content when
 * the Duo folds while it is the active pane (`src/panes/openFullScreen.ts`). The same body as the pane (`UsageView`),
 * titled just Usage like the pane (the computer chip and the Limits heading name the computers); Back returns to
 * where it was opened from.
 */

import { useMemo, useLayoutEffect } from 'react';
import { useAppearance, type Appearance } from '../theme/useAppearance';

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PanesCopy } from '../copy';
import type { RootStackParamList } from '../navigation/types';

import UsageView from '../usage/UsageView';

type Props = NativeStackScreenProps<RootStackParamList, 'Usage'>;

export default function UsageScreen({ navigation, route }: Props) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { machineId, paneKey } = route.params;
  const title = PanesCopy.usageType;

  useLayoutEffect(() => {
    navigation.setOptions({ title });
  }, [navigation, title]);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <UsageView
        key={machineId}
        machineId={machineId}
        placement={{ kind: 'screen' }}
        paneKey={paneKey ?? `usage:screen:${machineId}`}
      />
    </SafeAreaView>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  container: { flex: 1, backgroundColor: appearance.background },
});
