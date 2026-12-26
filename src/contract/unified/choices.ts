/**
 * Where a new session starts: the projects the agent menu and the new chat's tray offer, the
 * machine each starts on, the project New session aims at, and the filter after it starts.
 *
 * A port of packages/gx-core/src/unified_sidebar/choices.rs, held to it by `unifiedFixture.json`.
 * The user's decisions behind these rules (Q1163 to Q1187) are recorded there.
 */

import {
  LOCAL_MACHINE_KEY,
  repoDisambiguator,
  spacesKeep,
  type UnifiedFilter,
  type UnifiedProjectInput,
  type UnifiedRow,
} from './build';
import { mergedRepoIdentities, repoIdentity } from './repo';
import { RECENT_REPOS_MAX } from './saved';

export type UnifiedChoiceMachineInput = {
  machine: string;
  label: string;
  /** A session can start there now; one that isn't keeps its chip, dimmed. */
  connected: boolean;
  projects: (Pick<
    UnifiedProjectInput,
    'projectId' | 'title' | 'path' | 'gitRemoteOriginUrl' | 'worktreeParentPath' | 'worktreeBranch'
  > & {
    /** The project has an open session on this machine. */
    hasSessions?: boolean;
    /** When a session of the project on this machine last came back to the user, the newest. */
    lastActivityMs?: number | null;
  })[];
};

export type UnifiedChoiceMachine = {
  machineId: string;
  label: string;
  connected: boolean;
  projectId: string;
  /** The repository's other checkouts on this machine, its worktrees, A to Z (`projectPickerEntries`). */
  worktrees?: UnifiedChoiceWorktree[];
};

/** A worktree of a repository on one machine, listed under the repository's row (gx-core `UnifiedChoiceWorktree`). */
export type UnifiedChoiceWorktree = {
  /** Its own project, or "" for a worktree only the chat's worktree list knows (`key`). */
  projectId: string;
  label: string;
  /** Real unmasked name used for deduplicating against sidebar entries while Broadcast mode masks `label`; never drawn. */
  matchLabel?: string;
  branch: string | null;
  /** The computer's key for a worktree that is no project yet (`draftWorktree`'s `worktreeKey`). */
  key: string | null;
};

export type UnifiedProjectChoice = {
  repoKey: string;
  label: string;
  machines: UnifiedChoiceMachine[];
  /** Which machine the row starts on (`defaultMachine`). */
  selected: number;
  /** One of its machines has an open session; the list says "No sessions" otherwise. */
  hasSessions: boolean;
  /** Listed first under Recent (`recentOrder`). */
  recent: boolean;
  /** What tells it from another row with the same name: `owner/repo`, or "no remote". */
  detail: string | null;
};

/** Where a new session starts: a project of a repository on one machine. */
export type UnifiedNewSessionTarget = { repoKey: string; machineId: string; projectId: string };

/** The project you have open, on its machine, with its repository; it can be a worktree. */
export type ActiveProject = { repoKey: string; machineId: string; projectId: string };

function byCodePoint(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * The machine a project starts on: the last one used for it, else the one you are on, else this
 * computer, else its first connected machine, skipping a machine that isn't connected.
 */
export function defaultMachine(
  choice: Pick<UnifiedProjectChoice, 'repoKey' | 'machines'>,
  lastMachines: Readonly<Record<string, string>>,
  currentMachine: string,
  localMachine = 'local',
): number {
  const connectedChip = (machineId: string | undefined) =>
    choice.machines.findIndex((chip) => chip.machineId === machineId && chip.connected);
  for (const candidate of [lastMachines[choice.repoKey], currentMachine, localMachine]) {
    const chip = connectedChip(candidate);
    if (chip >= 0) return chip;
  }
  const first = choice.machines.findIndex((chip) => chip.connected);
  return first >= 0 ? first : 0;
}

/**
 * Recent, in order: repositories by their newest session activity, then the picker's own starts
 * that are still listed, up to `RECENT_REPOS_MAX` (gx-core `recent_order`).
 */
function recentOrder(
  listed: ReadonlyMap<string, unknown>,
  latest: ReadonlyMap<string, number>,
  recentRepos: readonly string[],
): string[] {
  const byActivity = [...latest.entries()].sort(
    ([leftRepo, leftAt], [rightRepo, rightAt]) => rightAt - leftAt || byCodePoint(leftRepo, rightRepo),
  );
  const order: string[] = [];
  for (const repo of [...byActivity.map(([repo]) => repo), ...recentRepos]) {
    if (order.length === RECENT_REPOS_MAX) break;
    if (listed.has(repo) && !order.includes(repo)) order.push(repo);
  }
  return order;
}

/**
 * One row per repository, its machines behind it: recent projects first, newest first (session
 * activity, then the picker's own starts), then the rest A to Z, projects with no open session
 * included. Each machine points at
 * its main checkout; a worktree stands in only when the machine has nothing else of the repository.
 */
export function unifiedProjectChoices(
  machines: readonly UnifiedChoiceMachineInput[],
  lastMachines: Readonly<Record<string, string>>,
  recentRepos: readonly string[],
  currentMachine: string,
  localMachine = 'local',
): UnifiedProjectChoice[] {
  const byRepo = new Map<string, UnifiedProjectChoice>();
  // Each repository's newest session activity across its machines.
  const latest = new Map<string, number>();
  // Every project's repository, merged across computers (gx-core `merge_repo_identities`).
  const identities = mergedRepoIdentities(
    machines.map((machine) =>
      machine.projects.map((project) =>
        repoIdentity(project.gitRemoteOriginUrl, project.path, project.worktreeParentPath, project.title),
      ),
    ),
  );
  for (const [machineIndex, machine] of machines.entries()) {
    const picks = new Map<string, { project: UnifiedChoiceMachineInput['projects'][number]; label: string }>();
    // Every worktree project of each repository here; the one the row points at is dropped.
    const worktrees = new Map<string, UnifiedChoiceMachineInput['projects'][number][]>();
    const withSessions = new Set<string>();
    const activity = new Map<string, number>();
    for (const [projectIndex, project] of machine.projects.entries()) {
      const repo = identities[machineIndex]![projectIndex]!;
      if (project.hasSessions === true) withSessions.add(repo.key);
      if (project.lastActivityMs !== undefined && project.lastActivityMs !== null) {
        activity.set(repo.key, Math.max(activity.get(repo.key) ?? project.lastActivityMs, project.lastActivityMs));
      }
      if (project.worktreeParentPath !== null) worktrees.set(repo.key, [...(worktrees.get(repo.key) ?? []), project]);
      const pick = picks.get(repo.key);
      if (pick === undefined || (pick.project.worktreeParentPath !== null && project.worktreeParentPath === null)) {
        picks.set(repo.key, { project, label: repo.label });
      }
    }
    for (const repoKey of [...picks.keys()].sort(byCodePoint)) {
      const { project, label } = picks.get(repoKey)!;
      const at = activity.get(repoKey);
      if (at !== undefined) latest.set(repoKey, Math.max(latest.get(repoKey) ?? at, at));
      let choice = byRepo.get(repoKey);
      if (choice === undefined) {
        choice = { repoKey, label, machines: [], selected: 0, hasSessions: false, recent: false, detail: null };
        byRepo.set(repoKey, choice);
      }
      choice.hasSessions ||= withSessions.has(repoKey);
      choice.machines.push({
        machineId: machine.machine,
        label: machine.label,
        connected: machine.connected,
        projectId: project.projectId,
        worktrees: sortedWorktrees(
          (worktrees.get(repoKey) ?? [])
            .filter((worktree) => worktree.projectId !== project.projectId)
            .map((worktree) => ({
              projectId: worktree.projectId,
              label: worktree.title,
              branch: (worktree.worktreeBranch ?? '').trim().length > 0 ? worktree.worktreeBranch! : null,
              key: null,
            })),
        ),
      });
    }
  }
  const recent = recentOrder(byRepo, latest, recentRepos);
  const choices = [...byRepo.values()];
  for (const choice of choices) {
    choice.selected = defaultMachine(choice, lastMachines, currentMachine, localMachine);
    choice.recent = recent.includes(choice.repoKey);
  }
  // Two different repositories with the same name say which is which, as the filter does.
  const names = choices.map((choice) => choice.label.toLowerCase());
  choices.forEach((choice, index) => {
    if (names.some((name, other) => other !== index && name === names[index])) {
      choice.detail = repoDisambiguator(choice.repoKey);
    }
  });
  const rank = (choice: UnifiedProjectChoice) => {
    const index = recent.indexOf(choice.repoKey);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  return choices.sort(
    (left, right) =>
      rank(left) - rank(right) ||
      byCodePoint(left.label.toLowerCase(), right.label.toLowerCase()) ||
      byCodePoint(left.repoKey, right.repoKey),
  );
}

/**
 * The rows whose name (or `owner/repo`), or one of whose machines' names, holds every typed word.
 * A word only a machine's name holds picks that machine on the row (a connected one first), so
 * "ghostex win" is Ghostex on Windows (gx-core `filter_project_choices`, Q1224).
 */
export function filterProjectChoices(choices: readonly UnifiedProjectChoice[], query: string): UnifiedProjectChoice[] {
  const words = query.toLowerCase().split(/\s+/u).filter((word) => word.length > 0);
  const kept: UnifiedProjectChoice[] = [];
  for (const choice of choices) {
    const name = `${choice.label.toLowerCase()}\n${(choice.detail ?? '').toLowerCase()}`;
    let picked: number | null = null;
    let matches = true;
    for (const word of words) {
      if (name.includes(word)) continue;
      const named = choice.machines
        .map((machine, index) => ({ machine, index }))
        .filter(({ machine }) => machine.label.toLowerCase().includes(word));
      const first = named.find(({ machine }) => machine.connected) ?? named[0];
      if (first === undefined) {
        matches = false;
        break;
      }
      picked ??= first.index;
    }
    if (!matches) continue;
    kept.push(picked === null ? choice : { ...choice, selected: picked });
  }
  return kept;
}

function sortedWorktrees(worktrees: UnifiedChoiceWorktree[]): UnifiedChoiceWorktree[] {
  return worktrees.sort(
    (left, right) =>
      byCodePoint(left.label.toLowerCase(), right.label.toLowerCase()) || byCodePoint(left.projectId, right.projectId),
  );
}

/** The project `projectId` on `machineId` is this repository there: its row's checkout or a worktree under it. */
export function choiceHolds(choice: UnifiedProjectChoice, machineId: string, projectId: string): boolean {
  return choice.machines.some(
    (machine) =>
      machine.machineId === machineId &&
      (machine.projectId === projectId || (machine.worktrees ?? []).some((worktree) => worktree.projectId === projectId)),
  );
}

/** One row of the project picker: a repository, or one of its worktrees under it (gx-core `ProjectPickerRow`). */
export type ProjectPickerEntry = { choice: UnifiedProjectChoice; worktree: UnifiedChoiceWorktree | null };

/**
 * The project picker's rows for what was typed: each repository `filterProjectChoices` keeps with the worktrees of the
 * machine it starts on under it, and a repository whose name does not match but some of whose worktrees do (by name or
 * branch, the repository's name counting too), with just those (gx-core `project_picker_rows`, CDXC:Worktrees
 * 2026-12-08: the picker lists each project's worktrees under it).
 */
export function projectPickerEntries(choices: readonly UnifiedProjectChoice[], query: string): ProjectPickerEntry[] {
  const words = query.toLowerCase().split(/\s+/u).filter((word) => word.length > 0);
  const named = new Map(filterProjectChoices(choices, query).map((choice) => [choice.repoKey, choice]));
  const entries: ProjectPickerEntry[] = [];
  for (const original of choices) {
    const choice = named.get(original.repoKey) ?? original;
    const worktrees = choice.machines[choice.selected]?.worktrees ?? [];
    const shown = named.has(original.repoKey)
      ? worktrees
      : worktrees.filter((worktree) => {
          const text = `${choice.label}\n${worktree.label}\n${worktree.branch ?? ''}`.toLowerCase();
          return words.every((word) => text.includes(word));
        });
    if (!named.has(original.repoKey) && shown.length === 0) continue;
    entries.push({ choice, worktree: null });
    for (const worktree of shown) entries.push({ choice, worktree });
  }
  return entries;
}

/**
 * Adds the chat's own worktree list under the repository of `projectId` on `machineId`: the computer's `draftWorktree`
 * `worktrees`, which also has the worktrees that are no project yet. One already listed under the same name keeps its
 * own project (gx-core `add_listed_worktrees`).
 */
export function addListedWorktrees(
  choices: readonly UnifiedProjectChoice[],
  machineId: string,
  projectId: string,
  listed: readonly UnifiedChoiceWorktree[],
): UnifiedProjectChoice[] {
  return choices.map((choice) => {
    if (!choiceHolds(choice, machineId, projectId)) return choice;
    return {
      ...choice,
      machines: choice.machines.map((machine) => {
        if (machine.machineId !== machineId) return machine;
        const known = machine.worktrees ?? [];
        const added = listed.filter(
          (worktree) => !known.some((entry) => (entry.matchLabel ?? entry.label) === (worktree.matchLabel ?? worktree.label)),
        );
        return { ...machine, worktrees: sortedWorktrees([...known, ...added]) };
      }),
    };
  });
}

/** The next connected machine in `forward`'s direction, stopping at the ends. */
export function moveProjectChoiceMachine(choice: UnifiedProjectChoice, forward: boolean): number {
  if (forward) {
    for (let index = choice.selected + 1; index < choice.machines.length; index += 1) {
      if (choice.machines[index]!.connected) return index;
    }
  } else {
    for (let index = choice.selected - 1; index >= 0; index -= 1) {
      if (choice.machines[index]!.connected) return index;
    }
  }
  return choice.selected;
}

/**
 * Where New session starts while no chat is open and the filter shows exactly one repository: the
 * computer the repository starts on, or one the filter picks. Null leaves it to the caller's own
 * start. Only a pick of the filter's Projects counts: computer and Space picks and the text search
 * name no project. A pick whose project is hidden, or whose computer is away, doesn't count.
 *
 * SEE-ALSO: packages/gx-core/src/unified_sidebar/choices.rs in the main repository
 * (`filtered_new_session_target`), which owns the rule and the user's decision (CDXC:Sidebar
 * 2026-12-24: "only when no chat is open").
 */
export function filteredNewSessionTarget(
  filter: Pick<UnifiedFilter, 'repos' | 'machines'>,
  choices: readonly UnifiedProjectChoice[],
): UnifiedNewSessionTarget | null {
  const picked = choices.filter((choice) => filter.repos.includes(choice.repoKey));
  const choice = picked[0];
  if (choice === undefined || picked.length > 1) return null;
  const machinePicks = choices.some((entry) =>
    entry.machines.some((machine) => filter.machines.includes(machine.machineId)),
  );
  const starts = (machine: UnifiedChoiceMachine): boolean =>
    machine.connected && (!machinePicks || filter.machines.includes(machine.machineId));
  const selected = choice.machines[choice.selected];
  const machine = selected !== undefined && starts(selected) ? selected : choice.machines.find(starts);
  return machine === undefined
    ? null
    : { repoKey: choice.repoKey, machineId: machine.machineId, projectId: machine.projectId };
}

/**
 * The project a new session aims at: the project you have open, on its computer, else the one
 * filtered repository (`filteredNewSessionTarget`), else the list's first project.
 */
export function unifiedNewSessionTarget(
  filter: Pick<UnifiedFilter, 'repos' | 'machines'>,
  choices: readonly UnifiedProjectChoice[],
  active: ActiveProject | null,
): UnifiedNewSessionTarget | null {
  if (active !== null) {
    const choice = choices.find((entry) => entry.repoKey === active.repoKey);
    if (choice !== undefined && choice.machines.some((machine) => machine.machineId === active.machineId)) {
      return { repoKey: active.repoKey, machineId: active.machineId, projectId: active.projectId };
    }
  }
  const filtered = filteredNewSessionTarget(filter, choices);
  if (filtered !== null) return filtered;
  const first = choices[0];
  const machine = first?.machines[first.selected];
  return first === undefined || machine === undefined
    ? null
    : { repoKey: first.repoKey, machineId: machine.machineId, projectId: machine.projectId };
}

/**
 * The filter once a session has started in `repoKey` on `machineId` (in `spaceKey`): every kind of
 * pick that would hide it gains it, and a kind with no pick stays empty. The text search stays.
 */
export function widenFilterForNewSession(
  filter: UnifiedFilter,
  repoKey: string,
  machineId: string,
  spaceKey: string | null,
): UnifiedFilter {
  const add = (picks: readonly string[], value: string) =>
    picks.length === 0 || picks.includes(value) ? [...picks] : [...picks, value].sort(byCodePoint);
  return {
    repos: add(filter.repos, repoKey),
    machines: add(filter.machines, machineId),
    spaces: spaceKey === null ? [...filter.spaces] : add(filter.spaces, spaceKey),
    query: filter.query,
  };
}

/** Whether `widenFilterForNewSession` changes anything. */
export function filterHides(filter: UnifiedFilter, widened: UnifiedFilter): boolean {
  return (
    widened.repos.length !== filter.repos.length ||
    widened.machines.length !== filter.machines.length ||
    widened.spaces.length !== filter.spaces.length
  );
}

/**
 * The filter once a session was started here and is revealed (gx-core `UnifiedFilter::joining`): a pick that leaves
 * its `row` out gains it as a chip and nothing is cleared, the search included (CDXC:Sidebar 2026-11-03 DECISION in
 * gx-core unified_sidebar/choices.rs). `null` when no pick changes.
 */
export function joiningFilter(filter: UnifiedFilter, row: UnifiedRow<unknown>): UnifiedFilter | null {
  const machineKey = row.machineLabel === null ? LOCAL_MACHINE_KEY : row.machine;
  const joined = widenFilterForNewSession(
    filter,
    row.repo.key,
    machineKey,
    spacesKeep(filter, row) ? null : row.spaceKey,
  );
  return filterHides(filter, joined) ? joined : null;
}
