/** Add Project › Ask an agent: the user says which project they want, and the chat that gets it opens. */
import { useRef, useState, type ReactElement } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { startProjectChat } from '../addProject/askAgent';
import {
  AddProjectShell,
  ErrorBanner,
  MutedText,
  PrimaryActionButton,
  ProjectWordsInput,
  SectionTitle,
} from '../addProject/primitives';
import { useWasmMaskedText } from '../broadcast/wasmMask';
import { randomUuid } from '../chat/rust/host-records';
import { AddProjectCopy } from '../copy';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { useTerminalStore } from '../terminal/sessions';

type Props = NativeStackScreenProps<RootStackParamList, 'AddProjectAsk'>;

export default function AddProjectAskScreen({ navigation, route }: Props): ReactElement {
  const { machineId } = route.params;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId) ?? null);
  const [words, setWords] = useState('');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startingRef = useRef(false);
  const request = useRef({ text: '', id: '' });
  // A computer without a name is labelled `user@host`.
  const goesOn = useWasmMaskedText(
    machine === null ? '' : AddProjectCopy.machineLine(machineDisplayLabel(machine)),
  );

  if (machine === null) {
    return (
      <AddProjectShell>
        <ErrorBanner message={AddProjectCopy.machineMissing} />
      </AddProjectShell>
    );
  }

  const text = words.trim();
  const start = async (): Promise<void> => {
    if (text.length === 0 || startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError(null);
    try {
      if (request.current.text !== text) request.current = { text, id: randomUuid() };
      const chat = await startProjectChat(machine, text, request.current.id);
      const title = AddProjectCopy.askRowTitle;
      const sessionKey = useTerminalStore.getState().openChatTab(machine, { ...chat, title });
      navigation.replace('Terminal', { sessionKey, machineId, title });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setStarting(false);
    } finally {
      startingRef.current = false;
    }
  };

  return (
    <AddProjectShell>
      <MutedText>{goesOn}</MutedText>
      {error === null ? null : <ErrorBanner message={error} />}
      <SectionTitle>{AddProjectCopy.askQuestion}</SectionTitle>
      <ProjectWordsInput
        testID="add-project-ask-words"
        value={words}
        onChangeText={setWords}
        placeholder={AddProjectCopy.askPlaceholder}
        disabled={starting}
      />
      <MutedText>{AddProjectCopy.askHint}</MutedText>
      <PrimaryActionButton
        testID="add-project-ask-start"
        label={AddProjectCopy.askButton}
        loading={starting}
        disabled={text.length === 0}
        onPress={() => void start()}
      />
    </AddProjectShell>
  );
}
