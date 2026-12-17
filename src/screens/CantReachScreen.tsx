/**
 * "Can't reach <computer>" (docs/2026-09-03/mobile-setup/mobile-09-cant-reach.html):
 * the sanitized reason and when the computer was last reached, then one
 * checklist per transport ordered by likelihood. Steps the phone can verify are
 * ticked live, steps with an in-app fix get a button, rarer SSH errors are an
 * accordion of their own for Tailscale (one row per reason: cause, fix and the
 * fix's button), and the primary action is always Retry.
 */

import { useMemo, useEffect, useRef, useState } from 'react';
import { useAppearance, type Appearance } from '../theme/useAppearance';

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { AGENT_NOT_INSTALLED_SENTENCE, parseAgentNotInstalled } from '../agents/missingAgent';
import { formatLogDateTime, logEntryBuild, useAppLogStore } from '../app/appLog';
import { Accordion, type AccordionItem } from '../components/common/Collapsible';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { SetupButton, StatusDot, useSetupText } from '../components/onboarding/SetupPrimitives';
import SshAccessHelpSheet, { SshOsButtons, type SshOs } from '../components/onboarding/SshAccessHelpSheet';
import { useWasmMaskedText } from '../broadcast/wasmMask';
import { CantReachCopy } from '../copy/machines';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { FailureCopy } from '../copy';
import { isDemoMachine } from '../demo/identity';
import { computerLabel, labelComputers, scrubLogText, scrubbedLogLines } from '../feedback/logExport';
import { scrubPersonalData } from '../feedback/crashReportScrub';
import { useInventoryStore } from '../inventory/store';
import { EASY_CONNECT_LABEL, machineTransportLabel, useMachinesStore, type MachineRecord } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';

import { checklistFor, type ChecklistAction, type ChecklistStep } from './cant-reach/checklists';
import { formatRecency } from './machine-form/dates';
import { PrecheckStep, useTailscalePhoneState } from './machine-form/PrecheckList';
import { useFormStyles } from './machine-form/styles';

type Props = NativeStackScreenProps<RootStackParamList, 'CantReach'>;

/** Missing-agent sentence suffix emitted by `summarizeFailure` (`inventory/client.ts`). */
const MISSING_AGENT_TAIL = `${AGENT_NOT_INSTALLED_SENTENCE} Open Agent CLIs to install it, or pick another agent.`;

/** Placeholders written by `scrubPersonalData` (`crashReportScrub.ts`); never replaced as saved terms. */
const PLACEHOLDER_WORDS = new Set([
  'private',
  'redacted',
  'token',
  'email',
  'host',
  'user',
  'app',
  'private key',
  'cut',
]);

/** File extensions a JS/native stack frame names after `@`, which are not email TLDs (`crashReportScrub.ts`). */
const CODE_FILE_EXTENSIONS = new Set([
  'bundle',
  'js',
  'jsx',
  'mjs',
  'ts',
  'tsx',
  'hbc',
  'kt',
  'java',
  'swift',
  'mm',
  'so',
]);

/**
 * What stands right before a port number in scrubbed diagnostics: a scrubbed host/IP (`<ip>:2200`,
 * `<private>.lan:2200`, `<redacted>:2200`), a bracketed address (`[::1]:2200`), loopback (`localhost:2200`,
 * `127.0.0.1:2200`, `0.0.0.0:2200`), a labelled computer id (`computer 7f3a:2200`), a port setting (`port=2200`,
 * `"port":2200`, `ssh_port=2200`, `remotePort=2200`, `Port: 2200`, `port number 2200`), or ssh's `-p`.
 */
const PORT_LEAD = [
  String.raw`<(?:private|host|ip|redacted)>[\w.%-]*\]?:`,
  String.raw`\[[^\]\s]*\]:`,
  String.raw`(?<![\w.-])(?:localhost|127\.0\.0\.1|0\.0\.0\.0):`,
  String.raw`(?<![\w-])computer [A-Za-z0-9_-]+:`,
  String.raw`(?<![A-Za-z0-9])(?:[A-Za-z0-9]+_)?(?:port|Port|PORT)"?[ \t]*[:=]?[ \t]*(?:number[ \t]+)?"?`,
  String.raw`(?<=[a-z])Port"?[ \t]*[:=]?[ \t]*"?`,
  String.raw`(?<![\w-])-[pP][ \t]*`,
].join('|');

const PLACEHOLDERS = /<[a-z ]+>/gu;
/** Emails whose local part held non-ASCII letters (missed by `scrubPersonalData`'s ASCII regex) or became `<private>`. */
const UNICODE_EMAIL_PATTERN =
  /(?<![\p{L}\p{N}])(?:<private>|[\p{L}\p{N}._%+-])+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.([A-Za-z]{2,})(?![\p{L}\p{N}_-]|\.\w|:\d)/gu;
/** Non-ASCII prefix left glued onto `<email>` when `scrubPersonalData`'s ASCII `\b` split `müller@work.de` into `mü<email>`. */
const SPLIT_UNICODE_EMAIL_PATTERN = /(?<![\p{L}\p{N}])[\p{L}\p{N}._%+-]+<email>/gu;
/** Non-ASCII `user@` standing right before an already-scrubbed host, IP, or private placeholder. */
const UNICODE_USER_AT_PATTERN = /(?<![\p{L}\p{N}._-])[\p{L}\p{N}._-]+@(?=<(?:host|ip|private)>)/gu;
/** Non-ASCII prefix left glued onto `<user>@` when `scrubPersonalData`'s ASCII `\b` split `müller@<ip>` into `mü<user>@<ip>`. */
const SPLIT_UNICODE_USER_AT_PATTERN = /(?<![\p{L}\p{N}._-])[\p{L}\p{N}._-]+<user>@/gu;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function wholeWordsPattern(words: readonly string[]): RegExp {
  const alternatives = [...new Set(words)]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, 'giu');
}

function isValidPort(port: number | undefined): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535;
}

/**
 * Post-scrub pass applied AFTER Logs › Export's filter (`scrubLogText` / `scrubbedLogLines`).
 * Running Export's filter first preserves all secret, email, IP, and multi-computer scrubbing intact;
 * this pass only catches what Export's filter can leave behind:
 * - hosts saved with a trailing dot when logged without one,
 * - saved computer names/hosts whose inner IP/email/host Export partially replaced (`Büro-PC <ip>`),
 * - non-ASCII emails (`rené@company.com` / `<private>@company.com`) and non-ASCII `user@<ip>`,
 * - saved SSH ports and `gxserverPort` values in port contexts (including `computer <id4>:<port>`).
 */
function createDiagnosticsPostScrub(
  shown: MachineRecord,
  allMachines: readonly MachineRecord[],
): (exportedText: string) => string {
  const machines = allMachines.some((entry) => entry.id === shown.id) ? allMachines : [...allMachines, shown];
  const nonDemo = machines.filter((entry) => !isDemoMachine(entry));

  const extraWords: string[] = [];
  const extraReplacements = new Map<string, string>();
  for (const entry of nonDemo) {
    const trimmedHost = entry.host.trim();
    const strippedHost = trimmedHost.replace(/\.+$/u, '');
    if (
      strippedHost !== trimmedHost &&
      strippedHost.length >= 3 &&
      !PLACEHOLDER_WORDS.has(strippedHost.toLowerCase())
    ) {
      const alone = scrubPersonalData(strippedHost);
      extraWords.push(strippedHost);
      extraReplacements.set(strippedHost.toLowerCase(), /^<[a-z ]+>$/u.test(alone) ? alone : '<private>');
    }
    const rawWords = [entry.name, entry.host, entry.username, entry.computerName ?? '']
      .map((word) => word.trim())
      .filter((word) => word.length >= 3 && !PLACEHOLDER_WORDS.has(word.toLowerCase()));
    for (const word of rawWords) {
      const form = scrubLogText(word, machines);
      if (form === word || form.replace(PLACEHOLDERS, '').trim().length === 0 || form === labelComputers(word, machines)) {
        continue;
      }
      const alone = scrubPersonalData(word);
      extraWords.push(form);
      extraReplacements.set(form.toLowerCase(), /^<[a-z ]+>$/u.test(alone) ? alone : '<private>');
    }
  }
  const extraPattern = extraWords.length === 0 ? null : wholeWordsPattern(extraWords);

  const portSet = new Set<string>();
  for (const entry of nonDemo) {
    if (isValidPort(entry.port)) portSet.add(String(entry.port));
    if (isValidPort(entry.gxserverPort)) portSet.add(String(entry.gxserverPort));
  }
  const ports = [...portSet].sort((a, b) => b.length - a.length);
  const portPattern = ports.length === 0 ? null : new RegExp(`(${PORT_LEAD})(?:${ports.join('|')})(?![0-9])`, 'gu');

  return (exportedText: string): string => {
    let text = exportedText;
    if (extraPattern !== null) {
      text = text.replace(extraPattern, (found) => extraReplacements.get(found.toLowerCase()) ?? '<private>');
    }
    text = text.replace(UNICODE_EMAIL_PATTERN, (match, tld: string) =>
      CODE_FILE_EXTENSIONS.has(tld.toLowerCase()) ? match : '<email>',
    );
    text = text.replace(SPLIT_UNICODE_EMAIL_PATTERN, '<email>');
    text = text.replace(UNICODE_USER_AT_PATTERN, '<user>@');
    text = text.replace(SPLIT_UNICODE_USER_AT_PATTERN, '<user>@');
    if (portPattern !== null) {
      text = text.replace(portPattern, '$1<private>');
    }
    return text;
  };
}

/**
 * A reason as Copy diagnostics may hand it out: reads the current `FailureCopy` sentences on demand (so
 * `localized(FailureCopy)` stays up to date across locale hydration and language switches), keeps the app's own
 * failure sentence intact so a computer named after one of its words cannot blank it, and filters any raw detail
 * lines or missing-agent names through `filter`.
 */
function copiedReason(reason: string, filter: (text: string) => string): string {
  const ownReasons: ReadonlySet<string> = new Set(
    (Object.values(FailureCopy) as readonly unknown[]).filter((value): value is string => typeof value === 'string'),
  );
  const [first = '', ...detail] = reason.split('\n');
  if (ownReasons.has(first)) return detail.length === 0 ? first : `${first}\n${filter(detail.join('\n'))}`;
  const agentName = parseAgentNotInstalled(reason)?.agentName;
  if (agentName !== undefined && reason === `${agentName}${MISSING_AGENT_TAIL}`) {
    return `${filter(agentName)}${MISSING_AGENT_TAIL}`;
  }
  return filter(reason);
}

export default function CantReachScreen({ navigation, route }: Props) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const setupText = useSetupText();
  const formStyles = useFormStyles();
  const { machineId } = route.params;
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId) ?? null);
  const inventory = useInventoryStore((state) => state.inventoriesByMachineId[machineId]);
  const refreshMachineFresh = useInventoryStore((state) => state.refreshMachineFresh);
  const logEntries = useAppLogStore((state) => state.entries);
  const tailscalePhone = useTailscalePhoneState();
  const [retrying, setRetrying] = useState(false);
  const [helpOs, setHelpOs] = useState<SshOs | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hostKeyReset, setHostKeyReset] = useState<'idle' | 'resetting' | 'done'>('idle');
  // The page reaches under the iPhone Duo's side bar, its content keeps clear of it.
  const edges = useScrollToBarEdges(formStyles.scroll);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const broadcastMode = useBroadcastMode();
  const rawLastError = inventory?.lastError ?? null;
  const maskedLastError = useWasmMaskedText(rawLastError ?? '');
  const shownTailscaleReason = useWasmMaskedText(tailscalePhone.kind === 'error' ? tailscalePhone.reason : '');
  if (machine === null) {
    return <SafeAreaView style={formStyles.page} edges={['bottom']} />;
  }

  const name = machine.name.length > 0 ? machine.name : broadcastMode ? 'Computer' : machine.username;
  const lastError = rawLastError !== null ? maskedLastError : null;
  const reasonCode = inventory?.lastErrorCode ?? 'unknown';
  const easyConnect = machine.transport === 'tailcat';
  const steps = checklistFor(machine);
  const lastReached =
    machine.lastConnectedAt === null
      ? CantReachCopy.neverReached
      : CantReachCopy.lastReached(formatRecency(machine.lastConnectedAt));

  const retry = async (): Promise<void> => {
    if (retrying) return;
    setRetrying(true);
    try {
      await refreshMachineFresh(machine);
    } finally {
      setRetrying(false);
    }
    const after = useInventoryStore.getState().inventoriesByMachineId[machine.id];
    if (after !== undefined && after.hasLoaded && !after.fromCache && after.lastError === null && after.summary !== null) {
      navigation.goBack();
    }
  };

  const runAction = (action: ChecklistAction): void => {
    if (action === 'scanNewCode') navigation.navigate('ScanCode', { rePairMachineId: machine.id });
    else navigation.navigate('MachineForm', { machineId: machine.id });
  };

  const copyDiagnostics = (): void => {
    // Copied diagnostics can end up anywhere, so they go through Logs › Export's filter first (preserving all secret,
    // email, IP, and multi-computer scrubbing in one batched pass), followed by a targeted post-scrub for saved ports
    // (SSH + gxserverPort), trailing-dot hostnames, partially-scrubbed name forms, and non-ASCII emails. The heading
    // names the computer the way Export's lines do ("computer 7f3a").
    const allMachines = useMachinesStore.getState().machines;
    const postScrub = createDiagnosticsPostScrub(machine, allMachines);
    const filter = (text: string): string => postScrub(scrubLogText(text, allMachines));
    const tailscaleError = tailscalePhone.kind === 'error' ? ` (${filter(tailscalePhone.reason)})` : '';
    const header = [
      `Ghostex diagnostics · ${computerLabel(machine.id)}${easyConnect ? ` · ${EASY_CONNECT_LABEL}` : ''}`,
      `Transport: ${machineTransportLabel(machine)}`,
      `Reason: ${lastError === null ? '(none recorded)' : copiedReason(lastError, filter)} [${reasonCode}]`,
      `Last reached: ${machine.lastConnectedAt ?? 'never'}`,
      `Tailscale on phone: ${tailscalePhone.kind}${tailscaleError}`,
      '',
    ].join('\n');
    // Export's line is "<time> <text><build>": only the entry's text is post-scrubbed; the timestamp and the app's
    // build/update line keep their digits and words whatever the computer is called.
    const log = scrubbedLogLines(logEntries, allMachines).map((line, index) => {
      const entry = logEntries[index];
      if (entry === undefined) return postScrub(line);
      const start = formatLogDateTime(entry.at).length + 1;
      const end = line.length - logEntryBuild(entry).length;
      return `${line.slice(0, start)}${postScrub(line.slice(start, end))}${line.slice(end)}`;
    });
    void Clipboard.setStringAsync(header + log.join('\n')).then(() => {
      setCopied(true);
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    });
  };

  // The same identity the machine form's Advanced → Host key → Reset clears.
  const resetHostKey = (): void => {
    if (hostKeyReset === 'resetting') return;
    setHostKeyReset('resetting');
    void GhostexNative.resetHostKey(machine.host, machine.port).then(
      () => setHostKeyReset('done'),
      () => setHostKeyReset('idle'),
    );
  };

  const otherReasons = CantReachCopy.tailscale.otherReasons;
  // The row for the error that actually happened is titled in the error colour.
  const currentReason = (code: string): string | undefined => (reasonCode === code ? appearance.danger : undefined);
  const otherReasonItems: readonly AccordionItem[] = [
    {
      id: 'sshRefused',
      title: otherReasons.sshRefused.title,
      titleColor: currentReason('sshRefused'),
      body: (
        <>
          <Text style={styles.reasonText}>
            {otherReasons.sshRefused.cause} {otherReasons.sshRefused.fix}
          </Text>
          <SshOsButtons current={helpOs} onSelect={setHelpOs} />
        </>
      ),
    },
    {
      id: 'authFailed',
      title: otherReasons.wrongPassword.title,
      titleColor: currentReason('authFailed'),
      body: (
        <>
          <Text style={styles.reasonText}>
            {otherReasons.wrongPassword.cause} {otherReasons.wrongPassword.fix}
          </Text>
          <View style={styles.reasonAction}>
            <SetupButton
              small
              label={otherReasons.wrongPassword.button}
              onPress={() => navigation.navigate('MachineForm', { machineId: machine.id, focus: 'password' })}
            />
          </View>
        </>
      ),
    },
    {
      id: 'hostKeyChanged',
      title: otherReasons.hostKeyChanged.title,
      titleColor: currentReason('hostKeyChanged'),
      body: (
        <>
          <Text style={styles.reasonText}>
            {otherReasons.hostKeyChanged.cause} {otherReasons.hostKeyChanged.fix}
          </Text>
          {hostKeyReset === 'done' ? (
            <Text style={[setupText.small, styles.reasonDone]}>{otherReasons.hostKeyChanged.done}</Text>
          ) : (
            <View style={styles.reasonAction}>
              <SetupButton
                small
                label={otherReasons.hostKeyChanged.button}
                busy={hostKeyReset === 'resetting'}
                onPress={resetHostKey}
              />
            </View>
          )}
        </>
      ),
    },
  ];
  const currentReasonItem = otherReasonItems.find((item) => item.id === reasonCode);

  const stepState = (step: ChecklistStep): { done: boolean; detail: string } => {
    if (step.verify === 'tailscaleOnPhone') {
      const copy = CantReachCopy.tailscale.tailscaleOnPhone;
      return {
        done: tailscalePhone.kind === 'connected',
        detail:
          tailscalePhone.kind === 'checking'
            ? copy.detailChecking
            : tailscalePhone.kind === 'connected'
              ? copy.detailOn
              : tailscalePhone.kind === 'error'
                ? copy.detailError(shownTailscaleReason)
                : copy.detailOff,
      };
    }
    return { done: false, detail: step.detail };
  };

  return (
    <SafeAreaView style={formStyles.page} edges={['bottom']}>
      <ScrollView style={edges.scroll} contentContainerStyle={[formStyles.scroll, edges.content]}>
        <View style={styles.hero}>
          <View style={styles.eyebrow}>
            <StatusDot color={appearance.danger} />
            <Text style={setupText.eyebrow}>{CantReachCopy.eyebrow}</Text>
          </View>
          <Text style={setupText.titleLg}>{CantReachCopy.title(name)}</Text>
        </View>

        <View style={formStyles.errorCallout}>
          <Text style={formStyles.errorCalloutText}>
            {lastError !== null ? `${lastError} ` : ''}
            <Text style={setupText.dim}>{lastReached}</Text>
          </Text>
        </View>

        <Text style={formStyles.sectionLabel}>{CantReachCopy.checklistLabel}</Text>
        <View style={styles.steps}>
          {steps.map((step, index) => {
            const { done, detail } = stepState(step);
            return (
              <PrecheckStep key={step.id} number={index + 1} done={done} title={step.title} detail={detail}>
                {step.action !== undefined ? (
                  <View style={styles.stepAction}>
                    <SetupButton small label={step.action.label} onPress={() => runAction(step.action!.kind)} />
                  </View>
                ) : null}
              </PrecheckStep>
            );
          })}
        </View>

        {easyConnect ? null : (
          <View style={styles.otherReasons}>
            <Text style={styles.otherTitle}>{otherReasons.title}</Text>
            <Accordion items={otherReasonItems} initiallyOpenId={currentReasonItem?.id ?? null} />
          </View>
        )}

        <Text style={[setupText.small, setupText.dim]}>
          {CantReachCopy.stillStuck}
          <Pressable accessibilityRole="button" onPress={copyDiagnostics}>
            <Text style={[setupText.small, setupText.accent]}>
              {copied ? CantReachCopy.diagnosticsCopied : CantReachCopy.copyDiagnostics}
            </Text>
          </Pressable>
        </Text>
      </ScrollView>

      <View style={formStyles.footer}>
        <SetupButton variant="primary" large busy={retrying} label={CantReachCopy.retry} onPress={() => void retry()} />
      </View>

      <SshAccessHelpSheet os={helpOs} onClose={() => setHelpOs(null)} />
    </SafeAreaView>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  hero: {
    gap: 8,
  },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  steps: {
    gap: 14,
  },
  stepAction: {
    marginTop: 8,
    flexDirection: 'row',
  },
  otherReasons: {
    gap: 10,
  },
  otherTitle: {
    color: appearance.muted,
    fontSize: 12.5,
    fontWeight: '600',
  },
  reasonText: {
    color: appearance.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  reasonAction: {
    flexDirection: 'row',
  },
  reasonDone: {
    color: appearance.connected,
  },
});
