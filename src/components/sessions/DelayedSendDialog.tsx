/**
 * Session Automations dialog, mirroring the shared gpui/web automation-card
 * design for terminal sessions. All Enter triggers dispatch through gxserver
 * to the connected desktop renderer that owns the automation runtime. Half folded like a laptop the card keeps
 * off the fold (`useFoldCardPlacement`).
 */

import { useMemo, useEffect, useRef, useState } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import { Modal, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import type { DelayedSendTrigger } from '../../commands/ghostexCli';
import { agentIconTint, resolveAgentArtId } from '../../contract/mobileSummary';
import { GhostexStrokeWidth } from '../../theme/palette';
import DateTimeWheelSheet from '../common/dialog/DateTimeWheelSheet';
import { useFoldCardPlacement } from '../common/foldAvoidance';
import KeyboardAvoidingContainer from '../common/keyboard/KeyboardAvoidingContainer';
import KeyboardAwareScrollView from '../common/keyboard/KeyboardAwareScrollView';
import { SwitchRow } from '../common/SwitchRow';
import { useHoldAutoReload } from '../../updates/reloadRestore';
import { formatDeadlineCountdown, remainingMsUntil, useNowTick } from './timerCountdown';
import SheetBackdrop from '../common/SheetBackdrop';

/** After a delay uses whole minutes; Specific time can leave a partial minute. */
export const DELAYED_SEND_MIN_DELAY_MS = 60_000;
export const DELAYED_SEND_MAX_DELAY_MS = 2_147_483_647;

export type DelayedSendDialogProps = {
  agentIcon: string;
  agentName: string;
  closeAfterDoneActive: boolean;
  /** False for an orchestrator, which never takes Close After Done: the switch is hidden. */
  supportsCloseAfterDone?: boolean;
  visible: boolean;
  sessionTitle: string;
  /** Countdown label of the armed timer, '' when none is known. */
  remainingLabel: string;
  /**
   * Absolute deadline of the armed timer, '' when none. Prefills the duration
   * fields from the time left (desktop parity) and keeps the "Enter sends in"
   * countdown ticking while the dialog is open.
   */
  delayedSendDeadlineAt: string;
  sendWhenAllProjectSessionsStopActive: boolean;
  sendWhenAgentStopsActive: boolean;
  onConfirm: (trigger: DelayedSendTrigger, delayMs: number) => void | Promise<void>;
  onCancelTimer: () => void | Promise<void>;
  onToggleCloseAfterDone: () => void | Promise<void>;
  onCancel: () => void;
};

function parseDurationPart(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) return Number.NaN;
  return parsed;
}

/**
 * Desktop durationPartsFromMs: whole hours and minutes, rounding an active
 * remainder up to the next minute so editing an existing timer cannot silently
 * shorten a sub-minute remainder.
 */
function durationPartsFromMs(delayMs: number): { hours: number; minutes: number } {
  const totalMinutes = Math.max(1, Math.ceil(delayMs / 60_000));
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
}

export default function DelayedSendDialog({
  agentIcon,
  agentName,
  closeAfterDoneActive,
  supportsCloseAfterDone = true,
  visible,
  sessionTitle,
  remainingLabel,
  delayedSendDeadlineAt,
  sendWhenAllProjectSessionsStopActive,
  sendWhenAgentStopsActive,
  onConfirm,
  onCancelTimer,
  onToggleCloseAfterDone,
  onCancel,
}: DelayedSendDialogProps) {
  const appearance = useAppearance();
  useHoldAutoReload(visible, 'delayed-send');
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('5');
  const [specificTime, setSpecificTime] = useState(() => new Date());
  // Delayed Send's own date and time picker (`DateTimeWheelSheet`), drawn inside this dialog's Modal.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sendEnterEnabled, setSendEnterEnabled] = useState(true);
  const [closeAfterDoneEnabled, setCloseAfterDoneEnabled] = useState(closeAfterDoneActive);
  const [trigger, setTrigger] = useState<DelayedSendTrigger | 'specificTime'>('allAgentsStop');
  /**
   * CDXC:DelayedSend 2026-11-11 DECISION:
   * Issue #546: seed the form once each time the dialog opens, like the desktop
   * modal. The countdown label and deadline refresh while a send is armed, and
   * re-seeding on each refresh snapped a just-picked Specific time back to After
   * a delay and reset the fields the user was editing.
   * SEE-ALSO: apps/desktop/src/app/window/delayed_send_modal.rs
   */
  const seededForOpenRef = useRef(false);
  useEffect(() => {
    if (!visible) {
      seededForOpenRef.current = false;
      return;
    }
    if (seededForOpenRef.current) return;
    seededForOpenRef.current = true;
    const remainingMs = remainingMsUntil(delayedSendDeadlineAt, Date.now());
    const duration = remainingMs > 0 ? durationPartsFromMs(remainingMs) : undefined;
    setHours(String(duration?.hours ?? 0));
    setMinutes(String(duration?.minutes ?? 5));
    setSpecificTime(new Date(Math.ceil((Date.now() + (remainingMs || 5 * 60_000)) / 60_000) * 60_000));
    setPickerOpen(false);
    setSendEnterEnabled(true);
    setCloseAfterDoneEnabled(closeAfterDoneActive);
    const hasArmedTimer = delayedSendDeadlineAt.length > 0 || remainingLabel.length > 0;
    /**
     * CDXC:DelayedSend 2026-09-19 DECISION:
     * User: the default Delayed Send trigger is When all agents finish.
     * An already armed send still reopens on its own trigger.
     * SEE-ALSO: packages/core-ui/delayed-send-modal.tsx, apps/desktop/src/app/window/delayed_send_modal.rs
     */
    setTrigger(
      sendWhenAllProjectSessionsStopActive
        ? 'allAgentsStop'
        : sendWhenAgentStopsActive
          ? 'agentStops'
          : hasArmedTimer
            ? 'afterDelay'
            : 'allAgentsStop',
    );
  }, [
    closeAfterDoneActive,
    delayedSendDeadlineAt,
    remainingLabel,
    sendWhenAgentStopsActive,
    sendWhenAllProjectSessionsStopActive,
    visible,
  ]);

  // The daemon's label is a snapshot from the last poll; tick the countdown from
  // the phone clock while a deadline is known, like the desktop sidebar row.
  const nowMs = useNowTick(visible && (delayedSendDeadlineAt.length > 0 || trigger === 'specificTime'));
  const liveCountdown = formatDeadlineCountdown(delayedSendDeadlineAt, nowMs);
  const liveRemainingLabel = liveCountdown.length > 0 ? liveCountdown : remainingLabel;

  /**
   * CDXC:DelayedSend 2026-09-16 DECISION:
   * User: add Specific time to the GPUI, React, and React Native Session Automations dialogs, converting the chosen local time to the existing After a delay wait on Save.
   */
  const delayMs =
    trigger === 'specificTime'
      ? specificTime.getTime() - nowMs
      : parseDurationPart(hours) * 3_600_000 + parseDurationPart(minutes) * 60_000;
  const isValidDelay =
    Number.isFinite(delayMs) &&
    delayMs >= (trigger === 'specificTime' ? 1 : DELAYED_SEND_MIN_DELAY_MS) &&
    delayMs <= DELAYED_SEND_MAX_DELAY_MS;
  const hasStatusTrigger = trigger !== 'afterDelay' && trigger !== 'specificTime';
  const hasActiveTimer =
    delayedSendDeadlineAt.length > 0 ||
    remainingLabel.length > 0 ||
    sendWhenAgentStopsActive ||
    sendWhenAllProjectSessionsStopActive;
  const closeAfterDoneChanged = closeAfterDoneEnabled !== closeAfterDoneActive;
  const canSave = sendEnterEnabled ? hasStatusTrigger || isValidDelay : hasActiveTimer || closeAfterDoneChanged;
  const trimmedTitle = sessionTitle.trim();
  const sessionTargetLabel = trimmedTitle.length > 0 ? trimmedTitle : 'Current agent session';
  const targetIconId = resolveAgentArtId(agentIcon, agentName);
  const TargetIcon = AGENT_ICONS[targetIconId] ?? AGENT_ICONS.terminal;

  const saveChanges = async (): Promise<void> => {
    if (!canSave) return;
    const submittedDelayMs = trigger === 'specificTime' ? specificTime.getTime() - Date.now() : delayMs;
    if (sendEnterEnabled && trigger === 'specificTime') {
      if (submittedDelayMs <= 0 || submittedDelayMs > DELAYED_SEND_MAX_DELAY_MS) return;
    }
    // Send first so waiting for another setting to save cannot shift the chosen time.
    if (sendEnterEnabled) {
      await onConfirm(trigger === 'specificTime' ? 'afterDelay' : trigger, submittedDelayMs);
    } else if (hasActiveTimer) {
      await onCancelTimer();
    }
    if (closeAfterDoneChanged) {
      await onToggleCloseAfterDone();
    }
    onCancel();
  };

  const placement = useFoldCardPlacement({ avoidsKeyboard: true, belowSafeAreaTop: true });
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={pickerOpen ? () => setPickerOpen(false) : onCancel}
    >
      <KeyboardAvoidingContainer safeAreaTop style={styles.keyboardFill}>
        <View style={[styles.backdrop, placement.style]}>
          <SheetBackdrop onPress={onCancel} hasCloseButton />
          <View style={styles.card} onLayout={placement.onCardLayout}>
            <KeyboardAwareScrollView contentContainerStyle={styles.cardContent}>
              <Text style={styles.title}>Session Automations</Text>
              <Text style={styles.body}>Configure automations for this agent session.</Text>
              <View style={styles.sessionTarget}>
                <TargetIcon size={14} color={agentIconTint(targetIconId)} />
                <Text numberOfLines={1} style={styles.sessionTargetTitle}>
                  <Masked text={sessionTargetLabel} />
                </Text>
              </View>
              <View style={styles.automationStack}>
                <View style={styles.automationCard}>
                  <SwitchRow
                    value={sendEnterEnabled}
                    onValueChange={setSendEnterEnabled}
                    label="Send Enter automation"
                    style={styles.automationHeader}
                  >
                    <View style={styles.automationCopy}>
                      <Text style={styles.automationTitle}>Send Enter</Text>
                      <Text style={styles.automationDescription}>
                        {!sendEnterEnabled
                          ? 'No Enter keypress will be scheduled.'
                          : sendWhenAllProjectSessionsStopActive
                            ? 'Active when all agents finish working.'
                            : sendWhenAgentStopsActive
                              ? 'Active when this agent finishes working.'
                              : liveRemainingLabel.length > 0
                                ? `Active. Enter sends in ${liveRemainingLabel}.`
                                : 'Press Enter later using the selected trigger.'}
                      </Text>
                    </View>
                    <Switch
                      accessibilityLabel="Send Enter automation"
                      value={sendEnterEnabled}
                      onValueChange={setSendEnterEnabled}
                      trackColor={{ false: appearance.cardActive, true: appearance.accent }}
                      thumbColor={appearance.foreground}
                    />
                  </SwitchRow>
                  {sendEnterEnabled ? (
                    <View style={styles.automationContent}>
                      <Text style={styles.fieldLabel}>Trigger</Text>
                      <View accessibilityRole="radiogroup" style={styles.triggerOptions}>
                        {(
                          [
                            ['afterDelay', 'After a delay'],
                            ['specificTime', 'Specific time'],
                            ['agentStops', 'When this agent finishes'],
                            ['allAgentsStop', 'When all agents finish'],
                          ] as const
                        ).map(([value, label]) => {
                          const selected = trigger === value;
                          return (
                            <Pressable
                              key={value}
                              accessibilityRole="radio"
                              accessibilityState={{ selected }}
                              style={[styles.triggerOption, selected ? styles.triggerOptionSelected : null]}
                              onPress={() => {
                                setTrigger(value);
                                setPickerOpen(false);
                              }}
                            >
                              <View style={[styles.radio, selected ? styles.radioSelected : null]}>
                                {selected ? <View style={styles.radioDot} /> : null}
                              </View>
                              <Text style={[styles.triggerLabel, selected ? styles.triggerLabelSelected : null]}>
                                {label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <View style={styles.triggerDetailSlot}>
                        {trigger === 'afterDelay' ? (
                          <View style={styles.durationRow}>
                            <View style={styles.durationField}>
                              <Text style={styles.fieldLabel}>Hours</Text>
                              <TextInput
                                keyboardAppearance={appearance.light ? 'light' : 'dark'}
                                accessibilityLabel="Hours"
                                style={styles.input}
                                keyboardType="number-pad"
                                value={hours}
                                onChangeText={setHours}
                                selectTextOnFocus
                              />
                            </View>
                            <View style={styles.durationField}>
                              <Text style={styles.fieldLabel}>Minutes</Text>
                              <TextInput
                                keyboardAppearance={appearance.light ? 'light' : 'dark'}
                                accessibilityLabel="Minutes"
                                autoFocus
                                style={styles.input}
                                keyboardType="number-pad"
                                value={minutes}
                                onChangeText={setMinutes}
                                selectTextOnFocus
                              />
                            </View>
                          </View>
                        ) : trigger === 'specificTime' ? (
                          <View>
                            <View style={styles.durationRow}>
                              <View style={styles.durationField}>
                                <Text style={styles.fieldLabel}>Date</Text>
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel="Choose date"
                                  style={styles.input}
                                  onPress={() => setPickerOpen(true)}
                                >
                                  <Text style={styles.dateTimeValue}>{specificTime.toLocaleDateString()}</Text>
                                </Pressable>
                              </View>
                              <View style={styles.durationField}>
                                <Text style={styles.fieldLabel}>Time</Text>
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel="Choose time"
                                  style={styles.input}
                                  onPress={() => setPickerOpen(true)}
                                >
                                  <Text style={styles.dateTimeValue}>
                                    {specificTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </Text>
                                </Pressable>
                              </View>
                            </View>
                            <Text style={styles.triggerDescription}>
                              {isValidDelay ? 'Uses your local time.' : 'Choose a future date and time within 24 days.'}
                            </Text>
                          </View>
                        ) : (
                          <Text style={styles.triggerDescription}>
                            {trigger === 'agentStops'
                              ? 'Ghostex will send Enter automatically after this agent finishes working and remains idle for 10 seconds.'
                              : 'Ghostex will send Enter automatically after every agent in this project finishes working and remains idle for 10 seconds.'}
                          </Text>
                        )}
                      </View>
                    </View>
                  ) : null}
                </View>
                {supportsCloseAfterDone ? (
                  <View style={styles.automationCard}>
                    <SwitchRow
                      value={closeAfterDoneEnabled}
                      onValueChange={setCloseAfterDoneEnabled}
                      label="Close session after Done"
                      style={styles.automationHeader}
                    >
                      <View style={styles.automationCopy}>
                        <Text style={styles.automationTitle}>Close session after Done</Text>
                        <Text numberOfLines={1} style={styles.automationDescription}>
                          Closes this terminal 3 minutes after Done.
                        </Text>
                      </View>
                      <Switch
                        accessibilityLabel="Close session after Done"
                        value={closeAfterDoneEnabled}
                        onValueChange={setCloseAfterDoneEnabled}
                        trackColor={{ false: appearance.cardActive, true: appearance.accent }}
                        thumbColor={appearance.foreground}
                      />
                    </SwitchRow>
                  </View>
                ) : null}
              </View>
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
                  onPress={() => void saveChanges()}
                >
                  <Text style={styles.primaryLabel}>Save changes</Text>
                </Pressable>
              </View>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </KeyboardAvoidingContainer>
      <DateTimeWheelSheet
        inline
        visible={visible && pickerOpen}
        title="Send at"
        value={specificTime}
        min={new Date(nowMs)}
        max={new Date(nowMs + DELAYED_SEND_MAX_DELAY_MS)}
        onSet={(picked) => {
          setSpecificTime(picked);
          setPickerOpen(false);
        }}
        onCancel={() => setPickerOpen(false)}
      />
    </Modal>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  // The dim sits on the keyboard-avoiding layer so it also covers the strip the keyboard leaves while it slides away.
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
  sessionTarget: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    marginTop: 7,
  },
  sessionTargetTitle: {
    color: appearance.foreground,
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  automationStack: {
    gap: 12,
    marginTop: 16,
  },
  automationCard: {
    backgroundColor: appearance.card,
    borderColor: appearance.border,
    borderRadius: 8,
    borderWidth: GhostexStrokeWidth,
    overflow: 'hidden',
  },
  automationHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    padding: 14,
  },
  automationCopy: {
    flex: 1,
    gap: 4,
  },
  automationTitle: {
    color: appearance.foreground,
    fontSize: 14,
    fontWeight: '600',
  },
  automationDescription: {
    color: appearance.muted,
    fontSize: 12,
    lineHeight: 17,
  },
  automationContent: {
    borderColor: appearance.border,
    borderTopWidth: GhostexStrokeWidth,
    gap: 8,
    padding: 14,
  },
  triggerOptions: {
    gap: 6,
  },
  triggerOption: {
    alignItems: 'center',
    backgroundColor: appearance.input,
    borderColor: appearance.border,
    borderRadius: 8,
    borderWidth: GhostexStrokeWidth,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  triggerOptionSelected: {
    borderColor: appearance.accent,
    backgroundColor: appearance.cardActive,
  },
  triggerLabel: {
    color: appearance.muted,
    fontSize: 14,
  },
  triggerLabelSelected: {
    color: appearance.foreground,
    fontWeight: '600',
  },
  radio: {
    alignItems: 'center',
    borderColor: appearance.muted,
    borderRadius: 7,
    borderWidth: GhostexStrokeWidth,
    height: 14,
    justifyContent: 'center',
    width: 14,
  },
  radioSelected: {
    borderColor: appearance.accent,
  },
  radioDot: {
    backgroundColor: appearance.accent,
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  durationRow: {
    flexDirection: 'row',
    gap: 12,
  },
  triggerDetailSlot: {
    minHeight: 112,
    justifyContent: 'center',
  },
  triggerDescription: {
    color: appearance.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  durationField: {
    flex: 1,
  },
  fieldLabel: {
    color: appearance.muted,
    fontSize: 12,
    marginBottom: 4,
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
  dateTimeValue: {
    color: appearance.foreground,
    fontSize: 15,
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
