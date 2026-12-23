/**
 * Ghostex Voice Agent tab content inside `VoiceAgentDock`.
 */

import type { RefObject } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';

import { ArrowGlyph, DotsGlyph, ListGlyph } from '../../components/sessions/icons';
import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import type { Appearance } from '../../theme/useAppearance';
import {
  DeckButton,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  WaveformIcon,
  viewerFg55,
  viewerFg74,
} from '../ui';
import type { VoiceDockStyles } from './dockStyles';
import type { VoiceDockController } from './hooks';
import { GhostexAppIcon } from './voiceIcons';

function voiceAgentStatusInfo(
  voiceAgent: VoiceDockController['voiceAgent'],
  appearance: Appearance,
): { label: string; dot: string } {
  if (voiceAgent.phase === 'starting') {
    return { label: RemoteScreenVoiceCopy.statusConnecting, dot: REMOTE_SCREEN_COLORS.slow };
  }
  if (voiceAgent.phase === 'reattaching') {
    return { label: RemoteScreenVoiceCopy.statusReconnecting, dot: REMOTE_SCREEN_COLORS.slow };
  }
  if (voiceAgent.paused) {
    return { label: RemoteScreenVoiceCopy.statusPaused, dot: viewerFg55(appearance) };
  }
  if (voiceAgent.muted) {
    return { label: RemoteScreenVoiceCopy.statusMuted, dot: viewerFg55(appearance) };
  }
  if (voiceAgent.talking) {
    return { label: RemoteScreenVoiceCopy.statusListening, dot: REMOTE_SCREEN_COLORS.good };
  }
  switch (voiceAgent.agentState) {
    case 'connecting':
      return { label: RemoteScreenVoiceCopy.statusConnecting, dot: REMOTE_SCREEN_COLORS.slow };
    case 'speaking':
      return { label: RemoteScreenVoiceCopy.statusSpeaking, dot: REMOTE_SCREEN_COLORS.good };
    case 'thinking':
      return { label: RemoteScreenVoiceCopy.statusThinking, dot: REMOTE_SCREEN_COLORS.slow };
    case 'toolRunning':
      return { label: voiceAgent.toolLabel ?? RemoteScreenVoiceCopy.statusWorking, dot: REMOTE_SCREEN_COLORS.slow };
    case 'userSpeaking':
    case 'listening':
    default:
      return { label: RemoteScreenVoiceCopy.statusListening, dot: REMOTE_SCREEN_COLORS.good };
  }
}

export type AgentsTabProps = {
  dock: VoiceDockController;
  host: string;
  appearance: Appearance;
  styles: VoiceDockStyles;
  agentTypeOpen: boolean;
  agentDraft: string;
  onChangeAgentDraft: (next: string) => void;
  agentSendError: string | null;
  scrollRef: RefObject<ScrollViewInstance | null>;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onStartCall: () => void;
  onOpenMenu: () => void;
  onSendText: () => void;
};

export function AgentsTab({
  dock,
  host,
  appearance,
  styles,
  agentTypeOpen,
  agentDraft,
  onChangeAgentDraft,
  agentSendError,
  scrollRef,
  onScroll,
  onStartCall,
  onOpenMenu,
  onSendText,
}: AgentsTabProps) {
  const va = dock.voiceAgent;
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);

  if (!va.supported) {
    return (
      <View style={styles.centeredPane}>
        <GhostexAppIcon size={52} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.voiceUnavailableTitle}</Text>
        <Text style={styles.centeredSubtitle}>{RemoteScreenVoiceCopy.voiceUnavailableBody}</Text>
      </View>
    );
  }

  if (!va.active) {
    return (
      <View style={styles.centeredPane}>
        <GhostexAppIcon size={52} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.talkToAgentsTitle}</Text>
        <Text style={styles.centeredSubtitle}>
          {va.enabledOnComputer
            ? RemoteScreenVoiceCopy.talkToAgentsBody(host)
            : RemoteScreenVoiceCopy.voiceAgentOffBody(host)}
        </Text>
        {va.problem !== null ? <Text style={styles.errorInline}>{va.problem.message}</Text> : null}
        {va.enabledOnComputer ? (
          <DeckButton
            testID="voice-agents-start"
            label={RemoteScreenVoiceCopy.start}
            onPress={onStartCall}
            variant="primary"
            radius={14}
            style={styles.centeredCta}
          />
        ) : null}
      </View>
    );
  }

  const status = voiceAgentStatusInfo(va, appearance);
  const holdLabel = va.talking
    ? RemoteScreenVoiceCopy.listeningEllipsis
    : va.muted
      ? RemoteScreenVoiceCopy.holdToSpeak
      : RemoteScreenVoiceCopy.holdToTalk;

  return (
    <View style={styles.tabBody}>
      <View style={styles.statusRow}>
        <View style={[styles.statusDot, { backgroundColor: status.dot }]} />
        <Text style={styles.statusTitle} numberOfLines={1}>
          {status.label}
        </Text>
        <Pressable
          testID="voice-agents-more"
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenVoiceCopy.voiceAgentOptionsLabel}
          onPress={onOpenMenu}
          style={({ pressed }) => [styles.smallPill, styles.dotsPill, pressed && styles.smallPillPressed]}
        >
          <DotsGlyph size={16} color={appearance.foreground} />
        </Pressable>
      </View>

      {!va.activeOnThisMachine && va.activeMachineName.trim().length > 0 ? (
        <Text style={styles.hintLine}>{RemoteScreenVoiceCopy.onCallWith(va.activeMachineName)}</Text>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={styles.rowsScroll}
        contentContainerStyle={styles.rowsContent}
        onScroll={onScroll}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
      >
        {va.lines.length === 0 ? (
          <Text style={styles.emptyRowsHint}>{RemoteScreenVoiceCopy.goAheadListening}</Text>
        ) : null}
        {va.lines.map((line) => {
          if (line.kind === 'caption' && line.role === 'user') {
            return (
              <View key={line.key} style={styles.lineRow}>
                <View style={styles.whoSlot}>
                  <Text style={styles.whoYou} maxFontSizeMultiplier={1.3}>
                    {RemoteScreenVoiceCopy.you}
                  </Text>
                </View>
                <Text style={styles.lineTextBold}>{line.text}</Text>
              </View>
            );
          }
          if (line.kind === 'tool') {
            return (
              <View key={line.key} style={styles.lineRow}>
                <View style={styles.whoSlot}>
                  <ListGlyph size={15} color={fg74} />
                </View>
                <Text style={styles.lineTextSecondary}>{line.label}</Text>
              </View>
            );
          }
          if (line.kind === 'caption') {
            return (
              <View key={line.key} style={styles.lineRow}>
                <View style={styles.whoSlot}>
                  <GhostexAppIcon size={18} />
                </View>
                <Text style={styles.lineText}>{line.text}</Text>
              </View>
            );
          }
          return (
            <View key={line.key} style={styles.lineRow}>
              <View style={styles.whoSlot} />
              <Text style={styles.lineTextMuted}>{line.text}</Text>
            </View>
          );
        })}
      </ScrollView>

      {va.hint !== null ? <Text style={styles.hintLine}>{va.hint}</Text> : null}
      {agentSendError !== null ? <Text style={styles.errorInline}>{agentSendError}</Text> : null}

      {agentTypeOpen ? (
        <View style={[styles.sayRow, styles.agentTypeRow]}>
          <TextInput
            testID="voice-agents-text-input"
            value={agentDraft}
            onChangeText={onChangeAgentDraft}
            placeholder={RemoteScreenVoiceCopy.typeToAgentPlaceholder}
            placeholderTextColor={fg55}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={onSendText}
            style={styles.sayInput}
          />
          <Pressable
            testID="voice-agents-send-text"
            accessibilityRole="button"
            accessibilityLabel={RemoteScreenVoiceCopy.sendAgentMessageLabel}
            disabled={agentDraft.trim().length === 0}
            onPress={onSendText}
            style={({ pressed }) => [
              styles.sayCircle,
              pressed && styles.sayCirclePressed,
              agentDraft.trim().length === 0 && styles.disabled,
            ]}
          >
            <ArrowGlyph size={20} color={appearance.foreground} direction="up" />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.agentFooter}>
        <DeckButton
          testID="voice-agents-mute"
          label={va.muted ? RemoteScreenVoiceCopy.unmute : RemoteScreenVoiceCopy.mute}
          icon={va.muted ? 'microphone' : 'microphone-off'}
          iconSize={19}
          variant={va.muted ? 'active' : 'neutral'}
          radius={14}
          onPress={() => va.setMuted(!va.muted)}
          style={styles.agentMuteBtn}
        />
        <Pressable
          testID="voice-agents-hangup"
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenVoiceCopy.hangUpLabel}
          onPress={va.hangUp}
          style={({ pressed }) => [styles.hangupCircle, pressed && styles.hangupCirclePressed]}
        >
          <RemoteScreenIcon name="x" size={25} color={REMOTE_SCREEN_COLORS.white} strokeWidth={2.4} />
        </Pressable>
        <Pressable
          testID="voice-agents-hold-talk"
          accessibilityRole="button"
          accessibilityLabel={holdLabel}
          onPressIn={() => {
            dock.stopOtherMicSources('agents');
            va.setTalking(true);
          }}
          onPressOut={() => va.setTalking(false)}
          style={({ pressed }) => [styles.agentHoldBtn, (pressed || va.talking) && styles.agentHoldBtnActive]}
        >
          <WaveformIcon size={20} color={appearance.foreground} />
          <Text
            style={styles.agentHoldLabel}
            numberOfLines={1}
            maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
          >
            {holdLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
