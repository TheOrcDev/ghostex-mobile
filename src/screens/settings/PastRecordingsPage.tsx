/**
 * Settings › Dictation › Past recordings: the dictations kept on the computer picked at the top, newest first and
 * grouped by day. A row is quiet: a round play button, when it was and how long, the words, and Copy and Transcribe
 * again as small icons; Transcribe is spelled out only where there are no words yet. As on the computer, words
 * transcribed here are copied too.
 *
 * CDXC:VoiceMode 2026-12-24 SEE-ALSO: the user's decision on this list is in
 * apps/desktop/src/app/window/settings_modal/tabs/voice_agent_history.rs (Ghostex repo).
 */

import { useFocusEffect } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedText } from '../../broadcast/wasmMask';
import { PastRecordingsCopy as Copy } from '../../copy/pastRecordings';
import { Glyph } from '../../chat/native/cards/icons';
import type { MachineRecord } from '../../machines/store';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { GhostexRadii } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import type { ServerDictation } from '../../voice/dictation';
import {
  hasFailed,
  readPastRecordings,
  readRecordingAudio,
  transcribeRecording,
  type PastRecordings,
  type RecordingsFailure,
} from '../../voice/pastRecordings';
import { RecordingPlayer } from '../../voice/RecordingPlayer';
import { openAddComputer } from './openAddComputer';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  NoticeCard,
  RowWithCard,
  SectionHeader,
  SettingsScreenLayout,
  useRowFrame,
  useSettingsStyles,
  type RowCardSpec,
} from './SettingsControls';
import { computerName } from './voiceComputer';

/** Rows read at first; Show more adds this many again. */
const PAGE = 40;
const COPIED_MS = 1_800;

type Sound = { id: string; audio: { mime: string; base64: string } | null };

export default function PastRecordingsPage() {
  const { machine } = useSettingsComputer();
  if (machine === null) {
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title={Copy.noComputerTitle}
          detail={Copy.noComputer}
          action={{ label: Copy.addComputer, onPress: openAddComputer }}
        />
      </SettingsScreenLayout>
    );
  }
  return <Recordings key={machine.id} machine={machine} />;
}

function Recordings({ machine }: { machine: MachineRecord }) {
  const appearance = useAppearance();
  const [list, setList] = useState<PastRecordings | null>(null);
  const [failure, setFailure] = useState<RecordingsFailure | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [sound, setSound] = useState<Sound | null>(null);
  const [transcribing, setTranscribing] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [cards, setCards] = useState<Readonly<Record<string, RowCardSpec>>>({});
  const latestRead = useRef(0);

  const load = useCallback(async () => {
    const read = ++latestRead.current;
    const answer = await readPastRecordings(machine, limit);
    if (read !== latestRead.current) return;
    if (hasFailed(answer)) setFailure(answer);
    else {
      setFailure(null);
      setList(answer);
    }
    // The connection's fields only: a new record object for the same computer reads nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id, limit]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  // Leaving the page stops the sound.
  useFocusEffect(useCallback(() => () => setSound(null), []));

  useEffect(() => {
    if (copied === null) return undefined;
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const setCard = (id: string, card: RowCardSpec | null) =>
    setCards(({ [id]: _, ...others }) => (card === null ? others : { ...others, [id]: card }));

  const copy = (id: string, text: string) => {
    void Clipboard.setStringAsync(text).then(() => setCopied(id));
  };

  const play = async (id: string) => {
    if (sound?.id === id) {
      setSound(null);
      return;
    }
    setCard(id, null);
    setSound({ id, audio: null });
    const audio = await readRecordingAudio(machine, id);
    if (audio === null) playFailed(id);
    // Stopped, or another one started, while it was on its way: nothing plays.
    else setSound((now) => (now?.id === id ? { id, audio } : now));
  };
  const playFailed = (id: string) => {
    setSound((now) => (now?.id === id ? null : now));
    setCard(id, { tone: 'error', title: Copy.playFailedTitle, detail: Copy.playFailed });
  };

  const transcribe = async (id: string) => {
    setCard(id, null);
    setTranscribing((now) => new Set(now).add(id));
    const answer = await transcribeRecording(machine, id);
    setTranscribing((now) => new Set([...now].filter((entry) => entry !== id)));
    if (hasFailed(answer)) {
      setCard(id, { tone: 'error', title: Copy.failedTitle, detail: answer.message ?? Copy.failed });
      return;
    }
    setList((now) => now && { ...now, dictations: now.dictations.map((entry) => (entry.id === id ? answer : entry)) });
    const text = answer.text?.trim() ?? '';
    if (answer.status === 'transcribed' && text.length > 0) copy(id, text);
  };

  if (list === null) {
    return (
      <SettingsScreenLayout>
        {failure === null ? (
          <View style={pageStyles.loading}>
            <ActivityIndicator color={appearance.muted} />
            <Caption>{Copy.loading}</Caption>
          </View>
        ) : (
          <NoticeCard
            icon="microphone"
            title={failure.outdated ? Copy.outdatedTitle : Copy.unreadTitle}
            detail={failure.outdated ? Copy.outdated : Copy.unread}
            action={{ label: Copy.tryAgain, onPress: () => void load() }}
          />
        )}
      </SettingsScreenLayout>
    );
  }

  return (
    <SettingsScreenLayout intro={Copy.intro}>
      {failure !== null ? (
        <NoticeCard
          icon="microphone"
          title={Copy.unreadTitle}
          detail={Copy.unread}
          action={{ label: Copy.tryAgain, onPress: () => void load() }}
        />
      ) : null}
      {list.dictations.length === 0 ? (
        <SettingsSection name="settings:pastRecordings:list">
          <SectionHeader title={computerName(machine)} />
          <Caption>{Copy.none}</Caption>
        </SettingsSection>
      ) : (
        byDay(list.dictations).map(({ day, dictations }) => (
          <SettingsSection key={day} name="settings:pastRecordings:list">
            <SectionHeader title={day} />
            {dictations.map((dictation) => (
              <RecordingRow
                key={dictation.id}
                dictation={dictation}
                playing={sound?.id === dictation.id ? (sound.audio === null ? 'loading' : 'playing') : null}
                transcribing={transcribing.has(dictation.id) || dictation.status === 'transcribing'}
                copied={copied === dictation.id}
                card={cards[dictation.id] ?? null}
                onPlay={() => void play(dictation.id)}
                onCopy={(text) => copy(dictation.id, text)}
                onTranscribe={() => void transcribe(dictation.id)}
              />
            ))}
          </SettingsSection>
        ))
      )}
      {list.dictations.length >= limit && list.count > limit ? (
        <SmallButton label={Copy.showMore} onPress={() => setLimit(limit + PAGE)} />
      ) : null}
      {sound?.audio ? (
        <RecordingPlayer
          key={sound.id}
          mime={sound.audio.mime}
          base64={sound.audio.base64}
          onEnd={(played) => (played ? setSound(null) : playFailed(sound.id))}
        />
      ) : null}
    </SettingsScreenLayout>
  );
}

function RecordingRow({
  dictation,
  playing,
  transcribing,
  copied,
  card,
  onPlay,
  onCopy,
  onTranscribe,
}: {
  dictation: ServerDictation;
  playing: 'loading' | 'playing' | null;
  transcribing: boolean;
  copied: boolean;
  card: RowCardSpec | null;
  onPlay: () => void;
  onCopy: (text: string) => void;
  onTranscribe: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [open, setOpen] = useState(false);
  const text = dictation.text?.trim() ?? '';
  const shown = useWasmMaskedText(text, { chat: true });
  // Only a computer that looked at its disk says so; an older one leaves the buttons.
  const audioGone = dictation.audioKept === false;
  const failed: RowCardSpec | null =
    dictation.status === 'failed' && !transcribing && !audioGone
      ? { tone: 'error', title: Copy.failedTitle, detail: dictation.error?.message ?? Copy.failed }
      : null;
  const state = transcribing
    ? Copy.transcribing
    : text.length > 0
      ? null
      : audioGone
        ? Copy.audioGone
        : dictation.status === 'dismissed'
          ? Copy.dismissed
          : dictation.status === 'transcribed'
            ? Copy.noWords
            : dictation.status === 'failed'
              ? null
              : Copy.notYet;

  const playLabel = playing === 'loading' ? Copy.loadingAudio : playing === 'playing' ? Copy.stop : Copy.play;

  return (
    <RowWithCard card={card ?? failed}>
      <RecordingCard>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playLabel}
            accessibilityState={{ disabled: audioGone, busy: playing === 'loading' }}
            disabled={audioGone}
            hitSlop={6}
            onPress={onPlay}
            style={({ pressed }) => [styles.play, pressed && styles.pressed, audioGone && styles.off]}
          >
            {playing === 'loading' ? (
              <ActivityIndicator size="small" color={appearance.foreground} />
            ) : (
              <Glyph
                name={playing === 'playing' ? 'player-stop' : 'player-play'}
                size={17}
                color={appearance.foreground}
              />
            )}
          </Pressable>
          <View style={styles.body}>
            <View style={styles.head}>
              <Text style={styles.when} numberOfLines={1}>
                {`${clock(dictation.createdAt)} · ${length(dictation.durationMs)}`}
              </Text>
              {text.length > 0 ? (
                <IconButton
                  label={copied ? Copy.copied : Copy.copy}
                  glyph={copied ? 'check' : 'copy'}
                  onPress={() => onCopy(text)}
                />
              ) : null}
              {audioGone || transcribing || text.length === 0 ? null : (
                <IconButton label={Copy.transcribeAgain} glyph="refresh" onPress={onTranscribe} />
              )}
            </View>
            {state !== null ? <Text style={styles.state}>{state}</Text> : null}
            {state === null && text.length > 0 ? (
              <Text style={styles.text} numberOfLines={open ? undefined : 4} onPress={() => setOpen(!open)}>
                {shown}
              </Text>
            ) : null}
            {audioGone || transcribing || text.length > 0 ? null : (
              <View style={styles.transcribe}>
                <SmallButton label={Copy.transcribe} onPress={onTranscribe} />
              </View>
            )}
          </View>
        </View>
      </RecordingCard>
    </RowWithCard>
  );
}

/** The row's own card, or bare inside the frame an error card gives it. */
function RecordingCard({ children }: { children: ReactNode }) {
  const styles = useSettingsStyles();
  const { framed } = useRowFrame();
  return <View style={framed ? [styles.card, styles.framed, styles.cardFramed] : styles.card}>{children}</View>;
}

/** A row's quiet action: a small muted icon, its name for a screen reader. */
function IconButton({
  label,
  glyph,
  onPress,
}: {
  label: string;
  glyph: 'copy' | 'check' | 'refresh';
  onPress: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, pressed && styles.iconPressed]}
    >
      <Glyph name={glyph} size={16} color={appearance.muted} />
    </Pressable>
  );
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

/** The dictations under their day, in the list's order. */
function byDay(dictations: readonly ServerDictation[]): { day: string; dictations: ServerDictation[] }[] {
  const days: { day: string; dictations: ServerDictation[] }[] = [];
  for (const dictation of dictations) {
    const day = dayName(new Date(dictation.createdAt));
    const last = days.at(-1);
    if (last?.day === day) last.dictations.push(dictation);
    else days.push({ day, dictations: [dictation] });
  }
  return days;
}

function dayName(date: Date): string {
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return Copy.today;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return Copy.yesterday;
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

function clock(createdAt: number): string {
  return new Date(createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** "0:34", "12:05". */
function length(durationMs: number): string {
  const seconds = Math.max(0, Math.round(durationMs / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const pageStyles = StyleSheet.create({
  loading: { alignItems: 'center', gap: 10, paddingVertical: 32 },
});

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    play: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    off: { opacity: 0.4 },
    body: { flex: 1, minWidth: 0, gap: 4 },
    // The icons' height whether they show or not, so every row starts alike.
    head: { flexDirection: 'row', alignItems: 'center', minHeight: 28, gap: 2 },
    icon: { width: 36, height: 28, borderRadius: GhostexRadii.row, alignItems: 'center', justifyContent: 'center' },
    iconPressed: { backgroundColor: appearance.neutralFill },
    transcribe: { alignItems: 'flex-start', paddingTop: 4 },
    when: { flex: 1, color: appearance.muted, fontSize: 13 },
    state: { color: appearance.muted, fontSize: 15 },
    text: { color: appearance.foreground, fontSize: 15, lineHeight: 21 },
    button: {
      minHeight: 38,
      paddingHorizontal: 14,
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonText: { color: appearance.foreground, fontSize: 14, fontWeight: '500' },
    pressed: { opacity: 0.7 },
  });
