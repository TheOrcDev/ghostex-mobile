/**
 * The Voice button: starts a conversation with the manager voice agent on the computer
 * on screen, or opens the voice screen while one is running (it keeps running across screens).
 *
 * `useVoiceCapability` remembers the last known capability per computer in AsyncStorage so
 * startup never flickers from hidden to shown while waiting for the first SSH handshake. In the
 * Sessions screen's bottom bar, `alwaysShow` keeps the 5-icon bar stable from frame 1 (user
 * decision 2026-12-21 on Q2154/Q2155: "make the bottom bar appear with 5 icons always right now
 * on app start i see 4 then becomes 5").
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { Pressable, Text, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { readStartupKey } from '../app/startupStorage';
import { chatMachineLink } from '../chat/rust/machine-link';
import { useInventoryStore } from '../inventory/store';
import type { MachineConnectionTarget } from '../machines/credentials';
import type { RootStackParamList } from '../navigation/types';
import { useAppearance } from '../theme/useAppearance';
import { startVoice, useVoiceStore, voiceActive, VOICE_SUPPORTED } from './conversation';
import { voiceAgentOnIn } from './featureSwitch';

export { HeadsetGlyph } from '../components/sessions/icons';
import { HeadsetGlyph } from '../components/sessions/icons';

export const VOICE_CAPABLE_STORAGE_KEY = 'voice.capableByMachine.v1';

const knownVoiceCapable = new Map<string, boolean>();
let hydratedCapabilities = false;

function persistKnownVoiceCapable(): void {
  const payload = Object.fromEntries(knownVoiceCapable.entries());
  void AsyncStorage.setItem(VOICE_CAPABLE_STORAGE_KEY, JSON.stringify(payload)).catch(() => undefined);
}

/** Loads cached per-machine voice capability at startup so voice buttons do not pop in late. */
export async function hydrateVoiceCapabilities(): Promise<void> {
  if (hydratedCapabilities) return;
  hydratedCapabilities = true;
  try {
    const raw = await readStartupKey(VOICE_CAPABLE_STORAGE_KEY);
    if (raw === null) return;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return;
    for (const [machineId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean' && !knownVoiceCapable.has(machineId)) {
        knownVoiceCapable.set(machineId, value);
      }
    }
  } catch {
    // Ignore corrupt cache; live capability probes populate it.
  }
}

/** A microphone: the voice screen's mute control. */
export function MicrophoneGlyph({ size, color, crossed = false }: { size: number; color: string; crossed?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={9} y={3} width={6} height={11} rx={3} stroke={color} strokeWidth={2} />
      <Path d="M 5 11 a 7 7 0 0 0 14 0 M 12 18 v 3" stroke={color} strokeWidth={2} strokeLinecap="round" />
      {crossed ? <Path d="M 4 4 L 20 20" stroke={color} strokeWidth={2} strokeLinecap="round" /> : null}
    </Svg>
  );
}

/** Whether `machineId`'s computer has the voice agent switched on (its last session summary says). */
export function voiceAgentOnFor(machineId: string): boolean {
  return voiceAgentOnIn(useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary);
}

/**
 * Whether `machine`'s gxserver can run the voice agent and has it switched on; asks the computer
 * once if nobody has yet. Seeds initial state from the cached capability map so startup stays
 * visually stable until the live handshake confirms.
 */
export function useVoiceCapability(machine: MachineConnectionTarget | null): boolean {
  const machineId = machine?.id ?? null;
  const switchedOn = useInventoryStore(
    (state) => machineId === null || voiceAgentOnIn(state.inventoriesByMachineId[machineId]?.summary),
  );
  const [capable, setCapable] = useState<boolean>(() => {
    if (!VOICE_SUPPORTED || machine === null) return false;
    const live = chatMachineLink(machine).capabilities();
    if (live !== null) return live.includes('voiceAgent');
    return knownVoiceCapable.get(machine.id) ?? false;
  });
  useEffect(() => {
    if (!VOICE_SUPPORTED || machine === null) {
      setCapable(false);
      return undefined;
    }
    const link = chatMachineLink(machine);
    const refresh = () => {
      const caps = link.capabilities();
      if (caps !== null) {
        const next = caps.includes('voiceAgent');
        setCapable(next);
        if (knownVoiceCapable.get(machine.id) !== next) {
          knownVoiceCapable.set(machine.id, next);
          persistKnownVoiceCapable();
        }
      } else {
        setCapable(knownVoiceCapable.get(machine.id) ?? false);
      }
    };
    const check = () => void link.route().then(refresh, refresh);
    refresh();
    check();
    // A computer that was offline when this mounted is asked again once SSH connects; the link
    // keeps a failed handshake for a few seconds, so the second ask lands after that.
    let later: ReturnType<typeof setTimeout> | null = null;
    const connected = GhostexNative.addListener('onConnectionState', (event) => {
      if (event.machineId !== machine.id || event.state !== 'connected') return;
      check();
      if (later !== null) clearTimeout(later);
      later = setTimeout(check, 6_000);
    });
    // A fresh session list means SSH works; a computer not yet known to be capable is asked then
    // (the link answers from its cache unless its last handshake failed).
    const inventory = useInventoryStore.subscribe((state, previous) => {
      const summary = state.inventoriesByMachineId[machine.id]?.summary;
      if (
        summary !== undefined &&
        summary !== null &&
        summary !== previous.inventoriesByMachineId[machine.id]?.summary
      ) {
        if (link.capabilities() === null) check();
      }
    });
    const unsubscribe = link.onRouteChange(refresh);
    return () => {
      unsubscribe();
      inventory();
      connected.remove();
      if (later !== null) clearTimeout(later);
    };
    // The machine object changes identity on every store update; only its id matters.
  }, [machineId]); // eslint-disable-line react-hooks/exhaustive-deps
  return capable && switchedOn;
}

type Props = {
  machine: (MachineConnectionTarget & { name?: string }) | null;
  style: StyleProp<ViewStyle>;
  color: string;
  size?: number;
  /** While a conversation runs: fill the button with the accent (filled top bars), else tint the glyph. */
  activeFill?: boolean;
  /**
   * Keep the button mounted from frame 1 (the Sessions bottom bar's 5-icon stability rule) without
   * waiting for the first SSH capability handshake.
   */
  alwaysShow?: boolean;
  /** A label under the glyph (the Sessions screen's bottom bar). */
  label?: string;
  labelStyle?: StyleProp<TextStyle>;
  /** How far the label grows with the phone's text size (the bottom bar keeps its labels inside their slots). */
  labelMaxFontSizeMultiplier?: number;
};

export function VoiceButton({
  machine,
  style,
  color,
  size = 22,
  activeFill = true,
  alwaysShow = false,
  label,
  labelStyle,
  labelMaxFontSizeMultiplier,
}: Props) {
  const appearance = useAppearance();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const capable = useVoiceCapability(machine);
  const phase = useVoiceStore((state) => state.phase);
  const active = voiceActive(phase);
  // A running conversation stays reachable from every top bar, whichever computer is on screen.
  if (!active && !alwaysShow && (!capable || machine === null)) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={active ? 'Voice mode on: open the voice agent' : 'Talk to the voice agent'}
      hitSlop={8}
      style={[style, active && activeFill ? { backgroundColor: appearance.primaryFill } : null]}
      onPress={() => {
        if (!active && machine !== null) {
          const name = machine.name && machine.name.length > 0 ? machine.name : machine.username;
          void startVoice(machine, name);
        }
        if (active || machine !== null) navigation.navigate('Voice');
        else navigation.navigate('Machines');
      }}
    >
      <HeadsetGlyph
        size={size}
        color={active ? (activeFill ? appearance.foreground : appearance.accent) : color}
      />
      {label !== undefined ? (
        <Text
          style={[labelStyle, active && !activeFill ? { color: appearance.accent } : null]}
          numberOfLines={1}
          maxFontSizeMultiplier={labelMaxFontSizeMultiplier}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}
