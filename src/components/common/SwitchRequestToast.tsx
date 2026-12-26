/**
 * Clickable switch-request toast (`Q4705`-`Q4711`), on the shared toast card above the short notices (`appToast.tsx`).
 *
 * Latest request wins in place, auto-dismisses after 8 seconds with a hairline countdown bar,
 * and shows an External browser switch for browser-open requests. JS-only so it ships over the
 * air without changing native runtimes.
 *
 * CDXC:SwitchRequests 2026-11-26 DECISION: User (Q5026 = A, Q5027 = A, #762): the Open external
 * button became an External browser switch at the left of the buttons (toast-toggle.html). It is
 * that computer's "Agents open pages in" (on = My default browser, off = Ghostex Browser), saved
 * there as it flips; with it and Always on, the computer opens agents' later pages in its default
 * browser without a toast. Open on the phone still opens the page in the phone's browser.
 *
 * CDXC:SwitchRequests 2026-11-26 DECISION: User (Q5021-Q5022, #762): a page-open toast also has
 * Always, after Open. It opens the page as Open does and turns on that computer's "Let agents
 * open and switch pages without asking" (Settings > Browser), so its agents' page opens show on
 * the computer's screen from then on without a toast. The phone is an owner device, so gxserver
 * takes this setting from it; agents can't set it.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Animated, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { navigationRef, openDeepLink, tapOpens } from '../../app/deepLinks';
import { Masked } from '../../broadcast/Masked';
import { useWasmMaskedText } from '../../broadcast/wasmMask';
import { ANSWER_TOUCH, useAnswerGuard } from '../../chat/native/cards/AnswerGuard';
import { chatMachineLink } from '../../chat/rust/machine-link';
import { openAgentPage } from '../../notifications/agentPages';
import { machineDisplayLabel, useMachinesStore } from '../../machines/store';
import {
  dismissSwitchRequest,
  SWITCH_REQUEST_DURATION_MS,
  useSwitchRequestStore,
} from '../../notifications/switchRequestStore';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { ToastSurface } from './ToastSurface';

export default function SwitchRequestToast() {
  const active = useSwitchRequestStore((state) => state.active);
  const machines = useMachinesStore((state) => state.machines);
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const progress = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (active === null) return undefined;
    // What is left of its time, when it is drawn anew.
    const left = Math.max(0, active.receivedAt + SWITCH_REQUEST_DURATION_MS - Date.now());
    progress.setValue(left / SWITCH_REQUEST_DURATION_MS);
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: left,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [active, progress]);

  const shownTitle = useWasmMaskedText(active?.request.title ?? '');
  const maskedRequestSubtitle = useWasmMaskedText(active?.request.subtitle ?? '');
  // Always answers for every later page too, so it waits; Open opens this one alone and goes at once. The toast is over
  // every screen while it shows.
  const always = useAnswerGuard(active === null ? '' : `${active.machineId}:${active.request.id}`, ['Always'], true);
  if (active === null) return null;

  const { machineId, request } = active;
  const externalBrowser = request.externalBrowser === true;
  const record = machines.find((machine) => machine.id === machineId);
  const computer = record !== undefined ? machineDisplayLabel(record) : undefined;
  const shownSubtitle =
    request.subtitle !== undefined
      ? computer !== undefined && !request.subtitle.includes(computer)
        ? `${maskedRequestSubtitle} · ${computer}`
        : maskedRequestSubtitle
      : computer;

  const accept = () => {
    dismissSwitchRequest(request.id);
    if (request.action === 'openPage' && openAgentPage(machineId, request.page)) return;
    if (request.sessionId !== undefined) {
      tapOpens(machineId, request.sessionId);
      const url = `ghostex://session?machineId=${encodeURIComponent(machineId)}&sessionId=${encodeURIComponent(request.sessionId)}`;
      openDeepLink(url);
      return;
    }
    if (request.externalUrl !== undefined) {
      void Linking.openURL(request.externalUrl);
      return;
    }
    if (request.action === 'openSettings' && navigationRef.isReady()) {
      navigationRef.navigate('Settings');
      return;
    }
    if (navigationRef.isReady()) {
      navigationRef.navigate('Sessions');
    }
  };

  const toggleExternalBrowser = () => {
    const next = !externalBrowser;
    useSwitchRequestStore.setState({ active: { ...active, request: { ...request, externalBrowser: next } } });
    if (record === undefined) return;
    const link = chatMachineLink(record);
    void link
      .route()
      .then(() =>
        link.rpc(
          'dispatchRendererCommand',
          {
            action: 'updateSettingsPatch',
            payload: {
              patch: { agentPreviewBrowser: next ? 'system-default-browser' : 'internal-browser' },
              source: 'mobile:toast-external-browser',
            },
          },
          15_000,
        ),
      )
      .catch(() => undefined);
  };

  const pageOpen = request.action === 'openBrowser' || request.action === 'openBrowserPane';

  const alwaysAccept = () => {
    if (record !== undefined) {
      const link = chatMachineLink(record);
      void link
        .route()
        .then(() =>
          link.rpc(
            'dispatchRendererCommand',
            {
              action: 'updateSettingsPatch',
              payload: { patch: { agentPagesOpenWithoutAsking: true }, source: 'mobile:toast-always' },
            },
            15_000,
          ),
        )
        .catch(() => undefined);
    }
    accept();
  };

  const progressWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <ToastSurface
      key={request.id}
      leaving={false}
      onGone={() => dismissSwitchRequest(request.id)}
      testID="switch-request-toast"
    >
      <View style={styles.card} accessibilityRole="alert">
        <View style={styles.row}>
          <View style={styles.textColumn}>
            <Text style={styles.title} numberOfLines={shownSubtitle === undefined ? 2 : 1}>
              {shownTitle}
            </Text>
            {shownSubtitle !== undefined ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {shownSubtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            onPress={() => dismissSwitchRequest(request.id)}
            hitSlop={8}
            style={({ pressed }) => [styles.dismissButton, pressed && styles.buttonPressed]}
            testID="switch-request-dismiss"
          >
            <Text style={styles.dismissGlyph}>×</Text>
          </Pressable>
        </View>
        <View style={styles.buttons}>
          {request.externalUrl !== undefined ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: externalBrowser }}
              accessibilityLabel="External browser"
              accessibilityHint="Opens this computer's agent pages in its default browser"
              onPress={toggleExternalBrowser}
              hitSlop={6}
              style={({ pressed }) => [styles.externalSwitch, pressed && styles.buttonPressed]}
              testID="switch-request-external-browser"
            >
              <View style={[styles.miniTrack, externalBrowser && styles.miniTrackOn]}>
                <View style={[styles.miniKnob, externalBrowser && styles.miniKnobOn]} />
              </View>
              <Text style={styles.secondaryLabel}>External browser</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={accept}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.primaryPressed]}
            testID="switch-request-accept"
          >
            <Text style={styles.primaryLabel}>
              <Masked text={request.primaryLabel} />
            </Text>
          </Pressable>
          {pageOpen && record !== undefined ? (
            <Pressable
              {...ANSWER_TOUCH}
              accessibilityRole="button"
              accessibilityHint="Opens it, and opens this computer's agent pages without asking from now on"
              onPress={always.press(alwaysAccept)}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}
              testID="switch-request-always"
            >
              <Text style={styles.secondaryLabel}>Always</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.progressTrack} pointerEvents="none">
          <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
        </View>
      </View>
    </ToastSurface>
  );
}

function createStyles(appearance: Appearance) {
  const light = appearance.light;
  return StyleSheet.create({
    card: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 8 },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    textColumn: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    title: {
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '600',
      color: appearance.foreground,
    },
    subtitle: {
      fontSize: 12,
      lineHeight: 16,
      color: appearance.muted,
    },
    dismissButton: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dismissGlyph: {
      fontSize: 18,
      lineHeight: 20,
      color: appearance.muted,
    },
    buttons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: 8,
    },
    externalSwitch: {
      marginRight: 'auto',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingVertical: 4,
    },
    miniTrack: {
      width: 30,
      height: 18,
      borderRadius: 6,
      backgroundColor: appearance.neutralFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: appearance.border,
      justifyContent: 'center',
    },
    miniTrackOn: {
      backgroundColor: light ? '#262626' : '#e5e5e5',
      borderColor: 'transparent',
    },
    miniKnob: {
      position: 'absolute',
      left: 1.5,
      width: 14,
      height: 14,
      borderRadius: 4,
      backgroundColor: appearance.muted,
    },
    miniKnobOn: {
      left: 13.5,
      backgroundColor: light ? '#ffffff' : '#171717',
    },
    secondaryButton: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 7,
      backgroundColor: appearance.neutralFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: appearance.border,
    },
    secondaryLabel: {
      fontSize: 12.5,
      fontWeight: '600',
      color: appearance.foreground,
    },
    primaryButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 7,
      backgroundColor: appearance.primaryFill,
    },
    primaryPressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    primaryLabel: {
      fontSize: 12.5,
      fontWeight: '600',
      color: appearance.foreground,
    },
    buttonPressed: {
      opacity: 0.72,
    },
    progressTrack: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: 2,
      backgroundColor: light ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)',
    },
    progressFill: {
      height: '100%',
      backgroundColor: light ? '#2563eb' : '#60a5fa',
    },
  });
}
