/**
 * Pure state machine for the remote screen phone keyboard.
 * Modifier states (decided on finger lift, never colour-only — words `1×`, `LOCK`, `HELD` stand below):
 * - Tap -> `oneShot` (`1×`, blue): ends after the next key or pointer click, or another tap.
 * - Hold 450 ms, press nothing else -> `locked` (`LOCK`, purple): ends on another tap or Release all.
 * - Hold and press a key or click something else -> `held` (`HELD`, amber): ends when the finger lifts.
 * - Neutral: idle.
 * Key guarantees:
 * - Lazy modifier dispatch: a modifier is sent down ONLY with the first key or pointer click it is for
 *   (a bare Windows or Alt press opens the Start menu / menu bar on the remote host).
 * - Multi-step chords work seamlessly: hold ⌘, tap Tab 3 times, lift -> ⌘ stays down across all 3 Tabs
 *   and releases cleanly when the finger lifts, leaving nothing held.
 * - Dangerous shortcuts (⌘Q, ⌘W, ⌥⌘Esc, ⌃⌘Q, Alt+F4, Super+L) open confirmation regardless of how
 *   they were entered on screen (strip, panel, or armed modifier + software keyboard letter).
 *   Cancel sends nothing and releases waiting modifiers. ⌘W asks once per session.
 * - Automatic release on rotation, backgrounding, disconnect, display switch, or when the computer stops taking input.
 * Free of React Native UI dependencies so it runs directly under `bun test`.
 */

import { RemoteScreenKeyboardCopy } from './copy';
import type { KeyChordTransport, VoxlKeyHostEvent } from './keyBridge';
import {
  applyShiftToKeysym,
  charKeysym,
  dangerousShortcutForAction,
  matchDangerousShortcut,
  MODIFIER_KEYSYMS,
  MODIFIER_ORDER,
  modifierIdFromKeysym,
  modifierLabel,
  modifiersForOs,
  primaryShortcutModifier,
  type DangerousShortcutKind,
  type DangerousShortcutSpec,
  type ModifierId,
  type RemoteHostOs,
} from './keysyms';

export const MODIFIER_LOCK_HOLD_MS = 450;
export const KEY_REPEAT_DELAY_MS = 350;
export const KEY_REPEAT_INTERVAL_MS = 50;
/** Minimum visible highlight duration for a short tap on the immediate macOS `fn` key. */
export const FN_TAP_FLASH_MS = 140;

export type ModifierVisualState = 'neutral' | 'oneShot' | 'locked' | 'held' | 'pressed';

export type AutoReleaseReason = 'rotate' | 'background' | 'disconnect' | 'displayChange' | 'cannotControl';
export type ReleaseReason = 'user' | 'host' | AutoReleaseReason;

export type PendingShortcutConfirm = {
  spec: DangerousShortcutSpec;
};

export type HeldModifierChip = {
  modifier: ModifierId;
  state: 'oneShot' | 'locked' | 'held';
  label: string;
  tag: '1×' | 'LOCK' | 'HELD';
};

export type KeyChordSnapshot = {
  os: RemoteHostOs;
  /** Whether the connected computer supports forwarding `fn` / Globe (`remoteScreenFnKey`). */
  fnKeySupported: boolean;
  modifiers: Readonly<Record<ModifierId, ModifierVisualState>>;
  /** Regular keys currently held down on the phone UI. */
  pressedKeysyms: readonly number[];
  /** Active modifiers shown in HeldKeysRibbon when the keyboard is closed. */
  stillHeld: readonly HeldModifierChip[];
  /** Whether any modifier or regular key is currently armed or pressed. */
  hasActiveKeys: boolean;
  /** Whether a dangerous shortcut is waiting for confirmation. */
  pendingConfirm: PendingShortcutConfirm | null;
  /** Live hint text for the top of SpecialKeysDeck. */
  hint: string;
};

export type KeyChordHaptics = {
  click: () => void;
  lock: () => void;
};

export type KeyChordControllerOptions = {
  transport: KeyChordTransport;
  os?: RemoteHostOs;
  /** Whether the connected computer announces `remoteScreenFnKey` (defaults true for standalone/tests). */
  fnKeySupported?: boolean;
  haptics?: KeyChordHaptics;
  hapticsEnabled?: () => boolean;
  /** Called when an automatic interruption (rotate/background/disconnect/display/cannotControl) released held keys. */
  onAutoReleased?: (reason: AutoReleaseReason) => void;
};

type InternalModifier = {
  state: ModifierVisualState;
  fingerDown: boolean;
  previousState: 'neutral' | 'oneShot' | 'locked';
  usedWhileDown: boolean;
  sentDownOnHost: boolean;
  lockTimer: ReturnType<typeof setTimeout> | null;
};

type PendingConfirmAction = {
  spec: DangerousShortcutSpec;
  execute: () => void;
};

const NOOP_HAPTICS: KeyChordHaptics = {
  click: () => undefined,
  lock: () => undefined,
};

function createInternalModifier(): InternalModifier {
  return {
    state: 'neutral',
    fingerDown: false,
    previousState: 'neutral',
    usedWhileDown: false,
    sentDownOnHost: false,
    lockTimer: null,
  };
}

function stateTag(state: 'oneShot' | 'locked' | 'held'): '1×' | 'LOCK' | 'HELD' {
  switch (state) {
    case 'oneShot':
      return '1×';
    case 'locked':
      return 'LOCK';
    case 'held':
      return 'HELD';
  }
}

function isHeldState(state: ModifierVisualState): state is 'oneShot' | 'locked' | 'held' {
  return state === 'oneShot' || state === 'locked' || state === 'held';
}

export class KeyChordController {
  private readonly transport: KeyChordTransport;
  private readonly haptics: KeyChordHaptics;
  private readonly hapticsEnabled: () => boolean;
  private readonly onAutoReleased?: (reason: AutoReleaseReason) => void;

  private os: RemoteHostOs;
  private fnKeySupported: boolean;
  private readonly mods: Record<ModifierId, InternalModifier> = {
    fn: createInternalModifier(),
    ctrl: createInternalModifier(),
    alt: createInternalModifier(),
    meta: createInternalModifier(),
    shift: createInternalModifier(),
  };
  private readonly pressedRegularKeys = new Set<number>();
  private readonly regularKeyActualKeysym = new Map<number, number>();
  private repeatKey: number | null = null;
  private repeatDelay: ReturnType<typeof setTimeout> | null = null;
  private repeatInterval: ReturnType<typeof setInterval> | null = null;
  private fnPressInAt = -Infinity;
  private fnFlashTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingConfirmAction: PendingConfirmAction | null = null;
  private cmdWConfirmedThisSession = false;
  private lastArmedKey = '';
  private readonly listeners = new Set<() => void>();
  private snapshot: KeyChordSnapshot;

  constructor(options: KeyChordControllerOptions) {
    this.transport = options.transport;
    this.os = options.os ?? 'macos';
    this.fnKeySupported = options.fnKeySupported ?? true;
    this.haptics = options.haptics ?? NOOP_HAPTICS;
    this.hapticsEnabled = options.hapticsEnabled ?? (() => true);
    this.onAutoReleased = options.onAutoReleased;
    this.snapshot = this.buildSnapshot();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): KeyChordSnapshot => this.snapshot;

  setOs(os: RemoteHostOs): void {
    if (this.os === os) return;
    this.os = os;
    if (os !== 'macos') {
      this.resetFnState();
    }
    this.emit();
  }

  setFnKeySupported(supported: boolean): void {
    if (this.fnKeySupported === supported) return;
    this.fnKeySupported = supported;
    if (!supported) {
      this.resetFnState();
    }
    this.emit();
  }

  private resetFnState(): void {
    this.clearFnFlashTimer();
    const fnEntry = this.mods.fn;
    this.clearLockTimer(fnEntry);
    fnEntry.fingerDown = false;
    fnEntry.usedWhileDown = false;
    this.releaseModifierOnHost('fn');
    fnEntry.state = 'neutral';
    this.syncArmedModifiers();
  }

  /**
   * Finger touches down on a modifier key (`fn`, `⌃`, `⌥`, `⌘`, `⇧`).
   *
   * CDXC:RemoteScreen 2026-12-22 WHY: On macOS, `fn` / Globe is an immediate real key, not a
   * lazy 1×/LOCK modifier: finger down sends `fn` down on the Mac at once and finger up sends `fn`
   * up at once. Single-press dictation apps (such as Raycast) start and stop on one tap, push-to-talk
   * dictation ends the instant the finger lifts, two taps send two presses with no waiting window,
   * and an armed `fn` after a tap must never turn the next typed letter into `fn`+letter. Holding
   * `fn` while pressing another key or clicking still transitions to `HELD` for `fn` chords.
   */
  modifierPressIn(id: ModifierId): void {
    if (id === 'fn' && (this.os !== 'macos' || !this.fnKeySupported)) return;
    const entry = this.mods[id];
    if (entry.fingerDown) return;
    this.clearLockTimer(entry);
    this.tick('click');

    if (id === 'fn') {
      this.clearFnFlashTimer();
      this.fnPressInAt = Date.now();
      entry.fingerDown = true;
      entry.previousState = 'neutral';
      entry.usedWhileDown = false;
      entry.state = 'pressed';
      if (!entry.sentDownOnHost) {
        this.transport.sendKeyDown(MODIFIER_KEYSYMS.fn);
        entry.sentDownOnHost = true;
      }
      this.syncArmedModifiers();
      this.emit();
      return;
    }

    entry.fingerDown = true;
    entry.previousState = entry.state === 'held' || entry.state === 'pressed' ? 'neutral' : entry.state;
    entry.usedWhileDown = false;

    // Only arm the 450 ms lock timer when starting from neutral or oneShot.
    // Holding an already-locked modifier keeps it locked until a tap unlocks it.
    if (entry.previousState !== 'locked') {
      entry.lockTimer = setTimeout(() => {
        entry.lockTimer = null;
        if (!entry.fingerDown || entry.usedWhileDown) return;
        entry.state = 'locked';
        this.tick('lock');
        this.syncArmedModifiers();
        this.emit();
      }, MODIFIER_LOCK_HOLD_MS);
    }

    // Arm lazily for pointer clicks/drags and soft keys while the finger is down,
    // WITHOUT sending `keyDown` to the remote host yet.
    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * Finger lifts off a modifier key. Decides final state (`1×`, `LOCK`, or release after `HELD`);
   * macOS `fn` is an immediate key and releases on lift without entering `1×` or `LOCK`.
   */
  modifierPressOut(id: ModifierId): void {
    const entry = this.mods[id];
    if (!entry.fingerDown) return;
    this.clearLockTimer(entry);
    entry.fingerDown = false;

    if (id === 'fn') {
      const wasChord = entry.usedWhileDown || entry.state === 'held';
      entry.usedWhileDown = false;
      this.releaseModifierOnHost('fn');
      const elapsed = Date.now() - this.fnPressInAt;
      if (!wasChord && elapsed < FN_TAP_FLASH_MS) {
        // Keep the key lit briefly so a short dictation tap still gives clear visual feedback
        // without leaving `fn` armed or held on the Mac.
        entry.state = 'pressed';
        this.clearFnFlashTimer();
        this.fnFlashTimer = setTimeout(() => {
          this.fnFlashTimer = null;
          if (!this.mods.fn.fingerDown && this.mods.fn.state === 'pressed') {
            this.mods.fn.state = 'neutral';
            this.emit();
          }
        }, FN_TAP_FLASH_MS - elapsed);
      } else {
        this.clearFnFlashTimer();
        entry.state = 'neutral';
      }
      this.syncArmedModifiers();
      this.emit();
      return;
    }

    if (entry.usedWhileDown) {
      // Held while pressing another key or clicking: ends immediately when the finger lifts.
      this.releaseModifierOnHost(id);
      entry.state = 'neutral';
      entry.usedWhileDown = false;
    } else if (entry.state === 'locked' && entry.previousState !== 'locked') {
      // Reached the 450 ms hold threshold without pressing anything else -> stays LOCK.
      entry.state = 'locked';
    } else if (entry.previousState === 'locked' || entry.previousState === 'oneShot') {
      // Second tap on a 1× or LOCK modifier cancels/unlocks it.
      this.releaseModifierOnHost(id);
      entry.state = 'neutral';
    } else {
      // Short tap from neutral -> 1× (one-shot).
      entry.state = 'oneShot';
    }

    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * Release one specific modifier (e.g. tapping a chip in `HeldKeysRibbon`).
   */
  releaseModifier(id: ModifierId): void {
    const entry = this.mods[id];
    this.clearLockTimer(entry);
    const hadAnything = entry.state !== 'neutral' || entry.fingerDown || entry.sentDownOnHost;
    entry.fingerDown = false;
    entry.usedWhileDown = false;
    this.releaseModifierOnHost(id);
    entry.state = 'neutral';
    if (hadAnything) this.tick('click');
    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * Touch down on a regular key on `KeyboardAccessory` or `SpecialKeysDeck`
   * (arrows, esc, tab, space, backspace, del, return, F1-F12, home/end/pgup/pgdn).
   */
  keyPressIn(keysym: number, options?: { repeatable?: boolean }): void {
    const repeatable = options?.repeatable === true;
    this.stopRepeat();
    this.tick('click');

    const activeSet = this.activeModifierSet();
    const danger = matchDangerousShortcut(this.os, activeSet, keysym);
    if (danger !== null && !this.isShortcutExempt(danger)) {
      this.queueConfirmation(danger, () => {
        this.executeConfirmedChord(danger);
      });
      return;
    }

    const downModifiers = this.activateModifiersForChord();
    const effectiveKeysym = this.resolveEffectiveKeysym(keysym, downModifiers);
    this.pressedRegularKeys.add(keysym);
    this.regularKeyActualKeysym.set(keysym, effectiveKeysym);

    if (repeatable) {
      this.transport.sendKeyDown(effectiveKeysym);
      this.transport.sendKeyUp(effectiveKeysym);
      this.consumeOneShotModifiers();
      this.repeatKey = keysym;
      const repeatKeysym = effectiveKeysym;
      const capturedLockedOrHeld = downModifiers.filter((id) => this.mods[id].state !== 'neutral');
      this.repeatDelay = setTimeout(() => {
        this.repeatDelay = null;
        this.repeatInterval = setInterval(() => {
          // Ensure still-held modifiers remain pressed during repeat.
          for (const modId of capturedLockedOrHeld) {
            const entry = this.mods[modId];
            if ((entry.state === 'locked' || entry.state === 'held') && !entry.sentDownOnHost) {
              this.transport.sendKeyDown(MODIFIER_KEYSYMS[modId]);
              entry.sentDownOnHost = true;
            }
          }
          this.transport.sendKeyDown(repeatKeysym);
          this.transport.sendKeyUp(repeatKeysym);
        }, KEY_REPEAT_INTERVAL_MS);
      }, KEY_REPEAT_DELAY_MS);
    } else {
      this.transport.sendKeyDown(effectiveKeysym);
    }

    this.syncArmedModifiers();
    this.emit();
  }

  /** Touch up or cancel on a regular key. */
  keyPressOut(keysym: number): void {
    const wasRepeating = this.repeatKey === keysym;
    if (wasRepeating) this.stopRepeat();
    const wasPressed = this.pressedRegularKeys.delete(keysym);
    const effectiveKeysym = this.regularKeyActualKeysym.get(keysym) ?? keysym;
    this.regularKeyActualKeysym.delete(keysym);

    if (wasPressed && !wasRepeating) {
      this.transport.sendKeyUp(effectiveKeysym);
      if (this.pressedRegularKeys.size === 0) {
        this.consumeOneShotModifiers();
      }
    }

    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * Sends a one-tap shortcut button (e.g. `⌘C`, `⌘V`, `⌘Z`, `⌘X`, `⌘A`, `⌘S`).
   * Merges with any currently armed modifiers (so `⇧` + `⌘Z` produces `⇧⌘Z` Redo!).
   */
  triggerQuickShortcut(primaryMod: ModifierId, keysym: number): void {
    this.stopRepeat();
    this.tick('click');

    const combined = this.activeModifierSet();
    combined.add(primaryMod);

    const danger = matchDangerousShortcut(this.os, combined, keysym);
    if (danger !== null && !this.isShortcutExempt(danger)) {
      this.queueConfirmation(danger, () => {
        this.executeConfirmedChord(danger);
      });
      return;
    }

    // Activate any currently armed/held modifiers first.
    const activated = this.activateModifiersForChord();
    const tempAddedPrimary = !this.mods[primaryMod].sentDownOnHost;
    if (tempAddedPrimary) {
      this.transport.sendKeyDown(MODIFIER_KEYSYMS[primaryMod]);
    }
    const allMods = new Set<ModifierId>([...activated, primaryMod]);
    const effectiveKeysym = this.resolveEffectiveKeysym(keysym, [...allMods]);
    this.transport.sendKeyDown(effectiveKeysym);
    this.transport.sendKeyUp(effectiveKeysym);
    if (tempAddedPrimary) {
      this.transport.sendKeyUp(MODIFIER_KEYSYMS[primaryMod]);
    }
    this.consumeOneShotModifiers();
    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * Explicit dangerous shortcut button (`⌘W…`, `⌘Q…`, `⌥⌘Esc…`, `⌃⌘Q…`, `Alt+F4`, `Super+L`, `lockAndEnd`).
   * `⌘W` goes straight through once the user has already confirmed it in this session.
   */
  triggerDangerousAction(kind: DangerousShortcutKind, customConfirmHandler?: () => void): void {
    this.stopRepeat();
    this.tick('click');
    const spec = dangerousShortcutForAction(kind, this.os);
    const run = customConfirmHandler ?? (() => this.executeConfirmedChord(spec));
    if (this.isShortcutExempt(spec)) {
      run();
      return;
    }
    this.queueConfirmation(spec, run);
  }

  /** User confirmed the pending `ShortcutConfirmModal`. */
  confirmPendingShortcut(): void {
    const action = this.pendingConfirmAction;
    if (action === null) return;
    this.pendingConfirmAction = null;
    if (action.spec.kind === 'closeWindow' && action.spec.askOncePerSession) {
      this.cmdWConfirmedThisSession = true;
    }
    action.execute();
    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * User cancelled `ShortcutConfirmModal`: sends NOTHING and releases waiting modifiers
   * .
   */
  cancelPendingShortcut(): void {
    if (this.pendingConfirmAction === null) return;
    this.pendingConfirmAction = null;
    this.releaseAllModifiersInternal();
    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * Handles a software-keyboard key intercepted by the voxl page while on-screen modifiers
   * are armed (e.g. tapping `⌘` on the strip, then tapping `q` or `c` on the iOS/Android keyboard).
   */
  handleSoftKey(keysym: number, _text?: string): void {
    this.stopRepeat();
    const activeSet = this.activeModifierSet();
    if (activeSet.size === 0) {
      this.transport.sendKeyDown(keysym);
      this.transport.sendKeyUp(keysym);
      return;
    }

    const danger = matchDangerousShortcut(this.os, activeSet, keysym);
    if (danger !== null && !this.isShortcutExempt(danger)) {
      this.queueConfirmation(danger, () => {
        this.executeConfirmedChord(danger);
      });
      return;
    }

    const downModifiers = this.activateModifiersForChord();
    const effectiveKeysym = this.resolveEffectiveKeysym(keysym, downModifiers);
    this.transport.sendKeyDown(effectiveKeysym);
    this.transport.sendKeyUp(effectiveKeysym);
    this.consumeOneShotModifiers();
    this.syncArmedModifiers();
    this.emit();
  }

  /**
   * Handles a multi-character software-keyboard text burst while on-screen modifiers are armed:
   * applies armed modifiers to the first character and types any remaining characters normally.
   */
  handleSoftText(text: string): void {
    const normalized = text.replace(/\r\n?/g, '\n').normalize('NFC');
    const chars = [...normalized];
    if (chars.length === 0) return;
    if (this.activeModifierSet().size === 0) {
      this.transport.sendTypeText(normalized);
      return;
    }
    const firstKs = charKeysym(chars[0]);
    if (firstKs) this.handleSoftKey(firstKs, chars[0]);
    if (chars.length > 1 && this.pendingConfirmAction === null) {
      this.transport.sendTypeText(chars.slice(1).join(''));
    }
  }

  /** Handles keyboard-bridge messages coming back from the voxl page. */
  handleHostEvent(event: VoxlKeyHostEvent): void {
    switch (event.t) {
      case 'softKey':
        this.handleSoftKey(event.keysym, event.text);
        return;
      case 'softText':
        this.handleSoftText(event.text);
        return;
      case 'modifierUsed':
        this.handleHostPointerModifierUsed(event.keysyms);
        return;
      case 'oneShotConsumed':
        this.handleHostOneShotConsumed(event.keysyms);
        return;
      case 'releasedAll':
        this.releaseAll('host');
        return;
      default:
        return;
    }
  }

  /**
   * The voxl page pressed pending armed modifiers down right before a pointer click/drag
   * (`key-shift-click`, `key-option-drag`).
   */
  private handleHostPointerModifierUsed(keysyms: readonly number[]): void {
    let changed = false;
    for (const ks of keysyms) {
      const id = modifierIdFromKeysym(ks);
      if (id === null) continue;
      const entry = this.mods[id];
      if (!entry.sentDownOnHost) {
        entry.sentDownOnHost = true;
        changed = true;
      }
      if (entry.fingerDown) {
        this.clearLockTimer(entry);
        entry.usedWhileDown = true;
        if (entry.state !== 'held') {
          entry.state = 'held';
          changed = true;
        }
      }
    }
    if (changed) {
      this.syncArmedModifiers();
      this.emit();
    }
  }

  /** The voxl page released one-shot modifiers right after a pointer click completed. */
  private handleHostOneShotConsumed(keysyms: readonly number[]): void {
    let changed = false;
    for (const ks of keysyms) {
      const id = modifierIdFromKeysym(ks);
      if (id === null) continue;
      const entry = this.mods[id];
      if (entry.state === 'oneShot') {
        entry.state = 'neutral';
        entry.sentDownOnHost = false;
        changed = true;
      }
    }
    if (changed) {
      this.syncArmedModifiers();
      this.emit();
    }
  }

  /**
   * Lifts every key, modifier, repeat timer, and pending lock timer currently held down by a
   * finger when a keyboard surface disappears under a held key (Android Back gesture, system
   * `keyboardDidHide`, control or stream loss, `disabled`, unmount, or mode switch), while
   * preserving intentional `1×` and `LOCK` modifiers. Returns `true` if any finger-held input or
   * timer was cleaned up.
   */
  releaseFingerDownInputs(): boolean {
    let changed = false;

    const repeatingKey = this.repeatKey;
    if (repeatingKey !== null || this.repeatDelay !== null || this.repeatInterval !== null) {
      this.stopRepeat();
      changed = true;
    }
    if (this.pressedRegularKeys.size > 0) {
      const pressed = [...this.pressedRegularKeys];
      this.pressedRegularKeys.clear();
      let releasedNonRepeating = false;
      for (const ks of pressed) {
        const effective = this.regularKeyActualKeysym.get(ks) ?? ks;
        this.regularKeyActualKeysym.delete(ks);
        if (ks !== repeatingKey) {
          this.transport.sendKeyUp(effective);
          releasedNonRepeating = true;
        }
      }
      if (releasedNonRepeating) {
        this.consumeOneShotModifiers();
      }
      changed = true;
    }

    for (const id of [...MODIFIER_ORDER].reverse()) {
      const entry = this.mods[id];
      if (entry.lockTimer !== null) {
        this.clearLockTimer(entry);
        changed = true;
      }
      if (id === 'fn') {
        if (this.fnFlashTimer !== null) {
          this.clearFnFlashTimer();
          changed = true;
        }
        if (entry.fingerDown || entry.sentDownOnHost || entry.state !== 'neutral') {
          entry.fingerDown = false;
          entry.usedWhileDown = false;
          this.releaseModifierOnHost('fn');
          entry.state = 'neutral';
          changed = true;
        }
        continue;
      }
      if (!entry.fingerDown) continue;
      entry.fingerDown = false;
      if (entry.usedWhileDown || entry.state === 'held') {
        entry.usedWhileDown = false;
        this.releaseModifierOnHost(id);
        entry.state = 'neutral';
      } else if (entry.state === 'locked' && entry.previousState !== 'locked') {
        entry.state = 'locked';
      } else {
        entry.state = entry.previousState;
        if (entry.state === 'neutral') {
          this.releaseModifierOnHost(id);
        }
      }
      changed = true;
    }

    if (changed) {
      this.syncArmedModifiers();
      this.emit();
    }
    return changed;
  }

  /**
   * Releases every held key, armed modifier, repeat timer, and pending confirmation.
   * Returns `true` if any key or modifier was active before releasing.
   */
  releaseAll(reason: ReleaseReason = 'user'): boolean {
    const hadHeld = this.hasAnyActiveState();
    this.stopRepeat();
    this.clearFnFlashTimer();
    this.pendingConfirmAction = null;
    this.pressedRegularKeys.clear();
    this.regularKeyActualKeysym.clear();
    for (const id of MODIFIER_ORDER) {
      const entry = this.mods[id];
      this.clearLockTimer(entry);
      entry.fingerDown = false;
      entry.usedWhileDown = false;
      entry.sentDownOnHost = false;
      entry.state = 'neutral';
    }
    if (reason !== 'host') {
      this.transport.sendReleaseAll();
    }
    this.syncArmedModifiers(true);
    this.emit();
    if (
      hadHeld &&
      (reason === 'rotate' ||
        reason === 'background' ||
        reason === 'disconnect' ||
        reason === 'displayChange' ||
        reason === 'cannotControl')
    ) {
      this.onAutoReleased?.(reason);
    }
    return hadHeld;
  }

  /** Clears timers and releases held keys when unmounting the viewer. */
  dispose(): void {
    this.releaseAll('user');
  }

  private hasAnyActiveState(): boolean {
    if (this.pressedRegularKeys.size > 0) return true;
    for (const id of MODIFIER_ORDER) {
      const e = this.mods[id];
      if (isHeldState(e.state) || e.fingerDown || e.sentDownOnHost) return true;
    }
    return false;
  }

  private activeModifierSet(): Set<ModifierId> {
    const set = new Set<ModifierId>();
    for (const id of MODIFIER_ORDER) {
      const entry = this.mods[id];
      if (entry.fingerDown || isHeldState(entry.state)) {
        set.add(id);
      }
    }
    return set;
  }

  /**
   * Activates all currently armed/held modifiers on the remote host right before a key is sent.
   * Any modifier whose finger is currently down transitions immediately to `held` (amber)
   * and cancels its 450 ms lock timer.
   */
  private activateModifiersForChord(): ModifierId[] {
    const active: ModifierId[] = [];
    for (const id of MODIFIER_ORDER) {
      const entry = this.mods[id];
      if (!entry.fingerDown && !isHeldState(entry.state)) continue;
      active.push(id);
      if (entry.fingerDown) {
        this.clearLockTimer(entry);
        entry.usedWhileDown = true;
        entry.state = 'held';
      }
      if (!entry.sentDownOnHost) {
        this.transport.sendKeyDown(MODIFIER_KEYSYMS[id]);
        entry.sentDownOnHost = true;
      }
    }
    return active;
  }

  private consumeOneShotModifiers(): void {
    for (const id of [...MODIFIER_ORDER].reverse()) {
      const entry = this.mods[id];
      if (entry.state === 'oneShot' && !entry.fingerDown) {
        this.releaseModifierOnHost(id);
        entry.state = 'neutral';
      }
    }
  }

  private releaseModifierOnHost(id: ModifierId): void {
    const entry = this.mods[id];
    if (!entry.sentDownOnHost) return;
    entry.sentDownOnHost = false;
    this.transport.sendKeyUp(MODIFIER_KEYSYMS[id]);
  }

  private releaseAllModifiersInternal(): void {
    for (const id of [...MODIFIER_ORDER].reverse()) {
      const entry = this.mods[id];
      this.clearLockTimer(entry);
      entry.fingerDown = false;
      entry.usedWhileDown = false;
      this.releaseModifierOnHost(id);
      entry.state = 'neutral';
    }
  }

  private resolveEffectiveKeysym(keysym: number, activeMods: readonly ModifierId[]): number {
    if (!activeMods.includes('shift')) return keysym;
    const hasShortcutMod = activeMods.some((m) => m !== 'shift');
    return applyShiftToKeysym(keysym, hasShortcutMod);
  }

  private isShortcutExempt(spec: DangerousShortcutSpec): boolean {
    return spec.kind === 'closeWindow' && spec.askOncePerSession && this.cmdWConfirmedThisSession;
  }

  private queueConfirmation(spec: DangerousShortcutSpec, execute: () => void): void {
    this.pendingConfirmAction = { spec, execute };
    this.emit();
  }

  private executeConfirmedChord(spec: DangerousShortcutSpec): void {
    // Release any previously held modifiers cleanly before sending the exact confirmed shortcut
    // so quit/lock/close never leave stray modifiers stuck down.
    this.releaseAllModifiersInternal();
    for (const ks of spec.keysyms) {
      this.transport.sendKeyDown(ks);
    }
    for (const ks of [...spec.keysyms].reverse()) {
      this.transport.sendKeyUp(ks);
    }
  }

  private clearFnFlashTimer(): void {
    if (this.fnFlashTimer !== null) {
      clearTimeout(this.fnFlashTimer);
      this.fnFlashTimer = null;
    }
  }

  private clearLockTimer(entry: InternalModifier): void {
    if (entry.lockTimer !== null) {
      clearTimeout(entry.lockTimer);
      entry.lockTimer = null;
    }
  }

  private stopRepeat(): void {
    this.repeatKey = null;
    if (this.repeatDelay !== null) {
      clearTimeout(this.repeatDelay);
      this.repeatDelay = null;
    }
    if (this.repeatInterval !== null) {
      clearInterval(this.repeatInterval);
      this.repeatInterval = null;
    }
  }

  private syncArmedModifiers(force = false): void {
    const keysyms: number[] = [];
    const oneShot: number[] = [];
    for (const id of MODIFIER_ORDER) {
      const entry = this.mods[id];
      if (!entry.fingerDown && !isHeldState(entry.state)) continue;
      const ks = MODIFIER_KEYSYMS[id];
      keysyms.push(ks);
      if (entry.state === 'oneShot' && !entry.fingerDown) {
        oneShot.push(ks);
      }
    }
    const cacheKey = `${keysyms.join(',')}|${oneShot.join(',')}`;
    if (!force && cacheKey === this.lastArmedKey) return;
    this.lastArmedKey = cacheKey;
    this.transport.setArmedModifiers(keysyms, oneShot);
  }

  private tick(kind: 'click' | 'lock'): void {
    if (this.hapticsEnabled()) this.haptics[kind]();
  }

  private buildHint(): string {
    const primary = primaryShortcutModifier(this.os);
    const primarySym = modifierLabel(primary, this.os);
    const heldIds = MODIFIER_ORDER.filter((id) => this.mods[id].state === 'held');
    if (heldIds.length > 0) {
      const switcherMod: ModifierId = this.os === 'macos' ? 'meta' : 'alt';
      if (heldIds.includes(switcherMod)) {
        return RemoteScreenKeyboardCopy.hintSwitcher(modifierLabel(switcherMod, this.os));
      }
      const names = heldIds.map((id) => modifierLabel(id, this.os)).join(' + ');
      return RemoteScreenKeyboardCopy.hintHeld(names);
    }
    const lockedIds = MODIFIER_ORDER.filter((id) => this.mods[id].state === 'locked');
    if (lockedIds.length > 0) {
      const names = lockedIds.map((id) => modifierLabel(id, this.os)).join(' ');
      return RemoteScreenKeyboardCopy.hintLocked(names);
    }
    const oneShotIds = MODIFIER_ORDER.filter((id) => this.mods[id].state === 'oneShot');
    if (oneShotIds.length > 0) {
      const names = oneShotIds.map((id) => modifierLabel(id, this.os)).join(' ');
      return RemoteScreenKeyboardCopy.hintOneShot(names);
    }
    return RemoteScreenKeyboardCopy.hintIdle(primarySym);
  }

  private buildSnapshot(): KeyChordSnapshot {
    const modifiers: Record<ModifierId, ModifierVisualState> = {
      fn: this.mods.fn.state,
      ctrl: this.mods.ctrl.state,
      alt: this.mods.alt.state,
      meta: this.mods.meta.state,
      shift: this.mods.shift.state,
    };
    const stillHeld: HeldModifierChip[] = [];
    for (const id of modifiersForOs(this.os, this.fnKeySupported)) {
      const state = this.mods[id].state;
      if (isHeldState(state)) {
        stillHeld.push({
          modifier: id,
          state,
          label: modifierLabel(id, this.os),
          tag: stateTag(state),
        });
      }
    }
    return {
      os: this.os,
      fnKeySupported: this.fnKeySupported,
      modifiers,
      pressedKeysyms: [...this.pressedRegularKeys],
      stillHeld,
      hasActiveKeys: stillHeld.length > 0 || this.pressedRegularKeys.size > 0,
      pendingConfirm: this.pendingConfirmAction ? { spec: this.pendingConfirmAction.spec } : null,
      hint: this.buildHint(),
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
  }
}
