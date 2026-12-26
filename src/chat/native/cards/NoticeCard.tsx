/**
 * The terminal notice card: a state the agent's terminal is stuck in (a trust prompt, an expired
 * login, a usage limit, a dialog), with the choices that answer it. Drawn from `terminalNotice`
 * and `noticeVisible`; port of desktop `notice.rs` and `terminal_dialog.rs`.
 *
 * The "Show terminal output" disclosure is not drawn: React and desktop hide it in chats narrower
 * than 1070px, which every phone is.
 *
 * CDXC:SessionChat 2026-10-11 DECISION: User picked the proposed notices design: a notice is a tone card (ToneCard.tsx) washed in
 * the tone the chat core gives it, with its actions in the footer (the account switch first and filled, Terminal view beside it,
 * Dismiss quiet at the right end). The `/resume` picker, pass-through and side-question cards keep their own shells.
 * SEE-ALSO: apps/desktop/src/app/native_chat/notice.rs, packages/gx-chat-core/src/questions/notice_tone.rs
 */

import { chatNoteWords } from '../../../copy/chatNotes';
import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import { useChatViewSize } from '../chatPlacement';
import type { RustChat } from '../../rust/useRustChat';
import { phoneKeepsCancel } from './dialogCancel';
import { foldedNoticeChoices } from './answers';
import { arr, asJson, isTrue, num, obj, realStr, str } from './json';
import { MONO_FONT, themedStyles, useTranscriptTheme } from '../transcript/theme';
import {
  CARD_TEXT_SIZE,
  CHOICE_ROW_CHROME,
  ChoiceRow,
  ChoiceRowLabelMeasure,
  useCardText,
  useWellStyle,
} from './primitives';
import { Glyph } from './icons';
import { DetailsToggle } from './DetailsToggle';
import { ANSWER_TOUCH, useAnswerGuard, type AnswerGuard } from './AnswerGuard';
import { ApprovalSpansText, hasShortApprovalDisplay } from './ApprovalText';
import { AutoBlockLine, PendingAnswerNote, ToneButton, ToneCard, dimPending } from './ToneCard';
import { PanelBlocks } from './PanelBlocks';
import { PermissionDetails } from './PermissionDetails';
import { SideAnswer, SideQuestionCard } from './SideQuestionCard';
import { PassthroughCard, TerminalPickerCard } from './TerminalPickerCard';
import type { CardHostAction } from './types';
import { InlineChoices } from './workItemParts';
import { FoldChevron } from '../transcript/foldChevron';
import { InfoHint } from '../transcript/QuestionForm';

/**
 * The dialog buttons that answer it. The others move in it, and each step redraws the agent's screen as another notice,
 * so holding them back would swallow every second of a few quick steps.
 */
const DIALOG_ANSWERS = ['confirm', 'sessionOnly', 'cancel'];

/** The words of everything that answers a notice, wherever its card draws it (`useAnswerGuard`). */
function noticeAnswers(notice: Record<string, unknown> | null): string[] {
  const dialogActions = arr(obj(obj(notice?.dialog)?.presentation)?.actions);
  return [
    ...arr(notice?.choices),
    ...arr(notice?.actions),
    ...arr(obj(notice?.actionMenu)?.items),
    ...dialogActions.filter((action) => DIALOG_ANSWERS.includes(str(action, 'action'))),
  ].map((answer) => realStr(answer, 'title') || realStr(answer, 'label'));
}

export function NoticeCard({
  chat,
  document,
  onHostAction,
  onActionMenuOpen,
}: {
  chat: RustChat;
  document: ChatDocument;
  onHostAction?: CardHostAction;
  /** The card's action menu (`actionMenu`) is opening: the band holding the card brings its rows into view. */
  onActionMenuOpen?: () => void;
}) {
  const cardText = useCardText();
  const styles = useStyles();
  const look: DialogLook = { styles, P: useTranscriptTheme(), cardText, wellStyle: useWellStyle() };
  const { dispatch } = chat;
  const { height } = useChatViewSize();
  const notice = obj(document.terminalNotice);
  const key = `notice:${str(notice, 'kind')}:${str(notice, 'detectedAt')}`;
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [moreKey, setMoreKey] = useState<string | null>(null);
  const [choiceWidths, setChoiceWidths] = useState<Record<string, number>>({});
  // The notice whose action menu is open, by key, so a new notice opens with it shut.
  const [menuKey, setMenuKey] = useState<string | null>(null);
  // Folded answers are out of sight, so they wait from the moment they are opened.
  const guard = useAnswerGuard([key, expandedKey, moreKey, menuKey].join(), noticeAnswers(notice));
  const dialogInput = useDialogInput(obj(notice?.dialog));
  if (notice === null || document.noticeVisible !== true) return null;

  // An answered approval waits here, dimmed and held, until its prompt is gone (the chat core's questions/pending_approval.rs).
  const pending = document.approvalPending?.card === 'notice';
  const busy = document.questionCard?.busy === true || pending;
  const choices = arr(notice.choices);
  const answerable = choices.length > 0;
  const dialog = obj(notice.dialog);
  // A tabbed Claude panel with option rows (`/plugin`'s install scope) shows its details above the rows and never folds them
  // away (notice.rs, terminal_prompts.rs `highlighted_row`).
  const panel = arr(obj(dialog?.presentation)?.blocks).length > 0;
  // A live dialog's rows are numbered choices that open with the card (`dialog_rows.rs` in the chat core).
  const numbered = notice?.numbered === true;
  const foldedChoices = foldedNoticeChoices(notice);
  const foldable = foldedChoices !== null;
  const collapsed = foldable && expandedKey !== key;
  const rateLimit = choices.some((choice) => str(choice, 'label').startsWith('Wait here, then continue automatically'));

  if (obj(obj(dialog?.presentation)?.picker) !== null) {
    return <TerminalPickerCard chat={chat} document={document} notice={notice} />;
  }
  if (obj(notice.passthrough) !== null) {
    return <PassthroughCard chat={chat} document={document} notice={notice} onHostAction={onHostAction} />;
  }
  if (dialog !== null && !numbered && Array.isArray(dialog.rows) && dialog.rows.length === 0) {
    if (obj(obj(dialog.presentation)?.sideQuestion) !== null) {
      return <SideQuestionCard chat={chat} dialog={dialog} />;
    }
    const copyTitle = str(obj(obj(dialog.presentation)?.copy), 'title');
    const panelTitle = str(obj(dialog.presentation), 'title');
    const parts = terminalDialogParts(chat, dialog, busy, dialogInput, look, guard);
    // "Ready to code?" with "Tell Claude what to change" highlighted: the plan the feedback is about stays readable
    // above the field (notice.rs).
    const feedbackPlan = obj(notice.plan);
    // A refused answer says why, and the card can then be closed (`dismiss_notice` in the chat core).
    const refusal =
      typeof document.noticeError === 'string'
        ? [
            <Text key="error" accessibilityRole="alert" style={cardText.prose}>
              {document.noticeError}
            </Text>,
          ]
        : [];
    return (
      <ToneCard
        tone={str(notice, 'tone')}
        title={copyTitle || panelTitle || str(dialog, 'title')}
        body={
          feedbackPlan === null
            ? [...parts.body, ...refusal]
            : [
                <SideAnswer
                  key={`plan:${key}`}
                  dispatch={dispatch}
                  markdown={str(feedbackPlan, 'markdown')}
                  references={asJson(feedbackPlan.references)}
                />,
                ...parts.body,
                ...refusal,
              ]
        }
        footerEnd={
          refusal.length > 0
            ? [
                ...parts.actions,
                <ToneButton
                  key="dismiss"
                  kind="secondary"
                  label="Dismiss"
                  onPress={() => dispatch({ type: 'dismissNotice' })}
                />,
              ]
            : parts.actions
        }
      />
    );
  }

  const body: ReactNode[] = [];
  // The notice's own actions sit at the footer's right end, ahead of a live dialog's buttons and Dismiss.
  const actions: ReactNode[] = [];
  const footerEnd: ReactNode[] = [];
  if (panel && !rateLimit && dialog !== null) {
    const parts = terminalDialogParts(chat, dialog, busy, dialogInput, look, guard);
    body.push(...parts.body);
    footerEnd.push(...parts.actions);
  }
  // A permission prompt read whole (`approval` in the chat core) says what it asks itself (notice.rs).
  const approval = obj(notice.approval);
  if (approval !== null) {
    body.push(
      <PermissionDetails
        key="permission"
        approval={approval}
        collapsed={collapsed}
        onExpand={() => setExpandedKey(key)}
      />,
    );
    const autoBlockAt = str(notice, 'autoBlockAt');
    if (autoBlockAt.length > 0) body.push(<AutoBlockLine key="auto-block" at={autoBlockAt} />);
  }
  // The plan "Ready to code?" asks to approve, whole: Claude's pane shows only a screenful of it (`plan` in the chat core's
  // questions/document.rs; desktop notice.rs).
  const plan = obj(notice.plan);
  if (!collapsed && plan !== null) {
    body.push(
      <SideAnswer
        key={`plan:${key}`}
        dispatch={dispatch}
        markdown={str(plan, 'markdown')}
        realMarkdown={str(plan, 'realMarkdown') || undefined}
        references={asJson(plan.references)}
      />,
    );
  }
  // The spans are for the words as they were sent, so a translated text is drawn without them.
  const noticeTitle = chatNoteWords(str(notice, 'title'));
  if (!collapsed && !panel && approval === null && typeof notice.detail === 'string') {
    const detail = chatNoteWords(notice.detail);
    body.push(
      <ApprovalSpansText
        key="detail"
        display={detail === notice.detail ? notice.detailDisplay : undefined}
        fallback={detail}
        style={cardText.prose}
      />,
    );
  }
  // CDXC:AgentProviders 2026-12-01 DECISION in packages/gx-chat-core/src/questions/sign_in.rs (Q216, "On the
  // phone"): the owner's phone opens the sign-in page itself and pastes the code its last page shows into this box.
  // An older gxserver or core sends no `signInCode`, and the card stays as it was.
  // Broadcast mode masks `signInLink` when drawn; opening uses `realSignInLink ?? signInLink` (never drawn here).
  const signInLink = str(notice, 'signInLink');
  const realSignInLink = str(notice, 'realSignInLink') || signInLink;
  const signInCode = obj(notice.signInCode);
  if (!collapsed && signInCode !== null) {
    body.push(
      <SignInCodeBox
        key={`sign-in-code:${str(signInCode, 'signInId')}`}
        box={signInCode}
        link={realSignInLink}
        dispatch={dispatch}
      />,
    );
  }
  // CDXC:AgentProviders 2026-12-12 DECISION in packages/gx-chat-core/src/questions/sign_in.rs (Q1436): Codex's code
  // sign-in has no box: the card's words carry its one-time code, and its page opens from here.
  if (!collapsed && signInCode === null && realSignInLink.startsWith('https://')) {
    body.push(<SignInPageButton key="sign-in-page" link={realSignInLink} />);
  }
  // CDXC:AgentProviders 2026-11-14 DECISION in server/src/carry_on_compaction.rs (GitHub #608, Q3238): a card
  // Ghostex makes itself can carry checkboxes (Compact first; one per thread on the stopped-threads card, Q68) with an
  // (i) that shows why on a tap; a tap on a row sends its `answer`, and gxserver redraws the card (desktop notice.rs
  // `notice_checkbox`). The chat core gives them as `checkboxes` (gx-chat-core questions/notice_checkboxes.rs).
  const checkboxes = collapsed ? [] : arr(notice.checkboxes).flatMap((row) => {
    const checkbox = obj(row);
    return checkbox === null ? [] : [checkbox];
  });
  if (checkboxes.length > 0) {
    body.push(
      <View key="checkboxes" style={{ gap: 6 }}>
        {checkboxes.map((checkbox, index) => {
          const checked = isTrue(checkbox, 'checked');
          const hint = str(checkbox, 'hint');
          return (
            <View
              key={`${str(checkbox, 'id')}:${index}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
            >
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={str(checkbox, 'label')}
                hitSlop={8}
                onPress={() => dispatch({ type: 'answer', answer: asJson(checkbox.answer) })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}
              >
                <View
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 4,
                    // An empty box reads as off: a soft grey outline, not the 6% white control border that
                    // barely showed (desktop notice.rs `notice_checkbox`, 2026-11-16).
                    borderWidth: 1.5,
                    borderColor: checked ? look.P.controlPrimary : look.P.muted,
                    backgroundColor: checked ? look.P.controlPrimary : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {checked ? <Glyph name="check" size={13} color={look.P.background} /> : null}
                </View>
                <Text style={[cardText.prose, { flexShrink: 1 }]}>{str(checkbox, 'label')}</Text>
              </Pressable>
              {hint.length > 0 ? <InfoHint hint={hint} /> : null}
            </View>
          );
        })}
      </View>,
    );
  }
  // The command a collapsed approval card is asking to run (`collapsedDetail` in the chat core), drawn open on a card
  // that never folds (`collapsedDetailAlways`: a Hermes approval answers with buttons, not choices; notice.rs).
  if ((collapsed || notice.collapsedDetailAlways === true) && typeof notice.collapsedDetail === 'string') {
    body.push(
      <CollapsedDetailBlock
        key="collapsed-detail"
        display={notice.collapsedDetailDisplay}
        fallback={notice.collapsedDetail}
        textStyle={styles.monoText}
        toggleStyle={styles.numberHint}
      />,
    );
  }
  // The terminal's own words (`details`) and what a failed start printed (`errorLines`), behind Details (notice.rs).
  if (!collapsed && (typeof notice.details === 'string' || typeof notice.errorLines === 'string')) {
    body.push(<DetailsToggle key={`details:${key}`} lines={[notice.details, notice.errorLines]} />);
  }
  if (answerable && numbered) {
    const moreOpen = moreKey === key;
    const more = obj(notice.more);
    body.push(
      <ScrollView
        key="choices"
        style={{ maxHeight: height * (panel ? 0.3 : 0.45) }}
        contentContainerStyle={styles.choicesColumn}
        nestedScrollEnabled
      >
        {choices
          .filter((choice) => moreOpen || obj(choice)?.folded !== true)
          .map((choice, index) => (
            <DialogChoiceRow
              key={`${num(choice, 'index') ?? index}`}
              choice={obj(choice) ?? {}}
              disabled={busy}
              regularLabel={rateLimit}
              onPress={guard.press(() => dispatch({ type: 'answer', answer: asJson(obj(choice)?.answer) }))}
            />
          ))}
        {more !== null && !moreOpen ? (
          <DialogChoiceRow
            key="more"
            choice={{ title: str(more, 'label'), detail: str(more, 'detail') }}
            regularLabel={rateLimit}
            onPress={() => setMoreKey(key)}
          />
        ) : null}
      </ScrollView>,
    );
  } else if (answerable) {
    /*
     * CDXC:SessionChat 2026-10-28 DECISION: a folded card shows the rows the chat core names in `collapsedChoices` (the Cmd+Enter
     * row and the No, Q706), so a permission prompt folds to Yes and No; each row keeps its own answer. A native core from before
     * that field (an over-the-air update on an older build) still sends `collapsedChoiceCount`, the first rows.
     * SEE-ALSO: packages/gx-chat-core/src/questions/notice_choices.rs (collapsed_choice_positions)
     */
    const shownChoices = collapsed ? (foldedChoices ?? []) : choices;
    const labels = shownChoices.map((choice) => str(choice, collapsed ? 'collapsedLabel' : 'label'));
    /*
     * CDXC:SessionChat 2026-09-27 DECISION: User: when a notice card's choices do not fit side by side, "make buttons appear full
     * width and on top of each other", for every card like the model switch confirmation. Each collapsed button starts at the width
     * the widest label needs on one line and the row wraps, so the buttons share the row in equal halves only when every label fits
     * whole, and otherwise stack full width. Until the labels are measured they sit side by side as before.
     * SEE-ALSO: apps/desktop/src/app/native_chat/notice.rs
     */
    const widths = labels.map((label) => choiceWidths[label]);
    const widest = collapsed && widths.every((width) => width !== undefined) ? Math.max(...(widths as number[])) : null;
    const stacked = widest !== null && !Number.isFinite(widest);
    const choiceStyle =
      !collapsed || stacked
        ? null
        : widest === null
          ? styles.collapsedChoice
          : { flexGrow: 1, flexShrink: 1, flexBasis: widest + CHOICE_ROW_CHROME, minWidth: 0 };
    body.push(
      <ScrollView
        key="choices"
        style={{ maxHeight: height * 0.45 }}
        contentContainerStyle={collapsed && !stacked ? styles.choicesRow : styles.choicesColumn}
        nestedScrollEnabled
      >
        {collapsed
          ? labels.map((label, index) => (
              <ChoiceRowLabelMeasure
                key={`measure:${index}`}
                label={label}
                onWidth={(width) =>
                  setChoiceWidths((previous) =>
                    previous[label] === width ? previous : { ...previous, [label]: width },
                  )
                }
              />
            ))
          : null}
        {shownChoices.map((choice, index) => (
          <View key={`${num(choice, 'index') ?? index}`} style={choiceStyle}>
            {/* CDXC:SessionChat 2026-09-26 DECISION: User: a notice card's choice must never wrap onto 2 lines; truncate it with "..." and show the whole label on hover. The phone has no hover, so pressing and holding shows it. SEE-ALSO: apps/desktop/src/app/native_chat/notice.rs */}
            <ChoiceRow
              label={str(choice, collapsed ? 'collapsedLabel' : 'label')}
              selected={false}
              dense={collapsed}
              singleLine
              disabled={busy}
              onPress={guard.press(() => dispatch({ type: 'answer', answer: asJson(obj(choice)?.answer) }))}
            />
          </View>
        ))}
      </ScrollView>,
    );
  }
  if (!collapsed && !rateLimit && !panel && dialog !== null) {
    const parts = terminalDialogParts(chat, dialog, busy, dialogInput, look, guard);
    body.push(...parts.body);
    footerEnd.push(...parts.actions);
    // No Esc key on a phone: a numbered dialog with no "No" row keeps a way out (dialogCancel.ts).
    if (phoneKeepsCancel(notice)) {
      const dialogId = str(dialog, 'id');
      footerEnd.push(
        <ToneButton
          key="dialog-action:cancel"
          kind="secondary"
          label="Cancel"
          onPress={guard.press(() =>
            dispatch({ type: 'answer', answer: { kind: 'terminalDialog', dialogId, dialogAction: 'cancel' } }),
          )}
        />,
      );
    }
  }
  // An action the chat core marks `primary` ("Continue with Opus 5.5 on ST", questions/account_wait.rs) leads the
  // footer filled, and Switch account sits beside it as a secondary button (Q2978 A, notice.rs).
  const lead = collapsed ? undefined : arr(notice.actions).find((action) => obj(action)?.primary === true);
  if (lead !== undefined) {
    if (str(lead, 'kind') === 'openModelPicker') {
      if (onHostAction) {
        actions.push(
          <ToneButton
            key={`action:${str(lead, 'id')}`}
            kind="primary"
            icon="switch-horizontal"
            label={str(lead, 'label')}
            onPress={() => onHostAction('pickModel')}
          />,
        );
      }
    } else if (str(lead, 'kind') === 'accountSignIn') {
      if (onHostAction) {
        const accountId = str(lead, 'accountId');
        actions.push(
          <ToneButton
            key={`action:${str(lead, 'id')}`}
            kind="primary"
            label={str(lead, 'label')}
            onPress={() => onHostAction('openAccountsSettings', { accountId })}
          />,
        );
      }
    } else {
      actions.push(
        <ToneButton
          key={`action:${str(lead, 'id')}`}
          kind="primary"
          label={str(lead, 'label')}
          onPress={guard.press(() => dispatch({ type: 'answer', answer: asJson(obj(lead)?.answer) }))}
        />,
      );
    }
  }
  // Only sign-in and usage-limit notices offer the account panel (notice.rs).
  const kind = str(notice, 'kind');
  if (
    !collapsed &&
    obj(document.accountPanel) !== null &&
    (kind === 'loginExpired' || kind === 'usageLimit') &&
    onHostAction
  ) {
    actions.push(
      <ToneButton
        key="switch-account"
        kind={lead !== undefined ? 'secondary' : 'primary'}
        icon="switch-horizontal"
        label="Switch account"
        onPress={() => onHostAction('switchAccount')}
      />,
    );
  }
  for (const action of arr(notice.actions)) {
    if (collapsed && str(action, 'kind') !== 'trustAndRemember') continue;
    if (obj(action)?.primary === true) continue;
    if (str(action, 'kind') === 'switchToTerminal') {
      if (onHostAction) {
        actions.push(
          <ToneButton
            key={`action:${str(action, 'id')}`}
            kind="secondary"
            icon="terminal-2"
            label="Terminal view"
            onPress={() => onHostAction('terminalView')}
          />,
        );
      }
      continue;
    }
    if (str(action, 'kind') === 'openModelPicker') {
      if (onHostAction) {
        actions.push(
          <ToneButton
            key={`action:${str(action, 'id')}`}
            kind="secondary"
            icon="switch-horizontal"
            label={str(action, 'label')}
            onPress={() => onHostAction('pickModel')}
          />,
        );
      }
      continue;
    }
    // A button that opens a page in the browser ("Verify account" on Antigravity's verify card,
    // server/src/session_chat_antigravity_turn_error.rs), on this phone.
    if (str(action, 'kind') === 'openLink') {
      const url = str(action, 'url');
      if (url.length > 0) {
        actions.push(
          <ToneButton
            key={`action:${str(action, 'id')}`}
            kind={actions.length === 0 ? 'primary' : 'secondary'}
            icon="external-link"
            label={str(action, 'label')}
            onPress={() => void Linking.openURL(url).catch(() => undefined)}
          />,
        );
      }
      continue;
    }
    // The every-account-full card's "Sign in …" (gx-chat-core questions/account_wait.rs):
    // opens the computer's Accounts screen on that account's sign-in, as AccountsPanel's Reconnect does.
    // A signed-out card's Sign in again (server/src/session_chat_account_sign_in.rs, `accountId`) runs the login on
    // the computer, whose browser the person holding the phone doesn't see, so it opens that computer's Accounts
    // screen on the account's sign-in, whose page and code box are here (matches the desktop's notice.rs).
    // A gxserver without `accountId` keeps the old answer.
    const remoteSignIn = str(action, 'id') === 'reconnectAccount' && str(action, 'accountId') !== '';
    if (str(action, 'kind') === 'accountSignIn' || (remoteSignIn && onHostAction)) {
      if (onHostAction) {
        const accountId = str(action, 'accountId');
        actions.push(
          <ToneButton
            key={`action:${str(action, 'id')}`}
            kind={actions.length === 0 ? 'primary' : 'secondary'}
            label={str(action, 'label')}
            onPress={() => onHostAction('openAccountsSettings', { accountId })}
          />,
        );
      }
      continue;
    }
    // The first action the chat answers itself is the one filled button when no account switch took that place.
    actions.push(
      <ToneButton
        key={`action:${str(action, 'id')}`}
        kind={actions.length === 0 ? 'primary' : 'secondary'}
        label={str(action, 'label')}
        onPress={guard.press(() => dispatch({ type: 'answer', answer: asJson(obj(action)?.answer) }))}
      />,
    );
  }
  // A card with rows or a dialog is answered, not closed, until an answer on it is refused or it is
  // an unacknowledged every-account-full usage-limit wait (Q4472; `dismiss_notice` in gx-chat-core's
  // questions/actions.rs, GitHub #458).
  const accountWait = obj(notice.accountWait);
  const unacknowledgedPoolWait =
    kind === 'usageLimit' &&
    accountWait !== null &&
    typeof accountWait.provider === 'string' &&
    accountWait.provider.length > 0 &&
    typeof accountWait.mode !== 'string' &&
    typeof accountWait.acknowledgedAt !== 'string';
  // A card whose own Not now closes it (gxserver's `ownsDismiss`) gets no second close button.
  const ownsDismiss = notice.ownsDismiss === true && typeof document.noticeError !== 'string';
  if (
    !ownsDismiss &&
    (((notice.choices === null || notice.choices === undefined) &&
      (notice.dialog === null || notice.dialog === undefined)) ||
      typeof document.noticeError === 'string' ||
      unacknowledgedPoolWait)
  ) {
    footerEnd.push(
      <ToneButton key="dismiss" kind="secondary" label="Dismiss" onPress={() => dispatch({ type: 'dismissNotice' })} />,
    );
  }
  if (typeof document.noticeError === 'string') {
    body.push(
      <Text key="error" accessibilityRole="alert" style={cardText.prose}>
        {document.noticeError}
      </Text>,
    );
  }
  /*
   * CDXC:AgentProviders 2026-11-27 DECISION: User: "I want the options there shown as one dropdown under choices, not as
   * individual buttons, if you get my point, so we can fit this even if the screen is narrower." A notice with an
   * `actionMenu` (the usage-limit card with no account to move to, the early usage warning) draws every footer button
   * as one neutral button on its own line under the text, opening the items in place one a row, each label whole.
   * SEE-ALSO: packages/gx-chat-core/src/questions/account_wait.rs (`wait_action_menu`, `decorate_usage_warning`),
   * apps/desktop/src/app/native_chat/notice.rs
   */
  const menu = actionMenuEntries(notice, dispatch, onHostAction);
  if (menu !== null) {
    const menuOpen = menuKey === key;
    body.push(
      <View key="action-menu" style={styles.actionMenu}>
        <View style={styles.actionMenuButton}>
          <ToneButton
            kind="secondary"
            label={menu.label}
            accessibilityLabel={`${menu.label}, ${menu.entries.length} ${menu.entries.length === 1 ? 'choice' : 'choices'}`}
            disabled={busy}
            trailing={<Glyph name={menuOpen ? 'chevron-up' : 'chevron-down'} size={14} color={look.P.foreground} />}
            onPress={() => {
              if (!menuOpen) onActionMenuOpen?.();
              setMenuKey(menuOpen ? null : key);
            }}
          />
        </View>
        {menuOpen ? (
          <InlineChoices
            answers={menu.entries.map((entry, index) => ({ label: entry.label, command: { pick: index } }))}
            disabled={busy}
            onPick={(command) => {
              const entry = menu.entries[num(command, 'pick') ?? -1];
              if (entry === undefined || !guard.armed()) return;
              setMenuKey(null);
              entry.run();
            }}
          />
        ) : null}
      </View>,
    );
  }
  return (
    <ToneCard
      tone={str(notice, 'tone')}
      title={
        approval !== null
          ? str(approval, 'title')
          : (panel && str(obj(dialog?.presentation), 'title')) || noticeTitle
      }
      // The spans belong to the title that is drawn: a panel's own title is not the notice's.
      titleDisplay={
        approval !== null
          ? approval.titleDisplay
          : panel && str(obj(dialog?.presentation), 'title').length > 0
            ? undefined
            : noticeTitle === str(notice, 'title')
              ? notice.titleDisplay
              : undefined
      }
      detail={approval !== null ? str(approval, 'source') : undefined}
      detailDisplay={approval !== null ? approval.sourceDisplay : undefined}
      trailing={
        foldable ? (
          <FoldChevron open={!collapsed} size={14} color={look.P.muted} />
        ) : undefined
      }
      body={dimPending(body, pending)}
      footerStart={
        pending
          ? [<PendingAnswerNote key="pending" words={document.approvalPending?.sending ?? 'Sending…'} />]
          : // "Waiting…" while the agent signs in (gx-chat-core questions/sign_in.rs).
            str(notice, 'signInNote').length > 0
            ? [<PendingAnswerNote key="sign-in-wait" words={str(notice, 'signInNote')} />]
            : numbered
            ? [
                <Text key="number-hint" style={styles.numberHint}>
                  Tap a row to pick it
                </Text>,
              ]
            : undefined
      }
      footerEnd={menu !== null ? [] : [...actions, ...footerEnd]}
      accessibilityLabel={collapsed ? 'Show all options' : 'Show less'}
      onPressHeader={foldable ? () => setExpandedKey(collapsed ? key : null) : undefined}
    />
  );
}

/** Open sign-in page on a sign-in card without a code box (Codex's code sign-in). Only a web page (https) opens. */
function SignInPageButton({ link }: { link: string }) {
  const styles = useStyles();
  return (
    <View style={styles.actionMenuButton}>
      <ToneButton
        kind="secondary"
        icon="external-link"
        label="Open sign-in page"
        onPress={() => void Linking.openURL(link).catch(() => undefined)}
      />
    </View>
  );
}

/**
 * The sign-in card's Open sign-in page and code box (`signInLink`, `signInCode`). The code stays in this
 * component until Finish sends it once, for the sign-in the box belongs to (`signInId`); it is never saved, and a
 * new sign-in (`key`) starts an empty box. Only a web page (https) opens.
 */
function SignInCodeBox({
  box,
  link,
  dispatch,
}: {
  box: Record<string, unknown>;
  link: string;
  dispatch: RustChat['dispatch'];
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [code, setCode] = useState('');
  const sending = isTrue(box, 'sending');
  const error = str(box, 'error');
  const page = link.startsWith('https://') ? link : '';
  const finish = () => {
    const value = code.trim();
    if (value.length === 0 || sending) return;
    dispatch({ type: 'signInCode', agentId: str(box, 'agentId'), signInId: str(box, 'signInId'), code: value });
    setCode('');
  };
  return (
    <View style={styles.signInCode}>
      {page.length > 0 ? (
        <View style={styles.actionMenuButton}>
          <ToneButton
            kind="secondary"
            icon="external-link"
            label="Open sign-in page"
            onPress={() => void Linking.openURL(page).catch(() => undefined)}
          />
        </View>
      ) : null}
      <View style={styles.signInCodeRow}>
        <TextInput
          style={[styles.dialogInput, styles.signInCodeInput]}
          value={code}
          onChangeText={setCode}
          editable={!sending}
          maxLength={8192}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          spellCheck={false}
          submitBehavior="submit"
          returnKeyType="done"
          onSubmitEditing={finish}
          placeholder={str(box, 'placeholder')}
          placeholderTextColor={P.placeholder}
          accessibilityLabel={str(box, 'placeholder')}
        />
        <ToneButton
          kind="primary"
          label={str(box, 'button')}
          disabled={sending || code.trim().length === 0}
          onPress={finish}
        />
      </View>
      {error.length > 0 ? (
        <Text accessibilityRole="alert" style={styles.signInCodeError}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** Monospace approval text with optional start+end expand toggle (`collapsedDetailDisplay` / `dialog.bodyDisplay`). */
function CollapsedDetailBlock({
  display,
  fallback,
  textStyle,
  toggleStyle,
}: {
  display: unknown;
  fallback: string;
  textStyle: object;
  toggleStyle: object;
}) {
  const [open, setOpen] = useState(false);
  const shortened = hasShortApprovalDisplay(display);
  return (
    <View style={{ gap: 4 }}>
      <ApprovalSpansText display={display} fallback={fallback} expanded={open} style={textStyle} selectable />
      {shortened ? (
        <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setOpen((was) => !was)}>
          <Text style={toggleStyle}>{open ? 'Show less' : 'Show full command'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One row of a notice's action menu: its whole label and what picking it does. */
type ActionMenuEntry = { label: string; run: () => void };

/**
 * A notice's `actionMenu` (gx-chat-core questions/account_wait.rs `wait_action_menu`), as the rows the phone can act on, or null
 * when it has none. A sign-in or Accounts row opens the computer's Accounts screen, Pick an account the account panel, Not now
 * closes the card, and any other row sends its `answer`. A row whose app action this chat cannot run is left out.
 */
function actionMenuEntries(
  notice: Record<string, unknown>,
  dispatch: RustChat['dispatch'],
  onHostAction: CardHostAction | undefined,
): { label: string; entries: ActionMenuEntry[] } | null {
  const actionMenu = obj(notice.actionMenu);
  if (actionMenu === null) return null;
  const entries: ActionMenuEntry[] = [];
  for (const raw of arr(actionMenu.items)) {
    const item = obj(raw);
    const label = str(item, 'label');
    if (item === null || label.length === 0) continue;
    const kind = str(item, 'kind');
    if (kind === 'accountSignIn' || kind === 'openAccountsSettings') {
      if (!onHostAction) continue;
      const accountId = kind === 'accountSignIn' ? str(item, 'accountId') : '';
      entries.push({
        label,
        run: () => onHostAction('openAccountsSettings', accountId.length > 0 ? { accountId } : undefined),
      });
    } else if (kind === 'pickAccount') {
      if (!onHostAction) continue;
      entries.push({ label, run: () => onHostAction('switchAccount') });
    } else if (kind === 'dismiss') {
      entries.push({ label, run: () => dispatch({ type: 'dismissNotice' }) });
    } else {
      entries.push({ label, run: () => dispatch({ type: 'answer', answer: asJson(item.answer) }) });
    }
  }
  if (entries.length === 0) return null;
  return { label: str(actionMenu, 'label') || 'Choose what to do', entries };
}

/** The themed styles a terminal dialog draws with, read by the card that owns it. */
type DialogLook = {
  styles: ReturnType<typeof useStyles>;
  P: ReturnType<typeof useTranscriptTheme>;
  cardText: ReturnType<typeof useCardText>;
  wellStyle: ReturnType<typeof useWellStyle>;
};

/** The body rows and footer actions of a terminal dialog (`render_terminal_dialog`). */
function terminalDialogParts(
  chat: RustChat,
  dialog: Record<string, unknown>,
  busy: boolean,
  [inputValue, setInputValue]: DialogInput,
  { styles, P, cardText, wellStyle }: DialogLook,
  guard: AnswerGuard,
): { body: ReactNode[]; actions: ReactNode[] } {
  const { dispatch } = chat;
  const dialogId = str(dialog, 'id');
  const body: ReactNode[] = [];
  const actions: ReactNode[] = [];
  if (dialogId === 'codex-transcript-pager') {
    body.push(
      <Text key="pager" style={cardText.prose}>
        {str(dialog, 'body')}
      </Text>,
    );
    actions.push(
      <ToneButton
        key="restore"
        kind="primary"
        label={busy ? 'Restoring chat…' : 'Restore chat'}
        onPress={() =>
          dispatch({ type: 'answer', answer: { kind: 'terminalDialog', dialogId, dialogAction: 'cancel' } })
        }
      />,
    );
    return { body, actions };
  }
  const presentation = obj(dialog.presentation);
  const copy = obj(presentation?.copy);
  const hasRows = arr(dialog.rows).length > 0;
  if (copy !== null) {
    // Written copy reads as the card's prose, and its buttons already say what the keyboard hint would.
    arr(copy.paragraphs).forEach((paragraph, index) => {
      body.push(
        <Text key={`copy:${index}`} style={cardText.prose}>
          {typeof paragraph === 'string' ? paragraph : ''}
        </Text>,
      );
    });
  } else if (arr(presentation?.blocks).length > 0) {
    body.push(<PanelBlocks key="blocks" chat={chat} dialog={dialog} blocks={arr(presentation?.blocks)} />);
  } else if (!hasRows && str(dialog, 'body').length > 0) {
    body.push(
      <View key="dialog-body" style={[wellStyle, styles.dialogBody]}>
        <ScrollView nestedScrollEnabled>
          <CollapsedDetailBlock
            display={dialog.bodyDisplay}
            fallback={str(dialog, 'body')}
            textStyle={styles.monoText}
            toggleStyle={styles.numberHint}
          />
        </ScrollView>
      </View>,
    );
  }
  const input = str(dialog, 'input');
  if (input === 'text' || input === 'search') {
    const search = input === 'search';
    const multiline = isTrue(presentation, 'multilineInput');
    const send = () =>
      dispatch({
        type: 'answer',
        answer: { kind: 'terminalDialog', dialogId, dialogAction: search ? 'text' : 'submit', text: inputValue },
      });
    // A search only filters the dialog's rows.
    const submit = search ? send : guard.press(send);
    body.push(
      <TextInput
        key="input"
        style={[styles.dialogInput, multiline && styles.dialogInputMultiline]}
        value={inputValue}
        onChangeText={setInputValue}
        editable={!busy}
        multiline={multiline}
        maxLength={search ? 512 : 8192}
        submitBehavior="submit"
        returnKeyType={search ? 'search' : 'done'}
        onSubmitEditing={submit}
        placeholder={search ? 'Search options…' : 'Enter text…'}
        placeholderTextColor={P.placeholder}
      />,
    );
    // Beside numbered rows the labelled Confirm is the one filled button (terminal_dialog.rs).
    actions.push(
      <ToneButton
        key="submit"
        kind={search && hasRows ? 'secondary' : 'primary'}
        label={search ? 'Search' : str(presentation, 'submitLabel')}
        onPress={submit}
      />,
    );
  }
  if (input === 'key') {
    body.push(
      <TextInput
        key="key"
        accessibilityLabel="Press the new shortcut"
        style={styles.keyInput}
        value=""
        placeholder="Tap here, then press the new shortcut"
        placeholderTextColor={P.muted}
        onKeyPress={(event) => {
          const pressed = event.nativeEvent.key;
          const text = pressed === ' ' ? ' ' : pressed;
          dispatch({
            type: 'answer',
            answer: { kind: 'terminalDialog', dialogId, dialogAction: 'key', text, keyModifiers: 0 },
          });
        }}
      />,
    );
  }
  // Written copy and blocks come with buttons for everything the key-hint footer says, and numbered rows with their own hint.
  if (copy === null && !hasRows && arr(presentation?.blocks).length === 0 && str(dialog, 'footer').length > 0) {
    body.push(
      <Text key="footer" style={cardText.prose}>
        {str(dialog, 'footer')}
      </Text>,
    );
  }
  for (const action of arr(presentation?.actions)) {
    const answers = DIALOG_ANSWERS.includes(str(action, 'action'));
    const send = () =>
      dispatch({
        type: 'answer',
        answer: { kind: 'terminalDialog', dialogId, dialogAction: asJson(obj(action)?.action) },
      });
    actions.push(
      <ToneButton
        key={`dialog-action:${str(action, 'action')}`}
        // The labelled Confirm says what Enter picks, so it is the card's filled button (terminal_dialog.rs).
        kind={hasRows && str(action, 'action') === 'confirm' ? 'primary' : 'secondary'}
        label={str(action, 'label')}
        // The button named after the highlighted row keeps one width as the highlight moves (terminal_dialog.rs).
        slotWidth={obj(action)?.highlightedRow === true ? 200 : undefined}
        onPress={answers ? guard.press(send) : send}
      />,
    );
  }
  return { body, actions };
}

type DialogInput = [string, (value: string) => void];

/**
 * The dialog's text field value. It follows the dialog's own `inputValue` whenever the terminal
 * reports a new one or a different dialog opens, and Submit sends what is typed.
 */
function useDialogInput(dialog: Record<string, unknown> | null): DialogInput {
  const identity = `${str(dialog, 'id')}:${str(dialog, 'title')}:${str(dialog, 'input')}`;
  const serverValue = str(dialog, 'inputValue');
  const [value, setValue] = useState(serverValue);
  useEffect(() => setValue(serverValue), [identity, serverValue]);
  return [value, setValue];
}

/**
 * One numbered row of a live terminal dialog (option D, `dialog_rows.rs` in the chat core; desktop `dialog_choice`): the
 * question card's row sizes with the number at the start, filled on the row the terminal highlights, the name on one line
 * (whole while held), a muted suffix and detail, and the row's stats at the end. A row without a number is "More".
 */
function DialogChoiceRow({
  choice,
  disabled,
  regularLabel,
  onPress,
}: {
  choice: Record<string, unknown>;
  disabled?: boolean;
  regularLabel?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [revealed, setRevealed] = useState(false);
  const highlighted = choice.highlighted === true;
  const number = num(choice, 'number');
  const suffix = str(choice, 'suffix');
  const detail = str(choice, 'detail');
  const meta = str(choice, 'meta');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={str(choice, 'title')}
      accessibilityState={{ selected: highlighted, disabled: disabled === true }}
      disabled={disabled === true}
      onPress={onPress}
      onPressIn={ANSWER_TOUCH.onPressIn}
      onLongPress={() => setRevealed(true)}
      onPressOut={(event) => {
        ANSWER_TOUCH.onPressOut(event);
        setRevealed(false);
      }}
      style={({ pressed }) => [
        styles.dialogRow,
        P.light && { backgroundColor: P.background },
        highlighted && styles.dialogRowHighlighted,
        disabled === true && { opacity: 0.6 },
        pressed && { backgroundColor: P.pressedFill },
      ]}
    >
      <View style={[styles.dialogRowNumber, highlighted && styles.dialogRowNumberHighlighted]}>
        <Text style={[styles.dialogRowNumberText, highlighted && { color: P.background }]}>
          {number === null ? '⋯' : String(number)}
        </Text>
      </View>
      <View style={styles.dialogRowText}>
        <View style={styles.dialogRowTitleLine}>
          <Text
            style={[styles.dialogRowTitle, regularLabel && styles.dialogRowTitleRegular]}
            {...(revealed ? {} : { numberOfLines: 1, ellipsizeMode: 'tail' as const })}
          >
            {str(choice, 'title')}
          </Text>
          {suffix.length > 0 ? <Text style={styles.dialogRowSuffix}>{suffix}</Text> : null}
          {choice.ticked === true ? <Glyph name="check" size={14} color={P.controlPrimary} /> : null}
        </View>
        {detail.length > 0 ? <Text style={styles.dialogRowDetail}>{detail}</Text> : null}
      </View>
      {meta.length > 0 ? (
        <Text style={styles.dialogRowMeta} numberOfLines={1}>
          {meta}
        </Text>
      ) : null}
    </Pressable>
  );
}

const useStyles = themedStyles((P) => ({
  dialogRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.controlBorder,
  },
  dialogRowHighlighted: {
    borderColor: P.selectedBorder,
    backgroundColor: P.selectedFill,
  },
  dialogRowNumber: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: P.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogRowNumberHighlighted: {
    backgroundColor: P.controlPrimary,
    borderColor: P.controlPrimary,
  },
  dialogRowNumberText: {
    color: P.cardMuted,
    fontSize: 11.5,
    fontWeight: '700',
  },
  dialogRowText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  dialogRowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  dialogRowTitle: {
    flexShrink: 1,
    color: P.foreground,
    fontSize: CARD_TEXT_SIZE,
    lineHeight: 19,
    fontWeight: '600',
  },
  // CDXC:SessionChat 2026-11-01 DECISION: User wants the usage limit choices at normal chat weight while the card title stays bold. Other numbered dialog choices keep their weight.
  dialogRowTitleRegular: {
    fontWeight: '400',
  },
  dialogRowSuffix: {
    color: P.cardMuted,
    fontSize: 12,
  },
  dialogRowDetail: {
    color: P.cardMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  dialogRowMeta: {
    maxWidth: 120,
    color: P.muted,
    fontSize: 12,
    lineHeight: 19,
  },
  numberHint: {
    color: P.muted,
    fontSize: 12.5,
  },
  choicesColumn: {
    gap: 6,
  },
  choicesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  collapsedChoice: {
    flex: 1,
    minWidth: 0,
  },
  actionMenu: {
    gap: 8,
  },
  // The menu's button on its own line, at the card's left edge.
  actionMenuButton: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  dialogBody: {
    maxHeight: 256,
    backgroundColor: P.light ? P.input : 'rgba(29,29,29,0.3)',
  },
  monoText: {
    color: P.cardMuted,
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 17,
  },
  dialogInput: {
    color: P.foreground,
    fontSize: CARD_TEXT_SIZE,
    borderWidth: 1,
    borderColor: P.inputBorder,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: P.background,
  },
  dialogInputMultiline: {
    minHeight: 60,
    maxHeight: 140,
  },
  signInCode: {
    gap: 8,
  },
  signInCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  signInCodeInput: {
    flex: 1,
    minWidth: 0,
  },
  signInCodeError: {
    color: P.error,
    fontSize: 13,
    lineHeight: 18,
  },
  keyInput: {
    color: P.foreground,
    fontSize: CARD_TEXT_SIZE,
    borderWidth: 1,
    borderColor: P.border,
    borderRadius: 6,
    padding: 8,
  },
}));
