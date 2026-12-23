/**
 * Remote screen: the computer's screen, full screen on the phone, driven by touch. The viewer is the
 * computer's screen helper's own page (voxl), reached through the computer's gxserver on the same
 * loopback forward the chat uses; WebCodecs decodes it, which needs the page's `http://127.0.0.1`
 * origin (a secure context). CDXC:RemoteScreen 2026-11-26 in remoteScreen/api.ts.
 *
 * CDXC:RemoteScreen 2026-12-06 DECISION: the user asked for the phone to catch up with the computer's
 * remote screen (Q672, over the air): "Waiting for approval" while the computer's ask-once prompt is up,
 * a notice over the screen while the computer is locked, and switching between its displays. All of it
 * is drawn here in React Native over the viewer page, so it ships without a new app build.
 */
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useModalSafeArea } from '../components/common/modalSafeArea';
import SheetBackdrop from '../components/common/SheetBackdrop';
import { WebView } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

import { RemoteScreenCopy } from '../copy';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import {
  listRemoteScreenDisplays,
  readRemoteScreenStatus,
  startRemoteScreen,
  stopRemoteScreen,
  switchRemoteScreenDisplay,
  type RemoteScreenDisplays,
  type RemoteScreenStart,
} from '../remoteScreen/api';
import { useAppearance } from '../theme/useAppearance';
import { Masked } from '../broadcast/Masked';

type Props = NativeStackScreenProps<RootStackParamList, 'RemoteScreen'>;

type State = { kind: 'starting' } | RemoteScreenStart;

/** How long a start may take before the phone asks whether the computer's prompt is holding it. */
const WAITING_CHECK_AFTER_MS = 1_000;
/** How often the waiting start and the open viewer read the computer's status. */
const STATUS_POLL_MS = 3_000;

const NO_DISPLAYS: RemoteScreenDisplays = { selected: null, available: [] };

export default function RemoteScreenScreen({ navigation, route }: Props) {
  const { machineId } = route.params;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId) ?? null);
  const appearance = useAppearance();
  const safe = useModalSafeArea();
  const [state, setState] = useState<State>({ kind: 'starting' });
  const [attempt, setAttempt] = useState(0);
  /** The start is held by the computer's ask-once prompt. */
  const [waiting, setWaiting] = useState(false);
  const [locked, setLocked] = useState(false);
  const [displays, setDisplays] = useState<RemoteScreenDisplays>(NO_DISPLAYS);
  const [picking, setPicking] = useState(false);
  const [switchFailed, setSwitchFailed] = useState(false);
  /** Copy fix steps was pressed (its label says Copied). */
  const [copied, setCopied] = useState(false);
  /** The "watch but not control" notice was hidden. */
  const [problemHidden, setProblemHidden] = useState(false);
  const copyFixSteps = useCallback((text: string) => {
    void Clipboard.setStringAsync(text).then(() => setCopied(true));
  }, []);
  const name = machine === null ? '' : machineDisplayLabel(machine);

  useEffect(() => {
    if (machine === null) return;
    let live = true;
    setState({ kind: 'starting' });
    setCopied(false);
    setProblemHidden(false);
    setWaiting(false);
    void startRemoteScreen(machine).then((answer) => {
      if (live) setState(answer);
    });
    return () => {
      live = false;
    };
    // A new attempt (Try again) or another computer starts it again; the record's identity does not.
  }, [machineId, attempt]);

  // While the start has not answered, the computer's status says whether its prompt holds it.
  useEffect(() => {
    if (machine === null || state.kind !== 'starting') return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      void readRemoteScreenStatus(machine).then((status) => {
        if (!live) return;
        if (status !== null) setWaiting(status.pendingApprovals > 0);
        timer = setTimeout(check, STATUS_POLL_MS);
      });
    };
    timer = setTimeout(check, WAITING_CHECK_AFTER_MS);
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [machineId, state.kind]);

  // While the screen shows: the lock screen notice, and the displays to pick from.
  useEffect(() => {
    if (machine === null || state.kind !== 'ready') return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = () => {
      void readRemoteScreenStatus(machine).then((status) => {
        if (!live) return;
        if (status !== null) {
          setLocked(status.locked);
          // The computer says what still works only in part on this stream: Accessibility allowed
          // while watching takes the notice away.
          if (status.problem !== undefined && status.startedAtMs !== null) {
            const problem = status.problem;
            setState((current) =>
              current.kind === 'ready' &&
              current.startedAtMs === status.startedAtMs &&
              (current.problem?.title !== problem?.title || current.problem?.steps !== problem?.steps)
                ? { ...current, problem }
                : current,
            );
          }
        }
        timer = setTimeout(poll, STATUS_POLL_MS);
      });
    };
    poll();
    void listRemoteScreenDisplays(machine).then((answer) => {
      if (live) setDisplays(answer);
    });
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
      setLocked(false);
      setDisplays(NO_DISPLAYS);
    };
  }, [machineId, state.kind]);

  // Leaving the screen ends the stream on the computer, so it never keeps capturing unwatched.
  useEffect(() => {
    if (machine === null) return;
    return () => {
      void stopRemoteScreen(machine);
    };
  }, [machineId]);

  const close = useCallback(() => navigation.goBack(), [navigation]);

  const pickDisplay = useCallback(
    (id: number) => {
      setPicking(false);
      if (machine === null || id === displays.selected) return;
      setSwitchFailed(false);
      void switchRemoteScreenDisplay(machine, id).then(async (switched) => {
        if (!switched) {
          setSwitchFailed(true);
          return;
        }
        setDisplays(await listRemoteScreenDisplays(machine));
      });
    },
    // The machine record changes identity on every store write; its id is what matters here.
    [machineId, displays.selected],
  );

  // The viewer stays on its own page: anything else it tries to open is refused.
  const shouldStartLoad = useCallback(
    (request: ShouldStartLoadRequest) => state.kind === 'ready' && request.url.startsWith(state.uri),
    [state],
  );

  const card = stateCard(state, waiting, name);
  const cardStyle = [styles.card, { backgroundColor: appearance.card, borderColor: appearance.border }];

  return (
    <View style={styles.page}>
      {state.kind === 'ready' ? (
        <WebView<object>
          source={{ uri: state.uri }}
          style={styles.webview}
          originWhitelist={['http://*']}
          onShouldStartLoadWithRequest={shouldStartLoad}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          keyboardDisplayRequiresUserAction={false}
          bounces={false}
          scrollEnabled={false}
          setSupportMultipleWindows={false}
          allowsLinkPreview={false}
          onError={() => setState({ kind: 'failed', code: 'pageFailed', message: '', problem: null })}
          webviewDebuggingEnabled={__DEV__}
        />
      ) : (
        <View style={styles.state}>
          <View style={cardStyle}>
            <Text style={[styles.cardTitle, { color: appearance.foreground }]}>
              <Masked text={card.title} />
            </Text>
            {card.body !== '' ? (
              <Text style={[styles.cardBody, { color: appearance.muted }]}>
                <Masked text={card.body} />
              </Text>
            ) : null}
            {card.fixSteps !== '' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => copyFixSteps(card.fixSteps)}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
                ]}
              >
                <Text style={[styles.buttonText, { color: appearance.foreground }]}>
                  {copied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyFixSteps}
                </Text>
              </Pressable>
            ) : null}
            {card.retry ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setAttempt((n) => n + 1)}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
                ]}
              >
                <Text style={[styles.buttonText, { color: appearance.foreground }]}>{RemoteScreenCopy.tryAgain}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      )}
      {state.kind === 'ready' && state.problem !== null && !problemHidden && !locked ? (
        <View style={[styles.problemLayer, { bottom: safe.bottom + 16 }]} pointerEvents="box-none">
          <View style={cardStyle}>
            <Text style={[styles.cardTitle, { color: appearance.foreground }]}>{state.problem.title}</Text>
            {state.problem.steps !== '' ? (
              <Text style={[styles.cardBody, { color: appearance.muted }]}>{state.problem.steps}</Text>
            ) : null}
            <View style={styles.problemButtons}>
              {state.problem.fixSteps !== '' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => copyFixSteps(state.problem?.fixSteps ?? '')}
                  style={({ pressed }) => [
                    styles.button,
                    { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
                  ]}
                >
                  <Text style={[styles.buttonText, { color: appearance.foreground }]}>
                    {copied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyFixSteps}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => setProblemHidden(true)}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
                ]}
              >
                <Text style={[styles.buttonText, { color: appearance.foreground }]}>{RemoteScreenCopy.hide}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
      {state.kind === 'ready' && locked ? (
        <View style={styles.lockedLayer} pointerEvents="none">
          <View style={cardStyle}>
            <Text style={[styles.cardTitle, { color: appearance.foreground }]}>{RemoteScreenCopy.lockedTitle}</Text>
            <Text style={[styles.cardBody, { color: appearance.muted }]}>{RemoteScreenCopy.lockedBody}</Text>
          </View>
        </View>
      ) : null}
      <View style={[styles.topBar, { top: safe.frame.paddingTop + 8, paddingLeft: safe.frame.paddingLeft, paddingRight: safe.frame.paddingRight }]} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenCopy.close}
          onPress={close}
          hitSlop={10}
          style={styles.pill}
        >
          <Text style={styles.pillText}>{RemoteScreenCopy.close}</Text>
        </Pressable>
        {state.kind === 'ready' && displays.available.length >= 2 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={RemoteScreenCopy.displays}
            onPress={() => setPicking(true)}
            hitSlop={10}
            style={styles.pill}
          >
            <Text style={styles.pillText}>{RemoteScreenCopy.displays}</Text>
          </Pressable>
        ) : null}
      </View>
      {switchFailed ? (
        <View style={[styles.toast, { bottom: safe.bottom + 16 }]} pointerEvents="none">
          <Text style={styles.pillText}>{RemoteScreenCopy.displaySwitchFailed}</Text>
        </View>
      ) : null}
      <Modal visible={picking} transparent animationType="fade" onRequestClose={() => setPicking(false)}>
        <View style={[styles.sheetBackdrop, safe.frame]}>
          <SheetBackdrop onPress={() => setPicking(false)} hasCloseButton={false} />
          <ScrollView
            contentContainerStyle={{ paddingBottom: safe.bottom + 12, paddingHorizontal: 12, paddingTop: 14, gap: 2 }}
            style={[
              styles.sheet,
              {
                backgroundColor: appearance.card,
                borderColor: appearance.border,
              },
            ]}
          >
            <Text style={[styles.sheetTitle, { color: appearance.muted }]}>{RemoteScreenCopy.displays}</Text>
            {displays.available.map((display, index) => {
              const selected = display.id === displays.selected;
              return (
                <Pressable
                  key={display.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => pickDisplay(display.id)}
                  style={({ pressed }) => [
                    styles.sheetRow,
                    pressed || selected ? { backgroundColor: appearance.neutralFill } : null,
                  ]}
                >
                  <Text style={[styles.sheetRowText, { color: appearance.foreground }]}>
                    {RemoteScreenCopy.displayLabel(display.name, index)}
                  </Text>
                  {selected ? <Text style={[styles.sheetRowText, { color: appearance.muted }]}>✓</Text> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

/** The card shown in place of the screen while it isn't showing. */
function stateCard(
  state: State,
  waiting: boolean,
  name: string,
): { title: string; body: string; retry: boolean; fixSteps: string } {
  if (state.kind === 'starting') {
    return waiting
      ? { title: RemoteScreenCopy.waitingTitle, body: RemoteScreenCopy.waitingBody(name), retry: false, fixSteps: '' }
      : { title: RemoteScreenCopy.starting(name), body: '', retry: false, fixSteps: '' };
  }
  if (state.kind === 'failed' && state.code === 'remoteScreenDeclined') {
    return {
      title: RemoteScreenCopy.declinedTitle,
      body: RemoteScreenCopy.declinedBody(name),
      retry: false,
      fixSteps: '',
    };
  }
  if (state.kind === 'failed' && state.code === 'remoteScreenApprovalTimeout') {
    return {
      title: RemoteScreenCopy.timeoutTitle(name),
      body: RemoteScreenCopy.timeoutBody,
      retry: true,
      fixSteps: '',
    };
  }
  if (state.kind === 'failed' && state.problem !== null) {
    // The computer said why, in its own words, with steps for whoever is there.
    return { title: state.problem.title, body: state.problem.steps, retry: true, fixSteps: state.problem.fixSteps };
  }
  if (state.kind === 'failed') {
    return {
      title: RemoteScreenCopy.failedTitle(name),
      body: RemoteScreenCopy.failedBody(state.code, state.message, name),
      retry: true,
      fixSteps: '',
    };
  }
  return { title: '', body: '', retry: false, fixSteps: '' };
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  webview: { flex: 1, backgroundColor: '#000' },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  card: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  cardBody: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  button: { marginTop: 8, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 8 },
  buttonText: { fontSize: 15, fontWeight: '600' },
  lockedLayer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  problemLayer: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 24 },
  problemButtons: { flexDirection: 'row', gap: 8 },
  topBar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)' },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    flexGrow: 0,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: { fontSize: 13, fontWeight: '600', paddingHorizontal: 10, paddingBottom: 6 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 8,
  },
  sheetRowText: { fontSize: 16 },
});
