/**
 * Ghostex CLI command builders. Mirrors the Android reference implementation
 * (GhostexSshCommandBuilder) and docs/specs/sessions-drawer.md §§3,5,6:
 * single-quote shell quoting with `'"'"'` escaping and a login-shell
 * wrapper (`loginShellCommand`) so remote commands see the user's PATH.
 */

import type { QuickActionScope } from '../contract/mobileSummary';

/** Single-quote `value` for POSIX shells, escaping embedded quotes as `'"'"'`. */
export function shellQuote(value: string): string {
  if (value.length === 0) return "''";
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

/**
 * CDXC:Cli 2026-09-30 WHY:
 * The desktop app writes the `ghostex` wrapper into /opt/homebrew/bin, /usr/local/bin or ~/.local/bin (the Homebrew cask links it into its own bin), but a non-interactive SSH login shell on macOS often has neither Homebrew's bin nor ~/.local/bin on PATH, so every phone command failed with "ghostex: command not found" (GitHub PR #181). Those folders are appended after the user's own PATH, so a `ghostex` the user put earlier still wins; the desktop's installer is left alone because moving the public wrapper would break the terminal command instead.
 * SEE-ALSO: `gpui_common_cli_install_dirs` in apps/desktop/src/app/helpers/os_cli/cli_install.rs, the folders the desktop installs into.
 */
const GHOSTEX_CLI_PATH_FALLBACK = '$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin';

/**
 * Run a POSIX `sh` command with the environment of the account's login shell.
 *
 * CDXC:RemoteMachines 2026-11-24 WHY:
 * Every command the phone sends is POSIX sh (`case … esac`, `${VAR:-}`, `while … do`), but it used to run as `"$SHELL" -lc '<command>'`, so on a computer whose login shell is fish the photo upload failed with "fish: 'case' builtin not inside of switch block" and only one-line commands worked. The login shell still starts first so its PATH and config-file variables are kept, then hands the command to /bin/sh. The command travels in an environment variable because fish and sh pass `-c` arguments differently; sh `eval`s it so each process holds one copy (a second copy in argv could pass macOS's 1 MB argument limit for a long chat message), and unsets it first so the terminals the phone opens don't inherit it.
 */
export function loginShellCommand(remoteCommand: string): string {
  const script = `unset GHOSTEX_SH_COMMAND; export PATH="$PATH:${GHOSTEX_CLI_PATH_FALLBACK}"; ${remoteCommand}`;
  return `env GHOSTEX_SH_COMMAND=${shellQuote(script)} "$SHELL" -lc 'exec /bin/sh -c "eval \\"\\$GHOSTEX_SH_COMMAND\\""'`;
}

function requireId(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`Ghostex ${label} is required.`);
  return trimmed;
}

/**
 * Positional CLI arguments are parsed by the Rust CLI before gxserver ever
 * sees them, and anything starting with `-` is read as a flag there. Reject
 * those at the command boundary instead of shipping a value that would be
 * silently reinterpreted.
 */
function requirePositional(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`Ghostex ${label} is required.`);
  if (trimmed.startsWith('-')) throw new Error(`Ghostex ${label} must not start with "-".`);
  return trimmed;
}

function positiveIntegerFlag(name: string, value: number | undefined, label: string): string {
  if (value === undefined) return '';
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Ghostex ${label} must be a positive whole number of milliseconds.`);
  }
  return ` ${name} ${value}`;
}

function projectFlag(projectId?: string): string {
  const trimmed = projectId === undefined ? '' : projectId.trim();
  return trimmed.length === 0 ? '' : ` --project-id ${shellQuote(trimmed)}`;
}

/**
 * Older computers ignore `--recent-preview` and send full history. Only a summary with
 * `moreRecentProjects` triggers another read when the sheet opens. A computer whose Ghostex predates
 * `--icon-refs` ignores the flag and sends its icons in the list as before; a newer one sends a ref per icon, which
 * `projectIconsCommand` resolves once (src/inventory/projectIcons.ts). `--chosen-icon-refs` is the same for the icons
 * chosen in Edit Project, for a computer that knows it.
 */
export function sessionsListCommand(): string {
  return 'ghostex sessions --json --mobile-summary --icon-refs --chosen-icon-refs --recent-preview';
}

/** The pictures behind icon refs a summary named: `ghostex sessions --json --project-icons <ref,…>`. */
export function projectIconsCommand(refs: readonly string[]): string {
  const clean = refs.filter((ref) => /^[0-9a-f]{8,64}$/u.test(ref));
  return `ghostex sessions --json --project-icons ${shellQuote(clean.join(','))}`;
}

/** Attach: `ghostex attach --session-id <id> [--project-id <id>]`. */
export function attachCommand(sessionId: string, projectId?: string): string {
  return `ghostex attach --session-id ${shellQuote(requireId(sessionId, 'session id'))}${projectFlag(projectId)}`;
}

export type SessionAction =
  | 'focus'
  | 'wake'
  | 'sleep'
  | 'kill'
  | 'acknowledge-session-attention'
  | 'mark-session-unread';

/**
 * Lifecycle/focus actions: `ghostex <action> --session-id <id> [--project-id <id>] --json`.
 * Validated at the command boundary so UI changes can never send arbitrary
 * remote commands.
 */
export function sessionActionCommand(action: SessionAction, sessionId: string, projectId?: string): string {
  const supported: readonly SessionAction[] = [
    'focus',
    'wake',
    'sleep',
    'kill',
    'acknowledge-session-attention',
    'mark-session-unread',
  ];
  if (!supported.includes(action)) {
    throw new Error(`Unsupported Ghostex session action: ${action as string}`);
  }
  return `ghostex ${action} --session-id ${shellQuote(requireId(sessionId, 'session id'))}${projectFlag(projectId)} --json`;
}

export function focusSessionCommand(sessionId: string, projectId?: string): string {
  return sessionActionCommand('focus', sessionId, projectId);
}

export function wakeSessionCommand(sessionId: string, projectId?: string): string {
  return sessionActionCommand('wake', sessionId, projectId);
}

export function sleepSessionCommand(sessionId: string, projectId?: string): string {
  return sessionActionCommand('sleep', sessionId, projectId);
}

/**
 * Kill, naming the phone's door (`phone.sessionMenu`, `phone.closeBelow`, …) so the computer's
 * gxserver log says where the close came from (CDXC:Sessions 2026-11-02 in the main repo's
 * server/src/session_close_log.rs). `--close-source=` is the `=` form on purpose: a computer whose
 * CLI predates the flag ignores it instead of reading its value as a session selector.
 */
export function killSessionCommand(sessionId: string, projectId?: string, closeSource?: string): string {
  const command = sessionActionCommand('kill', sessionId, projectId);
  if (closeSource === undefined) return command;
  if (!/^phone\.[A-Za-z]+$/.test(closeSource)) throw new Error(`Unsupported close source: ${closeSource}`);
  return command.replace(/ --json$/, ` --close-source=${closeSource} --json`);
}

/** Rename: `ghostex rename-session --session-id <id> [--project-id <id>] --title=<title> --json`. */
export function renameSessionCommand(sessionId: string, title: string, projectId?: string): string {
  return (
    `ghostex rename-session --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    `${projectFlag(projectId)} --title=${shellQuote(title)} --json`
  );
}

/** Edit Project's name: `ghostex rename-project --project-id <id> --new-name=<name> --json` (its name in Ghostex only). */
export function renameProjectCommand(projectId: string, name: string): string {
  return (
    `ghostex rename-project --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    ` --new-name=${shellQuote(requireId(name, 'project name'))} --json`
  );
}

/** The icon chosen in Edit Project; `color` is "#rrggbb", or "" for the letter's own colour. */
export type ProjectIconChoice =
  | { kind: 'automatic' }
  | { kind: 'letter'; color: string }
  | { kind: 'tabler'; icon: string; color: string }
  | { kind: 'image'; dataUrl: string };

/**
 * `ghostex project-icon --project-id <id> [automatic|letter|<icon>] [--color=<hex>] [--picture=<data URL>] --json`.
 * With no choice it looks for the project's logo again and answers `{source, discoveredIconDataUrl}`.
 */
export function projectIconCommand(projectId: string, choice: ProjectIconChoice | null): string {
  const project = `ghostex project-icon --project-id ${shellQuote(requireId(projectId, 'project id'))}`;
  if (choice === null) return `${project} --json`;
  if (choice.kind === 'image') return `${project} --picture=${shellQuote(choice.dataUrl)} --json`;
  const icon = choice.kind === 'tabler' ? choice.icon : choice.kind;
  const color = choice.kind === 'automatic' || choice.color.length === 0 ? '' : ` --color=${shellQuote(choice.color)}`;
  return `${project} ${shellQuote(icon)}${color} --json`;
}

/**
 * Move to Project: `ghostex move-session-to-project --session-id <id> --project-id <id> --to <project id> --json`,
 * for a chat in No project (screens/sessions-screen/move-to-project.ts). Answers `{ok, session}`, the chat where it is
 * now.
 */
export function moveSessionToProjectCommand(sessionId: string, projectId: string, targetProjectId: string): string {
  return (
    `ghostex move-session-to-project --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    `${projectFlag(projectId)} --to ${shellQuote(requireId(targetProjectId, 'project id'))} --json`
  );
}

/**
 * The session list's Rename: `ghostex rename-command --session-id <id>
 * [--project-id <id>] --title=<title> --json`. gxserver records the title and,
 * for an agent session, types the agent's own rename command itself (waking a
 * sleeping session to deliver it), so the agent keeps the name instead of
 * replacing it with its own on the next title sync. The new name shows at once
 * and gxserver reports a rename the agent never confirmed as
 * `renameFailedTitle` (CDXC:SessionTitles 2026-10-12).
 */
export function renameCommandCommand(sessionId: string, title: string, projectId?: string): string {
  return (
    `ghostex rename-command --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    `${projectFlag(projectId)} --title=${shellQuote(title)} --json`
  );
}

/**
 * Agent-aware rename: `ghostex request-session-rename --session-id <id>
 * --project-id <id> --title=<title> [--agent-name=<agent>] --json`.
 *
 * Unlike `rename-session` (a plain title write), this goes through gxserver's
 * rename request, which answers `shouldSendAgentRenameCommand` when the agent
 * CLI owns the title and the client still has to stage `/rename <title>` into
 * its TUI — the same two-step the desktop and web chat surfaces perform.
 */
export function requestSessionRenameCommand(
  sessionId: string,
  projectId: string,
  title: string,
  agentName?: string,
): string {
  const agent = agentName === undefined ? '' : agentName.trim();
  return (
    `ghostex request-session-rename --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    ` --title=${shellQuote(title)}` +
    `${agent.length === 0 ? '' : ` --agent-name=${shellQuote(agent)}`} --json`
  );
}

/**
 * A chat's Run in terminal: `ghostex run-in-terminal --json [--paste] --project-id <id> --session-id <id> --command <text>`,
 * the command typed into the project's idle Commands panel terminal, or a new terminal in that session's folder
 * when there is none, and run (`--paste`: only typed).
 */
export function runInTerminalCommand(projectId: string, sessionId: string, command: string, paste = false): string {
  return (
    `ghostex run-in-terminal --json${paste ? ' --paste' : ''}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    ` --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --command ${shellQuote(command)}`
  );
}

/** Create terminal session: `ghostex create-session --json [--project-id <id>] [--group-id <id>]`. */
export function createSessionCommand(options?: { projectId?: string; groupId?: string }): string {
  const parts = ['ghostex create-session --json'];
  const projectId = options?.projectId?.trim() ?? '';
  const groupId = options?.groupId?.trim() ?? '';
  if (projectId.length > 0) parts.push(`--project-id ${shellQuote(projectId)}`);
  if (groupId.length > 0) parts.push(`--group-id ${shellQuote(groupId)}`);
  return parts.join(' ');
}

/**
 * A terminal inside a project's user-made session group (the group header's "+", gx-core
 * header.rs "Create a Terminal"). The CLI starts it right away, since a terminal that has not
 * started is not in the sidebar yet and so cannot sit in a group.
 */
export function createSessionInGroupCommand(projectId: string, groupId: string): string {
  return `ghostex create-session --json --start --project-id ${shellQuote(projectId)} --group-id ${shellQuote(groupId)}`;
}

/**
 * Quick terminal in a folder, optionally running a command:
 * `ghostex terminal --cwd <dir> [--title <t>] -- <command...>`.
 *
 * The daemon registers (or reuses) the project at that folder itself, which is
 * what lets Find open a resumed agent in a folder the phone has never seen.
 */
export function quickTerminalCommand(cwd: string, options?: { command?: string; title?: string }): string {
  const folder = cwd.trim();
  if (folder.length === 0) throw new Error('Ghostex quick terminal folder is required.');
  const parts = ['ghostex terminal --json', `--cwd ${shellQuote(folder)}`];
  const title = options?.title?.trim() ?? '';
  if (title.length > 0) parts.push(`--title ${shellQuote(title)}`);
  const command = options?.command?.trim() ?? '';
  if (command.length > 0) parts.push(`-- ${command}`);
  return parts.join(' ');
}

/**
 * Agent launch: `ghostex create-agent <agentId> --project-id <id> --json`.
 *
 * `firstInputDraft` stages text in the new session's CLI input once the
 * provider starts and never submits it, so the value is passed verbatim —
 * including a trailing space, which separates a staged handoff link from
 * whatever the user types next.
 *
 * `replaceEmptySessions` marks the user's own new-session action: gxserver then
 * closes the project's other sessions that are still fully empty. An older
 * `ghostex` ignores the flag.
 */
export function createAgentCommand(
  agentId: string,
  projectId: string,
  firstInputDraft?: string,
  deferStart = false,
  replaceEmptySessions = false,
): string {
  const draft = firstInputDraft ?? '';
  return (
    `ghostex create-agent ${shellQuote(requireId(agentId, 'agent id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    (draft.trim().length === 0 ? '' : ` --first-input-draft ${shellQuote(draft)}`) +
    (deferStart ? ' --defer-start' : '') +
    (replaceEmptySessions ? ' --replace-empty-sessions' : '') +
    ' --json'
  );
}

/** Chief (server/src/chief/): whether it is on, its session, and the agents it can run on. */
export function chiefStatusCommand(): string {
  return 'ghostex chief status --json';
}

/** Chief's first open, on the agent the user picked. */
export function chiefOpenCommand(agentId: string): string {
  return `ghostex chief open --agent ${shellQuote(requireId(agentId, 'agent id'))} --json`;
}

/** Chief's New Chat: a fresh chat that keeps its memory and threads. */
export function chiefNewChatCommand(): string {
  return 'ghostex chief new-chat --json';
}

/**
 * Settings > Themes' Design a theme: opens Chief with the theme-design request (server/src/chief/theme_design.rs). An
 * older computer answers "Unknown chief command".
 */
export function chiefDesignThemeCommand(): string {
  return 'ghostex chief design-theme --json';
}

/** Who would draw a designed theme's artwork on the computer (`artist`, `note`), for the Themes AI card. */
export function chiefThemeArtistCommand(): string {
  return 'ghostex chief theme-artist --json';
}

/** Turns the computer's "Ask before New Chat" off (the confirm's Don't ask again). */
export function chiefStopAskingCommand(): string {
  return 'ghostex settings set chiefConfirmNewChat false --json';
}

/** Lists every desktop setting with its current value as JSON (`ghostex settings list --json`). */
export function settingsListCommand(): string {
  return 'ghostex settings list --json';
}

/** Reads one desktop setting's current value as JSON (`ghostex settings get <key> --json`). */
export function settingsGetCommand(key: string): string {
  return `ghostex settings get ${shellQuote(requireId(key, 'setting key'))} --json`;
}

/** Chief's Change Agent, on the model picked with it (a computer whose Ghostex predates the flags picks its own). */
export function chiefSetAgentCommand(
  agentId: string,
  pick?: { model: string; effort: string },
  /** For a computer that keeps the chat (`chiefChangesAgentInPlace`): it says when to ask first, and this is the answer. */
  asking?: { stopWorking?: boolean; newChat?: boolean },
): string {
  const model = pick?.model.trim() ?? '';
  const effort = pick?.effort.trim() ?? '';
  return [
    `ghostex chief set-agent ${shellQuote(requireId(agentId, 'agent id'))}`,
    ...(model.length > 0 ? [`--model ${shellQuote(model)}`] : []),
    ...(model.length > 0 && effort.length > 0 ? [`--effort ${shellQuote(effort)}`] : []),
    ...(asking === undefined ? [] : ['--ask']),
    ...(asking?.stopWorking === true ? ['--stop-working'] : []),
    ...(asking?.newChat === true ? ['--new-chat'] : []),
    '--json',
  ].join(' ');
}

/** A GBot's settings: its record and instructions (`soul`), and `soulDriftMessage` when SOUL.md was changed by hand. */
export function gbotsShowCommand(botId: string): string {
  return `ghostex gbots show ${shellQuote(requirePositional(botId, 'GBot id'))} --json`;
}

/** Sets the voice a GBot answers calls in; "" for the Voice agent's own (server/src/ghostex_cli/gbots_voice_cli.rs). */
export function gbotsVoiceSetCommand(botId: string, voice: string): string {
  const bot = shellQuote(requirePositional(botId, 'GBot id'));
  return voice.length === 0
    ? `ghostex gbots voice ${bot} --default --json`
    : `ghostex gbots voice ${bot} ${shellQuote(requirePositional(voice, 'voice'))} --json`;
}

/** A GBot's memory: MEMORY.md with its gauge, topics, daily log and the journal of changes (server/src/gbots/memory/ops.rs). */
export function gbotsMemoryShowCommand(botId: string): string {
  return `ghostex gbots memory show --bot ${shellQuote(requirePositional(botId, 'GBot id'))} --json`;
}

/** Undoes the newest change to a GBot's memory (`change` is its journal id, so a stale button is refused). */
export function gbotsMemoryUndoCommand(botId: string, change: string): string {
  return `ghostex gbots memory undo ${shellQuote(requirePositional(change, 'change id'))} --bot ${shellQuote(requirePositional(botId, 'GBot id'))} --json`;
}

/** Turns a GBot's memory reflection and recall on or off (server/src/gbots/memory/reflect.rs). */
export function gbotsAutoMemoryCommand(botId: string, on: boolean): string {
  return `ghostex gbots edit ${shellQuote(requirePositional(botId, 'GBot id'))} --auto-memory ${on ? 'on' : 'off'} --json`;
}

/** A GBot's routines: schedule in words, next run, check and last run (server/src/gbots/routines.rs). */
export function gbotsRoutineListCommand(botId: string): string {
  return `ghostex gbots routine list --bot ${shellQuote(requirePositional(botId, 'GBot id'))} --json`;
}

/** Where a GBot's chats run, what it could be given, and its chats elsewhere (server/src/gbots/computer/ops.rs). */
export function gbotsComputerCommand(botId: string): string {
  return `ghostex gbots computer ${shellQuote(requirePositional(botId, 'GBot id'))} --json`;
}

/**
 * Gives a GBot this computer back, or turns its computer use off: all the phone may change, since giving it another
 * computer, a Cloud Box or computer use is done on the computer itself (the same rule as its approval level).
 */
export function gbotsComputerSetCommand(botId: string, change: { thisComputer?: true; screen?: false }): string {
  const flags = [change.thisComputer === true ? '--use this' : '', change.screen === false ? '--screen off' : '']
    .filter((flag) => flag.length > 0)
    .join(' ');
  return `ghostex gbots computer ${shellQuote(requirePositional(botId, 'GBot id'))} ${flags} --json`;
}

/** Pauses, resumes, runs now or removes one routine, by its id. */
export function gbotsRoutineActCommand(verb: 'pause' | 'resume' | 'run-now' | 'remove', routineId: string): string {
  return `ghostex gbots routine ${verb} ${shellQuote(requirePositional(routineId, 'routine id'))} --json`;
}

/**
 * A GBot's API (server/src/gbots/api/ops.rs): `status` reads it; `on` and `new-key` make its key (the CLI waits for the
 * user's approval, so give it a long timeout) and answer the key once; `off` stops it.
 */
export function gbotsApiCommand(
  verb: 'status' | 'on' | 'new-key' | 'off' | 'share-memory-on' | 'share-memory-off',
  botId: string,
): string {
  const bot = shellQuote(requirePositional(botId, 'GBot id'));
  if (verb === 'share-memory-on' || verb === 'share-memory-off') {
    return `ghostex gbots api share-memory ${bot} ${verb === 'share-memory-on' ? 'on' : 'off'} --json`;
  }
  return `ghostex gbots api ${verb} ${bot} --json`;
}

/** Opens another chat with a GBot; the answer's `chat` names it. */
export function gbotsNewChatCommand(botId: string): string {
  return `ghostex gbots new-chat ${shellQuote(requirePositional(botId, 'GBot id'))} --json`;
}

/** Closes a GBot's chats, removes it and moves its folder to the Trash. */
export function gbotsRemoveCommand(botId: string): string {
  return `ghostex gbots remove ${shellQuote(requirePositional(botId, 'GBot id'))} --json`;
}

/** The persona flags of `ghostex gbots create|edit`, each `--flag=value` so a value starting with `-` stays a value. */
function gbotFieldFlags(fields: Record<string, string | undefined>): string {
  const flags: [string, string | undefined][] = [
    ['name', fields.name],
    ['title', fields.title],
    ['description', fields.description],
    ['soul', fields.soul],
    ['icon', fields.icon],
    ['color', fields.color],
    ['agent', fields.agentId],
    ['model', fields.model],
    ['approval', fields.approval],
    ['preset', fields.preset],
  ];
  return flags
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([flag, value]) => ` --${flag}=${shellQuote(value)}`)
    .join('');
}

/** Changes a GBot: only the fields given (the GBot Settings sheet sends the changed ones). */
export function gbotsEditCommand(botId: string, fields: Record<string, string | undefined>): string {
  return `ghostex gbots edit ${shellQuote(requirePositional(botId, 'GBot id'))}${gbotFieldFlags(fields)} --json`;
}

/** GBots' departments, their leads and members, and the GBots in none (server/src/gbots/departments.rs). */
export function gbotsDepartmentListCommand(): string {
  return 'ghostex gbots department list --json';
}

/** Moves a GBot to a department (`""` for none) and, with `lead`, makes it lead it or stop leading it. */
export function gbotsPlaceCommand(botId: string, department: string | null, lead?: boolean): string {
  const place = department === null ? '' : ` --department=${shellQuote(department.length > 0 ? department : 'none')}`;
  const leads = lead === undefined ? '' : ` --lead=${lead ? 'true' : 'false'}`;
  return `ghostex gbots edit ${shellQuote(requirePositional(botId, 'GBot id'))}${place}${leads} --json`;
}

/** Adds a department by name. */
export function gbotsDepartmentCreateCommand(name: string): string {
  return `ghostex gbots department create --name=${shellQuote(requireId(name, 'department name'))} --json`;
}

/** Renames a department or changes its shared instructions (only the fields given). */
export function gbotsDepartmentEditCommand(
  departmentId: string,
  fields: { name?: string; instructions?: string },
): string {
  const name = fields.name === undefined ? '' : ` --name=${shellQuote(fields.name)}`;
  const instructions = fields.instructions === undefined ? '' : ` --instructions=${shellQuote(fields.instructions)}`;
  return `ghostex gbots department edit ${shellQuote(requirePositional(departmentId, 'department id'))}${name}${instructions} --json`;
}

/** Removes a department; its GBots stay, in no department. */
export function gbotsDepartmentRemoveCommand(departmentId: string): string {
  return `ghostex gbots department remove ${shellQuote(requirePositional(departmentId, 'department id'))} --json`;
}

/** Adds a GBot. From the phone gxserver asks for the user's approval first, and the command waits for it. */
export function gbotsCreateCommand(fields: Record<string, string | undefined>): string {
  requireId(fields.name ?? '', 'GBot name');
  return `ghostex gbots create${gbotFieldFlags(fields)} --json`;
}

/** Every GBot and department, for Export Team's picks. */
export function gbotsListCommand(): string {
  return 'ghostex gbots list --json';
}

/** The presets New GBot starts from: built in and kept (server/src/gbots/team_file/presets.rs). */
export function gbotsPresetsCommand(): string {
  return 'ghostex gbots preset list --json';
}

/** A team or preset file's preview. The file travels as base64 so no shell quoting or Windows command line limits apply. */
export function gbotsTeamPreviewCommand(fileBase64: string): string {
  return `ghostex gbots team import --file-base64=${shellQuote(requireId(fileBase64, 'team file'))} --dry-run --json`;
}

/** Imports a team file; from the phone gxserver asks for the user's approval first, and the command waits for it. */
export function gbotsTeamImportCommand(fileBase64: string): string {
  return `ghostex gbots team import --file-base64=${shellQuote(requireId(fileBase64, 'team file'))} --json`;
}

/** Keeps a preset file for New GBot. */
export function gbotsPresetImportCommand(fileBase64: string): string {
  return `ghostex gbots preset import --file-base64=${shellQuote(requireId(fileBase64, 'preset file'))} --json`;
}

/** Undoes a GBots change (an import's undoes the whole import). */
export function gbotsUndoCommand(change: string): string {
  return `ghostex gbots undo ${shellQuote(requirePositional(change, 'change id'))} --json`;
}

/** A team file's JSON: the whole team, a department, or one GBot as a preset; `notes` adds starter notes. */
export function gbotsTeamExportCommand(scope: { department?: string; preset?: string; notes: boolean }): string {
  const department = scope.department === undefined ? '' : ` --department=${shellQuote(scope.department)}`;
  const preset = scope.preset === undefined ? '' : ` --preset=${shellQuote(scope.preset)}`;
  const notes = scope.notes ? ' --notes' : '';
  return `ghostex gbots team export${department}${preset}${notes} --json`;
}

/** The New Coordinator form's choices: agents, their model lineups and the defaults `create` applies. */
export function coordinatorOptionsCommand(): string {
  return 'ghostex coordinator options --json';
}

export type CreateCoordinatorInput = {
  projectId: string;
  agentId: string;
  /** '' leaves the coordinator unnamed: gxserver saves the placeholder "Coordinator". */
  title: string;
  /** The New Orchestrator sheet sets neither (user decision 2026-10-17); the verb still takes both. */
  goal?: string;
  /** The first request, after the skill line in the orchestrator's first message. */
  task?: string;
  model: string;
  effort: string;
};

/**
 * `ghostex coordinator create`: the same verb (and so the same title, model and effort rules)
 * the desktop's New Coordinator dialog follows. Empty fields are left out.
 */
export function createCoordinatorCommand(input: CreateCoordinatorInput): string {
  // `--flag=value`, so a goal or request that starts with "-" is never read as a flag.
  const optional = (flag: string, value: string | undefined): string =>
    (value ?? '').trim().length === 0 ? '' : ` ${flag}=${shellQuote((value ?? '').trim())}`;
  return (
    'ghostex coordinator create' +
    ` --project-id ${shellQuote(requireId(input.projectId, 'project id'))}` +
    ` --agent ${shellQuote(requireId(input.agentId, 'agent id'))}` +
    optional('--title', input.title) +
    optional('--goal', input.goal) +
    optional('--task', input.task) +
    optional('--model', input.model) +
    optional('--effort', input.effort) +
    ' --json'
  );
}

/**
 * `ghostex coordinator promote`: makes an existing session a coordinator without
 * restarting or interrupting it (the desktop's Advanced > Make Coordinator).
 */
export function promoteCoordinatorCommand(globalRef: string): string {
  return `ghostex coordinator promote ${shellQuote(requireId(globalRef, 'session reference'))} --json`;
}

/**
 * `ghostex coordinator make-main`: makes the coordinator its project's main one on its computer,
 * taking the label from the one that had it (server/src/coordinators/main_coordinator.rs). A
 * computer whose Ghostex is older answers "Unknown coordinator command", shown as is.
 */
export function makeMainCoordinatorCommand(globalRef: string): string {
  return `ghostex coordinator make-main ${shellQuote(requireId(globalRef, 'session reference'))} --json`;
}

/**
 * `ghostex coordinator sleep-inactive-threads`: sleeps the orchestrator's own threads that the
 * project menu's Sleep Inactive would sleep. gxserver picks the threads
 * (server/src/coordinators/sleep_threads.rs), the same set the desktop's menu sleeps.
 */
export function sleepInactiveCoordinatorThreadsCommand(globalRef: string): string {
  return `ghostex coordinator sleep-inactive-threads ${shellQuote(requireId(globalRef, 'session reference'))} --json`;
}

/**
 * `ghostex coordinator acknowledge-threads`: viewing an orchestrator marks its finished threads seen
 * (their blue dot clears; a thread waiting on a question or approval keeps its dot). gxserver picks
 * the threads (server/src/coordinators/seen_threads.rs), the same set the desktop clears.
 */
export function acknowledgeCoordinatorThreadsCommand(globalRef: string): string {
  return `ghostex coordinator acknowledge-threads ${shellQuote(requireId(globalRef, 'session reference'))} --json`;
}

/** An orchestrator's goal, instructions, memory and threads: `ghostex coordinator status --coordinator <ref> --json`. */
/** The playbook a project's coordinators read, as text: `ghostex coordinator guide --project-id <id>`. */
export function coordinatorGuideCommand(projectId: string): string {
  return `ghostex coordinator guide --project-id ${shellQuote(requireId(projectId, 'project'))}`;
}

export function coordinatorStatusCommand(globalRef: string): string {
  return `ghostex coordinator status --coordinator ${shellQuote(requireId(globalRef, 'orchestrator'))} --json`;
}

/**
 * Saves an orchestrator's Goal & Instructions or its whole Memory in one call:
 * `ghostex coordinator edit --coordinator <ref> [--goal=…] [--instructions=…] [--notes-json=…] --json`.
 */
export function coordinatorEditCommand(
  globalRef: string,
  edit: { goal?: string; instructions?: string; notes?: readonly string[] },
): string {
  return (
    `ghostex coordinator edit --coordinator ${shellQuote(requireId(globalRef, 'orchestrator'))}` +
    (edit.goal === undefined ? '' : ` --goal=${shellQuote(edit.goal)}`) +
    (edit.instructions === undefined ? '' : ` --instructions=${shellQuote(edit.instructions)}`) +
    (edit.notes === undefined ? '' : ` --notes-json=${shellQuote(JSON.stringify(edit.notes))}`) +
    ' --json'
  );
}

/**
 * Mark Thread Done (closes its session) or Reopen Thread (resumes it):
 * `ghostex coordinator resolve|reopen <ref> --json`, the verbs the desktop's rows share through
 * gxserver's `/api/resolveCoordinatorThread`.
 */
export function coordinatorResolveCommand(globalRef: string, resolved: boolean): string {
  return `ghostex coordinator ${resolved ? 'resolve' : 'reopen'} ${shellQuote(requireId(globalRef, 'thread'))} --json`;
}

/**
 * Lead links (server/src/agents/lead_links): Unlink from Lead on a linked session (`ghostex agents unlink <ref>`), or
 * Stop leading on its lead (`ghostex agents unlink --all --lead <ref>`), the gxserver call the desktop's rows make.
 */
export function leadUnlinkCommand(globalRef: string, allOfLead: boolean): string {
  const ref = shellQuote(requireId(globalRef, allOfLead ? 'lead' : 'session'));
  return allOfLead ? `ghostex agents unlink --all --lead ${ref}` : `ghostex agents unlink ${ref}`;
}

/**
 * Quick action: `ghostex run-action <commandId> --project-id <id> [--scope global]` (always prints JSON). A Global
 * Action runs in the project whose menu it was chosen from; without `--scope` the computer looks the id up in the
 * project's own actions, as before.
 */
export function runActionCommand(commandId: string, projectId: string, scope: QuickActionScope): string {
  return (
    `ghostex run-action ${shellQuote(requireId(commandId, 'quick action command id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    (scope === 'global' ? ' --scope global' : '')
  );
}

/** Park or unpark through the computer's session lifecycle. */
export function parkSessionCommand(sessionId: string, projectId: string, parked: boolean): string {
  return `ghostex park-session ${sessionChatSelector(sessionId, projectId)} --parked ${parked ? 'true' : 'false'} --json`;
}

/** Pin/unpin: `ghostex pin-session --session-id <id> --pinned <bool> --json`. */
export function pinSessionCommand(sessionId: string, pinned: boolean, sidebarOrder?: number): string {
  // `--sidebar-order`: a pinned row's place (screens/sessions-screen/pinned-move.ts); only computers whose summary
  // announces `pinnedSidebarOrder` are sent it.
  const order = pinned && sidebarOrder !== undefined ? ` --sidebar-order ${Math.round(sidebarOrder)}` : '';
  return (
    `ghostex pin-session --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --pinned ${pinned ? 'true' : 'false'}${order} --json`
  );
}

/** Tag: `ghostex tag-session --session-id <id> --tag <tag|none> --json`. */
export function tagSessionCommand(sessionId: string, tag: string): string {
  const value = tag.trim().length === 0 ? 'none' : tag.trim();
  return (
    `ghostex tag-session --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --tag ${shellQuote(value)} --json`
  );
}

/*
 * Session note ("what to do next in this thread"). gxserver keys the note by
 * the session's agent conversation id, not by the ghostex session id, so the
 * phone only ever names the session and lets the daemon resolve the identity —
 * a note written here is the same note the desktop sidebar shows.
 *
 * `read` / `save` are always sent as explicit subactions. Without one the CLI
 * decides from the presence of `--note`, and a note that legitimately starts
 * with `--` must never be able to change which endpoint runs.
 */

/** Read: `ghostex session-note read --session-id <id> --project-id <id> --json`. */
export function sessionNoteReadCommand(sessionId: string, projectId: string): string {
  return (
    `ghostex session-note read --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/**
 * Save: `ghostex session-note save --session-id <id> --project-id <id>
 * --note=<text> --json`. An EMPTY note clears it, so it is valid input and must
 * not be filtered out. The note rides `inlineTextFlag`'s `=` form for the
 * reason documented there: user prose can open with `--`, and multi-line notes
 * are carried verbatim by the single-quoted shell wrapper.
 */
export function sessionNoteSaveCommand(sessionId: string, projectId: string, note: string): string {
  return (
    `ghostex session-note save --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    ` ${inlineTextFlag('--note', note)} --json`
  );
}

/** Full reload: `ghostex reload-session --session-id <id> --json`. */
export function reloadSessionCommand(sessionId: string): string {
  return `ghostex reload-session --session-id ${shellQuote(requireId(sessionId, 'session id'))} --json`;
}

/** Restart: `ghostex restart-session --session-id <id> --json`. */
export function restartSessionCommand(sessionId: string): string {
  return `ghostex restart-session --session-id ${shellQuote(requireId(sessionId, 'session id'))} --json`;
}

/**
 * Fork: `ghostex fork-session --session-id <id> [--message-id <id>] --json` (daemon-side fork). With a message id the
 * fork's conversation ends at that message (a chat message's Fork from here).
 */
export function forkSessionCommand(sessionId: string, messageId?: string): string {
  const base = `ghostex fork-session --session-id ${shellQuote(requireId(sessionId, 'session id'))}`;
  const atMessage =
    messageId !== undefined && messageId.length > 0
      ? ` --message-id ${shellQuote(requireId(messageId, 'message id'))}`
      : '';
  return `${base}${atMessage} --json`;
}

/**
 * Bring back a fork to its parent chat: `ghostex bring-back-fork --session-id <id> [--project-id <id>] --json`.
 */
export function bringBackForkCommand(sessionId: string, projectId?: string): string {
  return (
    `ghostex bring-back-fork --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    `${projectFlag(projectId)} --json`
  );
}

/**
 * Keep-awake lease: `ghostex hold-sessions-awake --sessions-json <json>
 * --ttl-ms <n> --holder-id <id> [--release] --json`.
 *
 * The machine's Auto Sleep sweep ("Sleep inactive agents") runs in whichever
 * Ghostex client owns that machine's sidebar, and that client cannot see that
 * this phone is attached to a session. The lease is how the phone tells the
 * daemon, so an automatic sleep is declined for as long as the tab is on
 * screen. One call carries every attached session on the machine.
 */
export function holdSessionsAwakeCommand(
  sessions: readonly { projectId: string; sessionId: string }[],
  options: { holderId: string; ttlMs?: number; release?: boolean },
): string {
  if (sessions.length === 0) throw new Error('Ghostex keep-awake requires at least one session.');
  const payload = sessions.map((session) => ({
    projectId: requireId(session.projectId, 'project id'),
    sessionId: requireId(session.sessionId, 'session id'),
  }));
  return (
    `ghostex hold-sessions-awake --sessions-json ${shellQuote(JSON.stringify(payload))}` +
    ` --holder-id ${shellQuote(requireId(options.holderId, 'keep-awake holder id'))}` +
    positiveIntegerFlag('--ttl-ms', options.ttlMs, 'keep-awake TTL') +
    `${options.release === true ? ' --release' : ''} --json`
  );
}

/** The chat grid claim lease (`chatGridClaim.ts`), with the keep-awake verb's flags. */
export function holdSessionChatGridCommand(
  sessions: readonly { projectId: string; sessionId: string }[],
  options: { holderId: string; ttlMs?: number; release?: boolean },
): string {
  if (sessions.length === 0) throw new Error('Ghostex chat grid claim requires at least one session.');
  const payload = sessions.map((session) => ({
    projectId: requireId(session.projectId, 'project id'),
    sessionId: requireId(session.sessionId, 'session id'),
  }));
  return (
    `ghostex hold-session-chat-grid --sessions-json ${shellQuote(JSON.stringify(payload))}` +
    ` --holder-id ${shellQuote(requireId(options.holderId, 'chat grid holder id'))}` +
    positiveIntegerFlag('--ttl-ms', options.ttlMs, 'chat grid TTL') +
    `${options.release === true ? ' --release' : ''} --json`
  );
}

export type ClientHelloPlatform = {
  os: 'android' | 'ios';
  osVersion?: string;
  appVersion?: string;
};

/** A version token the daemon's analytics taxonomy accepts: `[0-9A-Za-z.-]{1,32}`. */
function versionFlag(name: string, value: string | undefined): string {
  const trimmed = value?.trim() ?? '';
  if (trimmed.length === 0 || trimmed.length > 32 || !/^[0-9A-Za-z.-]+$/.test(trimmed)) return '';
  return ` ${name} ${trimmed}`;
}

/**
 * Analytics hello: `ghostex client-hello --client mobile --os <android|ios>
 * [--os-version <v>] [--app-version <v>] --json`.
 *
 * The phone never talks to any analytics service itself. It tells the machine's
 * gxserver that a mobile client attached, on which OS and app version, and the
 * machine's own usage-analytics setting decides whether anything is recorded.
 * Nothing about the phone, the machine, or the session is carried beyond those
 * three enum/version tokens.
 */
export function clientHelloCommand(platform: ClientHelloPlatform): string {
  return (
    `ghostex client-hello --client mobile --os ${platform.os}` +
    versionFlag('--os-version', platform.osVersion) +
    versionFlag('--app-version', platform.appVersion) +
    ' --json'
  );
}

/** Acknowledge attention: `ghostex acknowledge-session-attention --session-id <id> --json`. */
export function acknowledgeAttentionCommand(sessionId: string): string {
  return (
    `ghostex acknowledge-session-attention --session-id` + ` ${shellQuote(requireId(sessionId, 'session id'))} --json`
  );
}

/** Mark unread: `ghostex mark-session-unread --session-id <id> [--project-id <id>] --json`. */
export function markSessionUnreadCommand(sessionId: string, projectId?: string): string {
  return sessionActionCommand('mark-session-unread', sessionId, projectId);
}

export type DelayedSendTrigger = 'afterDelay' | 'agentStops' | 'allAgentsStop';

/**
 * Arms one of the gxserver renderer's Session Automations Enter triggers.
 */
export function delayedSendCommand(sessionId: string, trigger: DelayedSendTrigger, delayMs?: number): string {
  const selector = `ghostex delayed-send --session-id ${shellQuote(requireId(sessionId, 'session id'))}`;
  if (trigger === 'agentStops') {
    return `${selector} --when-agent-finishes --json`;
  }
  if (trigger === 'allAgentsStop') {
    return `${selector} --when-all-agents-finish --json`;
  }
  if (!Number.isFinite(delayMs) || !Number.isInteger(delayMs) || (delayMs ?? 0) <= 0) {
    throw new Error('Ghostex Delayed Send delay must be a positive whole number of milliseconds.');
  }
  return `${selector} --delay-ms ${delayMs} --json`;
}

/** Cancel Delayed Send: `ghostex delayed-send --session-id <id> --cancel --json`. */
export function cancelDelayedSendCommand(sessionId: string): string {
  return `ghostex delayed-send --session-id ${shellQuote(requireId(sessionId, 'session id'))}` + ' --cancel --json';
}

/** Toggle Close After Done: `ghostex close-after-done --session-id <id> --json`. */
export function closeAfterDoneCommand(sessionId: string): string {
  return `ghostex close-after-done --session-id ${shellQuote(requireId(sessionId, 'session id'))}` + ' --json';
}

/**
 * A project whose folder is missing pointed at the folder it is in now, its sessions moved with it:
 * `ghostex relocate-project --project-id <id> --path <folder> --json` (contract/folderProblem.ts).
 */
export function relocateProjectCommand(projectId: string, folder: string): string {
  return (
    `ghostex relocate-project --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    ` --path ${shellQuote(folder)} --json`
  );
}

/**
 * A project's extra folder (server/src/ghostex_cli/project_folders.rs, gxserver's `/api/removeProjectFolder` and
 * `/api/setProjectMainFolder`): `ghostex project-folder remove|main <folder> --project-id <id> --json`. `remove` takes
 * the folder out of the project (nothing on disk changes); `main` swaps it with the main folder. Only a computer that
 * sends `extraFolders` has the verb, and the phone offers these rows only for folders it listed.
 */
export function projectFolderCommand(action: 'remove' | 'main', projectId: string, folder: string): string {
  return (
    `ghostex project-folder ${action} ${shellQuote(requirePositional(folder, 'folder'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** Remove Worktree: `ghostex remove-project --project-id <id> --json`, which deletes the project; never Close Project. */
export function removeProjectCommand(projectId: string): string {
  return `ghostex remove-project --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`;
}

/**
 * Add a link to a session (`ghostex link add`): a GitHub PR or issue URL, `#123`, `owner/repo#123`
 * or a Linear ID; the Links sheet's Link button sends a suggestion's URL.
 */
export function addSessionLinkCommand(sessionId: string, projectId: string, link: string): string {
  return (
    `ghostex link add ${shellQuote(link)} --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** Bring back a link removed from a session (`ghostex link restore <key>`); it can join by itself again. */
export function restoreSessionLinkCommand(sessionId: string, projectId: string, key: string): string {
  return (
    `ghostex link restore ${shellQuote(key)} --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** Read a session's links now (`ghostex link refresh`): what opening its links sheet asks for. */
export function refreshSessionLinksCommand(sessionId: string, projectId: string): string {
  return (
    `ghostex link refresh --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** Pin or unpin one of a session's links (`ghostex link pin|unpin <key>`): pinned links lead every list. */
export function pinSessionLinkCommand(sessionId: string, projectId: string, key: string, pinned: boolean): string {
  return (
    `ghostex link ${pinned ? 'pin' : 'unpin'} ${shellQuote(key)} --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** Watch a PR or stop (`ghostex link watch|unwatch <key>`): a watched PR's changes message the session's agent (Q5405). */
export function watchSessionLinkCommand(sessionId: string, projectId: string, key: string, watched: boolean): string {
  return (
    `ghostex link ${watched ? 'watch' : 'unwatch'} ${shellQuote(key)} --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** Merge, mark ready for review or close a session's PR with the computer's gh (`ghostex link merge|ready|close <key>`, Q5404). */
export function sessionPullRequestActionCommand(
  sessionId: string,
  projectId: string,
  key: string,
  action: 'merge' | 'ready' | 'close',
): string {
  return (
    `ghostex link ${action} ${shellQuote(key)} --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** The Fix or Resolve task for a session's PR (`ghostex link task fix|resolve <key>`, Q5403); its `text` goes in the chat box. */
export function sessionPullRequestTaskCommand(
  sessionId: string,
  projectId: string,
  key: string,
  kind: 'fix' | 'resolve',
): string {
  return (
    `ghostex link task ${kind} ${shellQuote(key)} --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** Remove a link from a session (`ghostex link remove <key>`); it never joins the session again by itself. */
export function removeSessionLinkCommand(sessionId: string, projectId: string, key: string): string {
  return (
    `ghostex link remove ${shellQuote(key)} --session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`
  );
}

/** The things a session's work links name (`WorkLinkKind` in server/src/work_mode/candidates.rs). */
export type WorkLinkKind = 'pullRequest' | 'linearIssue' | 'linearProject' | 'githubIssue' | 'githubProject';

/**
 * A change to a session's work links, in the shape `/api/setSessionWorkLinks` takes (and the
 * desktop's Unlink rows send): `pullRequest: 'none'`, `linearIssues: []`, `githubIssues: []`,
 * `linearProject: ''` and `githubProject: 'none'` unlink a kind, `clear` hands every kind back to
 * the branch.
 */
export type SessionWorkLinks = {
  clear?: true;
  pullRequest?: string;
  linearIssues?: readonly string[];
  githubIssues?: readonly string[];
  linearProject?: string;
  /** `owner/number`, or 'none'. */
  githubProject?: string;
};

/** Link to picker suggestions: `ghostex link-session --session-id … --project-id … --candidates <kind> [--query q] --json`. */
export function workLinkCandidatesCommand(
  sessionId: string,
  projectId: string,
  kind: WorkLinkKind,
  query: string,
): string {
  const trimmed = query.trim();
  return (
    `ghostex link-session ${sessionChatSelector(sessionId, projectId)} --candidates ${kind}` +
    `${trimmed.length > 0 ? ` --query ${shellQuote(trimmed)}` : ''} --json`
  );
}

/** Link or unlink: `ghostex link-session … [--pr n|none] [--linear A,B|none] [--issue n|none] [--linear-project name|none] [--github-project owner/number|none] [--auto] --json`. */
export function setSessionWorkLinksCommand(sessionId: string, projectId: string, links: SessionWorkLinks): string {
  const list = (values: readonly string[]): string => shellQuote(values.length > 0 ? values.join(',') : 'none');
  const flags: string[] = [];
  if (links.clear === true) flags.push('--auto');
  if (links.pullRequest !== undefined) flags.push(`--pr ${shellQuote(links.pullRequest.trim() || 'none')}`);
  if (links.linearIssues !== undefined) flags.push(`--linear ${list(links.linearIssues)}`);
  if (links.githubIssues !== undefined) flags.push(`--issue ${list(links.githubIssues)}`);
  if (links.linearProject !== undefined) {
    flags.push(`--linear-project ${shellQuote(links.linearProject.trim() || 'none')}`);
  }
  if (links.githubProject !== undefined) {
    flags.push(`--github-project ${shellQuote(links.githubProject.trim() || 'none')}`);
  }
  if (flags.length === 0) throw new Error('There is no link to change.');
  return `ghostex link-session ${sessionChatSelector(sessionId, projectId)} ${flags.join(' ')} --json`;
}

/**
 * The merged-PR offer's answer: `ghostex work-mode cleanup --session-id … --project-id … clean-up|keep --json`.
 * `work-mode` is the old name of `ghostex issues`; the phone keeps it so computers too old for `issues` still answer.
 */
export function answerWorkCleanupCommand(sessionId: string, projectId: string, answer: 'cleanUp' | 'keep'): string {
  return `ghostex work-mode cleanup ${sessionChatSelector(sessionId, projectId)} ${answer === 'cleanUp' ? 'clean-up' : 'keep'} --json`;
}

/** An answer a coordinator's merged-worktrees banner sends for all its threads (CleanupBanner.tsx). */
export type WorkCleanupThreadsAnswer = 'cleanUp' | 'keep' | 'undo' | 'dismiss';

/**
 * A coordinator's merged-worktrees banner: `ghostex issues cleanup-threads <coordinator> clean-up|keep|undo|dismiss
 * --json` (server/src/ghostex_cli/work_mode.rs `answer_cleanup_threads`). Only computers new enough for `issues`
 * publish the banner (`offerCleanupAll`, `autoCleaned`), so it needs no `work-mode` alias.
 */
export function answerWorkCleanupThreadsCommand(
  sessionId: string,
  projectId: string,
  answer: WorkCleanupThreadsAnswer,
): string {
  const verb = answer === 'cleanUp' ? 'clean-up' : answer;
  return `ghostex issues cleanup-threads ${sessionChatSelector(sessionId, projectId)} ${verb} --json`;
}

/**
 * Add project: `ghostex add-project <path> [--create-if-missing] --json`.
 * `--create-if-missing` is what lets the Add Project flow register a folder the
 * user typed but has not created yet; without it gxserver keeps rejecting a
 * missing path.
 */
export function addProjectCommand(path: string, options?: { createIfMissing?: boolean; workspaceId?: string }): string {
  const createIfMissing = options?.createIfMissing === true ? ' --create-if-missing' : '';
  return (
    `ghostex add-project ${shellQuote(requirePositional(path, 'project path'))}${createIfMissing}` +
    `${workspaceFlag(options?.workspaceId)} --json`
  );
}

/** `--workspace <id>` puts an added project in the workspace the phone shows; none = the default one. */
function workspaceFlag(workspaceId: string | undefined): string {
  return workspaceId === undefined ? '' : ` --workspace ${shellQuote(requireId(workspaceId, 'workspace id'))}`;
}

/**
 * Directory suggestions for an Add Project path input:
 * `ghostex browse-directories <partialPath> [--limit n] --json`.
 * `--cwd` is never sent: mobile has no active project, so relative paths are
 * not offered at all.
 */
export function browseDirectoriesCommand(partialPath: string, options?: { limit?: number }): string {
  const limit = options?.limit;
  if (limit !== undefined && (!Number.isInteger(limit) || limit <= 0)) {
    throw new Error('Ghostex browse limit must be a positive whole number.');
  }
  const limitFlag = limit === undefined ? '' : ` --limit ${limit}`;
  return (
    `ghostex browse-directories ${shellQuote(requirePositional(partialPath, 'browse path'))}` + `${limitFlag} --json`
  );
}

/**
 * Hosting-CLI readiness for the source picker:
 * `ghostex discover-source-control [--timeout ms] --json`.
 * `--timeout` raises the CLI's own gxserver HTTP timeout (15s by default),
 * which is shorter than the worst case of four 5s provider probes.
 */
export function discoverSourceControlCommand(options?: { timeoutMs?: number }): string {
  const timeout = positiveIntegerFlag('--timeout', options?.timeoutMs, 'discovery timeout');
  return `ghostex discover-source-control${timeout} --json`;
}

export type SourceControlLookupProvider = 'github' | 'gitlab';

/** Repository lookup: `ghostex lookup-repository <provider> <owner/repo> --json`. */
export function lookupRepositoryCommand(
  provider: SourceControlLookupProvider,
  repository: string,
  options?: { timeoutMs?: number },
): string {
  if (provider !== 'github' && provider !== 'gitlab') {
    throw new Error(`Unsupported Ghostex repository provider: ${provider as string}`);
  }
  const timeout = positiveIntegerFlag('--timeout', options?.timeoutMs, 'lookup timeout');
  return (
    `ghostex lookup-repository ${shellQuote(provider)}` +
    ` ${shellQuote(requirePositional(repository, 'repository'))}${timeout} --json`
  );
}

/**
 * Clone + register: `ghostex clone-repository <remoteUrl> <destinationPath>
 * [--wait-timeout-ms n] [--timeout ms] --json`. The CLI blocks until the
 * daemon's clone job leaves `running`; a wait timeout never cancels the clone.
 */
export function cloneRepositoryCommand(
  remoteUrl: string,
  destinationPath: string,
  options?: { waitTimeoutMs?: number; timeoutMs?: number; workspaceId?: string },
): string {
  const waitTimeout = positiveIntegerFlag('--wait-timeout-ms', options?.waitTimeoutMs, 'clone wait timeout');
  const timeout = positiveIntegerFlag('--timeout', options?.timeoutMs, 'clone request timeout');
  return (
    `ghostex clone-repository ${shellQuote(requirePositional(remoteUrl, 'repository URL'))}` +
    ` ${shellQuote(requirePositional(destinationPath, 'destination path'))}` +
    `${waitTimeout}${timeout}${workspaceFlag(options?.workspaceId)} --json`
  );
}

/**
 * Durable sidebar project collections write-back:
 * `ghostex update-sidebar-project-collections --state-json '<json>' --json`.
 * The CLI passes the FULL state through; gxserver normalizes and persists.
 */
export function updateProjectCollectionsCommand(state: unknown): string {
  return 'ghostex update-sidebar-project-collections --state-json ' + `${shellQuote(JSON.stringify(state))} --json`;
}

/** `ghostex read-sidebar-spaces --json`: the computer's own Spaces document. */
export function readSidebarSpacesCommand(): string {
  return 'ghostex read-sidebar-spaces --json';
}

/** `ghostex update-sidebar-spaces --state-json <json> --json`: saves the whole Spaces document. */
export function updateSidebarSpacesCommand(state: unknown): string {
  return `ghostex update-sidebar-spaces --state-json ${shellQuote(JSON.stringify(state))} --json`;
}

/** Reorder: `ghostex move-project --json --project-id <id> --direction <up|down>`. */
export function moveProjectCommand(projectId: string, direction: 'up' | 'down'): string {
  if (direction !== 'up' && direction !== 'down') {
    throw new Error(`Unsupported Ghostex project move direction: ${direction as string}`);
  }
  return (
    `ghostex move-project --json --project-id ${shellQuote(requireId(projectId, 'project id'))}` +
    ` --direction ${shellQuote(direction)}`
  );
}

/** Restore parked project: `ghostex restore-recent-project --project-id <id> --json`. */
export function restoreRecentProjectCommand(projectId: string): string {
  return `ghostex restore-recent-project --project-id ${shellQuote(requireId(projectId, 'project id'))} --json`;
}

/**
 * Web preview port discovery: `ghostex ports --json`. Lists every listening TCP
 * socket on the machine, one entry per (port, address), sorted by port.
 */
export function portsListCommand(includeWebMetadata = false): string {
  return `ghostex ports --json${includeWebMetadata ? ' --web' : ''}`;
}

// ---------------------------------------------------------------------------
// Session Chat (chat view of an agent session over SSH; the daemon owns all
// transcript decoding — these verbs are thin wrappers over its chat endpoints).
// ---------------------------------------------------------------------------

function sessionChatSelector(sessionId: string, projectId: string): string {
  return (
    `--session-id ${shellQuote(requireId(sessionId, 'session id'))}` +
    ` --project-id ${shellQuote(requireId(projectId, 'project id'))}`
  );
}

function draftVersionFlag(version?: unknown): string {
  return version === undefined ? '' : ` --draft-version-json ${shellQuote(JSON.stringify(version))}`;
}

/** Send: `ghostex send-session-chat-message --session-id <id> --project-id <id> --text <text> --json`. */
export function sendSessionChatMessageCommand(
  sessionId: string,
  projectId: string,
  text: string,
  draftVersion?: unknown,
): string {
  return (
    `ghostex send-session-chat-message ${sessionChatSelector(sessionId, projectId)}` +
    ` --text ${shellQuote(text)}${draftVersionFlag(draftVersion)} --json`
  );
}

// ---------------------------------------------------------------------------
// Session chat verbs the app's own screens run. The chat screen itself reaches
// gxserver through the Rust chat core's `session-chat-rpc` transport
// (src/chat/rust/transport.ts).
// ---------------------------------------------------------------------------

/**
 * `--name=value` as ONE shell word.
 *
 * The Rust CLI keeps the old JS parser's shape: `--name <value>` reads as a
 * BOOLEAN flag whenever <value> itself starts with `--`, and the value is then
 * re-parsed as further flags. Every user-authored string here (a queued
 * prompt, a composer draft) can legitimately open with `--`, so it rides the
 * `=` form, which also carries the empty string that clears a draft.
 */
function inlineTextFlag(name: string, value: string): string {
  return `${name}=${shellQuote(value)}`;
}

/** The skills the session's agent has installed, Ghostex's marked: `ghostex read-session-chat-skills …`. */
export function readSessionChatSkillsCommand(sessionId: string, projectId: string): string {
  return `ghostex read-session-chat-skills ${sessionChatSelector(sessionId, projectId)} --json`;
}

/**
 * Export the session's agent transcript to markdown:
 * `ghostex export-transcript --session-id <id> --project-id <id> --include-commands <bool> … --json`.
 *
 * The transcript and the exported file both live on the daemon's machine, so
 * the phone only ever receives the absolute path the daemon wrote to. A computer
 * too old for the include flags ignores them and writes its default selection.
 */
export function exportSessionTranscriptCommand(
  sessionId: string,
  projectId: string,
  include: { commands: boolean; patches: boolean; reasoning: boolean },
  lastTurns: number | null = null,
): string {
  // `--last-turns` keeps the last turns and lists the earlier messages; a computer from before it ignores it.
  return (
    `ghostex export-transcript ${sessionChatSelector(sessionId, projectId)}` +
    ` --include-commands ${include.commands} --include-patches ${include.patches}` +
    ` --include-reasoning ${include.reasoning}` +
    (lastTurns !== null ? ` --last-turns ${Math.max(1, Math.floor(lastTurns))}` : '') +
    ' --json'
  );
}

/** Handoff's History hint: the turns and the file's size for each last N, without writing a file. */
export function countSessionTranscriptTurnsCommand(
  sessionId: string,
  projectId: string,
  include: { commands: boolean; patches: boolean; reasoning: boolean },
): string {
  return (
    `ghostex count-transcript-turns ${sessionChatSelector(sessionId, projectId)}` +
    ` --include-commands ${include.commands} --include-patches ${include.patches}` +
    ` --include-reasoning ${include.reasoning} --json`
  );
}

/*
 * Find (the GUI for `gx f`) over SSH. Prompt history lives on the machine that
 * ran the agent, so the phone reaches it through the same verb-runner pattern
 * as Session Chat above. Every follow-up verb addresses a result by the stable
 * `--key` a search row reported, never by a list position, so acting on a row
 * minutes later still lands on the prompt the phone displayed.
 */

export type FindPromptsSearchOptions = {
  agents?: readonly string[];
  groupByDay?: boolean;
  includeFacets?: boolean;
  /** Every agent this phone can show; gxserver sends rows of a newer agent only when it is named here. */
  knownAgents?: readonly string[];
  limit?: number;
  offset?: number;
  project?: string;
  query?: string;
  refresh?: boolean;
  textLimit?: number;
};

function nonNegativeIntegerFlag(name: string, value: number | undefined, label: string): string {
  if (value === undefined) return '';
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Ghostex ${label} must be a non-negative whole number.`);
  }
  return ` ${name} ${value}`;
}

/** `ghostex search-agent-prompts [...] --json` */
export function searchAgentPromptsCommand(options?: FindPromptsSearchOptions): string {
  const parts = ['ghostex search-agent-prompts'];
  const query = options?.query ?? '';
  if (query.length > 0) parts.push(`--query ${shellQuote(query)}`);
  const project = options?.project?.trim() ?? '';
  if (project.length > 0) parts.push(`--project ${shellQuote(project)}`);
  const agents = options?.agents ?? [];
  if (agents.length > 0) parts.push(`--agents ${shellQuote(agents.join(','))}`);
  // An older `ghostex` ignores this flag and sends the agents every phone knows.
  const knownAgents = options?.knownAgents ?? [];
  if (knownAgents.length > 0) parts.push(`--known-agents ${shellQuote(knownAgents.join(','))}`);
  if (options?.groupByDay !== undefined) {
    parts.push(`--group-by-day ${options.groupByDay ? 'true' : 'false'}`);
  }
  if (options?.includeFacets !== undefined) {
    parts.push(`--include-facets ${options.includeFacets ? 'true' : 'false'}`);
  }
  if (options?.refresh !== undefined) {
    parts.push(`--refresh ${options.refresh ? 'true' : 'false'}`);
  }
  parts.push(nonNegativeIntegerFlag('--limit', options?.limit, 'prompt search limit').trim());
  parts.push(nonNegativeIntegerFlag('--offset', options?.offset, 'prompt search offset').trim());
  parts.push(nonNegativeIntegerFlag('--text-limit', options?.textLimit, 'prompt text limit').trim());
  parts.push('--json');
  return parts.filter((part) => part.length > 0).join(' ');
}

function promptKeyFlag(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length === 0) throw new Error('Ghostex prompt key is required.');
  return `--key ${shellQuote(trimmed)}`;
}

/** `ghostex read-agent-prompt-text --key <key> --json` */
export function readAgentPromptTextCommand(key: string): string {
  return `ghostex read-agent-prompt-text ${promptKeyFlag(key)} --json`;
}

/** `ghostex toggle-agent-prompt-favorite --key <key> [--favorite b] --json` */
export function toggleAgentPromptFavoriteCommand(key: string, favorite?: boolean): string {
  const favoriteFlag = favorite === undefined ? '' : ` --favorite ${favorite ? 'true' : 'false'}`;
  return `ghostex toggle-agent-prompt-favorite ${promptKeyFlag(key)}${favoriteFlag} --json`;
}

/** `ghostex resolve-agent-prompt-launch --key <key> [--action a] [--fork-agent id] --json` */
export function resolveAgentPromptLaunchCommand(key: string, action: 'fork' | 'resume', forkAgent?: string): string {
  const fork = forkAgent?.trim() ?? '';
  const forkFlag = fork.length > 0 ? ` --fork-agent ${shellQuote(fork)}` : '';
  return `ghostex resolve-agent-prompt-launch ${promptKeyFlag(key)} --action ${action}${forkFlag} --json`;
}

/*
 * Closed sessions for the Sessions search, over SSH like Find above: the list
 * the desktop's Sessions search pages through, and the daemon-owned restore
 * (server/src/ghostex_cli/previous_sessions.rs). A computer whose Ghostex
 * predates the verbs answers "Unknown command", which the search shows as
 * closed sessions being unavailable there.
 */

/** `ghostex previous-sessions [--query q] [--cursor c] [--project-id id] --limit n --json` */
export function previousSessionsCommand(options: {
  query?: string;
  cursor?: string;
  projectId?: string;
  limit: number;
  /** Also match what was said in each chat (`--chat-search`); an older ghostex ignores it. */
  chatSearch?: boolean;
}): string {
  const parts = ['ghostex previous-sessions'];
  const query = options.query?.trim() ?? '';
  if (query.length > 0) parts.push(`--query ${shellQuote(query)}`);
  const cursor = options.cursor?.trim() ?? '';
  if (cursor.length > 0) parts.push(`--cursor ${shellQuote(cursor)}`);
  const projectId = options.projectId?.trim() ?? '';
  if (projectId.length > 0) parts.push(`--project-id ${shellQuote(projectId)}`);
  parts.push(`--limit ${Math.max(1, Math.floor(options.limit))}`);
  if (options.chatSearch === true && query.length > 0) parts.push('--chat-search');
  parts.push('--json');
  return parts.join(' ');
}

/** `ghostex restore-previous-session --project-id <id> --session-id <id> --json` */
export function restorePreviousSessionCommand(projectId: string, sessionId: string): string {
  return `ghostex restore-previous-session --project-id ${shellQuote(requirePositional(projectId, 'project id'))} --session-id ${shellQuote(requirePositional(sessionId, 'session id'))} --json`;
}

/*
 * Scheduled automations over SSH (fallback when a computer has no warm gxserver HTTP forward).
 * These verbs already exist on gxserver (server/src/ghostex_cli/automations.rs).
 */

function automationProjectFlags(project?: { projectId?: string; projectPath?: string }): string {
  const parts: string[] = [];
  const projectId = project?.projectId?.trim() ?? '';
  const projectPath = project?.projectPath?.trim() ?? '';
  if (projectId.length > 0) parts.push(`--project-id ${shellQuote(projectId)}`);
  if (projectPath.length > 0) parts.push(`--project-path ${shellQuote(projectPath)}`);
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

/** `ghostex automation-state [--project-id <id>] [--project-path <path>]` */
export function automationStateCommand(project?: { projectId?: string; projectPath?: string }): string {
  return `ghostex automation-state${automationProjectFlags(project)}`;
}

/** `ghostex automation-set-enabled --automation-id <id> --enabled <true|false> [--project-id <id>] [--project-path <path>]` */
export function automationSetEnabledCommand(
  automationId: string,
  enabled: boolean,
  project?: { projectId?: string; projectPath?: string },
): string {
  return (
    `ghostex automation-set-enabled --automation-id ${shellQuote(requireId(automationId, 'automation id'))}` +
    ` --enabled ${enabled ? 'true' : 'false'}${automationProjectFlags(project)}`
  );
}

/** `ghostex automation-save --definition-json <json> [--project-id <id>] [--project-path <path>]` */
export function automationSaveCommand(
  definition: Record<string, unknown>,
  project?: { projectId?: string; projectPath?: string },
): string {
  return `ghostex automation-save --definition-json ${shellQuote(JSON.stringify(definition))}${automationProjectFlags(project)}`;
}

/** `ghostex automation-delete --automation-id <id> [--project-id <id>] [--project-path <path>]` */
export function automationDeleteCommand(
  automationId: string,
  project?: { projectId?: string; projectPath?: string },
): string {
  return `ghostex automation-delete --automation-id ${shellQuote(requireId(automationId, 'automation id'))}${automationProjectFlags(project)}`;
}

/** `ghostex automation-run-now --automation-id <id> [--project-id <id>] [--project-path <path>]` */
export function automationRunNowCommand(
  automationId: string,
  project?: { projectId?: string; projectPath?: string },
): string {
  return `ghostex automation-run-now --automation-id ${shellQuote(requireId(automationId, 'automation id'))}${automationProjectFlags(project)}`;
}

/** `ghostex automation-mark-run-read --run-id <id> [--project-id <id>] [--project-path <path>]` */
export function automationMarkRunReadCommand(
  runId: string,
  project?: { projectId?: string; projectPath?: string },
): string {
  return `ghostex automation-mark-run-read --run-id ${shellQuote(requireId(runId, 'run id'))}${automationProjectFlags(project)}`;
}

/** `ghostex automation-cancel-reminder <id> [--project-id <id>] [--project-path <path>]` (gxserver 12.16+). */
export function automationCancelReminderCommand(
  reminderId: string,
  project?: { projectId?: string; projectPath?: string },
): string {
  return `ghostex automation-cancel-reminder ${shellQuote(requireId(reminderId, 'reminder id'))}${automationProjectFlags(project)}`;
}

/** `ghostex automation-archive-run --run-id <id> --remove-worktree false [--project-id <id>] [--project-path <path>]` */
export function automationArchiveRunCommand(
  runId: string,
  project?: { projectId?: string; projectPath?: string },
): string {
  return `ghostex automation-archive-run --run-id ${shellQuote(requireId(runId, 'run id'))} --remove-worktree false${automationProjectFlags(project)}`;
}
