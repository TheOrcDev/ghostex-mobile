/**
 * Run with `bun test src/contract/unified/sessionGroups.test.ts`. Group sessions by tags in the Unified list, through
 * the real chain: a computer's `--mobile-summary` JSON parsed by `parseMobileSummary`, built by `unifiedListOf` (the
 * summary adapter and the Unified builder) and grouped by `groupUnifiedBySessionTags`. The expected groups, orders and
 * counts come from the specified behaviour (docs/specs/sessions-drawer.md, Group sessions by tags), not from the code.
 */

// A `!` in these cases marks a group, a card or a thread the case expects the built list to have, and an `as const`
// keeps a literal type; neither checks anything at run time. Were such a group, card or thread missing, the case fails
// at the latest where it is next read (a TypeError), on that line or the next. `moved` throws when the default list
// lacks either of its entries.

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit`: the repo has no test types since its
// tests were removed. `jest.mock` is Bun's module mock: the contract modules reach React Native's icon components,
// whose Flow sources Bun cannot load, so those modules are stood in for (nothing under test draws).
type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toContain(expected: unknown): void;
  not: Matchers;
};
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: { mock(specifier: string, factory: () => unknown): void };

const noop = () => null;
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (options: { ios?: unknown }) => options.ios },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  View: noop,
  Text: noop,
  Pressable: noop,
  AppState: { addEventListener: () => ({ remove: noop }), currentState: 'active' },
  AccessibilityInfo: {},
  NativeModules: {},
}));
jest.mock('react-native-svg', () => ({
  default: noop,
  Svg: noop,
  Path: noop,
  Circle: noop,
  Rect: noop,
  G: noop,
  Line: noop,
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
// The language files' module, which the text formatting reaches at import, reads the app's version and its documents
// folder only when a language is picked; nothing here picks one, so both stand in empty.
jest.mock('expo-constants', () => ({ default: { expoConfig: null } }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));

const { parseMobileSummary } = await import('../mobileSummary');
const { EMPTY_UNIFIED_FILTER } = await import('./build');
const { unifiedListOf } = await import('./fromSummary');
const { groupedUnifiedSettings, groupUnifiedBySessionTags, sessionGroupStatus, GROUPING_POLICY } =
  await import('./sessionGroups');
const { defaultTagListItems, storedTagListItems } = await import('../sessionTagList');

type Wire = Record<string, unknown>;

const NOW = Date.parse('2026-11-14T12:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const PROJECTS = [
  {
    projectId: 'p-aurora',
    name: 'Aurora',
    path: '/work/aurora',
    gitRemoteOriginUrl: 'https://github.com/acme/aurora.git',
  },
  {
    projectId: 'p-fieldnotes',
    name: 'Fieldnotes',
    path: '/work/fieldnotes',
    gitRemoteOriginUrl: 'https://github.com/acme/fieldnotes.git',
  },
  {
    projectId: 'p-signal',
    name: 'Signal',
    path: '/work/signal',
    gitRemoteOriginUrl: 'https://github.com/acme/signal.git',
  },
];

/** A session as the computer sends it: idle, last touched `minutes` ago, unless `extra` says otherwise. */
function wire(id: string, project: string, extra: Wire = {}, minutes = 30): Wire {
  return {
    sessionId: id,
    projectId: project,
    provider: 'zmx',
    title: id,
    activity: 'idle',
    createdAt: ago(minutes + 60),
    lastInteractionAt: ago(minutes),
    ...extra,
  };
}

const attention = (kind?: string): Wire => ({
  activity: 'attention',
  attention: kind === undefined ? { enteredAt: ago(5) } : { kind, enteredAt: ago(5) },
});

type Options = {
  tagList?: unknown;
  projectOrder?: string[];
  groupByProject?: boolean;
  parking?: boolean;
  workingSection?: boolean;
  query?: string;
  grouping?: boolean;
};

function build(sessions: Wire[], options: Options = {}) {
  const summary = parseMobileSummary(JSON.stringify({ projects: PROJECTS, sessions }));
  if (summary === null) throw new Error('summary did not parse');
  const settings = groupedUnifiedSettings(
    { workingSection: options.workingSection ?? true, parking: options.parking ?? true, pinnedOrder: 'manual' },
    options.grouping ?? true,
  );
  const view = unifiedListOf(
    [{ machineId: 'mac', label: 'Mac', summary, workspaceId: null }],
    settings,
    { ...EMPTY_UNIFIED_FILTER, query: options.query ?? '' },
    NOW,
  );
  const groups = groupUnifiedBySessionTags(view, {
    tagList: options.tagList ?? null,
    catalog: summary.customSessionTags,
    projectOrder: options.projectOrder ?? [],
    groupByProject: options.groupByProject ?? false,
  });
  return { view, groups };
}

type Built = ReturnType<typeof build>;
const sessionIds = (rows: ReadonlyArray<{ session: { sessionId: string } }>) =>
  rows.map((row) => row.session.sessionId);
const groupOf = ({ groups }: Built, id: string) =>
  groups.find((group) => sessionIds(group.rows).includes(id))?.key ?? null;
const headerKeys = ({ groups }: Built) => groups.filter((group) => group.header !== null).map((group) => group.key);

/** The stored list with `edit` applied to the entries (by id), as Settings writes it. */
function listWith(edit: (items: ReturnType<typeof defaultTagListItems>) => ReturnType<typeof defaultTagListItems>) {
  return storedTagListItems(edit(defaultTagListItems()));
}
const switchedOff = (...off: string[]) =>
  listWith((items) =>
    items.map((item) => (off.includes(item.id) ? { ...item, enabled: false, visible: false } : item)),
  );
const moved = (id: string, before: string) =>
  listWith((items) => {
    const entry = items.find((item) => item.id === id);
    const rest = items.filter((item) => item.id !== id);
    const at = rest.findIndex((item) => item.id === before);
    if (entry === undefined || at < 0) throw new Error(`the default list has no ${id} or no ${before}`);
    rest.splice(at, 0, { ...entry, enabled: true, visible: true });
    return rest;
  });

// One session in each of the six states, spread over two projects.
const SIX = [
  wire('approve', 'p-aurora', { awaitingApproval: true }),
  wire('question', 'p-fieldnotes', { pendingQuestionCount: 1 }),
  wire('failed', 'p-fieldnotes', { modelSelectionFailure: 'model unavailable' }),
  wire('finished', 'p-aurora', attention('finished')),
  wire('working', 'p-aurora', { activity: 'working', workingStartedAt: ago(4) }),
  wire('idle', 'p-fieldnotes'),
];

test('six groups in the default order, each session in its state whatever its project', () => {
  const built = build(SIX);
  expect(headerKeys(built)).toEqual([
    'status-needs-you',
    'status-question',
    'status-error',
    'status-finished',
    'status-working',
    'status-idle',
  ]);
  expect(groupOf(built, 'approve')).toBe('status-needs-you');
  expect(groupOf(built, 'question')).toBe('status-question');
  expect(groupOf(built, 'failed')).toBe('status-error');
  expect(groupOf(built, 'finished')).toBe('status-finished');
  expect(groupOf(built, 'working')).toBe('status-working');
  expect(groupOf(built, 'idle')).toBe('status-idle');
});

test('a coordinator tree counts once, its threads never', () => {
  const built = build([
    wire('crown', 'p-signal', { coordinatorRole: 'coordinator', pendingQuestionCount: 1 }),
    wire('thread-a', 'p-signal', {
      coordinatorSessionId: 'crown',
      coordinatorProjectId: 'p-signal',
      pendingQuestionCount: 1,
    }),
    wire('thread-b', 'p-signal', {
      coordinatorSessionId: 'crown',
      coordinatorProjectId: 'p-signal',
      pendingQuestionCount: 1,
    }),
    wire('other', 'p-aurora', { pendingQuestionCount: 1 }),
  ]);
  const question = built.groups.find((group) => group.key === 'status-question')!;
  expect(question.header?.count).toBe(2);
  expect(sessionIds(question.rows).sort()).toEqual(['crown', 'other']);
  const all = built.groups.flatMap((group) => sessionIds(group.rows));
  expect(all.filter((id) => id.startsWith('thread')).length).toBe(0);
});

test('each header carries its symbol, colour token and name', () => {
  const looks = build(SIX).groups.map((group) => [group.header?.symbol, group.header?.colorToken, group.header?.name]);
  expect(looks).toEqual([
    ['alert-triangle', '--failure', 'Needs you'],
    ['help-circle', '--question', 'Question'],
    ['alert-circle', '--failure', 'Error'],
    ['circle-check', '--attention', 'Finished (not yet read)'],
    ['circle-dashed', '--working', 'Working'],
    ['state-idle', '--background-work', 'Idle'],
  ]);
});

test('approval, question, failed model change, failed program and stuck', () => {
  const built = build([
    wire('approval', 'p-aurora', { awaitingApproval: true }),
    wire('question', 'p-aurora', { pendingQuestionCount: 2 }),
    wire('model', 'p-aurora', { modelSelectionFailure: 'gone' }),
    wire('program', 'p-aurora', { ...attention('finished'), programStatus: { governs: true, state: 'error' } }),
    wire('stuck', 'p-aurora', { activity: 'working', workingStartedAt: ago(40), stuckSince: ago(10) }),
  ]);
  expect(groupOf(built, 'approval')).toBe('status-needs-you');
  expect(groupOf(built, 'question')).toBe('status-question');
  expect(groupOf(built, 'model')).toBe('status-error');
  expect(groupOf(built, 'program')).toBe('status-error');
  expect(groupOf(built, 'stuck')).toBe('status-error');
});

test('approval beats question and failure; question beats failure', () => {
  const built = build([
    wire('all', 'p-aurora', { awaitingApproval: true, pendingQuestionCount: 1, modelSelectionFailure: 'x' }),
    wire('two', 'p-aurora', { pendingQuestionCount: 1, modelSelectionFailure: 'x' }),
  ]);
  expect(groupOf(built, 'all')).toBe('status-needs-you');
  expect(groupOf(built, 'two')).toBe('status-question');
});

test('waits for input, a question first, a failure first, no kind, finished, finished with background work', () => {
  const built = build([
    wire('wait', 'p-aurora', attention('needsInput')),
    wire('wait-question', 'p-aurora', { ...attention('needsInput'), pendingQuestionCount: 1 }),
    wire('wait-failed', 'p-aurora', { ...attention('needsInput'), modelSelectionFailure: 'x' }),
    wire('no-kind', 'p-aurora', attention()),
    wire('unknown-kind', 'p-aurora', attention('somethingNewer')),
    wire('finished', 'p-aurora', attention('finished')),
    wire('finished-bg', 'p-aurora', { ...attention('finished'), backgroundWorkDetectedAt: ago(2) }),
  ]);
  expect(groupOf(built, 'wait')).toBe('status-needs-you');
  expect(groupOf(built, 'wait-question')).toBe('status-question');
  expect(groupOf(built, 'wait-failed')).toBe('status-error');
  expect(groupOf(built, 'no-kind')).toBe('status-needs-you');
  expect(groupOf(built, 'unknown-kind')).toBe('status-needs-you');
  expect(groupOf(built, 'finished')).toBe('status-finished');
  expect(groupOf(built, 'finished-bg')).toBe('status-finished');
});

test('working, background work alone, sleeping and read sessions', () => {
  const built = build([
    wire('working', 'p-aurora', { activity: 'working', workingStartedAt: ago(3) }),
    wire('background', 'p-aurora', { backgroundWorkDetectedAt: ago(1) }),
    wire('sleeping', 'p-aurora', { activity: 'sleep', isSleeping: true }),
    wire('read', 'p-aurora', { activity: 'idle' }),
  ]);
  expect(groupOf(built, 'working')).toBe('status-working');
  expect(groupOf(built, 'background')).toBe('status-working');
  expect(groupOf(built, 'sleeping')).toBe('status-idle');
  expect(groupOf(built, 'read')).toBe('status-idle');
});

test('acknowledged on any client, a finished session leaves Finished', () => {
  expect(groupOf(build([wire('s', 'p-aurora', attention('finished'))]), 's')).toBe('status-finished');
  expect(groupOf(build([wire('s', 'p-aurora')]), 's')).toBe('status-idle');
  expect(groupOf(build([wire('s', 'p-aurora', { backgroundWorkDetectedAt: ago(1) })]), 's')).toBe('status-working');
});

test('The three working assumptions sit in one policy and change only the cases they name', () => {
  const base = {
    sessionId: 's',
    projectId: 'p',
    activity: 'attention',
    awaitingApproval: false,
    hasQuestion: false,
    modelSelectionFailed: false,
    programStatusFailed: false,
    hasBackgroundWork: false,
    isPinned: false,
    isParked: false,
    isDraft: false,
    isBrowser: false,
    createdMs: null,
    lastInteractionMs: null,
    workingStartedMs: null,
    snoozedUntilMs: null,
  };
  expect(GROUPING_POLICY).toEqual({
    plainWaitAfterFailure: true,
    unknownAttentionIsInputWait: true,
    finishedHandoverStaysFinished: false,
  });
  const failedWait = { ...base, attentionKind: 'needsInput' as const, modelSelectionFailed: true };
  expect(sessionGroupStatus(failedWait)).toBe('status-error');
  expect(sessionGroupStatus(failedWait, { ...GROUPING_POLICY, plainWaitAfterFailure: false })).toBe('status-needs-you');
  expect(sessionGroupStatus(base, { ...GROUPING_POLICY, unknownAttentionIsInputWait: false })).toBe('status-finished');
  const handover = { ...base, attentionKind: 'finished' as const, attentionHandoverNeedsYou: true };
  expect(sessionGroupStatus(handover)).toBe('status-needs-you');
  expect(sessionGroupStatus(handover, { ...GROUPING_POLICY, finishedHandoverStaysFinished: true })).toBe(
    'status-finished',
  );
});

test('a finished turn whose handover needs the user is a wait for input, after approval, question and failure', () => {
  const handover = (extra: Wire = {}) => ({
    ...attention('finished'),
    attention: { kind: 'finished', enteredAt: ago(5), handoverNeedsYou: true },
    ...extra,
  });
  const built = build([
    wire('handover', 'p-aurora', handover()),
    wire('handover-background', 'p-aurora', handover({ backgroundWorkDetectedAt: ago(2) })),
    wire('handover-approval', 'p-aurora', handover({ awaitingApproval: true })),
    wire('handover-question', 'p-fieldnotes', handover({ pendingQuestionCount: 1 })),
    wire('handover-failed', 'p-fieldnotes', handover({ modelSelectionFailure: 'model unavailable' })),
    wire('finished', 'p-signal', attention('finished')),
  ]);
  expect(groupOf(built, 'handover')).toBe('status-needs-you');
  expect(groupOf(built, 'handover-background')).toBe('status-needs-you');
  expect(groupOf(built, 'handover-approval')).toBe('status-needs-you');
  expect(groupOf(built, 'handover-question')).toBe('status-question');
  expect(groupOf(built, 'handover-failed')).toBe('status-error');
  expect(groupOf(built, 'finished')).toBe('status-finished');
});

const thread = (id: string, coordinator: string, extra: Wire = {}) =>
  wire(id, 'p-signal', { coordinatorSessionId: coordinator, coordinatorProjectId: 'p-signal', ...extra }, 5);

test('an idle coordinator with a working thread and a question thread stands in Question', () => {
  const built = build([
    wire('crown', 'p-signal', { coordinatorRole: 'coordinator' }),
    thread('w', 'crown', { activity: 'working', workingStartedAt: ago(2) }),
    thread('q', 'crown', { pendingQuestionCount: 1 }),
  ]);
  expect(groupOf(built, 'crown')).toBe('status-question');
  const card = built.groups.flatMap((group) => group.rows).find((row) => row.session.sessionId === 'crown')!;
  expect(sessionIds(card.threads).sort()).toEqual(['q', 'w']);
});

test('a working coordinator with an unread finished thread stands in Finished', () => {
  const built = build([
    wire('crown', 'p-signal', { coordinatorRole: 'coordinator', activity: 'working', workingStartedAt: ago(2) }),
    thread('done', 'crown', attention('finished')),
  ]);
  expect(groupOf(built, 'crown')).toBe('status-finished');
});

test('an approval two levels down puts the whole tree in Needs you, each thread once', () => {
  const built = build([
    wire('crown', 'p-signal', { coordinatorRole: 'coordinator' }),
    thread('mid', 'crown', { coordinatorRole: 'coordinator' }),
    thread('deep', 'mid', { awaitingApproval: true }),
  ]);
  expect(headerKeys(built)).toEqual(['status-needs-you']);
  const needs = built.groups[0]!;
  expect(needs.header?.count).toBe(1);
  expect(sessionIds(needs.rows)).toEqual(['crown']);
  expect(sessionIds(needs.rows[0]!.threads)).toEqual(['mid']);
  expect(sessionIds(needs.rows[0]!.threads[0]!.threads)).toEqual(['deep']);
});

test('Pinned and Drafts hold their sessions, Snoozed and Parked stay outside the groups', () => {
  const built = build([
    wire('pin-work', 'p-aurora', { isPinned: true, activity: 'working', workingStartedAt: ago(1) }),
    wire('pin-approve', 'p-aurora', { isPinned: true, awaitingApproval: true }),
    wire('draft', 'p-aurora', { isDraft: true }),
    wire('snoozed', 'p-aurora', { snoozedUntil: new Date(NOW + 3_600_000).toISOString() }),
    wire('parked', 'p-aurora', { isParked: true }),
    wire('plain', 'p-aurora'),
  ]);
  expect(sessionIds(built.view.pinned).sort()).toEqual(['pin-approve', 'pin-work']);
  expect(built.view.pinned.find((row) => row.session.sessionId === 'pin-approve')?.status).toBe('Approval');
  expect(sessionIds(built.view.drafts)).toEqual(['draft']);
  expect(sessionIds(built.view.snoozed)).toEqual(['snoozed']);
  expect(sessionIds(built.view.parked)).toEqual(['parked']);
  for (const id of ['pin-work', 'pin-approve', 'draft', 'snoozed', 'parked']) expect(groupOf(built, id)).toBeNull();
  expect(groupOf(built, 'plain')).toBe('status-idle');
});

test('with session parking off a parked session stands in its status group', () => {
  const built = build([wire('parked', 'p-aurora', { isParked: true, ...attention('finished') })], { parking: false });
  expect(built.view.parked.length).toBe(0);
  expect(groupOf(built, 'parked')).toBe('status-finished');
});

test('with Group by project on, Pinned, Snoozed and Parked stay outside every project heading', () => {
  const built = build(
    [
      wire('pin-a', 'p-aurora', { isPinned: true }),
      wire('pin-f', 'p-fieldnotes', { isPinned: true }),
      wire('snooze-a', 'p-aurora', { snoozedUntil: new Date(NOW + 3_600_000).toISOString() }),
      wire('park-f', 'p-fieldnotes', { isParked: true }),
      wire('a', 'p-aurora'),
      wire('f', 'p-fieldnotes'),
    ],
    { groupByProject: true },
  );
  expect(sessionIds(built.view.pinned).sort()).toEqual(['pin-a', 'pin-f']);
  const inProjects = built.groups.flatMap((group) =>
    (group.projects ?? []).flatMap((project) => sessionIds(project.rows)),
  );
  expect(inProjects.sort()).toEqual(['a', 'f']);
});

test('only populated groups have a header', () => {
  const built = build([
    wire('w1', 'p-aurora', { activity: 'working', workingStartedAt: ago(1) }),
    wire('w2', 'p-fieldnotes', { activity: 'working', workingStartedAt: ago(2) }),
  ]);
  expect(headerKeys(built)).toEqual(['status-working']);
});

test('a group carries no fold state; its rows are always there', () => {
  for (const group of build(SIX).groups) {
    expect(Object.keys(group).sort()).toEqual(['header', 'key', 'projects', 'rows']);
    expect(group.rows.length > 0).toBe(true);
  }
});

test('a search that matches only working sessions leaves only Working, counting the matches', () => {
  const built = build(
    [
      wire('deploy alpha', 'p-aurora', { activity: 'working', workingStartedAt: ago(1) }),
      wire('deploy beta', 'p-fieldnotes', { activity: 'working', workingStartedAt: ago(2) }),
      wire('review', 'p-aurora', { awaitingApproval: true }),
    ],
    { query: 'deploy' },
  );
  expect(headerKeys(built)).toEqual(['status-working']);
  expect(built.groups[0]!.header?.count).toBe(2);
});

test('Bug above the status entries forms its own neutral group first', () => {
  const built = build(
    [
      wire('bug', 'p-aurora', { sessionTag: 'bug', activity: 'working', workingStartedAt: ago(1) }),
      wire('plain-working', 'p-aurora', { activity: 'working', workingStartedAt: ago(2) }),
      wire('wait', 'p-fieldnotes', attention('needsInput')),
    ],
    { tagList: moved('bug', 'status-needs-you') },
  );
  expect(headerKeys(built)).toEqual(['bug', 'status-needs-you', 'status-working']);
  expect(groupOf(built, 'bug')).toBe('bug');
  expect(groupOf(built, 'plain-working')).toBe('status-working');
  expect(groupOf(built, 'wait')).toBe('status-needs-you');
  const header = built.groups[0]!.header;
  expect([header?.symbol, header?.name, header?.count, header?.colorToken]).toEqual([
    'bug',
    'Bug',
    1,
    '--background-work',
  ]);
});

test('with Working switched off a working session falls to the next applying entry or the plain list', () => {
  const plain = build([wire('w', 'p-aurora', { activity: 'working', workingStartedAt: ago(1) })], {
    tagList: switchedOff('status-working', 'untagged'),
  });
  expect(plain.groups.map((group) => [group.key, group.header])).toEqual([['ungrouped', null]]);
  const tagged = build(
    [wire('w', 'p-aurora', { activity: 'working', workingStartedAt: ago(1), sessionTag: 'in-progress' })],
    {
      tagList: switchedOff('status-working'),
    },
  );
  expect(groupOf(tagged, 'w')).toBe('in-progress');
});

test('Working moved above Finished comes first', () => {
  const built = build(SIX, { tagList: moved('status-working', 'status-finished') });
  expect(headerKeys(built)).toEqual([
    'status-needs-you',
    'status-question',
    'status-error',
    'status-working',
    'status-finished',
    'status-idle',
  ]);
});

test('every status and hand tag off leaves every session in the unheaded list', () => {
  const everything = defaultTagListItems().map((item) => item.id);
  const built = build(SIX, { tagList: switchedOff(...everything) });
  expect(built.groups.length).toBe(1);
  expect(built.groups[0]!.header).toBeNull();
  expect(sessionIds(built.groups[0]!.rows).sort()).toEqual([
    'approve',
    'failed',
    'finished',
    'idle',
    'question',
    'working',
  ]);
});

test('Idle off sends the idle session to the plain list, the other groups as before', () => {
  const built = build(SIX, { tagList: switchedOff('status-idle', 'untagged') });
  expect(headerKeys(built)).toEqual([
    'status-needs-you',
    'status-question',
    'status-error',
    'status-finished',
    'status-working',
  ]);
  expect(groupOf(built, 'idle')).toBe('ungrouped');
});

test('grouping on and off hold the same sessions', () => {
  const sessions = [
    ...SIX,
    wire('draft', 'p-aurora', { isDraft: true }),
    wire('pinned', 'p-aurora', { isPinned: true }),
    wire('parked', 'p-aurora', { isParked: true }),
    wire('bg', 'p-signal', { backgroundWorkDetectedAt: ago(1) }),
  ];
  const on = build(sessions);
  const off = build(sessions, { grouping: false });
  const onIds = [
    ...on.groups.flatMap((group) => sessionIds(group.rows)),
    ...(['drafts', 'pinned', 'snoozed', 'parked'] as const).flatMap((shelf) => sessionIds(on.view[shelf])),
  ].sort();
  const offIds = (['drafts', 'pinned', 'active', 'working', 'snoozed', 'parked'] as const)
    .flatMap((shelf) => sessionIds(off.view[shelf]))
    .sort();
  expect(onIds).toEqual(offIds);
});

test('with the Moving section on and grouping on there is no Moving section', () => {
  const built = build([wire('w', 'p-aurora', { activity: 'working', workingStartedAt: ago(1) })], {
    workingSection: true,
  });
  expect(built.view.working.length).toBe(0);
  expect(groupOf(built, 'w')).toBe('status-working');
  const off = build([wire('w', 'p-aurora', { activity: 'working', workingStartedAt: ago(1) })], {
    workingSection: true,
    grouping: false,
  });
  expect(sessionIds(off.view.working)).toEqual(['w']);
});

test('inside a group with Group by project on, the saved project order first, then A to Z', () => {
  const sessions = [
    wire('s-signal', 'p-signal', {}, 1),
    wire('s-aurora', 'p-aurora', {}, 3),
    wire('s-fieldnotes', 'p-fieldnotes', {}, 2),
  ];
  const az = build(sessions, { groupByProject: true });
  expect(sessionIds(az.groups[0]!.rows)).toEqual(['s-aurora', 's-fieldnotes', 's-signal']);
  // The saved order names repository keys; the builder's own option for Signal gives its key.
  const signalKey = az.view.options.repos.find((option) => option.label === 'signal')?.key ?? '';
  const ordered = build(sessions, { projectOrder: [signalKey], groupByProject: true });
  expect(sessionIds(ordered.groups[0]!.rows)).toEqual(['s-signal', 's-aurora', 's-fieldnotes']);
  // Off, no project headings: the cards keep the list's Session order, whatever the project order says.
  const off = build(sessions, { projectOrder: [signalKey] });
  expect(sessionIds(off.groups[0]!.rows)).toEqual(sessionIds(off.view.active));
});

test('with Group by project on, one heading per project inside each group, with its share', () => {
  const built = build(
    [
      wire('a1', 'p-aurora', attention('needsInput')),
      wire('a2', 'p-aurora', attention('needsInput')),
      wire('f1', 'p-fieldnotes', attention('needsInput')),
      wire('f2', 'p-fieldnotes', { activity: 'working', workingStartedAt: ago(1) }),
    ],
    { groupByProject: true },
  );
  const needs = built.groups.find((group) => group.key === 'status-needs-you')!;
  expect(needs.header?.count).toBe(3);
  expect(needs.projects?.map((project) => [project.label, project.rows.length])).toEqual([
    ['aurora', 2],
    ['fieldnotes', 1],
  ]);
  const working = built.groups.find((group) => group.key === 'status-working')!;
  expect(working.projects?.map((project) => project.label)).toEqual(['fieldnotes']);
  for (const project of needs.projects ?? []) expect(Object.keys(project).sort()).toEqual(['label', 'repoKey', 'rows']);
});

test('a computer that sends no attention kind and no grouping key still groups (missing kind is a wait)', () => {
  const built = build([wire('old', 'p-aurora', { activity: 'attention' })]);
  expect(groupOf(built, 'old')).toBe('status-needs-you');
});

test("a hidden side chat's approval or question stands on its main session's card", () => {
  const built = build([
    wire('main-a', 'p-aurora'),
    wire('side-a', 'p-aurora', { sideChatParentSessionId: 'main-a', awaitingApproval: true }),
    wire('main-q', 'p-fieldnotes'),
    wire('side-q', 'p-fieldnotes', { sideChatParentSessionId: 'main-q', pendingQuestionCount: 2 }),
    wire('main-idle', 'p-signal'),
    wire('side-idle', 'p-signal', { sideChatParentSessionId: 'main-idle' }),
  ]);
  expect(groupOf(built, 'main-a')).toBe('status-needs-you');
  expect(groupOf(built, 'main-q')).toBe('status-question');
  expect(groupOf(built, 'main-idle')).toBe('status-idle');
  // The side chats themselves have no card.
  for (const id of ['side-a', 'side-q', 'side-idle']) expect(groupOf(built, id)).toBeNull();
});

const { sessionGroupInputsKey, sessionGroupInputsOf } = await import('./sessionGroups');

test('the groups keep a saved project order whose key holds a newline, and the tag list, through their memo key', () => {
  const projectOrder = ['repo:acme/signal', 'path:/work/odd\nname', 'repo:acme/aurora'];
  const tagList = moved('status-working', 'status-needs-you');
  const back = sessionGroupInputsOf(sessionGroupInputsKey(projectOrder, tagList));
  expect(back.projectOrder).toEqual(projectOrder);
  expect(back.tagList).toEqual(tagList);
  // Same content in new arrays gives the same key, so the memo does not rebuild on every summary read.
  expect(sessionGroupInputsKey([...projectOrder], [...tagList])).toBe(sessionGroupInputsKey(projectOrder, tagList));
  expect(sessionGroupInputsOf(sessionGroupInputsKey([], null))).toEqual({ projectOrder: [], tagList: null });
});

test('with Group by project on, the unheaded list has no project headings', () => {
  const everything = defaultTagListItems().map((item) => item.id);
  const allOff = build([wire('idle', 'p-aurora')], { tagList: switchedOff(...everything), groupByProject: true });
  expect(allOff.groups.map((group) => [group.key, group.header, group.projects])).toEqual([['ungrouped', null, null]]);
  // Idle and No tag off for an untagged idle session: it stands unheaded, while the waiting one keeps its heading.
  const idleOff = build([wire('idle', 'p-aurora'), wire('waits', 'p-fieldnotes', attention('needsInput'))], {
    tagList: switchedOff('status-idle', 'untagged'),
    groupByProject: true,
  });
  expect(idleOff.groups.map((group) => [group.key, group.projects?.map((project) => project.label) ?? null])).toEqual([
    ['status-needs-you', ['fieldnotes']],
    ['ungrouped', null],
  ]);
  expect(sessionIds(idleOff.groups[1]!.rows)).toEqual(['idle']);
});
