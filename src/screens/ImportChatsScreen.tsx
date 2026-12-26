/**
 * Import from computer (the ☰ menu's row): the computer's chats in Claude Code, the Claude desktop
 * app and T3 Code, counted with Import Chats' defaults, an Import button, then the import's progress
 * and its end. The import runs on the computer (src/importChats/client.ts), so leaving this screen
 * does not stop it; opening the screen again while it runs shows its progress.
 *
 * CDXC:ChatImport 2026-12-04 DECISION: the user picked "phone screen" (Q6016) on the phone import page,
 * drawn as four states: Ready, Importing, Done, and "Update Ghostex on <computer>" for a computer whose
 * Ghostex has no Import Chats.
 *
 * CDXC:DesignSystem 2026-12-05 DECISION: the user's notice card look (an icon beside a title, a body and a
 * main button; src/components/common/NoticeCard.tsx) is every notice here: nothing new, Read chats from
 * outside Ghostex off (its button turns it on there, as Accounts' switch does), the older Ghostex card
 * (machines/UpdateComputerCard.tsx) and a read that failed.
 *
 * CDXC:ChatImport 2026-12-05 DECISION: user: "hide the fact that it's read only from the user", so the end
 * of an import no longer counts read-only chats; they continue like any chat (the computer hands them over
 * when you send).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AGENT_ICONS } from '../assets/agentIcons.generated';
import { agentAccent } from '../chat/native/composer/agentColors';
import { NoticeCard } from '../components/common/NoticeCard';
import { SetupButton } from '../components/onboarding/SetupPrimitives';
import { CircleCheckGlyph } from '../components/sessions/icons';
import { ImportChatsCopy } from '../copy';
import {
  ImportTooOldError,
  readImportProgress,
  scanImportableChats,
  startChatImport,
  turnOnOutsideChats,
  type ImportProgress,
  type ImportScan,
} from '../importChats/client';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import { UpdateComputerCard } from '../machines/UpdateComputerCard';
import type { RootStackParamList } from '../navigation/types';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import { GhostexUiScale } from '../theme/palette';

type Props = NativeStackScreenProps<RootStackParamList, 'ImportChats'>;

const POLL_MS = 700;
/** Progress reads that keep failing this long end the wait with an error card. */
const STALL_MS = 90_000;
/**
 * How long an idle answer is not taken as "the import is gone": over SSH the first reads can come before
 * `ghostex import-chats run` has started the job there.
 */
const START_GRACE_MS = 15_000;

type Stage =
  | { kind: 'looking' }
  | { kind: 'ready'; scan: ImportScan }
  | { kind: 'importing'; jobId: number; sinceJobId: number; total: number; progress: ImportProgress | null }
  | { kind: 'done'; progress: ImportProgress }
  | { kind: 'stopped'; progress: ImportProgress }
  | { kind: 'tooOld' }
  | { kind: 'error'; title: string; message: string };

/**
 * Whether `progress` is this import's: its job or a later one, or, when the computer's Ghostex restarted
 * (its job count starts over), a job below the one it had before. Never the job from before this import.
 */
const isOurs = (progress: ImportProgress, jobId: number, sinceJobId: number): boolean =>
  progress.jobId >= jobId || progress.jobId < sinceJobId;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export default function ImportChatsScreen({ navigation, route }: Props) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { machineId } = route.params;
  const machine = useMachinesStore((state) => state.machines.find((record) => record.id === machineId) ?? null);
  const computer = machine === null ? machineId : machineDisplayLabel(machine);
  // The computer as it is now. The store replaces its record on every connection check, so the reads
  // below look it up by id instead of following the record (which would rescan every half minute).
  const currentMachine = useCallback(
    () => useMachinesStore.getState().machines.find((record) => record.id === machineId) ?? null,
    [machineId],
  );
  const [stage, setStage] = useState<Stage>({ kind: 'looking' });
  const [starting, setStarting] = useState(false);
  const [turningOn, setTurningOn] = useState(false);
  const [turnOnError, setTurnOnError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const fail = useCallback((error: unknown, title: string = ImportChatsCopy.errorTitle) => {
    if (!mounted.current) return;
    setStage(
      error instanceof ImportTooOldError ? { kind: 'tooOld' } : { kind: 'error', title, message: messageOf(error) },
    );
  }, []);

  const look = useCallback(async () => {
    const machine = currentMachine();
    if (machine === null) {
      setStage({ kind: 'error', title: ImportChatsCopy.errorTitle, message: ImportChatsCopy.noComputer });
      return;
    }
    setStage({ kind: 'looking' });
    try {
      const scan = await scanImportableChats(machine);
      if (!mounted.current) return;
      // An import already running there (started here earlier, or on the computer): follow it.
      setStage(
        scan.progress.state === 'running'
          ? {
              kind: 'importing',
              jobId: scan.progress.jobId,
              sinceJobId: scan.progress.jobId - 1,
              total: scan.progress.total,
              progress: scan.progress,
            }
          : { kind: 'ready', scan },
      );
    } catch (error) {
      fail(error);
    }
  }, [currentMachine, fail]);

  useEffect(() => {
    void look();
  }, [look]);

  /** Where a finished import's progress leads: its end, or a rescan when the computer lost it. */
  const settle = useCallback(
    (progress: ImportProgress) => {
      if (progress.state === 'done') setStage({ kind: 'done', progress });
      else if (progress.state === 'failed') setStage({ kind: 'stopped', progress });
      // Idle: the computer's Ghostex restarted and the import is gone; show what is left to import.
      else void look();
    },
    [look],
  );

  // Follows the running import until it ends: one read at a time, the next one after it answers.
  const importingJob = stage.kind === 'importing' ? stage.jobId : null;
  const importingSince = stage.kind === 'importing' ? stage.sinceJobId : 0;
  const importingTotal = stage.kind === 'importing' ? stage.total : 0;
  useEffect(() => {
    if (importingJob === null) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const since = Date.now();
    let lastAnswer = since;
    const poll = async () => {
      const machine = currentMachine();
      if (machine === null) return;
      try {
        const progress = await readImportProgress(machine);
        if (stopped || !mounted.current) return;
        lastAnswer = Date.now();
        // No import at all there once the start has had time to begin: it was lost to a restart.
        const gone = progress.state === 'idle' && Date.now() - since > START_GRACE_MS;
        if (gone || isOurs(progress, importingJob, importingSince)) {
          if (progress.state === 'running') {
            setStage({
              kind: 'importing',
              jobId: progress.jobId,
              sinceJobId: importingSince,
              total: importingTotal,
              progress,
            });
          } else {
            settle(progress);
            return;
          }
        }
      } catch (error) {
        if (stopped || !mounted.current) return;
        if (Date.now() - lastAnswer > STALL_MS) {
          fail(error, ImportChatsCopy.startErrorTitle);
          return;
        }
      }
      if (!stopped) timer = setTimeout(() => void poll(), POLL_MS);
    };
    timer = setTimeout(() => void poll(), POLL_MS);
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [importingJob, importingSince, importingTotal, currentMachine, settle, fail]);

  const start = async (scan: ImportScan) => {
    const machine = currentMachine();
    if (machine === null) return;
    setStarting(true);
    try {
      const started = await startChatImport(machine, scan);
      if (!mounted.current) return;
      setStage({
        kind: 'importing',
        jobId: started.jobId,
        sinceJobId: started.sinceJobId,
        total: started.total,
        progress: null,
      });
      void started.failure.then(async (error) => {
        // Over SSH `ghostex import-chats run` also ends with an error when some chats could not be
        // imported, or when the connection dropped while the import keeps going there. Its end shows
        // the first; a running import (or no answer yet) is left to the progress reads above.
        const progress = await readImportProgress(machine).catch(() => null);
        if (!mounted.current) return;
        if (progress === null || progress.state === 'running') return;
        if (isOurs(progress, started.jobId, started.sinceJobId)) settle(progress);
        else fail(error, ImportChatsCopy.startErrorTitle);
      });
    } catch (error) {
      fail(error, ImportChatsCopy.startErrorTitle);
    } finally {
      if (mounted.current) setStarting(false);
    }
  };

  const turnOn = async () => {
    const machine = currentMachine();
    if (machine === null) return;
    setTurningOn(true);
    setTurnOnError(null);
    const error = await turnOnOutsideChats(machine).catch((caught: unknown) => messageOf(caught));
    if (!mounted.current) return;
    setTurningOn(false);
    if (error === null) {
      void look();
    } else {
      setTurnOnError(ImportChatsCopy.turnOnFailed(error));
    }
  };

  const body = (() => {
    switch (stage.kind) {
      case 'looking':
        return (
          <View style={styles.center}>
            <Text style={styles.sub}>{ImportChatsCopy.looking}</Text>
          </View>
        );
      case 'ready': {
        const { scan } = stage;
        if (!scan.allowed) {
          // Over SSH the phone can't reach the computer's settings, so the card says where to turn it on.
          return (
            <View style={styles.center}>
              {scan.linked ? (
                <NoticeCard
                  title={ImportChatsCopy.offTitle}
                  detail={turnOnError ?? ImportChatsCopy.off}
                  action={{ label: ImportChatsCopy.turnOn, busy: turningOn, onPress: () => void turnOn() }}
                />
              ) : (
                <NoticeCard
                  title={ImportChatsCopy.offTitle}
                  detail={ImportChatsCopy.offThere(computer)}
                  action={{ label: ImportChatsCopy.tryAgain, onPress: () => void look() }}
                />
              )}
            </View>
          );
        }
        const sources = scan.sources.filter((source) => source.detected);
        return (
          <>
            <Text style={styles.sub}>{ImportChatsCopy.chatsOn(computer)}</Text>
            {sources.length > 0 ? (
              <View style={styles.card}>
                {sources.map((source, index) => (
                  <View key={source.id} style={[styles.source, index > 0 ? styles.sourceLine : null]}>
                    <SourceLogo id={source.id} appearance={appearance} />
                    <Text style={styles.sourceName} numberOfLines={1}>
                      {source.name}
                    </Text>
                    <Text style={styles.count}>{ImportChatsCopy.chats(source.new)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {scan.chats > 0 ? (
              <>
                <Text style={styles.sub}>{ImportChatsCopy.defaults}</Text>
                <SetupButton
                  variant="primary"
                  label={ImportChatsCopy.importButton(scan.chats)}
                  busy={starting}
                  onPress={() => void start(scan)}
                />
              </>
            ) : (
              <NoticeCard
                icon="circle-check"
                title={ImportChatsCopy.nothingNewTitle}
                detail={ImportChatsCopy.nothingNew}
                action={{ label: ImportChatsCopy.showSessions, onPress: () => navigation.goBack() }}
              />
            )}
            <Text style={styles.sub}>{ImportChatsCopy.cloudNote}</Text>
          </>
        );
      }
      case 'importing': {
        const done = stage.progress?.done ?? 0;
        // Until the first progress read, the import's own count.
        const total = stage.progress?.total ?? stage.total;
        return (
          <View style={styles.center}>
            <Text style={styles.big}>{ImportChatsCopy.importing(done, total)}</Text>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${total > 0 ? Math.round((done / total) * 100) : 0}%` }]} />
            </View>
            <Text style={styles.sub}>{ImportChatsCopy.keepsGoing(computer)}</Text>
          </View>
        );
      }
      case 'done': {
        const { progress } = stage;
        const extra = progress.failed > 0 ? [ImportChatsCopy.failed(progress.failed)] : [];
        return (
          <View style={styles.center}>
            <View style={styles.bigRow}>
              <CircleCheckGlyph size={18} color={appearance.foreground} />
              <Text style={styles.big}>{ImportChatsCopy.done(progress.imported)}</Text>
            </View>
            {extra.length > 0 ? <Text style={styles.sub}>{extra.join(' · ')}</Text> : null}
            <Text style={styles.sub}>{ImportChatsCopy.doneBody}</Text>
            <SetupButton label={ImportChatsCopy.showSessions} onPress={() => navigation.goBack()} />
          </View>
        );
      }
      case 'stopped':
        return (
          <View style={styles.center}>
            <NoticeCard
              tone="error"
              title={ImportChatsCopy.stoppedTitle}
              detail={ImportChatsCopy.stoppedBody(stage.progress.imported)}
              action={{ label: ImportChatsCopy.tryAgain, onPress: () => void look() }}
            />
          </View>
        );
      case 'tooOld':
        return (
          <View style={styles.center}>
            <UpdateComputerCard
              machineId={machineId}
              title={ImportChatsCopy.tooOldTitle(computer)}
              detail={ImportChatsCopy.tooOldBody}
            />
          </View>
        );
      case 'error':
        return (
          <View style={styles.center}>
            <NoticeCard
              tone="error"
              title={stage.title}
              detail={stage.message}
              action={{ label: ImportChatsCopy.tryAgain, onPress: () => void look() }}
            />
          </View>
        );
    }
  })();

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>{body}</ScrollView>
    </SafeAreaView>
  );
}

/** The app's logo at the row's size: Claude's mark in its colour, T3 Code's letters on an outlined tile, Codex's mark for the ChatGPT and Codex apps. */
function SourceLogo({ id, appearance }: { id: string; appearance: Appearance }) {
  if (id === 't3Code') {
    return (
      <View style={[logoStyles.tile, { borderColor: appearance.border }]}>
        <Svg width={12} height={12} viewBox="0 0 128 128">
          <Path d={T3_CODE_PATH} fill={appearance.foreground} />
        </Svg>
      </View>
    );
  }
  // The ChatGPT and Codex apps' chats are Codex chats (gxserver's `codex` source).
  const agent = id === 'codex' ? 'codex' : 'claude';
  const Claude = AGENT_ICONS[agent];
  return Claude === undefined ? (
    <View style={logoStyles.tile} />
  ) : (
    <Claude
      size={18}
      color={agent === 'codex' ? appearance.foreground : agentAccent('claude', appearance.light)}
    />
  );
}

/** apps/desktop/assets/modals/import-chats/t3-code.svg in the Ghostex repo. */
const T3_CODE_PATH =
  'M33.4509 93V47.56H15.5309V37H64.3309V47.56H46.4109V93H33.4509ZM86.7253 93.96C82.832 93.96 78.9653 93.4533 75.1253 92.44C71.2853 91.3733 68.032 89.88 65.3653 87.96L70.4053 78.04C72.5386 79.5867 75.0186 80.8133 77.8453 81.72C80.672 82.6267 83.5253 83.08 86.4053 83.08C89.6586 83.08 92.2186 82.44 94.0853 81.16C95.952 79.88 96.8853 78.12 96.8853 75.88C96.8853 73.7467 96.0586 72.0667 94.4053 70.84C92.752 69.6133 90.0853 69 86.4053 69H80.4853V60.44L96.0853 42.76L97.5253 47.4H68.1653V37H107.365V45.4L91.8453 63.08L85.2853 59.32H89.0453C95.9253 59.32 101.125 60.8667 104.645 63.96C108.165 67.0533 109.925 71.0267 109.925 75.88C109.925 79.0267 109.099 81.9867 107.445 84.76C105.792 87.48 103.259 89.6933 99.8453 91.4C96.432 93.1067 92.0586 93.96 86.7253 93.96Z';

const logoStyles = StyleSheet.create({
  tile: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: appearance.page },
    content: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24, gap: 12 },
    center: { flex: 1, justifyContent: 'center', gap: 12 },
    sub: { fontSize: 13, lineHeight: 18, color: appearance.muted },
    card: {
      borderRadius: GhostexUiScale.chat,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'transparent',
      backgroundColor: appearance.panel,
    },
    source: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 12 },
    sourceLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: appearance.border },
    sourceName: { flex: 1, minWidth: 0, fontSize: 15, color: appearance.foreground },
    count: { fontSize: 14, color: appearance.muted },
    big: { flexShrink: 1, fontSize: 17, fontWeight: '600', color: appearance.foreground },
    bigRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    track: { height: 4, borderRadius: 2, backgroundColor: appearance.neutralFill, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 2, backgroundColor: appearance.foreground, opacity: 0.62 },
  });
