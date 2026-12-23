/**
 * Stack screen mounting `SnapshotView` for waiting-window notifications (`ghostex://remote-screen?...`).
 */

import { useCallback } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { sessionDeepLink } from '../app/deepLinkHandler';
import { openDeepLink } from '../app/deepLinks';
import { machineName, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import type { LiveScreenLaunchParams } from '../remoteScreen/snapshotApi';
import { SnapshotCopy } from '../remoteScreen/snapshotCopy';
import SnapshotView from '../remoteScreen/SnapshotView';

type Props = NativeStackScreenProps<RootStackParamList, 'RemoteScreenSnapshot'>;

export default function RemoteScreenSnapshotScreen({ navigation, route }: Props) {
  const link = route.params;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === link.machineId) ?? null);
  // The plain name in sentences and the header alike, as in the live viewer.
  const computerName = machine === null ? SnapshotCopy.computerFallback : machineName(machine);

  const handleClose = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation]);

  const handleOpenLive = useCallback(
    (params: LiveScreenLaunchParams) => {
      navigation.replace('RemoteScreen', {
        machineId: params.machineId,
        windowId: params.windowId,
        displayId: params.displayId,
        lockWindowScope: params.lockWindowScope,
      });
    },
    [navigation],
  );

  const handleOpenChat =
    link.sessionId !== undefined && link.sessionId.length > 0
      ? () => {
          openDeepLink(
            sessionDeepLink({
              machineId: link.machineId,
              sessionId: link.sessionId!,
              ...(link.reason === 'needsInput' ? { view: 'question' as const } : {}),
            }),
          );
        }
      : undefined;

  const handleScreenRefused =
    handleOpenChat !== undefined
      ? () => {
          if (!navigation.isFocused()) return;
          // Off the stack first, so Back from the chat does not return to a page with nothing to show.
          if (navigation.canGoBack()) navigation.goBack();
          handleOpenChat();
        }
      : undefined;

  return (
    <SnapshotView
      machine={machine}
      computerName={computerName}
      link={link}
      onClose={handleClose}
      onOpenLive={handleOpenLive}
      onOpenChat={handleOpenChat}
      onScreenRefused={handleScreenRefused}
    />
  );
}
