/**
 * Voice & Agent drawer for Remote screen (portrait `DeckCard` under the picture, 328 pt floating
 * side panel beside the right rail in landscape).
 *
 * Three tabs:
 * 1. Microphone — hosts `MicHoldBar` via `renderMicTab`.
 * 2. Freefall — live steps, safety confirmation card, dictate/text input, Stop, and `…` menu.
 * 3. Agents — Ghostex's existing Voice Agent call in a compact dock.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BackHandler,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { HeadsetGlyph } from '../../components/sessions/icons';
import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import {
  DeckCard,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  SegmentedControl,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  type SegmentedOption,
} from '../ui';
import { AgentsTab } from './AgentsTab';
import { createVoiceDockStyles, dockStaticStyles } from './dockStyles';
import type { VoiceDockTab } from './dockTypes';
import { FreefallMenuSheet } from './FreefallMenuSheet';
import { FreefallTab } from './FreefallTab';
import type { VoiceDockController } from './hooks';
import { FreefallIcon } from './voiceIcons';

export type VoiceAgentDockProps = {
  /** Unified headless controller from `useVoiceDockController`. */
  dock: VoiceDockController;
  /** Computer display name shown in copy (defaults to "this computer"). */
  computerName?: string;
  /**
   * When true, renders the drawer in a floating landscape side panel (`328 pt` wide beside the
   * right rail). Defaults to `useRemoteScreenLayout().isLandscape`.
   */
  landscape?: boolean;
  /**
   * When true (default, matching `TrackpadDeck`), positions the portrait `DeckCard` directly at
   * `layout.deckTop..deckBottom` at the viewer root so the `…` `ViewerSheet` covers the full
   * viewer screen without clipping. Pass `false` if embedding inside a sized container.
   */
  positioned?: boolean;
  /** Renderer for the Microphone tab. */
  renderMicTab: () => ReactNode;
  /** The keys still held on the computer, so a locked ⌘ is never down unseen while Voice is open. */
  heldKeysRibbon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

function TabIconWithBadge({ icon, dotColor }: { icon: ReactNode; dotColor: string | null }) {
  return (
    <View style={dockStaticStyles.tabIconWrap}>
      {icon}
      {dotColor !== null ? <View style={[dockStaticStyles.tabBadgeDot, { backgroundColor: dotColor }]} /> : null}
    </View>
  );
}

export default function VoiceAgentDock({
  dock,
  computerName,
  landscape,
  positioned = true,
  renderMicTab,
  heldKeysRibbon,
  style,
  testID = 'voice-agent-dock',
}: VoiceAgentDockProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const isLandscape = landscape ?? layout.isLandscape;
  const styles = useMemo(() => createVoiceDockStyles(appearance), [appearance]);

  const host = computerName?.trim() || RemoteScreenVoiceCopy.defaultComputer;
  const ff = dock.freefall;
  const st = ff.state;
  const va = dock.voiceAgent;

  const [draft, setDraft] = useState('');
  const [freefallMenuOpen, setFreefallMenuOpen] = useState(false);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [agentTypeOpen, setAgentTypeOpen] = useState(false);
  const [agentDraft, setAgentDraft] = useState('');
  const [agentSendError, setAgentSendError] = useState<string | null>(null);
  const [expiredConfirmNotice, setExpiredConfirmNotice] = useState(false);

  const prevConfirmIdRef = useRef<string | null>(null);
  const answeredConfirmIdRef = useRef<string | null>(null);
  const consumedTranscriptIdRef = useRef<number>(0);
  const dictatePressedRef = useRef(false);
  const dictationPhaseRef = useRef(dock.dictation.phase);
  dictationPhaseRef.current = dock.dictation.phase;
  const cancelDictationRef = useRef(dock.dictation.cancel);
  cancelDictationRef.current = dock.dictation.cancel;
  const stopDictationRef = useRef(dock.dictation.stop);
  stopDictationRef.current = dock.dictation.stop;
  const ffScrollRef = useRef<ScrollViewInstance | null>(null);
  const ffUserScrolledUpRef = useRef(false);
  const vaScrollRef = useRef<ScrollViewInstance | null>(null);
  const vaUserScrolledUpRef = useRef(false);

  const dictateControlShown =
    dock.activeTab === 'freefall' && st?.phase === 'on' && st.confirm === null && draft.trim().length === 0;

  // React Native does not fire onPressOut when a Pressable unmounts (e.g. stale frame overlay,
  // drawer closed, keyboard opening, or orientation switch). Always stop
  // an opening or active Freefall dictation recording when the drawer or dictate button disappears.
  useEffect(() => {
    return () => {
      if (dictatePressedRef.current || dictationPhaseRef.current === 'recording') {
        dictatePressedRef.current = false;
        void cancelDictationRef.current();
      }
    };
  }, []);

  // A question from Freefall takes the button's place mid-sentence: the words are kept and wait in the box.
  const questionShown = dock.activeTab === 'freefall' && st?.phase === 'on' && st.confirm !== null;
  const questionShownRef = useRef(questionShown);
  questionShownRef.current = questionShown;
  useEffect(() => {
    if (!dictateControlShown && (dictatePressedRef.current || dictationPhaseRef.current === 'recording')) {
      dictatePressedRef.current = false;
      if (questionShownRef.current) void stopDictationRef.current();
      else void cancelDictationRef.current();
    }
  }, [dictateControlShown]);

  // Android hardware Back dismisses the open `…` options sheet first.
  useEffect(() => {
    if (!freefallMenuOpen && !agentMenuOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (freefallMenuOpen) {
        setFreefallMenuOpen(false);
        return true;
      }
      if (agentMenuOpen) {
        setAgentMenuOpen(false);
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [freefallMenuOpen, agentMenuOpen]);

  // Detect when a confirmation ended on the computer without this phone answering it ("That question ended.").
  useEffect(() => {
    const currentId = st?.confirm?.id ?? null;
    const prevId = prevConfirmIdRef.current;
    if (prevId !== null && currentId === null && answeredConfirmIdRef.current !== prevId) {
      setExpiredConfirmNotice(true);
    } else if (currentId !== null) {
      setExpiredConfirmNotice(false);
    }
    if (currentId !== prevId) {
      answeredConfirmIdRef.current = null;
    }
    prevConfirmIdRef.current = currentId;
  }, [st?.confirm?.id]);

  // Append finalized dictation words into the text field.
  useEffect(() => {
    const latest = dock.dictation.lastTranscript;
    if (latest === null || latest.id === consumedTranscriptIdRef.current) return;
    consumedTranscriptIdRef.current = latest.id;
    setDraft((prev) => (prev.trim().length > 0 ? `${prev.trim()} ${latest.text}` : latest.text));
  }, [dock.dictation.lastTranscript]);

  const handleDictationStop = useCallback(async () => {
    dictatePressedRef.current = false;
    await dock.dictation.stop();
  }, [dock.dictation]);

  const handleDictationStart = useCallback(async () => {
    dictatePressedRef.current = true;
    dock.stopOtherMicSources('freefall');
    await dock.dictation.start();
  }, [dock]);

  const handleSendDraft = useCallback(async () => {
    const text = draft.trim();
    if (text.length === 0) return;
    setDraft('');
    setExpiredConfirmNotice(false);
    const res = await ff.sendText(text, { autoStart: true });
    if (!res.ok) {
      setDraft((current) => (current.length === 0 ? text : current));
    }
  }, [draft, ff]);

  const handleConfirmAnswer = useCallback(
    async (id: string, approved: boolean) => {
      answeredConfirmIdRef.current = id;
      setExpiredConfirmNotice(false);
      await ff.answerConfirm(id, approved);
    },
    [ff],
  );

  const handleStartAgentCall = useCallback(async () => {
    dock.stopOtherMicSources('agents');
    await va.start();
  }, [dock, va]);

  const handleSendAgentText = useCallback(async () => {
    const text = agentDraft.trim();
    if (text.length === 0) return;
    setAgentSendError(null);
    const problem = await va.sendText(text);
    if (problem !== null) {
      setAgentSendError(problem);
    } else {
      setAgentDraft('');
    }
  }, [agentDraft, va]);

  const handleScrollCheck = useCallback(
    (ref: { current: boolean }) => (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
      ref.current = distanceFromBottom > 28;
    },
    [],
  );

  useEffect(() => {
    if (!ffUserScrolledUpRef.current) {
      ffScrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [st?.rows.length, st?.partial?.text, expiredConfirmNotice]);

  useEffect(() => {
    if (!vaUserScrolledUpRef.current) {
      vaScrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [va.lines.length]);

  const tabOptions = useMemo<readonly SegmentedOption<VoiceDockTab>[]>(
    () => [
      {
        key: 'mic',
        label: RemoteScreenVoiceCopy.tabMicrophone,
        icon: (color) => (
          <TabIconWithBadge
            icon={<RemoteScreenIcon name="microphone" size={16} color={color} strokeWidth={1.9} />}
            dotColor={dock.mic.active ? REMOTE_SCREEN_COLORS.live : null}
          />
        ),
      },
      {
        key: 'freefall',
        label: RemoteScreenVoiceCopy.tabFreefall,
        icon: (color) => (
          <TabIconWithBadge
            icon={<FreefallIcon size={16} color={color} />}
            dotColor={
              dock.hasPendingFreefallConfirm && dock.activeTab !== 'freefall' ? REMOTE_SCREEN_COLORS.confirm : null
            }
          />
        ),
      },
      {
        key: 'agents',
        label: RemoteScreenVoiceCopy.tabAgents,
        icon: (color) => (
          <TabIconWithBadge
            icon={<HeadsetGlyph size={16} color={color} />}
            dotColor={va.active && dock.activeTab !== 'agents' ? REMOTE_SCREEN_COLORS.good : null}
          />
        ),
      },
    ],
    [dock.activeTab, dock.hasPendingFreefallConfirm, dock.mic.active, va.active],
  );

  const innerContent = (
    <View
      style={[styles.vd, isLandscape && styles.vdLandscape]}
      importantForAccessibility={freefallMenuOpen || agentMenuOpen ? 'no-hide-descendants' : 'auto'}
    >
      {heldKeysRibbon}
      <SegmentedControl<VoiceDockTab>
        options={tabOptions}
        selected={dock.activeTab}
        onSelect={dock.setActiveTab}
        accessibilityLabel={RemoteScreenVoiceCopy.tabsLabel}
        style={styles.segControl}
      />
      {dock.activeTab === 'mic' ? (
        <View style={styles.tabBody}>{renderMicTab()}</View>
      ) : dock.activeTab === 'freefall' ? (
        <FreefallTab
          dock={dock}
          host={host}
          appearance={appearance}
          styles={styles}
          draft={draft}
          onChangeDraft={setDraft}
          expiredConfirmNotice={expiredConfirmNotice}
          scrollRef={ffScrollRef}
          onScroll={handleScrollCheck(ffUserScrolledUpRef)}
          onOpenMenu={() => setFreefallMenuOpen(true)}
          onSendDraft={() => void handleSendDraft()}
          onConfirmAnswer={(id, approved) => void handleConfirmAnswer(id, approved)}
          onDictationStart={() => void handleDictationStart()}
          onDictationStop={() => void handleDictationStop()}
        />
      ) : (
        <AgentsTab
          dock={dock}
          host={host}
          appearance={appearance}
          styles={styles}
          agentTypeOpen={agentTypeOpen}
          agentDraft={agentDraft}
          onChangeAgentDraft={setAgentDraft}
          agentSendError={agentSendError}
          scrollRef={vaScrollRef}
          onScroll={handleScrollCheck(vaUserScrolledUpRef)}
          onStartCall={() => void handleStartAgentCall()}
          onOpenMenu={() => setAgentMenuOpen(true)}
          onSendText={() => void handleSendAgentText()}
        />
      )}
    </View>
  );

  const menuSheets = (
    <FreefallMenuSheet
      dock={dock}
      host={host}
      positioned={positioned}
      appearance={appearance}
      styles={styles}
      freefallMenuOpen={freefallMenuOpen}
      onCloseFreefallMenu={() => setFreefallMenuOpen(false)}
      agentMenuOpen={agentMenuOpen}
      onCloseAgentMenu={() => setAgentMenuOpen(false)}
      agentTypeOpen={agentTypeOpen}
      onToggleAgentTypeOpen={() => setAgentTypeOpen((v) => !v)}
    />
  );

  if (isLandscape) {
    return (
      <>
        <View
          testID={testID}
          style={[
            styles.landscapePanel,
            {
              right: layout.panelRight,
              top: REMOTE_SCREEN_LAYOUT.panelVerticalMargin,
              bottom: REMOTE_SCREEN_LAYOUT.panelVerticalMargin,
            },
            style,
          ]}
        >
          {innerContent}
        </View>
        {menuSheets}
      </>
    );
  }

  return (
    <>
      <DeckCard
        testID={testID}
        style={[
          positioned
            ? [
                styles.portraitDeckPositioned,
                {
                  top: layout.deckTop,
                  bottom: layout.deckBottom,
                  left: layout.leftInset + REMOTE_SCREEN_LAYOUT.deckGap,
                  right: layout.rightInset + REMOTE_SCREEN_LAYOUT.deckGap,
                },
              ]
            : styles.portraitDeck,
          style,
        ]}
      >
        {innerContent}
      </DeckCard>
      {menuSheets}
    </>
  );
}
