/**
 * A session's links sheet: every PR, GitHub issue and Linear ticket it is linked to, two lines
 * each, and the chat's suggestions. The chat strip's "+N" (SessionLinksStrip.tsx) and the session
 * list's long-press Links row both open it. The phone's form of the desktop's links list
 * (apps/desktop/src/app/native_sidebar/links_list.rs).
 *
 * CDXC:SessionLinks 2026-10-24 DECISION:
 * User: a tap opens a link (in the phone's browser view, or its default browser when the
 * computer's Settings > Browser > Open session links in says so), and removing one takes a second
 * tap ("click on an x icon button (twice to confirm)"). Per the phone's long-press rule, holding a
 * linked entry opens its actions under it: Copy link, Pin or Unpin, and Remove (which asks
 * "Are you sure?" in its place first); the row shows no pin or × of its own, except a pinned row's filled pin. This
 * supersedes the same day's long press that copied and the always-visible pin and ×. A suggestion
 * or a removed link keeps its Link or Restore button, and a long press on it copies.
 *
 * CDXC:SessionLinks 2026-10-24 DECISION:
 * User: "when a link is gone i see that i can't bring it back why not?", "i mean when i hit x button
 * twice on it". A collapsed "Removed (N)" group at the bottom lists every removed link with Restore,
 * as on the desktop (apps/desktop/src/app/native_sidebar/links_list.rs). The "Removed · Undo" row
 * that stood in for a just-removed link is gone (CDXC:SessionLinks 2026-10-27 in sessionLinks.ts,
 * `sessionLinksWithoutRemoved`): the link leaves its group at once and leads Removed.
 *
 * CDXC:SessionLinks 2026-10-27 DECISION:
 * User: "also the height of the row that has "undo" is bigger than the other rows, just wanted to
 * note this is wrong". A row's button (Link, Restore, a pinned row's pin) is sized to the row's text
 * line, with a wider touch area, so it never makes its row taller than a plain one.
 *
 * CDXC:SessionLinks 2026-10-24 DECISION:
 * User: "can u pls make all the sections in these cards colapsible with chevron? please add this for
 * pr and github issues etc (the headers there". Every group header has the same chevron, folds on
 * a tap and keeps its count; which groups are folded is one choice per group for every session,
 * kept across restarts (`sessionLinksFoldedGroups`), as on the desktop.
 *
 * CDXC:SessionLinks 2026-10-24 DECISION:
 * User picked "B. Open work first, finished work folded" for the links list: it leads with an
 * "Open N" group of the links that still need something, merged and closed links sit in one
 * "Merged / Closed N" group folded until opened, then Suggested and Removed (folded), replacing
 * the Pull requests / GitHub issues / Linear sections here as on the desktop's card and "+N"
 * dropdown.
 *
 * CDXC:SessionLinks 2026-10-24 DECISION:
 * User: "make suggested and removed also have the same look as other ones (2 rows)". Suggested and
 * Removed entries use the same two-line row as linked ones (number, title and state, then "Mentioned
 * in the chat" or where a removed link came from), with Link or Restore where the × sits and no
 * dashed box.
 *
 * CDXC:SessionLinks 2026-12-03 DECISION:
 * User (3 Dec options page, Q5915 "Phone": "Same on the phone now"; Q5910 "Buttons on the row",
 * Q5911 "Merge button plus menu", Q5912 Watch "In the menu"). An open PR's row carries Fix when its
 * checks fail, Resolve when it conflicts and Merge when it is ready to go in (a second tap
 * confirms); holding it adds Watch this PR or Stop watching, Merge or Ready for review, and Close
 * PR (a second tap confirms) to Copy link, Pin and Remove. Fix and Resolve put a ready task in the
 * session's chat box (`stageComposerInsert`) and send nothing. A watched PR shows an eye after its
 * number. As the desktop's links list (links_list.rs).
 */

import { plural } from '../../plural';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

import {
  addSessionLinkCommand,
  answerWorkCleanupCommand,
  answerWorkCleanupThreadsCommand,
  pinSessionLinkCommand,
  refreshSessionLinksCommand,
  removeSessionLinkCommand,
  restoreSessionLinkCommand,
  sessionPullRequestActionCommand,
  sessionPullRequestTaskCommand,
  watchSessionLinkCommand,
  type WorkCleanupThreadsAnswer,
} from '../../commands/ghostexCli';
import { Masked } from '../../broadcast/Masked';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { ChipGlyph } from '../../components/sessions/WorkChips';
import type { GhostexSession, GhostexSessionLink, GhostexSessionLinks } from '../../contract/mobileSummary';
import { SessionCopy } from '../../copy';
import { useInventoryStore } from '../../inventory/store';
import type { MachineRecord } from '../../machines/store';
import { runSessionCommand } from '../../sessions/sessionCommands';
import { useSettingsStore } from '../../settings/store';
import { SidebarPalette } from '../../theme/palette';
import { ANSWER_TOUCH, useAnswerGuard } from './cards/AnswerGuard';
import { Glyph } from './composer/icons';
import { Sheet } from './composer/Sheet';
import { stageComposerInsert } from './sessionShell';
import {
  coordinatorMergedWorktrees,
  mergedWorktreeDetailLine,
  sessionLinkCardLines,
  sessionLinkDetailIsBad,
  sessionLinkDetailLine,
  sessionLinkWatchLine,
  sessionLinkLook,
  sessionLinkPullRequestOffers,
  sessionLinkSummary,
  sessionLinksWithoutRemoved,
  SUGGESTED_SHOWN_FIRST,
  suggestedOpensUnfolded,
  suggestionsShown,
  type CoordinatorMergedWorktree,
} from './sessionLinks';
import { themedStyles, useTranscriptTheme } from './transcript/theme';
import { useConfirmInPlace } from '../../components/common/confirmInPlace';

/** Sections whose header carries a remove-all × (Pinned and Removed do not). */
const CLEARABLE_SECTIONS = new Set(['open', 'loading', 'finished', 'suggested']);
/** The confirm key of a section header's ×, which no link's key can equal. */
const sectionHeaderKey = (id: string) => `group:${id}`;
/**
 * How long a removed link stays out of the list without the computer publishing its removal; past
 * it the sheet shows what the computer says again (the removal failed, and said so).
 */
const REMOVAL_PENDING_FOR_MS = 10_000;
/**
 * How long a PR action or a Fix or Resolve task may take on the computer: each `gh` call there may
 * take 45 s, and the CLI waits up to three minutes (`with_long_timeout` in
 * server/src/ghostex_cli/session_links.rs).
 */
const PULL_REQUEST_COMMAND_TIMEOUT_MS = 190_000;
/** A row button's height: no taller than the row's first text line. */
const ROW_BUTTON_HEIGHT = 20;
const ROW_BUTTON_HIT_SLOP = { top: 12, bottom: 12, left: 8, right: 8 };

/** Opens a link where the computer's setting says: the phone's browser view, or its default browser. */
export function openSessionLink(
  url: string,
  openTarget: 'embedded' | 'external',
  openInApp: (url: string) => void,
  onError: (message: string) => void,
): void {
  if (url.length === 0) return;
  if (openTarget === 'external') {
    void Linking.openURL(url).catch(() => onError(`Could not open ${url}`));
  } else {
    openInApp(url);
  }
}

/** Copies a link, the long press on a chip or an entry. */
export function copySessionLink(url: string, onStatus: (message: string) => void): void {
  if (url.length === 0) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  void Clipboard.setStringAsync(url)
    .then(() => onStatus('Link copied'))
    .catch(() => onStatus('Could not copy the link'));
}

export type SessionLinksSheetProps = {
  visible: boolean;
  onClose: () => void;
  machine: MachineRecord;
  session: GhostexSession;
  openTarget: 'embedded' | 'external';
  /** Opens a page in the phone's own browser view (WebPreview). */
  openInApp: (url: string) => void;
  /**
   * Fix or Resolve put a task in the session's chat box and closed the sheet; the session list
   * opens that chat here, where its box is not on screen.
   */
  onTaskStaged?: () => void;
};

export default function SessionLinksSheet({
  visible,
  onClose,
  machine,
  session,
  openTarget,
  openInApp,
  onTaskStaged,
}: SessionLinksSheetProps): ReactElement | null {
  // The ×, Remove, Merge or Close PR waiting for its second tap (components/common/confirmInPlace.ts: 200 ms apart at
  // least, reset after 4 s or when the sheet closes).
  const confirm = useConfirmInPlace(visible);
  /** The PR action or task on its way (`merge:<key>`, `fix:<key>`…); one at a time. */
  const [busy, setBusy] = useState<string | null>(null);
  /** The linked entry whose actions a long press opened under it. */
  const [held, setHeld] = useState<string | null>(null);
  /** Links removed here whose removal the computer has not published yet. */
  const [removing, setRemoving] = useState<string[]>([]);
  /** The "Add a link" field under the title, its text, and what the computer refused. */
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  /** "Show all" was tapped under Suggested: every suggestion shows until "Show fewer". */
  const [allSuggested, setAllSuggested] = useState(false);
  const folded = useSettingsStore((store) => store.settings.sessionLinksFoldedGroups);
  /**
   * Suggested's fold for this open of the sheet, over the saved one: `null` until the sheet has
   * opened on known links, then `true` when it opened on 2 or fewer linked links
   * (`suggestedOpensUnfolded`), `'saved'` to follow the saved fold, or the person's own fold or
   * unfold, until the sheet closes (gx-core CDXC:SessionLinks 2026-10-28 DECISION).
   */
  const [suggestedOpen, setSuggestedOpen] = useState<boolean | 'saved' | null>(null);
  const linkedCount = session.links?.items.length;
  useEffect(() => {
    if (!visible) {
      setSuggestedOpen(null);
      return;
    }
    if (linkedCount === undefined) return;
    setSuggestedOpen((open) => open ?? (suggestedOpensUnfolded(linkedCount) ? true : 'saved'));
  }, [visible, linkedCount]);
  const setSetting = useSettingsStore((store) => store.setSetting);
  const [status, setStatus] = useState<string | null>(null);
  const removalTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const styles = useStyles();
  const P = useTranscriptTheme();
  useEffect(
    () => () => {
      removalTimers.current.forEach(clearTimeout);
    },
    [],
  );
  // The long-press menu holds the session as it was when opened. Check the live flag too.
  const machineSessions = useInventoryStore((state) => state.inventoriesByMachineId[machine.id]?.summary?.sessions);
  const linksHidden = visible
    ? (machineSessions?.find((entry) => entry.sessionId === session.sessionId && entry.projectId === session.projectId)
        ?.linksHidden ?? session.linksHidden)
    : session.linksHidden;
  // Opening the sheet reads the session's links now rather than on their usual schedule
  // (server/src/server/session_links_sync.rs `want_session_links_now`).
  useEffect(() => {
    if (!visible) return;
    if (linksHidden) return;
    void runSessionCommand(machine, refreshSessionLinksCommand(session.sessionId, session.projectId), {
      onError: () => {},
    });
  }, [visible, machine, session.sessionId, session.projectId, linksHidden]);
  useEffect(() => {
    if (visible && linksHidden) onClose();
  }, [visible, linksHidden, onClose]);
  const merged = coordinatorMergedWorktrees(session, machineSessions ?? []);
  const hasMerged = merged.items.length > 0 || merged.autoCleaned > 0;
  const emptyLinks: GhostexSessionLinks = { items: [], suggested: [], removed: [] };
  const published = session.links ?? (hasMerged ? emptyLinks : undefined);
  // Links come from the session list, not the masked chat document: their labels and titles are masked in Broadcast mode.
  const masked = useWasmMaskedTexts(
    [...(published?.items ?? []), ...(published?.suggested ?? []), ...(published?.removed ?? [])].flatMap((link) => [
      sessionLinkSummary(link),
      link.label,
    ]),
  );
  // The heading's Clean up and Keep answer for every worktree, so one more is another question. Folded, a worktree's
  // own two are out of sight.
  const worktrees = merged.items.map((item) => `${item.projectId}:${item.sessionId}:${item.branch}`);
  const allGuard = useAnswerGuard('worktrees', worktrees, visible);
  const rowGuard = useAnswerGuard('worktrees', worktrees, visible && !folded.includes('mergedWorktrees'));
  if (linksHidden || published === undefined) return null;
  const links = sessionLinksWithoutRemoved(published, removing);

  const open = (url: string) => {
    if (openTarget !== 'external') onClose();
    openSessionLink(url, openTarget, openInApp, setStatus);
  };
  const copy = (url: string) => copySessionLink(url, setStatus);
  /** A × or Remove tap: the first asks, the second removes the link and then runs `then`. */
  const remove = (key: string, then?: () => void) => {
    confirm.press(key, () => {
      then?.();
      setRemoving((current) => (current.includes(key) ? current : [...current, key]));
      removalTimers.current.push(
        setTimeout(
          () => setRemoving((current) => current.filter((pending) => pending !== key)),
          REMOVAL_PENDING_FOR_MS,
        ),
      );
      void runSessionCommand(machine, removeSessionLinkCommand(session.sessionId, session.projectId, key), {
        onError: (message: string) => setStatus(message),
      });
    });
  };
  /**
   * A section header's × (Open, Loading, Merged / Closed, Suggested): tap it, and tap it again
   * within four seconds to remove every link in that section (including suggestions hidden under
   * "Show all"); they go under Removed like one row's ×, and each keeps its own Restore.
   *
   * CDXC:SessionLinks 2026-11-09 DECISION:
   * User, of the desktop Links list's "Suggested 2" header: "add x button that appears here so
   * that i can click twice to remove all the suggested ones". The phone has no hover, so its × is
   * always on the header, and turns red once armed like a row's. The removals go one after the
   * other (`removeSessionLink` per link), because the computer reads and writes a session's links
   * whole for each.
   *
   * CDXC:SessionLinks 2026-12-01 DECISION:
   * User (Q5621 "no-x", Q5622 "ship", phone too): add the same always-shown two-tap × to Open,
   * Loading and Merged / Closed; Pinned and Removed stay without one.
   */
  const removeAllInSection = (id: string, keys: string[]) => {
    if (keys.length === 0) return;
    const headerKey = sectionHeaderKey(id);
    confirm.press(headerKey, () => {
      setRemoving((current) => [...current, ...keys.filter((key) => !current.includes(key))]);
      removalTimers.current.push(
        setTimeout(
          () => setRemoving((current) => current.filter((pending) => !keys.includes(pending))),
          REMOVAL_PENDING_FOR_MS,
        ),
      );
      void (async () => {
        for (const key of keys) {
          const result = await runSessionCommand(
            machine,
            removeSessionLinkCommand(session.sessionId, session.projectId, key),
            { onError: (message: string) => setStatus(message) },
          );
          if (result === null) break;
        }
      })();
    });
  };
  /** Watch this PR or Stop watching (`ghostex link watch|unwatch`, Q5405). */
  const watch = (link: GhostexSessionLink) => {
    const watched = !link.watched;
    void runSessionCommand(machine, watchSessionLinkCommand(session.sessionId, session.projectId, link.key, watched), {
      onError: (message: string) => setStatus(message),
    }).then((result) => {
      if (result === null) return;
      setStatus(
        watched ? `Watching ${link.label}: its changes will message the agent` : `Stopped watching ${link.label}`,
      );
    });
  };
  /**
   * Merge, Ready for review or Close PR with the computer's gh (`ghostex link merge|ready|close`,
   * Q5404). Merge and Close ask "Are you sure?" in place first; Ready does not, as on the desktop.
   */
  const pullRequestAction = (link: GhostexSessionLink, action: 'merge' | 'ready' | 'close') => {
    const key = `${action}:${link.key}`;
    if (busy !== null) return;
    if (action === 'ready') {
      confirm.disarm();
      runPullRequestAction(link, action, key);
    } else confirm.press(key, () => runPullRequestAction(link, action, key));
  };
  const runPullRequestAction = (link: GhostexSessionLink, action: 'merge' | 'ready' | 'close', key: string) => {
    setHeld(null);
    setBusy(key);
    setStatus(action === 'merge' ? `Merging ${link.label}…` : action === 'ready' ? `Marking ${link.label} ready…` : `Closing ${link.label}…`);
    void runSessionCommand(
      machine,
      sessionPullRequestActionCommand(session.sessionId, session.projectId, link.key, action),
      { onError: (message: string) => setStatus(message), timeoutMs: PULL_REQUEST_COMMAND_TIMEOUT_MS },
    )
      .then((result) => {
        if (result === null) return;
        const message = result.json?.message;
        setStatus(`${link.label}: ${typeof message === 'string' && message.length > 0 ? message : 'Done.'}`);
      })
      .finally(() => setBusy(null));
  };
  /**
   * Fix or Resolve (Q5403): the computer writes the task (the failing checks and the end of their
   * logs, or the files that conflict), and it goes in the chat box for the person to send.
   */
  const pullRequestTask = (link: GhostexSessionLink, kind: 'fix' | 'resolve') => {
    if (busy !== null) return;
    setBusy(`${kind}:${link.key}`);
    setStatus(kind === 'fix' ? `Reading the failing checks of ${link.label}…` : `Finding what conflicts in ${link.label}…`);
    void runSessionCommand(
      machine,
      sessionPullRequestTaskCommand(session.sessionId, session.projectId, link.key, kind),
      { onError: (message: string) => setStatus(message), timeoutMs: PULL_REQUEST_COMMAND_TIMEOUT_MS },
    )
      .then((result) => {
        if (result === null) return;
        const text = result.json?.text;
        if (typeof text !== 'string' || text.trim().length === 0) {
          setStatus('The computer did not write a task; try again.');
          return;
        }
        stageComposerInsert(machine.id, session.projectId, session.sessionId, text);
        setStatus(null);
        onClose();
        onTaskStaged?.();
      })
      .finally(() => setBusy(null));
  };
  const restore = (key: string) => {
    setRemoving((current) => current.filter((pending) => pending !== key));
    void runSessionCommand(machine, restoreSessionLinkCommand(session.sessionId, session.projectId, key), {
      onError: (message: string) => setStatus(message),
    });
  };
  const add = (url: string) => {
    void runSessionCommand(machine, addSessionLinkCommand(session.sessionId, session.projectId, url), {
      onError: (message: string) => setStatus(message),
    });
  };
  /**
   * Links what the field holds (`ghostex link add`): SPX-123, #123, owner/repo#123 or a URL. The
   * field closes once it is linked and shows what the computer refused otherwise.
   *
   * CDXC:SessionLinks 2026-10-27 DECISION:
   * User: "also i need a button to add 1 manually (just write SPX-123 or #123 or paste a link to
   * link it)". Add in the sheet's title row opens the field, as the desktop list's + opens its
   * "Add a link" dialog (apps/desktop/src/app/window/add_session_link_modal.rs).
   */
  const submitAdd = async () => {
    const text = addText.trim();
    if (text.length === 0 || addBusy) return;
    setAddBusy(true);
    setAddError(null);
    const result = await runSessionCommand(machine, addSessionLinkCommand(session.sessionId, session.projectId, text), {
      onError: (message: string) => setAddError(message),
    });
    setAddBusy(false);
    if (result !== null) {
      setAdding(false);
      setAddText('');
    }
  };
  const toggleAdd = () => {
    setAdding((open) => !open);
    setAddError(null);
  };
  /**
   * A suggestion's ×: tap it, and tap it again while it is red to dismiss it for good (it goes
   * under Removed).
   *
   * CDXC:SessionLinks 2026-10-27 DECISION:
   * User: "i should be able to press x on suggested ones to remove them also please" (gxserver's
   * `dismiss_suggestion` in server/src/session_links/store.rs).
   *
   * CDXC:SessionLinks 2026-11-04 DECISION:
   * User: "when i click on the x button for links please don't show 'Remove?' instead make the x
   * button turn redish to indicate i need to click again to confirm pls". The armed × keeps its size
   * and place and turns red on the soft red fill, as on the desktop (links_list.rs
   * `render_remove_button`).
   */
  const dismissButton = (key: string, label: string) => {
    const isArmed = confirm.isArmed(key);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isArmed ? 'Tap again to remove the link' : `Remove ${label}`}
        hitSlop={ROW_BUTTON_HIT_SLOP}
        onPress={() => remove(key)}
        style={({ pressed }) => [
          styles.remove,
          isArmed ? { backgroundColor: P.destructiveFill } : pressed && { backgroundColor: P.neutralFillPressed },
        ]}
      >
        <Glyph name="x" size={14} color={isArmed ? P.error : P.muted} />
      </Pressable>
    );
  };
  const answerCleanupThreads = (answer: WorkCleanupThreadsAnswer) => {
    if (answer === 'cleanUp') setStatus(SessionCopy.cleaningUp);
    void runSessionCommand(
      machine,
      answerWorkCleanupThreadsCommand(session.sessionId, session.projectId, answer),
      { onError: (message: string) => setStatus(message) },
    );
  };
  const answerCleanupWorktree = (item: CoordinatorMergedWorktree, answer: 'cleanUp' | 'keep') => {
    if (answer === 'cleanUp') setStatus(SessionCopy.cleaningUp);
    void runSessionCommand(machine, answerWorkCleanupCommand(item.sessionId, item.projectId, answer), {
      onError: (message: string) => setStatus(message),
    });
  };
  // What Open and Pinned list as not finished, as on the desktop (CDXC:SessionLinks 2026-11-08 in
  // apps/desktop/src/app/native_sidebar/links_list.rs): one still loading waits under Loading.
  const openCount = links.items.filter((link) => !link.finished && !link.loading).length;
  const failingCount = links.items.filter((link) => link.checks === 'failing').length;
  const mergedCount = merged.items.length;
  const summary = [
    `${openCount} open`,
    failingCount > 0 ? plural(failingCount, 'failing check', 'failing checks') : '',
    mergedCount > 0 ? `${mergedCount} merged` : '',
  ]
    .filter((part) => part.length > 0)
    .join(' · ');

  const isFolded = (id: string) => {
    if (id !== 'suggested') return folded.includes(id);
    const open = suggestedOpen ?? (suggestedOpensUnfolded(published.items.length) ? true : 'saved');
    return open === 'saved' ? folded.includes(id) : !open;
  };
  const toggleSection = (id: string) => {
    const fold = !isFolded(id);
    if (id === 'suggested') setSuggestedOpen(!fold);
    setSetting('sessionLinksFoldedGroups', fold ? [...folded, id] : folded.filter((section) => section !== id));
  };
  const sectionHeader = (id: string, title: string, count: number, action?: ReactElement) => {
    const open = !isFolded(id);
    const header = (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title} ${count}`}
        accessibilityState={{ expanded: open }}
        hitSlop={4}
        onPress={() => toggleSection(id)}
        style={action === undefined ? styles.sectionHeader : styles.sectionHeaderTitle}
      >
        <Glyph name={open ? 'chevron-down' : 'chevron-right'} size={13} color={P.muted} />
        <Text style={styles.section}>
          {title} {count}
        </Text>
      </Pressable>
    );
    if (action === undefined) return header;
    return (
      <View style={styles.sectionHeader}>
        {header}
        {action}
      </View>
    );
  };

  /** Every entry's two lines (a linked link, a suggestion, a removed link) with its own action on the right. */
  const entryRow = (link: GhostexSessionLink, action: ReactElement | null, holdMenu = false) => {
    const look = sessionLinkLook(link);
    /*
     * CDXC:SessionLinks 2026-10-24 DECISION:
     * User: "no need for the word merged and closed i should be able to hover their icon to get that
     * word instead in tooltip". No state word on the row: the icon's colour says it, and the row's
     * accessibility label (`sessionLinkSummary`) still names it; the phone has no hover.
     */
    const detail = sessionLinkDetailLine(link);
    // Issue #1736: whether Watch checks it and when the agent last heard, why checking fails, or
    // which other session watches it (gx-core `SessionLink::watch_line`).
    const watchLine = sessionLinkWatchLine(link, Date.now());
    const offers = sessionLinkPullRequestOffers(link);
    const row = (
      <Pressable
        key={link.key}
        accessibilityRole="link"
        accessibilityLabel={masked(sessionLinkSummary(link))}
        accessibilityHint={
          holdMenu
            ? offers.actions
              ? 'Touch and hold for Copy link, Pin, Watch, Merge, Close and Remove'
              : 'Touch and hold for Copy link, Pin and Remove'
            : undefined
        }
        onPress={() => open(link.url)}
        onLongPress={() => {
          if (!holdMenu) {
            copy(link.url);
            return;
          }
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          setHeld((current) => (current === link.key ? null : link.key));
        }}
        style={({ pressed }) => [
          styles.row,
          link.finished && styles.finished,
          pressed && { backgroundColor: P.pressedFill },
        ]}
      >
        <View style={styles.rowGlyph}>
          <ChipGlyph glyph={look.glyph} color={look.color} size={15} />
        </View>
        <View style={styles.rowText}>
          <View style={styles.rowLine}>
            <Text style={styles.rowLabel}>
              <Masked text={link.label} />
            </Text>
            {link.watched ? (
              <View accessible accessibilityLabel="Watched">
                <Glyph name="eye" size={13} color={P.muted} />
              </View>
            ) : null}
            <Text
              style={[styles.rowTitle, link.loading && link.title.length === 0 && { color: P.muted }]}
              numberOfLines={1}
            >
              {link.loading && link.title.length === 0 ? 'Loading…' : <Masked text={link.title} />}
            </Text>
          </View>
          {detail.length > 0 ? (
            <Text
              style={[styles.rowDetail, sessionLinkDetailIsBad(link) && { color: SidebarPalette.WORK_CLOSED }]}
              numberOfLines={1}
            >
              <Masked text={detail} />
            </Text>
          ) : null}
          {watchLine !== null ? (
            <Text
              style={[styles.rowWatch, watchLine.bad && { color: SidebarPalette.WORK_CLOSED }]}
              numberOfLines={watchLine.bad ? 2 : 1}
            >
              {watchLine.text}
            </Text>
          ) : null}
        </View>
        {action}
      </Pressable>
    );
    if (held !== link.key) return row;
    const isArmed = confirm.isArmed(link.key);
    return (
      <View key={link.key}>
        {row}
        {/*
         * CDXC:SessionLinks 2026-10-24 DECISION:
         * User: "when i hover over the title of a link in the floating thingy pls make it show the full title of that link (issue/pr/etc)", "also please make the tooltip look like this one which we have in the sidebar". The phone has no hover, so the card the desktop shows over a link opens at the top of its long-press menu: the full title in bold, wrapping, then a pull request's branch muted (`sessionLinkCardLines`).
         */}
        <View style={styles.heldCard}>
          {sessionLinkCardLines(link).map((line, index) => (
            <Text key={line} style={index === 0 ? styles.heldCardTitle : styles.heldCardLine}>
              {line}
            </Text>
          ))}
        </View>
        <View style={styles.heldMenu}>
          {menuButton('Copy link', () => {
            setHeld(null);
            copy(link.url);
          })}
          {menuButton(link.pinned ? 'Unpin' : 'Pin', () => {
            setHeld(null);
            pin(link);
          })}
          {offers.actions
            ? menuButton(link.watched ? 'Stop watching' : 'Watch this PR', () => {
                setHeld(null);
                watch(link);
              })
            : null}
          {offers.actions
            ? offers.draft
              ? menuButton('Ready for review', () => pullRequestAction(link, 'ready'))
              : menuButton(
                  confirm.label(`merge:${link.key}`, 'Merge'),
                  () => pullRequestAction(link, 'merge'),
                )
            : null}
          {offers.actions
            ? menuButton(
                confirm.label(`close:${link.key}`, 'Close PR'),
                () => pullRequestAction(link, 'close'),
                confirm.isArmed(`close:${link.key}`),
              )
            : null}
          {/* User: "please don't show x to remove link that's pinned": unpin it first. */}
          {link.pinned
            ? null
            : menuButton(
                confirm.label(link.key, 'Remove'),
                () => remove(link.key, () => setHeld(null)),
                isArmed,
              )}
        </View>
      </View>
    );
  };
  /** One action of a held entry's menu. */
  const menuButton = (label: string, onPress: () => void, destructive = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={
        label === 'Remove?'
          ? 'Tap again to remove the link'
          : label === 'Merge?'
            ? 'Tap again to merge the PR'
            : label === 'Close PR?'
              ? 'Tap again to close the PR'
              : label
      }
      onPress={onPress}
      style={({ pressed }) => [
        styles.linkButton,
        {
          backgroundColor: destructive ? P.destructiveFill : pressed ? P.neutralFillPressed : P.neutralFill,
        },
      ]}
    >
      <Text style={[styles.linkButtonText, destructive && { color: P.error }]}>{label}</Text>
    </Pressable>
  );
  /**
   * A suggestion's Link or a removed link's Restore: a small icon button where a linked entry's ×
   * sits.
   *
   * CDXC:SessionLinks 2026-10-24 DECISION:
   * User: "for suggested i want the row to look just like the regular rows we have there".
   * Suggested and Removed rows are drawn like linked ones; only their action differs, an icon
   * button (link, arrow-back) instead of a bordered text button.
   */
  const iconButton = (glyph: 'link' | 'restore', accessibilityLabel: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={ROW_BUTTON_HIT_SLOP}
      onPress={onPress}
      style={({ pressed }) => [styles.remove, pressed && { backgroundColor: P.neutralFillPressed }]}
    >
      <ChipGlyph glyph={glyph} color={P.muted} size={16} />
    </Pressable>
  );

  const pin = (link: GhostexSessionLink) =>
    void runSessionCommand(
      machine,
      pinSessionLinkCommand(session.sessionId, session.projectId, link.key, !link.pinned),
      {
        onError: (message: string) => setStatus(message),
      },
    );
  /** One of a PR row's buttons (Fix, Resolve, Merge); `busy` dims it while its command runs. */
  const rowTextButton = (label: string, accessibilityLabel: string, onPress: () => void, pressing: boolean, armedNow = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: pressing }}
      disabled={busy !== null}
      hitSlop={ROW_BUTTON_HIT_SLOP}
      onPress={onPress}
      style={({ pressed }) => [
        styles.rowTextButton,
        { backgroundColor: armedNow ? P.destructiveFill : pressed ? P.neutralFillPressed : P.neutralFill },
        busy !== null && !pressing && { opacity: 0.5 },
      ]}
    >
      <Text style={[styles.rowTextButtonText, armedNow && { color: P.error }]}>{pressing ? `${label}…` : label}</Text>
    </Pressable>
  );
  /**
   * A linked entry's own buttons: an open PR's Fix, Resolve and Merge (Q5910, Q5911), then a pinned
   * entry's filled pin; everything else is in the long-press menu.
   */
  const linkedActions = (link: GhostexSessionLink) => {
    const offers = sessionLinkPullRequestOffers(link);
    const mergeArmed = confirm.isArmed(`merge:${link.key}`);
    const buttons = [
      offers.fix
        ? rowTextButton('Fix', `Fix the failing checks of ${masked(link.label)}`, () => pullRequestTask(link, 'fix'), busy === `fix:${link.key}`)
        : null,
      offers.resolve
        ? rowTextButton(
            'Resolve',
            `Resolve the conflicts of ${masked(link.label)}`,
            () => pullRequestTask(link, 'resolve'),
            busy === `resolve:${link.key}`,
          )
        : null,
      offers.merge
        ? rowTextButton(
            confirm.label(`merge:${link.key}`, 'Merge'),
            confirm.label(`merge:${link.key}`, `Merge ${masked(link.label)}`),
            () => pullRequestAction(link, 'merge'),
            busy === `merge:${link.key}`,
            mergeArmed,
          )
        : null,
    ].filter((button): button is ReactElement => button !== null);
    const pinned = link.pinned ? (
      <View key="pinned" style={styles.remove} accessible accessibilityLabel="Pinned">
        <ChipGlyph glyph="pinFilled" color={P.muted} size={14} />
      </View>
    ) : null;
    if (buttons.length === 0) return pinned;
    return (
      <View style={styles.rowActions}>
        {buttons}
        {pinned}
      </View>
    );
  };
  /**
   * Pinned leads, then Open and Merged / Closed hold the rest.
   *
   * CDXC:SessionLinks 2026-10-24 DECISION:
   * User: "for the linked issues/prs/linear i want to be able to pin a few so they appear on top
   * under "pinned" and they always appear in the sidebar". The long-press menu's Pin or Unpin
   * (`ghostex link pin|unpin`) pins an entry, and a Pinned group leads the sheet, as on the desktop.
   */
  const inGroup = (link: GhostexSessionLink, id: string) =>
    id === 'pinned'
      ? link.pinned
      : id === 'loading'
        ? !link.pinned && link.loading
        : id === 'open'
          ? !link.pinned && !link.loading && !link.finished
          : !link.pinned && !link.loading && link.finished;
  const sectionRemoveAllButton = (id: string, title: string, keys: string[]) => {
    const headerKey = sectionHeaderKey(id);
    const isArmed = confirm.isArmed(headerKey);
    const target = id === 'suggested' ? 'suggestions' : `${title.toLowerCase()} links`;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isArmed ? `Tap again to remove all ${target}` : `Remove all ${target}`}
        hitSlop={ROW_BUTTON_HIT_SLOP}
        onPress={() => removeAllInSection(id, keys)}
        style={({ pressed }) => [
          styles.remove,
          isArmed ? { backgroundColor: P.destructiveFill } : pressed && { backgroundColor: P.neutralFillPressed },
        ]}
      >
        <Glyph name="x" size={14} color={isArmed ? P.error : P.muted} />
      </Pressable>
    );
  };
  const section = (id: string, title: string) => {
    const items = links.items.filter((link) => inGroup(link, id));
    if (items.length === 0) return null;
    const action = CLEARABLE_SECTIONS.has(id)
      ? sectionRemoveAllButton(
          id,
          title,
          items.map((link) => link.key),
        )
      : undefined;
    return (
      <View key={id}>
        {sectionHeader(id, title, items.length, action)}
        {(isFolded(id) ? [] : items).map((link) => entryRow(link, linkedActions(link), true))}
      </View>
    );
  };
  const removed = links.removed;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`Links · ${summary}`}
      accessory={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={adding ? 'Close the add field' : 'Add a link'}
          accessibilityState={{ expanded: adding }}
          hitSlop={8}
          onPress={toggleAdd}
          style={({ pressed }) => [styles.addButton, pressed && { backgroundColor: P.neutralFillPressed }]}
        >
          <Glyph name={adding ? 'x' : 'link'} size={14} color={P.muted} />
          <Text style={styles.section}>{adding ? 'Cancel' : 'Add'}</Text>
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
        {adding ? (
          <View style={styles.addField}>
            <TextInput
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              editable={!addBusy}
              placeholder="SPX-123, #123, owner/repo#123 or a link"
              placeholderTextColor={P.muted}
              returnKeyType="go"
              value={addText}
              onChangeText={(text) => {
                setAddText(text);
                setAddError(null);
              }}
              onSubmitEditing={() => void submitAdd()}
              style={styles.addInput}
            />
            {addBusy ? <Text style={styles.status}>Linking…</Text> : null}
            {addError !== null ? (
              <Text style={[styles.status, { color: P.error }]}>
                <Masked text={addError} />
              </Text>
            ) : null}
          </View>
        ) : null}
        {section('pinned', 'Pinned')}
        {section('open', 'Open')}
        {section('loading', 'Loading')}
        {hasMerged ? (
          <View>
            {sectionHeader(
              'mergedWorktrees',
              'Merged worktrees',
              mergedCount,
              mergedCount > 0 ? (
                <View style={styles.sectionActions}>
                  <Pressable
                    {...ANSWER_TOUCH}
                    key="cleanUp"
                    accessibilityRole="button"
                    accessibilityLabel="Clean up"
                    accessibilityHint={SessionCopy.cleanUpAllHint(mergedCount)}
                    hitSlop={4}
                    onPress={allGuard.press(() => answerCleanupThreads('cleanUp'))}
                    style={({ pressed }) => [
                      styles.mergedActionButton,
                      pressed && { backgroundColor: P.neutralFillPressed },
                    ]}
                  >
                    <Text style={styles.mergedActionText}>Clean up</Text>
                  </Pressable>
                  <Pressable
                    {...ANSWER_TOUCH}
                    key="keep"
                    accessibilityRole="button"
                    accessibilityLabel="Keep"
                    accessibilityHint={SessionCopy.keepWorktreesHint}
                    hitSlop={4}
                    onPress={allGuard.press(() => answerCleanupThreads('keep'))}
                    style={({ pressed }) => [
                      styles.mergedGhostButton,
                      pressed && { backgroundColor: P.neutralFillPressed },
                    ]}
                  >
                    <Text style={styles.mergedGhostText}>Keep</Text>
                  </Pressable>
                </View>
              ) : undefined,
            )}
            {!isFolded('mergedWorktrees')
              ? merged.items.map((item) => (
                  <View key={`${item.projectId}:${item.sessionId}`} style={styles.row}>
                    <View style={styles.rowGlyph}>
                      <ChipGlyph glyph="merged" color={P.muted} size={15} />
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.rowLabel} numberOfLines={1}>
                        <Masked text={item.branch} />
                      </Text>
                      <Text style={styles.rowDetail} numberOfLines={1}>
                        <Masked text={mergedWorktreeDetailLine(item)} />
                      </Text>
                    </View>
                    <View style={styles.rowActions}>
                      <Pressable
                        {...ANSWER_TOUCH}
                        key="cleanUp"
                        accessibilityRole="button"
                        accessibilityLabel={`Clean up ${item.branch}`}
                        hitSlop={ROW_BUTTON_HIT_SLOP}
                        onPress={rowGuard.press(() => answerCleanupWorktree(item, 'cleanUp'))}
                        style={({ pressed }) => [
                          styles.worktreeIconButton,
                          pressed && { backgroundColor: P.neutralFillPressed },
                        ]}
                      >
                        <ChipGlyph glyph="cleanUp" color={P.foreground} size={13} />
                      </Pressable>
                      <Pressable
                        {...ANSWER_TOUCH}
                        key="keep"
                        accessibilityRole="button"
                        accessibilityLabel={`Keep ${item.branch}`}
                        hitSlop={ROW_BUTTON_HIT_SLOP}
                        onPress={rowGuard.press(() => answerCleanupWorktree(item, 'keep'))}
                        style={({ pressed }) => [
                          styles.worktreeIconButton,
                          pressed && { backgroundColor: P.neutralFillPressed },
                        ]}
                      >
                        <Glyph name="x" size={13} color={P.muted} />
                      </Pressable>
                    </View>
                  </View>
                ))
              : null}
            {!isFolded('mergedWorktrees') && merged.autoCleaned > 0 ? (
              <View style={styles.autoCleanedRow}>
                <Text style={styles.rowDetail} numberOfLines={1}>
                  {SessionCopy.cleanedUpWorktrees(merged.autoCleaned)}
                </Text>
                <View style={styles.sectionActions}>
                  {merged.autoCleanedUndo > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={SessionCopy.undoCleanup}
                      accessibilityHint={SessionCopy.undoCleanupHint}
                      hitSlop={4}
                      onPress={() => answerCleanupThreads('undo')}
                      style={({ pressed }) => [
                        styles.mergedActionButton,
                        pressed && { backgroundColor: P.neutralFillPressed },
                      ]}
                    >
                      <Text style={styles.mergedActionText}>{SessionCopy.undoCleanup}</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={SessionCopy.dismissCleanupHint}
                    hitSlop={ROW_BUTTON_HIT_SLOP}
                    onPress={() => answerCleanupThreads('dismiss')}
                    style={({ pressed }) => [styles.remove, pressed && { backgroundColor: P.neutralFillPressed }]}
                  >
                    <Glyph name="x" size={14} color={P.muted} />
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}
        {section('finished', 'Merged / Closed')}
        {links.suggested.length > 0 ? (
          <View>
            {sectionHeader(
              'suggested',
              'Suggested',
              links.suggested.length,
              sectionRemoveAllButton(
                'suggested',
                'Suggested',
                links.suggested.map((suggestion) => suggestion.key),
              ),
            )}
            {(isFolded('suggested') ? [] : suggestionsShown(links.suggested, allSuggested)).map((suggestion) =>
              entryRow(
                suggestion,
                <View style={styles.rowActions}>
                  {/* A Linear ticket not read yet has no URL; its ID links it as well. */}
                  {iconButton('link', `Link ${suggestion.label}`, () =>
                    add(suggestion.url.length > 0 ? suggestion.url : suggestion.label),
                  )}
                  {dismissButton(suggestion.key, suggestion.label)}
                </View>,
              ),
            )}
            {!isFolded('suggested') && links.suggested.length > SUGGESTED_SHOWN_FIRST ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: allSuggested }}
                hitSlop={4}
                onPress={() => setAllSuggested((all) => !all)}
                style={styles.showAll}
              >
                <Text style={styles.section}>
                  {allSuggested ? 'Show fewer' : `Show all ${links.suggested.length}`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {removed.length > 0 ? (
          <View>
            {sectionHeader('removed', 'Removed', removed.length)}
            {(isFolded('removed') ? [] : removed).map((link) =>
              entryRow(
                link,
                iconButton('restore', `Restore ${masked(link.label)}`, () => restore(link.key)),
              ),
            )}
          </View>
        ) : null}
        {status !== null ? (
          <Text style={styles.status}>
            <Masked text={status} />
          </Text>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const useStyles = themedStyles((P) => ({
  heldCard: {
    marginHorizontal: 6,
    marginBottom: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.menuBorder,
    backgroundColor: P.neutralFill,
  },
  heldCardTitle: { color: P.foreground, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  heldCardLine: { color: P.muted, fontSize: 12.5, lineHeight: 17 },
  heldMenu: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 6, paddingBottom: 8 },
  sheetBody: { paddingHorizontal: 12, paddingBottom: 8 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, marginBottom: 4 },
  // The title of a header that carries a button (Suggested's ×): fills the row so the button sits at its right end.
  sectionHeaderTitle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Suggested's "Show all N" / "Show fewer": the section header's words, under the rows.
  showAll: { paddingVertical: 6, paddingHorizontal: 6 },
  // A tight line without Android's font padding, so the chevron centres on the letters rather than
  // on a box whose padding sits above them.
  section: { color: P.muted, fontSize: 12, lineHeight: 16, includeFontPadding: false, textAlignVertical: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 8,
  },
  finished: { opacity: 0.62 },
  rowGlyph: { paddingTop: 2 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowLabel: { color: P.foreground, fontSize: 14 },
  rowTitle: { color: P.foreground, fontSize: 14, flex: 1, minWidth: 0, opacity: 0.86 },
  rowDetail: { color: P.muted, fontSize: 12.5 },
  rowWatch: { color: P.muted, fontSize: 12, opacity: 0.85 },
  // As tall as a row's text line (14px text), so a row with a button is as tall as one without;
  // ROW_BUTTON_HIT_SLOP keeps the touch area.
  remove: {
    minWidth: 28,
    height: ROW_BUTTON_HEIGHT,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  linkButton: { paddingHorizontal: 12, height: 28, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  // A PR row's Fix, Resolve and Merge: as tall as the row's first text line, like its other buttons.
  rowTextButton: {
    paddingHorizontal: 8,
    height: ROW_BUTTON_HEIGHT,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextButtonText: { color: P.foreground, fontSize: 12, fontWeight: '500' },
  linkButtonText: { color: P.foreground, fontSize: 13 },
  status: { color: P.muted, fontSize: 12.5, marginTop: 10 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sectionActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mergedActionButton: {
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: P.menuBorder,
    backgroundColor: P.neutralFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mergedActionText: { color: P.foreground, fontSize: 12, fontWeight: '500' },
  mergedGhostButton: {
    paddingHorizontal: 6,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mergedGhostText: { color: P.muted, fontSize: 12, fontWeight: '500' },
  worktreeIconButton: {
    width: 26,
    height: 24,
    borderRadius: 6,
    backgroundColor: P.neutralFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoCleanedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  addButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 28, borderRadius: 7 },
  addField: { marginTop: 6, marginBottom: 4 },
  addInput: {
    height: 38,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.menuBorder,
    backgroundColor: P.neutralFill,
    color: P.foreground,
    fontSize: 14,
  },
}));
