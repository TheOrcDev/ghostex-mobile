/**
 * Freefall tab content inside `VoiceAgentDock`.
 */

import { useRef, type RefObject } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';

import { CheckGlyph } from '../../components/onboarding/SetupIcons';
import { ArrowGlyph, DotsGlyph } from '../../components/sessions/icons';
import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import type { Appearance } from '../../theme/useAppearance';
import { DeckButton, REMOTE_SCREEN_COLORS, RemoteScreenIcon, viewerFg55 } from '../ui';
import { STOP_RED, type VoiceDockStyles } from './dockStyles';
import type { FreefallRemoteState, FreefallRow } from './freefallApi';
import { FreefallCuaDriverCard } from './freefallCuaDriver';
import type { VoiceDockController } from './hooks';
import { FreefallIcon } from './voiceIcons';

function freefallStatusDotColor(
  state: FreefallRemoteState | null,
  connection: VoiceDockController['freefall']['connection'],
  appearance: Appearance,
): string {
  if (connection === 'offline' || connection === 'unsupported') return STOP_RED;
  if (connection === 'connecting' || connection === 'reconnecting') return REMOTE_SCREEN_COLORS.slow;
  if (state === null) return viewerFg55(appearance);
  if (state.phase === 'failed') return STOP_RED;
  if (state.phase === 'on' && state.confirm !== null) return REMOTE_SCREEN_COLORS.confirm;
  if (state.phase === 'on') {
    const label = state.statusText.toLowerCase();
    if (label === 'working' || label === 'thinking') return REMOTE_SCREEN_COLORS.slow;
    if (label === 'waiting for you') return REMOTE_SCREEN_COLORS.confirm;
    if (state.live && state.muted) return viewerFg55(appearance);
    return REMOTE_SCREEN_COLORS.good;
  }
  return viewerFg55(appearance);
}

function freefallHeaderWord(
  state: FreefallRemoteState | null,
  connection: VoiceDockController['freefall']['connection'],
): string {
  if (connection === 'unsupported') return RemoteScreenVoiceCopy.statusUpdateNeeded;
  if (connection === 'offline') return RemoteScreenVoiceCopy.statusOffline;
  if (connection === 'reconnecting') return RemoteScreenVoiceCopy.statusReconnecting;
  if (connection === 'connecting' && state === null) return RemoteScreenVoiceCopy.statusCheckingEllipsis;
  if (state === null) return RemoteScreenVoiceCopy.statusCheckingEllipsis;
  if (!state.appConnected) return RemoteScreenVoiceCopy.statusGhostexClosed;
  if (!state.enabled) return RemoteScreenVoiceCopy.statusTurnedOff;
  if (state.phase === 'on' && state.confirm !== null) return RemoteScreenVoiceCopy.statusWaitingForYou;
  if (state.statusText.length > 0) return state.statusText;
  switch (state.phase) {
    case 'checking':
      return RemoteScreenVoiceCopy.statusChecking;
    case 'starting':
      return RemoteScreenVoiceCopy.statusStarting;
    case 'needsInstall':
      return RemoteScreenVoiceCopy.statusNotInstalled;
    case 'installing':
      return RemoteScreenVoiceCopy.statusInstalling;
    case 'failed':
      return RemoteScreenVoiceCopy.statusStopped;
    case 'on':
      return state.live
        ? state.muted
          ? RemoteScreenVoiceCopy.statusMuted
          : RemoteScreenVoiceCopy.statusListening
        : RemoteScreenVoiceCopy.statusReady;
    default:
      return RemoteScreenVoiceCopy.statusOff;
  }
}

export type FreefallTabProps = {
  dock: VoiceDockController;
  host: string;
  appearance: Appearance;
  styles: VoiceDockStyles;
  draft: string;
  onChangeDraft: (next: string) => void;
  expiredConfirmNotice: boolean;
  scrollRef: RefObject<ScrollViewInstance | null>;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onOpenMenu: () => void;
  onSendDraft: () => void;
  onConfirmAnswer: (id: string, approved: boolean) => void;
  onDictationStart: () => void;
  onDictationStop: () => void;
};

export function FreefallTab({
  dock,
  host,
  appearance,
  styles,
  draft,
  onChangeDraft,
  expiredConfirmNotice,
  scrollRef,
  onScroll,
  onOpenMenu,
  onSendDraft,
  onConfirmAnswer,
  onDictationStart,
  onDictationStop,
}: FreefallTabProps) {
  const ff = dock.freefall;
  const st = ff.state;
  const fg55 = viewerFg55(appearance);

  const renderFreefallRow = (row: FreefallRow, index: number) => {
    const key = `${index}-${row.kind}-${row.text.slice(0, 24)}`;
    if (row.kind === 'you') {
      return (
        <View key={key} style={styles.lineRow}>
          <View style={styles.whoSlot}>
            <Text style={styles.whoYou} maxFontSizeMultiplier={1.3}>
              {RemoteScreenVoiceCopy.you}
            </Text>
          </View>
          <Text style={styles.lineTextBold}>{row.text}</Text>
        </View>
      );
    }
    if (row.kind === 'step') {
      return (
        <View key={key} style={styles.lineRow}>
          <View style={styles.whoSlot}>
            {row.ok ? (
              <CheckGlyph size={16} color={REMOTE_SCREEN_COLORS.good} />
            ) : (
              <RemoteScreenIcon name="x" size={15} color={STOP_RED} strokeWidth={2.4} />
            )}
          </View>
          <Text style={styles.lineTextSecondary}>{row.text}</Text>
        </View>
      );
    }
    if (row.kind === 'freefall') {
      return (
        <View key={key} style={styles.lineRow}>
          <View style={styles.whoSlot}>
            <FreefallIcon size={16} color={appearance.foreground} />
          </View>
          <Text style={styles.lineText}>{row.text}</Text>
        </View>
      );
    }
    return (
      <View key={key} style={styles.lineRow}>
        <View style={styles.whoSlot} />
        <Text style={styles.lineTextMuted}>{row.text}</Text>
      </View>
    );
  };

  const isWorking =
    st?.phase === 'on' &&
    (st.statusText.toLowerCase() === 'working' || st.statusText.toLowerCase() === 'thinking' || st.partial !== null);
  const canStop = st?.phase === 'on' && (isWorking || st.confirm !== null);

  if (ff.connection === 'unsupported') {
    return (
      <View style={styles.centeredPane}>
        <FreefallIcon size={44} color={appearance.foreground} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.updateGhostexTitle(host)}</Text>
        <Text style={styles.centeredSubtitle}>{RemoteScreenVoiceCopy.updateGhostexBody}</Text>
      </View>
    );
  }

  if (st !== null && !st.appConnected) {
    return (
      <View style={styles.centeredPane}>
        <FreefallIcon size={44} color={appearance.foreground} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.ghostexClosedTitle(host)}</Text>
        <Text style={styles.centeredSubtitle}>{RemoteScreenVoiceCopy.ghostexClosedBody}</Text>
        <DeckButton
          label={RemoteScreenVoiceCopy.checkAgain}
          onPress={() => void ff.refresh()}
          variant="neutral"
          radius={14}
          style={styles.centeredCta}
        />
      </View>
    );
  }

  if (st !== null && !st.supported) {
    return (
      <View style={styles.centeredPane}>
        <FreefallIcon size={44} color={appearance.foreground} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.freefallUnsupportedTitle(host)}</Text>
      </View>
    );
  }

  if (st !== null && !st.enabled) {
    return (
      <View style={styles.centeredPane}>
        <FreefallIcon size={44} color={appearance.foreground} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.freefallDisabledTitle(host)}</Text>
        <Text style={styles.centeredSubtitle}>{RemoteScreenVoiceCopy.freefallDisabledBody(host)}</Text>
      </View>
    );
  }

  if (st !== null && st.phase === 'off') {
    return (
      <View style={styles.offWrap}>
        <View style={styles.centeredPane}>
          <FreefallIcon size={44} color={appearance.foreground} />
          <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.freefallOffTitle}</Text>
          <Text style={styles.centeredSubtitle}>{RemoteScreenVoiceCopy.freefallOffBody(host)}</Text>
          <DeckButton
            testID="freefall-start-button"
            label={
              ff.busyAction === 'starting'
                ? RemoteScreenVoiceCopy.statusStartingEllipsis
                : RemoteScreenVoiceCopy.startFreefall
            }
            onPress={() => void ff.start({ startIn: 'ask' })}
            variant="primary"
            radius={14}
            disabled={ff.busyAction !== null}
            style={styles.centeredCta}
          />
          {ff.lastError !== null ? <Text style={styles.errorInline}>{ff.lastError.message}</Text> : null}
        </View>
        <Text style={styles.offFootNote}>{RemoteScreenVoiceCopy.freefallMicStaysOff(host)}</Text>
      </View>
    );
  }

  if (st !== null && st.phase === 'needsInstall') {
    return (
      <View style={styles.centeredPane}>
        <FreefallIcon size={44} color={appearance.foreground} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.notInstalledTitle}</Text>
        <Text style={styles.centeredSubtitle}>{RemoteScreenVoiceCopy.notInstalledBody}</Text>
        <DeckButton
          testID="freefall-install-button"
          label={
            ff.busyAction === 'installing'
              ? RemoteScreenVoiceCopy.installingEllipsis
              : RemoteScreenVoiceCopy.installFreefall
          }
          onPress={() => void ff.install()}
          variant="primary"
          radius={14}
          disabled={ff.busyAction !== null}
          style={styles.centeredCta}
        />
        {ff.lastError !== null ? <Text style={styles.errorInline}>{ff.lastError.message}</Text> : null}
      </View>
    );
  }

  if (st === null || st.phase === 'checking' || st.phase === 'starting' || st.phase === 'installing') {
    const waitLine =
      ff.connection === 'offline'
        ? RemoteScreenVoiceCopy.cantReachComputer(host)
        : st?.phase === 'installing'
          ? (st.installStep ?? RemoteScreenVoiceCopy.installingFreefall)
          : st?.phase === 'starting'
            ? RemoteScreenVoiceCopy.startingFreefall
            : RemoteScreenVoiceCopy.checkingFreefall;
    return (
      <View style={styles.centeredPane}>
        <ActivityIndicator size="small" color={appearance.foreground} />
        <Text style={styles.centeredSubtitle}>{waitLine}</Text>
        {ff.connection === 'offline' ? (
          <DeckButton
            label={RemoteScreenVoiceCopy.tryAgain}
            onPress={ff.reconnectNow}
            variant="primary"
            radius={14}
            style={styles.centeredCta}
          />
        ) : null}
      </View>
    );
  }

  if (st.phase === 'failed') {
    return (
      <View style={styles.centeredPane}>
        <FreefallIcon size={44} color={appearance.foreground} />
        <Text style={styles.centeredTitle}>{RemoteScreenVoiceCopy.freefallStoppedTitle}</Text>
        <Text style={styles.centeredSubtitle}>
          {st.error?.message ?? ff.lastError?.message ?? RemoteScreenVoiceCopy.freefallStoppedFallback}
        </Text>
        <DeckButton
          testID="freefall-retry-button"
          label={RemoteScreenVoiceCopy.tryAgain}
          onPress={() => void ff.retry()}
          variant="primary"
          radius={14}
          disabled={ff.busyAction !== null}
          style={styles.centeredCta}
        />
      </View>
    );
  }

  const headerWord = freefallHeaderWord(st, ff.connection);
  const dotColor = freefallStatusDotColor(st, ff.connection, appearance);
  const hasDraft = draft.trim().length > 0;
  const isRecording = dock.dictation.phase === 'recording';
  const isTranscribing = dock.dictation.phase === 'transcribing';

  return (
    <View style={styles.tabBody}>
      <View style={styles.statusRow}>
        <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
        <Text style={styles.statusTitle} numberOfLines={1}>
          {headerWord}
        </Text>
        {ff.connection === 'offline' || ff.connection === 'reconnecting' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={RemoteScreenVoiceCopy.reconnectFreefallLabel}
            onPress={ff.reconnectNow}
            style={({ pressed }) => [styles.smallPill, pressed && styles.smallPillPressed]}
          >
            <RemoteScreenIcon name="refresh" size={14} color={appearance.foreground} />
            <Text style={styles.smallPillText}>{RemoteScreenVoiceCopy.retry}</Text>
          </Pressable>
        ) : null}
        {canStop ? (
          <Pressable
            testID="freefall-stop-button"
            accessibilityRole="button"
            accessibilityLabel={RemoteScreenVoiceCopy.stopTaskLabel}
            onPress={() => void ff.stopTask()}
            style={({ pressed }) => [styles.smallPill, pressed && styles.smallPillPressed]}
          >
            <RemoteScreenIcon name="player-stop" size={15} color={STOP_RED} />
            <Text style={[styles.smallPillText, { color: STOP_RED }]}>{RemoteScreenVoiceCopy.stop}</Text>
          </Pressable>
        ) : null}
        <Pressable
          testID="freefall-more-button"
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenVoiceCopy.freefallOptionsLabel}
          onPress={onOpenMenu}
          style={({ pressed }) => [styles.smallPill, styles.dotsPill, pressed && styles.smallPillPressed]}
        >
          <DotsGlyph size={16} color={appearance.foreground} />
        </Pressable>
      </View>

      {st.missingPermissions.length > 0 ? (
        <View style={styles.permBanner}>
          <RemoteScreenIcon name="alert-triangle" size={15} color={REMOTE_SCREEN_COLORS.slow} />
          <Text style={styles.permBannerText}>
            {RemoteScreenVoiceCopy.allowPermissions(st.missingPermissions.join(', '), host)}
          </Text>
        </View>
      ) : null}

      {st.cuaDriver !== null && st.confirm === null ? (
        <FreefallCuaDriverCard
          notice={st.cuaDriver}
          appearance={appearance}
          styles={styles}
          onUpdate={() => void ff.updateCuaDriver()}
          onDismiss={() => void ff.dismissCuaDriver()}
        />
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={styles.rowsScroll}
        contentContainerStyle={styles.rowsContent}
        onScroll={onScroll}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
      >
        {st.rows.length === 0 && st.partial === null && !expiredConfirmNotice ? (
          <Text style={styles.emptyRowsHint}>{RemoteScreenVoiceCopy.emptyRowsHint}</Text>
        ) : null}
        {st.rows.map(renderFreefallRow)}
        {st.partial !== null ? (
          <View style={styles.lineRow}>
            <View style={styles.whoSlot}>
              <ActivityIndicator size="small" color={appearance.foreground} style={styles.tinySpinner} />
            </View>
            <Text style={styles.lineText}>{st.partial.text}</Text>
          </View>
        ) : isWorking ? (
          <View style={styles.lineRow}>
            <View style={styles.whoSlot}>
              <ActivityIndicator size="small" color={appearance.foreground} style={styles.tinySpinner} />
            </View>
            <Text style={styles.lineTextMuted}>{RemoteScreenVoiceCopy.workingEllipsis}</Text>
          </View>
        ) : null}
        {expiredConfirmNotice ? (
          <View style={styles.lineRow}>
            <View style={styles.whoSlot} />
            <Text style={styles.lineTextMuted}>{RemoteScreenVoiceCopy.questionEnded}</Text>
          </View>
        ) : null}
      </ScrollView>

      {ff.lastError !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenVoiceCopy.dismissErrorLabel}
          onPress={ff.clearError}
          style={styles.errorRow}
        >
          <Text style={styles.errorInline}>{ff.lastError.message}</Text>
        </Pressable>
      ) : null}

      {dock.dictation.error !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenVoiceCopy.dismissDictationErrorLabel}
          onPress={dock.dictation.clearError}
          style={styles.errorRow}
        >
          <Text style={styles.errorInline}>{dock.dictation.error}</Text>
        </Pressable>
      ) : null}

      {st.confirm !== null ? (
        <FreefallConfirmCard
          key={st.confirm.id}
          summary={st.confirm.summary}
          sending={ff.pendingConfirmId === st.confirm.id}
          styles={styles}
          onAnswer={(approved) => onConfirmAnswer(st.confirm!.id, approved)}
        />
      ) : (
        <View style={styles.sayRow}>
          <TextInput
            testID="freefall-text-input"
            value={draft}
            onChangeText={onChangeDraft}
            placeholder={
              isRecording
                ? RemoteScreenVoiceCopy.listeningEllipsis
                : isTranscribing
                  ? RemoteScreenVoiceCopy.transcribingEllipsis
                  : RemoteScreenVoiceCopy.askPlaceholder
            }
            placeholderTextColor={fg55}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={onSendDraft}
            style={styles.sayInput}
            accessibilityLabel={RemoteScreenVoiceCopy.askInputLabel}
          />
          {hasDraft ? (
            <Pressable
              testID="freefall-send-button"
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenVoiceCopy.sendInstructionLabel}
              disabled={ff.busyAction === 'sending'}
              onPress={onSendDraft}
              style={({ pressed }) => [
                styles.sayCircle,
                pressed && styles.sayCirclePressed,
                ff.busyAction === 'sending' && styles.disabled,
              ]}
            >
              <ArrowGlyph size={20} color={appearance.foreground} direction="up" />
            </Pressable>
          ) : (
            <Pressable
              testID="freefall-dictate-button"
              accessibilityRole="button"
              accessibilityLabel={
                isRecording ? RemoteScreenVoiceCopy.releaseDictationLabel : RemoteScreenVoiceCopy.holdDictationLabel
              }
              disabled={!dock.dictation.available || isTranscribing}
              onPressIn={onDictationStart}
              onPressOut={onDictationStop}
              style={({ pressed }) => [
                styles.sayCircle,
                isRecording && styles.sayCircleRecording,
                pressed && !isRecording && styles.sayCirclePressed,
                (!dock.dictation.available || isTranscribing) && styles.disabled,
              ]}
            >
              {isTranscribing ? (
                <ActivityIndicator size="small" color={appearance.foreground} />
              ) : (
                <RemoteScreenIcon
                  name="microphone"
                  size={21}
                  color={isRecording ? REMOTE_SCREEN_COLORS.white : appearance.foreground}
                />
              )}
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

/** Taps this soon after a question appears were aimed at what was there before it. */
const CONFIRM_SETTLE_MS = 500;

/** One question; keyed by its id, so a question that replaces another starts its own settle time. */
function FreefallConfirmCard({
  summary,
  sending,
  styles,
  onAnswer,
}: {
  summary: string;
  sending: boolean;
  styles: VoiceDockStyles;
  onAnswer: (approved: boolean) => void;
}) {
  const shownAtRef = useRef(Date.now());
  const answer = (approved: boolean) => {
    if (Date.now() - shownAtRef.current < CONFIRM_SETTLE_MS) return;
    onAnswer(approved);
  };
  return (
    <View testID="freefall-confirm-card" style={styles.confirmCard}>
      <View style={styles.confirmHeader}>
        <RemoteScreenIcon name="shield-check" size={19} color={REMOTE_SCREEN_COLORS.confirm} />
        <View style={styles.confirmTextCol}>
          <Text style={styles.confirmTitle}>{RemoteScreenVoiceCopy.freefallAsksFirst}</Text>
          <Text style={styles.confirmSummary}>{summary}</Text>
        </View>
      </View>
      <View style={styles.confirmButtons}>
        <DeckButton
          testID="freefall-confirm-deny"
          label={RemoteScreenVoiceCopy.dontAllow}
          onPress={() => answer(false)}
          variant="neutral"
          radius={12}
          disabled={sending}
          style={styles.confirmBtn}
        />
        <DeckButton
          testID="freefall-confirm-allow"
          label={sending ? RemoteScreenVoiceCopy.sendingEllipsis : RemoteScreenVoiceCopy.allow}
          onPress={() => answer(true)}
          variant="primary"
          radius={12}
          disabled={sending}
          style={styles.confirmBtn}
        />
      </View>
    </View>
  );
}
