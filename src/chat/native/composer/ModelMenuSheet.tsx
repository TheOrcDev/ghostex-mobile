/**
 * The merged model pill's picker on the phone: the GPUI model pop-up (`option_menu/model_menu/`)
 * as a bottom sheet. Top to bottom, as desktop stacks the card: the agent tabs, the Not applied
 * line, the model rows, the footer buttons (reasoning, context window, fast mode and the agent's
 * other options), then the buttons that apply the highlighted model where desktop has its key
 * reminder.
 *
 * Everything drawn comes from the core's `modelMenu`, and every gesture is the action desktop
 * sends (`modelMenuView`, `modelMenuPick`, `modelMenuFavorite`, `modelMenuTrait`,
 * `modelMenuRefresh`). This file owns
 * only what desktop's `ModelMenuState` owns: the highlighted row, the reasoning levels picked this
 * visit, and the open choice list.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native';

import { AGENT_ICONS } from '../../../assets/agentIcons.generated';
import { CountBadge } from '../../../components/common/CountBadge';
import { SwitchRow } from '../../../components/common/SwitchRow';
import type { UserAction } from '../../rust/actions';
import { Spinner } from '../cards/primitives';
import { agentAccent } from './agentColors';
import { Glyph, ModeGlyph } from './icons';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { degradedNoteFor, effortFor, reasoningFor } from './modelMenuState';
import { ModelMenuChoices, ModelMenuTray } from './ModelMenuTray';
import { Sheet } from './Sheet';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';

/** How long after opening or a tab switch the highlighted row's first layout scrolls it into view. */
const SCROLL_WINDOW_MS = 600;
/** The Legacy models bar under the list: its 40pt toggle and 3pt above and below. */
const LEGACY_BAR_HEIGHT = 46;

/**
 * CDXC:SessionChat 2026-09-25 DECISION:
 * User: "please make the chat view model switcher match the one we have in gpui chat view now (search is gone for example)". The phone sheet draws the GPUI pop-up's tabs, model rows, footer buttons and Not applied line, and has no search field. This supersedes the phone's own layout with a search field, named tabs and a description under each model.
 * SEE-ALSO: apps/desktop/src/app/native_chat/option_menu/model_menu/ (the GPUI pop-up), packages/gx-chat-core/src/menus/picker/ (what it shows).
 *
 * CDXC:SessionChat 2026-11-02 DECISION:
 * User: "for opencode and others that have lots of models please add a filter bar at the top of the model picker so i can search for a model ... let's say if there's more than 6 models then enable these 2 things". When the core marks the tab `searchEnabled` (more than six models), a search field sits under the tabs and filters through the core's `modelMenuView` query, as on the desktop pop-up; starred rows come first alphabetically (the core's order). This supersedes the 2026-09-25 "no search field" above for long lists only. The field is not focused on open, since the keyboard would cover most of the sheet; a tap on it starts typing.
 *
 * CDXC:Mobile 2026-09-24 DECISION:
 * User: remove the hotkeys shown on the mobile model picker; a phone has no Command key, so the ⌘1-⌘4 chips beside the models and the key hint row under the buttons don't make sense there. The sheet also leaves out the footer buttons' hotkey letters.
 *
 * CDXC:SessionChat 2026-09-27 DECISION:
 * User: "please remove the effort pills from each model in the react native model picker, we can pick the effort from the bottom button". A model row carries no reasoning level chips; the level is picked in the footer's Reasoning list, which follows the highlighted row, as on the desktop pop-up (which never had per-row chips).
 */
/**
 * The Mode row at the sheet's top (the user's decision in `OptionPills.tsx`): the current permission mode, its
 * glyph, name and, while a restart waits, what it waits on, opening the core's mode rows (`optionMenus.mode`) as a page of this sheet.
 */
export type ModelSheetMode = {
  /** The mode's name ("Bypass permissions"), or empty while unknown. */
  label: string;
  /** What a waiting restart waits on, else ''. */
  note: string;
  look: { mode: 'advance' | 'pause'; color: string };
  /** The core's mode rows: label, description, checked, disabled and the `selectOption` command. */
  rows: JsonRecord[];
};

export function ModelMenuSheet({
  menu,
  visible,
  ownProvider,
  onClose,
  dispatch,
  mode,
  header,
  applyLabel,
}: {
  menu: JsonRecord | null;
  visible: boolean;
  /**
   * `modelMenuContext.provider`: the agent whose model a pick changes; any other agent's row
   * switches the chat to that agent, a new chat and a started one alike (gx-chat-core
   * `menus/chat_switch.rs`). On a computer that can't switch a started chat (14.1.0 and older) the
   * other agents' tabs carry `handoff`, and a pick is the core's `handoffToModel`, which the chat
   * screen performs with its Handoff sheet (`HandoffSheet.tsx`).
   */
  ownProvider: string;
  onClose: () => void;
  dispatch: (action: UserAction) => void;
  /** The permission mode; absent for an agent without modes, no Mode row. */
  mode?: ModelSheetMode | null;
  /**
   * Drawn above the agent tabs, and the one button's label in place of Apply / Switch / Hand off:
   * Settings › Autopilot's supervisor rows (`AutopilotSupervisorRows.tsx`), where a pick names the
   * model a later start uses, with an "Automatic" row on top of the fallback's sheet.
   */
  header?: ReactNode;
  applyLabel?: string;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const { height } = useWindowDimensions();
  /** The highlighted row's key; null is the tab's selected row, else its first (`selected_row`). */
  const [cursor, setCursor] = useState<string | null>(null);
  /** The level the Reasoning list last moved to this visit (`model_effort`). */
  const [effort, setEffort] = useState<string | null>(null);
  /** Use the setting id so adding or removing Context cannot retarget an open choice list. */
  const [openButton, setOpenButton] = useState<string | null>(null);
  /** The row whose description the info button opened. */
  const [about, setAbout] = useState<string | null>(null);
  /** The search field's text, which the core filters by (`modelMenuView` query). */
  const [query, setQuery] = useState('');
  /** The Mode page is open. */
  const [modeOpen, setModeOpen] = useState(false);
  const list = useRef<ScrollViewInstance>(null);
  /** The agent tabs, which scroll sideways when they do not fit. */
  const tabStrip = useRef<ScrollViewInstance>(null);
  const scrollUntil = useRef(0);
  /** Set when the Legacy models list is opened, so its toggle and models scroll into view once drawn. */
  const scrollToLegacy = useRef(false);
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  useEffect(() => {
    if (!visible) return;
    // Every visit starts on the session's own agent with an empty search (state.rs, `show_model_menu`).
    setCursor(null);
    setEffort(null);
    setOpenButton(null);
    setAbout(null);
    setQuery('');
    setModeOpen(false);
    scrollUntil.current = Date.now() + SCROLL_WINDOW_MS;
    dispatchRef.current({ type: 'modelMenuView', tab: null, query: '' });
  }, [visible]);

  const tab = str(menu, 'tab');
  useEffect(() => {
    // Another tab starts on its selected row (state.rs, `model_menu_changed`).
    setCursor(null);
    setAbout(null);
    scrollUntil.current = Date.now() + SCROLL_WINDOW_MS;
  }, [tab]);

  // The picker goes away with the document's `modelMenu`, as desktop closes its card.
  useEffect(() => {
    if (visible && menu === null) onClose();
  }, [visible, menu, onClose]);

  const searchEnabled = isTrue(menu, 'searchEnabled');
  // Fetch latest models at the right end of the search field, as on desktop (`render_model_refresh`):
  // the core says whether the tab's agent can be read again, whether it is being read, and why not.
  const refresh = obj(menu?.refresh);
  const refreshAvailable = isTrue(refresh, 'available');
  const refreshBusy = isTrue(refresh, 'busy');
  /*
   * CDXC:AgentProviders 2026-12-22 DECISION: User, about the model picker of a chat on a CLIProxyAPI hub: "for the model selector that we have for cliproxy shouldn't we add refresh button?" A tab that lists too few models for the search field (six or fewer, Claude's among them) shows the same button at the right end of its tab row, before the "+", as the desktop pop-up does (`refresh_in_tab_row` in option_menu/model_menu/render.rs); the search field's own rule is unchanged.
   */
  const refreshButton = (inTabRow: boolean) =>
    refresh === null ? null : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={str(refresh, 'tooltip')}
        accessibilityState={{ disabled: !refreshAvailable, busy: refreshBusy }}
        disabled={!refreshAvailable || refreshBusy}
        hitSlop={8}
        onPress={() => dispatch({ type: 'modelMenuRefresh', tab })}
        style={({ pressed }) =>
          inTabRow
            ? [styles.tab, pressed ? styles.tabPressed : null]
            : [styles.rowButton, pressed ? styles.rowButtonPressed : null]
        }
      >
        {refreshBusy ? (
          <Spinner size={inTabRow ? 18 : 16} color={P.ink(0.64)} />
        ) : (
          <Glyph name="refresh" size={inTabRow ? 18 : 16} color={P.ink(refreshAvailable ? 0.64 : 0.26)} />
        )}
      </Pressable>
    );
  const search = (text: string): void => {
    setQuery(text);
    setCursor(null);
    setAbout(null);
    list.current?.scrollTo({ y: 0, animated: false });
    dispatch({ type: 'modelMenuView', query: text });
  };

  const disabled = isTrue(menu, 'disabled');
  const sessionScope = isTrue(menu, 'sessionScope');
  const handoffTabs = new Set(
    arr(menu?.tabs)
      .filter((entry) => isTrue(entry, 'handoff'))
      .map((entry) => str(entry, 'id')),
  );
  const tabs = arr(menu?.tabs)
    .map(obj)
    .filter((entry): entry is JsonRecord => entry !== null);
  const rows = arr(menu?.rows)
    .map(obj)
    .filter((row): row is JsonRecord => row !== null);
  const highlighted =
    rows.find((row) => str(row, 'key') === cursor) ?? rows.find((row) => isTrue(row, 'selected')) ?? rows[0] ?? null;
  const highlightedKey = highlighted === null ? null : str(highlighted, 'key');
  const buttons = arr(menu?.traits)
    .map(obj)
    .filter((entry): entry is JsonRecord => entry !== null)
    .map((setting) => reasoningFor(setting, highlighted, highlighted === null ? null : effortFor(highlighted, effort)));
  const open = buttons.find((button) => str(button, 'id') === openButton);
  // A button that went away with a new document takes its open list with it.
  useEffect(() => {
    if (openButton !== null && open === undefined) setOpenButton(null);
  }, [openButton, open]);
  const error = str(menu, 'error');
  const degradedNote = degradedNoteFor(menu, highlighted, effort);
  const emptyText = str(menu, 'emptyText');
  /**
   * CDXC:AgentModelCatalog 2026-11-12 DECISION:
   * User: "please align legacy models item to the bottom of the picker always". The shut Legacy models toggle is pinned under the list, right above the footer buttons, however short the list (render.rs on the desktop). Opened, it stays the last thing after the current models and its models are listed under it: the list draws it right before the first of them (the core lists them after the current ones), so no gap opens between the toggle and the models, and they scroll together. This supersedes the open list's models scrolling above the pinned toggle.
   */
  const legacy = obj(menu?.legacy);
  const legacyOpen = legacy !== null && isTrue(legacy, 'open');
  const firstLegacy = rows.findIndex((row) => isTrue(row, 'legacy'));
  const legacyToggle =
    legacy === null ? null : (
      <Pressable
        key="legacy-toggle"
        accessibilityRole="button"
        accessibilityLabel={`${str(legacy, 'label')}, ${String(legacy.count ?? 0)}`}
        accessibilityState={{ expanded: legacyOpen }}
        onPress={() => {
          scrollToLegacy.current = !legacyOpen;
          dispatch({ type: 'modelMenuView', legacyOpen: !legacyOpen });
        }}
        onLayout={(event) => {
          // Opening the Legacy models list scrolls to it, its models under it, so the tap shows what it added.
          if (!legacyOpen || !scrollToLegacy.current) return;
          scrollToLegacy.current = false;
          list.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 8), animated: true });
        }}
        style={({ pressed }) => [styles.legacy, pressed ? styles.rowButtonPressed : null]}
      >
        <Glyph name={legacyOpen ? 'chevron-down' : 'chevron-right'} size={16} color={P.ink(0.64)} />
        <Text style={styles.legacyLabel}>{str(legacy, 'label')}</Text>
        <CountBadge count={Number(legacy.count ?? 0)} light={P.light} />
      </Pressable>
    );
  const listHeight = Math.min(340, Math.round(height * 0.4));

  /** Desktop's Enter and Option+Enter (`secondary`, the other scope; Settings > Chat > Picking a model decides which is the default one): the highlighted row with its level, then close. */
  const apply = (secondary: boolean): void => {
    if (disabled || highlighted === null) return;
    const action: UserAction = { type: 'modelMenuPick', key: str(highlighted, 'key'), secondary };
    if (arr(highlighted.efforts).length > 0) action.effort = effortFor(highlighted, effort);
    dispatch(action);
    onClose();
  };

  /** A button with at most two values flips to the other one; a longer list opens (`activate_model_button`). */
  const activate = (index: number, secondary: boolean): void => {
    const setting = buttons[index];
    if (setting === undefined || disabled || isTrue(setting, 'disabled')) return;
    const toggle = obj(setting.toggle);
    if (toggle === null) {
      if (arr(setting.choices).length > 0) setOpenButton(str(setting, 'id'));
      return;
    }
    dispatch({
      type: 'modelMenuTrait',
      id: str(setting, 'id'),
      value: (toggle.value ?? null) as never,
      exitPlan: toggle.exitPlan === true,
      secondary,
    });
  };

  /**
   * A choice applies and only the list closes (`choose_model_flyout`). The Reasoning list follows
   * the highlighted row: for any model but the one in use it only sets the level that row's pick
   * will carry.
   */
  const choose = (setting: JsonRecord, choice: JsonRecord, secondary: boolean): void => {
    const browse = str(setting, 'browse');
    if (browse.length > 0 && typeof choice.value === 'string') {
      const value = choice.value;
      setEffort(value);
      if (!isTrue(setting, 'browseCurrent')) {
        setOpenButton(null);
        return;
      }
    }
    dispatch({
      type: 'modelMenuTrait',
      id: str(setting, 'id'),
      value: (choice.value ?? null) as never,
      exitPlan: choice.exitPlan === true,
      secondary,
    });
    setOpenButton(null);
  };

  const highlight = (key: string): void => {
    scrollUntil.current = 0;
    if (key !== highlightedKey) setAbout(null);
    setCursor(key);
  };

  return (
    <Sheet
      visible={visible && menu !== null}
      onClose={onClose}
      {...(open !== undefined
        ? { title: str(open, 'label'), onBack: () => setOpenButton(null) }
        : modeOpen && mode
          ? { title: 'Mode', onBack: () => setModeOpen(false) }
          : {})}
      maxHeight="90%"
    >
      {open === undefined && modeOpen && mode ? (
        <ModeChoices
          rows={mode.rows}
          onChoose={(command) => {
            dispatch(command as UserAction);
            setModeOpen(false);
          }}
        />
      ) : null}
      {open !== undefined ? (
        <ModelMenuChoices
          setting={open}
          sessionScope={sessionScope}
          onChoose={(choice, secondary) => choose(open, choice, secondary)}
        />
      ) : null}
      {/* Kept mounted under an open list, so coming back keeps the list where it was scrolled. */}
      <View style={open !== undefined || (modeOpen && mode) ? styles.hidden : null}>
        {mode ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={mode.label.length > 0 ? `Mode: ${mode.label}` : 'Mode'}
            onPress={() => setModeOpen(true)}
            style={({ pressed }) => [styles.modeRow, pressed ? styles.tabPressed : null]}
          >
            <View style={styles.modeGlyph}>
              <ModeGlyph mode={mode.look.mode} color={mode.look.color} />
            </View>
            <View>
              <Text style={styles.modeTitle}>Mode</Text>
              {mode.note.length > 0 ? <Text style={styles.modeDescription}>{mode.note}</Text> : null}
            </View>
            <Text style={styles.modeValue} numberOfLines={1}>
              {mode.label.length > 0 ? mode.label : 'Choose…'}
            </Text>
            <Glyph name="chevron-right" size={16} color={P.ink(0.64)} />
          </Pressable>
        ) : null}
        {header ?? null}
        <View style={styles.tabs} accessibilityRole="tablist">
          {/*
           * CDXC:Drafts 2026-11-30 DECISION: User: "If too many agents to fit the we need to make the list of agents scrollable. Also we need to make the list of tabs match the order we have in settings - Agents page." The tabs scroll sideways and the open one is brought into view when the sheet opens; the "+" stays at the right end. Their order and a new chat's tab per agent come from gx-chat-core (`picker::agent_tabs`), as on desktop (option_menu/model_menu/render.rs).
           */}
          <ScrollView
            ref={tabStrip}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tabStrip}
            contentContainerStyle={styles.tabStripContent}
            keyboardShouldPersistTaps="handled"
          >
            {tabs.map((entry) => {
              const id = str(entry, 'id');
              const name = str(entry, 'name');
              const active = isTrue(entry, 'active');
              const handoff = isTrue(entry, 'handoff');
              const icon = str(entry, 'icon');
              const Icon = icon.length > 0 ? AGENT_ICONS[icon] : undefined;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  // Only another agent's tab carries the handoff badge (the user's decision in render.rs); its label says what a pick does.
                  accessibilityLabel={handoff ? `${name}: picking a model hands off to ${name}` : name}
                  onPress={() => {
                    // Each tab starts unfiltered, as Tab does on the desktop pop-up.
                    setQuery('');
                    dispatch({ type: 'modelMenuView', tab: id, query: '' });
                  }}
                  onLayout={(event) => {
                    if (active) tabStrip.current?.scrollTo({ x: Math.max(0, event.nativeEvent.layout.x - 48), animated: false });
                  }}
                  style={({ pressed }) => [styles.tab, pressed && !active ? styles.tabPressed : null]}
                >
                  <View style={active ? null : styles.tabIdle}>
                    {Icon !== undefined ? (
                      <Icon size={19} color={agentAccent(icon, P.light)} />
                    ) : icon.length > 0 || id !== 'favorites' ? (
                      // An agent whose logo this app does not have yet: its initial.
                      <Text style={styles.tabInitial}>{name.slice(0, 1).toUpperCase()}</Text>
                    ) : (
                      <Glyph name="star-filled" size={18} color={active ? P.menuForeground : P.ink(0.64)} />
                    )}
                  </View>
                  {handoff ? (
                    <View style={styles.handoff}>
                      <Glyph name="switch-horizontal" size={10} color={P.ink(0.64)} strokeWidth={2.4} />
                    </View>
                  ) : null}
                  {active ? <View style={styles.underline} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          {searchEnabled ? null : refreshButton(true)}
          {isTrue(menu, 'addAgent') ? (
            // The "+" at the row's right end, as on desktop (CDXC:AgentLauncher 2026-11-21 in
            // gx-chat-core menus/picker/projection.rs): this computer's Agent CLIs, where more are installed.
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add agents"
              onPress={() => {
                onClose();
                dispatch({ type: 'openAgentSettings' });
              }}
              style={({ pressed }) => [styles.tab, styles.addAgent, pressed ? styles.tabPressed : null]}
            >
              <Glyph name="plus" size={18} color={P.ink(0.64)} />
            </Pressable>
          ) : null}
        </View>
        {error.length > 0 ? (
          // A choice the agent's own list could not offer is said here, where it was made.
          <View style={styles.error}>
            <Text style={styles.errorTitle}>Not applied</Text>
            <Text style={styles.errorText} numberOfLines={2}>
              {error}
            </Text>
          </View>
        ) : null}
        {searchEnabled ? (
          <View style={styles.search}>
            <Glyph name="search" size={16} color={P.ink(0.64)} />
            <TextInput
              accessibilityLabel="Search models"
              placeholder={str(menu, 'placeholder')}
              placeholderTextColor={P.placeholder}
              value={query}
              onChangeText={search}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              style={styles.searchInput}
            />
            {query.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={8}
                onPress={() => search('')}
                style={({ pressed }) => [styles.rowButton, pressed ? styles.rowButtonPressed : null]}
              >
                <Glyph name="x" size={16} color={P.ink(0.64)} />
              </Pressable>
            ) : null}
            {refreshButton(false)}
          </View>
        ) : null}
        <ScrollView
          ref={list}
          keyboardShouldPersistTaps="handled"
          style={[
            styles.list,
            { height: legacyToggle === null || legacyOpen ? listHeight : listHeight - LEGACY_BAR_HEIGHT },
            disabled ? styles.waiting : null,
          ]}
          contentContainerStyle={styles.listContent}
        >
          {rows.length === 0 ? <Text style={styles.empty}>{emptyText}</Text> : null}
          {rows.map((row, index) => {
            const key = str(row, 'key');
            const label = str(row, 'label');
            const icon = str(row, 'icon');
            const Icon = isTrue(row, 'showAgent') && icon.length > 0 ? AGENT_ICONS[icon] : undefined;
            const description = str(row, 'description').trim();
            const selected = isTrue(row, 'selected');
            const active = key === highlightedKey;
            const favorite = isTrue(row, 'favorite');
            // A new chat's "Start with <agent>" row starts an agent on its own model: nothing to star.
            const starrable = !isTrue(row, 'start');
            const item = (
              <Pressable
                key={key}
                accessibilityRole="menuitem"
                accessibilityLabel={label}
                accessibilityState={{ checked: selected, selected: active }}
                onPress={() => highlight(key)}
                onLayout={(event) => {
                  if (!active || Date.now() > scrollUntil.current) return;
                  scrollUntil.current = 0;
                  list.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 8), animated: false });
                }}
                style={[styles.row, selected ? styles.rowSelected : active ? styles.rowActive : null]}
              >
                <View style={styles.rowLine}>
                  <View style={styles.rowBody}>
                    {Icon !== undefined ? <Icon size={16} color={agentAccent(icon, P.light)} /> : null}
                    <Text style={styles.rowLabel} numberOfLines={1}>
                      {label}
                    </Text>
                  </View>
                  {/* The description is not written beside the model (the user's decision in render.rs); the highlighted row's info button shows it. */}
                  {active && description.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`About ${label}`}
                      accessibilityState={{ expanded: about === key }}
                      hitSlop={6}
                      onPress={() => setAbout((current) => (current === key ? null : key))}
                      style={({ pressed }) => [
                        styles.rowButton,
                        pressed || about === key ? styles.rowButtonPressed : null,
                      ]}
                    >
                      <Glyph name="info-circle" size={16} color={P.ink(0.64)} />
                    </Pressable>
                  ) : null}
                  {starrable ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={favorite ? 'Remove star' : 'Star'}
                      hitSlop={6}
                      onPress={() => dispatch({ type: 'modelMenuFavorite', key })}
                      style={({ pressed }) => [styles.rowButton, pressed ? styles.rowButtonPressed : null]}
                    >
                      <Glyph name={favorite ? 'star-filled' : 'star'} size={16} color={favorite ? P.star : P.ink(0.64)} />
                    </Pressable>
                  ) : null}
                </View>
                {active && about === key && description.length > 0 ? (
                  <Text style={styles.description}>{description}</Text>
                ) : null}
              </Pressable>
            );
            // The open Legacy models toggle heads its models.
            return legacyOpen && index === firstLegacy ? [legacyToggle, item] : item;
          })}
          {legacyOpen && firstLegacy < 0 ? legacyToggle : null}
        </ScrollView>
        {legacyToggle === null || legacyOpen ? null : (
          <View style={[styles.legacyBar, disabled ? styles.waiting : null]}>{legacyToggle}</View>
        )}
        <ModelMenuTray buttons={buttons} disabled={disabled} sessionScope={sessionScope} onActivate={activate} />
        <ApplyBar
          menu={menu}
          row={highlighted}
          ownProvider={ownProvider}
          handoff={highlighted !== null && handoffTabs.has(str(highlighted, 'provider'))}
          disabled={disabled}
          note={degradedNote}
          onApply={apply}
          {...(applyLabel !== undefined ? { label: applyLabel } : {})}
        />
      </View>
    </Sheet>
  );
}

/** The Mode page: the core's mode rows, the current one checked; a mode the session can't use is greyed with why. */
function ModeChoices({ rows, onChoose }: { rows: JsonRecord[]; onChoose: (command: JsonRecord) => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <ScrollView contentContainerStyle={styles.modeChoices}>
      {rows.map((row, index) => {
        if (isTrue(row, 'separator')) return null;
        // The core's heading ("Mode", with what the modes are) under the page's own "Mode" title: its line alone.
        if (isTrue(row, 'heading')) {
          const caption = str(row, 'description') || str(row, 'label');
          return caption.length > 0 ? (
            <Text key={`${index}:heading`} style={styles.modeCaption}>
              {caption}
            </Text>
          ) : null;
        }
        const command = obj(row.command);
        const off = isTrue(row, 'disabled') || command === null;
        const description = str(row, 'description');
        // A row that turns something on or off (the core's `toggle`, "Restart in Bypass when idle"
        // under a greyed Bypass): the whole row and its switch send the row's command, which
        // already says on or off (gx-chat-core menus/mode_restart.rs).
        if (isTrue(row, 'toggle')) {
          const on = isTrue(row, 'checked');
          const flip = () => {
            if (command !== null) onChoose(command);
          };
          return (
            <SwitchRow
              key={`${index}:${str(row, 'id')}`}
              value={on}
              disabled={off}
              onValueChange={flip}
              label={str(row, 'label')}
              style={[styles.modeChoice, off ? styles.modeOff : null]}
            >
              <View style={styles.modeChoiceText}>
                <Text style={styles.modeTitle} numberOfLines={1}>
                  {str(row, 'label')}
                </Text>
                {description.length > 0 ? <Text style={styles.modeDescription}>{description}</Text> : null}
              </View>
              <Switch value={on} disabled={off} onValueChange={flip} />
            </SwitchRow>
          );
        }
        return (
          <Pressable
            key={`${index}:${str(row, 'id')}`}
            accessibilityRole="menuitem"
            accessibilityState={{ checked: isTrue(row, 'checked'), disabled: off }}
            disabled={off}
            onPress={() => {
              if (command !== null) onChoose(command);
            }}
            style={({ pressed }) => [styles.modeChoice, pressed ? styles.tabPressed : null, off ? styles.modeOff : null]}
          >
            <View style={styles.modeChoiceText}>
              <Text style={styles.modeTitle} numberOfLines={1}>
                {str(row, 'label')}
              </Text>
              {description.length > 0 ? <Text style={styles.modeDescription}>{description}</Text> : null}
            </View>
            {isTrue(row, 'checked') ? <Glyph name="check" size={17} color={P.menuForeground} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * CDXC:SessionChat 2026-09-25 WHY:
 * The desktop pop-up is driven from the keyboard (keys.rs DECISION): Up and Down move the highlight, Left and Right move its reasoning level, Enter saves the model and level as the agent's default and Option+Enter uses them in this session only (2026-09-29). A phone has no such keys, so a tap on a row only highlights it, the footer's Reasoning list is Left and Right, and these buttons are Enter (Save as default, the primary one) and Option+Enter; with Settings > Chat > Picking a model set to This chat only (`pickSessionOnly`), Use in this session is the primary one. Where the agent cannot apply a pick to one session (`sessionScope` false), both keys save the default, so one Apply button stands for them with the core's `scopeHint`; another agent's row hands off (a draft switches agent), which one button names.
 */
function ApplyBar({
  menu,
  row,
  ownProvider,
  handoff,
  disabled,
  note,
  onApply,
  label,
}: {
  menu: JsonRecord | null;
  row: JsonRecord | null;
  ownProvider: string;
  handoff: boolean;
  disabled: boolean;
  /** A coordinator's quiet note on a low-end pick (`degradedNoteFor`), or ''. */
  note: string;
  onApply: (secondary: boolean) => void;
  /** One button with this label, whatever the row's agent (the sheet's `applyLabel`). */
  label?: string;
}) {
  const styles = useStyles();
  if (row === null) return null;
  // A new chat's tab of another agent starts that agent, even for a model of the chat's own family.
  const switchTo = str(menu, 'switchTo');
  const own = switchTo.length === 0 && str(row, 'provider') === ownProvider;
  const agent = switchTo.length > 0 ? switchTo : str(row, 'agentName');
  const hint = own && !isTrue(menu, 'sessionScope') ? str(menu, 'scopeHint') : '';
  const button = (label: string, secondary: boolean, primary: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onApply(secondary)}
      style={({ pressed }) => [
        styles.apply,
        primary ? styles.applyPrimary : styles.applySecondary,
        pressed ? (primary ? styles.applyPressed : styles.applySecondaryPressed) : null,
        disabled ? styles.applyOff : null,
      ]}
    >
      <Text style={[styles.applyText, primary ? styles.applyTextPrimary : null]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.applyBar}>
      {note.length > 0 ? (
        // CDXC:Coordinators 2026-11-18 DECISION: GitHub #665, user: "just say you might get degraded experience that's all". A small amber mark and muted words above the buttons, never red and never a dialog (render.rs `render_degraded_note` on the desktop).
        <View style={styles.degraded} accessibilityRole="text">
          <Glyph name="alert-triangle" size={13} color={DEGRADED_COLOR} />
          <Text style={styles.hint}>{note}</Text>
        </View>
      ) : null}
      {hint.length > 0 ? <Text style={styles.hint}>{hint}</Text> : null}
      <View style={styles.applyRow}>
        {label !== undefined ? (
          button(label, false, true)
        ) : !own ? (
          button(handoff ? `Hand off to ${agent}` : `Switch to ${agent}`, true, true)
        ) : isTrue(menu, 'sessionScope') && isTrue(menu, 'pickSessionOnly') ? (
          // CDXC:SessionChat 2026-12-12 SEE-ALSO: with Settings > Chat > Picking a model set to This chat only, the core makes the plain pick the session one (`pick_is_secondary` in gx-chat-core's model_picker.rs, the user's words on `model_pick_scope`), so Use in this session is the primary button and Save as default the other.
          <>
            {button('Save as default', true, false)}
            {button('Use in this session', false, true)}
          </>
        ) : isTrue(menu, 'sessionScope') ? (
          <>
            {button('Use in this session', true, false)}
            {button('Save as default', false, true)}
          </>
        ) : (
          button('Apply', false, true)
        )}
      </View>
    </View>
  );
}

/** The amber of the chat's model note pill (ChatPills.tsx `QUALITY_COLOR`). */
const DEGRADED_COLOR = '#f5a524';

const useStyles = themedStyles((P) => ({
  hidden: { display: 'none' },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: P.ink(0.08),
  },
  modeGlyph: { opacity: 0.8 },
  modeTitle: { color: P.menuForeground, fontSize: 15 },
  modeValue: { flex: 1, textAlign: 'right', color: P.ink(0.64), fontSize: 14 },
  modeChoices: { paddingVertical: 4 },
  modeChoice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 16, paddingVertical: 6 },
  modeChoiceText: { flex: 1, gap: 2 },
  modeDescription: { color: P.ink(0.64), fontSize: 12.5 },
  modeCaption: { color: P.ink(0.64), fontSize: 13, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6 },
  modeOff: { opacity: 0.5 },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    height: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: P.ink(0.08),
  },
  tab: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  tabPressed: { backgroundColor: P.ink(0.06) },
  tabIdle: { opacity: 0.72 },
  addAgent: { marginLeft: 'auto' },
  // As tall as the bar, so the open tab's underline (2pt under the tab) is not cut off by the strip.
  tabStrip: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  tabStripContent: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  tabInitial: { color: P.menuForeground, fontSize: 15, fontWeight: '600' },
  handoff: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: P.menu,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The 44pt tab sits centred in the 48pt bar, so 2pt below it is the bar's own hairline.
  underline: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: -2,
    height: 2,
    borderRadius: 1,
    backgroundColor: P.controlPrimary,
  },
  error: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: P.ink(0.08),
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 8,
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: P.ink(0.08),
  },
  searchInput: { flex: 1, minWidth: 0, color: P.menuForeground, fontSize: 15, paddingVertical: 8 },
  errorTitle: { color: P.ink(0.64), fontSize: 12 },
  errorText: { color: P.menuForeground, fontSize: 13, lineHeight: 18, marginTop: 2 },
  list: { flexGrow: 0, backgroundColor: P.ink(0.02) },
  // Picks wait while the agent cannot take one; the rows say so by dimming.
  waiting: { opacity: 0.5 },
  listContent: { padding: 6, gap: 2 },
  empty: { color: P.ink(0.64), fontSize: 14, textAlign: 'center', paddingHorizontal: 12, paddingVertical: 28 },
  // The selected row's ring is a border every row reserves, so rows keep one height.
  row: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 10,
    paddingVertical: 4,
    minHeight: 46,
    justifyContent: 'center',
  },
  rowSelected: { backgroundColor: P.ink(0.11), borderColor: P.ink(0.09) },
  rowActive: { backgroundColor: P.ink(0.05) },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  rowBody: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { flexShrink: 1, color: P.menuForeground, fontSize: 15, fontWeight: '500' },
  rowButton: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowButtonPressed: { backgroundColor: P.ink(0.08) },
  description: { color: P.ink(0.64), fontSize: 13, lineHeight: 18, paddingBottom: 6, paddingRight: 8 },
  legacyBar: { height: LEGACY_BAR_HEIGHT, justifyContent: 'center', paddingHorizontal: 6, backgroundColor: P.ink(0.02) },
  legacy: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 8, paddingHorizontal: 10, minHeight: 40 },
  legacyLabel: { color: P.ink(0.64), fontSize: 14 },
  applyBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: P.ink(0.08),
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
  },
  hint: { color: P.ink(0.64), fontSize: 12, lineHeight: 16, paddingHorizontal: 4 },
  degraded: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  applyRow: { flexDirection: 'row', gap: 8 },
  apply: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  applyPrimary: { backgroundColor: P.send.fill },
  applySecondary: { backgroundColor: P.neutralFill },
  applySecondaryPressed: { backgroundColor: P.neutralFillPressed },
  applyPressed: { opacity: 0.8 },
  applyOff: { opacity: 0.42 },
  applyText: { color: P.menuForeground, fontSize: 15, fontWeight: '600' },
  applyTextPrimary: { color: P.send.ink },
}));
