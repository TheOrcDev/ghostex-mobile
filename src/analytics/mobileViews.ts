/**
 * Which phone screen a navigation route is, for the machine's usage analytics.
 *
 * The user asked which views are used the most (2026-10-27). The phone reports
 * a screen by one of these fixed names only: never a route parameter, a path,
 * a project or a session. gxserver accepts exactly this list (`SURFACES`,
 * `mobile_*`, in server/src/telemetry/taxonomy.rs) and drops anything else.
 * Kept free of native imports so `bun test` can check it.
 *
 * CDXC:Telemetry 2026-12-06 DECISION: the user approved (Q6 `phone_reliability_telemetry`) counting the
 * phone's Native Chat apart from its terminal (`mobile_chat`, reported by the Terminal screen itself,
 * `reportTerminalSurface` in clientView.ts) and the screens nobody could see: Can't reach
 * (`mobile_cant_reach`), Approvals (`mobile_approvals`), Attention (`mobile_attention`) and Usage
 * (`mobile_usage`). A gxserver whose `SURFACES` lacks a name drops it silently, so an older computer
 * records nothing for these and shows no error.
 */

export type MobileView =
  | 'mobile_add_project'
  | 'mobile_approvals'
  | 'mobile_attention'
  | 'mobile_browser'
  | 'mobile_cant_reach'
  | 'mobile_changes'
  | 'mobile_chat'
  | 'mobile_beads'
  | 'mobile_files'
  | 'mobile_find'
  | 'mobile_machines'
  | 'mobile_sessions'
  | 'mobile_settings'
  | 'mobile_terminal'
  | 'mobile_usage'
  | 'mobile_voice';

/**
 * The route that shows a session's Native Chat or its terminal. It has no fixed view: the Terminal
 * screen says which one is on screen (`mobile_chat` or `mobile_terminal`) whenever it changes.
 */
export const SESSION_ROUTE = 'Terminal';

const VIEW_BY_ROUTE: Record<string, MobileView> = {
  Sessions: 'mobile_sessions',
  Docs: 'mobile_files',
  DocViewer: 'mobile_files',
  Changes: 'mobile_changes',
  Beads: 'mobile_beads',
  Bead: 'mobile_beads',
  FindPrompts: 'mobile_find',
  FindPrompt: 'mobile_find',
  WebPreviewPorts: 'mobile_browser',
  WebPreview: 'mobile_browser',
  Voice: 'mobile_voice',
  Machines: 'mobile_machines',
  MachineForm: 'mobile_machines',
  MachineSection: 'mobile_machines',
  LinkComputers: 'mobile_machines',
  Mesh: 'mobile_machines',
  Settings: 'mobile_settings',
  SettingsPage: 'mobile_settings',
  ExtraKeysEditor: 'mobile_settings',
  AgentHotkeysEditor: 'mobile_settings',
  CommandPadKeysEditor: 'mobile_settings',
  LicenceNotice: 'mobile_settings',
  CrashReport: 'mobile_settings',
  AddProjectSource: 'mobile_add_project',
  AddProjectAsk: 'mobile_add_project',
  AddProjectLocal: 'mobile_add_project',
  AddProjectRepository: 'mobile_add_project',
  AddProjectDestination: 'mobile_add_project',
  CantReach: 'mobile_cant_reach',
  Approvals: 'mobile_approvals',
  AttentionList: 'mobile_attention',
  Usage: 'mobile_usage',
};

/** The view a route counts as, or null for setup and one-off screens (pairing, feedback) and the session route. */
export function mobileViewForRoute(routeName: string | undefined): MobileView | null {
  if (routeName === undefined) return null;
  return Object.prototype.hasOwnProperty.call(VIEW_BY_ROUTE, routeName) ? VIEW_BY_ROUTE[routeName] : null;
}

const VIEW_BY_PANE_KIND: Record<string, MobileView> = {
  session: 'mobile_terminal',
  /** A session pane showing its Native Chat (PaneContentView passes `chat` for it). */
  chat: 'mobile_chat',
  attention: 'mobile_attention',
  usage: 'mobile_usage',
  browser: 'mobile_browser',
  files: 'mobile_files',
  git: 'mobile_changes',
  agents: 'mobile_sessions',
};

/** The view a split-pane content kind counts as (tablet/Duo), or null when not in the surface table. */
export function mobileViewForPaneKind(kind: string | undefined): MobileView | null {
  if (kind === undefined) return null;
  return Object.prototype.hasOwnProperty.call(VIEW_BY_PANE_KIND, kind) ? VIEW_BY_PANE_KIND[kind] : null;
}

/** The computer a route names in its `machineId` parameter, if any. */
export function machineIdForRoute(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return null;
  const machineId = (params as { machineId?: unknown }).machineId;
  return typeof machineId === 'string' && machineId.length > 0 ? machineId : null;
}

/** `ghostex client-view --client mobile --view <name> --json`; the name is one of the fixed members above. */
export function clientViewCommand(view: MobileView): string {
  return `ghostex client-view --client mobile --view ${view} --json`;
}
