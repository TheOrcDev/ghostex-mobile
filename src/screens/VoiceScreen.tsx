/**
 * The voice screen: one conversation with the manager voice agent, made to be glanced at while
 * walking or driving. The header says what the call is doing (a dot and a word: Listening,
 * Speaking, Muted…) over the computer's name; under it the voice and the speaking speed sit as two
 * pills of one height (tap to pick another). Before anything is said the centre shows a waveform,
 * "Go ahead, I'm listening." and a hint; then live captions of what you and the agent said with
 * tool calls as short rows. The call's sessions (a Sessions sheet in a call about all sessions,
 * `SessionsStrip`), the remembered last conversation (`VoiceMemoryCard`: once recalled, or offered
 * by an older computer), a Stop talking pill (`VoiceStopPill`), and a bottom dock: the text box,
 * then Mute, a round red Hang up and the hold-to-talk button. Closing the screen keeps the
 * conversation going; the top bar's Voice button and the "Voice mode on" notification bring it back.
 *
 * CDXC:VoiceMode 2026-11-28 DECISION: User, on the call screen: "The hang-up button here looks weird
 * ... the speed drop down ... is like smaller in height than the picker for the voice of the agent
 * ... this page in general doesn't look super good", then picked on the options page: the
 * "Computer panel" look (status dot and word in the header, a waveform with "Go ahead, I'm
 * listening.", a bottom dock, like the computer's voice panel), Hang up as a round red button with
 * its word under it, the middle button always there and labelled with what holding does, and the
 * voice and speed as two pills of the same height. Supersedes the big state circle with the
 * "Voice agent" title and the row of three tall tiles. The dock puts the round Hang up between Mute
 * and the hold button, which keeps it centred and one row shorter than Hang up under the others.
 */

import { readableSecondaryText } from '../theme/sidebarAppearance';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

import GhostexSelectionMenuView from '../../modules/ghostex-native/src/GhostexSelectionMenuView';
import { useWasmMaskedText, useWasmMaskedTexts } from '../broadcast/wasmMask';
import { IconPill } from '../chat/native/cards/ChatPills';
import { MESSAGE_TEXT_SELECTABLE } from '../chat/native/transcript/messageSelection';
import { useTranscriptTheme } from '../chat/native/transcript/theme';
import ActionSheet from '../components/common/ActionSheet';
import BottomSheet from '../components/common/BottomSheet';
import KeyboardAvoidingContainer from '../components/common/keyboard/KeyboardAvoidingContainer';
import { useKeyboardTop } from '../components/common/keyboard/keyboardFrame';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { CheckGlyph } from '../components/onboarding/SetupIcons';
import { STATUS_DOT_SIZE } from '../components/sessions/rows';
import { OverlappedDots } from '../components/sessions/StatusDotStack';
import { SettingsGlyph } from '../components/sessions/icons';
import { useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { useTerminalStore } from '../terminal/sessions';
import { GhostexUiScale, GhostexPalette, GhostexRadii, SidebarPalette } from '../theme/palette';
import {
  callSessionDetail,
  callSessionFocusTarget,
  callSessionsSummary,
  showsSessionsStrip,
  type CallSessionState,
} from '../voice/callSessions';
import {
  dismissVoice,
  flashVoiceHint,
  focusVoiceOn,
  hangUpVoice,
  pickVoice,
  setCallMode,
  setVoiceMuted,
  setVoiceSpeed,
  startVoice,
  useVoiceStore,
  voiceActive,
  voiceName,
  voiceProviderName,
  VOICE_SPEEDS,
  type VoiceLine,
  VOICE_CALL_MODES,
  voiceCallModeNote,
} from '../voice/conversation';
import { focusBannerDetail } from '../voice/focus';
import { GbotCallBanner, useGbotCallOpen } from '../voice/GbotCallBanner';
import { HeadsetGlyph, MicrophoneGlyph } from '../voice/VoiceButton';
import { VoiceHoldButton } from '../voice/VoiceHoldButton';
import { VoiceStopCard } from '../voice/VoiceStopCard';
import { VoiceStopPill } from '../voice/VoiceStopPill';
import { VoiceTextBox } from '../voice/VoiceTextBox';
import { VoiceMemoryCard } from '../voice/VoiceMemoryCard';
import { VoiceCallWaveform, type WaveMotion } from '../voice/VoiceCallWaveform';
import { voiceSheetScrollY } from '../voice/voiceList';

type Props = NativeStackScreenProps<RootStackParamList, 'Voice'>;

/** At or under this many points from the end the reader is at the bottom (the chat's `edgeThreshold`, `Transcript.tsx`). */
const BOTTOM_EDGE = 10;

/** How far the captions are from their end, in points. */
function distanceFromEnd(event: NativeSyntheticEvent<NativeScrollEvent>): number {
  const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
  return contentSize.height - layoutMeasurement.height - contentOffset.y;
}

/**
 * CDXC:VoiceMode 2026-10-21 DECISION:
 * User: new messages must not scroll the voice screen to the bottom once the reader has scrolled up; at the bottom it keeps following them, like the chat. A scroll-to-bottom pill (the chat's ↓ `IconPill`, at the lone pill's place, `LoneScrollBottom` in `WorkingCard.tsx`) shows only after the reader scrolled up and hides once they are back at the bottom. Only the reader's own drag decides "scrolled up", so a follow scroll in flight never counts.
 */
function useFollowBottom() {
  const scroll = useRef<ScrollViewInstance>(null);
  const [away, setAway] = useState(false);
  const awayRef = useRef(false);
  /** The reader's finger is on the captions (begin drag to end drag). */
  const fingerDown = useRef(false);
  /** The fling that follows the reader's drag is still running. */
  const momentum = useRef(false);
  /**
   * The finger just lifted, so a momentum begin that comes next is the reader's fling; a follow or
   * jump scroll clears it, so momentum events Android sends for its own animated scrolls never count.
   */
  const released = useRef(false);

  const setAwayBoth = useCallback((next: boolean) => {
    awayRef.current = next;
    setAway(next);
  }, []);
  const measure = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (fingerDown.current || momentum.current) setAwayBoth(distanceFromEnd(event) > BOTTOM_EDGE);
    },
    [setAwayBoth],
  );
  const follow = useCallback(() => {
    if (awayRef.current || fingerDown.current || momentum.current) return;
    released.current = false;
    scroll.current?.scrollToEnd({ animated: true });
  }, []);
  const jumpToBottom = useCallback(() => {
    momentum.current = false;
    released.current = false;
    setAwayBoth(false);
    scroll.current?.scrollToEnd({ animated: true });
  }, [setAwayBoth]);

  const scrollProps = {
    ref: scroll,
    scrollEventThrottle: 32,
    onScroll: measure,
    onScrollBeginDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      fingerDown.current = true;
      momentum.current = false;
      released.current = false;
      measure(event);
    },
    onScrollEndDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      measure(event);
      fingerDown.current = false;
      // A drag with no fling never sends momentum end (Android); a fling sets it again on begin.
      momentum.current = false;
      released.current = true;
    },
    onMomentumScrollBegin: () => {
      momentum.current = released.current;
      released.current = false;
    },
    onMomentumScrollEnd: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      measure(event);
      momentum.current = false;
    },
    onContentSizeChange: follow,
    onLayout: follow,
  };
  return { away, jumpToBottom, scrollProps };
}

/**
 * Hang up's fill: the computer's voice panel red (`panel.rs`, #dc2626), the same in dark and light.
 * CDXC:VoiceMode 2026-11-28 WHY: the button was filled with `appearance.danger`, the theme's red
 * *text* colour, which the app lightens to stay readable on a dark page, so it came out pale pink
 * under white words.
 */
const HANG_UP_RED = '#DC2626';
const HANG_UP_RED_PRESSED = '#B91C1C';

/** The centre's words and how the waveform moves, before anything has been said. */
function centreLook(state: ReturnType<typeof useVoiceStore.getState>): { title: string; motion: WaveMotion } {
  if (state.phase === 'starting') return { title: 'Starting the voice agent…', motion: 'flat' };
  if (state.phase === 'reattaching') return { title: 'Reconnecting…', motion: 'flat' };
  if (state.phase === 'ended') return { title: 'Call ended', motion: 'flat' };
  if (state.paused) return { title: 'Paused', motion: 'flat' };
  switch (state.agentState) {
    case 'connecting':
      return { title: 'Starting the voice agent…', motion: 'flat' };
    case 'userSpeaking':
      return { title: 'Hearing you', motion: 'strong' };
    case 'thinking':
      return { title: 'Thinking…', motion: 'calm' };
    case 'toolRunning':
      return { title: state.toolLabel ?? 'Working', motion: 'calm' };
    case 'speaking':
      return { title: 'Speaking', motion: 'strong' };
    default:
      if (state.talking) return { title: 'Hearing you', motion: 'strong' };
      if (state.muted) return { title: 'You’re muted', motion: 'flat' };
      if (state.pushToTalk || state.clipTalk) return { title: 'Hold to talk, then let go to send', motion: 'flat' };
      return { title: 'Go ahead, I’m listening.', motion: 'calm' };
  }
}

/** The dot while it listens or works: the text colour, dimmer. */
const DIM = 'rgba(250,250,250,0.6)';

/**
 * The header's word and dot colour for what the agent is doing: neutral, like the desktop voice
 * panel's dot (CDXC:DesignSystem 2026-12-09 on `state_color` in the desktop's voice_agent/panel.rs:
 * Hang up's red is the only colour), full text while someone talks, dimmer while it listens or works.
 */
function stateLook(state: ReturnType<typeof useVoiceStore.getState>): { label: string; color: string } {
  if (state.phase === 'starting') return { label: 'Connecting…', color: GhostexPalette.MUTED };
  if (state.phase === 'reattaching') return { label: 'Reconnecting…', color: DIM };
  if (state.phase === 'ended') return { label: 'Ended', color: GhostexPalette.MUTED };
  if (state.paused) return { label: 'Paused', color: DIM };
  switch (state.agentState) {
    case 'connecting':
      return { label: 'Connecting…', color: GhostexPalette.MUTED };
    case 'userSpeaking':
      return { label: 'Hearing you', color: GhostexPalette.FOREGROUND };
    case 'thinking':
      return { label: 'Thinking', color: DIM };
    case 'toolRunning':
      return { label: state.toolLabel ?? 'Working', color: DIM };
    case 'speaking':
      return { label: 'Speaking', color: GhostexPalette.FOREGROUND };
    default:
      return {
        label: state.talking ? 'Hearing you' : state.muted ? 'Muted' : state.pushToTalk || state.clipTalk ? 'Hold to talk' : 'Listening',
        color: state.muted && !state.talking ? GhostexPalette.MUTED : state.talking ? GhostexPalette.FOREGROUND : DIM,
      };
  }
}

function ChevronDown({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path d="M 6 9 l 6 6 6 -6" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** The small chevron at a pill's end: the pill opens a list. */
function PillChevron({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
      <Path d="M 6 9 l 6 6 6 -6" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** "1×", "1.2×", … "2×". */
function speedLabel(speed: number): string {
  return `${speed}×`;
}

/** The voice list: the computer's voices for the conversation's provider, the current one checked. */
function VoicePickerSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const provider = useVoiceStore((state) => state.provider);
  const current = useVoiceStore((state) => state.voice);
  const next = useVoiceStore((state) => state.nextVoice);
  const options = useVoiceStore((state) => state.voiceOptions);
  // In a call with a GBot the pick is saved as that GBot's voice (`pickVoice`).
  const gbotName = useVoiceStore((state) => state.focus?.gbot?.name ?? null);
  const scroll = useRef<ScrollViewInstance>(null);
  return (
    <BottomSheet visible={visible} onClose={onClose} scrollRef={scroll}>
      <Text style={styles.sheetTitle}>
        {gbotName !== null ? `${gbotName}'s voice` : `${voiceProviderName(provider)} voice`}
      </Text>
      {options.map((voice) => {
        const checked = voice === current;
        return (
          <Pressable
            key={voice}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            // The sheet opens on the current voice (`voiceList.ts`); the row lays out once per opening.
            onLayout={
              checked
                ? (event) => {
                    const { y, height } = event.nativeEvent.layout;
                    scroll.current?.scrollTo({ y: voiceSheetScrollY(y, height), animated: false });
                  }
                : undefined
            }
            style={({ pressed }) => [styles.sheetRow, pressed && styles.controlPressed]}
            onPress={() => {
              onClose();
              pickVoice(voice);
            }}
          >
            <View style={styles.sheetCheck}>
              {checked ? <CheckGlyph size={18} color={appearance.foreground} strokeWidth={2.4} /> : null}
            </View>
            <Text style={styles.sheetRowLabel}>{voiceName(voice)}</Text>
            {voice === next ? <Text style={styles.sheetRowDetail}>Next conversation</Text> : null}
          </Pressable>
        );
      })}
    </BottomSheet>
  );
}

/**
 * The speed list: 1× to 2×, the current one checked; picking one plays faster at once and saves it. The shared
 * pick-one sheet, like every other list of a few choices (CDXC:Settings 2026-12-01 DECISION at `PickerRow` in
 * screens/settings/SettingsControls.tsx). The voice list above keeps its own sheet: it opens scrolled to the
 * current voice (CDXC:VoiceMode 2026-11-08 in voice/voiceList.ts), which the shared sheet does not do.
 */
function VoiceSpeedSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const current = useVoiceStore((state) => state.speed);
  return (
    <ActionSheet
      visible={visible}
      title="Speaking speed"
      items={VOICE_SPEEDS.map((speed) => ({
        key: String(speed),
        label: speedLabel(speed),
        selected: Math.abs(speed - current) < 0.01,
        onPress: () => {
          onClose();
          setVoiceSpeed(speed);
        },
      }))}
      onClose={onClose}
    />
  );
}

/** The gear's sheet: the computer's call mode (`voiceAgentCallMode`), with each mode's pricing. */
function VoiceSettingsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const current = useVoiceStore((state) => state.callMode);
  const live = useVoiceStore((state) => state.callModeLive);
  return (
    <ActionSheet
      visible={visible}
      title="Call mode"
      subtitle={voiceCallModeNote(live)}
      items={VOICE_CALL_MODES.map((choice) => ({
        key: choice.mode,
        label: choice.label,
        detail: choice.detail,
        selected: choice.mode === current,
        onPress: () => {
          onClose();
          setCallMode(choice.mode);
        },
      }))}
      onClose={onClose}
    />
  );
}

/**
 * The line above the captions in a call about one session: "Only about <title> (<project>)", or
 * "<title> was closed", with All sessions at its right end (the WHY on `focusVoiceOn`).
 */
function FocusBanner() {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const focus = useVoiceStore((state) => state.focus);
  const requested = useVoiceStore((state) => state.requestedFocus);
  const phase = useVoiceStore((state) => state.phase);
  const gbotCall = useGbotCallOpen();
  const realTitle = focus?.title ?? requested?.title ?? null;
  const masked = useWasmMaskedTexts([realTitle ?? '', focus !== null ? focusBannerDetail(focus) : '']);
  if (!voiceActive(phase)) return null;
  if (gbotCall) return <GbotCallBanner />;
  if (realTitle === null) return null;
  const title = masked(realTitle);
  const detail = focus !== null ? masked(focusBannerDetail(focus)) : '';
  return (
    <View style={styles.focusBanner}>
      <Text style={styles.focusText} numberOfLines={2}>
        {focus?.closed === true ? (
          <>
            <Text style={styles.focusTitle}>{title}</Text>
            {' was closed'}
          </>
        ) : (
          <>
            {'Only about '}
            <Text style={styles.focusTitle}>{title}</Text>
            {detail.length > 0 ? ` ${detail}` : ''}
          </>
        )}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="All sessions: talk about every session"
        disabled={phase !== 'live'}
        hitSlop={8}
        style={({ pressed }) => [
          styles.allSessions,
          phase !== 'live' && styles.controlDisabled,
          pressed && styles.controlPressed,
        ]}
        onPress={() => focusVoiceOn(null)}
      >
        <Text style={styles.allSessionsText}>All sessions</Text>
      </Pressable>
    </View>
  );
}

/** The status dot of a row in the Sessions sheet: the sidebar's colours for waiting and working; none otherwise. */
function callSessionDotColor(state: CallSessionState): string | null {
  switch (state) {
    case 'waitingOnApproval':
      return SidebarPalette.ROW_APPROVAL;
    case 'waitingOnQuestion':
      return SidebarPalette.ROW_QUESTION;
    case 'working':
      return SidebarPalette.ROW_WORKING;
    default:
      return null;
  }
}

/**
 * Whether the call's session line shows, and with it whether its Sessions sheet may be open
 * (`showsSessionsStrip`): both follow one rule, so a call about one session, or a tap's move still
 * waiting for the computer, has neither.
 */
function useSessionsListShown(): boolean {
  return useVoiceStore((state) =>
    showsSessionsStrip({
      active: voiceActive(state.phase),
      callSessions: state.callSessions,
      focus: state.focus,
      requestedFocus: state.requestedFocus,
      pendingFocus: state.pendingFocus,
    }),
  );
}

/**
 * The line above the captions in a call about all sessions: "All sessions" with a summary of the
 * call's sessions, and a Sessions button at its right end that opens the list (`callSessions.ts`).
 * It takes the focus banner's place and look; a call about one session or with a GBot keeps its own
 * banner instead, and a computer that sends no session list shows neither.
 */
function SessionsStrip({ onOpen }: { onOpen: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const list = useVoiceStore((state) => state.callSessions);
  const phase = useVoiceStore((state) => state.phase);
  const shown = useSessionsListShown();
  if (list === null || !shown) return null;
  return (
    <View style={styles.focusBanner}>
      <Text style={styles.focusText} numberOfLines={1}>
        <Text style={styles.focusTitle}>All sessions</Text>
        {` · ${callSessionsSummary(list)}`}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sessions: list the sessions of this call"
        disabled={phase !== 'live'}
        hitSlop={8}
        style={({ pressed }) => [styles.allSessions, phase !== 'live' && styles.controlDisabled, pressed && styles.controlPressed]}
        onPress={onOpen}
      >
        <Text style={styles.allSessionsText}>Sessions</Text>
      </Pressable>
    </View>
  );
}

/** The call's sessions; a tap on one of this computer's moves the call to it, the others are dimmed. */
function VoiceSessionsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const list = useVoiceStore((state) => state.callSessions);
  const live = useVoiceStore((state) => state.phase === 'live');
  const shown = useSessionsListShown();
  const masked = useWasmMaskedTexts(
    (list?.sessions ?? []).flatMap((session) => [session.title, callSessionDetail(session)]),
  );
  return (
    <BottomSheet visible={visible && shown} onClose={onClose}>
      <Text style={styles.sheetTitle}>Sessions in this call</Text>
      {(list?.sessions ?? []).map((session) => {
        const target = callSessionFocusTarget(session);
        const dot = callSessionDotColor(session.state);
        return (
          <Pressable
            key={session.ref}
            accessibilityRole="button"
            accessibilityLabel={
              target !== null
                ? `${masked(session.title)}, ${masked(callSessionDetail(session))}. Talk about this session`
                : `${masked(session.title)}, ${masked(callSessionDetail(session))}`
            }
            accessibilityState={{ disabled: target === null || !live }}
            disabled={target === null || !live}
            style={({ pressed }) => [styles.sheetRow, styles.sheetRowTall, target === null && styles.sessionRowDimmed, pressed && styles.controlPressed]}
            onPress={() => {
              if (target === null) return;
              onClose();
              focusVoiceOn(target);
            }}
          >
            <View style={styles.sheetCheck}>
              {dot !== null ? <OverlappedDots colors={[dot]} size={STATUS_DOT_SIZE} ringColor={appearance.card} /> : null}
            </View>
            <View style={styles.sheetRowText}>
              <Text style={styles.sheetChoiceLabel} numberOfLines={1}>
                {masked(session.title)}
              </Text>
              <Text style={styles.sheetRowDetail} numberOfLines={1}>
                {masked(callSessionDetail(session))}
              </Text>
            </View>
          </Pressable>
        );
      })}
      {list !== null && list.more > 0 ? (
        <Text style={styles.sheetNote}>{list.more === 1 ? '1 more session is not listed.' : `${list.more} more sessions are not listed.`}</Text>
      ) : null}
      {(list?.unavailable ?? []).map((computer) => (
        <Text key={`unavailable-${computer}`} style={styles.sheetNote}>
          {`Sessions on ${computer} are not listed: it can't be reached right now.`}
        </Text>
      ))}
      {list !== null && list.sessions.length === 0 && list.more === 0 && list.unavailable.length === 0 ? (
        <Text style={styles.sheetNote}>No sessions are open.</Text>
      ) : null}
    </BottomSheet>
  );
}

/** What a screen reader says a caption's hold does. */
const CAPTION_HOLD_HINT = 'Hold the words to select them, or hold the name above them to copy the whole message';

const CAPTION_ACTIONS = [{ name: 'longpress', label: 'Copy message' }];

/** A JS touch on the words claims the touch, so the bubble's own hold never starts over a selection. */
const claimTouch = () => true;

/**
 * CDXC:VoiceMode 2026-11-10 DECISION:
 * User: "I should be able to copy my messages or the agent's messages by long-pressing on them in the voice agent. I should be able to also select text in the transcript." Holding a caption's words starts the phone's own selection, with the system's Copy; holding the caption anywhere else (its "You" / "Agent" name, the padding around the words) copies the whole message, with a haptic and "Copied" in the strip above the buttons (`flashVoiceHint`, which never covers a caption). The names are never selectable.
 *
 * CDXC:VoiceMode 2026-11-11 WHY: On a real iPhone the chat's native hold view (`GhostexSelectionMenuView.swift`) selected the held word with no Copy menu, selected the "Agent" name, and a hold beside the words copied nothing. So on iPhone the words are a read-only system text view (a `TextInput` that cannot be edited), whose hold selects and offers Copy by itself, and the bubble around them is a plain `Pressable` whose long press copies the whole message; no native code is involved. Android keeps the chat's native view, which works there, with the name outside the selectable words.
 */
const Caption = memo(function Caption({ line }: { line: Extract<VoiceLine, { kind: 'caption' }> }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const parts = line.paragraphs.length > 1 ? line.paragraphs : [line.text];
  const shown = parts.map((part, at) =>
    line.cut && at === parts.length - 1 ? (part.trim().length > 0 ? `${part} …` : '…') : part,
  );
  const whole = line.paragraphs.length > 1 ? line.paragraphs.join('\n\n') : line.text;
  /*
   * CDXC:ScreenshotMode 2026-12-20 WHY: voice captions drew what was said verbatim, an email included (Astra review).
   * Each paragraph is masked like chat text in Broadcast mode; a hold still copies the real message.
   */
  const masked = useWasmMaskedTexts(shown, { chat: true });
  const copy = (text: string, haptic: boolean) => {
    if (text.length === 0) return;
    void Clipboard.setStringAsync(text);
    // The native hold gives its own haptic; a JS long press gives the same one here.
    if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    flashVoiceHint('Copied');
  };
  const bubble = [styles.caption, line.role === 'user' ? styles.captionUser : styles.captionAgent];
  const accessibility = {
    accessible: true,
    accessibilityHint: CAPTION_HOLD_HINT,
    accessibilityActions: CAPTION_ACTIONS,
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'longpress') copy(whole, false);
    },
  };
  const name = <Text style={styles.captionWho}>{line.role === 'user' ? 'You' : 'Agent'}</Text>;
  if (Platform.OS === 'ios') {
    return (
      <Pressable style={bubble} onLongPress={() => copy(whole, true)} {...accessibility}>
        {name}
        {shown.map((part, at) => (
          <View key={at} onStartShouldSetResponder={claimTouch}>
            <TextInput
              value={masked(part)}
              editable={false}
              multiline
              scrollEnabled={false}
              style={[
                styles.captionText,
                styles.captionWords,
                at > 0 && styles.captionParagraph,
                !line.final && styles.captionDraft,
              ]}
            />
          </View>
        ))}
      </Pressable>
    );
  }
  return (
    <Pressable style={bubble} onLongPress={() => copy(whole, true)} {...accessibility}>
      {name}
      <View onStartShouldSetResponder={claimTouch}>
        <GhostexSelectionMenuView
          onHold={() => copy(whole, false)}
          onSelectionAction={({ nativeEvent }) => {
            if (nativeEvent.action === 'more') copy(whole, false);
            else copy(nativeEvent.text, false);
          }}
        >
          {shown.map((part, at) => (
            <Text
              key={at}
              selectable={MESSAGE_TEXT_SELECTABLE}
              style={[styles.captionText, at > 0 && styles.captionParagraph, !line.final && styles.captionDraft]}
            >
              {masked(part)}
            </Text>
          ))}
        </GhostexSelectionMenuView>
      </View>
    </Pressable>
  );
});

function Line({ line }: { line: VoiceLine }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const shownText = useWasmMaskedText(
    line.kind === 'tool' ? line.label : line.kind === 'caption' ? '' : line.text,
    { chat: true },
  );
  switch (line.kind) {
    case 'caption':
      return <Caption line={line} />;
    case 'tool':
      return (
        <View style={styles.toolRow}>
          <Text
            style={[
              styles.toolDot,
              {
                color: line.finished
                  ? line.ok
                    ? appearance.accent
                    : appearance.danger
                  : appearance.working,
              },
            ]}
          >
            ●
          </Text>
          <Text style={styles.toolText} numberOfLines={2}>
            {shownText}
          </Text>
        </View>
      );
    case 'announcement':
      return <Text style={styles.announcement}>{shownText}</Text>;
    case 'notice':
      return <Text style={styles.notice}>{shownText}</Text>;
  }
}

export default function VoiceScreen({ navigation }: Props) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const voice = useVoiceStore();
  const chatTheme = useTranscriptTheme();
  const { away, jumpToBottom, scrollProps } = useFollowBottom();
  const look = stateLook(voice);
  const active = voiceActive(voice.phase);
  const centre = centreLook(voice);
  /** The state's colour, readable on this page (the palette's colours are drawn for a dark one). */
  const stateInk = readableSecondaryText(look.color, appearance.foreground, [appearance.background, appearance.card, appearance.cardActive]);
  /*
   * While the keyboard is up the buttons step aside and the centre scrolls with the captions, so the
   * text box and its send button always fit above the keyboard (CDXC:VoiceMode 2026-11-11 WHY: on an
   * iPhone 15 Pro Max the big state circle, the buttons and a three-line box were taller than the
   * room left above the keyboard, so the box's last line and its send button sat under it).
   */
  const keyboardUp = useKeyboardTop() !== null;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === voice.machineId) ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** The hold button's finger is off the button: the strip says "Release to cancel". */
  const [holdSlidOff, setHoldSlidOff] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const sessionsShown = useSessionsListShown();
  // The sheet closes for good when the call stops being about all sessions (a tap, a move by voice,
  // a hang-up), so widening later doesn't bring it back unasked.
  useEffect(() => {
    if (!sessionsShown) setSessionsOpen(false);
  }, [sessionsShown]);
  const canPickVoice = active && voice.voiceOptions.length > 0;
  // The conversation reaches under the iPhone Duo's side bar, its lines keep clear of it.
  const linesEdges = useScrollToBarEdges(styles.linesContent);

  /**
   * CDXC:VoiceMode 2026-10-20 DECISION:
   * User: "Show an 'Open <session>' chip on the voice screen". It names the latest session the agent showed (server/src/voice_agent/show.rs), replaces the previous one and goes when the call ends; the phone never opens it on its own. Tapping it opens that session's chat the way the session list does, and the call keeps running behind it.
   */
  const shown = active && machine !== null ? voice.shownSession : null;
  const openShown = () => {
    if (shown === null || machine === null) return;
    const sessionKey = useTerminalStore.getState().openChatTab(machine, {
      sessionId: shown.sessionId,
      projectId: shown.projectId,
      title: shown.title,
    });
    navigation.navigate('Terminal', { sessionKey, machineId: machine.id, title: shown.title });
  };

  const masked = useWasmMaskedTexts([
    voice.problem?.message ?? '',
    voice.endedMessage ?? '',
    voice.focus?.gbot?.name ?? '',
    voice.focus?.title ?? '',
    shown?.title ?? '',
    centre.title,
  ]);

  const close = () => {
    if (!active) dismissVoice();
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Sessions');
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      {/* The text box and everything above it stand above the keyboard while it is up. */}
      <KeyboardAvoidingContainer style={styles.body}>
        {/* Everything above the dock; on a short screen it gives way first, so the dock never does. */}
        <View style={styles.above}>
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close the voice screen"
              hitSlop={10}
              style={styles.headerButton}
              onPress={close}
            >
              <ChevronDown color={appearance.foreground} />
            </Pressable>
            <View style={styles.headerTitles}>
              <View style={styles.status} accessible accessibilityLabel={`Voice agent: ${look.label}`} accessibilityLiveRegion="polite">
                <View style={[styles.statusDot, { backgroundColor: stateInk }]} />
                <Text style={styles.statusText} numberOfLines={1}>
                  {look.label}
                </Text>
              </View>
              <Text style={styles.subtitle} numberOfLines={1}>
                {voice.machineName}
              </Text>
            </View>
            {active ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Voice settings"
                hitSlop={10}
                style={({ pressed }) => [styles.headerButton, pressed && styles.controlPressed]}
                onPress={() => setSettingsOpen(true)}
              >
                <SettingsGlyph size={22} color={appearance.muted} />
              </Pressable>
            ) : (
              <View style={styles.headerButton} />
            )}
          </View>

          {/* The voice and the speed: two pills of one height (CDXC:VoiceMode 2026-11-28 DECISION at the top). */}
          {voice.voice !== null || active ? (
            <View style={styles.pills}>
              {voice.voice !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Voice: ${voiceName(voice.voice)}. Change the voice`}
                  disabled={!canPickVoice}
                  hitSlop={8}
                  style={({ pressed }) => [styles.pill, styles.voicePill, pressed && styles.controlPressed]}
                  onPress={() => setPickerOpen(true)}
                >
                  <Text style={styles.pillText} numberOfLines={1}>
                    {`${voiceProviderName(voice.provider)} · ${voiceName(voice.voice)}`}
                  </Text>
                  {canPickVoice ? <PillChevron color={appearance.muted} /> : null}
                </Pressable>
              ) : null}
              {active ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Speaking speed ${speedLabel(voice.speed)}. Change the speed`}
                  hitSlop={8}
                  style={({ pressed }) => [styles.pill, pressed && styles.controlPressed]}
                  onPress={() => setSpeedOpen(true)}
                >
                  <Text style={styles.pillText}>{speedLabel(voice.speed)}</Text>
                  <PillChevron color={appearance.muted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {voice.problem !== null ? (
            <View style={styles.problem}>
              <Text style={styles.problemText}>{masked(voice.problem.message)}</Text>
            </View>
          ) : null}

          <FocusBanner />
          <SessionsStrip onOpen={() => setSessionsOpen(true)} />

          <View style={styles.lines}>
            <ScrollView
              {...scrollProps}
              style={[styles.lines, linesEdges.scroll]}
              contentContainerStyle={[styles.linesContent, linesEdges.content]}
            >
              {voice.phase === 'live' ? <VoiceMemoryCard /> : null}
              {/* Before anything is said: the waveform, what the call is doing, and what to say (the computer's panel centre). */}
              {voice.lines.length === 0 ? (
                <View style={styles.centre}>
                  <VoiceCallWaveform color={stateInk} motion={centre.motion} />
                  <Text style={styles.centreTitle}>{masked(centre.title)}</Text>
                  {active ? (
                    <Text style={styles.hint}>
                      {voice.focus?.gbot !== undefined
                        ? `Talk with ${masked(voice.focus.gbot.name)} as you would in its chat.`
                        : voice.focus !== null && !voice.focus.closed
                        ? `Ask what ${masked(voice.focus.title)} is doing, or tell it what to do next.`
                        : 'Ask what your agents are doing, or tell one what to do next.'}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {voice.lines.map((line) => (
                <Line key={line.key} line={line} />
              ))}
              {voice.phase === 'ended' && voice.endedMessage !== null && voice.problem?.message !== voice.endedMessage ? (
                <Text style={styles.notice}>{masked(voice.endedMessage)}</Text>
              ) : null}
            </ScrollView>
            {away ? (
              <View pointerEvents="box-none" style={styles.jumpRow}>
                <IconPill
                  glyph="arrow-down"
                  accessibilityLabel="Scroll to bottom"
                  color={chatTheme.primary}
                  onPress={jumpToBottom}
                />
              </View>
            ) : null}
          </View>

          {shown !== null ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${masked(shown.title)}`}
              style={({ pressed }) => [styles.openSession, pressed && styles.controlPressed]}
              onPress={openShown}
            >
              <Text style={styles.openSessionText} numberOfLines={1}>{`Open ${masked(shown.title)}`}</Text>
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                <Path
                  d="M 9 6 l 6 6 -6 6"
                  stroke={appearance.muted}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </Pressable>
          ) : null}

          <VoiceStopCard />

          {/* After the call too: a caption copied then still says "Copied". */}
          {active || voice.phase === 'ended' ? <VoiceStopPill slidOff={holdSlidOff} /> : null}
        </View>

        {/* The dock: the text box, then Mute, the round red Hang up and the hold button. */}
        <View style={styles.dock}>
          {active ? <VoiceTextBox /> : null}
          {keyboardUp ? null : active ? (
            <View style={styles.controls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={voice.muted ? 'Unmute the microphone' : 'Mute the microphone'}
                style={({ pressed }) => [styles.button, styles.beside, voice.muted && styles.buttonOn, pressed && styles.controlPressed]}
                onPress={() => setVoiceMuted(!voice.muted)}
              >
                <MicrophoneGlyph size={20} color={appearance.foreground} crossed={voice.muted} />
                <Text style={styles.buttonLabel} numberOfLines={1}>
                  {voice.muted ? 'Unmute' : 'Mute'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hang up"
                hitSlop={6}
                style={styles.hangUp}
                onPress={hangUpVoice}
              >
                {({ pressed }) => (
                  <>
                    <View style={[styles.hangUpCircle, pressed && styles.hangUpCirclePressed]}>
                      <Svg width={30} height={30} viewBox="0 0 24 24" fill="none">
                        <Path
                          d="M 3 14 c 5 -5 13 -5 18 0 l -2 3 l -4 -1.5 v -2.5 c -2 -0.6 -4 -0.6 -6 0 v 2.5 l -4 1.5 z"
                          fill="#ffffff"
                        />
                      </Svg>
                    </View>
                    <Text style={styles.hangUpLabel}>Hang up</Text>
                  </>
                )}
              </Pressable>
              <VoiceHoldButton style={{ ...styles.button, ...styles.beside }} onSlide={setHoldSlidOff} />
            </View>
          ) : (
            <View style={[styles.controls, styles.endedControls]}>
              {machine !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Start a new conversation"
                  style={({ pressed }) => [styles.button, styles.buttonOn, pressed && styles.controlPressed]}
                  onPress={() =>
                    // Talk again keeps the call's scope: about the same session, unless it was closed.
                    void startVoice(
                      machine,
                      voice.machineName,
                      voice.focus !== null && !voice.focus.closed
                        ? { projectId: voice.focus.projectId, sessionId: voice.focus.sessionId, title: voice.focus.title }
                        : undefined,
                    )
                  }
                >
                  <HeadsetGlyph size={20} color={appearance.foreground} />
                  <Text style={styles.buttonLabel}>Talk again</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={({ pressed }) => [styles.button, pressed && styles.controlPressed]}
                onPress={close}
              >
                <Text style={styles.buttonLabel}>Close</Text>
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardAvoidingContainer>
      <VoicePickerSheet visible={pickerOpen && canPickVoice} onClose={() => setPickerOpen(false)} />
      <VoiceSpeedSheet visible={speedOpen && active} onClose={() => setSpeedOpen(false)} />
      <VoiceSettingsSheet visible={settingsOpen && active} onClose={() => setSettingsOpen(false)} />
      <VoiceSessionsSheet visible={sessionsOpen} onClose={() => setSessionsOpen(false)} />
    </SafeAreaView>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  root: { flex: 1, backgroundColor: appearance.page },
  body: { flex: 1 },
  above: { flex: 1, minHeight: 0, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  headerButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitles: { flex: 1, alignItems: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusText: { flexShrink: 1, color: appearance.foreground, fontSize: 18, fontWeight: '600' },
  subtitle: { color: appearance.muted, fontSize: 14, marginTop: 2 },
  // The voice and the speed: one height, one type size (the speed was a smaller pill beside the voice's).
  pills: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 18,
    backgroundColor: appearance.cardActive,
  },
  voicePill: { flexShrink: 1 },
  pillText: { flexShrink: 1, color: appearance.foreground, fontSize: 15, fontWeight: '600' },
  focusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: GhostexUiScale.chat,
    backgroundColor: appearance.panel,
  },
  focusText: { flex: 1, color: appearance.muted, fontSize: 16, lineHeight: 22 },
  focusTitle: { color: appearance.foreground, fontWeight: '700' },
  allSessions: {
    paddingHorizontal: 12,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: appearance.cardActive,
  },
  allSessionsText: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
  openSession: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    maxWidth: '90%',
    marginTop: 4,
    paddingHorizontal: 14,
    minHeight: 36,
    borderRadius: 18,
    backgroundColor: appearance.cardActive,
  },
  openSessionText: { flexShrink: 1, color: appearance.foreground, fontSize: 15, fontWeight: '600' },
  sheetTitle: { color: appearance.foreground, fontSize: 18, fontWeight: '700', marginBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: 10 },
  sheetRowTall: { paddingVertical: 8 },
  sheetRowText: { flex: 1, gap: 2 },
  sheetChoiceLabel: { color: appearance.foreground, fontSize: 18 },
  sheetNote: { color: appearance.muted, fontSize: 14, marginTop: 8 },
  sheetCheck: { width: 24, alignItems: 'center' },
  sheetRowLabel: { flex: 1, color: appearance.foreground, fontSize: 18 },
  sheetRowDetail: { color: appearance.muted, fontSize: 14 },
  // A row on another computer: listed, but a call can't be about it (`callSessionCanFocus`).
  sessionRowDimmed: { opacity: 0.45 },
  problem: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 14,
    borderRadius: GhostexRadii.section,
    backgroundColor: appearance.dangerFill,
  },
  problemText: { color: appearance.foreground, fontSize: 17, lineHeight: 24 },
  lines: { flex: 1 },
  jumpRow: { position: 'absolute', right: 22, bottom: 16 },
  // CDXC:VoiceMode 2026-10-24 WHY: more room between lines so a reply, its tool line and an announcement read apart; the user's decision is in gxserver's paragraphs.rs.
  linesContent: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  // The centre before anything is said, in the middle of what is left above the dock.
  centre: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 16 },
  centreTitle: { marginTop: 18, color: appearance.foreground, fontSize: 20, fontWeight: '600', textAlign: 'center' },
  hint: { color: appearance.muted, fontSize: 16, lineHeight: 22, textAlign: 'center', marginTop: 8, maxWidth: 300 },
  caption: { borderRadius: GhostexRadii.section, padding: 12, maxWidth: '92%' },
  captionUser: { alignSelf: 'flex-end', backgroundColor: appearance.cardActive },
  captionAgent: { alignSelf: 'flex-start', backgroundColor: appearance.panel },
  captionWho: { color: appearance.muted, fontSize: 13, marginBottom: 4 },
  // A read-only system text view drawn like the caption's text (iPhone, `Caption`).
  captionWords: { padding: 0, paddingTop: 0, paddingBottom: 0, margin: 0, backgroundColor: 'transparent' },
  captionText: { color: appearance.foreground, fontSize: 19, lineHeight: 26 },
  captionParagraph: { marginTop: 10 },
  captionDraft: { opacity: 0.7 },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  toolDot: { fontSize: 12 },
  toolText: { color: appearance.muted, fontSize: 15, flex: 1 },
  announcement: { color: appearance.attention, fontSize: 16, paddingHorizontal: 4 },
  notice: { color: appearance.muted, fontSize: 15, fontStyle: 'italic', paddingHorizontal: 4 },
  dock: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: appearance.border, paddingTop: 10 },
  controls: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  endedControls: { alignItems: 'center' },
  button: {
    flex: 1,
    minWidth: 0,
    height: 50,
    flexDirection: 'row',
    gap: 6,
    borderRadius: 14,
    backgroundColor: appearance.neutralFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  // Mute and the hold button sit level with the middle of the round Hang up (64 tall).
  beside: { marginTop: 7 },
  buttonOn: { backgroundColor: appearance.primaryFill },
  buttonLabel: { flexShrink: 1, color: appearance.foreground, fontSize: 15, fontWeight: '600' },
  controlPressed: { opacity: 0.75 },
  controlDisabled: { opacity: 0.35 },
  hangUp: { alignItems: 'center', gap: 6 },
  hangUpCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: HANG_UP_RED },
  hangUpCirclePressed: { backgroundColor: HANG_UP_RED_PRESSED, transform: [{ scale: 0.96 }] },
  hangUpLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
});
