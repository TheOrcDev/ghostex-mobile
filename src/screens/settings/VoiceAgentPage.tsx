/**
 * Settings › Voice Agent on the Computer list: the voice agent of the computer picked at the top, the desktop's
 * Settings › Voice Agent. Its provider and API key (`VoiceKeyBlock.tsx`), its call mode, the language and turn words of
 * calls, and what it reads aloud. All of it lives on that computer (`voice/conversation.ts`, `voice/voiceAgentSaves.ts`).
 *
 * CDXC:VoiceMode 2026-12-24 DECISION: User (phone Settings page 2), of "Two pages, Dictation and Voice Agent, as on the computer. Each has fewer rows and no paragraphs about the other.": Settings › Voice is split in two; Dictate is DictationPage.tsx. What this phone does itself has the same two names on the This phone list (PhoneDictationPage.tsx, PhoneVoiceAgentPage.tsx), because a page never mixes this phone and a computer (Q2450 in pages.ts). It replaces the one Voice page of 2026-11-05 (Q1275: "Settings › Voice, with a computer picker at the top"); the picker at the top stays. "One row, "What it reads aloud", that opens the six" replaces the Read-out section.
 */


import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import ActionSheet from '../../components/common/ActionSheet';
import { PlusGlyph, XGlyph } from '../../components/sessions/icons';
import { useInventoryStore } from '../../inventory/store';
import { type MachineRecord } from '../../machines/store';
import { lockSettingsComputer, useSettingsComputer } from '../../settings/settingsComputer';
import { useAppearance } from '../../theme/useAppearance';
import {
  readComputerCallMode,
  saveComputerCallMode,
  saveComputerVoiceAgent,
  callModeSwitchesLive,
  sameTurnWord,
  turnWordsPhrase,
  voiceAgentCallLanguage,
  voiceAgentDefaultTurnWords,
  voiceAgentTurnWords,
  voiceCallModeNote,
  waitForReplyText,
  TURN_WORD_MAX_LENGTH,
  TURN_WORDS_MAX,
  VOICE_AGENT_DEVICE_LANGUAGE,
  VOICE_CALL_MODES,
  VOICE_READ_OUT_KINDS,
  VOICE_READ_OUT_NOTE,
  voiceReadOutLevelDetail,
  voiceReadOutLevelLabel,
  type VoiceAgentLanguage,
  type VoiceAgentReadOut,
  type VoiceAgentSettingsChange,
  type VoiceCallMode,
  type VoiceReadOutKind,
} from '../../voice/conversation';
import { voiceAgentOnIn } from '../../voice/featureSwitch';
import {
  closeVoiceAgentNotice,
  startVoiceAgentRead,
  startVoiceAgentSave,
  voiceAgentOperation,
  voiceAgentReadOutWrites,
  voiceAgentUnclearChange,
  voiceAgentUnsettledWrite,
  type ReadOutWrites,
  type UnclearChange,
  type VoiceAgentRead,
  type VoiceAgentReadOutcome,
  type VoiceAgentSaveOutcome,
} from '../../voice/voiceAgentSaves';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  type RowCards,
  type RowCardSpec,
  RowWithCard,
  SectionHeader,
  SettingsGroup,
  SettingsScreenLayout,
  ToggleRow,
  useRowStyle,
  useSettingsStyles,
} from './SettingsControls';
import { SettingsSearchAnchor, useSettingsSearchFocus } from './search/SettingsSearchAnchor';
import { NoComputerCard } from './NoComputerCard';
import { computerName } from './voiceComputer';
import { VoiceKeyBlock } from './VoiceKeyBlock';
import { isDemoMachine } from '../../demo/identity';
import { DemoCopy } from '../../demo/copy';

export default function VoiceAgentPage() {
  const { machine } = useSettingsComputer(true);
  /**
   * CDXC:VoiceMode 2026-11-26 DECISION: User: while a save or a read of the voice agent settings is in flight for the shown computer, the computer picker is locked too, so nobody can switch away and back during an operation. The lock ends as soon as the operation ends: a success, a refusal once the read after it answered, that read failing for good, or the request running out of time. After a failed or timed-out read, switching to another computer works again at once, and on the page itself only Try again works.
   * WHY: switching away and back while a save was in flight started a second operation on that computer, so the page could show and then edit the language the save was replacing.
   */
  const [voiceAgentBusy, setVoiceAgentBusy] = useState(false);
  useEffect(() => {
    lockSettingsComputer(voiceAgentBusy);
    return () => lockSettingsComputer(false);
  }, [voiceAgentBusy]);

  if (machine === null) {
    return (
      <SettingsScreenLayout>
        <NoComputerCard detail="The voice agent runs on your computer. Add one to set it up." />
      </SettingsScreenLayout>
    );
  }
  return (
    <SettingsScreenLayout>
      {isDemoMachine(machine) ? (
        <Caption>{DemoCopy.voiceNote}</Caption>
      ) : (
        <CallModeSection machine={machine} onBusyChange={setVoiceAgentBusy} />
      )}
    </SettingsScreenLayout>
  );
}

/**
 * What the voice agent section is doing with its computer: reading its settings, showing why a read failed, saving
 * one change, showing that a save's outcome is unclear (`saveUnclear`: no answer within the deadline, or an answer
 * that is not the computer's refusal), waiting for such a save to end before reading again (`awaitingSave`), or
 * nothing (`idle`, the only phase in which a control works). Whether the computer has a read or save in flight is
 * voice/voiceAgentSaves.ts's to say (`voiceAgentOperation`); while it has one, the section shows that one.
 */
type CallModePhase = 'reading' | 'readFailed' | 'saving' | 'saveUnclear' | 'awaitingSave' | 'idle';

/** The voice agent control a save changed: its row holds the card when the computer refuses the change. */
type ChangedControl = 'mode' | 'wait' | 'language' | 'turnWords' | `readOut:${VoiceReadOutKind}`;

/**
 * The unclear change's notice below its first line, once the computer has been read again, built from that read
 * (`savedNow`): for the save's target language and the language calls speak now, the list read now (`Saved now`) and
 * the list read before the save (`Last read`), each the words in effect, named "default words" when they are the
 * defaults; then how to fix them, and how to show the turn words' editor when that read hides it. `shown` is the read
 * the controls below show (`null` while they show none). Only while it is `savedNow` are the lists current and the
 * notice says how to fix them; otherwise (the page was opened again, or a save was confirmed, and the computer is
 * being read again or that read failed) the lists are labelled as read before the last change, and with `tryAgain`
 * (only Try again works) the notice says to use it first. It says nothing about where the change landed.
 */
function unclearChangeDetail(change: UnclearChange, shown: VoiceAgentRead | null, tryAgain: boolean): string | undefined {
  const now = change.savedNow;
  const read = now?.agentLanguage ?? null;
  if (now === null || read === null) return undefined;
  const callLanguage = voiceAgentCallLanguage(read);
  const label = (code: string): string =>
    (read.languages.find((entry) => entry.code === code) ?? change.lastRead.languages.find((entry) => entry.code === code))
      ?.label ?? code;
  const words = (settings: VoiceAgentLanguage, code: string): string => {
    const list = voiceAgentTurnWords(settings, code);
    const defaults = voiceAgentDefaultTurnWords(settings, code);
    const atDefaults = list.length === defaults.length && list.every((word, index) => word === defaults[index]);
    return `${turnWordsPhrase(list)}${atDefaults ? ' (default words)' : ''}`;
  };
  const languages = change.target === callLanguage ? [callLanguage] : [change.target, callLanguage];
  if (shown !== now) {
    // The controls below do not show this read: until the computer has been read again nothing here is current.
    return [
      ...languages.map(
        (code) =>
          `${label(code)}\nRead before your last change: ${words(read, code)}\nLast read: ${words(change.lastRead, code)}`,
      ),
      ...(tryAgain
        ? ['Tap Try again below first. Once the settings have been read again, this notice says how to fix the turn words.']
        : []),
    ].join('\n\n');
  }
  const regular = VOICE_CALL_MODES.find((choice) => choice.mode === 'regular')?.label ?? 'Regular';
  const steps = [
    ...(now.mode !== 'regular' ? [`choose ${regular}`] : []),
    ...(now.waitForReply !== true ? ['turn on "Answer when I say …"'] : []),
  ];
  return [
    ...languages.map(
      (code) =>
        `${label(code)}${code === callLanguage ? ' (calls speak it now)' : ''}\nSaved now: ${words(read, code)}\nLast read: ${words(change.lastRead, code)}`,
    ),
    `For ${label(callLanguage)}, edit the turn words below. For another language, set Language to it for a moment, enter the words or tap Reset to default, then set Language back.`,
    ...(steps.length > 0
      ? [
          `The turn words show only for ${regular} calls with "Answer when I say …" on: ${steps.join(' and ')} to see them. You can change ${steps.length > 1 ? 'them' : 'it'} back afterwards.`,
        ]
      : []),
  ].join('\n\n');
}

/** The voice agent on the picked computer: its key, how calls work, and what it reads aloud. */
function CallModeSection({
  machine,
  onBusyChange,
}: {
  machine: MachineRecord;
  /** Whether a read or a save is in flight (the page locks the computer picker meanwhile). */
  onBusyChange: (busy: boolean) => void;
}) {
  const styles = useSettingsStyles();
  // The computer's voice agent switch (Settings > Extensions there); its call mode means nothing while it is off.
  const switchedOn = useInventoryStore((state) => voiceAgentOnIn(state.inventoriesByMachineId[machine.id]?.summary));
  const [mode, setMode] = useState<VoiceCallMode | null>(null);
  const [waitForReply, setWaitForReply] = useState<boolean | null>(null);
  // `null`: a computer too old to have a language setting and turn words per language (the rows stay hidden).
  const [agentLanguage, setAgentLanguage] = useState<VoiceAgentLanguage | null>(null);
  // The read the controls show, until they are cleared for another read or show a value the computer confirmed; the
  // notice presents its lists as current only while they come from this read (see `unclearChangeDetail`).
  const [shownRead, setShownRead] = useState<VoiceAgentRead | null>(null);
  const [languageOpen, setLanguageOpen] = useState(false);
  // `null`: a computer without read-out settings (the Read-out rows stay hidden).
  const [readOut, setReadOut] = useState<VoiceAgentReadOut | null>(null);
  // The read-out row whose sheet is open.
  const [readOutOpen, setReadOutOpen] = useState<VoiceReadOutKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The control the last save changed, so a refusal shows in its row.
  const [lastChange, setLastChange] = useState<ChangedControl>('mode');
  const [shownPhase, setPhase] = useState<CallModePhase>('reading');
  // The turn word typed but not added yet, per computer id. It is kept here rather than in the turn words' editor,
  // which is hidden while the settings are read again, so the word outlasts the lock, a refusal and the read after it;
  // only adding it or clearing the field empties it.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // This computer's unclear change, read from voice/voiceAgentSaves.ts while drawing, so another computer never shows
  // it; closing it draws the page again through `redraw`.
  const unclear = voiceAgentUnclearChange(machine.id);
  // This computer's read-out saves whose outcome is unclear, read the same way.
  const readOutWrites = voiceAgentReadOutWrites(machine.id);
  const inFlight = voiceAgentOperation(machine.id);
  const [, redraw] = useState(0);
  const name = computerName(machine);
  // CDXC:VoiceMode 2026-11-26 DECISION: User: per computer at most one operation is in flight, a save or the read that confirms or replaces it. A save of the call mode, "Answer when I say …", the language or the turn words locks all of these controls from the moment it starts until the page shows a value the computer confirmed: the saved value after a success, or, after a refusal, what the computer answers when it is read again. Nothing is shown before the computer confirmed it. If that read fails, only Try again works until a read succeeds; the page's first read locks the controls the same way. Switching computers during an operation is no longer possible: the computer picker is locked while a read or save is in flight (see `VoiceAgentPage`), which replaces dropping the answer of an operation left behind on another computer.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: a save that runs out of the deadline has an unclear outcome: every edit for that computer stays locked and only Try again works, and Try again reads only once that save has really ended (answered or failed); until then it waits and says so. Switching to another computer stays free at once.
  // WHY: optimistic saves running beside re-reads let an older answer overtake a newer one, so the page showed (and the next turn-word edit used) a value the computer did not have; a read sent while a timed-out save is still running can be overtaken by that save the same way.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: a save whose answer is not the computer's refusal (a timeout or a lost request) has an unclear outcome too, like one that runs out of the deadline. When it saved the language or turn words, a notice above the controls says "The last change on <computer> is unclear. Please check the turn words." and, once the computer has been read again, shows for the save's language and the language calls speak now the list read now ("Saved now") beside the one read before the save ("Last read"), and how to fix them. It never says where a word landed, and it stays until the user closes it, also when the page is closed and opened again.
  // WHY: a turn word save writes the whole list of every language, so a save the computer may still carry out can overwrite another language's words, and the phone cannot tell where it landed.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: the notice and the turn words' editor are built from the same read: while the notice is open, a confirmed save is followed by a read of the computer, and the editor and the notice show what that read returned. "Last read" shows only lists the phone read from the computer, never what it sent. When that read hides the editor, the notice says how to show it (Regular calls with "Answer when I say …" on) and that the user can change those back afterwards.
  // WHY: after the recovery's language change the notice still named the language read before it while the editor below edited another one, and "Last read" could show words the phone had sent but never read.
  // CDXC:VoiceMode 2026-11-26 DECISION: User: while the notice is open and the controls below do not show the read its lists come from (the page was opened again or a save was confirmed, and the new read is pending or failed), the notice labels those lists "Read before your last change", not "Saved now", and says nothing about fixing them; after a failed read it says to use Try again first. Once the new read answers, the notice shows "Saved now" from that read and how to fix the turn words.
  // WHY: a page opened again with an earlier read showed that read as "Saved now" and pointed to the turn words below while the page was still reading or the read had failed, so the editor it named was not there.
  // `phase` is what the page waits for; `operation.current.phase` mirrors it so a second tap before the next render sends nothing. Every operation the page waits for takes the next generation, and unmounting or a new computer takes one too, so an answer changes the page only while the page still waits for it. That guard drops only what the page shows: voice/voiceAgentSaves.ts records every outcome for its computer whatever the page does meanwhile.
  const operation = useRef<{ generation: number; phase: CallModePhase }>({ generation: 0, phase: 'reading' });
  const phase: CallModePhase = inFlight === undefined ? shownPhase : inFlight.kind === 'save' ? 'saving' : 'reading';
  const locked = phase !== 'idle';
  const lateAnswer = `Ghostex on ${name} didn't answer in time.`;

  const enter = (next: CallModePhase) => {
    operation.current.phase = next;
    setPhase(next);
    // Waiting for a timed-out save to end is not an operation of the page: switching computers stays free.
    onBusyChange(next === 'reading' || next === 'saving');
  };

  /** Shows the read `outcome` while the page still waits for it (`generation`); `refusal` as in `load`. */
  const showRead = (generation: number, refusal: string | null, outcome: Promise<VoiceAgentReadOutcome>) => {
    void outcome.then((answer) => {
      if (operation.current.generation !== generation) return;
      if ('read' in answer) {
        setMode(answer.read.mode);
        setWaitForReply(answer.read.waitForReply);
        setAgentLanguage(answer.read.agentLanguage);
        setReadOut(answer.read.readOut);
        setShownRead(answer.read);
        enter('idle');
      } else {
        const error = answer.error ?? lateAnswer;
        setProblem(refusal === null ? error : `${refusal} Couldn't read the settings again: ${error}`);
        enter('readFailed');
      }
    });
  };

  /**
   * Shows the save `outcome` while the page still waits for it (`generation`): a success shows the saved value through
   * `confirmed`, or, while the notice is open or the value is unknown (a save started before the page opened), what
   * the computer answers when it is read again; a refusal shows why and reads the computer again; an unclear outcome
   * leaves only Try again (see `load`).
   */
  const showSave = (generation: number, outcome: Promise<VoiceAgentSaveOutcome>, confirmed?: () => void) => {
    void outcome.then((answer) => {
      if (operation.current.generation !== generation) return;
      if (answer.kind === 'unclear') {
        setProblem(
          answer.answer === null
            ? `Couldn't save it on your computer: ${lateAnswer} The change may still arrive; Try again reads the settings once ${name} has answered it.`
            : `Couldn't save it on your computer: ${answer.answer} The change may still arrive; Try again reads the settings again.`,
        );
        enter('saveUnclear');
      } else if (answer.kind === 'refused') {
        load(`Couldn't save it on your computer: ${answer.error}`);
      } else if (confirmed === undefined || voiceAgentUnclearChange(machine.id) !== undefined) {
        load(null);
      } else {
        setShownRead(null);
        confirmed();
        enter('idle');
      }
    });
  };

  /**
   * Reads the computer's settings; `refusal` is the reason shown meanwhile and kept after the read. While a save of
   * this computer is still unanswered, it waits for that save to end first.
   */
  const load = (refusal: string | null) => {
    const generation = ++operation.current.generation;
    setMode(null);
    setWaitForReply(null);
    setAgentLanguage(null);
    setReadOut(null);
    setShownRead(null);
    setProblem(refusal);
    const unsettled = voiceAgentUnsettledWrite(machine.id);
    if (unsettled !== undefined) {
      enter('awaitingSave');
      void unsettled.then(() => {
        if (operation.current.generation === generation) load(refusal);
      });
      return;
    }
    const outcome = startVoiceAgentRead(machine.id, () => readComputerCallMode(machine));
    enter('reading');
    showRead(generation, refusal, outcome);
  };

  /**
   * Sends `save` only while nothing else is in flight, with every control locked until it is answered (see
   * `showSave`). Once the computer took it, `confirmed` shows the saved value; without it the computer is read again.
   * `language` is the language whose turn words a save of the language or of turn words concerns; for such a save an
   * unclear outcome also opens the notice to check the turn words. `readOutChange` is the read-out level a save asks
   * for; it becomes that row's last choice, and an unclear outcome adds it to the row's unclear writes.
   */
  const saveThen = (
    changed: ChangedControl,
    save: () => Promise<string | null>,
    confirmed: (() => void) | undefined,
    language?: string,
    readOutChange?: { kind: VoiceReadOutKind; level: string },
  ) => {
    if (operation.current.phase !== 'idle' || voiceAgentOperation(machine.id) !== undefined) return;
    const generation = ++operation.current.generation;
    setProblem(null);
    setLastChange(changed);
    const outcome = startVoiceAgentSave(machine.id, save, language, readOutChange);
    enter('saving');
    showSave(generation, outcome, confirmed);
  };

  useEffect(() => {
    // A read or save still in flight from before the page opened (or before it showed another computer) keeps the
    // page and the picker locked until it is answered or runs out; otherwise the page reads.
    const pending = voiceAgentOperation(machine.id);
    if (pending === undefined) {
      load(null);
    } else {
      const generation = ++operation.current.generation;
      setMode(null);
      setWaitForReply(null);
      setAgentLanguage(null);
      setReadOut(null);
      setShownRead(null);
      setProblem(null);
      enter(pending.kind === 'save' ? 'saving' : 'reading');
      if (pending.kind === 'save') showSave(generation, pending.outcome);
      else showRead(generation, null, pending.outcome);
    }
    return () => {
      // Reads and saves of this computer no longer change the page, and the picker is free again.
      operation.current.generation += 1;
      onBusyChange(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id]);

  const choose = (next: VoiceCallMode) => {
    if (next === mode) return;
    saveThen(
      'mode',
      () => saveComputerCallMode(machine, next),
      () => setMode(next),
    );
  };

  const chooseWait = (next: boolean) => {
    saveThen(
      'wait',
      () => saveComputerVoiceAgent(machine, { waitForReply: next }),
      () => setWaitForReply(next),
    );
  };

  /** Saves `change`, which concerns `language`'s turn words; once the computer took it, the page shows `next`. */
  const saveLanguageSetting = (
    changed: ChangedControl,
    change: VoiceAgentSettingsChange,
    next: VoiceAgentLanguage,
    language: string,
  ) => {
    saveThen(
      changed,
      () => saveComputerVoiceAgent(machine, change),
      () => setAgentLanguage(next),
      language,
    );
  };

  // The language a call from this phone speaks, whose turn words the switch names and the editor changes.
  const callLanguage = agentLanguage === null ? null : voiceAgentCallLanguage(agentLanguage);
  const words = agentLanguage === null || callLanguage === null ? null : voiceAgentTurnWords(agentLanguage, callLanguage);
  const waitText = waitForReplyText(words);
  const languageName = (code: string): string =>
    agentLanguage?.languages.find((entry) => entry.code === code)?.label ?? code;

  const chooseLanguage = (language: string) => {
    setLanguageOpen(false);
    if (agentLanguage === null || language === agentLanguage.language) return;
    // Calls speak the chosen language's code, or for "Same as this phone" the phone's language when offered.
    const next = { ...agentLanguage, language };
    saveLanguageSetting('language', { language }, next, voiceAgentCallLanguage(next));
  };

  /** Saves the call language's turn words; an empty list brings back its defaults. */
  const saveTurnWords = (next: string[]) => {
    if (agentLanguage === null || callLanguage === null) return;
    const effective = next.length === 0 ? voiceAgentDefaultTurnWords(agentLanguage, callLanguage) : next;
    saveLanguageSetting(
      'turnWords',
      { turnWordsLanguage: callLanguage, turnWords: next },
      { ...agentLanguage, turnWords: { ...agentLanguage.turnWords, [callLanguage]: effective } },
      callLanguage,
    );
  };

  /**
   * Saves one read-out setting. Once the computer took it, the page reads the computer again and shows what it
   * reports, never the level sent. The level already shown is saved again only while that row has an unclear write,
   * so the user can state their choice again; that save does not settle the unclear write.
   *
   * CDXC:VoiceMode 2026-11-28 WHY: a read-out level shows only once the computer reported it, as with the call mode and the language: a saved change is followed by a read of the computer (its answer is keyed by settings-file keys, so the read is the plain source of what it saved), a refusal by its reason and a read, and an unclear outcome keeps the last read level until Try again reads again. Only the changed kind is sent, so a change made on the desktop meanwhile to another kind is kept.
   * SEE-ALSO: why a row with an unclear write never shows its level as settled, and when that ends, is in voice/voiceAgentSaves.ts (`voiceAgentReadOutWrites`).
   */
  const chooseReadOut = (kind: VoiceReadOutKind, level: string) => {
    setReadOutOpen(null);
    const unclearWrites = readOutWrites[kind]?.unclear ?? [];
    if (readOut === null || (level === readOut.levels[kind] && unclearWrites.length === 0)) return;
    const change: Partial<Record<VoiceReadOutKind, string>> = { [kind]: level };
    saveThen(`readOut:${kind}`, () => saveComputerVoiceAgent(machine, { readOut: change }), undefined, undefined, {
      kind,
      level,
    });
  };

  const status =
    phase === 'saving'
      ? `Saving on ${name}…`
      : phase === 'reading'
        ? 'Reading the setting from your computer…'
        : phase === 'awaitingSave'
          ? `Waiting for ${name} to answer the last change before reading the settings again…`
          : phase === 'readFailed'
            ? `Couldn't read the settings from ${name}. Try again below.`
            : phase === 'saveUnclear'
              ? `${name} hasn't answered the last change. Try again below.`
              : null;
  const waiting = phase === 'saving' || phase === 'reading' || phase === 'awaitingSave';
  // A failed read (the first one, or the one after a refusal) or a save without an answer: only Try again works, and
  // it reads once no save of this computer is unanswered any more.
  const tryAgain = phase === 'readFailed' || phase === 'saveUnclear';
  // A refusal of the last change (the settings read again fine) is that control's error card, in its row, or in the
  // Call mode row while that row is not on screen; with only Try again left it stays the section's card below.
  const languageShown = agentLanguage !== null && callLanguage !== null;
  const waitShown = mode === 'regular' && waitForReply !== null;
  const turnWordsShown =
    waitShown && waitForReply === true && languageShown && words !== null && words.length < TURN_WORDS_MAX;
  const changeShown = (changed: ChangedControl): boolean =>
    changed === 'mode' ||
    (changed === 'language' && languageShown) ||
    (changed === 'wait' && waitShown) ||
    (changed === 'turnWords' && turnWordsShown) ||
    (changed.startsWith('readOut:') && readOut !== null);
  const refusalRow: ChangedControl | null =
    problem === null || tryAgain ? null : changeShown(lastChange) ? lastChange : 'mode';
  const refusalCard = (control: ChangedControl): RowCardSpec | null =>
    problem !== null && refusalRow === control
      ? { tone: 'error', title: "Couldn't change the setting", detail: problem }
      : null;

  return (
    <SettingsSection name="settings:voice-agent">
      {!switchedOn ? (
        <NoticeCard
          icon="microphone-off"
          title="Voice agent is off"
          detail={`The voice agent is turned off on ${name}. Turn it on in Ghostex Settings › Extensions on that computer to change how calls work.`}
        />
      ) : (
        <>
          {/* The provider and its key, saved on that computer (GitHub #1740); outside the locked controls below. */}
          {/* A computer that can't be reached is said once, by the card below; Try again reads the key again too. */}
          {phase === 'readFailed' ? null : <VoiceKeyBlock machine={machine} />}
          {/* Outside the controls, so its Close works and it is announced while they are locked. */}
          {unclear !== undefined ? (
            <NoticeCard
              title={`The last change on ${name} is unclear. Please check the turn words.`}
              detail={unclearChangeDetail(unclear, shownRead, tryAgain)}
              actions={[
                {
                  label: 'Close',
                  onPress: () => {
                    closeVoiceAgentNotice(machine.id);
                    redraw((count) => count + 1);
                  },
                },
              ]}
            />
          ) : null}
          {/* While locked the controls are dimmed, take no touches, and read as one busy element. */}
          <View
            pointerEvents={locked ? 'none' : 'auto'}
            accessible={locked}
            accessibilityLabel={status ?? undefined}
            accessibilityState={{ disabled: locked, busy: waiting }}
            style={locked ? styles.rowDisabled : null}
          >
            <SettingsGroup>
              <PickerRow
                label="Call mode"
                help={voiceCallModeNote(callModeSwitchesLive(machine.id))}
                options={VOICE_CALL_MODES.map((choice) => ({
                  value: choice.mode,
                  label: choice.label,
                  detail: choice.detail,
                }))}
                value={mode}
                onChange={choose}
                card={refusalCard('mode')}
              />
              {/* CDXC:VoiceMode 2026-11-25 DECISION: User: the voice agent's language is a setting, by default the calling device's language, and the turn words are set per language. A computer that has them gets a Language row (a picker with "Same as this phone" and its languages) and, under the switch, the turn words of the language a call from this phone speaks; the switch names those words. A computer too old to have them shows the page as before. */}
              {agentLanguage !== null && callLanguage !== null ? (
                <>
                  <LinkRow
                    title="Language"
                    value={
                      agentLanguage.language === VOICE_AGENT_DEVICE_LANGUAGE
                        ? `Same as this phone: ${languageName(callLanguage)}`
                        : languageName(agentLanguage.language)
                    }
                    onPress={() => setLanguageOpen(true)}
                    card={refusalCard('language')}
                  />
                  <ActionSheet
                    visible={languageOpen}
                    title="Voice agent language"
                    subtitle={`The language the voice agent on ${name} speaks in calls.`}
                    items={[
                      {
                        key: VOICE_AGENT_DEVICE_LANGUAGE,
                        label: 'Same as this phone',
                        detail: languageName(
                          voiceAgentCallLanguage({ ...agentLanguage, language: VOICE_AGENT_DEVICE_LANGUAGE }),
                        ),
                      },
                      ...agentLanguage.languages.map((entry) => ({ key: entry.code, label: entry.label })),
                    ].map((item) => {
                      const selected = agentLanguage.language === item.key;
                      return {
                        ...item,
                        label: item.label,
                        selected,
                        onPress: () => chooseLanguage(item.key),
                      };
                    })}
                    onClose={() => setLanguageOpen(false)}
                  />
                </>
              ) : null}
              {/* CDXC:VoiceMode 2026-11-12 DECISION: User (Q2749): the phone gets the desktop's "Answer when I say "reply"" switch, saved on the computer like the call mode, and shown only for Regular calls (Q2748); server/src/voice_agent/keys.rs holds the decision. A computer too old to have it shows no row. */}
              {mode === 'regular' && waitForReply !== null ? (
                <ToggleRow
                  label={waitText.label}
                  help={waitText.detail}
                  value={waitForReply}
                  onValueChange={chooseWait}
                  card={refusalCard('wait')}
                />
              ) : null}
            </SettingsGroup>
            {mode === 'regular' &&
            waitForReply === true &&
            agentLanguage !== null &&
            callLanguage !== null &&
            words !== null ? (
              <TurnWordsBlock
                languageName={languageName(callLanguage)}
                language={callLanguage}
                words={words}
                defaults={voiceAgentDefaultTurnWords(agentLanguage, callLanguage)}
                disabled={locked}
                draft={drafts[machine.id] ?? ''}
                onDraftChange={(draft) => setDrafts((known) => ({ ...known, [machine.id]: draft }))}
                onSave={saveTurnWords}
                card={refusalCard('turnWords')}
              />
            ) : null}
          </View>
          {waiting ? <Caption>{status}</Caption> : null}
          {/* Only Try again works (the settings could not be read, or the change got no answer): the section's card. */}
          {problem !== null && tryAgain ? (
            <NoticeCard
              title="Couldn't change the setting"
              detail={problem}
              actions={[{ label: 'Try again', onPress: () => load(null) }]}
            />
          ) : null}
          {/* After the voice agent's own rows and notices, so a computer without read-out settings shows them as before. */}
          {readOut !== null ? (
            <ReadOutBlock
              readOut={readOut}
              writes={readOutWrites}
              name={name}
              locked={locked}
              waiting={waiting}
              status={status}
              open={readOutOpen}
              onOpen={setReadOutOpen}
              onChoose={chooseReadOut}
              cardFor={(kind) => refusalCard(`readOut:${kind}`)}
              computerId={machine.id}
            />
          ) : null}
        </>
      )}
    </SettingsSection>
  );
}

/**
 * The turn words of the language a call from this phone speaks: one row per word with a remove
 * button (the last word stays; Reset to default brings back the defaults), a field that adds one,
 * and Reset to default while they differ from the defaults. Each change is saved at once; while
 * `disabled` (a save or read in flight) nothing can be changed. The field's text is `draft`, held by
 * the section so that it stays while this editor is hidden. A word the computer would take for one
 * already in the list (`sameTurnWord`) is not added: the field keeps it and a line under it says
 * which word is already there, until the field changes.
 */
function TurnWordsBlock({
  languageName,
  language,
  words,
  defaults,
  disabled,
  draft,
  onDraftChange,
  onSave,
  card,
}: {
  languageName: string;
  /** The code of the language the words belong to, which decides how case is compared. */
  language: string;
  words: string[];
  defaults: string[];
  disabled: boolean;
  /** The word typed in the field and not added yet. */
  draft: string;
  onDraftChange: (draft: string) => void;
  /** The new list; empty brings back the defaults. */
  onSave: (words: string[]) => void;
  /** A refused change of the words, inside the row that adds one. */
  card: RowCards;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  /** The field's text when Add refused it as a word already in the list. */
  const [refused, setRefused] = useState<string | null>(null);
  const atDefaults = words.length === defaults.length && words.every((word, index) => word === defaults[index]);
  const cannotAdd = disabled || draft.trim().length === 0;
  const listed = (word: string) => words.find((known) => sameTurnWord(known, word, language));
  const alreadyListed = refused === draft ? listed(draft.trim()) : undefined;

  const add = () => {
    const word = draft.trim();
    if (disabled || word.length === 0) return;
    if (listed(word) !== undefined) {
      setRefused(draft);
      return;
    }
    onDraftChange('');
    onSave([...words, word]);
  };

  return (
    <>
      {/* Settings search's "Turn words" lands here, at the top of the words. */}
      <SettingsSearchAnchor label="Turn words">
        <SectionHeader
          title={`Turn words in ${languageName}`}
          help="End what you say with one of these words and the voice agent answers."
        />
      </SettingsSearchAnchor>
      <SettingsGroup>
        {words.map((word) => (
          <FramedRow key={word}>
            <Text style={styles.rowLabel}>{word}</Text>
            {words.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove turn word “${word}”`}
                accessibilityState={{ disabled }}
                disabled={disabled}
                hitSlop={8}
                style={local.remove}
                onPress={() => onSave(words.filter((entry) => entry !== word))}
              >
                <XGlyph size={14} color={appearance.mutedGlyph} />
              </Pressable>
            ) : null}
          </FramedRow>
        ))}
        {words.length < TURN_WORDS_MAX ? (
          <RowWithCard card={card}>
            <FramedRow>
              <TextInput
                keyboardAppearance={appearance.light ? 'light' : 'dark'}
                accessibilityLabel={`New turn word in ${languageName}`}
                placeholder="Add a turn word"
                placeholderTextColor={appearance.muted}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={TURN_WORD_MAX_LENGTH}
                returnKeyType="done"
                editable={!disabled}
                style={[styles.rowLabel, local.field]}
                value={draft}
                onChangeText={(text) => {
                  setRefused(null);
                  onDraftChange(text);
                }}
                onSubmitEditing={add}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add turn word"
                accessibilityState={{ disabled: cannotAdd }}
                disabled={cannotAdd}
                hitSlop={8}
                style={local.remove}
                onPress={add}
              >
                <PlusGlyph size={18} color={cannotAdd ? appearance.mutedGlyph : appearance.foreground} />
              </Pressable>
            </FramedRow>
          </RowWithCard>
        ) : null}
        {!atDefaults ? (
          <LinkRow
            title="Reset to default"
            description={`Back to ${turnWordsPhrase(defaults)}`}
            onPress={() => onSave([])}
          />
        ) : null}
      </SettingsGroup>
      {words.length < TURN_WORDS_MAX && alreadyListed !== undefined ? (
        <Caption>{`"${alreadyListed}" is already in the list.`}</Caption>
      ) : null}
    </>
  );
}

/**
 * The voice agent's read-out settings on the picked computer: one row per kind with the level the computer reported,
 * a sheet with the levels it offers for that kind (a level the phone has no words for shows its own word), and what
 * "Omit" keeps from the voice provider. Locked with the voice agent's other controls while a read or save is in flight.
 */
function ReadOutBlock({
  readOut,
  writes,
  name,
  locked,
  waiting,
  status,
  open,
  onOpen,
  onChoose,
  cardFor,
  computerId,
}: {
  readOut: VoiceAgentReadOut;
  /** This computer's read-out saves by kind: unclear writes, and earlier changes applied after the user's. */
  writes: Partial<Record<VoiceReadOutKind, ReadOutWrites>>;
  name: string;
  locked: boolean;
  /** A read or save is in flight (not only waiting for Try again). */
  waiting: boolean;
  /** What the section is doing, announced for the locked rows. */
  status: string | null;
  /** The row whose sheet is open. */
  open: VoiceReadOutKind | null;
  onOpen: (kind: VoiceReadOutKind | null) => void;
  onChoose: (kind: VoiceReadOutKind, level: string) => void;
  /** A refused change of a kind, inside its row. */
  cardFor: (kind: VoiceReadOutKind) => RowCardSpec | null;
  /** The computer, so a dismissed warning stays dismissed for that computer only. */
  computerId: string;
}) {
  const styles = useSettingsStyles();
  const [expanded, setExpanded] = useState(false);
  // A search result for one of the six opens them, so it can land on its row.
  const focus = useSettingsSearchFocus();
  useEffect(() => {
    const label = focus?.target?.label;
    if (VOICE_READ_OUT_KINDS.some((entry) => entry.label === label)) setExpanded(true);
  }, [focus]);
  const opened = VOICE_READ_OUT_KINDS.find((entry) => entry.kind === open);
  const unconfirmed = VOICE_READ_OUT_KINDS.flatMap((entry) => {
    const asked = writes[entry.kind]?.unclear ?? [];
    return asked.length > 0 ? [{ ...entry, asked: asked.map(voiceReadOutLevelLabel).join(' or ') }] : [];
  });
  const overtaken = VOICE_READ_OUT_KINDS.flatMap((entry) => {
    const { overtaken: applied, chosen } = writes[entry.kind] ?? {};
    return applied !== undefined && chosen !== undefined && applied === readOut.levels[entry.kind]
      ? [{ ...entry, applied: voiceReadOutLevelLabel(applied), chosen: voiceReadOutLevelLabel(chosen) }]
      : [];
  });
  /** A row with something to say shows while the six are folded away. */
  const needsLook = ({ kind }: { kind: VoiceReadOutKind }): boolean =>
    cardFor(kind) !== null || [...unconfirmed, ...overtaken].some((entry) => entry.kind === kind);
  /** The row's level, never presented as settled while a write of that row is unclear or overtook the user's. */
  const rowLevel = (kind: VoiceReadOutKind): string => {
    const level = voiceReadOutLevelLabel(readOut.levels[kind]);
    const pending = unconfirmed.find((entry) => entry.kind === kind);
    if (pending !== undefined) return `${level}, may still change to ${pending.asked}`;
    const applied = overtaken.find((entry) => entry.kind === kind);
    return applied !== undefined ? `${level}, applied after your change to ${applied.chosen}` : level;
  };
  return (
    <>
      <View
        pointerEvents={locked ? 'none' : 'auto'}
        accessible={locked}
        accessibilityLabel={status ?? undefined}
        accessibilityState={{ disabled: locked, busy: waiting }}
        style={locked ? styles.rowDisabled : null}
      >
        <SettingsGroup>
          <LinkRow
            title="What it reads aloud"
            help={VOICE_READ_OUT_NOTE}
            expanded={expanded}
            onPress={() => setExpanded((shown) => !shown)}
          />
          {/* A change the computer didn't confirm, or an earlier one it applied after the user's, is a warning in that
            kind's row (CDXC:Settings 2026-12-09 on `RowCard`); while the rows are locked, the row's level still says it. */}
          {(expanded ? VOICE_READ_OUT_KINDS : VOICE_READ_OUT_KINDS.filter(needsLook)).map((entry) => {
            const pending = unconfirmed.find((other) => other.kind === entry.kind);
            const applied = overtaken.find((other) => other.kind === entry.kind);
            return (
              <LinkRow
                key={entry.kind}
                title={entry.label}
                dependent
                {...(pending !== undefined || applied !== undefined
                  ? { description: rowLevel(entry.kind) }
                  : { value: rowLevel(entry.kind) })}
                onPress={() => onOpen(entry.kind)}
                card={[
                  pending !== undefined
                    ? {
                        tone: 'warning',
                        title: 'Read-out change not confirmed',
                        detail: `${name} didn't confirm ${pending.label} › ${pending.asked}. It may still change to that later, even after another change, and the phone can't tell when or whether.`,
                        dismissKey: `voice-read-out-unconfirmed:${computerId}:${entry.kind}:${pending.asked}`,
                      }
                    : null,
                  applied !== undefined
                    ? {
                        tone: 'warning',
                        title: 'An earlier change was applied',
                        detail: `${name} applied an earlier change after yours: ${applied.label} is ${applied.applied}, not ${applied.chosen}. Set it again if you want ${applied.chosen}.`,
                        dismissKey: `voice-read-out-overtaken:${computerId}:${entry.kind}:${applied.applied}:${applied.chosen}`,
                      }
                    : null,
                  cardFor(entry.kind),
                ]}
              />
            );
          })}
        </SettingsGroup>
      </View>
      <ActionSheet
        visible={opened !== undefined}
        title={opened?.label ?? ''}
        subtitle={opened !== undefined ? `How the voice agent on ${name} reads out ${opened.noun}.` : undefined}
        items={
          opened === undefined
            ? []
            : readOut.options[opened.kind].map((level) => {
                const selected = readOut.levels[opened.kind] === level;
                const detail = voiceReadOutLevelDetail(opened.kind, level);
                return {
                  key: level,
                  label: voiceReadOutLevelLabel(level),
                  ...(detail !== undefined ? { detail } : {}),
                  selected,
                  onPress: () => onChoose(opened.kind, level),
                };
              })
        }
        onClose={() => onOpen(null)}
      />
    </>
  );
}

/** A hand-built row, without its own card while a `RowWithCard` frame holds it. */
function FramedRow({ children }: { children: ReactNode }) {
  return <View style={useRowStyle()}>{children}</View>;
}

const local = StyleSheet.create({
  field: { flex: 1, minHeight: 32, paddingVertical: 4, paddingHorizontal: 0 },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
