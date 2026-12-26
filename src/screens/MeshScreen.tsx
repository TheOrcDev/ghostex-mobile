/** Your computers: the page a computer page's Your computers row opens (`machine-form/MeshPage.tsx`). */

import { useEffect } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import MeshPage from './machine-form/MeshPage';
import { FormSection } from './machine-form/SectionBoundary';
import { useFormStyles } from './machine-form/styles';

type Props = NativeStackScreenProps<RootStackParamList, 'Mesh'>;

export default function MeshScreen({ navigation, route }: Props) {
  const formStyles = useFormStyles();
  const edges = useScrollToBarEdges(formStyles.scroll);
  const { machineId } = route.params;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId) ?? null);

  // The computer was removed (from another page or another device): nothing is left to show.
  useEffect(() => {
    if (machine !== null) return;
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation, machine]);

  return (
    <SafeAreaView style={formStyles.page} edges={['bottom']}>
      {machine === null ? null : (
        <ScrollView style={edges.scroll} contentContainerStyle={[formStyles.scroll, edges.content]}>
          <FormSection name="machine-form:mesh">
            <MeshPage machine={machine} />
          </FormSection>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
