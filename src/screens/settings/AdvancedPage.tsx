import { pluralWord } from '../../plural';
import { Fragment } from 'react';
import { Platform } from 'react-native';

import type { CursorStyle } from '../../../modules/ghostex-native/src/GhostexNative.types';
import { AdvancedSettingsCopy } from '../../copy/advancedSettings';
import {
  KEEP_ALIVE_INTERVAL_MAX_SEC,
  KEEP_ALIVE_INTERVAL_MIN_SEC,
  KEEP_ALIVE_INTERVAL_STEP_SEC,
  MAX_SESSION_CHAT_TRANSCRIPT_WIDTH_PERCENT,
  MIN_SESSION_CHAT_TRANSCRIPT_WIDTH_PERCENT,
  SCROLLBACK_ROWS_MAX,
  SCROLLBACK_ROWS_MIN,
  SCROLLBACK_ROWS_STEP,
  SESSION_CHAT_TRANSCRIPT_WIDTH_PERCENT_STEP,
  SIDEBAR_SURFACE_OPACITY_MAX,
  SIDEBAR_SURFACE_OPACITY_MIN,
  useSettingsStore,
  type BellBehavior,
} from '../../settings/store';
import { overallPreset } from '../../settings/experience';
import { editSyncedEntry } from '../../settingsSync/settingsSync';
import { QUEUE_WHILE_WORKING_KEY, queueWhileWorking, useSyncedEntriesStore } from '../../settingsSync/syncedEntries';
import { MAX_WARM_SESSIONS } from '../../terminal/sessions';
import { warmTerminalsFor } from '../../terminal/warmBudget';
import { foldDivisionsSummary } from '../../components/common/verticalBar/layout';
import { useFoldDivisions } from '../../components/common/verticalBar/VerticalBarArea';
import { paneLayoutSummary } from '../../panes/layout';
import { usePaneStore } from '../../panes/store';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  PickerRow,
  SectionHeader,
  SettingsScreenLayout,
  SettingsSlider,
  SettingBoolChoice,
  SettingToggle,
  ToggleRow,
  StepperRow,
  ValueRow,
  type BooleanSettingKey,
} from './SettingsControls';

/**
 * Why fewer terminals stay open with a large scrollback (they share one memory budget), or null. The terminals on
 * screen are never closed to make room (evictExcessWarmEntries in terminal/sessions.ts), so two panes keep both.
 */
function warmTerminalsCaption(scrollbackRows: number): string | null {
  const count = warmTerminalsFor(scrollbackRows, MAX_WARM_SESSIONS);
  if (count >= MAX_WARM_SESSIONS) return null;
  const kept =
    count === 1
      ? 'only the terminal you are using stays open, or the two on screen when you use two panes'
      : `${count} terminals stay open`;
  return `At this size ${kept}; others reconnect when you open them again, so the phone does not run out of memory.`;
}

/**
 * Development builds only: the fold's division regions as the layout layer gets them from
 * `reservedRegions(kind: .division)`, so a UI inspector can read them half folded and flat. Release builds never show
 * it.
 */
function FoldDivisionsDebugRow() {
  const divisions = useFoldDivisions();
  return <ValueRow label="Fold divisions (debug)" value={foldDivisionsSummary(divisions)} />;
}

/**
 * Development builds only: the pane layout stored for the upright window (each slot's type and session, the divider),
 * so a UI inspector can read after a restart that the layout came back as set. Release builds never show it.
 */
function PaneLayoutDebugRow() {
  const stacked = usePaneStore((state) => state.document.layouts.stacked);
  return <ValueRow label="Pane layout, upright (debug)" value={paneLayoutSummary(stacked)} />;
}

/**
 * Terminal toggles carried over from the older Android app, in its order. `iosNote` stands under the row on iOS.
 *
 * CDXC:Settings 2026-11-21 DECISION:
 * User: on the iPhone no tap on a terminal brings the keyboard, so "Soft keyboard" changes nothing there; the row
 * stays, with a note that it applies only on Android, rather than being hidden.
 */
const LEGACY_TERMINAL_TOGGLES: { key: BooleanSettingKey; label: string; iosNote?: string }[] = [
  { key: 'autoScroll', label: 'Auto scroll' },
  { key: 'softKeyboardEnabled', label: 'Soft keyboard', iosNote: AdvancedSettingsCopy.softKeyboardIosNote },
  { key: 'refreshButtonVisible', label: 'Show refresh button' },
  { key: 'fileUploadButtonVisible', label: 'Show file upload button' },
  { key: 'keyboardButtonVisible', label: 'Show keyboard button' },
  { key: 'hideKeyboardOnStartup', label: 'Hide keyboard on startup' },
  { key: 'openUrlsOnTap', label: 'Open URLs on tap' },
];

const CURSOR_STYLE_ROWS: { value: CursorStyle; label: string }[] = [
  { value: 'block', label: 'Block' },
  { value: 'underline', label: 'Underline' },
  { value: 'bar', label: 'Bar' },
];

const BELL_ROWS: { value: BellBehavior; label: string }[] = [
  { value: 'vibrate', label: 'Vibrate' },
  { value: 'beep', label: 'Beep' },
  { value: 'ignore', label: 'Ignore bell' },
];

function formatRows(rows: number): string {
  return `${rows.toLocaleString('en-US')} ${pluralWord(rows, 'row', 'rows')}`;
}

export default function AdvancedPage() {
  const settings = useSettingsStore((state) => state.settings);
  const setSetting = useSettingsStore((state) => state.setSetting);

  const queues = useSyncedEntriesStore(queueWhileWorking);
  const stepKeepAliveInterval = (delta: number): void => {
    const next = Math.min(
      KEEP_ALIVE_INTERVAL_MAX_SEC,
      Math.max(KEEP_ALIVE_INTERVAL_MIN_SEC, settings.keepAliveIntervalSec + delta),
    );
    setSetting('keepAliveIntervalSec', next);
  };

  return (
    <SettingsScreenLayout intro="Older and rarely needed settings. The defaults suit most people.">
      <SettingsSection name="settings:advanced:terminal">
        <SectionHeader title="Terminal" />
        {LEGACY_TERMINAL_TOGGLES.map((toggle) => (
          <Fragment key={toggle.key}>
            <SettingToggle settingKey={toggle.key} label={toggle.label} />
            {Platform.OS === 'ios' && toggle.iosNote !== undefined ? <Caption>{toggle.iosNote}</Caption> : null}
          </Fragment>
        ))}
      </SettingsSection>
      <SettingsSection name="settings:advanced:cursor">
        <SectionHeader title="Cursor" />
        <PickerRow
          label="Style"
          sheetTitle="Cursor style"
          options={CURSOR_STYLE_ROWS}
          value={settings.cursorStyle}
          onChange={(value) => setSetting('cursorStyle', value)}
        />
        <SettingToggle settingKey="cursorBlink" label="Blink" />
      </SettingsSection>
      <SettingsSection name="settings:advanced:scrollback">
        <SectionHeader title="Scrollback" />
        <SettingsSlider
          label="Scrollback"
          maximumValue={SCROLLBACK_ROWS_MAX}
          minimumValue={SCROLLBACK_ROWS_MIN}
          step={SCROLLBACK_ROWS_STEP}
          value={settings.scrollbackRows}
          valueLabel={formatRows(settings.scrollbackRows)}
          onValueChange={(value) => setSetting('scrollbackRows', value)}
        />
        <Caption>Applies to newly opened terminals.</Caption>
        {warmTerminalsCaption(settings.scrollbackRows) !== null ? (
          <Caption>{warmTerminalsCaption(settings.scrollbackRows)}</Caption>
        ) : null}
      </SettingsSection>
      <SettingsSection name="settings:advanced:terminal-bell">
        <SectionHeader title="Terminal bell" />
        <PickerRow
          label="When the bell rings"
          sheetTitle="Terminal bell"
          options={BELL_ROWS}
          value={settings.bellBehavior}
          onChange={(value) => setSetting('bellBehavior', value)}
        />
      </SettingsSection>
      {overallPreset(settings) === 'advanced' ? (
        <SettingsSection name="settings:advanced:chat">
          <SectionHeader title="Chat" />
          <ToggleRow
            label="Queue while working"
            value={queues}
            onValueChange={(on) => void editSyncedEntry(QUEUE_WHILE_WORKING_KEY, on)}
          />
          <Caption>
            While the agent works, Send and your keyboard shortcut save your message for its next turn. Hold the clock
            and choose Send now to send it right away. Syncs with your computers.
          </Caption>
        </SettingsSection>
      ) : null}
      <SettingsSection name="settings:advanced:chat-transcript">
        <SectionHeader title="Chat transcript" />
        {/* CDXC:Settings 2026-11-02 SEE-ALSO: the user's words (an Advanced row) are in the desktop's packages/settings-catalog/src/general/chat.rs. */}
        <SettingBoolChoice
          settingKey="sessionChatDetailedView"
          label="New chats open in"
          choices={[
            ['Normal view', false],
            ['Detailed view', true],
          ]}
        />
        <Caption>
          Detailed view shows the work under each agent reply. More actions &gt; View in a chat picks Summary, Normal or
          Detailed for that chat.
        </Caption>
        <SettingToggle settingKey="sessionChatCustomTranscriptWidthEnabled" label="Custom Transcript Width" />
        <Caption>Lets the transcript use a different width from the prompt composer.</Caption>
        {settings.sessionChatCustomTranscriptWidthEnabled ? (
          <>
            <SettingsSlider
              label="Transcript width"
              maximumValue={MAX_SESSION_CHAT_TRANSCRIPT_WIDTH_PERCENT}
              minimumValue={MIN_SESSION_CHAT_TRANSCRIPT_WIDTH_PERCENT}
              step={SESSION_CHAT_TRANSCRIPT_WIDTH_PERCENT_STEP}
              value={settings.sessionChatTranscriptWidthPercent}
              valueLabel={`${settings.sessionChatTranscriptWidthPercent}%`}
              onValueChange={(value) => setSetting('sessionChatTranscriptWidthPercent', value)}
            />
            <Caption>Adjusts messages only. The prompt composer keeps its current width.</Caption>
          </>
        ) : null}
      </SettingsSection>
      <SettingsSection name="settings:advanced:sessions-list">
        <SectionHeader title="Sessions list" />
        <SettingsSlider
          label="Sidebar groups opacity"
          maximumValue={SIDEBAR_SURFACE_OPACITY_MAX}
          minimumValue={SIDEBAR_SURFACE_OPACITY_MIN}
          step={1}
          value={settings.sidebarGroupsOpacityPercent}
          valueLabel={`${settings.sidebarGroupsOpacityPercent}%`}
          onValueChange={(value) => setSetting('sidebarGroupsOpacityPercent', value)}
        />
        <Caption>Changes only group backgrounds and borders.</Caption>
        {/* CDXC:Coordinators 2026-11-15 DECISION (issue #618, Q3275): coordinators stand apart without bold; bold is opt-in. */}
        <SettingToggle settingKey="sessionsBoldCoordinatorTitle" label="Bold coordinator title" />
        <Caption>Draws each coordinator's title in bold in the Sessions list.</Caption>
      </SettingsSection>
      <SettingsSection name="settings:advanced:ssh-connection">
        <SectionHeader title="SSH connection" />
        <SettingToggle settingKey="keepAliveEnabled" label="Send keep-alive packets" />
        {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): only while keep-alive is on. */}
        {settings.keepAliveEnabled ? (
          <StepperRow
            label="Keep-alive interval"
            value={`${settings.keepAliveIntervalSec} s`}
            canDecrease={settings.keepAliveIntervalSec > KEEP_ALIVE_INTERVAL_MIN_SEC}
            canIncrease={settings.keepAliveIntervalSec < KEEP_ALIVE_INTERVAL_MAX_SEC}
            onStep={(delta) => stepKeepAliveInterval(delta * KEEP_ALIVE_INTERVAL_STEP_SEC)}
          />
        ) : null}
        <Caption>Applies the next time a machine connects.</Caption>
      </SettingsSection>
      {__DEV__ ? (
        <SettingsSection name="settings:advanced:debug">
          <SectionHeader title="Debug" />
          <FoldDivisionsDebugRow />
          <PaneLayoutDebugRow />
        </SettingsSection>
      ) : null}
    </SettingsScreenLayout>
  );
}
