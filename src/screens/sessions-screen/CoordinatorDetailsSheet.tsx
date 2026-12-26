/**
 * The phone's Goal & Instructions and Memory editors for an orchestrator, opened from its row's
 * long-press menu or its chat/terminal ⋯ menu. Same fields and copy as the desktop's native
 * editors (apps/desktop/src/app/window/coordinator_details_modal.rs): opens immediately with
 * cached/prefetched data (no spinner when known) and quietly refreshes in place without
 * clobbering active user edits, typed drafts, or in-flight saves; Cancel leaves everything as it
 * was. Half folded like a laptop the card keeps off the fold (`useFoldCardPlacement`).
 *
 * SEE-ALSO: the user's decision on `coordinator_rows` in packages/gx-core/src/sidebar_menu/session.rs.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import Modal from '../../components/common/AppModal';
import { useFoldCardPlacement } from '../../components/common/foldAvoidance';
import KeyboardAvoidingContainer from '../../components/common/keyboard/KeyboardAvoidingContainer';
import KeyboardAwareScrollView from '../../components/common/keyboard/KeyboardAwareScrollView';
import SheetBackdrop from '../../components/common/SheetBackdrop';
import { XGlyph } from '../../components/sessions/icons';
import { GhostexStrokeWidth } from '../../theme/palette';
import { Masked } from '../../broadcast/Masked';
import { CoordinatorNotesCopy } from '../../copy';
import { useHoldAutoReload } from '../../updates/reloadRestore';
import { DialogButton, DialogButtonPair } from '../../components/common/dialog/DialogParts';
import {
  STANDING_TRIGGERS,
  parseCoordinatorDetails,
  type CachedCoordinatorDetails,
  type CoordinatorDetails,
  type CoordinatorDetailsEdit,
  type StandingRule,
  type StandingRuleTrigger,
} from '../../coordinators/coordinatorCache';

export {
  parseCoordinatorDetails,
  type CachedCoordinatorDetails,
  type CoordinatorDetails,
  type CoordinatorDetailsEdit,
  type StandingRule,
  type StandingRuleTrigger,
};

/** Wait before showing a spinner on a cold uncached open so fast reads never flash. */
const LOADING_INDICATOR_DELAY_MS = 250;

function triggerLabel(when: StandingRuleTrigger): string {
  return STANDING_TRIGGERS.find((t) => t.key === when)?.label ?? 'Always';
}

function nextTrigger(when: StandingRuleTrigger): StandingRuleTrigger {
  const idx = STANDING_TRIGGERS.findIndex((t) => t.key === when);
  return STANDING_TRIGGERS[(idx + 1) % STANDING_TRIGGERS.length]!.key;
}

export type CoordinatorDetailsMode = 'goal' | 'memory';

function withRule(rules: StandingRule[], when: StandingRuleTrigger, raw: string): StandingRule[] {
  const text = raw.split(/\s+/).filter(Boolean).join(' ');
  if (
    text.length === 0 ||
    rules.some((r) => r.when === when && r.text.toLowerCase() === text.toLowerCase())
  ) {
    return rules;
  }
  return [...rules, { id: '', when, text, confirmed: true }];
}

/** One line, deduplicated case-insensitively against the notes already listed. */
function withNote(notes: string[], note: string): string[] {
  const text = note.split(/\s+/).filter(Boolean).join(' ');
  if (text.length === 0 || notes.some((existing) => existing.toLowerCase() === text.toLowerCase())) return notes;
  return [...notes, text];
}

/** 3-way merge for memory notes: keeps user additions and explicit removals while adopting server updates. */
function mergeNotes(baseline: readonly string[], current: readonly string[], incoming: readonly string[]): string[] {
  const has = (list: readonly string[], value: string) =>
    list.some((item) => item.toLowerCase() === value.toLowerCase());
  const removed = baseline.filter((base) => !has(current, base));
  const added = current.filter((cur) => !has(baseline, cur));
  const merged = incoming.filter((inc) => !has(removed, inc));
  for (const note of added) {
    if (!has(merged, note)) merged.push(note);
  }
  return merged;
}

function standingRuleIdentity(rule: StandingRule): string {
  const id = rule.id.trim();
  return id.length > 0 ? `id:${id}` : `new:${rule.when}:${rule.text.toLowerCase()}`;
}

/** 3-way merge for standing rules: keeps local trigger edits, additions, and removals while adopting server updates. */
function mergeStandingRules(
  baseline: readonly StandingRule[],
  current: readonly StandingRule[],
  incoming: readonly StandingRule[],
): StandingRule[] {
  const currentByKey = new Map<string, StandingRule>();
  for (const rule of current) currentByKey.set(standingRuleIdentity(rule), rule);
  const baselineByKey = new Map<string, StandingRule>();
  for (const rule of baseline) baselineByKey.set(standingRuleIdentity(rule), rule);

  const merged: StandingRule[] = [];
  for (const inc of incoming) {
    const key = standingRuleIdentity(inc);
    const cur = currentByKey.get(key);
    const base = baselineByKey.get(key);
    if (cur !== undefined) {
      const when = base !== undefined && cur.when !== base.when ? cur.when : inc.when;
      merged.push(when !== inc.when ? { ...inc, when } : inc);
    } else if (base === undefined) {
      merged.push(inc);
    }
  }
  for (const cur of current) {
    const key = standingRuleIdentity(cur);
    if (baselineByKey.has(key)) continue;
    const duplicate = merged.some(
      (existing) =>
        standingRuleIdentity(existing) === key ||
        (existing.when === cur.when && existing.text.toLowerCase() === cur.text.toLowerCase()),
    );
    if (!duplicate) merged.push(cur);
  }
  return merged;
}

export type CoordinatorDetailsSheetProps = {
  mode: CoordinatorDetailsMode;
  /** Already-known coordinator title (e.g. from the sidebar row) so cold opens name it immediately. */
  knownTitle?: string;
  /** Cached details already known in memory; rendered immediately with no spinner when present. */
  initialDetails?: CachedCoordinatorDetails | null;
  /** Computer display name for slow-connect loading copy on cold uncached opens. */
  computerName?: string;
  load: () => Promise<CoordinatorDetails>;
  /** Saves and resolves when the computer answered; a rejection keeps the sheet open with the error. */
  onSave: (edit: CoordinatorDetailsEdit) => Promise<void>;
  onCancel: () => void;
};

export default function CoordinatorDetailsSheet({
  mode,
  knownTitle,
  initialDetails = null,
  computerName,
  load,
  onSave,
  onCancel,
}: CoordinatorDetailsSheetProps) {
  useHoldAutoReload(true, 'coordinator-details');
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  const initialSeed = initialDetails ?? null;
  const [loaded, setLoaded] = useState(initialSeed !== null);
  const [freshSynced, setFreshSynced] = useState(false);
  const [loadingVisible, setLoadingVisible] = useState(false);
  const [title, setTitle] = useState(() => {
    const seeded = initialSeed?.title.trim() ?? '';
    if (seeded.length > 0) return seeded;
    const fallback = knownTitle?.trim() ?? '';
    return fallback.length > 0 ? fallback : 'this coordinator';
  });
  const [goal, setGoal] = useState(initialSeed?.goal ?? '');
  const [instructions, setInstructions] = useState(initialSeed?.instructions ?? '');
  const [notes, setNotes] = useState<string[]>(initialSeed?.notes ?? []);
  const [note, setNote] = useState('');
  const [rules, setRules] = useState<StandingRule[]>(initialSeed?.standingRules ?? []);
  const [hasStandingRules, setHasStandingRules] = useState(initialSeed?.hasStandingRules ?? false);
  const [ruleWhen, setRuleWhen] = useState<StandingRuleTrigger>('always');
  const [ruleText, setRuleText] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Refs for quiet background refresh reconciliation without stale closures or clobbering user input.
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;
  const freshSyncedRef = useRef(freshSynced);
  freshSyncedRef.current = freshSynced;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const goalRef = useRef(goal);
  goalRef.current = goal;
  const instructionsRef = useRef(instructions);
  instructionsRef.current = instructions;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const rulesRef = useRef(rules);
  rulesRef.current = rules;

  const lastSyncedGoalRef = useRef(initialSeed?.goal ?? '');
  const lastSyncedInstructionsRef = useRef(initialSeed?.instructions ?? '');
  const baselineNotesRef = useRef<string[]>(initialSeed?.notes ?? []);
  const baselineRulesRef = useRef<StandingRule[]>(initialSeed?.standingRules ?? []);
  const goalDirtyRef = useRef(false);
  const instructionsDirtyRef = useRef(false);
  const notesDirtyRef = useRef(false);
  const rulesDirtyRef = useRef(false);
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const clearLoadingTimer = useCallback(() => {
    if (loadingTimerRef.current !== null) {
      clearTimeout(loadingTimerRef.current);
      loadingTimerRef.current = null;
    }
  }, []);

  const scheduleLoadingIndicator = useCallback(() => {
    clearLoadingTimer();
    setLoadingVisible(false);
    loadingTimerRef.current = setTimeout(() => {
      loadingTimerRef.current = null;
      if (mountedRef.current && !loadedRef.current) {
        setLoadingVisible(true);
      }
    }, LOADING_INDICATOR_DELAY_MS);
  }, [clearLoadingTimer]);

  const startLoad = useCallback(() => {
    const seq = ++loadSeqRef.current;
    setLoadError(null);
    if (!loadedRef.current) {
      scheduleLoadingIndicator();
    }
    loadRef.current().then(
      (fresh) => {
        if (!mountedRef.current || loadSeqRef.current !== seq) return;
        clearLoadingTimer();
        setLoadingVisible(false);
        setLoaded(true);
        setFreshSynced(true);
        setLoadError(null);
        if (fresh.title.trim().length > 0) {
          setTitle(fresh.title.trim());
        }
        if (!busyRef.current) {
          if (!goalDirtyRef.current && goalRef.current !== fresh.goal) {
            lastSyncedGoalRef.current = fresh.goal;
            setGoal(fresh.goal);
          } else if (!goalDirtyRef.current) {
            lastSyncedGoalRef.current = fresh.goal;
          }
          if (!instructionsDirtyRef.current && instructionsRef.current !== fresh.instructions) {
            lastSyncedInstructionsRef.current = fresh.instructions;
            setInstructions(fresh.instructions);
          } else if (!instructionsDirtyRef.current) {
            lastSyncedInstructionsRef.current = fresh.instructions;
          }
          if (notesDirtyRef.current) {
            setNotes(mergeNotes(baselineNotesRef.current, notesRef.current, fresh.notes));
          } else {
            setNotes(fresh.notes);
          }
          baselineNotesRef.current = fresh.notes;

          const standingRulesKnown =
            'standingRulesKnown' in fresh
              ? (fresh as CachedCoordinatorDetails).standingRulesKnown
              : true;
          if (standingRulesKnown) {
            setHasStandingRules(fresh.hasStandingRules);
            if (rulesDirtyRef.current) {
              setRules(mergeStandingRules(baselineRulesRef.current, rulesRef.current, fresh.standingRules));
            } else {
              setRules(fresh.standingRules);
            }
            baselineRulesRef.current = fresh.standingRules;
          }
        }
      },
      (error: unknown) => {
        if (!mountedRef.current || loadSeqRef.current !== seq) return;
        clearLoadingTimer();
        setLoadingVisible(false);
        if (!freshSyncedRef.current) {
          setLoadError(error instanceof Error ? error.message : String(error));
        }
      },
    );
  }, [clearLoadingTimer, scheduleLoadingIndicator]);

  useEffect(() => {
    mountedRef.current = true;
    startLoad();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      clearLoadingTimer();
    };
  }, [clearLoadingTimer, startLoad]);

  const handleGoalChange = (next: string): void => {
    setGoal(next);
    if (next !== lastSyncedGoalRef.current) goalDirtyRef.current = true;
  };

  const handleInstructionsChange = (next: string): void => {
    setInstructions(next);
    if (next !== lastSyncedInstructionsRef.current) instructionsDirtyRef.current = true;
  };

  const addNote = (): void => {
    const next = withNote(notes, note);
    if (next.length !== notes.length) {
      notesDirtyRef.current = true;
      setNotes(next);
    }
    setNote('');
  };

  const removeNote = (index: number): void => {
    notesDirtyRef.current = true;
    setNotes(notes.filter((_, position) => position !== index));
  };

  const addRule = (): void => {
    const next = withRule(rules, ruleWhen, ruleText);
    if (next.length !== rules.length) {
      rulesDirtyRef.current = true;
      setRules(next);
    }
    setRuleText('');
  };

  const cycleRuleTrigger = (index: number): void => {
    rulesDirtyRef.current = true;
    setRules(rules.map((r, pos) => (pos === index ? { ...r, when: nextTrigger(r.when) } : r)));
  };

  const removeRule = (index: number): void => {
    rulesDirtyRef.current = true;
    setRules(rules.filter((_, pos) => pos !== index));
  };

  const save = (): void => {
    if (!loaded || !freshSynced || busy) return;
    let edit: CoordinatorDetailsEdit;
    if (mode === 'goal') {
      if (!goalDirtyRef.current && !instructionsDirtyRef.current) {
        onCancel();
        return;
      }
      edit = {
        ...(goalDirtyRef.current ? { goal: goal.trim() } : {}),
        ...(instructionsDirtyRef.current ? { instructions: instructions.trim() } : {}),
      };
    } else {
      // A note or rule typed but not added yet is saved too, rather than dropped silently.
      const finalNotes = withNote(notes, note);
      const finalRules = withRule(rules, ruleWhen, ruleText);
      const notesAdded = finalNotes.length !== notes.length;
      const rulesAdded = finalRules.length !== rules.length;
      if (notesAdded) {
        notesDirtyRef.current = true;
        setNotes(finalNotes);
        setNote('');
      }
      if (rulesAdded) {
        rulesDirtyRef.current = true;
        setRules(finalRules);
        setRuleText('');
      }
      const notesChanged = notesDirtyRef.current;
      const rulesChanged = hasStandingRules && rulesDirtyRef.current;
      if (!notesChanged && !rulesChanged) {
        onCancel();
        return;
      }
      edit = {
        ...(notesChanged ? { notes: finalNotes } : {}),
        ...(rulesChanged ? { standingRules: finalRules } : {}),
      };
    }
    setBusy(true);
    setSaveError(null);
    onSave(edit).catch((error: unknown) => {
      if (!mountedRef.current) return;
      setBusy(false);
      setSaveError(error instanceof Error ? error.message : String(error));
    });
  };

  const showRetry = !freshSynced && loadError !== null;
  const visibleError = saveError ?? loadError;
  const canSave = loaded && freshSynced && !busy;
  const loadingMessage =
    computerName !== undefined && computerName.trim().length > 0
      ? mode === 'memory'
        ? `Loading notes from ${computerName}…`
        : `Loading details from ${computerName}…`
      : mode === 'memory'
        ? 'Loading notes…'
        : 'Loading details…';

  const placement = useFoldCardPlacement({ avoidsKeyboard: true, belowSafeAreaTop: true });
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingContainer safeAreaTop style={styles.keyboardFill}>
        <View style={[styles.backdrop, placement.style]}>
          <SheetBackdrop onPress={onCancel} hasCloseButton />
          <View style={styles.card} onLayout={placement.onCardLayout}>
            <KeyboardAwareScrollView contentContainerStyle={styles.cardContent}>
              <Text style={styles.title}>{mode === 'goal' ? 'Goal & Instructions' : 'Memory'}</Text>
              <Text style={styles.body}>
                {mode === 'goal' ? 'What ' : 'Lasting preferences, decisions and pitfalls '}
                <Masked text={title} />
                {mode === 'goal' ? ' works toward, and the rules its threads follow.' : ' remembers.'}
              </Text>
              {!loaded && loadingVisible && loadError === null ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={appearance.muted} />
                  <Text style={styles.loadingText}>{loadingMessage}</Text>
                </View>
              ) : null}
              {loaded && mode === 'goal' ? (
                <>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Goal</Text>
                    <TextInput
                      keyboardAppearance={appearance.light ? 'light' : 'dark'}
                      accessibilityLabel="Goal"
                      style={styles.input}
                      value={goal}
                      onChangeText={handleGoalChange}
                      placeholder="One line it works toward, e.g. Ship the new checkout by Friday"
                      placeholderTextColor={appearance.muted}
                    />
                  </View>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Standing instructions</Text>
                    <TextInput
                      keyboardAppearance={appearance.light ? 'light' : 'dark'}
                      accessibilityLabel="Standing instructions"
                      style={[styles.input, styles.multiline]}
                      value={instructions}
                      onChangeText={handleInstructionsChange}
                      multiline
                      placeholder="Rules every thread follows, e.g. Branch from main."
                      placeholderTextColor={appearance.muted}
                    />
                    <Text style={styles.hint}>
                      Every thread it starts from now on gets the goal and these instructions with its task.
                    </Text>
                  </View>
                </>
              ) : null}
              {loaded && mode === 'memory' ? (
                <>
                  {hasStandingRules ? (
                    <>
                      <Text style={styles.sectionTitle}>Standing rules</Text>
                      {rules.length === 0 ? (
                        <Text style={styles.empty}>
                          No standing rules yet. Prompt this coordinator in chat to add one, or add one below.
                        </Text>
                      ) : null}
                      {rules.map((entry, index) => (
                        <View key={`sr:${index}:${entry.id}:${entry.when}`} style={styles.ruleCard}>
                          <View style={styles.ruleHeader}>
                            <Pressable
                              accessibilityRole="button"
                              style={styles.triggerPill}
                              onPress={() => cycleRuleTrigger(index)}
                            >
                              <Text style={styles.triggerLabel}>{`When: ${triggerLabel(entry.when)}`}</Text>
                            </Pressable>
                            {!entry.confirmed ? <Text style={styles.pendingPill}>Pending confirm</Text> : null}
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Remove standing rule ${index + 1}`}
                              hitSlop={8}
                              style={styles.noteRemove}
                              onPress={() => removeRule(index)}
                            >
                              <XGlyph size={14} color={appearance.muted} />
                            </Pressable>
                          </View>
                          <Text style={styles.noteText}>
                            <Masked text={entry.text} />
                          </Text>
                        </View>
                      ))}
                      <Pressable
                        accessibilityRole="button"
                        style={[styles.triggerPill, styles.newTriggerPill]}
                        onPress={() => setRuleWhen(nextTrigger(ruleWhen))}
                      >
                        <Text style={styles.triggerLabel}>{`New rule trigger: ${triggerLabel(ruleWhen)}`}</Text>
                      </Pressable>
                      <View style={styles.addRow}>
                        <TextInput
                          keyboardAppearance={appearance.light ? 'light' : 'dark'}
                          accessibilityLabel="New standing rule"
                          style={[styles.input, styles.addInput]}
                          value={ruleText}
                          onChangeText={setRuleText}
                          onSubmitEditing={addRule}
                          returnKeyType="done"
                          placeholder="What this coordinator should always do"
                          placeholderTextColor={appearance.muted}
                        />
                        <Pressable
                          accessibilityRole="button"
                          disabled={ruleText.trim().length === 0}
                          style={({ pressed }) => [
                            styles.addButton,
                            pressed && styles.addButtonPressed,
                            ruleText.trim().length === 0 ? styles.addButtonDisabled : null,
                          ]}
                          onPress={addRule}
                        >
                          <Text style={styles.addLabel}>Add</Text>
                        </Pressable>
                      </View>
                      <Text style={styles.hint}>
                        Hard safety guards (UI approval before merge, serial health-checked restarts, sign-in safety
                        checks, Autopilot draft-only) always stay enforced.
                      </Text>
                      <Text style={styles.sectionTitle}>Memory notes</Text>
                    </>
                  ) : null}
                  {notes.length === 0 ? (
                    <Text style={styles.empty}>
                      No notes yet. The coordinator saves the lasting preferences you confirm, and you can add one
                      below.
                    </Text>
                  ) : null}
                  {notes.map((entry, index) => (
                    <View key={`${index}:${entry}`} style={styles.noteRow}>
                      <Text style={styles.noteNumber}>{`${index + 1}.`}</Text>
                      <Text style={styles.noteText}>{entry}</Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove note ${index + 1}`}
                        hitSlop={8}
                        style={styles.noteRemove}
                        onPress={() => removeNote(index)}
                      >
                        <XGlyph size={14} color={appearance.muted} />
                      </Pressable>
                    </View>
                  ))}
                  <View style={styles.addRow}>
                    <TextInput
                      keyboardAppearance={appearance.light ? 'light' : 'dark'}
                      accessibilityLabel="New note"
                      style={[styles.input, styles.addInput]}
                      value={note}
                      onChangeText={setNote}
                      onSubmitEditing={addNote}
                      returnKeyType="done"
                      placeholder="A preference, decision or pitfall, in one line"
                      placeholderTextColor={appearance.muted}
                    />
                    <Pressable
                      accessibilityRole="button"
                      disabled={note.trim().length === 0}
                      style={({ pressed }) => [
                        styles.addButton,
                        pressed && styles.addButtonPressed,
                        note.trim().length === 0 ? styles.addButtonDisabled : null,
                      ]}
                      onPress={addNote}
                    >
                      <Text style={styles.addLabel}>Add</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.hint}>{CoordinatorNotesCopy.passedOn}</Text>
                </>
              ) : null}
              {visibleError !== null ? (
                <Text style={styles.error}>
                  <Masked text={visibleError} />
                </Text>
              ) : null}
              <DialogButtonPair>
                <DialogButton label="Cancel" kind="neutral" onPress={onCancel} />
                {showRetry ? (
                  <DialogButton label="Try again" kind="primary" onPress={startLoad} />
                ) : (
                  <DialogButton label="Save" kind="primary" busy={busy} disabled={!canSave} onPress={save} />
                )}
              </DialogButtonPair>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </KeyboardAvoidingContainer>
    </Modal>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  // The same card as the New Orchestrator sheet (NewCoordinatorSheet.tsx).
  keyboardFill: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: appearance.background,
    borderRadius: 12,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    maxHeight: '100%',
    overflow: 'hidden',
  },
  cardContent: {
    padding: 16,
  },
  title: {
    color: appearance.foreground,
    fontSize: 17,
    fontWeight: 'bold',
  },
  body: {
    color: appearance.muted,
    fontSize: 12,
    marginTop: 8,
    lineHeight: 17,
  },
  field: {
    marginTop: 14,
  },
  fieldLabel: {
    color: appearance.muted,
    fontSize: 12,
    marginBottom: 4,
  },
  hint: {
    color: appearance.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  input: {
    borderRadius: 8,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    backgroundColor: 'rgba(255,255,255,0.06)',
    color: appearance.foreground,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
  },
  multiline: {
    minHeight: 120,
    maxHeight: 260,
    textAlignVertical: 'top',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  loadingText: {
    color: appearance.muted,
    fontSize: 13,
  },
  empty: {
    color: appearance.muted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 14,
  },
  sectionTitle: {
    color: appearance.foreground,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 14,
  },
  ruleCard: {
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: appearance.card,
    gap: 6,
  },
  ruleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  triggerPill: {
    borderRadius: 6,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    backgroundColor: appearance.neutralFill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  newTriggerPill: {
    marginTop: 10,
  },
  triggerLabel: {
    color: appearance.foreground,
    fontSize: 12,
    fontWeight: '500',
  },
  pendingPill: {
    color: appearance.muted,
    fontSize: 11,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: appearance.card,
  },
  noteNumber: {
    color: appearance.muted,
    fontSize: 13,
    width: 20,
  },
  noteText: {
    flex: 1,
    color: appearance.foreground,
    fontSize: 14,
  },
  noteRemove: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  addInput: {
    flex: 1,
  },
  addButtonPressed: { backgroundColor: appearance.neutralFillPressed },
  addButtonDisabled: { opacity: 0.4 },
  addLabel: { color: appearance.foreground, fontSize: 14 },
  addButton: {
    borderRadius: 8,
    borderWidth: GhostexStrokeWidth,
    borderColor: 'transparent',
    backgroundColor: appearance.neutralFill,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  error: {
    color: appearance.muted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 14,
  },
});
