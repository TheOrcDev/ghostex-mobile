import { Glyph } from './icons';
import { useEffect, useRef, useState } from 'react';
import {
  Caption,
  LinkRow,
  PickerRow,
  READABLE_COLUMN,
  SectionHeader,
  SettingsRowGroup,
  useSettingsStyles,
} from '../../../screens/settings/SettingsControls';
import { Modal, Pressable, ScrollView, type ScrollViewInstance, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import KeyboardAvoidingContainer from '../../../components/common/keyboard/KeyboardAvoidingContainer';
import { useKeyboardTop } from '../../../components/common/keyboard/keyboardFrame';
import { useModalSafeArea } from '../../../components/common/modalSafeArea';
import { sessionChatRpc } from '../../rust/transport';
import type { MachineConnectionTarget } from '../../../machines/credentials';
import { useTranscriptTheme } from '../transcript/theme';
import { useHoldAutoReload } from '../../../updates/reloadRestore';

type Rule = { when: string; agent: string; model: string; effort: string; computer: string };
const checks = {
  workItems: 'Work items',
  inboxAndPages: 'Inbox and Live pages',
  autoHeal: 'Automatic recovery',
  reminders: 'Follow-up reminders',
  replyLengthCheck: 'Check reply length',
  blockSubagents: 'Keep work in Ghostex threads',
};
type Check = keyof typeof checks;
type Config = {
  profile: string;
  rules: Rule[];
  fallback: Rule;
  mode: string;
  sections: Record<string, string>;
  workerRules: string | null;
  customPrompt: string | null;
  extraRules: string | null;
  freshChatRollover?: boolean | null;
} & Record<Check, boolean | null>;
export type CoordinatorDraft = {
  config: Config;
  goal: string;
  instructions: string;
  memory: string[];
  firstRequest: string;
};
type Option = { value: string; label: string };
/** A switch the coordinator or the user changed without a review (`panel set`), newest first. */
type Change = {
  number: number;
  at: string;
  by: string;
  label: string;
  isOn: boolean;
  undoneAt: string;
  undoneBy: string;
  canUndo: boolean;
};
type Page = {
  draft: CoordinatorDraft;
  revision: string;
  profiles: Record<string, Config>;
  pending: { id?: string; draft?: CoordinatorDraft; revision?: string };
  defaults: Omit<Config, 'sections'> & { sections: { id: string; label: string; body: string }[]; firstLine: string };
  agents: { agentId: string; name: string; models: (Option & { efforts: Option[] })[] }[];
  computers: { host: string; main: string | null; rows: { id: string; name: string; available: boolean }[] };
  /** Absent on a computer with an older Ghostex. */
  changes?: Change[];
  stamp?: string;
};
const tabs = [
  'Thread rules',
  'Goal & instructions',
  'Memory',
  'Playbook',
  'First message',
  'Worker prompt',
  'Tools & checks',
  'Preview',
] as const;
const destinations = tabs.map((label, value) => ({
  label,
  value,
  detail: value < 3 ? 'Coordinator' : value < 6 ? 'Instructions' : 'Advanced',
}));

const plainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The task a thread rule is about, which no two rules share; null for any other list item. */
function ruleCase(item: unknown): string | null {
  if (!plainObject(item) || !('model' in item) || typeof item.when !== 'string') return null;
  return item.when.trim().toLowerCase() || null;
}

const sameCase = (list: unknown[], item: unknown) => {
  const wanted = ruleCase(item);
  return wanted === null ? undefined : list.find((other) => ruleCase(other) === wanted);
};

/** Where the rule open at `edit` is once `before` became `now` (one past the last is Everything else); null when it is gone. */
function movedEdit(edit: number | null, before: unknown[], now: unknown[]): number | null {
  if (edit === null) return null;
  if (edit >= before.length) return now.length;
  const rule = before[edit];
  const wanted = ruleCase(rule);
  const index = now.findIndex((other) => same(other, rule) || (wanted !== null && ruleCase(other) === wanted));
  return index < 0 ? null : index;
}

/** `draft` with what changed from `old` to `latest` taken over wherever the user had not edited it. */
function rebase(old: unknown, draft: unknown, latest: unknown): unknown {
  if (plainObject(draft) && plainObject(latest)) {
    const was = plainObject(old) ? old : {};
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(draft), ...Object.keys(latest)])) {
      if (!(k in draft) && k in was) continue; // Removed by the user.
      if (!(k in latest) && k in draft && same(draft[k], was[k])) continue;
      out[k] = rebase(was[k], draft[k], latest[k]);
    }
    return out;
  }
  if (same(draft, old)) return latest;
  // A list both changed: the user's, without what was taken out meanwhile and with what was added.
  if (Array.isArray(old) && Array.isArray(draft) && Array.isArray(latest)) {
    const has = (list: unknown[], item: unknown) => list.some((other) => same(other, item));
    return [
      ...draft
        .filter((item) => has(latest, item) || !has(old, item) || sameCase(latest, item) !== undefined)
        .map((item) => {
          const was = sameCase(old, item);
          const now = sameCase(latest, item);
          return was !== undefined && now !== undefined ? rebase(was, item, now) : item;
        }),
      // A rule the user removed or renamed stays that way.
      ...latest.filter(
        (item) =>
          !has(old, item) &&
          !has(draft, item) &&
          sameCase(old, item) === undefined &&
          sameCase(draft, item) === undefined,
      ),
    ];
  }
  return draft;
}

const changeTitle = (c: Change) => c.label + ' turned ' + (c.isOn ? 'on' : 'off');
const who = (by: string) => (by === 'you' ? 'you' : 'this coordinator');
const clock = (at: string) =>
  new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const changeDetail = (c: Change) =>
  'By ' +
  who(c.by) +
  ' · ' +
  clock(c.at) +
  (c.undoneAt ? ' · Undone by ' + who(c.undoneBy) + ' · ' + clock(c.undoneAt) : '');

/** How often an open panel asks whether something changed. */
const WATCH_EVERY_MS = 3000;

function diff(a: unknown, b: unknown, key = ''): string[] {
  if (a === b) return [];
  if ((a && typeof a === 'object') || (b && typeof b === 'object')) {
    const left = (a ?? {}) as Record<string, unknown>,
      right = (b ?? {}) as Record<string, unknown>;
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((k) =>
      diff(left[k], right[k], key + ' ' + k),
    );
  }
  const keyName = key.trim();
  if (keyName === 'config freshChatRollover') {
    const fmt = (v: unknown) => (v === true ? 'On' : v === false ? 'Off' : 'Off (default)');
    return ['Fresh-chat rollover\n' + fmt(a) + ' → ' + fmt(b)];
  }
  return [keyName + '\n' + String(a ?? 'Inherit') + ' → ' + String(b ?? 'Inherit')];
}

// Measure inside the modal. An iOS page sheet already starts below the
// clock, while the same presentation fills the Android window.
function ControlPanelPage({ children }: React.PropsWithChildren) {
  const styles = useSettingsStyles();
  const { bottom } = useModalSafeArea();
  const keyboardTop = useKeyboardTop();
  return (
    <KeyboardAvoidingContainer
      safeAreaTop
      style={[styles.container, { paddingBottom: keyboardTop === null ? bottom : 0 }]}
    >
      {children}
    </KeyboardAvoidingContainer>
  );
}

export function CoordinatorControl({
  machine,
  projectId,
  sessionId,
  initial,
  iconOnly = false,
  onDraft,
  onAsk,
}: {
  machine: MachineConnectionTarget;
  projectId: string;
  sessionId: string;
  initial?: CoordinatorDraft;
  iconOnly?: boolean;
  onDraft: (d: CoordinatorDraft) => void;
  onAsk: (request: string) => void;
}) {
  const P = useTranscriptTheme();
  const styles = useSettingsStyles();
  const scroll = useRef<ScrollViewInstance>(null);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [tab, setTab] = useState(0),
    [edit, setEdit] = useState<number | null>(null),
    [picker, setPicker] = useState(''),
    [ask, setAsk] = useState(''),
    [profile, setProfile] = useState(''),
    [review, setReview] = useState(false),
    [proposal, setProposal] = useState(false),
    [page, setPage] = useState<Page>(),
    [draft, setDraft] = useState<CoordinatorDraft>(),
    [section, setSection] = useState(''),
    [guide, setGuide] = useState(''),
    [worker, setWorker] = useState(''),
    [tryCase, setTry] = useState<number | null>(null);
  const live = useRef({ busy, page, draft, proposal, edit });
  live.current = { busy, page, draft, proposal, edit };
  useHoldAutoReload(open, 'coordinator-control');
  useEffect(() => {
    if (open) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [open, tab, review, edit, error]);

  const request = (op: string, more: object = {}) =>
    sessionChatRpc(machine, 'coordinatorControlPanel', { op, projectId, sessionId, ...more });
  /** Reads the panel again and keeps the user's unsaved edits. */
  const refresh = async (seen: string | undefined) => {
    const answer = await request('read');
    if (answer.error !== null) return;
    const latest = answer.result as Page;
    const now = live.current;
    // Something the user started meanwhile brings its own answer.
    if (now.busy || !now.page || !now.draft || now.page.stamp !== seen) return;
    if (now.proposal && latest.pending.id !== now.page.pending.id) {
      setProposal(false);
      setReview(false);
      // What the user edited on top of it stays.
      const next = rebase(now.page.pending.draft, now.draft, latest.draft) as CoordinatorDraft;
      setEdit(movedEdit(now.edit, now.draft.config.rules, next.config.rules));
      setDraft(next);
    } else if (now.proposal && latest.pending.draft && same(now.draft, now.page.pending.draft)) {
      setDraft(latest.pending.draft);
    } else {
      const next = rebase(now.page.draft, now.draft, latest.draft) as CoordinatorDraft;
      setEdit(movedEdit(now.edit, now.draft.config.rules, next.config.rules));
      setDraft(next);
    }
    setPage(latest);
  };
  const undo = async (number: number) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const answer = await request('undo', { number });
      if (answer.error !== null) throw Error(answer.error.message);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
      live.current = { ...live.current, busy: false };
    }
    await refresh(live.current.page?.stamp).catch(() => {});
  };
  // Shows what the coordinator (or another device) changes while the panel is open.
  const watched = open && Boolean(sessionId) && Boolean(page?.stamp);
  useEffect(() => {
    if (!watched) return;
    let asking = false;
    const timer = setInterval(() => {
      const seen = live.current.page?.stamp;
      if (asking || live.current.busy || !seen) return;
      asking = true;
      request('stamp')
        .then((answer) => {
          if (answer.error === null && (answer.result as { stamp: string }).stamp !== seen) return refresh(seen);
        })
        .catch(() => {})
        .finally(() => {
          asking = false;
        });
    }, WATCH_EVERY_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watched, projectId, sessionId]);

  const call = async (op: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const answer = await sessionChatRpc(machine, 'coordinatorControlPanel', {
        op,
        projectId,
        sessionId,
        revision: page?.revision,
        proposalId: page?.pending.id,
        draft,
        name: profile,
      });
      if (answer.error !== null) throw Error(answer.error.message);
      const result = answer.result as Page & { guide: string; worker: string };
      if (op === 'read') {
        if (!result?.draft) throw Error('Update Ghostex on this computer to use the control panel.');
        const base = initial ?? result.draft;
        setPage({ ...result, draft: base });
        setDraft(base);
        setReview(false);
        setProposal(false);
        setTab(0);
        setEdit(null);
        setPicker('');
        setTry(null);
        setProfile('');
        setSection('');
      } else if (op === 'preview') {
        setGuide(result.guide);
        setWorker(result.worker);
      } else if (op === 'saveProfile' && page && draft) {
        setPage({ ...page, profiles: result.profiles });
        setDraft({ ...draft, config: { ...draft.config, profile: profile.trim() } });
        setProfile('');
        setPicker('');
      } else if (op === 'dismiss' && page) {
        setPage({ ...page, pending: {} });
        if (proposal) setDraft(page.draft);
        setReview(false);
        setProposal(false);
      } else {
        if (op === 'validate') onDraft(result.draft);
        setOpen(false);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const label = (s: string, muted = false) =>
    muted ? (
      <Caption>{s}</Caption>
    ) : (
      <Text selectable style={styles.cardLabel}>
        {s}
      </Text>
    );
  const button = (s: string, press: () => void, active = false, key = s) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={s}
      disabled={busy}
      onPress={press}
      style={({ pressed }) => [
        styles.row,
        { flexShrink: 1, justifyContent: 'center' },
        (active || pressed) && styles.rowPressed,
        busy && styles.rowDisabled,
      ]}
    >
      <Text style={[styles.cardLabel, active && { fontWeight: '600' }]}>{s}</Text>
    </Pressable>
  );
  const action = (title: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 4,
        opacity: busy || pressed ? 0.5 : 1,
      })}
    >
      <Text style={{ color: P.accent, fontSize: 15, fontWeight: '500' }}>{title}</Text>
    </Pressable>
  );
  const field = (s: string, update: (value: string) => void, placeholder = '') => (
    <TextInput
      multiline
      editable={!busy}
      value={s}
      onChangeText={update}
      placeholder={placeholder}
      placeholderTextColor={P.muted}
      style={[styles.card, styles.cardLabel, { minHeight: 64, fontSize: 16, textAlignVertical: 'top' }]}
    />
  );
  const menu = (name: string, items: Option[], value: string, choose: (v: string) => void) => (
    <View pointerEvents={busy ? 'none' : 'auto'}>
      <PickerRow
        label={name}
        options={items}
        value={value}
        onChange={(v) => {
          if (!busy) choose(v);
        }}
      />
      {!items.some((item) => item.value === value) ? <Caption>{value + ' · unavailable'}</Caption> : null}
    </View>
  );
  const changes = open && page && draft ? diff(page.draft, draft) : [];
  function content(d: CoordinatorDraft, data: Page) {
    const c = d.config,
      def = data.defaults,
      pending = data.pending.id && !proposal;
    // The coordinator's own latest change, on every page but the one that lists them all.
    const recent =
      tab !== 6 && !review && edit === null
        ? data.changes?.find(
            (v) => v.by === 'coordinator' && v.canUndo && Date.now() - Date.parse(v.at) < 24 * 60 * 60 * 1000,
          )
        : undefined;
    const config = (patch: Partial<Config>) => setDraft({ ...d, config: { ...c, ...patch } });
    const back = () => {
      setEdit(null);
      setPicker('');
      setTry(null);
      setReview(false);
      setError('');
    };
    const machineName = (id: string | null) => {
      const r = data.computers.rows.find((v) => v.id === id);
      return r ? r.name + (r.available ? '' : ' · unavailable') : 'Unavailable';
    };
    const machines = [
      { value: 'default', label: 'Default computer · ' + machineName(data.computers.host) },
      { value: 'main', label: 'Main machine · ' + machineName(data.computers.main) },
      ...data.computers.rows.map((r) => ({ value: r.id, label: 'Pin to ' + machineName(r.id) })),
    ];
    const describe = (r: Rule) => {
      const m = r.agent ? r : c.fallback;
      return (
        (data.agents.find((a) => a.agentId === m.agent)?.models.find((v) => v.value === m.model)?.label ||
          m.model ||
          m.agent ||
          'Shared work settings') +
        ' ' +
        m.effort +
        '\n' +
        (machines.find((v) => v.value === (r.computer || c.fallback.computer || 'default'))?.label ?? 'Unavailable')
      );
    };
    const rule = edit === null ? undefined : (c.rules[edit] ?? c.fallback);
    const change = (patch: Partial<Rule>) => {
      if (edit === null || !rule) return;
      const next = { ...rule, ...patch };
      if (edit === c.rules.length) config({ fallback: next });
      else config({ rules: c.rules.map((r, i) => (i === edit ? next : r)) });
    };
    const agent = data.agents.find((a) => a.agentId === rule?.agent),
      model = agent?.models.find((m) => m.value === rule?.model);
    const move = (i: number, to: number) => {
      const list = [...c.rules];
      list.splice(to, 0, ...list.splice(i, 1));
      config({ rules: list });
      setEdit(to);
    };
    const part = def.sections.find((s) => s.id === section) ?? def.sections[0];
    const prompt = (key: 'extraRules' | 'customPrompt' | 'workerRules') => (
      <>
        {field(c[key] ?? def[key] ?? '', (v) => config({ [key]: v }))}
        {button('Use inherited text', () => config({ [key]: null }))}
      </>
    );
    return (
      <>
        {!review ? (
          <>
            <SettingsRowGroup>
              <PickerRow
                label="Section"
                sheetTitle="Control panel"
                options={destinations}
                value={tab}
                onChange={(i) => {
                  if (busy) return;
                  back();
                  setTab(i);
                  if (i === 7) {
                    setGuide('');
                    setWorker('');
                    void call('preview');
                  }
                }}
              />
              <View style={{ height: 1, marginLeft: 12, backgroundColor: P.ink(0.1) }} />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: picker === 'profiles' }}
                disabled={busy}
                onPress={() => setPicker(picker === 'profiles' ? '' : 'profiles')}
                style={({ pressed }) => [styles.row, styles.framed, pressed && styles.rowPressed]}
              >
                <Text style={styles.rowLabel}>Profiles</Text>
                <Text style={[styles.value, { flexShrink: 1 }]} numberOfLines={1}>
                  {c.profile || 'Save or switch'}
                </Text>
                <Text style={styles.chevron}>{picker === 'profiles' ? '⌃' : '›'}</Text>
              </Pressable>
            </SettingsRowGroup>
            {picker === 'profiles' ? (
              <>
                {label('Memory, goal, instructions and first message stay private.', true)}
                {Object.entries(data.profiles).map(([k, v]) =>
                  button(k, () => {
                    config(v);
                    back();
                    setTab(0);
                  }),
                )}
                {field(profile, setProfile, 'New profile name')}
                {button('Save profile', () => void call('saveProfile'))}
              </>
            ) : null}
          </>
        ) : null}
        {pending ? (
          <View style={[styles.card, { gap: 0, paddingBottom: 0 }]}>
            {label(
              data.pending.revision === data.revision
                ? 'Your coordinator suggested changes.'
                : 'Settings changed since this suggestion. It can no longer be applied.',
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }}>
              {!changes.length && data.pending.revision === data.revision
                ? action('Review suggestion', () => {
                    if (data.pending.draft) setDraft(data.pending.draft);
                    setProposal(true);
                    setReview(true);
                  })
                : null}
              {action('Dismiss suggestion', () => void call('dismiss'))}
            </View>
          </View>
        ) : null}
        {recent ? (
          <View style={[styles.card, { gap: 0, paddingBottom: 0 }]}>
            {label("Your coordinator's latest change: " + changeTitle(recent))}
            {action('See changes', () => {
              back();
              setTab(6);
            })}
          </View>
        ) : null}
        {review ? (
          <>
            <SectionHeader title={proposal ? 'Review agent changes' : 'Review changes'} />
            {changes.map((v, i) => (
              <View key={i}>{label(v)}</View>
            ))}
          </>
        ) : (
          <>
            {tab !== 0 || edit !== null ? <SectionHeader title={tabs[tab] ?? 'Coordinator'} /> : null}
            {tab === 0 ? (
              rule && edit !== null ? (
                <>
                  {edit < c.rules.length
                    ? field(rule.when, (when) => change({ when }), 'When the task is about…')
                    : label('Everything else')}
                  {menu(
                    'Agent',
                    [
                      { value: '', label: edit === c.rules.length ? 'Shared work settings' : 'Use Everything else' },
                      ...data.agents.map((a) => ({ value: a.agentId, label: a.name })),
                    ],
                    rule.agent,
                    (v) => change({ agent: v, model: '', effort: '' }),
                  )}
                  {agent
                    ? menu('Model', [{ value: '', label: 'Agent default' }, ...agent.models], rule.model, (v) =>
                        change({ model: v, effort: '' }),
                      )
                    : null}
                  {model?.efforts.length
                    ? menu('Effort', [{ value: '', label: 'Model default' }, ...model.efforts], rule.effort, (v) =>
                        change({ effort: v }),
                      )
                    : null}
                  {menu(
                    'Computer',
                    edit < c.rules.length ? [{ value: '', label: 'Use Everything else' }, ...machines] : machines,
                    rule.computer || (edit === c.rules.length ? 'default' : ''),
                    (computer) => change({ computer }),
                  )}
                  {label(
                    'Default follows this coordinator. Main follows Ghostex. A pinned computer stays fixed.',
                    true,
                  )}
                  {edit < c.rules.length ? (
                    <>
                      {edit > 0 ? button('Move up', () => move(edit, edit - 1)) : null}
                      {edit + 1 < c.rules.length ? button('Move down', () => move(edit, edit + 1)) : null}
                      {button('Remove rule', () => {
                        config({ rules: c.rules.filter((_, i) => i !== edit) });
                        back();
                      })}
                    </>
                  ) : null}
                  {button('Back to rules', back)}
                </>
              ) : (
                <>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Text accessibilityRole="header" style={[styles.cardLabel, { fontWeight: '600', paddingLeft: 4 }]}>
                      Thread rules
                    </Text>
                    {action('+ Add rule', () => {
                      config({ rules: [...c.rules, { when: '', agent: '', model: '', effort: '', computer: '' }] });
                      setEdit(c.rules.length);
                    })}
                  </View>
                  {picker === 'ask' ? (
                    <>
                      {field(ask, setAsk, 'What should your coordinator change?')}
                      {button('Add to chat', () => {
                        if (ask.trim()) {
                          onAsk(ask);
                          setOpen(false);
                          setAsk('');
                        }
                      })}
                    </>
                  ) : null}
                  {tryCase !== null
                    ? label('Choose a rule to preview. Implementation stays with the original designer.')
                    : null}
                  {[...c.rules, c.fallback].map((r, i) => (
                    <LinkRow
                      key={i}
                      title={i === c.rules.length ? 'Everything else' : i + 1 + '   ' + r.when}
                      description={describe(r)}
                      selected={i === tryCase}
                      onPress={() => {
                        if (busy) return;
                        if (tryCase === null) setEdit(i);
                        else setTry(i);
                      }}
                    />
                  ))}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 }}>
                    {action(tryCase === null ? 'Try a thread' : 'End preview', () =>
                      setTry(tryCase === null ? c.rules.length : null),
                    )}
                    {sessionId && !changes.length && !pending ? action('Ask agent', () => setPicker('ask')) : null}
                  </View>
                  {label(
                    'The first matching rule wins. Follow-ups stay in the same thread. Unavailable picks wait.',
                    true,
                  )}
                </>
              )
            ) : null}
            {tab === 1 ? (
              <>
                {label('Goal')}
                {field(d.goal, (goal) => setDraft({ ...d, goal }))}
                {label('Standing instructions')}
                {field(d.instructions, (instructions) => setDraft({ ...d, instructions }))}
              </>
            ) : null}
            {tab === 2 ? (
              <>
                {label('Private to this coordinator', true)}
                {d.memory.map((m, i) => (
                  <View key={i}>
                    {field(m, (v) => setDraft({ ...d, memory: d.memory.map((n, j) => (i === j ? v : n)) }))}
                    {button('Remove', () => setDraft({ ...d, memory: d.memory.filter((_, j) => i !== j) }))}
                  </View>
                ))}
                {button('+ Add memory', () => setDraft({ ...d, memory: [...d.memory, ''] }))}
              </>
            ) : null}
            {tab === 3 ? (
              <>
                {menu(
                  'Playbook',
                  [
                    { value: '', label: 'Inherit · ' + def.mode },
                    { value: 'ghostex', label: 'Ghostex' },
                    { value: 'custom', label: 'Custom coordinator' },
                  ],
                  c.mode,
                  (mode) => config({ mode }),
                )}
                {(c.mode || def.mode) === 'custom' ? (
                  prompt('customPrompt')
                ) : (
                  <>
                    {part ? (
                      <>
                        {menu(
                          'Section',
                          def.sections.map((s) => ({ value: s.id, label: s.label })),
                          part.id,
                          setSection,
                        )}
                        {field(c.sections[part.id] ?? part.body, (v) =>
                          config({ sections: { ...c.sections, [part.id]: v } }),
                        )}
                        {button('Restore section', () => {
                          const sections = { ...c.sections };
                          delete sections[part.id];
                          config({ sections });
                        })}
                      </>
                    ) : null}
                    {label('Additional rules')}
                    {prompt('extraRules')}
                  </>
                )}
              </>
            ) : null}
            {tab === 4 ? (
              <>
                {label(def.firstLine, true)}
                {sessionId
                  ? label('Already sent. ' + d.firstRequest)
                  : field(
                      d.firstRequest,
                      (firstRequest) => setDraft({ ...d, firstRequest }),
                      'First request · before the text in chat',
                    )}
              </>
            ) : null}
            {tab === 5 ? prompt('workerRules') : null}
            {tab === 6 ? (
              <>
                {(Object.keys(checks) as Check[]).map((k) => (
                  <View key={k}>
                    {menu(
                      checks[k],
                      [
                        { value: 'inherit', label: 'Inherit · ' + (def[k] ? 'On' : 'Off') },
                        { value: 'true', label: 'On' },
                        { value: 'false', label: 'Off' },
                      ],
                      String(c[k] ?? 'inherit'),
                      (v) => config({ [k]: v === 'inherit' ? null : v === 'true' }),
                    )}
                  </View>
                ))}
                {typeof def.freshChatRollover === 'boolean' ? (
                  <>
                    <SectionHeader title="Experimental" />
                    {menu(
                      'Fresh-chat rollover (Experimental)',
                      [
                        { value: 'false', label: def.freshChatRollover ? 'Off' : 'Off (default)' },
                        { value: 'true', label: 'On' },
                      ],
                      String(c.freshChatRollover ?? def.freshChatRollover),
                      (v) => {
                        const next = v === 'true';
                        config({
                          freshChatRollover: next === def.freshChatRollover ? null : next,
                        });
                      },
                    )}
                    {label(
                      "When this coordinator's chat gets long, it starts a fresh one instead of compacting. The fresh chat gets your last 15 or so messages, the open work items and its rules. Your earlier chat stays above a thin line, so you can still scroll up to it.",
                      true,
                    )}
                    {label(
                      "Why: compacting makes the agent read the whole chat again and write a summary of it. A fresh chat skips that, so it's faster, uses less of your plan and starts out small. If it can't start one, it compacts as usual. Off by default.",
                      true,
                    )}
                  </>
                ) : null}
                {data.changes?.length ? (
                  <>
                    <SectionHeader title="Recent changes" />
                    {data.changes.map((v) => (
                      <View key={v.number} style={[styles.card, { gap: 0 }]}>
                        {label(changeTitle(v))}
                        {label(changeDetail(v), true)}
                        {v.canUndo ? action('Undo', () => void undo(v.number)) : null}
                      </View>
                    ))}
                  </>
                ) : null}
              </>
            ) : null}
            {tab === 7 ? (
              <>
                {button(picker === 'worker' ? 'Show coordinator' : 'Show worker', () =>
                  setPicker(picker === 'worker' ? '' : 'worker'),
                )}
                {label(picker === 'worker' ? worker : [d.goal, d.instructions, guide].join('\n'))}
              </>
            ) : null}
          </>
        )}
      </>
    );
  }
  const edited = proposal || changes.length > 0;
  const triggerLabel = initial ? 'Control panel · Edited' : 'Control panel';
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={triggerLabel}
        accessibilityHint="Edit thread rules, profiles, memory and instructions"
        hitSlop={4}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          flexShrink: 0,
          gap: 5,
          height: 25,
          paddingHorizontal: 8,
          paddingVertical: 2,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: P.ink(0.1),
          backgroundColor: pressed ? P.ink(0.08) : 'transparent',
        })}
        onPress={() => {
          setOpen(true);
          setPage(undefined);
          void call('read');
        }}
      >
        <Glyph name="coordinator-crown-points" size={14} color={P.cardMuted} />
        {!iconOnly ? (
          <Text style={{ color: P.cardMuted, fontSize: 13, lineHeight: 19 }} numberOfLines={1}>
            {triggerLabel}
          </Text>
        ) : null}
      </Pressable>
      <Modal animationType="slide" presentationStyle="pageSheet" visible={open} onRequestClose={() => setOpen(false)}>
        <SafeAreaProvider>
          <ControlPanelPage>
            <View style={[READABLE_COLUMN, { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 8 }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close Control panel"
                onPress={() => setOpen(false)}
                style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}
              >
                <Glyph name="chevron-left" size={24} color={P.foreground} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={[styles.cardLabel, { fontSize: 18, fontWeight: '600' }]}>
                  Control panel
                </Text>
                <Caption>{sessionId ? 'Running coordinator' : 'New coordinator'}</Caption>
              </View>
            </View>
            <ScrollView
              ref={scroll}
              keyboardShouldPersistTaps="handled"
              style={READABLE_COLUMN}
              contentContainerStyle={[styles.list, { paddingTop: 0 }]}
            >
              {busy ? label('Working…') : null}
              {error ? (
                <>
                  {label(error)}
                  {button('Discard and reload', () => void call('read'))}
                </>
              ) : null}
              {page && draft ? content(draft, page) : null}
            </ScrollView>
            {page && draft && (review || edited) ? (
              <View
                style={[READABLE_COLUMN, { flexDirection: 'row', justifyContent: 'flex-end', padding: 12, gap: 8 }]}
              >
                {review ? (
                  <>
                    {button('Back', () => {
                      setReview(false);
                      setEdit(null);
                      setTry(null);
                      setPicker('');
                      setError('');
                    })}
                    {button(
                      sessionId ? 'Apply changes' : 'Use for launch',
                      () => void call(sessionId ? 'save' : 'validate'),
                      true,
                    )}
                  </>
                ) : (
                  <>
                    {button('Discard draft', () => {
                      setDraft(page.draft);
                      setProposal(false);
                      setEdit(null);
                      setPicker('');
                      setTry(null);
                      setError('');
                    })}
                    {!page.pending.id || proposal ? button('Review changes', () => setReview(true), true) : null}
                  </>
                )}
              </View>
            ) : null}
          </ControlPanelPage>
        </SafeAreaProvider>
      </Modal>
    </>
  );
}
