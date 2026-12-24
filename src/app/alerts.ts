/**
 * Audible/haptic alerts.
 * - Terminal bell (BEL from either native engine) routed per the
 *   "Alerts and hardware keys" setting: vibrate (haptics), beep (native app
 *   sound), or ignore. Throttled so bell storms cannot queue endless feedback.
 * - Attention notification sound: detects remote sessions TRANSITIONING into
 *   attention/done across inventory refreshes (never re-alerts on unchanged
 *   states or on the first snapshot) and plays the native attention sound when
 *   settings.doneNotificationSound is enabled: the Agent needs you sound when one of the sessions that entered
 *   waits on you (`attentionNeedsYou`), else the Agent finished sound (src/notifications/sounds.ts). Independent
 *   of the terminal bell.
 *   The sound goes through the gate agent notifications share
 *   (`announceAttentionTransitions` in `src/notifications/notify.ts`): when
 *   the computer names the attention's feed row (and announces that it does,
 *   capability `attentionNotificationId`), the event sounds once, whichever
 *   route announces it first; without that name the sound and the row's
 *   notification are separate announcements (`eventIdentity.ts`, rule 2), and
 *   since the sound usually comes first, the one-per-session limit then
 *   usually holds the row's notification back: the person gets the sound and
 *   the list row. Both share the same rate limit. A pass waits until the
 *   record of announced events has read what the last launch stored.
 */

import * as Haptics from 'expo-haptics';
import { AppState, Platform } from 'react-native';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { displayStatus } from '../contract/mobileSummary';
import { useInventoryStore } from '../inventory/store';
import { attentionAlerts, attentionNeedsYou } from '../notifications/attentionAlerts';
import { announcedEvents, attentionKey, type EventIdentity } from '../notifications/eventIdentity';
import { announceAttentionTransitions } from '../notifications/notify';
import { effectiveSound, soundFileBase } from '../notifications/sounds';
import { useSettingsStore } from '../settings/store';
import { sessionOnScreen } from '../terminal/zmxDisplay';
import { logAppEvent } from './appLog';

const BELL_THROTTLE_MS = 250;

/** Statuses whose *entry* should alert the user. */
const ALERT_STATUSES = new Set(['attention', 'done']);

let installed = false;
let lastBellAt = 0;
/** `${machineId}:${sessionId}` → last seen display status. */
const lastStatusBySession = new Map<string, string>();
/** Machines whose sessions have been observed at least once (no first-snapshot alerts). */
const observedMachines = new Set<string>();

function handleBell(): void {
  const { settings, hydrated } = useSettingsStore.getState();
  if (!hydrated || settings.bellBehavior === 'ignore') return;
  const now = Date.now();
  if (now - lastBellAt < BELL_THROTTLE_MS) return;
  lastBellAt = now;
  if (settings.bellBehavior === 'vibrate') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    return;
  }
  void GhostexNative.playAlertSound('bell').catch(() => undefined);
}

/** When the app last came back to the front (ms). */
let frontSince = 0;

/*
CDXC:Notifications 2026-12-24 WHY: on Android this list keeps refreshing while the app is in the background (the
ongoing notification's service), so its sound played there. Now a computer that took this phone's push registration
sends a notification with its own sound for the same event, and both would play. So for such a computer an event that
came while the app was not in front is left to its push, also when the list only shows it after the return.
*/
function leftToPush(machineId: string, enteredAt: string): boolean {
  if (Platform.OS !== 'android') return false;
  const { askedAt, enabled } = useSettingsStore.getState().settings.notifications;
  if (askedAt === undefined || !enabled || !announcedEvents.acceptsPush(machineId)) return false;
  return AppState.currentState !== 'active' || Date.parse(enteredAt) < frontSince;
}

function scanInventoryTransitions(): void {
  const inventories = useInventoryStore.getState().inventoriesByMachineId;
  const entered: EventIdentity[] = [];
  /** The `entered` events whose session waits on you: their pass plays the Agent needs you sound. */
  const needsYou = new Set<EventIdentity>();
  /** Sessions the list shows out of attention or no longer lists: their next attention is a new event. */
  const left: { machineId: string; sessionId: string }[] = [];

  for (const [machineId, inventory] of Object.entries(inventories)) {
    const summary = inventory.summary;
    if (!inventory.hasLoaded || inventory.fromCache || summary === null) continue;
    const firstSnapshot = !observedMachines.has(machineId);
    const seenKeys = new Set<string>();

    for (const session of summary.sessions) {
      const key = `${machineId}:${session.sessionId}`;
      seenKeys.add(key);
      const status = displayStatus(session);
      const previous = lastStatusBySession.get(key);
      lastStatusBySession.set(key, status);
      if (!ALERT_STATUSES.has(status)) left.push({ machineId, sessionId: session.sessionId });
      if (firstSnapshot || previous === undefined) continue;
      if (
        previous !== status &&
        ALERT_STATUSES.has(status) &&
        !ALERT_STATUSES.has(previous) &&
        attentionAlerts(useSettingsStore.getState().settings.attentionAlertsFor, session) &&
        !leftToPush(machineId, session.attentionEnteredAt)
      ) {
        // The list names no event kind; its attention is the feed row the computer names for it, else an event of
        // its own (`eventIdentity.ts`, rule 2). A row id from a computer that does not announce it is not used.
        const event: EventIdentity = {
          machineId,
          sessionId: session.sessionId,
          kind: null,
          rowId: summary.capabilities.attentionNotificationId ? session.attentionNotificationId : '',
          episode: attentionKey(session.attentionEventId, session.attentionEnteredAt),
        };
        entered.push(event);
        if (attentionNeedsYou(session)) needsYou.add(event);
      }
    }

    // Drop sessions that disappeared so a later reappearance is a fresh observation.
    for (const key of lastStatusBySession.keys()) {
      if (key.startsWith(`${machineId}:`) && !seenKeys.has(key)) {
        lastStatusBySession.delete(key);
        left.push({ machineId, sessionId: key.slice(machineId.length + 1) });
      }
    }
    observedMachines.add(machineId);
  }

  if (left.length === 0 && entered.length === 0) return;
  announceAttentionTransitions(left, entered, {
    announced: announcedEvents,
    soundOn: () => {
      const { settings, hydrated } = useSettingsStore.getState();
      return hydrated && settings.doneNotificationSound;
    },
    onScreen: sessionOnScreen,
    play: (sounded) => playAttentionSound(sounded.some((event) => needsYou.has(event)) ? 'needsYou' : 'finished'),
    log: logAppEvent,
  });
}

/**
 * Plays the attention sound once (for the events the pass announced): the chosen Agent needs you or Agent finished
 * sound, or the phone's standard chime when that is the choice.
 */
function playAttentionSound(kind: 'finished' | 'needsYou'): void {
  const base = soundFileBase(effectiveSound(kind, useSettingsStore.getState().settings));
  if (base === null) {
    void GhostexNative.playAlertSound('attention').catch(() => undefined);
    return;
  }
  void GhostexNative.playSound(base).catch(() => undefined);
}

/** Install once at app startup; subscriptions live for the app's lifetime. */
export function initAlerts(): void {
  if (installed) return;
  installed = true;
  GhostexNative.addListener('onTerminalBell', handleBell);
  useInventoryStore.subscribe(scanInventoryTransitions);
  frontSince = Date.now();
  AppState.addEventListener('change', (next) => {
    if (next === 'active') frontSince = Date.now();
  });
}
