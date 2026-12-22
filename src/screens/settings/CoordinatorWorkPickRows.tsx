/**
 * Settings › Coordinators › Thread models on the phone: each kind of work is one row with its pick's agent logo,
 * model and effort that opens the chat's model sheet (`ModelMenuSheet.tsx`), as the Autopilot supervisor rows do
 * (`AutopilotSupervisorRows.tsx`). The computer projects the sheet over the agents that can start threads and saves a
 * pick into its shared coordinator setup (`/api/coordinatorWorkMenu`, server/src/server/coordinator_work_menu.rs in
 * the main repo); a pick's answer carries the page.
 *
 * CDXC:Coordinators 2026-12-08 SEE-ALSO: the user's decision ("show this picker everywhere in settings we show
 * ability to pick a model ... no need for 2 dropdowns") is in server/src/server/coordinator_work_menu.rs (main repo);
 * the desktop's rows are apps/desktop/src/app/window/settings_modal/tabs/coordinators/work_picker.rs.
 */

import { useCallback, useRef, useState } from 'react';

import { openAgentClisScreen } from '../../agents/missingAgent';
import type { JsonRecord } from '../../chat/native/composer/json';
import { ModelMenuSheet } from '../../chat/native/composer/ModelMenuSheet';
import type { UserAction } from '../../chat/rust/actions';
import { chatMachineLink } from '../../chat/rust/machine-link';
import type { MachineRecord } from '../../machines/store';
import { modelPickerOpened } from './modelPickerOpened';
import { favorites, PickRow, toggleFavorite } from './AutopilotSupervisorRows';

const CALL_TIMEOUT_MS = 15_000;

/** A kind of work as the page sends it, and its row's title. */
export type WorkKind = { kind: 'large' | 'focused' | 'simple'; title: string };
/** A saved pick as the computer's setup keeps it. */
export type WorkPickLabels = {
  agent: string;
  agentLabel?: string;
  model: string;
  modelLabel?: string;
  effort: string;
  effortLabel?: string;
};

type MenuView = { tab: string | null; query: string; legacyOpen: boolean };

/** "Claude" for "Claude CLI". */
function agentName(name: string): string {
  return name.endsWith(' CLI') ? name.slice(0, -4) : name;
}

/** How a pick reads on its row: "Opus 5.5 · High", or the agent's name when it starts on its own model. */
function pickLabel(pick: WorkPickLabels): string {
  const model = pick.modelLabel ?? '';
  const effort = pick.effortLabel ?? '';
  if (model === '') return agentName(pick.agentLabel ?? pick.agent);
  return effort === '' ? model : `${model} · ${effort}`;
}

export function CoordinatorWorkPickRows({
  machine,
  kinds,
  picks,
  icons,
  onView,
  onError,
}: {
  machine: MachineRecord;
  kinds: readonly WorkKind[];
  /** Each kind's saved pick, in `kinds` order. */
  picks: (WorkPickLabels | undefined)[];
  /** Each agent id's logo name. */
  icons: Record<string, string>;
  /** A pick's answer: the page's new state. */
  onView: (page: unknown) => void;
  onError: (message: string) => void;
}) {
  const [kind, setKind] = useState<WorkKind['kind'] | null>(null);
  const [menu, setMenu] = useState<JsonRecord | null>(null);
  const view = useRef<MenuView>({ tab: null, query: '', legacyOpen: false });
  /** Only the latest menu read lands. */
  const reads = useRef(0);
  /** The tab the computer was told is open (`modelPickerOpened`). */
  const told = useRef<string | null>(null);

  const rpc = useCallback(
    async (params: Record<string, unknown>): Promise<unknown> => {
      const answer = await chatMachineLink(machine).rpc('coordinatorWorkMenu', params, CALL_TIMEOUT_MS);
      if (answer.error !== null) throw new Error(answer.error.message);
      return answer.result;
    },
    [machine],
  );

  const params = useCallback(
    async (op: string, which: WorkKind['kind']) => ({
      op,
      kind: which,
      tab: view.current.tab,
      query: view.current.query,
      legacyOpen: view.current.legacyOpen,
      favorites: await favorites(),
    }),
    [],
  );

  /** The latest `read`, for the read that runs once the computer has the agent's new list. */
  const readRef = useRef<(which: WorkKind['kind']) => Promise<boolean>>(async () => false);
  const read = useCallback(
    async (which: WorkKind['kind']): Promise<boolean> => {
      const id = ++reads.current;
      try {
        const answer = (await rpc(await params('menu', which))) as JsonRecord | null;
        if (id !== reads.current) return false;
        const next = answer?.menu;
        if (next === null || typeof next !== 'object') {
          onError('Ghostex has no model lineup yet.');
          return false;
        }
        setMenu(next as JsonRecord);
        modelPickerOpened(machine, next as JsonRecord, told, () => void readRef.current(which));
        return true;
      } catch (error) {
        if (id === reads.current) onError(error instanceof Error ? error.message : String(error));
        return false;
      }
    },
    [machine, rpc, params, onError],
  );
  readRef.current = read;

  const open = async (which: WorkKind['kind']): Promise<void> => {
    view.current = { tab: null, query: '', legacyOpen: false };
    told.current = null;
    // The sheet closes itself without a menu, so it opens once the first one is in.
    if (await read(which)) setKind(which);
  };

  const close = useCallback(() => {
    setKind(null);
    setMenu(null);
    told.current = null;
    reads.current += 1;
  }, []);

  const pick = useCallback(
    async (which: WorkKind['kind'], change: Record<string, unknown>, closes: boolean): Promise<void> => {
      if (closes) close();
      try {
        const answer = (await rpc({ ...(await params('pick', which)), ...change })) as JsonRecord | null;
        if (answer?.page !== null && typeof answer?.page === 'object') onView(answer.page);
        if (!closes) await read(which);
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      }
    },
    [close, rpc, params, onView, onError, read],
  );

  const dispatch = useCallback(
    (action: UserAction): void => {
      if (kind === null) return;
      const record = action as unknown as JsonRecord & { type: string };
      switch (record.type) {
        case 'modelMenuView': {
          const next = { ...view.current };
          if ('tab' in record) next.tab = typeof record.tab === 'string' ? record.tab : null;
          if (typeof record.query === 'string') next.query = record.query;
          if (typeof record.legacyOpen === 'boolean') next.legacyOpen = record.legacyOpen;
          // Another tab starts with the Legacy models shut, as on the desktop card.
          if (next.tab !== view.current.tab) next.legacyOpen = false;
          view.current = next;
          void read(kind);
          return;
        }
        case 'modelMenuPick':
          void pick(
            kind,
            { key: record.key, ...(typeof record.effort === 'string' ? { effort: record.effort } : {}) },
            true,
          );
          return;
        case 'modelMenuTrait':
          void pick(kind, { trait: { id: record.id, value: record.value } }, false);
          return;
        case 'modelMenuFavorite':
          if (typeof record.key === 'string') void toggleFavorite(record.key).then(() => read(kind));
          return;
        case 'openAgentSettings':
          close();
          openAgentClisScreen(machine.id);
          return;
        default:
          return;
      }
    },
    [kind, read, pick, close, machine.id],
  );

  return (
    <>
      {kinds.map((entry, index) => {
        const saved = picks[index];
        return (
          <PickRow
            key={entry.kind}
            title={entry.title}
            description="The agent, model and effort its threads start on."
            label={
              saved === undefined
                ? null
                : {
                    agent: saved.agent,
                    agentName: agentName(saved.agentLabel ?? saved.agent),
                    icon: icons[saved.agent] || saved.agent,
                    model: saved.modelLabel ?? saved.model,
                    effort: saved.effortLabel ?? null,
                    label: pickLabel(saved),
                  }
            }
            onPress={() => void open(entry.kind)}
          />
        );
      })}
      <ModelMenuSheet
        menu={menu}
        visible={kind !== null}
        ownProvider=""
        onClose={close}
        dispatch={dispatch}
        applyLabel="Use this model"
      />
    </>
  );
}
