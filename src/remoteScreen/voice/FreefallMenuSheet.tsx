/**
 * Options sheets (`…`) for Freefall and Voice Agent inside `VoiceAgentDock`.
 */

import { Modal } from 'react-native';

import { CheckGlyph } from '../../components/onboarding/SetupIcons';
import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import type { Appearance } from '../../theme/useAppearance';
import { ListRow, REMOTE_SCREEN_COLORS, SectionLabel, SectionList, ViewerSheet, viewerFg74 } from '../ui';
import type { VoiceDockStyles } from './dockStyles';
import type { FreefallInputMode } from './freefallApi';
import type { VoiceDockController } from './hooks';

export type FreefallMenuSheetProps = {
  dock: VoiceDockController;
  host: string;
  isViewOnly: boolean;
  positioned: boolean;
  appearance: Appearance;
  styles: VoiceDockStyles;
  freefallMenuOpen: boolean;
  onCloseFreefallMenu: () => void;
  agentMenuOpen: boolean;
  onCloseAgentMenu: () => void;
  agentTypeOpen: boolean;
  onToggleAgentTypeOpen: () => void;
};

export function FreefallMenuSheet({
  dock,
  host,
  isViewOnly,
  positioned,
  appearance,
  styles,
  freefallMenuOpen,
  onCloseFreefallMenu,
  agentMenuOpen,
  onCloseAgentMenu,
  agentTypeOpen,
  onToggleAgentTypeOpen,
}: FreefallMenuSheetProps) {
  const ff = dock.freefall;
  const st = ff.state;
  const va = dock.voiceAgent;
  const fg74 = viewerFg74(appearance);

  const freefallSheet = (
    <ViewerSheet
      visible={freefallMenuOpen}
      onClose={onCloseFreefallMenu}
      title={RemoteScreenVoiceCopy.freefallMenuTitle}
      testID="freefall-options-sheet"
    >
      {!isViewOnly ? (
        <>
          <SectionLabel>{RemoteScreenVoiceCopy.whatFreefallMayDo}</SectionLabel>
          <SectionList flush>
            {(
              [
                {
                  mode: 'dry-run' as FreefallInputMode,
                  title: RemoteScreenVoiceCopy.modeDryRunTitle,
                  detail: RemoteScreenVoiceCopy.modeDryRunDetail,
                  show: true,
                },
                {
                  mode: 'background' as FreefallInputMode,
                  title: RemoteScreenVoiceCopy.modeBackgroundTitle,
                  detail: RemoteScreenVoiceCopy.modeBackgroundDetail,
                  show: st?.backgroundAvailable === true,
                },
                {
                  mode: 'drive' as FreefallInputMode,
                  title: RemoteScreenVoiceCopy.modeDriveTitle,
                  detail: RemoteScreenVoiceCopy.modeDriveDetail,
                  show: st?.allowDrive === true,
                },
              ] as const
            )
              .filter((item) => item.show)
              .map((item) => (
                <ListRow
                  key={item.mode}
                  title={item.title}
                  detail={item.detail}
                  right={
                    st?.inputMode === item.mode ? (
                      <CheckGlyph size={18} color={appearance.accent} />
                    ) : null
                  }
                  onPress={() => {
                    onCloseFreefallMenu();
                    if (item.mode !== '') void ff.setInputMode(item.mode);
                  }}
                />
              ))}
          </SectionList>

          <SectionLabel>{RemoteScreenVoiceCopy.computerMicrophoneSection}</SectionLabel>
          <SectionList flush>
            <ListRow
              title={RemoteScreenVoiceCopy.listenOnComputerMic(host)}
              detail={
                st?.live
                  ? RemoteScreenVoiceCopy.computerMicListening(host)
                  : RemoteScreenVoiceCopy.computerMicTurnsOn(host)
              }
              value={st?.live ? RemoteScreenVoiceCopy.on : RemoteScreenVoiceCopy.off}
              valueColor={st?.live ? REMOTE_SCREEN_COLORS.slow : fg74}
              onPress={() => {
                onCloseFreefallMenu();
                void ff.setLive(!(st?.live ?? false));
              }}
            />
            {st?.live ? (
              <ListRow
                title={
                  st.muted
                    ? RemoteScreenVoiceCopy.unmuteComputerMic(host)
                    : RemoteScreenVoiceCopy.muteComputerMic(host)
                }
                onPress={() => {
                  onCloseFreefallMenu();
                  void ff.setMuted(!st.muted);
                }}
              />
            ) : null}
          </SectionList>
        </>
      ) : null}

      <SectionList flush style={!isViewOnly ? styles.sheetDangerGroup : undefined}>
        <ListRow
          title={RemoteScreenVoiceCopy.turnOffFreefall}
          destructive
          onPress={() => {
            onCloseFreefallMenu();
            void ff.turnOff();
          }}
        />
      </SectionList>
    </ViewerSheet>
  );

  const agentSheet = (
    <ViewerSheet
      visible={agentMenuOpen}
      onClose={onCloseAgentMenu}
      title={RemoteScreenVoiceCopy.voiceAgentMenuTitle}
      testID="voice-agents-options-sheet"
    >
      <SectionLabel>{RemoteScreenVoiceCopy.callControlsSection}</SectionLabel>
      <SectionList flush>
        <ListRow
          title={agentTypeOpen ? RemoteScreenVoiceCopy.hideTextInput : RemoteScreenVoiceCopy.typeAMessage}
          detail={RemoteScreenVoiceCopy.typeAMessageDetail}
          onPress={() => {
            onCloseAgentMenu();
            onToggleAgentTypeOpen();
          }}
        />
        <ListRow
          title={RemoteScreenVoiceCopy.callModeTitle}
          detail={
            va.callMode === 'pushToTalk'
              ? RemoteScreenVoiceCopy.holdToSpeak
              : RemoteScreenVoiceCopy.callModeHandsFreeDetail
          }
          value={
            va.callMode === 'pushToTalk'
              ? RemoteScreenVoiceCopy.callModePtt
              : RemoteScreenVoiceCopy.callModeRegular
          }
          onPress={() => {
            onCloseAgentMenu();
            va.setCallMode(va.callMode === 'pushToTalk' ? 'regular' : 'pushToTalk');
          }}
        />
        <ListRow
          title={RemoteScreenVoiceCopy.stopSpeakingTitle}
          detail={RemoteScreenVoiceCopy.stopSpeakingDetail}
          onPress={() => {
            onCloseAgentMenu();
            va.interrupt();
          }}
        />
      </SectionList>
      <SectionList flush style={styles.sheetDangerGroup}>
        <ListRow
          title={RemoteScreenVoiceCopy.hangUp}
          destructive
          onPress={() => {
            onCloseAgentMenu();
            va.hangUp();
          }}
        />
      </SectionList>
    </ViewerSheet>
  );

  if (positioned) {
    return (
      <>
        {freefallSheet}
        {agentSheet}
      </>
    );
  }

  return (
    <>
      <Modal
        visible={freefallMenuOpen}
        transparent
        statusBarTranslucent
        animationType="none"
        onRequestClose={onCloseFreefallMenu}
      >
        {freefallSheet}
      </Modal>
      <Modal
        visible={agentMenuOpen}
        transparent
        statusBarTranslucent
        animationType="none"
        onRequestClose={onCloseAgentMenu}
      >
        {agentSheet}
      </Modal>
    </>
  );
}
