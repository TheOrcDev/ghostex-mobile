/**
 * What the Sessions screen does for the GBots list (contract/gbots.ts): opening a bot's main chat (making it when it
 * has none), the bot's long-press menu (New Chat, Call (voice/gbotCall.ts), Pin, Pause, Clear Chat, Change Face, GBot
 * Settings, Memory, Department, Computer, Remove GBot), the + button's long press (New GBot, Import Team, Export Team),
 * a department's (Department Settings, Remove Department), the confirms, GBot Settings and the New GBot form. Persona
 * edits run as `ghostex gbots` commands on the bot's computer; the list's own ops (pin, pause, face, main chat) go
 * through `/api/gbots` (gbotLook.ts). Kept out of SessionsScreen.tsx, which only wires it in.
 *
 * CDXC:GBots 2026-12-10 SEE-ALSO: the DECISION in contract/gbots.ts (the menus' rows), the desktop's menu
 * (apps/desktop/src/app/native_sidebar/gbots_rows.rs `gbot_menu`).
 */

import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useCallback, useState, type ReactElement } from 'react';

import ConfirmDialog from '../../components/common/ConfirmDialog';
import { reportMissingAgentError } from '../../agents/missingAgent';
import ContextMenu, { type ContextMenuItem, type MenuAnchor } from '../../components/sessions/ContextMenu';
import { runGhostexCli } from '../../components/sessions/cli';
import { GbotGhost } from '../../components/sessions/GbotFace';
import {
  BookGlyph,
  CrewGlyph,
  DownloadGlyph,
  FileExportGlyph,
  HeadsetGlyph,
  MachinesGlyph,
  PinnedGlyph,
  PinnedOffGlyph,
  PlayGlyph,
  PlusGlyph,
  RefreshGlyph,
  SettingsGlyph,
  SleepGlyph,
  TrashGlyph,
} from '../../components/sessions/icons';
import {
  gbotsCreateCommand,
  gbotsDepartmentRemoveCommand,
  gbotsListCommand,
  gbotsNewChatCommand,
  gbotsPresetsCommand,
  gbotsRemoveCommand,
  gbotsTeamPreviewCommand,
} from '../../commands/ghostexCli';
import { parseGbotPresets, parseTeamPreview, type GbotPreset } from '../../contract/gbotTeam';
import { gbotMainSession, gbotMenuSubtitle, parseGbotNewChat, type GbotRowModel, type GbotsDepartmentModel } from '../../contract/gbots';
import type { GhostexSession } from '../../contract/mobileSummary';
import { useInventoryStore } from '../../inventory/store';
import type { MachineRecord } from '../../machines/store';
import { useAppearance } from '../../theme/useAppearance';
import { callGbot, gbotRowCall } from '../../voice/gbotCall';
import { chatOfAnswer, gbotsOp, openGbotMain } from './gbotLook';
import GbotSettingsHost from './GbotSettingsHost';
import GbotTeamSheet, { type GbotTeamSheetProps } from './GbotTeamSheet';
import type { GbotSettingsTab } from './GbotSettingsSheet';
import NewGbotSheet from './NewGbotSheet';

/** A GBot's add waits for the user's approval on the computer or phone (the CLI waits for it). */
const CREATE_TIMEOUT_MS = 5 * 60 * 1000;

type GbotRef = { botId: string; name: string };

export type GbotsScreenDeps = {
  machineById: (machineId: string) => MachineRecord | null;
  /** Opens a session the computer just created, as Chief's New Chat does. */
  attachCreated: (
    target: MachineRecord,
    sessionId: string,
    chatLaunch?: undefined,
    options?: { projectId?: string },
  ) => Promise<void>;
  /** Opens a session the list already has, as a tap on its row does. */
  openSession: (target: MachineRecord, session: GhostexSession) => Promise<void>;
  refreshMachine: (target: MachineRecord) => Promise<void> | void;
  setProgress: (message: string | null) => void;
  setTransientStatus: (message: string | null, options?: { title?: string; error?: boolean }) => void;
  /** Opens the voice screen (a GBot's Call). */
  showVoice: () => void;
};

export function useGbots(deps: GbotsScreenDeps) {
  const { machineById, attachCreated, openSession, refreshMachine, setProgress, setTransientStatus, showVoice } = deps;
  const appearance = useAppearance();
  const [menu, setMenu] = useState<{
    title: string;
    subtitle?: string;
    items: ContextMenuItem[];
    anchor?: MenuAnchor;
  } | null>(null);
  const [removing, setRemoving] = useState<{ target: MachineRecord; bot: GbotRef } | null>(null);
  const [settings, setSettings] = useState<{ target: MachineRecord; bot: GbotRef; tab?: GbotSettingsTab } | null>(null);
  const [adding, setAdding] = useState<MachineRecord | null>(null);
  const [clearing, setClearing] = useState<{ target: MachineRecord; bot: GbotRef } | null>(null);
  const [team, setTeam] = useState<{ target: MachineRecord; start: GbotTeamSheetProps['start'] } | null>(null);

  const failed = useCallback(
    (title: string, error: unknown): void =>
      setTransientStatus(error instanceof Error ? error.message : String(error), { title, error: true }),
    [setTransientStatus],
  );

  const newChat = useCallback(
    async (target: MachineRecord, bot: GbotRef): Promise<void> => {
      setMenu(null);
      setProgress(`Opening a chat with ${bot.name}…`);
      try {
        const result = await runGhostexCli(target, gbotsNewChatCommand(bot.botId));
        setProgress(null);
        const chat = parseGbotNewChat(result.json);
        if (chat !== null) await attachCreated(target, chat.sessionId);
        void refreshMachine(target);
      } catch (error) {
        setProgress(null);
        if (reportMissingAgentError(target.id, error)) return;
        failed('Chat not opened', error);
      }
    },
    [attachCreated, failed, refreshMachine, setProgress],
  );

  /** Opens a chat the computer answered with (`openMain`, `clearMain`). */
  const openAnswered = useCallback(
    async (target: MachineRecord, chat: { projectId: string; sessionId: string } | null): Promise<void> => {
      if (chat === null) return;
      await attachCreated(target, chat.sessionId, undefined, {
        projectId: chat.projectId.length > 0 ? chat.projectId : undefined,
      });
      void refreshMachine(target);
    },
    [attachCreated, refreshMachine],
  );

  /** A tap on a bot: its main chat, made (`openMain`) when it has none. */
  const openMain = useCallback(
    (machineId: string, bot: GbotRef, main: GhostexSession | null): void => {
      const target = machineById(machineId);
      if (target === null) return;
      if (main !== null) {
        void openSession(target, main);
        return;
      }
      setProgress(`Opening your chat with ${bot.name}…`);
      openGbotMain(target, bot.botId).then(
        async (chat) => {
          setProgress(null);
          await openAnswered(target, chat);
        },
        () => {
          setProgress(null);
          // A computer from before the GBots list has no main chat: a new chat stands in.
          void newChat(target, bot);
        },
      );
    },
    [machineById, newChat, openAnswered, openSession, setProgress],
  );

  /** Pin, Pause and Clear Chat: one `/api/gbots` op, then the list reads the computer again. */
  const lookOp = useCallback(
    async (
      target: MachineRecord,
      params: Record<string, unknown>,
      failure: string,
    ): Promise<Record<string, unknown> | null> => {
      try {
        const answer = await gbotsOp(target, params);
        void refreshMachine(target);
        return answer;
      } catch (error) {
        failed(failure, error);
        return null;
      }
    },
    [failed, refreshMachine],
  );

  const clearMain = useCallback(
    async (target: MachineRecord, bot: GbotRef): Promise<void> => {
      setProgress(`Clearing your chat with ${bot.name}…`);
      const answer = await lookOp(target, { op: 'clearMain', bot: bot.botId }, 'Chat not cleared');
      setProgress(null);
      if (answer !== null) await openAnswered(target, chatOfAnswer(answer));
    },
    [lookOp, openAnswered, setProgress],
  );

  const remove = useCallback(
    async (target: MachineRecord, bot: GbotRef): Promise<void> => {
      setProgress(`Removing ${bot.name}…`);
      try {
        await runGhostexCli(target, gbotsRemoveCommand(bot.botId));
        setProgress(null);
        setTransientStatus(`Its chats are closed and its folder is in the Trash.`, { title: `${bot.name} removed` });
        void refreshMachine(target);
      } catch (error) {
        setProgress(null);
        failed('GBot not removed', error);
      }
    },
    [failed, refreshMachine, setProgress, setTransientStatus],
  );

  const removeDepartment = useCallback(
    async (target: MachineRecord, department: GbotsDepartmentModel): Promise<void> => {
      setProgress(`Removing ${department.name}…`);
      try {
        await runGhostexCli(target, gbotsDepartmentRemoveCommand(department.departmentId));
        setProgress(null);
        setTransientStatus('Its GBots stay, in no department.', { title: `${department.name} removed` });
        void refreshMachine(target);
      } catch (error) {
        setProgress(null);
        failed('Department not removed', error);
      }
    },
    [failed, refreshMachine, setProgress, setTransientStatus],
  );

  const refOf = (row: GbotRowModel): GbotRef => ({ botId: row.bot.id, name: row.bot.name });
  const iconColor = appearance.foreground;

  /** Long press on a bot: the desktop's menu (gbots_rows.rs `gbot_menu`); its next run in the quiet line under the title. */
  const openBotMenu = useCallback(
    (machineId: string, row: GbotRowModel, anchor?: MenuAnchor): void => {
      const target = machineById(machineId);
      if (target === null) return;
      const bot = refOf(row);
      const paused = row.bot.paused === true;
      const pinned = row.bot.pinned === true;
      const call = gbotRowCall(
        target,
        useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary,
        row.bot,
      );
      const openSettings = (tab?: GbotSettingsTab) => (): void => {
        setMenu(null);
        setSettings({ target, bot, tab });
      };
      setMenu({
        title: row.bot.title.length > 0 ? `${row.bot.name} · ${row.bot.title}` : row.bot.name,
        subtitle: gbotMenuSubtitle(row.bot),
        anchor,
        items: [
          {
            kind: 'item',
            key: 'gbot-new-chat',
            label: 'New Chat',
            icon: <PlusGlyph size={14} color={iconColor} />,
            disabled: paused,
            onPress: () => void newChat(target, bot),
          },
          ...(call.kind === 'hidden'
            ? []
            : [
                {
                  kind: 'item' as const,
                  key: 'gbot-call',
                  label: 'Call',
                  icon: <HeadsetGlyph size={14} color={iconColor} />,
                  ...(call.kind === 'elsewhere' ? { disabled: true, info: call.why } : {}),
                  onPress: () => {
                    setMenu(null);
                    callGbot(target, bot, null, showVoice);
                  },
                },
              ]),
          {
            kind: 'item',
            key: 'gbot-pin',
            label: pinned ? 'Unpin' : 'Pin',
            icon: pinned ? <PinnedOffGlyph size={14} color={iconColor} /> : <PinnedGlyph size={14} color={iconColor} />,
            onPress: () => {
              setMenu(null);
              void lookOp(
                target,
                { op: 'pin', bot: bot.botId, pinned: !pinned },
                pinned ? 'Not unpinned' : 'Not pinned',
              );
            },
          },
          {
            kind: 'item',
            key: 'gbot-pause',
            label: paused ? 'Resume' : 'Pause',
            icon: paused ? <PlayGlyph size={14} color={iconColor} /> : <SleepGlyph size={14} color={iconColor} />,
            onPress: () => {
              setMenu(null);
              void lookOp(
                target,
                { op: 'pause', bot: bot.botId, paused: !paused },
                paused ? 'Not resumed' : 'Not paused',
              );
            },
          },
          {
            kind: 'item',
            key: 'gbot-clear',
            label: 'Clear Chat',
            icon: <RefreshGlyph size={14} color={iconColor} />,
            disabled: paused,
            onPress: () => {
              setMenu(null);
              setClearing({ target, bot });
            },
          },
          {
            kind: 'item',
            key: 'gbot-face',
            label: 'Change Face',
            icon: <GbotGhost color={iconColor} size={14} features={false} />,
            onPress: openSettings('profile'),
          },
          { kind: 'separator', key: 'gbot-settings-separator' },
          {
            kind: 'item',
            key: 'gbot-settings',
            label: 'GBot Settings',
            icon: <SettingsGlyph size={14} color={iconColor} />,
            onPress: openSettings(),
          },
          {
            kind: 'item',
            key: 'gbot-memory',
            label: 'Memory',
            icon: <BookGlyph size={14} color={iconColor} />,
            onPress: openSettings('memory'),
          },
          {
            kind: 'item',
            key: 'gbot-department',
            label: 'Department',
            icon: <CrewGlyph size={14} color={iconColor} />,
            onPress: openSettings('department'),
          },
          {
            kind: 'item',
            key: 'gbot-computer',
            label: 'Computer',
            icon: <MachinesGlyph size={14} color={iconColor} />,
            onPress: openSettings('computer'),
          },
          { kind: 'separator', key: 'gbot-remove-separator' },
          {
            kind: 'item',
            key: 'gbot-remove',
            label: 'Remove GBot',
            destructive: true,
            icon: <TrashGlyph size={14} color={appearance.danger} />,
            onPress: () => {
              setMenu(null);
              setRemoving({ target, bot });
            },
          },
        ],
      });
    },
    [appearance.danger, iconColor, lookOp, machineById, newChat, showVoice],
  );

  /** The New GBot row, for the + button's long-press menu. */
  const newGbotItem = useCallback(
    (target: MachineRecord, close: () => void): ContextMenuItem => ({
      kind: 'item',
      key: 'gbots-new',
      label: 'New GBot',
      icon: <PlusGlyph size={14} color={iconColor} />,
      onPress: () => {
        close();
        setAdding(target);
      },
    }),
    [iconColor],
  );

  /** New GBot's Start from: the presets of the computer it is added on. */
  const loadPresets = useCallback(async (): Promise<GbotPreset[]> => {
    if (adding === null) return [];
    const result = await runGhostexCli(adding, gbotsPresetsCommand());
    return parseGbotPresets(result.json);
  }, [adding]);

  /** Import Team: a file from the phone, previewed on the computer before anything is added. */
  const importTeam = useCallback(
    async (target: MachineRecord): Promise<void> => {
      setMenu(null);
      const picked = await DocumentPicker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true });
      const asset = picked.canceled ? undefined : picked.assets[0];
      if (asset === undefined) return;
      setProgress('Reading the team file…');
      try {
        const file = new File(asset.uri);
        let fileBase64: string;
        try {
          fileBase64 = await file.base64();
        } finally {
          // The picker supplied a cache copy, never the document provider's original file.
          file.delete();
        }
        const result = await runGhostexCli(target, gbotsTeamPreviewCommand(fileBase64));
        setProgress(null);
        const preview = parseTeamPreview(result.json);
        if (preview === null) throw new Error('The computer did not answer with a preview.');
        setTeam({ target, start: { kind: 'import', fileBase64, preview } });
      } catch (error) {
        setProgress(null);
        failed('Team file not read', error);
      }
    },
    [failed, setProgress],
  );

  /** Export Team: the GBots and departments to pick from, then the sheet. */
  const exportTeam = useCallback(
    async (target: MachineRecord): Promise<void> => {
      setMenu(null);
      setProgress('Reading your GBots…');
      try {
        const result = await runGhostexCli(target, gbotsListCommand());
        setProgress(null);
        const rows = (key: string, id: string): { id: string; name: string }[] =>
          (Array.isArray(result.json?.[key]) ? (result.json[key] as Record<string, unknown>[]) : []).map((row) => ({
            id: String(row[id] ?? ''),
            name: String(row.name ?? ''),
          }));
        setTeam({
          target,
          start: { kind: 'export', bots: rows('bots', 'botId'), departments: rows('departments', 'departmentId') },
        });
      } catch (error) {
        setProgress(null);
        failed('Export Team did not open', error);
      }
    },
    [failed, setProgress],
  );

  /** Long press on the GBots list's + button. */
  const openHeadingMenu = useCallback(
    (machineId: string): void => {
      const target = machineById(machineId);
      if (target === null) return;
      setMenu({
        title: 'GBots',
        items: [
          newGbotItem(target, () => setMenu(null)),
          { kind: 'separator', key: 'gbots-team-separator' },
          {
            kind: 'item',
            key: 'gbots-import-team',
            label: 'Import Team',
            icon: <DownloadGlyph size={14} color={iconColor} />,
            onPress: () => void importTeam(target),
          },
          {
            kind: 'item',
            key: 'gbots-export-team',
            label: 'Export Team',
            icon: <FileExportGlyph size={14} color={iconColor} />,
            onPress: () => void exportTeam(target),
          },
        ],
      });
    },
    [exportTeam, iconColor, importTeam, machineById, newGbotItem],
  );

  /** Long press on a department's sub-heading: its settings open in its lead's (or first GBot's) GBot Settings. */
  const openDepartmentMenu = useCallback(
    (machineId: string, department: GbotsDepartmentModel): void => {
      const target = machineById(machineId);
      if (target === null) return;
      const first = department.bots[0];
      const items: ContextMenuItem[] = [];
      if (first !== undefined) {
        items.push(
          {
            kind: 'item',
            key: 'gbots-department-settings',
            label: 'Department Settings',
            icon: <CrewGlyph size={14} color={iconColor} />,
            onPress: () => {
              setMenu(null);
              setSettings({ target, bot: refOf(first), tab: 'department' });
            },
          },
          { kind: 'separator', key: 'gbots-department-separator' },
        );
      }
      items.push({
        kind: 'item',
        key: 'gbots-department-remove',
        label: 'Remove Department',
        destructive: true,
        confirm: true,
        icon: <TrashGlyph size={14} color={appearance.danger} />,
        onPress: () => {
          setMenu(null);
          void removeDepartment(target, department);
        },
      });
      setMenu({ title: department.name, items });
    },
    [appearance.danger, iconColor, machineById, removeDepartment],
  );

  const overlays: ReactElement = (
    <>
      {menu !== null ? (
        <ContextMenu
          visible
          title={menu.title}
          subtitle={menu.subtitle}
          items={menu.items}
          rowAnchor={menu.anchor}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {removing !== null ? (
        <ConfirmDialog
          visible
          title={`Remove ${removing.bot.name}?`}
          body="Its chats close and its folder goes to the Trash."
          confirmLabel="Remove GBot"
          destructive
          onConfirm={() => {
            const pending = removing;
            setRemoving(null);
            void remove(pending.target, pending.bot);
          }}
          onCancel={() => setRemoving(null)}
        />
      ) : null}
      {clearing !== null ? (
        <ConfirmDialog
          visible
          title={`Clear your chat with ${clearing.bot.name}?`}
          body="This chat closes and a fresh one starts. What it remembers stays."
          confirmLabel="Clear Chat"
          onConfirm={() => {
            const pending = clearing;
            setClearing(null);
            void clearMain(pending.target, pending.bot);
          }}
          onCancel={() => setClearing(null)}
        />
      ) : null}
      {settings !== null ? (
        <GbotSettingsHost
          target={settings.target}
          botId={settings.bot.botId}
          name={settings.bot.name}
          initialTab={settings.tab}
          onChanged={() => void refreshMachine(settings.target)}
          onClose={() => setSettings(null)}
          onSaved={(name) => {
            setTransientStatus('Chats opened from now on start with the changes.', { title: `${name} saved` });
            void refreshMachine(settings.target);
          }}
        />
      ) : null}
      {team !== null ? (
        <GbotTeamSheet
          target={team.target}
          start={team.start}
          onChanged={() => void refreshMachine(team.target)}
          onClose={() => setTeam(null)}
        />
      ) : null}
      {adding !== null ? (
        <NewGbotSheet
          loadPresets={loadPresets}
          onCreate={async (fields) => {
            const target = adding;
            const result = await runGhostexCli(target, gbotsCreateCommand(fields), { timeoutMs: CREATE_TIMEOUT_MS });
            setAdding(null);
            void refreshMachine(target);
            // "when i start a new bot it should send me a message": it says hello in its main chat, which opens.
            const created = result.json?.bot;
            const fieldsOf =
              typeof created === 'object' && created !== null ? (created as Record<string, unknown>) : {};
            const botId = String(fieldsOf.botId ?? fieldsOf.id ?? '');
            const chat = botId.length > 0 ? await openGbotMain(target, botId, true).catch(() => null) : null;
            if (chat !== null) {
              await openAnswered(target, chat);
              return;
            }
            setTransientStatus('Tap it in GBots to chat, or long-press it for its settings.', {
              title: `${fields.name} added`,
            });
          }}
          onCancel={() => setAdding(null)}
        />
      ) : null}
    </>
  );

  return {
    openBot: (machineId: string, row: GbotRowModel): void =>
      openMain(machineId, refOf(row), row.main?.session ?? null),
    /** A bot the search found (search/groups.ts). */
    openFoundBot: (machineId: string, bot: GbotRef): void => {
      const summary = useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary;
      openMain(machineId, bot, summary == null ? null : gbotMainSession(summary, bot.botId));
    },
    openBotMenu,
    openHeadingMenu,
    openDepartmentMenu,
    newGbot: (machineId: string): void => {
      const target = machineById(machineId);
      if (target !== null) setAdding(target);
    },
    overlays,
  };
}
