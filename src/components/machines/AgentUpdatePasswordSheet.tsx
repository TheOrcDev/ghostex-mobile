/**
 * The password sheet of an agent CLI update that needs sudo on the computer: why it asks, one masked
 * field, how the update goes, and how to stop needing the password.
 *
 * CDXC:Updates 2026-12-22 DECISION: User: "instead of showing this terminal when I update … we just
 * show a small pop up saying that the sudo is needed and the sudo password will be directly passed to
 * the terminal on the linux machine … Also we should mention how to not need to use sudo". The full
 * decision is in the main repository's server/src/agent_cli/password_prompt.rs.
 *
 * CDXC:Updates 2026-12-22 WHY: the typed password lives only in this sheet's state and is emptied the
 * moment it is sent, over the phone's own link to that computer; it is never saved on the phone, and
 * the field keeps password managers from offering to save it.
 * SEE-ALSO: apps/desktop/src/app/window/agent_update_password_modal.rs (the desktop's twin).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { EditMachineCopy } from '../../copy/machines';
import {
  passwordOutput,
  passwordStep,
  readPasswordOffer,
  tooOldForPasswordSheet,
  type PasswordOffer,
  type PasswordStep,
} from '../../machines/agentUpdatePassword';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { passwordPrompt, refreshMachineTools } from '../../machines/machineTools';
import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import BottomSheet from '../common/BottomSheet';
import { LockGlyph } from '../onboarding/SetupIcons';
import { SETUP_MONOSPACE, SetupButton, useSetupText } from '../onboarding/SetupPrimitives';

const POLL_MS = 1_000;
/** Reads in a row that may get no answer (a dropped link) before the sheet says it lost touch. */
const LOST_READS = 60;

export type AgentUpdatePasswordSheetProps = {
  machine: MachineConnectionTarget;
  /** The agents to update; null while the sheet is closed. */
  agentIds: string[] | null;
  onClose: () => void;
  /** That computer's Ghostex or sudo can't take the password from here. */
  onOpenTerminal: () => void;
};

export default function AgentUpdatePasswordSheet({
  machine,
  agentIds,
  onClose,
  onOpenTerminal,
}: AgentUpdatePasswordSheetProps) {
  const copy = EditMachineCopy.passwordUpdate;
  const setupText = useSetupText();
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [offer, setOffer] = useState<PasswordOffer | null>(null);
  const [step, setStep] = useState<PasswordStep>({ kind: 'opening' });
  const [password, setPassword] = useState('');
  const [output, setOutput] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  /** Goes up when the sheet opens or closes: an answer for an earlier opening is dropped. */
  const opening = useRef(0);

  const submit = useCallback(
    async (current: PasswordOffer, typed: string | null): Promise<void> => {
      const mine = opening.current;
      setPassword('');
      setOutput('');
      setDetailsOpen(false);
      setStep({ kind: 'running', updating: false });
      let answer = await passwordPrompt(machine, {
        action: 'passwordPromptSubmit',
        run: current.run,
        agentIds: current.agentIds,
        ...(typed === null ? {} : { password: typed }),
      });
      let lost = 0;
      while (opening.current === mine) {
        if ('error' in answer) {
          lost += 1;
          if (answer.refused || lost > LOST_READS) {
            setStep({ kind: 'failed', message: answer.error, retry: true });
            return;
          }
        } else {
          lost = 0;
          const next = passwordStep(answer.result);
          setOutput(passwordOutput(answer.result));
          if (next.kind === 'terminal') {
            onOpenTerminal();
            return;
          }
          setStep(next);
          if (next.kind !== 'running') {
            if (next.kind !== 'ask') void refreshMachineTools(machine);
            return;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        if (opening.current !== mine) return;
        answer = await passwordPrompt(machine, { action: 'passwordPromptRead', run: current.run });
      }
    },
    [machine, onOpenTerminal],
  );
  const latest = useRef({ submit, onOpenTerminal, machine });
  latest.current = { submit, onOpenTerminal, machine };

  const agentKey = agentIds?.join(',') ?? null;
  useEffect(() => {
    const mine = ++opening.current;
    setPassword('');
    if (agentKey === null) return undefined;
    setOffer(null);
    setOutput('');
    setDetailsOpen(false);
    setSkipOpen(false);
    setStep({ kind: 'opening' });
    void passwordPrompt(latest.current.machine, {
      action: 'passwordPromptOpen',
      agentIds: agentKey.split(','),
    }).then((answer) => {
      if (opening.current !== mine) return;
      if ('error' in answer) {
        if (tooOldForPasswordSheet(answer.error)) latest.current.onOpenTerminal();
        else setStep({ kind: 'failed', message: answer.error, retry: false });
        return;
      }
      const read = readPasswordOffer(answer.result);
      if (read.terminal) {
        latest.current.onOpenTerminal();
        return;
      }
      setOffer(read);
      if (read.tryWithout) void latest.current.submit(read, null);
      else setStep({ kind: 'ask', error: null });
    });
    return () => {
      opening.current += 1;
    };
  }, [agentKey]);

  const close = (): void => {
    // The update goes on without the sheet; the row below follows it.
    if (step.kind === 'running') void refreshMachineTools(machine);
    onClose();
  };
  const update = (): void => {
    if (offer !== null && password.length > 0) void submit(offer, password);
  };

  const names = offer?.names ?? '';
  const title =
    step.kind === 'opening'
      ? copy.needed
      : names === ''
        ? copy.notStarted
        : step.kind === 'done'
          ? copy.done(names)
          : step.kind === 'failed'
            ? copy.failed(names)
            : step.kind === 'running'
              ? copy.updatingAgents(names)
              : (offer?.title ?? '');
  const asking = step.kind === 'ask' && offer !== null;
  const ended = step.kind === 'done' || step.kind === 'failed';
  return (
    <BottomSheet visible={agentIds !== null} onClose={close}>
      <Text style={setupText.title}>{title}</Text>
      {asking ? (
        <>
          <Text style={[setupText.lede, styles.lede]}>{offer.reason}</Text>
          <View style={styles.inputRow}>
            <LockGlyph size={14} color={appearance.muted} />
            <TextInput
              keyboardAppearance={appearance.light ? 'light' : 'dark'}
              style={styles.input}
              secureTextEntry
              textContentType="none"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              importantForAutofill="no"
              spellCheck={false}
              autoFocus
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={update}
              submitBehavior="submit"
              returnKeyType="go"
              accessibilityLabel={copy.passwordOn(offer.computer)}
              placeholder={copy.passwordOn(offer.computer)}
              placeholderTextColor={appearance.muted}
            />
          </View>
          {step.error !== null && password.length === 0 ? (
            <Text style={styles.error}>{step.error}</Text>
          ) : (
            <Text style={[setupText.small, setupText.dim, styles.hint]}>{copy.neverSaved}</Text>
          )}
        </>
      ) : null}
      {step.kind === 'opening' || step.kind === 'running' ? (
        <View style={styles.running}>
          <ActivityIndicator size="small" color={appearance.muted} />
          <Text style={setupText.lede}>
            {step.kind === 'opening' ? copy.opening : step.updating ? copy.updating : copy.checking}
          </Text>
        </View>
      ) : null}
      {ended ? <Text style={[setupText.lede, styles.lede]}>{step.message}</Text> : null}
      {output !== '' && !asking ? (
        <>
          <Disclosure
            label={detailsOpen ? copy.hideDetails : copy.showDetails}
            open={detailsOpen}
            onPress={() => setDetailsOpen((open) => !open)}
          />
          {detailsOpen ? (
            <ScrollView style={styles.log} nestedScrollEnabled>
              <Text selectable style={styles.logText}>
                {output.trim()}
              </Text>
            </ScrollView>
          ) : null}
        </>
      ) : null}
      {(asking || step.kind === 'done') && offer !== null && offer.skipText !== '' ? (
        <>
          <Disclosure label={copy.skip} open={skipOpen} onPress={() => setSkipOpen((open) => !open)} />
          {skipOpen ? (
            <View style={styles.skip}>
              <Text style={styles.skipText}>{offer.skipText}</Text>
              {offer.skipLinks.map((link) => (
                <Pressable
                  key={link.url}
                  accessibilityRole="link"
                  hitSlop={6}
                  onPress={() => void Linking.openURL(link.url).catch(() => undefined)}
                >
                  <Text style={styles.link}>{link.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      <View style={styles.buttons}>
        <SetupButton
          style={styles.button}
          label={ended ? copy.close : step.kind === 'running' ? copy.close : copy.cancel}
          onPress={close}
        />
        {asking ? (
          <SetupButton
            style={styles.button}
            variant="primary"
            label={copy.update}
            disabled={password.length === 0}
            onPress={update}
          />
        ) : null}
        {step.kind === 'failed' && step.retry && offer !== null ? (
          <SetupButton
            style={styles.button}
            variant="primary"
            label={copy.tryAgain}
            onPress={() => setStep({ kind: 'ask', error: null })}
          />
        ) : null}
      </View>
    </BottomSheet>
  );
}

function Disclosure({ label, open, onPress }: { label: string; open: boolean; onPress: () => void }) {
  const styles = createStyles(useAppearance());
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      hitSlop={8}
      style={styles.disclosure}
      onPress={onPress}
    >
      <Text style={styles.disclosureText}>{label}</Text>
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    lede: { marginTop: 8 },
    inputRow: {
      height: 42,
      marginTop: 12,
      paddingHorizontal: 12,
      borderRadius: GhostexRadii.control,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      backgroundColor: appearance.background,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    input: { flex: 1, color: appearance.foreground, fontSize: 15, paddingVertical: 0 },
    error: { marginTop: 6, color: appearance.danger, fontSize: 13, lineHeight: 18 },
    hint: { marginTop: 6 },
    running: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
    disclosure: { marginTop: 12, alignSelf: 'flex-start' },
    disclosureText: { color: appearance.muted, fontSize: 13, textDecorationLine: 'underline' },
    skip: { marginTop: 8, gap: 8 },
    skipText: { color: appearance.muted, fontSize: 13, lineHeight: 19 },
    link: { color: appearance.foreground, fontSize: 13, textDecorationLine: 'underline' },
    log: {
      marginTop: 8,
      maxHeight: 180,
      padding: 10,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.background,
    },
    logText: { color: appearance.muted, fontFamily: SETUP_MONOSPACE, fontSize: 12, lineHeight: 17 },
    buttons: { marginTop: 16, flexDirection: 'row', gap: 10 },
    button: { flex: 1 },
  });
