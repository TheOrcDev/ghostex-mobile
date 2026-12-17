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
import { drawnMaskState } from '../../../broadcast/drawnRegistry';
import { drawnMarkdown } from '../../../broadcast/markup';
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

/**
 * Whether the drawn-text mask (src/broadcast/reactNative.tsx) masks anything in a drawn field of `scope` that the chat
 * core left as it is: then the core's own masked text is not what is drawn, and its answer can't be trusted.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the core finds a selection's real words by matching it against its own masked
 * text; where the drawn-text mask had also hidden a value the core had not, the dots matched the core's mask elsewhere
 * and Add to Chat quoted the wrong secret (Astra seventeenth and nineteenth checks: `Password: abc123` and
 * `Password: ``xyz789``` in one reply). Until the phone's chat core is rebuilt from the desktop's, its older rules
 * disagree more often, and the selection is quoted masked. The phone's selection reports only the words, never where they sit, so when the
 * two masks disagree anywhere in the message the selection is quoted as drawn, masked; when they agree the core
 * resolves it. `copyText` and the `real…` twins are never drawn, so they don't count (eighteenth check).
 */
function masksDisagree(scope: unknown): boolean {
  const mask = drawnMaskState();
  if (!mask.on) return false;
  const visit = (value: unknown, depth: number): boolean => {
    if (typeof value === 'string') {
      // The desktop's Markdown rules (src/broadcast/markup.ts), then the drawn-text extras on the text as drawn.
      if (mask.markdown(value) !== value) return true;
      const drawn = drawnMarkdown(value);
      return mask.mask(drawn) !== drawn;
    }
    if (depth > 4 || value === null || typeof value !== 'object') return false;
    if (Array.isArray(value)) return value.some((item) => visit(item, depth + 1));
    return Object.entries(value).some(
      ([key, item]) => key !== 'copyText' && !key.startsWith('real') && visit(item, depth + 1),
    );
  };
  return visit(scope, 0);
}

/** A message's words and what surrounds them; `accessible` is false where an outer press already speaks for the message. */
export function MessageSelection({
  openMenu,
  scope,
  style,
  accessible = true,
  children,
}: {
  /** `selectedWords`: the real words for actions; `drawnWords`: the masked selection as drawn for Reply preview. */
  openMenu: (selectedWords?: string, drawnWords?: string) => void;
  /** The message or card object from the document for `gx_real_selection({"scope", "selected"})`; never drawn. */
  scope?: unknown;
  style?: StyleProp<ViewStyle>;
  accessible?: boolean;
  children: ReactNode;
}) {
  const resolve = (selected: string): Promise<string> =>
    scope !== undefined && scope !== null && !masksDisagree(scope)
      ? realSelectionOf(scope, selected)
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
            void resolve(text).then((resolved) => openMenu(resolved, text));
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
