/**
 * Holding a message on the phone (CDXC:SessionChat 2026-10-21 DECISION in `MessageActions.tsx`):
 * the words take the platform's own selection, whose menu offers Copy, Add to Chat (the selected
 * words, quoted by the core as the menu's row does) and More (the message's menu); a hold anywhere
 * else in the message opens that menu straight away. The native view decides which hold is which
 * (`GhostexSelectionMenuView.kt` on Android, `GhostexSelectionMenuView.swift` on iOS), so no JS
 * long press races the selection.
 *
 * CDXC:SessionChat 2026-10-21 SEE-ALSO: the two native views give holds the same owners (words,
 * links and pills, `OWNS_HOLD`, everything else) and the menu the same three items; change both.
 */
import type { ReactNode } from 'react';
import { Platform, type AccessibilityActionEvent, type StyleProp, type ViewStyle } from 'react-native';

import GhostexSelectionMenuView from '../../../../modules/ghostex-native/src/GhostexSelectionMenuView';
import { realSelectionOf } from '../../../broadcast/wasmMask';
import { addSelectionToChat } from './transcriptMenuStore';

/**
 * Whether a message's `Text` takes React Native's own selection, which the native view rewrites
 * (Android's `TextView`). iOS's cannot select part of itself, so it stays unselectable there and the
 * native view lays a selectable copy over the held paragraph instead.
 */
export const MESSAGE_TEXT_SELECTABLE = Platform.OS === 'android';

/**
 * The `nativeID` of an element inside a message whose own long press owns the hold (a picture with
 * a file behind it opens its file rows), so the message's menu does not open over it.
 */
export const OWNS_HOLD = 'ghostexOwnsHold';

/** What a screen reader says a message's hold does. */
export const MESSAGE_MENU_HINT = 'Hold the words to select them, or hold beside them for Copy and the message actions';

const MENU_ACTIONS = [{ name: 'longpress', label: 'Message options' }];

/** A screen reader's way to the message's menu, which it cannot reach by selecting words. */
export function messageMenuAccessibility(openMenu: () => void) {
  return {
    accessibilityActions: MENU_ACTIONS,
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'longpress') openMenu();
    },
  };
}

/** A JS press around message words takes no hold: the hold belongs to the selection (a release after it is no tap). */
export function ignoreHold(): void {}

/** A message's words and what surrounds them; `accessible` is false where an outer press already speaks for the message. */
export function MessageSelection({
  openMenu,
  shownText,
  realText,
  style,
  accessible = true,
  children,
}: {
  /** `selectedWords`: the words selected when the selection bar's More opened it. */
  openMenu: (selectedWords?: string) => void;
  /** The drawn Markdown field (`text` / `collapsedText`) and its `real*` twin while Broadcast mode masks it; never drawn. */
  shownText?: string;
  realText?: string;
  style?: StyleProp<ViewStyle>;
  accessible?: boolean;
  children: ReactNode;
}) {
  const resolve = (selected: string): Promise<string> =>
    shownText !== undefined && realText !== undefined && realText.length > 0 && realText !== shownText
      ? realSelectionOf(shownText, realText, selected)
      : Promise.resolve(selected);
  return (
    <GhostexSelectionMenuView
      style={style}
      onHold={() => openMenu()}
      onSelectionAction={({ nativeEvent }) => {
        // An app built before 2026-11-02 sends More without the words; Reply then quotes the message.
        const text = nativeEvent.text;
        if (nativeEvent.action === 'more') {
          if (typeof text === 'string' && text.length > 0) {
            void resolve(text).then((resolved) => openMenu(resolved));
          } else {
            openMenu(text);
          }
        } else {
          void resolve(text).then((resolved) => addSelectionToChat(resolved));
        }
      }}
      {...(accessible
        ? { accessible: true, accessibilityHint: MESSAGE_MENU_HINT, ...messageMenuAccessibility(openMenu) }
        : {})}
    >
      {children}
    </GhostexSelectionMenuView>
  );
}
