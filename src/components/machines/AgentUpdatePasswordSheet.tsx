/**
 * The password sheet of an agent CLI update that needs sudo on the computer: an update card with the
 * agent, its two versions and one masked field, then how the update goes.
 *
 * CDXC:Updates 2026-12-22 DECISION: User picked the update card and "Only after the update finishes"
 * for how to stop needing the password; the asking sheet says "password" once. The full decision is in
 * the main repository's server/src/agent_cli/password_prompt.rs.
 *
 * CDXC:Updates 2026-12-22 WHY: the typed password lives only in this sheet's state and is emptied the
 * moment it is sent, over the phone's own link to that computer; it is never saved on the phone, and
 * the field keeps password managers from offering to save it.
 * SEE-ALSO: apps/desktop/src/app/window/agent_update_password_modal.rs (the desktop's twin).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import { agentIconColor, resolveAgentIconId } from '../../contract/mobileSummary';
import { EditMachineCopy } from '../../copy/machines';
import {
  installedAgents,
  passwordOutput,
  passwordStep,
  readPasswordOffer,
  tooOldForPasswordSheet,
  type OfferedUpdate,
  type PasswordOffer,
  type PasswordStep,
} from '../../machines/agentUpdatePassword';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { passwordPrompt, refreshMachineTools } from '../../machines/machineTools';
import { GhostexRadii, GhostexStrokeWidth, SetupPalette } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import BottomSheet from '../common/BottomSheet';
import { dialogDangerLabel } from '../common/dialog/DialogParts';
import { CheckGlyph } from '../onboarding/SetupIcons';
import { SETUP_MONOSPACE, SetupButton } from '../onboarding/SetupPrimitives';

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
  /** "Set it up": this agent's switch to its own installer, in a terminal. */
  onOpenSwitch: (agentId: string) => void;
};

export default function AgentUpdatePasswordSheet({
  machine,
  agentIds,
  onClose,
  onOpenTerminal,
  onOpenSwitch,
}: AgentUpdatePasswordSheetProps) {
  const copy = EditMachineCopy.passwordUpdate;
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [offer, setOffer] = useState<PasswordOffer | null>(null);
  const [step, setStep] = useState<PasswordStep>({ kind: 'opening' });
  const [password, setPassword] = useState('');
  const [output, setOutput] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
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
        agentIds: current.agents.map((agent) => agent.id),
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
          const { result } = answer;
          const next = passwordStep(result);
          setOutput(passwordOutput(result));
          if (next.kind === 'done') setOffer({ ...current, agents: installedAgents(current.agents, result) });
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

  const agents = offer?.agents ?? [];
  const names = offer?.names ?? '';
  const only = agents.length === 1 ? agents[0] : undefined;
  const switches = step.kind === 'done' ? agents.filter((agent) => agent.switchTo !== null) : [];
  const spinner = <ActivityIndicator size="small" color={appearance.muted} />;
  const button = (label: string, onPress: () => void, primary = false, disabled = false) => (
    <SetupButton
      style={styles.button}
      variant={primary ? 'primary' : undefined}
      label={label}
      disabled={disabled}
      onPress={onPress}
    />
  );
  return (
    <BottomSheet visible={agentIds !== null} onClose={close}>
      {step.kind === 'opening' ? <Status agents={[]} title={copy.opening} mark={spinner} /> : null}
      {step.kind === 'ask' && offer !== null ? (
        <>
          <View style={styles.card}>
            {agents.map((agent) => (
              <View key={agent.id} style={styles.cardRow}>
                <Logo agent={agent} size={only === undefined ? 20 : 30} />
                <View style={styles.main}>
                  <Text style={only === undefined ? styles.cardNameSmall : styles.title} numberOfLines={1}>
                    {agent.name}
                  </Text>
                  {only !== undefined && offer.computer !== '' ? (
                    <Text style={styles.line} numberOfLines={1}>
                      {copy.onComputer(offer.computer)}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.versions}>
                  {agent.from === '' ? '' : `${agent.from} → `}
                  <Text style={styles.newVersion}>{agent.to}</Text>
                </Text>
              </View>
            ))}
          </View>
          <Text style={styles.label}>{copy.yourPassword(offer.computer)}</Text>
          <TextInput
            keyboardAppearance={appearance.light ? 'light' : 'dark'}
            style={[styles.input, step.error !== null && password === '' ? styles.inputWrong : null]}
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
            accessibilityLabel={copy.yourPassword(offer.computer)}
          />
          {step.error !== null && password === '' ? <Text style={styles.error}>{step.error}</Text> : null}
        </>
      ) : null}
      {step.kind === 'running' ? (
        <Status
          agents={agents}
          title={copy.updatingAgents(names)}
          line={step.updating ? copy.keepsGoing : copy.checking}
          mark={spinner}
        />
      ) : null}
      {step.kind === 'done' ? (
        <Status
          agents={agents}
          title={copy.done(names, agents.length > 1)}
          line={
            only === undefined ? agents.map((agent) => `${agent.name} ${agent.to}`).join(', ') : copy.version(only.to)
          }
          mark={<CheckGlyph size={22} color={SetupPalette.OK} />}
        />
      ) : null}
      {step.kind === 'failed' ? (
        <>
          <Status agents={agents} title={names === '' ? copy.notStarted : copy.failed(names)} />
          <Text style={styles.error}>{step.message}</Text>
        </>
      ) : null}
      {step.kind === 'setUp' && step.agent.switchTo !== null ? (
        <>
          <Status agents={[step.agent]} title={copy.setUpTitle(step.agent.name)} />
          <Text style={[styles.line, styles.setUpBody]}>
            {copy.setUpBody(step.agent.name, step.agent.switchTo.folder, step.agent.switchTo.manager)}
          </Text>
        </>
      ) : null}
      {switches.length > 0 ? (
        <View style={styles.tip}>
          {switches.map((agent) => (
            <View key={agent.id} style={styles.cardRow}>
              <Text style={styles.tipText}>{only === undefined ? copy.tipFor(agent.name) : copy.tip}</Text>
              <SetupButton small label={copy.setUp} onPress={() => setStep({ kind: 'setUp', agent })} />
            </View>
          ))}
        </View>
      ) : null}
      {output !== '' && (step.kind === 'running' || step.kind === 'done' || step.kind === 'failed') ? (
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
      <View style={styles.buttons}>
        {step.kind === 'opening' ? button(copy.cancel, close) : null}
        {step.kind === 'ask'
          ? button(
              only === undefined ? copy.updateAgents(agents.length) : copy.updateAgent(only.name),
              update,
              true,
              password.length === 0,
            )
          : null}
        {step.kind === 'running' || step.kind === 'failed' ? button(copy.close, close) : null}
        {step.kind === 'done' ? button(copy.finish, close, true) : null}
        {step.kind === 'failed' && step.retry && offer !== null
          ? button(copy.tryAgain, () => setStep({ kind: 'ask', error: null }), true)
          : null}
        {step.kind === 'setUp' ? (
          <>
            {button(copy.notNow, close)}
            {button(copy.openTerminal, () => onOpenSwitch(step.agent.id), true)}
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
}

function Logo({ agent, size }: { agent: OfferedUpdate; size: number }) {
  const { light, foreground } = useAppearance();
  const iconId = resolveAgentIconId(agent.id, agent.name);
  const Icon = AGENT_ICONS[iconId];
  return Icon === undefined ? null : <Icon size={size} color={agentIconColor(iconId, light, foreground)} />;
}

/** The agent's logo, what is happening and one quiet line under it, and a mark at the right. */
function Status({
  agents,
  title,
  line = '',
  mark,
}: {
  agents: OfferedUpdate[];
  title: string;
  line?: string;
  mark?: React.ReactNode;
}) {
  const styles = createStyles(useAppearance());
  return (
    <View style={styles.status}>
      {agents.slice(0, 3).map((agent) => (
        <Logo key={agent.id} agent={agent} size={agents.length === 1 ? 30 : 20} />
      ))}
      <View style={styles.main}>
        <Text style={styles.title}>{title}</Text>
        {line === '' ? null : <Text style={styles.line}>{line}</Text>}
      </View>
      {mark}
    </View>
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
    card: { padding: 14, gap: 12, borderRadius: GhostexRadii.control, backgroundColor: appearance.neutralFill },
    cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    cardNameSmall: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    status: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    main: { flex: 1 },
    title: { color: appearance.foreground, fontSize: 16, lineHeight: 21, fontWeight: '600' },
    line: { color: appearance.muted, fontSize: 14, lineHeight: 19 },
    versions: { color: appearance.muted, fontSize: 13 },
    newVersion: { color: appearance.foreground, fontWeight: '600' },
    label: { marginTop: 16, color: appearance.foreground, fontSize: 14 },
    input: {
      height: 44,
      marginTop: 8,
      paddingHorizontal: 12,
      paddingVertical: 0,
      borderRadius: GhostexRadii.control,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      backgroundColor: appearance.background,
      color: appearance.foreground,
      fontSize: 15,
    },
    inputWrong: { borderColor: dialogDangerLabel(appearance) },
    error: { marginTop: 8, color: dialogDangerLabel(appearance), fontSize: 13, lineHeight: 18 },
    setUpBody: { marginTop: 10 },
    tip: {
      marginTop: 14,
      paddingHorizontal: 14,
      paddingVertical: 10,
      gap: 10,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    tipText: { flex: 1, color: appearance.foreground, fontSize: 13, lineHeight: 18 },
    disclosure: { marginTop: 12, alignSelf: 'flex-start' },
    disclosureText: { color: appearance.muted, fontSize: 13, textDecorationLine: 'underline' },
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
