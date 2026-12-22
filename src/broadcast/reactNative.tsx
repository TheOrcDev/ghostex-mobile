/**
 * What every module in src/ and App.tsx gets when it imports `react-native` (metro.config.js sends it here): React
 * Native itself, with the components that draw text masked while Broadcast mode is on.
 *
 * - `Text` masks the strings it draws, and its nested `Text` children's, as one string, so a value split over styled
 *   runs (a highlighted search match, a bold name) is still found whole and its mask drawn where it starts.
 * - `Text`, `TextInput`, `View`, `Image`, `Pressable`, `Switch` and the `Touchable*` components mask
 *   `accessibilityLabel`, `accessibilityHint`, `aria-label` and `placeholder` (an `Image` also `alt`); a read-only
 *   `TextInput` also masks its value. A label that holds a command (`commandLabel`) masks the command as the drawn
 *   command is, as text a shell runs.
 * - `Alert.alert` and `Alert.prompt` mask their title, message and button words; so does
 *   `AccessibilityInfo.announceForAccessibility` what it says.
 * - `Animated.Text`, `Animated.View` and `Animated.Image` are built on the masked components.
 *
 * An editable field's own text is never masked here, and the chat box's field draws through `RawText`/`RawTextInput`
 * (src/broadcast/rawText.ts), since it draws the draft it edits (masking it is the follow-up chat box PR). With Broadcast mode off every component renders React
 * Native's own with the same props (a `commandLabel` turned into its plain `accessibilityLabel`).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: masking each drawn string where it is drawn kept missing surfaces: fifteen
 * review rounds each found new unmasked strings (titles, labels, captions, button words, alerts). Every drawn string
 * now goes through the mask by default, and only the chat box and editable fields opt out (the transcript did too
 * until the sixteenth check found values split by Markdown markup). A module that imports `react-native` cannot reach
 * the raw components except through rawText.ts.
 * SEE-ALSO: metro.config.js, src/broadcast/drawnMask.ts, src/broadcast/rawText.ts.
 */

import {
  cloneElement,
  createElement,
  Fragment,
  isValidElement,
  useSyncExternalStore,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react';
import * as RN from 'react-native';

import {
  CODE_CLOSE,
  CODE_OPEN,
  CODE_SPAN_PROP,
  COMMAND_LABEL_PROP,
  applyDrawnSpans,
  drawnMaskState,
  subscribeDrawnMask,
  type CommandLabel,
  type DrawnMaskState,
  type DrawnSpan,
} from './drawnRegistry';
import type { CodeRange } from './shellWords';

export * from 'react-native';

/**
 * CDXC:ScreenshotMode 2026-12-22 WHY: in a development build React Refresh reads every export of this module as it
 * loads, and React Native's own `PushNotificationIOS` throws there on an iPhone, since the app does not link that
 * native module: the app would crash at launch. Nothing uses it (notifications go through expo-notifications).
 */
export const PushNotificationIOS = undefined;

type AnyProps = Record<string, unknown>;

const LABEL_PROPS = ['accessibilityLabel', 'accessibilityHint', 'aria-label', 'placeholder'] as const;
const READ_ONLY_VALUE_PROPS = ['value', 'defaultValue'] as const;
const NO_PROPS = [] as const;

/** Set on a nested `Text` whose strings its parent already masked with the parent's own. */
const MASKED_ABOVE = 'gxMaskedAbove';

function useDrawnMask(): DrawnMaskState {
  return useSyncExternalStore(subscribeDrawnMask, drawnMaskState);
}

/**
 * `props` with its label props (and `extra`) masked; the same object when nothing changes. A label that holds a command
 * (`commandLabel`) becomes the `accessibilityLabel`, its command masked as text a shell runs.
 */
function maskedLabels<P extends AnyProps>(props: P, mask: DrawnMaskState, extra: readonly string[] = NO_PROPS): P {
  const command = props[COMMAND_LABEL_PROP] as CommandLabel | undefined;
  let out: AnyProps | null = null;
  const visit = (key: string) => {
    const value = props[key];
    if (typeof value !== 'string' || value.length === 0) return;
    const shown = mask.mask(value);
    if (shown === value) return;
    out ??= { ...props };
    out[key] = shown;
  };
  for (const key of LABEL_PROPS) if (command === undefined || key !== 'accessibilityLabel') visit(key);
  for (const key of extra) visit(key);
  if (command !== undefined) {
    out ??= { ...props };
    delete out[COMMAND_LABEL_PROP];
    out.accessibilityLabel =
      mask.mask(command.lead) + (command.runnable ? maskedCommand(command.command, mask) : mask.mask(command.command));
  }
  return (out ?? props) as P;
}

/** `props` with Broadcast mode off: a label that holds a command (`commandLabel`) becomes the `accessibilityLabel`. */
function plainLabels<P extends AnyProps>(props: P): P {
  const command = props[COMMAND_LABEL_PROP] as CommandLabel | undefined;
  if (command === undefined) return props;
  const { [COMMAND_LABEL_PROP]: _command, ...rest } = props;
  return { ...rest, accessibilityLabel: command.lead + command.command } as unknown as P;
}

/** `command` as Broadcast mode draws it in a `commandText` field: read as text a shell runs. */
function maskedCommand(command: string, mask: DrawnMaskState): string {
  const marks: Mark[] = [
    { at: 0, kind: 'codeOpen', block: true, runnable: true },
    { at: command.length, kind: 'codeClose' },
  ];
  return applyDrawnSpans(command, spansOfThreeReads(command, marks, mask));
}

// ---- Text ----------------------------------------------------------------------------------------------------------

/** A nested element whose strings belong to the parent's text: a fragment, or a masked `Text` not yet masked above. */
function joinsParent(node: ReactElement): node is ReactElement<AnyProps> {
  if (node.type === Fragment) return true;
  return node.type === BroadcastText && (node.props as AnyProps)[MASKED_ABOVE] !== true;
}

/**
 * The strings children draw, joined. `marks` are where the structure of the nested elements sits (never drawn): a code
 * span's ends and every other nested element's ends, each at its index in the joined text.
 */
type Joined = { parts: string[]; length: number; starts: number[]; marks: Mark[] };
type Mark = {
  readonly at: number;
  readonly kind: 'codeOpen' | 'codeClose' | 'inline';
  /** A code block (not a code span), and text a shell runs (every code span, a `RUNNABLE_CODE` block). */
  readonly block?: boolean;
  readonly runnable?: boolean;
};

function gather(node: ReactNode, joined: Joined): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') {
    const piece = String(node);
    joined.starts.push(joined.length);
    joined.parts.push(piece);
    joined.length += piece.length;
    return;
  }
  if (Array.isArray(node)) {
    for (const child of node) gather(child as ReactNode, joined);
    return;
  }
  if (isValidElement(node) && joinsParent(node)) {
    const prop = node.props[CODE_SPAN_PROP];
    const code = prop === true || prop === 'block' || prop === 'runnable';
    joined.marks.push({
      at: joined.length,
      kind: code ? 'codeOpen' : 'inline',
      block: prop === 'block' || prop === 'runnable',
      runnable: prop === true || prop === 'runnable',
    });
    gather(node.props.children as ReactNode, joined);
    joined.marks.push({ at: joined.length, kind: code ? 'codeClose' : 'inline' });
    return;
  }
  // Any other element draws its own text (and masks it there): a word break, so no value runs across it.
  joined.parts.push(' ');
  joined.length += 1;
}

/**
 * The spans of a line whose children nest elements (code spans, links, emphasis), read as the desktop reads drawn
 * chat Markdown (`markup.rs`, src/broadcast/markup.ts): with each code span between `CODE_OPEN` and `CODE_CLOSE` and the
 * rest joined, for everything; with everything joined, for tokens only (``10.20.`30`.40``); and with every nested
 * element apart, for tokens only (`prod-db[1](…)`). Never `name=value` on the token reads. Every span is then clipped to
 * one shell word of the line, its code spans read as code (src/broadcast/shellWords.ts), and overlapping ones join, the
 * first one's mask drawn.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: this is the plain detector on what the phone's own parser draws. Chat Markdown is
 * masked on its source with a CommonMark reading first; this pass adds the masks of the phone's drawing, so where the two
 * parsers differ the line can only gain dots (coordinator, 2026-12-17).
 */
function spansOfThreeReads(text: string, marks: readonly Mark[], mask: DrawnMaskState): readonly DrawnSpan[] {
  const read = (insert: (kind: Mark['kind']) => string) => {
    const parts: string[] = [];
    // The index in `text` of each character of the read, -1 for an inserted one.
    const from: number[] = [];
    // Where each mark sits in the read, before what it inserts.
    const at: number[] = [];
    let last = 0;
    for (const mark of [...marks, { at: text.length, kind: null }]) {
      parts.push(text.slice(last, mark.at));
      for (let index = last; index < mark.at; index++) from.push(index);
      last = mark.at;
      if (mark.kind === null) break;
      at.push(from.length);
      const added = insert(mark.kind);
      parts.push(added);
      for (let index = 0; index < added.length; index++) from.push(-1);
    }
    return { read: parts.join(''), from, at };
  };
  const back = (spans: readonly DrawnSpan[], from: readonly number[]): DrawnSpan[] => {
    const out: DrawnSpan[] = [];
    for (const span of spans) {
      let start = -1;
      let end = -1;
      for (let index = span.start; index < span.end; index++) {
        if (from[index]! < 0) continue;
        if (start < 0) start = from[index]!;
        end = from[index]! + 1;
      }
      // The kept prefix (`sk-ant-`) holds only when nothing was inserted in the span.
      const keep = end - start === span.end - span.start ? span.keep : 0;
      if (start >= 0) out.push({ ...span, start, end, keep });
    }
    return out;
  };
  const values = read((kind) => (kind === 'codeOpen' ? CODE_OPEN : kind === 'codeClose' ? CODE_CLOSE : ''));
  const apart = read(() => ' ');
  const code: CodeRange[] = [];
  // Where runnable code sits in the values read, between its markers.
  const runnable: CodeRange[] = [];
  let open: number | null = null;
  for (let index = 0; index < marks.length; index++) {
    const mark = marks[index]!;
    if (mark.kind === 'codeOpen') open = index;
    else if (mark.kind === 'codeClose' && open !== null) {
      const opened = marks[open]!;
      const range = { inline: opened.block !== true, runnable: opened.runnable === true };
      code.push({ start: opened.at, end: mark.at, ...range });
      if (range.runnable) runnable.push({ start: values.at[open]! + 1, end: values.at[index]!, ...range });
      open = null;
    }
  }
  return mask.clip(text, code, [
    ...back(mask.found(values.read, true, runnable), values.from),
    ...mask.found(text, false, NO_RANGES),
    ...back(mask.found(apart.read, false, NO_RANGES), apart.from),
  ]);
}

/** Where `rebuild` is: the next string piece, and the first span that can still reach it (pieces come in order). */
type Cursor = { index: number; span: number };

/** The part `[start, end)` of `text` as drawn: a span that starts here draws its whole mask here, the rest nothing. */
function maskedPiece(text: string, start: number, end: number, spans: readonly DrawnSpan[], at: Cursor): string {
  while (at.span < spans.length && spans[at.span]!.end <= start) at.span++;
  let out = '';
  let cursor = start;
  for (let index = at.span; index < spans.length; index++) {
    const span = spans[index]!;
    if (span.start >= end) break;
    if (span.start > cursor) out += text.slice(cursor, span.start);
    if (span.start >= start) out += span.replacement;
    cursor = Math.min(span.end, end);
  }
  return out + text.slice(cursor, end);
}

function rebuild(
  node: ReactNode,
  text: string,
  starts: readonly number[],
  spans: readonly DrawnSpan[],
  at: Cursor,
): ReactNode {
  if (node === null || node === undefined || typeof node === 'boolean') return node;
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') {
    const start = starts[at.index++] ?? 0;
    const real = String(node);
    const shown = maskedPiece(text, start, start + real.length, spans, at);
    return shown === real ? node : shown;
  }
  if (Array.isArray(node)) return node.map((child) => rebuild(child as ReactNode, text, starts, spans, at));
  if (isValidElement(node) && joinsParent(node)) {
    const children = rebuild(node.props.children as ReactNode, text, starts, spans, at);
    return cloneElement(node, node.type === Fragment ? { children } : { children, [MASKED_ABOVE]: true });
  }
  return node;
}

const NO_RANGES: readonly CodeRange[] = [];

/**
 * `children` with every private value masked, read as the one string they draw; the same value when none is. A code
 * block's text (`block`) is read as code, and as text a shell runs when it is `'runnable'`.
 */
function maskedChildren(children: ReactNode, mask: DrawnMaskState, block: 'block' | 'runnable' | null): ReactNode {
  const joined: Joined = { parts: [], length: 0, starts: [], marks: [] };
  gather(children, joined);
  if (joined.starts.length === 0) return children;
  const text = joined.parts.join('');
  if (block) {
    joined.marks.unshift({ at: 0, kind: 'codeOpen', block: true, runnable: block === 'runnable' });
    joined.marks.push({ at: text.length, kind: 'codeClose' });
  }
  const spans = joined.marks.length === 0 ? mask.spans(text) : spansOfThreeReads(text, joined.marks, mask);
  if (spans.length === 0) return children;
  return rebuild(children, text, joined.starts, spans, { index: 0, span: 0 });
}

function BroadcastText(props: RN.TextProps): ReactElement {
  const mask = useDrawnMask();
  if (!mask.on) {
    const labelled = plainLabels(props as RN.TextProps & AnyProps);
    if (labelled[CODE_SPAN_PROP] === undefined) return createElement(RN.Text, labelled);
    const { [CODE_SPAN_PROP]: _code, ...plain } = labelled;
    return createElement(RN.Text, plain);
  }
  const { [MASKED_ABOVE]: maskedAbove, [CODE_SPAN_PROP]: code, ...rest } = props as RN.TextProps & AnyProps;
  const labelled = maskedLabels(rest, mask);
  if (maskedAbove === true) return createElement(RN.Text, labelled);
  const children = maskedChildren(
    rest.children as ReactNode,
    mask,
    code === 'block' || code === 'runnable' ? code : null,
  );
  return createElement(RN.Text, children === rest.children ? labelled : { ...labelled, children });
}

export const Text = BroadcastText as unknown as typeof RN.Text;

// ---- Fields and controls -------------------------------------------------------------------------------------------

function BroadcastTextInput(props: RN.TextInputProps): ReactElement {
  const mask = useDrawnMask();
  if (!mask.on) return createElement(RN.TextInput, plainLabels(props as AnyProps));
  const readOnly = props.editable === false || props.readOnly === true;
  return createElement(
    RN.TextInput,
    maskedLabels(props as AnyProps, mask, readOnly ? READ_ONLY_VALUE_PROPS : NO_PROPS),
  );
}
// `TextInput.State` (the focused field) is read through the masked component too.
Object.assign(BroadcastTextInput, { State: RN.TextInput.State });

export const TextInput = BroadcastTextInput as unknown as typeof RN.TextInput;

/** What React keeps on a component itself; everything else on it is the component's own API (`Image.getSize`). */
const REACT_OWN_KEYS = new Set(['$$typeof', 'render', 'compare', 'type', 'displayName', 'propTypes', 'defaultProps']);

function labelled<C>(Component: C, name: string, extra: readonly string[] = NO_PROPS): C {
  function Labelled(props: AnyProps): ReactElement {
    const mask = useDrawnMask();
    return createElement(
      Component as ComponentType<AnyProps>,
      mask.on ? maskedLabels(props, mask, extra) : plainLabels(props),
    );
  }
  Labelled.displayName = name;
  // The component's own statics (`Image.getSize`, `Image.prefetch`) are read through the masked component too.
  for (const key of Object.getOwnPropertyNames(Component)) {
    if (REACT_OWN_KEYS.has(key) || key in Labelled) continue;
    const descriptor = Object.getOwnPropertyDescriptor(Component, key);
    if (descriptor !== undefined) Object.defineProperty(Labelled, key, descriptor);
  }
  return Labelled as unknown as C;
}

/*
 * CDXC:ScreenshotMode 2026-12-17 WHY: a screen reader speaks a `View`'s or an `Image`'s label aloud, so a stream with
 * VoiceOver or TalkBack on would carry them; they are masked as the controls' are (Orc, after the fifteenth check).
 */
export const View = labelled(RN.View, 'View');
export const Image = labelled(RN.Image, 'Image', ['alt']);

export const Pressable = labelled(RN.Pressable, 'Pressable');
export const Switch = labelled(RN.Switch, 'Switch');
export const TouchableOpacity = labelled(RN.TouchableOpacity, 'TouchableOpacity');
export const TouchableHighlight = labelled(RN.TouchableHighlight, 'TouchableHighlight');
export const TouchableWithoutFeedback = labelled(RN.TouchableWithoutFeedback, 'TouchableWithoutFeedback');
export const TouchableNativeFeedback = labelled(RN.TouchableNativeFeedback, 'TouchableNativeFeedback');

// ---- Alert ---------------------------------------------------------------------------------------------------------

type AlertButtons = RN.AlertButton[] | undefined;

function maskedButtons(buttons: AlertButtons, mask: DrawnMaskState): AlertButtons {
  return buttons?.map((button) =>
    typeof button.text === 'string' ? { ...button, text: mask.mask(button.text) } : button,
  );
}

export const Alert = {
  alert(...[title, message, buttons, options]: Parameters<typeof RN.Alert.alert>): void {
    const mask = drawnMaskState();
    if (!mask.on) {
      RN.Alert.alert(title, message, buttons, options);
      return;
    }
    RN.Alert.alert(
      typeof title === 'string' ? mask.mask(title) : title,
      typeof message === 'string' ? mask.mask(message) : message,
      maskedButtons(buttons, mask),
      options,
    );
  },
  prompt(...args: Parameters<typeof RN.Alert.prompt>): void {
    const mask = drawnMaskState();
    if (mask.on) {
      const [title, message, callbackOrButtons] = args;
      if (typeof title === 'string') args[0] = mask.mask(title);
      if (typeof message === 'string') args[1] = mask.mask(message);
      if (Array.isArray(callbackOrButtons)) args[2] = maskedButtons(callbackOrButtons, mask);
    }
    RN.Alert.prompt(...args);
  },
} as unknown as typeof RN.Alert;

// ---- AccessibilityInfo -------------------------------------------------------------------------------------------

/** What a screen reader is told to say aloud is masked as a label is. */
export const AccessibilityInfo = Object.defineProperties(
  {},
  {
    ...Object.getOwnPropertyDescriptors(RN.AccessibilityInfo),
    announceForAccessibility: {
      value: (announcement: string) =>
        RN.AccessibilityInfo.announceForAccessibility(drawnMaskState().mask(announcement)),
      enumerable: true,
    },
    announceForAccessibilityWithOptions: {
      value: (
        ...[announcement, options]: Parameters<typeof RN.AccessibilityInfo.announceForAccessibilityWithOptions>
      ) => RN.AccessibilityInfo.announceForAccessibilityWithOptions(drawnMaskState().mask(announcement), options),
      enumerable: true,
    },
  },
) as typeof RN.AccessibilityInfo;

// ---- Animated ------------------------------------------------------------------------------------------------------

/*
 * React Native builds its own `Animated.Text`, `Animated.View` and `Animated.Image` on its own components, past the
 * masked ones; these are the same `createAnimatedComponent` over the masked `Text`, `View` and `Image`. Reanimated's
 * are left alone: no app module gives them a label that is not a fixed word.
 */
const animatedMasked = {
  Text: RN.Animated.createAnimatedComponent(Text),
  View: RN.Animated.createAnimatedComponent(View),
  Image: RN.Animated.createAnimatedComponent(Image),
};

export const Animated = Object.defineProperties(
  {},
  {
    ...Object.getOwnPropertyDescriptors(RN.Animated),
    Text: { value: animatedMasked.Text, enumerable: true },
    View: { value: animatedMasked.View, enumerable: true },
    Image: { value: animatedMasked.Image, enumerable: true },
  },
) as typeof RN.Animated;
