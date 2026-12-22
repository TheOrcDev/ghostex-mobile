/**
 * Connect to another computer: the page a computer page's last More row opens. It lists this phone's other
 * computers, each with Connect (`machine-form/LinkComputersSection.tsx`, which has the user's pick).
 */

import { useEffect } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { machineCardTitle } from './machines-screen/machineCardModel';
import LinkComputersSection from './machine-form/LinkComputersSection';
import { FormSection } from './machine-form/SectionBoundary';
import { useFormStyles } from './machine-form/styles';
import { useWasmMaskedText } from '../broadcast/wasmMask';

type Props = NativeStackScreenProps<RootStackParamList, 'LinkComputers'>;

export default function LinkComputersScreen({ navigation, route }: Props) {
  const formStyles = useFormStyles();
  const edges = useScrollToBarEdges(formStyles.scroll);
  const { machineId } = route.params;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId) ?? null);
  // A computer without a name is titled `user@host`: masked in Broadcast mode.
  const shownName = useWasmMaskedText(machine !== null ? machineCardTitle(machine) : '');

  // The computer was removed (from another page or another device): nothing is left to connect it to.
  useEffect(() => {
    if (machine !== null) return;
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation, machine]);

  return (
    <SafeAreaView style={formStyles.page} edges={['bottom']}>
      {machine === null ? null : (
        <ScrollView style={edges.scroll} contentContainerStyle={[formStyles.scroll, edges.content]}>
          <FormSection name="machine-form:link-computers">
            <LinkComputersSection machine={machine} name={shownName} />
          </FormSection>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
