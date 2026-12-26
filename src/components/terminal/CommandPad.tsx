/**
 * The Befehlspad over the terminal, in its designed form: a round toggle
 * in the bottom right corner, and while it is open the 3x3 field of the user's nine keys above it with the four
 * function buttons on an arc around the field's upper left corner: Keys and Agent (the layers in the keyboard's
 * place), the text editor, and the keyboard. The pad stays open until the toggle is tapped again; it floats with
 * and without the software keyboard and takes no room from the terminal. Armed modifiers show as a chip beside
 * the toggle; a tap on an unavailable ring button (Agent without agent hotkeys) shows why in a row of its own above
 * the chips, bounded by the pad room's far margin, for as long as a layer's hint line stays. Opening fades and grows
 * the pad out of the toggle, at once with Reduce Motion on.
 *
 * A tap on the field never reaches the pane under the pad: the keys share the gaps between them (`KEY_HIT_SLOPS`).
 * Beside the field, also between it and the ring, a touch goes to what lies there. While a finger is on the field, the
 * ring or the toggle, the screen keeps its swipe back from starting (`onHold`).
 *
 * Moving it: holding the toggle for 0.3 s picks the whole pad up (toggle, field, ring);
 * it follows the finger and, let go, snaps to the nearer side edge at the released height inside the allowed area
 * (`padPlacementAt`), at once with Reduce Motion on (also when that is turned on during the snap). Only a drag
 * stores a new place: a hold let go without one (the finger never more than 10 pt from where it went down) puts
 * the pad back where it stood, so a place that only a cover pushed it to never becomes its resting place. From the
 * first touch on the toggle until that finger is up or its touch is cancelled, the toggle keeps its touch: it refuses
 * to hand the press to another responder. Lifted, only the finger that lifted it moves it (from where that finger was
 * at the lift), and a touch the system cancels puts it back without storing a place. A shorter tap still opens and
 * closes it. VoiceOver gets the same through the toggle's actions "Move to the left
 * side" and "Move to the right side". On the left edge the pad is drawn mirrored: the toggle at that edge, the ring
 * and the modifier chip on the field's other side; the field keeps its order, so every arrow still points its way.
 * Where the terminal area is too short for the open pad, it is drawn reaching over the header (`reach`).
 */

import { contrastRatio, readableSecondaryText } from '../../theme/sidebarAppearance';
import { useTerminalColours } from '../../theme/useTerminalColours';
import { useMemo, memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type Insets,
  type NativeTouchEvent,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';

import { CommandPadCopy } from '../../copy';
import { COMMAND_PAD_KEY_COUNT, type CommandPadPlacement } from '../../settings/commandPad';
import type { ExtraKeyModifier } from '../../settings/extraKeys';
import { colorOver, colorWithOpacity, CommandPadPalette } from '../../theme/palette';
import { useReduceMotion } from '../common/reduceMotion';
import { useReduceTransparency } from '../common/reduceTransparency';
import CommandPadKeyFace from './CommandPadKeyFace';
import { HINT_TIMEOUT_MS, type CommandPadLayerKind } from './CommandPadLayer';
import {
  DEFAULT_PAD_PLACEMENT,
  PAD_CHIP_OFFSET,
  PAD_FIELD_OFFSET,
  PAD_HINT_HEIGHT,
  PAD_HINT_OFFSET,
  PAD_KEY,
  PAD_KEY_GAP,
  PAD_MARGIN,
  PAD_RING_BUTTON,
  PAD_RING_OFFSETS,
  PAD_TOGGLE,
  padAnchor,
  padPlacementAt,
  padSideMargin,
  padToggleLeft,
  type PadAnchor,
  type PadArea,
  type PadGaps,
  type PadOffset,
} from './commandPadLayout';
import type { CommandPadKey } from './commandPadKeys';
import { AgentSparkIcon, HashIcon, KeyboardDismissIcon, KeyboardIcon, PadIcon, PencilIcon } from './icons';
import { pressFromTouch, TerminalKeyInput, type ModifierState, type PadUpload } from './terminalKeyInput';
import { useKeyPress, useSwipeBackHold } from './useTerminalKeyInput';

/** Holding a modifier this long locks it (the key bar's value). */
const MODIFIER_LONG_PRESS_MS = 450;
/** Holding the toggle this long picks the pad up to move it (about 0.3 s: long enough not to be a tap). */
const PAD_MOVE_HOLD_MS = 300;
/**
 * How far a lifted pad's finger may stray from where it went down and still count as held, not dragged: the
 * distance Pressability allows a held finger before it gives up the long press (its 10 pt default).
 */
const PAD_DRAG_MIN_DISTANCE = 10;
const OPEN_MOTION_MS = 140;
const PAD_KEY_RADIUS = 16;
/**
 * How far past its edges each position of the 3x3 field takes a touch: half of every gap beside it, so the nine leave
 * no hole in the field, and nothing past the field's own edges.
 */
const KEY_HIT_SLOPS: readonly Insets[] = Array.from({ length: COMMAND_PAD_KEY_COUNT }, (_, position) => {
  const column = position % 3;
  const row = Math.floor(position / 3);
  return {
    left: column > 0 ? PAD_KEY_GAP / 2 : 0,
    right: column < 2 ? PAD_KEY_GAP / 2 : 0,
    top: row > 0 ? PAD_KEY_GAP / 2 : 0,
    bottom: row < 2 ? PAD_KEY_GAP / 2 : 0,
  };
});
/**
 * How far a finger may slide off a pressed position before it lets go of it: React Native's own 20 pt (30 pt downwards)
 * from the key's edge on every side. Pressable adds this to `KEY_HIT_SLOPS`, so their share is taken off again.
 */
const KEY_SLIDES: readonly Insets[] = KEY_HIT_SLOPS.map(({ left = 0, right = 0, top = 0, bottom = 0 }) => ({
  left: 20 - left,
  right: 20 - right,
  top: 20 - top,
  bottom: 30 - bottom,
}));
const MODIFIER_ORDER: readonly ExtraKeyModifier[] = ['ctrl', 'alt', 'shift'];
/** The toggle's accessibility actions besides activating it. */
const MOVE_ACTIONS = [
  { name: 'moveLeft', label: CommandPadCopy.moveLeft },
  { name: 'moveRight', label: CommandPadCopy.moveRight },
];

export type CommandPadProps = {
  open: boolean;
  onToggle: () => void;
  keys: readonly CommandPadKey[];
  input: TerminalKeyInput;
  modifiers: ModifierState;
  upload: PadUpload & { uploading: boolean };
  /** Where the toggle stands in the terminal area (`padAnchor` of the user's place). */
  anchor: PadAnchor;
  /**
   * The pad's room once measured (the terminal area within the window's safe area across); a drag needs it to find
   * the place it snaps to.
   */
  area: PadArea | null;
  /** How far the pad's room reaches above the terminal area, over the header (0 when it fits in the area). */
  reach: number;
  /** How much of the area's bottom is covered (keyboard, text editor, layer); the pad stays above it. */
  cover: number;
  /** The toggle's lowest place above the area's bottom while nothing covers it (`padAnchor`'s `floor`). */
  floor: number;
  /**
   * The gap above the cover and the margin below the room's top the pad keeps (`padGaps`; narrower only where the
   * open pad would not fit otherwise); the anchor was placed with them, and a drag snaps with them.
   */
  gaps: PadGaps;
  /** The user's place in this layout (undefined: the default); the accessibility moves keep its height. */
  placement: CommandPadPlacement | undefined;
  /** Stores a new place. */
  onMove: (placement: CommandPadPlacement) => void;
  /**
   * A finger went down on the field, the ring or the toggle (true), or the last one there is up, its touch was
   * cancelled or what it touched went away (false; `useSwipeBackHold`): the screen keeps its swipe back from starting
   * meanwhile, so nothing done on the pad is taken for it.
   */
  onHold: (held: boolean) => void;
  layer: CommandPadLayerKind | null;
  onLayer: (layer: CommandPadLayerKind) => void;
  /** The session's agent has hotkeys (otherwise the Agent button is unavailable). */
  agentAvailable: boolean;
  editorOpen: boolean;
  onEditor: () => void;
  keyboardVisible: boolean;
  onKeyboard: () => void;
};

function CommandPad({
  open,
  onToggle,
  keys,
  input,
  modifiers,
  upload,
  anchor,
  area,
  reach,
  cover,
  floor,
  gaps,
  placement,
  onMove,
  onHold,
  layer,
  onLayer,
  agentAvailable,
  editorOpen,
  onEditor,
  keyboardVisible,
  onKeyboard,
}: CommandPadProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const reduceMotion = useReduceMotion();
  // Frosted glass as in the design; opaque with Reduce Transparency on.
  const opaque = useReduceTransparency();
  // One value and its interpolation for the pad's life: nothing animated is rebuilt per render.
  const [{ reveal, scale }] = useState(() => {
    const value = new Animated.Value(1);
    return { reveal: value, scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) };
  });
  useEffect(() => {
    if (!open || reduceMotion) {
      reveal.setValue(1);
      return;
    }
    reveal.setValue(0);
    const motion = Animated.timing(reveal, {
      toValue: 1,
      duration: OPEN_MOTION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    motion.start();
    return () => motion.stop();
  }, [open, reduceMotion, reveal]);

  // Why a tapped ring button is unavailable, beside the toggle until the layer hint's timeout; gone with the open pad.
  const [ringHint, setRingHint] = useState<string | null>(null);
  const ringHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showRingHint = (text: string): void => {
    clearTimeout(ringHintTimer.current ?? undefined);
    setRingHint(text);
    ringHintTimer.current = setTimeout(() => setRingHint(null), HINT_TIMEOUT_MS);
  };
  useEffect(() => {
    if (open) return;
    clearTimeout(ringHintTimer.current ?? undefined);
    setRingHint(null);
  }, [open]);
  useEffect(() => () => clearTimeout(ringHintTimer.current ?? undefined), []);

  // The whole pad's offset from its anchor: the finger's while it is lifted, then the snap back to zero.
  const [{ drag, dragTransform }] = useState(() => {
    const value = new Animated.ValueXY({ x: 0, y: 0 });
    return { drag: value, dragTransform: value.getTranslateTransform() };
  });
  const [lifted, setLifted] = useState(false);
  // The finger that pressed the toggle and where it was last reported: only it lifts, moves and drops the pad.
  const press = useRef<{ id: NativeTouchEvent['identifier']; x: number; y: number } | null>(null);
  // A lift: where its finger went down (a drag is more than PAD_DRAG_MIN_DISTANCE from there), where it was as the
  // pad came up (the pad's offset counts from there, so the drift during the hold does not make it jump), and the
  // offset so far.
  const gesture = useRef<{
    downX: number;
    downY: number;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    dragged: boolean;
  } | null>(null);
  // Where a dropped pad's toggle was let go (its left and bottom edge in the area), until its new anchor is rendered;
  // the snap starts there.
  const released = useRef<{ left: number; bottom: number } | null>(null);

  // Before paint, with the new anchor: the pad stays where the finger let it go and snaps from there.
  useLayoutEffect(() => {
    const at = released.current;
    if (at === null || area === null) return;
    released.current = null;
    springHome(
      drag,
      { x: at.left - padToggleLeft(anchor.side, area.width), y: anchor.bottom - at.bottom },
      reduceMotion,
    );
  }, [anchor, area, drag, reduceMotion]);

  // Reduce Motion turned on while the pad springs home: it stands there at once, as Reduce Motion asks of every
  // motion, also one already running. A lifted pad stays under the finger; its drop places it at once.
  useEffect(() => {
    if (!reduceMotion || gesture.current !== null) return;
    drag.stopAnimation();
    drag.setValue({ x: 0, y: 0 });
  }, [drag, reduceMotion]);

  // One for the open pad and the toggle: the open pad may go away while a finger stays on the toggle.
  const hold = useSwipeBackHold(onHold);

  const pressIn = (event: GestureResponderEvent): void => {
    const { identifier, pageX, pageY } = event.nativeEvent;
    press.current = { id: identifier, x: pageX, y: pageY };
  };

  // The long press's event is the touch-down's; the finger may have drifted up to 10 pt since, so the lift starts
  // where the pressing finger was last reported.
  const pickUp = (event: GestureResponderEvent): void => {
    const finger = press.current;
    if (finger === null) return;
    drag.stopAnimation();
    drag.setValue({ x: 0, y: 0 });
    released.current = null;
    gesture.current = {
      downX: event.nativeEvent.pageX,
      downY: event.nativeEvent.pageY,
      startX: finger.x,
      startY: finger.y,
      dx: 0,
      dy: 0,
      dragged: false,
    };
    setLifted(true);
    input.pickUpFeedback();
  };

  /** The pressing finger's touch among those `event` reports as changed; undefined when only another one did. */
  const pressingTouch = (event: GestureResponderEvent): NativeTouchEvent | undefined => {
    const finger = press.current;
    if (finger === null) return undefined;
    return event.nativeEvent.changedTouches.find((touch) => touch.identifier === finger.id);
  };

  // The responder's moves carry any finger's move; only the pressing finger's own moves count.
  const follow = (event: GestureResponderEvent): void => {
    const touch = pressingTouch(event);
    if (touch === undefined || press.current === null) return;
    press.current.x = touch.pageX;
    press.current.y = touch.pageY;
    const current = gesture.current;
    if (current === null) return;
    current.dx = touch.pageX - current.startX;
    current.dy = touch.pageY - current.startY;
    drag.setValue({ x: current.dx, y: current.dy });
    if (Math.hypot(touch.pageX - current.downX, touch.pageY - current.downY) > PAD_DRAG_MIN_DISTANCE) {
      current.dragged = true;
    }
  };

  // A lift ends with its own finger's end (let go: the pad snaps and its place is stored) or cancel (the system took
  // the touch: the pad goes back and nothing is stored). The press's end (`onPressOut`) is the same for both, so the
  // toggle's own touch events end it.
  const endLift = (event: GestureResponderEvent, letGo: boolean): void => {
    if (pressingTouch(event) === undefined) return;
    press.current = null;
    const current = gesture.current;
    if (current === null) return;
    gesture.current = null;
    setLifted(false);
    const from = { x: current.dx, y: current.dy };
    if (!letGo) {
      springHome(drag, from, reduceMotion);
      return;
    }
    input.selectionFeedback();
    if (area === null || !current.dragged) {
      // Not measured yet (nowhere to snap to), or held without a drag: back to where it was, nothing stored.
      springHome(drag, from, reduceMotion);
      return;
    }
    const at = { left: padToggleLeft(anchor.side, area.width) + current.dx, bottom: anchor.bottom - current.dy };
    const next = padPlacementAt({ side: anchor.side, ...at }, area, cover, floor, gaps);
    const target = padAnchor(next, area, cover, floor, gaps);
    onMove(next);
    if (target.side === anchor.side && target.bottom === anchor.bottom) springHome(drag, from, reduceMotion);
    else released.current = at;
  };

  const moveBy = (event: AccessibilityActionEvent): void => {
    const { actionName } = event.nativeEvent;
    if (actionName !== 'moveLeft' && actionName !== 'moveRight') return;
    const height = (placement ?? DEFAULT_PAD_PLACEMENT).height;
    onMove({ side: actionName === 'moveLeft' ? 'left' : 'right', height });
  };

  const ring: {
    key: string;
    label: string;
    selected: boolean;
    /** Announced and drawn unavailable; a tap only shows `hint` beside the toggle. */
    disabled?: boolean;
    /** Why an unavailable button cannot act: spoken after the label, shown on a tap. */
    hint?: string;
    icon: ReactNode;
    onPress: () => void;
  }[] = [
    {
      key: 'keys',
      label: CommandPadCopy.keysLayer,
      selected: layer === 'keys',
      icon: <HashIcon size={18} color={layer === 'keys' ? appearance.accent : appearance.foreground} />,
      onPress: () => onLayer('keys'),
    },
    {
      key: 'agent',
      label: CommandPadCopy.agentLayer,
      selected: layer === 'agent',
      disabled: !agentAvailable,
      hint: agentAvailable ? undefined : CommandPadCopy.agentUnavailableHint,
      icon: (
        <AgentSparkIcon
          size={18}
          color={
            layer === 'agent'
              ? appearance.accent
              : !agentAvailable && opaque
                ? CommandPadPalette.FACE_DISABLED
                : appearance.foreground
          }
        />
      ),
      onPress: () => (agentAvailable ? onLayer('agent') : showRingHint(CommandPadCopy.agentUnavailableHint)),
    },
    {
      key: 'editor',
      label: CommandPadCopy.editor,
      selected: editorOpen,
      icon: <PencilIcon size={18} color={editorOpen ? appearance.accent : appearance.foreground} />,
      onPress: onEditor,
    },
    {
      key: 'keyboard',
      label: keyboardVisible ? CommandPadCopy.hideKeyboard : CommandPadCopy.showKeyboard,
      selected: false,
      // The symbol changes in the render that moves the pad with the keyboard, so the keyboard's own layout animation
      // (`keyboardMotion.ts`) crossfades it over that same motion; at once with Reduce Motion on, which requests none.
      // Each symbol keeps a view of its own (`collapsable`), so the change is an opacity update that animation carries.
      icon: (
        <View style={styles.symbols}>
          <View collapsable={false} style={[StyleSheet.absoluteFill, { opacity: keyboardVisible ? 0 : 1 }]}>
            <KeyboardIcon size={18} color={appearance.foreground} />
          </View>
          <View collapsable={false} style={[StyleSheet.absoluteFill, { opacity: keyboardVisible ? 1 : 0 }]}>
            <KeyboardDismissIcon size={18} color={appearance.foreground} />
          </View>
        </View>
      ),
      onPress: onKeyboard,
    },
  ];
  // One for the four: React Native presses one control at a time.
  const ringPress = useKeyPress(input);
  const armed = MODIFIER_ORDER.filter((modifier) => modifiers[modifier] !== 'off');

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transform: dragTransform }]} pointerEvents="box-none">
      {open ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.reveal,
            // Grow out of the toggle's corner, wherever the pad is (its room reaches `reach` above the area).
            area !== null && {
              transformOrigin: [
                anchor.side === 'left' ? padSideMargin('left') : area.width - padSideMargin('right'),
                area.height + reach - anchor.bottom,
                0,
              ],
            },
            { opacity: reveal, transform: [{ scale }] },
          ]}
          pointerEvents="box-none"
          {...hold}
        >
          <View style={[styles.field, placeAt(anchor, PAD_FIELD_OFFSET)]}>
            {keys.map((padKey, position) => (
              <PadKey
                // Positions are fixed; the same key may sit in two of them.
                key={position}
                padKey={padKey}
                hitSlop={KEY_HIT_SLOPS[position]}
                slide={KEY_SLIDES[position]}
                input={input}
                modifiers={modifiers}
                upload={upload}
                opaque={opaque}
              />
            ))}
          </View>
          {ring.map((button, index) => (
            <Pressable
              key={button.key}
              accessibilityRole="button"
              accessibilityLabel={button.label}
              accessibilityHint={button.hint}
              accessibilityState={{ selected: button.selected, disabled: button.disabled === true }}
              // An unavailable button stays tappable (announced unavailable above), so a tap can show why.
              // CDXC:Terminal 2026-11-25 WHY:
              // Every pad key and the keyboard button move with the keyboard like the pad itself. On the folded Duo
              // upright the keyboard button trailed the rest of the pad while the keyboard moved, when its press look
              // sat on this view and its symbol crossfaded on the native driver; with the look on the backplate inside
              // and the crossfade in the pad's render it moved with the rest. Which of the two caused it was not
              // isolated. So the Pressable's own view only stands at the button's place: a press, which shows for at
              // least 130 ms and can end while the keyboard moves the pad, changes only the backplate.
              style={[styles.ringSlot, placeAt(anchor, PAD_RING_OFFSETS[index])]}
              {...ringPress.touch}
              onPress={(event) => {
                if (ringPress.stands(event)) button.onPress();
              }}
            >
              {({ pressed }) => (
                <View
                  style={[
                    styles.ringButton,
                    button.selected && styles.active,
                    opaque && styles.opaque,
                    pressed && (opaque ? styles.opaquePressed : styles.pressed),
                    // Opaque (Reduce Transparency): the backplate stays solid and only the icon dims.
                    button.disabled === true && !opaque && styles.disabled,
                  ]}
                >
                  <Frost radius={PAD_RING_BUTTON / 2} opaque={opaque} />
                  {button.icon}
                </View>
              )}
            </Pressable>
          ))}
        </Animated.View>
      ) : null}
      {armed.length > 0 ? (
        <View accessibilityLiveRegion="polite" style={[styles.chips, placeAt(anchor, PAD_CHIP_OFFSET)]}>
          {armed.map((modifier) => {
            const name = CommandPadCopy.modifierNames[modifier];
            const locked = modifiers[modifier] === 'locked';
            return (
              <Text key={modifier} style={[styles.chip, locked ? styles.chipLocked : styles.chipOneShot]}>
                {locked ? CommandPadCopy.modifierLocked(name) : name}
              </Text>
            );
          })}
        </View>
      ) : null}
      {ringHint !== null ? (
        <View accessibilityLiveRegion="polite" style={[styles.hintRow, spanAt(anchor, PAD_HINT_OFFSET)]}>
          {/* Never cut: where the row is too narrow (narrower than any current iPhone) the line wraps upwards. */}
          <Text style={styles.ringHint}>{ringHint}</Text>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={CommandPadCopy.toggle}
        accessibilityState={{ expanded: open }}
        accessibilityActions={MOVE_ACTIONS}
        onAccessibilityAction={moveBy}
        delayLongPress={PAD_MOVE_HOLD_MS}
        // From the first touch the toggle refuses to hand its press to another responder; lifted, the finger may also
        // go anywhere without cancelling the drag.
        pressRetentionOffset={lifted ? Number.POSITIVE_INFINITY : undefined}
        cancelable={false}
        style={({ pressed }) => [
          styles.toggle,
          placeAt(anchor, AT_TOGGLE),
          open && styles.active,
          opaque && styles.opaque,
          pressed && (opaque ? styles.opaquePressed : styles.pressed),
          lifted && styles.lifted,
        ]}
        onPress={onToggle}
        onPressIn={pressIn}
        onLongPress={pickUp}
        onPressMove={follow}
        onTouchStart={hold.onTouchStart}
        onTouchEnd={(event) => {
          hold.onTouchEnd(event);
          endLift(event, true);
        }}
        onTouchCancel={(event) => {
          hold.onTouchCancel(event);
          endLift(event, false);
        }}
      >
        <Frost radius={PAD_TOGGLE / 2} opaque={opaque} />
        <PadIcon size={20} color={open ? appearance.accent : appearance.foreground} />
      </Pressable>
    </Animated.View>
  );
}

/**
 * A row `offset` from the toggle at `anchor` that reaches across to the pad room's far margin, its content kept at the
 * toggle's side: bounded on both sides, so nothing in it runs out of the room.
 */
function spanAt(anchor: PadAnchor, offset: PadOffset): ViewStyle {
  const inset = padSideMargin(anchor.side) + offset.right;
  const bottom = anchor.bottom + offset.bottom;
  return anchor.side === 'left'
    ? { left: inset, right: PAD_MARGIN, bottom, alignItems: 'flex-start' }
    : { right: inset, left: PAD_MARGIN, bottom, alignItems: 'flex-end' };
}

/** Re-renders only when its own inputs change, not with every terminal screen update. */
export default memo(CommandPad);

/** The toggle's own place among the offsets. */
const AT_TOGGLE: PadOffset = { right: 0, bottom: 0 };

/**
 * Where a control `offset` from the toggle at `anchor` is drawn: measured from the side edge the pad stands at, so
 * on the left edge everything beside the toggle lies mirrored, towards the area's middle.
 */
function placeAt(
  anchor: PadAnchor,
  offset: PadOffset,
): { left: number; bottom: number } | { right: number; bottom: number } {
  const inset = padSideMargin(anchor.side) + offset.right;
  const bottom = anchor.bottom + offset.bottom;
  return anchor.side === 'left' ? { left: inset, bottom } : { right: inset, bottom };
}

/**
 * Springs the pad home from `from` (its offset from its anchor); with Reduce Motion it is placed at once. The offset
 * only moves the pad's transform, so the spring runs on the native driver and keeps going while JavaScript is busy;
 * the finger's next drag stops it and sets the offset from JavaScript again (`pickUp`, `follow`).
 */
function springHome(drag: Animated.ValueXY, from: { x: number; y: number }, reduceMotion: boolean): void {
  if (reduceMotion) {
    drag.setValue({ x: 0, y: 0 });
    return;
  }
  drag.setValue(from);
  Animated.spring(drag, { toValue: { x: 0, y: 0 }, stiffness: 300, damping: 30, useNativeDriver: true }).start();
}

/** Intensity of the blur behind the glass (the design's `blur(12px)` under a light fill). */
const FROST_INTENSITY = 30;

/** The blurred output behind a glass control, clipped to its shape; nothing with Reduce Transparency on. */
function Frost({ radius, opaque }: { radius: number; opaque: boolean }) {
  const appearance = useAppearance();
  if (opaque) return null;
  return (
    <BlurView
      tint={appearance.light ? 'light' : 'dark'}
      intensity={FROST_INTENSITY}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}
    />
  );
}

type PadKeyProps = {
  padKey: CommandPadKey;
  /** Its share of the gaps around it (`KEY_HIT_SLOPS`). */
  hitSlop: Insets;
  /** How far past that a pressed finger may slide (`KEY_SLIDES`). */
  slide: Insets;
  input: TerminalKeyInput;
  modifiers: ModifierState;
  upload: PadUpload & { uploading: boolean };
  opaque: boolean;
};

/**
 * One position. A key sends on touch-down (and repeats while its finger holds it when it repeats, `useKeyPress`); text,
 * agent hotkeys, Paste, Upload and modifier taps act on release; a held modifier locks. Whatever acts later than the
 * touch-down acts only while the session it was pressed in is still shown.
 */
function PadKey({ padKey, hitSlop, slide, input, modifiers, upload, opaque }: PadKeyProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { action } = padKey;
  const press = useKeyPress(input);
  const enabled = TerminalKeyInput.isPadKeyEnabled(padKey, upload);
  const modifierMode = action.kind === 'modifier' ? modifiers[action.modifier] : 'off';
  const busy = action.kind === 'upload' && upload.uploading;
  const terminalBackground = useTerminalColours().chrome.background;
  const faceColors = useMemo(() => {
    const foregroundFor = (pressed: boolean) => {
      const fill = pressed ? (opaque ? styles.opaquePressed.backgroundColor : styles.pressed.backgroundColor)
        : modifierMode === 'oneShot' ? styles.modifierOneShot.backgroundColor
        : modifierMode === 'locked' ? styles.modifierLocked.backgroundColor
        : padKey.glyph === 'enter' ? (opaque ? styles.opaqueStrong.backgroundColor : styles.keyStrong.backgroundColor)
        : opaque ? styles.opaque.backgroundColor : styles.key.backgroundColor;
      const surface = colorOver(fill, terminalBackground);
      const target = contrastRatio('#000000', surface) >= 4.5 ? '#000000' : '#ffffff';
      return readableSecondaryText(appearance.foreground, target, [surface]);
    };
    return { rest: foregroundFor(false), pressed: foregroundFor(true) };
  }, [modifierMode, opaque, padKey.glyph, styles, terminalBackground, appearance]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={padKey.label}
      accessibilityHint={action.kind === 'modifier' ? CommandPadCopy.modifierHint : undefined}
      accessibilityState={{ disabled: !enabled, busy, selected: modifierMode !== 'off' }}
      disabled={!enabled}
      delayLongPress={MODIFIER_LONG_PRESS_MS}
      hitSlop={hitSlop}
      pressRetentionOffset={slide}
      // Only the key's place, as with the ring buttons: a pressed key shrinks, and a view that shrinks is hit only where
      // it still is, so a quick second tap at the key's edge would go through to the pane under the pad.
      style={styles.keySlot}
      // A finger touches the key, never its symbol: Upload's changes as an upload ends, and a symbol gone from under a
      // finger would take the end of that touch with it.
      pointerEvents="box-only"
      {...press.touch}
      onPressIn={() => press.send(() => input.padKeyDown(padKey))}
      onPressOut={press.end}
      onPress={(event) => {
        if (press.stands(event)) input.padKeyTap(padKey, upload, pressFromTouch(event));
      }}
      onLongPress={
        action.kind === 'modifier'
          ? (event) => {
              if (press.stands(event)) input.padKeyLongPress(padKey);
            }
          : undefined
      }
    >
      {({ pressed }) => (
        <View
          style={[
            styles.key,
            opaque && styles.opaque,
            padKey.glyph === 'enter' && (opaque ? styles.opaqueStrong : styles.keyStrong),
            modifierMode === 'oneShot' && styles.modifierOneShot,
            modifierMode === 'locked' && styles.modifierLocked,
            pressed && (opaque ? styles.opaquePressed : styles.pressed),
            !enabled && !opaque && styles.disabled,
          ]}
        >
          {modifierMode === 'off' ? <Frost radius={PAD_KEY_RADIUS} opaque={opaque} /> : null}
          <CommandPadKeyFace padKey={padKey} color={!enabled && opaque ? CommandPadPalette.FACE_DISABLED : pressed ? faceColors.pressed : faceColors.rest} size={20} busy={busy} />
        </View>
      )}
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) => {
  const glass = {
    backgroundColor: colorWithOpacity(appearance.light ? '#000000' : '#ffffff', 17),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: appearance.border,
    boxShadow: '0px 6px 18px rgba(0, 0, 0, 0.3)',
  } as const;
  return StyleSheet.create({
  // Grow out of the toggle's corner (before the terminal area is measured: the area's corner, near it).
  reveal: {
    transformOrigin: 'bottom right',
  },
  field: {
    position: 'absolute',
    width: 3 * PAD_KEY + 2 * PAD_KEY_GAP,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: PAD_KEY_GAP,
  },
  // A key's place; its look is the backplate inside (`key`).
  keySlot: {
    width: PAD_KEY,
    height: PAD_KEY,
  },
  key: {
    ...glass,
    width: PAD_KEY,
    height: PAD_KEY,
    borderRadius: PAD_KEY_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyStrong: {
    backgroundColor: colorWithOpacity(appearance.light ? '#000000' : '#ffffff', 25),
  },
  modifierOneShot: {
    backgroundColor: CommandPadPalette.MODIFIER_ONE_SHOT,
    borderColor: 'transparent',
  },
  modifierLocked: {
    backgroundColor: CommandPadPalette.MODIFIER_LOCKED,
    borderColor: appearance.border,
  },
  // A ring button's place; its look is the backplate inside (`ringButton`).
  ringSlot: {
    position: 'absolute',
    width: PAD_RING_BUTTON,
    height: PAD_RING_BUTTON,
  },
  ringButton: {
    ...glass,
    width: PAD_RING_BUTTON,
    height: PAD_RING_BUTTON,
    borderRadius: PAD_RING_BUTTON / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggle: {
    ...glass,
    position: 'absolute',
    width: PAD_TOGGLE,
    height: PAD_TOGGLE,
    borderRadius: PAD_TOGGLE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  active: {
    backgroundColor: colorWithOpacity(appearance.accent, 24),
    borderColor: appearance.accent,
  },
  pressed: {
    backgroundColor: colorWithOpacity(appearance.light ? '#000000' : '#ffffff', 34),
    transform: [{ scale: 0.94 }],
  },
  opaque: {
    backgroundColor: appearance.card,
  },
  opaqueStrong: {
    backgroundColor: appearance.cardActive,
  },
  opaquePressed: {
    backgroundColor: appearance.cardActive,
    transform: [{ scale: 0.94 }],
  },
  // Picked up to move: a little larger, edged in the accent.
  lifted: {
    borderColor: appearance.accent,
    transform: [{ scale: 1.12 }],
  },
  disabled: {
    opacity: 0.4,
  },
  chips: {
    position: 'absolute',
    flexDirection: 'row',
    gap: 6,
  },
  chip: {
    height: 22,
    lineHeight: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    overflow: 'hidden',
    fontSize: 11,
    fontWeight: '700',
    color: '#000000',
  },
  chipOneShot: {
    backgroundColor: CommandPadPalette.MODIFIER_ONE_SHOT,
  },
  chipLocked: {
    backgroundColor: CommandPadPalette.MODIFIER_LOCKED,
    borderWidth: 1,
    borderColor: appearance.border,
  },
  hintRow: {
    position: 'absolute',
  },
  // The layer hint line's type (`CommandPadLayer`) on a solid backplate, readable over any output.
  ringHint: {
    minHeight: PAD_HINT_HEIGHT,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: PAD_HINT_HEIGHT / 2,
    overflow: 'hidden',
    fontSize: 11,
    lineHeight: PAD_HINT_HEIGHT - 6,
    color: appearance.foreground,
    backgroundColor: appearance.card,
  },
  // The keyboard button's two symbols, one over the other.
  symbols: {
    width: 18,
    height: 18,
  },
  });
};
