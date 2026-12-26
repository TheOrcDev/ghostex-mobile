/**
 * The suggested next message on the phone: Claude's guess at what you type next after a reply (the core's
 * `composerNextMessage`, gx-chat-core `composer/next_message.rs`), as a pill above the chat box and the Inbox dock.
 * A tap puts it in the chat box with the keyboard up, a sideways swipe dismisses it, and a long press opens a sheet
 * with Disable suggested prompts and Dismiss.
 *
 * CDXC:SessionChat 2026-12-03 DECISION:
 * User (phone page Q5975 "chip above", Q5976 "put in box"; note: "should be a setting that we can enable or disable /
 * should appear as a simple pill that wraps when too long (above the inbox bar) that appears above the chat box /
 * swiping on it removes it / clicking on it adds the text to the box / and we need to indicate that this is suggested
 * text with an icon like a light bulb at the start of the pill / and no need for x to remove this suggested pill / make
 * long pressing on it show options like disable suggested prompts + dismiss prompt (show in a bottom sheet)"). The pill
 * is the chat strip's neutral pill (hairline, no fill) with a bulb first, its text wrapping onto more lines rather than
 * cut. Dismiss is the desktop's Esc (`dismissNextMessage`: this guess stays hidden, the next one shows). Disable saves
 * Claude Code's Suggested prompts off on the chat's computer (`claudePromptSuggestions`, the switch in Settings > Agents
 * > Claude Code on the computer and Settings › Computer › Agents here), which Ghostex then forces off for its Claude
 * chats whatever Claude Code's own setting says (Q5936; server/src/agents/claude_prompt_suggestions.rs).
 * Off since 2026-12-26: the chat mounts the pill only while `SUGGESTED_PROMPTS_ON_PHONE` (suggestedPromptsOnPhone.ts).
 * SEE-ALSO: src/screens/settings/AgentPage.tsx (the phone's switch), apps/desktop/src/app/native_chat/
 * composer.rs (the desktop's faint text and Tab).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, Text, View, type AccessibilityActionEvent } from 'react-native';

import type { UserAction } from '../../rust/actions';
import type { ChatDocument } from '../../rust/document';
import { chatMachineLink } from '../../rust/machine-link';
import type { RustChatTarget } from '../../rust/host';
import { MenuSheet, type MenuRow } from '../composer/MenuSheet';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { COMPOSER_TOP_PADDING, STACK_GAP } from './NativeChatCards';

/** The computer's switch (packages/settings-catalog defaults.rs). */
const PROMPT_SUGGESTIONS_SETTING = 'claudePromptSuggestions';
/** How far a swipe must carry the pill, or how fast, before letting go dismisses it. */
const DISMISS_DISTANCE = 80;
const DISMISS_VELOCITY = 0.6;
/** A move this far sideways, and more sideways than up or down, is a swipe rather than a tap. */
const SWIPE_SLOP = 10;
const SAVE_TIMEOUT_MS = 15_000;

/** The guess the chat box would take now, or null. */
export function suggestedPrompt(document: ChatDocument | null): string | null {
  const text = document?.composerNextMessage;
  return typeof text === 'string' && text.trim().length > 0 ? text.trim() : null;
}

export function SuggestedPromptPill({
  document,
  dispatch,
  machine,
  gapBelow,
  onAccepted,
  onToast,
}: {
  document: ChatDocument | null;
  dispatch: (action: UserAction) => void;
  /** The chat's computer, whose setting Disable saves. */
  machine: RustChatTarget['machine'] | null;
  /** Room under the pill: the stack's gap when the chat box is next, none when the Inbox dock is. */
  gapBelow: number;
  /** The guess went into the chat box: the screen brings the keyboard up. */
  onAccepted: () => void;
  onToast: (message: string, error: boolean) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const text = suggestedPrompt(document);
  const [menuOpen, setMenuOpen] = useState(false);
  /** The guess this phone swiped away or disabled, hidden before the core's answer arrives. */
  const [hidden, setHidden] = useState<string | null>(null);
  const offset = useRef(new Animated.Value(0)).current;
  const width = useRef(0);

  // A new guess starts in place; once the core has none, a later guess with the same words shows again.
  useEffect(() => {
    offset.setValue(0);
    if (text === null) setHidden(null);
  }, [text, offset]);

  const dismiss = (): void => {
    if (text === null) return;
    setHidden(text);
    dispatch({ type: 'dismissNextMessage' });
  };
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > SWIPE_SLOP && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, gesture) => offset.setValue(gesture.dx),
        onPanResponderRelease: (_, gesture) => {
          const away = Math.abs(gesture.dx) > DISMISS_DISTANCE || Math.abs(gesture.vx) > DISMISS_VELOCITY;
          if (!away) {
            Animated.spring(offset, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
            return;
          }
          const side = (gesture.dx === 0 ? gesture.vx : gesture.dx) < 0 ? -1 : 1;
          Animated.timing(offset, {
            toValue: side * Math.max(width.current, 320),
            duration: 160,
            useNativeDriver: true,
          }).start(() => dismissRef.current());
        },
        onPanResponderTerminate: () => {
          Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [offset],
  );

  const disable = (): void => {
    dismiss();
    if (machine === null) {
      onToast('Suggestions still on. Reconnect to the computer, then try again.', true);
      return;
    }
    void chatMachineLink(machine)
      .rpc(
        'dispatchRendererCommand',
        { action: 'updateSettingsPatch', payload: { patch: { [PROMPT_SUGGESTIONS_SETTING]: false } } },
        SAVE_TIMEOUT_MS,
      )
      .then(
        (answer) =>
          onToast(
            answer.error === null
              ? 'Suggested prompts are off. Turn them back on in Settings › Computer › Agents.'
              : `Couldn't turn off suggested prompts: ${answer.error.message}`,
            answer.error !== null,
          ),
        (error: unknown) =>
          onToast(`Couldn't turn off suggested prompts: ${error instanceof Error ? error.message : String(error)}`, true),
      );
  };

  const rows: MenuRow[] = [
    {
      label: 'Disable suggested prompts',
      description: 'Claude stops guessing your next message in every Claude chat on this computer.',
      iconPath: 'titlebar/eye-off.svg',
      command: { local: 'disable' },
    },
    {
      label: 'Dismiss',
      description: 'Hide this one. The next reply can bring a new one.',
      iconPath: 'titlebar/x.svg',
      command: { local: 'dismiss' },
    },
  ];

  const sheet = (
    <MenuSheet
      rows={menuOpen ? rows : null}
      title="Suggested prompt"
      onClose={() => setMenuOpen(false)}
      onCommand={(command) => {
        if (command.local === 'disable') disable();
        else if (command.local === 'dismiss') dismiss();
      }}
    />
  );

  if (text === null || text === hidden) return sheet;
  const onAccessibilityAction = (event: AccessibilityActionEvent): void => {
    if (event.nativeEvent.actionName === 'dismiss') dismiss();
    else if (event.nativeEvent.actionName === 'longpress') setMenuOpen(true);
  };
  return (
    <>
      <View style={[styles.column, { paddingBottom: gapBelow }]}>
        <Animated.View
          {...swipe.panHandlers}
          onLayout={(event) => {
            width.current = event.nativeEvent.layout.width;
          }}
          style={[
            styles.slide,
            {
              transform: [{ translateX: offset }],
              opacity: offset.interpolate({
                inputRange: [-240, 0, 240],
                outputRange: [0.2, 1, 0.2],
                extrapolate: 'clamp',
              }),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Suggested prompt: ${text}`}
            accessibilityHint="Puts it in the chat box. Swipe to dismiss, hold for options."
            accessibilityActions={[
              { name: 'dismiss', label: 'Dismiss' },
              { name: 'longpress', label: 'Options' },
            ]}
            onAccessibilityAction={onAccessibilityAction}
            onPress={() => {
              dispatch({ type: 'acceptNextMessage' });
              onAccepted();
            }}
            onLongPress={() => setMenuOpen(true)}
            style={({ pressed }) => [styles.pill, pressed ? styles.pillPressed : null]}
          >
            <View style={styles.icon}>
              <Glyph name="bulb" size={14} color={P.cardMuted} />
            </View>
            <Text style={styles.label}>{text}</Text>
          </Pressable>
        </Animated.View>
      </View>
      {sheet}
    </>
  );
}

/** The room under the pill: none over the Inbox dock (it brings its own gap), else the stack's gap. */
export function suggestedPromptGapBelow(dockShown: boolean): number {
  return dockShown ? 0 : STACK_GAP - COMPOSER_TOP_PADDING;
}

const useStyles = themedStyles((P) => ({
  /** The Inbox dock's column (WorkCards.tsx `dockColumn`), so the pill lines up with it. */
  column: {
    width: '100%',
    maxWidth: 768,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingTop: STACK_GAP,
  },
  slide: { alignSelf: 'flex-start', maxWidth: '100%' },
  /** The chat strip's pill (ChatPills.tsx `pill`), rounder corners that still suit two or three lines. */
  pill: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    maxWidth: '100%',
    minHeight: 25,
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: P.ink(0.1),
  },
  pillPressed: { backgroundColor: P.ink(0.08) },
  /** The bulb sits on the first line's middle (19pt line, 14pt glyph). */
  icon: { paddingTop: 2.5 },
  label: { flexShrink: 1, minWidth: 0, color: P.primary, fontSize: 13, lineHeight: 19 },
}));
