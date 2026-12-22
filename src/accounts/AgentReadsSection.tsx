/**
 * What Ghostex reads, in Accounts › Privacy: Allow or Don't allow for the Claude and Codex sign-ins, and the Read
 * chats from outside Ghostex switch, the same as the desktop's Settings › Accounts
 * (apps/desktop/src/app/window/settings_modal/tabs/accounts/agent_reads.rs). Both are settings (`agentSignIns`,
 * `readChatsOutsideGhostex`) that sync to every computer, so the phone reads them from the computer the screen shows
 * (`/api/readAgentDataAccess`) and saves them there with `updateSettingsPatch`; the computer passes them on.
 *
 * CDXC:AgentDataAccess 2026-11-29 DECISION:
 * User (Q195 "card and switch on the phone", then Q227): the phone gets the same short Allow / Don't allow row and
 * the switch, in JavaScript only, so it ships over the air. Don't allow hides the Claude and Codex accounts below (Cursor and Copilot stay), since Ghostex then
 * reads none. A computer whose Ghostex is older answers `notFound`, and one that can't be reached answers nothing:
 * the section is left out, since there is nothing it could change there.
 * SEE-ALSO: server/src/agent_data_access.rs (the decisions and `read_endpoint_value`),
 * server/src/settings_agent_writable.rs (`OWNER_DEVICE_ONLY_API_KEYS`, which lets the phone save both).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { AGENT_ICONS } from '../assets/agentIcons.generated';
import { chatMachineLink } from '../chat/rust/machine-link';
import { Masked } from '../broadcast/Masked';
import { SwitchRow } from '../components/common/SwitchRow';
import { AgentReadsCopy } from '../copy';
import { pairingDeviceName } from '../machines/pairing';
import { machineTargetFor } from '../screens/terminal-screen/session-lookups';
import { GhostexRadii } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import { usageProviderIconColor, usageProviderIconId } from '../usage/usageMeters';

const CALL_TIMEOUT_MS = 15_000;

/** `true` Allow, `false` Don't allow, `null` no choice yet (Ghostex reads them, as before). */
type Choice = boolean | null;
type Values = { signIns: Choice; readChatsOutsideGhostex: boolean };

function parseChoice(value: unknown): Choice {
  if (value === null || typeof value !== 'object') return null;
  const choice = (value as Record<string, unknown>).choice;
  return choice === 'allow' ? true : choice === 'deny' ? false : null;
}

async function readValues(machineId: string): Promise<Values | null> {
  const machine = machineTargetFor(machineId);
  if (machine === null) return null;
  const answer = await chatMachineLink(machine).rpc('readAgentDataAccess', {}, CALL_TIMEOUT_MS);
  if (answer.error !== null) return null;
  const result = (answer.result ?? {}) as Record<string, unknown>;
  return {
    signIns: parseChoice(result.signIns),
    readChatsOutsideGhostex: result.readChatsOutsideGhostex !== false,
  };
}

async function savePatch(machineId: string, patch: Record<string, unknown>): Promise<string | null> {
  const machine = machineTargetFor(machineId);
  if (machine === null) return AgentReadsCopy.cantReach;
  const answer = await chatMachineLink(machine).rpc(
    'dispatchRendererCommand',
    { action: 'updateSettingsPatch', payload: { patch } },
    CALL_TIMEOUT_MS,
  );
  return answer.error === null ? null : answer.error.message;
}

export function AgentReadsSection({
  machineId,
  onDeniedChange,
  onAccessSaved,
}: {
  machineId: string;
  /** Told whether Don't allow is chosen, so the screen leaves out the accounts Ghostex no longer reads. */
  onDeniedChange?: (denied: boolean) => void;
  onAccessSaved?: (allowed: boolean) => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [values, setValues] = useState<Values | null>(null);
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const [details, setDetails] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setValues(null);
    setSaveError(null);
    void readValues(machineId).then((next) => {
      if (live) setValues(next);
    });
    return () => {
      live = false;
    };
  }, [machineId]);

  useEffect(() => {
    if (values !== null) onDeniedChange?.(values.signIns === false);
  }, [onDeniedChange, values]);

  const change = useCallback(
    (next: Partial<Values>, patch: Record<string, unknown>) => {
      if (values === null || saving) return;
      setSaving(true);
      const before = values;
      // Hide immediately when denying. Reveal again only after the computer accepts the change.
      if (next.signIns !== true) setValues({ ...before, ...next });
      setSaveError(null);
      void savePatch(machineId, patch).then((error) => {
        setSaving(false);
        if (error === null) {
          setValues({ ...before, ...next });
          if (typeof next.signIns === 'boolean') onAccessSaved?.(next.signIns);
          return;
        }
        setValues(before);
        setSaveError(AgentReadsCopy.saveFailed(error));
      });
    },
    [machineId, values, saving, onAccessSaved],
  );

  if (values === null) return null;

  const choose = (allow: boolean) => {
    const value = { choice: allow ? 'allow' : 'deny', computer: pairingDeviceName(), at: new Date().toISOString() };
    setDetails(false);
    setChanging(false);
    change({ signIns: allow }, { agentSignIns: value });
  };

  const button = (allow: boolean, primary: boolean) => (
    <Pressable
      key={allow ? 'allow' : 'deny'}
      accessibilityRole="button"
      disabled={saving}
      onPress={() => choose(allow)}
      style={({ pressed }) => [
        primary ? styles.primaryButton : styles.neutralButton,
        pressed && (primary ? styles.primaryPressed : styles.neutralPressed),
      ]}
    >
      <Text style={styles.buttonLabel}>{allow ? AgentReadsCopy.allow : AgentReadsCopy.deny}</Text>
    </Pressable>
  );

  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">
        {AgentReadsCopy.heading}
      </Text>
      <View style={styles.card}>
        <View style={styles.titleLine}>
          <Logo provider="claude" />
          <Logo provider="codex" />
          <Text style={[styles.title, styles.grow]}>{AgentReadsCopy.signInsTitle}</Text>
        </View>
        {values.signIns === null || changing ? (
          <>
            <Text style={styles.paragraph}>{AgentReadsCopy.askLine}</Text>
            {changing ? (
              <Text style={styles.paragraph}>
                Don’t allow turns these features off. Saved logins stay on the computer.
              </Text>
            ) : null}
            {details ? <Text style={styles.paragraph}>{AgentReadsCopy.detailsLine}</Text> : null}
            <View style={styles.buttons}>
              {button(true, true)}
              {button(false, false)}
              {changing ? (
                <Pressable accessibilityRole="button" onPress={() => setChanging(false)}>
                  <Text style={styles.quietLabel}>Cancel</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setDetails(!details)}>
                <Text style={styles.quietLabel}>{details ? AgentReadsCopy.lessDetails : AgentReadsCopy.details}</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <View style={styles.buttons}>
            <Text style={[styles.paragraph, styles.grow]}>
              {values.signIns ? AgentReadsCopy.allowedLine : AgentReadsCopy.deniedLine}
            </Text>
            <Pressable accessibilityRole="button" style={styles.neutralButton} onPress={() => setChanging(true)}>
              <Text style={styles.buttonLabel}>Change access</Text>
            </Pressable>
          </View>
        )}
      </View>
      <SwitchRow
        value={values.readChatsOutsideGhostex}
        onValueChange={(next) => change({ readChatsOutsideGhostex: next }, { readChatsOutsideGhostex: next })}
        label={AgentReadsCopy.outsideChatsTitle}
        style={[styles.card, styles.switchRow]}
        pressedStyle={styles.pressed}
      >
        <View style={styles.grow}>
          <Text style={styles.title}>{AgentReadsCopy.outsideChatsTitle}</Text>
          <Text style={styles.paragraph}>{AgentReadsCopy.outsideChatsLine}</Text>
        </View>
        <Switch
          value={values.readChatsOutsideGhostex}
          onValueChange={(next) => change({ readChatsOutsideGhostex: next }, { readChatsOutsideGhostex: next })}
          trackColor={{ false: appearance.control, true: appearance.accent }}
          thumbColor={
            values.readChatsOutsideGhostex
              ? appearance.light
                ? '#ffffff'
                : appearance.foreground
              : appearance.controlThumb
          }
          ios_backgroundColor={appearance.control}
        />
      </SwitchRow>
      {saveError !== null ? (
        <Text style={styles.paragraph}>
          <Masked text={saveError} />
        </Text>
      ) : null}
    </View>
  );
}

function Logo({ provider }: { provider: string }) {
  const appearance = useAppearance();
  const iconId = usageProviderIconId(provider);
  const Icon = AGENT_ICONS[iconId];
  if (Icon === undefined) return null;
  return <Icon size={16} color={usageProviderIconColor(iconId, appearance.light, appearance.foreground)} />;
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    section: { gap: 8 },
    heading: { color: appearance.muted, fontSize: 12, fontWeight: '600', paddingLeft: 4 },
    card: { gap: 10, padding: 12, borderRadius: GhostexRadii.section, backgroundColor: appearance.card },
    switchRow: { flexDirection: 'row', alignItems: 'center' },
    pressed: { backgroundColor: appearance.cardActive },
    titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    title: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    paragraph: { color: appearance.muted, fontSize: 13, lineHeight: 18 },
    grow: { flex: 1, minWidth: 0 },
    buttons: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
    neutralButton: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    neutralPressed: { backgroundColor: appearance.neutralFillPressed },
    primaryButton: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.primaryFill,
    },
    primaryPressed: { backgroundColor: appearance.primaryFillPressed },
    buttonLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    quietLabel: { color: appearance.muted, fontSize: 13, fontWeight: '600' },
  });
