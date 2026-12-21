/**
 * 2-row keyboard accessory bar (terminal-screen.md §2).
 * - Fixed 88 height, terminal-background fill, trailing text-editor/dismiss
 *   controls + either 2 rows × 7 equal key pills or a Termux-style composer.
 * - Modifier latching: tap for one-shot; long-press to lock until tapped again.
 *   One-shot and locked states use distinct colors.
 * - Repeat-on-hold for arrows/BKSP/Home/End/PGUP/PGDN: fires once on press-in,
 *   then after 350ms repeats every 50ms until press-out/cancel; repeats reuse
 *   the modifiers captured on the initial press.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { GhostexNative, type KeyModifiers, type TerminalKey } from '../../../modules/ghostex-native/src';
import { useAgentHotkeysStore } from '../../settings/agentHotkeys';
import { resolveExtraKeysLayout, useExtraKeysStore, type ResolvedExtraKey } from '../../settings/extraKeys';
import { sendTextEditorDraft } from '../../terminal/notSentText';
import { useTerminalStore } from '../../terminal/sessions';
import { agentKeyPage, EXTRA_KEYS_PAGE, type KeyPageItem } from './keyBarPages';
import { colorWithOpacity } from '../../theme/palette';
import type { TerminalChrome } from '../../theme/terminalColours';
import { useTerminalColours } from '../../theme/useTerminalColours';
import { ArrowIcon, KeyboardDismissIcon, PencilIcon, ReturnIcon, SendIcon } from './icons';
import { useTerminalKeyInput } from './useTerminalKeyInput';

export const KEY_BAR_HEIGHT = 88;
const MODIFIER_ACTIVE_BG = '#007AFF';
const MODIFIER_LOCKED_BG = '#AF52DE';
const MODIFIER_LONG_PRESS_MS = 450;
const PAGE_HINT_LONG_PRESS_MS = 350;
const PAGE_HINT_TIMEOUT_MS = 3500;
/** Empty-state line keeping the hint slot's height stable while a page is open. */
const PAGE_HINT_PLACEHOLDER = 'Hold a key to see what it does';

/** Rendered key model: the user-editable layout from the extra-keys store. */
type KeyBarItem = ResolvedExtraKey;

/** Toggle pages opened by the base bar's PGUP/PGDN pills (keyBarPages.ts). */
type KeyBarPage = 'none' | 'extra' | 'agent';

/**
 * The bar's colours over the terminal's background: its fill is the terminal background, and the pills, separator,
 * editor and labels take the ink that reads on it (white washes over a dark terminal, black over a light one).
 */
function keyBarInk(chrome: TerminalChrome) {
  const wash = (percent: number): string => colorWithOpacity(chrome.ink, percent);
  return {
    surface: { backgroundColor: chrome.background },
    pagePanel: { backgroundColor: chrome.background, borderBottomColor: wash(12) },
    pageHint: { color: chrome.foreground },
    // Told apart from a hint by the muted ink alone: faded further, it would drop under 4.5:1 (`terminalChrome`).
    pageHintPlaceholder: { color: chrome.muted },
    trailingButton: { backgroundColor: wash(12) },
    separator: { backgroundColor: wash(25) },
    pill: { backgroundColor: wash(8), borderColor: wash(30) },
    pillPressed: { backgroundColor: wash(18) },
    pillLabel: { color: chrome.muted },
    editor: { borderColor: wash(30), backgroundColor: wash(8), color: chrome.foreground },
  };
}

export type TerminalKeyBarProps = {
  sessionKey: string;
  /** Resolved agent icon id of the shown session ('' / 'terminal' when none). */
  agentId: string;
  onDismissKeyboard: () => void;
};

export default function TerminalKeyBar({ sessionKey, agentId, onDismissKeyboard }: TerminalKeyBarProps) {
  const layout = useExtraKeysStore((state) => state.layout);
  const { chrome } = useTerminalColours();
  const ink = useMemo(() => keyBarInk(chrome), [chrome]);
  const agentHotkeyProfiles = useAgentHotkeysStore((state) => state.profiles);
  const [row1 = [], row2 = []] = resolveExtraKeysLayout(layout);
  const { input, modifiers } = useTerminalKeyInput(sessionKey);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorText, setShownEditorText] = useState(
    () => useTerminalStore.getState().textEditorDraftBySessionKey[sessionKey] ?? '',
  );
  const setEditorText = useCallback(
    (next: string): void => {
      useTerminalStore.getState().setTextEditorDraft(sessionKey, next);
      setShownEditorText(next);
    },
    [sessionKey],
  );
  const [page, setPage] = useState<KeyBarPage>('none');
  const [pageHint, setPageHint] = useState<string | null>(null);
  const agentPage = agentKeyPage(agentId, agentHotkeyProfiles);
  // A tab switch to an agent without hotkeys drops a stale open agent page.
  const activePage = page === 'agent' && agentPage === null ? 'none' : page;
  const pageRows = activePage === 'extra' ? EXTRA_KEYS_PAGE : activePage === 'agent' ? agentPage : null;
  const pageHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A focus hand-over to the terminal is in flight; the pen ignores further presses until it answers. */
  const handOverPending = useRef(false);

  const showPageHint = useCallback((hint: string): void => {
    if (pageHintTimer.current !== null) clearTimeout(pageHintTimer.current);
    setPageHint(hint);
    pageHintTimer.current = setTimeout(() => setPageHint(null), PAGE_HINT_TIMEOUT_MS);
  }, []);

  useEffect(
    () => () => {
      if (pageHintTimer.current !== null) clearTimeout(pageHintTimer.current);
    },
    [],
  );

  useEffect(() => {
    setEditorVisible(false);
    setShownEditorText(useTerminalStore.getState().textEditorDraftBySessionKey[sessionKey] ?? '');
    setPage('none');
    setPageHint(null);
  }, [sessionKey]);

  const sendKey = useCallback(
    (key: TerminalKey, mods: KeyModifiers): void => {
      void GhostexNative.sendKey(sessionKey, key, mods).catch(() => {
        // The native entry may be closed/failed; overlays surface that state.
      });
    },
    [sessionKey],
  );

  /**
   * Pen pressed. Opening swaps the key rows for the editor. Closing asks the terminal for first responder
   * while the editor, which holds it now, is still mounted: UIKit then moves the responder straight over and
   * the keyboard stays up. Removing the editor first would resign it, hide the keyboard and show it again.
   * The editor goes only once the native call has answered. A refusal or an error still closes it (the
   * keyboard then hides with the editor) and is logged, so the failure is not silent.
   */
  const toggleEditor = (): void => {
    input.stopRepeat();
    input.clearModifiers();
    if (!editorVisible) {
      setEditorVisible(true);
      return;
    }
    if (handOverPending.current) return;
    handOverPending.current = true;
    void (async () => {
      try {
        if (!(await GhostexNative.focusTerminal(sessionKey))) {
          console.warn(`Terminal key bar: the terminal refused the keyboard focus for session ${sessionKey}.`);
        }
      } catch (error) {
        console.warn(`Terminal key bar: handing the keyboard to the terminal failed for session ${sessionKey}.`, error);
      }
      handOverPending.current = false;
      setEditorVisible(false);
    })();
  };

  const submitEditor = (): void => {
    if (editorText.length === 0) {
      sendKey('enter', {});
      return;
    }
    void sendTextEditorDraft(sessionKey, editorText)
      .then((sent) => {
        if (!sent) return;
        setShownEditorText(useTerminalStore.getState().textEditorDraftBySessionKey[sessionKey] ?? '');
      })
      .catch(() => {
        // The terminal state overlay owns connection errors.
      });
  };

  const handleEditorKeyPress = (key: string): void => {
    // Once the draft is empty, editing keys retain their terminal meaning.
    // Software and hardware keyboards emit repeated key-press events while held.
    if (editorText.length !== 0) return;
    if (key === 'Backspace') sendKey('backspace', {});
    if (key === 'Delete') sendKey('delete', {});
  };

  // pageToggles: only the base rows turn PGUP/PGDN into page toggles; inside
  // an open page those pills stay real PgUp/PgDn keys.
  const renderItem = (item: KeyBarItem, pageToggles = false) => {
    if (
      pageToggles &&
      item.kind === 'key' &&
      (item.key === 'pageUp' || (item.key === 'pageDown' && agentPage !== null))
    ) {
      const target: KeyBarPage = item.key === 'pageUp' ? 'extra' : 'agent';
      const active = activePage === target;
      return (
        <View key={item.id} style={styles.cell}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={target === 'extra' ? 'Extra keys' : 'Agent hotkeys'}
            accessibilityState={{ selected: active }}
            style={[styles.pill, ink.pill, active && styles.pillActive]}
            onPress={() => {
              input.stopRepeat();
              input.selectionFeedback();
              setPageHint(null);
              setPage(active ? 'none' : target);
            }}
          >
            <Text style={[styles.pillLabel, ink.pillLabel, active && styles.pillLabelActive]} numberOfLines={1}>
              {target === 'extra' ? 'MORE' : 'AGENT'}
            </Text>
          </Pressable>
        </View>
      );
    }
    if (item.kind === 'modifier') {
      const mode = modifiers[item.modifier];
      const active = mode !== 'off';
      const locked = mode === 'locked';
      return (
        <View key={item.id} style={styles.cell}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityHint="Tap for one key, or hold to lock until tapped again"
            delayLongPress={MODIFIER_LONG_PRESS_MS}
            style={[
              styles.pill,
              ink.pill,
              styles.modifierPill,
              active && styles.pillActive,
              locked && styles.pillLocked,
            ]}
            onPress={() => input.toggleModifier(item.modifier, false)}
            onLongPress={() => input.toggleModifier(item.modifier, true)}
          >
            <Text style={[styles.pillLabel, ink.pillLabel, active && styles.pillLabelActive]} numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        </View>
      );
    }
    if (item.kind === 'text') {
      return (
        <View key={item.id} style={styles.cell}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.label}
            style={({ pressed }) => [styles.pill, ink.pill, pressed && ink.pillPressed]}
            onPress={() => input.insertText(item.text, item.sendEnter)}
          >
            <Text style={[styles.pillLabel, ink.pillLabel]} numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View key={item.id} style={styles.cell}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={item.returnGlyph === true ? 'New line' : item.label}
          style={({ pressed }) => [styles.pill, ink.pill, pressed && ink.pillPressed]}
          onPressIn={() => input.pressKey(item.key, item.mods, item.repeatable === true)}
          onPressOut={() => input.stopRepeat()}
        >
          {item.arrow !== undefined ? (
            <ArrowIcon direction={item.arrow} size={14} color={chrome.muted} />
          ) : item.returnGlyph === true ? (
            <ReturnIcon size={15} color={chrome.muted} />
          ) : (
            <Text style={[styles.pillLabel, ink.pillLabel]} numberOfLines={1}>
              {item.label}
            </Text>
          )}
        </Pressable>
      </View>
    );
  };

  /**
   * Page pills send on release and explain themselves on hold — so page keys
   * deliberately have no repeat-on-hold; the hold gesture belongs to the hint.
   */
  const renderPageItem = (item: KeyPageItem) => {
    if (item.kind === 'modifier') return renderItem(item);
    return (
      <View key={item.id} style={styles.cell}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={item.description}
          accessibilityHint="Hold to see what this key does"
          delayLongPress={PAGE_HINT_LONG_PRESS_MS}
          style={({ pressed }) => [styles.pill, ink.pill, pressed && ink.pillPressed]}
          onPress={() => {
            if (item.kind === 'sequence') input.sendSequence(item.steps);
            else if (item.kind === 'text') input.insertText(item.text, item.sendEnter);
            else input.pressKey(item.key, item.mods, false);
          }}
          onLongPress={() => showPageHint(`${item.label}: ${item.description}`)}
        >
          <Text style={[styles.pillLabel, ink.pillLabel]} numberOfLines={1}>
            {item.label}
          </Text>
        </Pressable>
      </View>
    );
  };

  return (
    <View>
      {!editorVisible && pageRows !== null ? (
        <View style={[styles.pagePanel, ink.pagePanel]}>
          <Text style={[styles.pageHint, ink.pageHint, pageHint === null && ink.pageHintPlaceholder]} numberOfLines={1}>
            {pageHint ?? PAGE_HINT_PLACEHOLDER}
          </Text>
          {pageRows.map((row, rowIndex) => (
            <View key={`page-row-${rowIndex}`} style={styles.pageRow}>
              {row.map(renderPageItem)}
            </View>
          ))}
        </View>
      ) : null}
      <View style={[styles.bar, ink.surface]}>
        {editorVisible ? (
          <View style={styles.editorContainer}>
            <TextInput
              autoFocus
              accessibilityLabel="Terminal text editor"
              autoCapitalize="none"
              autoCorrect
              keyboardType="default"
              multiline
              placeholder="Type text to send to the terminal"
              placeholderTextColor={chrome.muted}
              selectionColor="rgba(125,211,252,0.45)"
              spellCheck
              style={[styles.editor, ink.editor]}
              submitBehavior="newline"
              value={editorText}
              onChangeText={setEditorText}
              onKeyPress={(event) => handleEditorKeyPress(event.nativeEvent.key)}
            />
          </View>
        ) : (
          <View style={styles.rows}>
            <View style={styles.row}>{row1.map((item) => renderItem(item, true))}</View>
            <View style={styles.row}>{row2.map((item) => renderItem(item, true))}</View>
          </View>
        )}
        <View style={styles.trailingCluster}>
          <View style={[styles.separator, ink.separator]} />
          <View style={styles.trailingButtons}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editorVisible ? 'Show terminal keys' : 'Open text editor'}
              accessibilityState={{ selected: editorVisible }}
              style={[styles.trailingButton, ink.trailingButton, editorVisible && styles.trailingButtonActive]}
              onPress={toggleEditor}
            >
              <PencilIcon size={16} color={editorVisible ? '#FFFFFF' : chrome.foreground} />
            </Pressable>
            {editorVisible ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={editorText.length === 0 ? 'Send Enter to terminal' : 'Insert text into terminal'}
                style={[styles.trailingButton, ink.trailingButton]}
                onPress={submitEditor}
              >
                {editorText.length === 0 ? (
                  <SendIcon size={16} color={chrome.foreground} />
                ) : (
                  <ArrowIcon direction="up" size={16} color={chrome.foreground} />
                )}
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss keyboard"
                style={[styles.trailingButton, ink.trailingButton]}
                onPress={onDismissKeyboard}
              >
                <KeyboardDismissIcon size={16} color={chrome.foreground} />
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: KEY_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  /** Toggle page above the bar (fixed-height rows, same pill styling). */
  pagePanel: {
    paddingTop: 7,
    paddingHorizontal: 10,
    gap: 6,
    borderBottomWidth: 1,
    paddingBottom: 7,
  },
  pageRow: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  /** Fixed-height hold-to-explain line, so hints never shift the layout. */
  pageHint: {
    height: 16,
    fontSize: 11,
    lineHeight: 15,
    paddingHorizontal: 2,
  },
  trailingCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 12,
    gap: 8,
  },
  trailingButtons: {
    height: KEY_BAR_HEIGHT,
    justifyContent: 'center',
    gap: 6,
  },
  trailingButton: {
    width: 36,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trailingButtonActive: {
    backgroundColor: MODIFIER_ACTIVE_BG,
  },
  separator: {
    width: 1,
    height: 60,
  },
  rows: {
    flex: 1,
    paddingTop: 7,
    paddingBottom: 7,
    paddingRight: 10,
    paddingLeft: 10,
    gap: 6,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  cell: {
    flex: 1,
  },
  pill: {
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
    borderWidth: 1,
  },
  modifierPill: {
    paddingHorizontal: 2,
  },
  pillActive: {
    backgroundColor: MODIFIER_ACTIVE_BG,
    borderColor: 'transparent',
  },
  pillLocked: {
    backgroundColor: MODIFIER_LOCKED_BG,
    borderColor: 'rgba(255,255,255,0.7)',
  },
  pillLabel: {
    fontSize: 11,
    lineHeight: 12,
    fontWeight: '600',
  },
  pillLabelActive: {
    color: '#FFFFFF',
  },
  editorContainer: {
    flex: 1,
    paddingVertical: 12,
    paddingLeft: 12,
    paddingRight: 10,
  },
  editor: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 15,
    textAlignVertical: 'top',
  },
});
