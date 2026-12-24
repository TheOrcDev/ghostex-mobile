/**
 * The phone's Goal & Instructions and Memory editors for an orchestrator, opened from its row's
 * long-press menu. Same fields and copy as the desktop's native editors
 * (apps/desktop/src/app/window/coordinator_details_modal.rs): both edit a local copy and save it in
 * one `ghostex coordinator edit` (Memory sends the whole list), so Cancel leaves everything as it
 * was. Half folded like a laptop the card keeps off the fold (`useFoldCardPlacement`).
 *
 * SEE-ALSO: the user's decision on `coordinator_rows` in packages/gx-core/src/sidebar_menu/session.rs.
 */

import { useMemo, useEffect, useState } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useFoldCardPlacement } from '../../components/common/foldAvoidance';
import KeyboardAvoidingContainer from '../../components/common/keyboard/KeyboardAvoidingContainer';
import KeyboardAwareScrollView from '../../components/common/keyboard/KeyboardAwareScrollView';
import SheetBackdrop from '../../components/common/SheetBackdrop';
import { XGlyph } from '../../components/sessions/icons';
import { GhostexStrokeWidth } from '../../theme/palette';
import { Masked } from '../../broadcast/Masked';
import { CoordinatorNotesCopy } from '../../copy';
import { useHoldAutoReload } from '../../updates/reloadRestore';

export type StandingRuleTrigger =
  | 'always'
  | 'after-merge'
  | 'after-done'
  | 'after-approval'
  | 'before-done'
  | 'when-unowned';

export type StandingRule = {
  id: string;
  when: StandingRuleTrigger;
  text: string;
  confirmed: boolean;
  confirmTag?: string;
};

const STANDING_TRIGGERS: { key: StandingRuleTrigger; label: string }[] = [
  { key: 'always', label: 'Always' },
  { key: 'after-merge', label: 'After merge to main' },
  { key: 'after-done', label: 'After any task finishes' },
  { key: 'after-approval', label: 'After your approval' },
  { key: 'before-done', label: 'Before marking done' },
  { key: 'when-unowned', label: 'When a task sits unowned' },
];

function normalizeTrigger(raw: unknown): StandingRuleTrigger {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  const hit = STANDING_TRIGGERS.find((t) => t.key === s);
  return hit ? hit.key : 'always';
}

function triggerLabel(when: StandingRuleTrigger): string {
  return STANDING_TRIGGERS.find((t) => t.key === when)?.label ?? 'Always';
}

function nextTrigger(when: StandingRuleTrigger): StandingRuleTrigger {
  const idx = STANDING_TRIGGERS.findIndex((t) => t.key === when);
  return STANDING_TRIGGERS[(idx + 1) % STANDING_TRIGGERS.length]!.key;
}

export type CoordinatorDetailsMode = 'goal' | 'memory';

export type CoordinatorDetails = {
  title: string;
  goal: string;
  instructions: string;
  notes: string[];
  standingRules: StandingRule[];
  hasStandingRules: boolean;
};

export type CoordinatorDetailsEdit = {
  goal?: string;
  instructions?: string;
  notes?: string[];
  standingRules?: StandingRule[];
};

/** The `coordinator` object of `ghostex coordinator status --json`. */
export function parseCoordinatorDetails(json: unknown): CoordinatorDetails {
  const root = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
  const coordinator =
    typeof root.coordinator === 'object' && root.coordinator !== null
      ? (root.coordinator as Record<string, unknown>)
      : {};
  const text = (key: string): string => (typeof coordinator[key] === 'string' ? (coordinator[key] as string) : '');
  const memory = Array.isArray(coordinator.memory) ? coordinator.memory : [];
  const hasStandingRules = Array.isArray(coordinator.standingRules);
  const rawRules = hasStandingRules ? (coordinator.standingRules as unknown[]) : [];
  const standingRules: StandingRule[] = rawRules.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const obj = entry as Record<string, unknown>;
    const body = typeof obj.text === 'string' ? obj.text.trim() : '';
    if (body.length === 0) return [];
    return [
      {
        id: typeof obj.id === 'string' ? obj.id : '',
        when: normalizeTrigger(obj.when),
        text: body,
        confirmed: obj.confirmed !== false,
        confirmTag: typeof obj.confirmTag === 'string' ? obj.confirmTag : undefined,
      },
    ];
  });
  return {
    title: text('title'),
    goal: text('goal'),
    instructions: text('instructions'),
    notes: memory.flatMap((note) => {
      const value = typeof note === 'object' && note !== null ? (note as Record<string, unknown>).text : undefined;
      return typeof value === 'string' ? [value] : [];
    }),
    standingRules,
    hasStandingRules,
  };
}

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

export type CoordinatorDetailsSheetProps = {
  mode: CoordinatorDetailsMode;
  load: () => Promise<CoordinatorDetails>;
  /** Saves and resolves when the computer answered; a rejection keeps the sheet open with the error. */
  onSave: (edit: CoordinatorDetailsEdit) => Promise<void>;
  onCancel: () => void;
};

export default function CoordinatorDetailsSheet({ mode, load, onSave, onCancel }: CoordinatorDetailsSheetProps) {
  useHoldAutoReload(true, 'coordinator-details');
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [details, setDetails] = useState<CoordinatorDetails | null>(null);
  const [goal, setGoal] = useState('');
  const [instructions, setInstructions] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [rules, setRules] = useState<StandingRule[]>([]);
  const [ruleWhen, setRuleWhen] = useState<StandingRuleTrigger>('always');
  const [ruleText, setRuleText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    load().then(
      (loaded) => {
        if (cancelled) return;
        setDetails(loaded);
        setGoal(loaded.goal);
        setInstructions(loaded.instructions);
        setNotes(loaded.notes);
        setRules(loaded.standingRules);
      },
      (loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : String(loadError));
      },
    );
    return () => {
      cancelled = true;
    };
    // Read once per opening of the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addNote = (): void => {
    setNotes(withNote(notes, note));
    setNote('');
  };

  const addRule = (): void => {
    setRules(withRule(rules, ruleWhen, ruleText));
    setRuleText('');
  };

  const save = (): void => {
    if (details === null || busy) return;
    setBusy(true);
    setError(null);
    // A note or rule typed but not added yet is saved too, rather than dropped silently.
    const edit: CoordinatorDetailsEdit =
      mode === 'goal'
        ? { goal: goal.trim(), instructions: instructions.trim() }
        : {
            notes: withNote(notes, note),
            ...(details.hasStandingRules ? { standingRules: withRule(rules, ruleWhen, ruleText) } : {}),
          };
    onSave(edit).catch((saveError: unknown) => {
      setBusy(false);
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    });
  };

  const name = details !== null && details.title.length > 0 ? details.title : 'this coordinator';
  const canSave = details !== null && !busy;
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
                <Masked text={name} />
                {mode === 'goal' ? ' works toward, and the rules its threads follow.' : ' remembers.'}
              </Text>
              {details === null && error === null ? (
                <ActivityIndicator style={styles.loading} color={appearance.muted} />
              ) : null}
              {details !== null && mode === 'goal' ? (
                <>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Goal</Text>
                    <TextInput
                      keyboardAppearance={appearance.light ? 'light' : 'dark'}
                      accessibilityLabel="Goal"
                      style={styles.input}
                      value={goal}
                      onChangeText={setGoal}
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
                      onChangeText={setInstructions}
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
              {details !== null && mode === 'memory' ? (
                <>
                  {details.hasStandingRules ? (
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
                              onPress={() =>
                                setRules(
                                  rules.map((r, pos) => (pos === index ? { ...r, when: nextTrigger(r.when) } : r)),
                                )
                              }
                            >
                              <Text style={styles.triggerLabel}>{`When: ${triggerLabel(entry.when)}`}</Text>
                            </Pressable>
                            {!entry.confirmed ? <Text style={styles.pendingPill}>Pending confirm</Text> : null}
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Remove standing rule ${index + 1}`}
                              hitSlop={8}
                              style={styles.noteRemove}
                              onPress={() => setRules(rules.filter((_, pos) => pos !== index))}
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
                            pressed && styles.cancelButtonPressed,
                            ruleText.trim().length === 0 ? styles.buttonDisabled : null,
                          ]}
                          onPress={addRule}
                        >
                          <Text style={styles.cancelLabel}>Add</Text>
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
                        onPress={() => setNotes(notes.filter((_, position) => position !== index))}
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
                        pressed && styles.cancelButtonPressed,
                        note.trim().length === 0 ? styles.buttonDisabled : null,
                      ]}
                      onPress={addNote}
                    >
                      <Text style={styles.cancelLabel}>Add</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.hint}>{CoordinatorNotesCopy.passedOn}</Text>
                </>
              ) : null}
              {error !== null ? (
                <Text style={styles.error}>
                  <Masked text={error} />
                </Text>
              ) : null}
              <View style={styles.buttonRow}>
                <Pressable
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.cancelButton, pressed && styles.cancelButtonPressed]}
                  onPress={onCancel}
                >
                  <Text style={styles.cancelLabel}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={!canSave}
                  style={[styles.primaryButton, !canSave ? styles.buttonDisabled : null]}
                  onPress={save}
                >
                  {busy ? (
                    <ActivityIndicator color={appearance.foreground} />
                  ) : (
                    <Text style={styles.primaryLabel}>Save</Text>
                  )}
                </Pressable>
              </View>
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
  loading: {
    marginTop: 16,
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
  buttonRow: {
    flexDirection: 'row',
    marginTop: 16,
    gap: 8,
  },
  primaryButton: {
    flex: 1,
    borderRadius: 8,
    backgroundColor: appearance.primaryFill,
    alignItems: 'center',
    paddingVertical: 10,
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  primaryLabel: {
    color: appearance.foreground,
    fontSize: 14,
    fontWeight: '600',
  },
  cancelButton: {
    flex: 1,
    borderRadius: 8,
    backgroundColor: appearance.neutralFill,
    alignItems: 'center',
    paddingVertical: 10,
  },
  cancelButtonPressed: {
    backgroundColor: appearance.neutralFillPressed,
  },
  cancelLabel: {
    color: appearance.foreground,
    fontSize: 14,
  },
});
