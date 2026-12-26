import type { AutomationAgentOption, AutomationDefinition, AutomationTargetProject } from '../automations/model';
import type { AddProjectSourceId } from '../addProject/client';
import type { ContextSession } from '../files/sessionContext';
import type { RemoteScreenLink } from '../notifications/screenTarget';
import type { SettingsPageId } from '../screens/settings/pages';
import type { SettingsSearchFocus } from '../screens/settings/search/settingsSearchFocus';

/**
 * Add/edit machine form params. `tailcatToken` prefills the Easy Connect
 * address when the scanner read a bare legacy address. `focus` opens the
 * editor with that field focused (Can't reach → Wrong password → Edit machine).
 * `machineId` alone opens that computer's page, with `at: 'power'` scrolled to its Power and memory; one part of its settings is `MachineSection`.
 */
export type MachineFormParams =
  | {
      machineId?: string;
      tailcatToken?: string;
      focus?: 'password';
      at?: 'power';
      section?: never;
    }
  | undefined;

export type MachineFormSection = 'name' | 'updates' | 'tools' | 'advanced';

/** One part of a saved computer's settings (`MachineSection`). */
export type MachineSectionParams = {
  machineId: string;
  section: MachineFormSection;
  tailcatToken?: never;
  focus?: never;
  at?: never;
};

/** Root native-stack route map. */
export type RootStackParamList = {
  /** First launch: shown only while no machine is saved. */
  Welcome: undefined;
  /** Add a computer: the connect steps, Scan the code, and the other ways (the old chooser's route). */
  ConnectChoose: undefined;
  /**
   * One scanner for both pairing codes. `rePairMachineId` makes an Easy Connect
   * code replace that machine's address and key instead of adding a machine.
   * `incomingCode` is a pairing link the system camera opened the app with
   * (src/app/deepLinks.ts); `at` tells two openings of the same link apart.
   */
  ScanCode:
    | {
        rePairMachineId?: string;
        incomingCode?: { payload: string; at: number };
        /** Opened by the 11.0.1 security notice: the computers to pair again, first one re-paired (src/app/securityNotice.ts). */
        securityNotice?: { computers: string[] };
        /** "Paste a code" (Other ways to connect): open on the paste sheet; the camera is asked for only after it closes. */
        startWith?: 'paste';
      }
    | undefined;
  /** The Tailscale (plain SSH over the tailnet) form: the manual "type the details" path. */
  TailscaleForm: MachineFormParams;
  /** Use SSH details: the Tailscale form without its Tailscale checks, worded like the desktop's Add a computer. */
  SshDetailsForm: undefined;
  /** The "Can't reach <computer>" checklist screen (registered once a machine exists). */
  CantReach: { machineId: string };
  /** Per-OS "turn on SSH access" instructions as a full screen. */
  SshAccessHelp: { platform?: 'macos' | 'windows' | 'linux' } | undefined;
  Sessions: undefined;
  /** The voice agent's conversation screen (the top bar's Voice button, the "Voice mode on" notification). */
  Voice: undefined;
  Machines: undefined;
  /**
   * Add/edit form. `tailcatToken` prefills the Easy Connect address when the
   * scanner read a bare legacy address (the Advanced "Pairing address" row).
   */
  MachineForm: MachineFormParams;
  /**
   * CDXC:Mobile 2026-11-27 WHY:
   * A computer page's rows open their own route. `navigate` to the route already on top only swaps its params, so while a section was a `MachineForm` param it replaced the computer's page and Back went straight to Machines. A `getId` was passed over: it also moves a matching screen up from lower in the stack.
   */
  MachineSection: MachineSectionParams;
  Terminal: { sessionKey: string; machineId: string; title?: string };
  /** A new chat its computer is still making (chat/native/startingChats.ts). */
  StartingChat: { startingId: string; title: string };
  /** Find Prompts: search every prompt this machine sent to an agent (`gx f`). */
  FindPrompts: { machineId: string };
  /** One Find result in full, addressed by its stable prompt key. */
  FindPrompt: { machineId: string; promptKey: string };
  /** A computer's screen, seen and driven from the phone (CDXC:RemoteScreen 2026-11-26 in remoteScreen/api.ts). */
  RemoteScreen: {
    machineId: string;
    windowId?: number;
    displayId?: number;
    lockWindowScope?: boolean;
  };
  /** Fresh waiting-window snapshot with one-tap approval card and Displays and windows picker. */
  RemoteScreenSnapshot: RemoteScreenLink;
  /** Web preview opening screen: enter an address or select a listening port. */
  WebPreviewPorts: { machineId: string };
  /** Browse a computer-side port through SSH, or an ordinary website directly. */
  WebPreview: { machineId: string } & (
    | {
        remotePort: number;
        path?: string;
        scheme?: 'http' | 'https';
        /** The loopback host the link named (`localhost` when absent), which the computer dials. */
        host?: string;
        url?: never;
      }
    | { url: string; remotePort?: never; path?: never; scheme?: never; host?: never }
  );
  /**
   * Files: a project's file browser, the whole project folder by folder with search, Recently changed on top.
   * `session`: the agent session it was opened from (the terminal screen's menu), which Reference in Session
   * fills; absent when opened from a project's menu.
   */
  Docs: {
    machineId: string;
    projectId: string;
    projectName: string;
    projectPath: string;
    session?: ContextSession;
  };
  /** A project's Changes, read-only: its diff against main or HEAD, as the desktop Changes tab shows it. */
  Changes: { machineId: string; projectId: string; projectName: string };
  /**
   * A project's beads, as the desktop Beads view's Tree lists them. `projectPath`: the project's folder on the
   * computer, sent with every read and write as the desktop does; empty when the phone does not know it.
   */
  Beads: { machineId: string; projectId: string; projectName: string; projectPath: string };
  /** One bead of that project, full screen; back returns to the list where it was. */
  Bead: { machineId: string; projectId: string; projectPath: string; beadId: string };
  /** A project's name and icon (Edit Project). */
  ProjectEditor: { machineId: string; projectId: string };
  /** Makes a Space (`spaceId` null) or changes one, on the computer that has it. */
  SpaceEditor: {
    /** The computer whose Spaces and projects the form shows and saves. */
    machineId: string;
    /** The computer the list stands on, whose shown Space a new one becomes. */
    listMachineId: string;
    spaceId: string | null;
    /** The workspace of the Space; null on a computer without workspaces. */
    workspaceId: string | null;
  };
  /**
   * Automations (GitHub #708): scheduled automations, Runs and Triage on a connected computer,
   * optionally scoped to one project (opened from a project menu) or all projects (main menu / Settings search).
   */
  Automations:
    | {
        machineId?: string;
        projectId?: string;
        projectName?: string;
        projectPath?: string;
      }
    | undefined;
  /**
   * Creates an automation (`automation` null) or edits one. The Automations list hands over what it already read from
   * the computer: its agents, the projects to pick from, and the project its own list is narrowed to.
   */
  AutomationEditor: {
    machineId: string;
    automation: AutomationDefinition | null;
    agents: readonly AutomationAgentOption[];
    projects: readonly AutomationTargetProject[];
    projectId: string | null;
    defaultAgentId: string | null;
  };
  /** Media Gen gallery & quick generator backed by the main computer. */
  MediaGen:
    | {
        machineId?: string;
      }
    | undefined;
  /**
   * One file from the computer, by absolute path. `fragment` scrolls to an anchor
   * (a link such as `other.md#setup`). Files uses the same viewer for rendered documents, source and metadata.
   */
  DocViewer: {
    machineId: string;
    path: string;
    fragment?: string;
    /** The session's project, whose file link streams a video or audio file (`docs/mediaStream.ts`). */
    projectId?: string;
    /** Opened from Files: that project's folder, for a computer whose list of projects is not here yet. */
    projectPath?: string;
    /** Opened from Files: the file's path in the project, which Share… fetches. */
    entryPath?: string;
    /** Opened from Files: the listed size; null when unknown. Enables the browser's preview policy. */
    size?: number | null;
    /** Opened from Files from an agent session: the session Reference in Session fills. */
    session?: ContextSession;
    /** Opened from a line Files' text search found (1-based): the file as source, at that line. */
    line?: number;
  };
  /**
   * Send Bug / Feedback; `machineId` is the computer the "Collect details with AI to help the developer" switch uses,
   * `crashReportId` a stored crash report to attach (the next-launch crash prompt), `collectWithAgent`
   * starts with that switch on (the chat's Copy Report).
   */
  Feedback: { machineId?: string; crashReportId?: string; collectWithAgent?: boolean } | undefined;
  /** Settings home: the list of Settings pages. */
  Settings: undefined;
  /**
   * One Settings page, including Notifications, Live Activity and Licences.
   * `listOffset`: in two columns, where the Settings list stood when a row opened this page, so the
   * list this screen draws starts there. `focus`: opened from a Settings search result, the row it scrolls to and
   * flashes.
   */
  SettingsPage: { page: SettingsPageId; listOffset?: number; focus?: SettingsSearchFocus };
  /** Notifications: the attention list, what needs the user on every computer (the bell on the Sessions screen). */
  AttentionList: undefined;
  /** The Inbox of every project (`inbox/list.ts`), from its row on the Sessions screen. */
  Inbox: undefined;
  /** Catch up through it (`inbox/runStore.ts` holds the run). */
  InboxCatchUp: undefined;
  /** Share into Ghostex: the chat picker for what another app shared (`share/shareInbox.ts`). */
  ShareToChat: undefined;
  /**
   * Usage: the usage meters of a computer's Claude and Codex accounts, full screen (a usage pane's content when the
   * Duo folds).
   */
  /** `paneKey`: the usage pane it was opened from, whose tab it keeps. */
  Usage: { machineId: string; paneKey?: string };
  /**
   * Accounts: a computer's saved Claude and Codex accounts and their sign-ins, with a computer switch at the top
   * (src/accounts/). `reconnectAccountId`: the account whose sign-in starts once the accounts are read (the chat
   * panel's Reconnect).
   */
  Accounts: { machineId: string; reconnectAccountId?: string };
  /** CLIProxyAPI status: hubs, session affinity, and Claude/Codex account status and cooldowns (JS-only OTA). */
  CliProxyStatus: { machineId?: string } | undefined;
  /** Approvals (GitHub #495): the requests waiting on a computer for its owner, approved with Face ID / fingerprint. */
  Approvals: { machineId: string };
  /** Import from computer: that computer's Import Chats, run from the phone (src/screens/ImportChatsScreen.tsx). */
  ImportChats: { machineId: string };
  /** Connect to another computer: the computer page's last More row, a Connect for each other computer on this phone. */
  LinkComputers: { machineId: string };
  /** Your mesh, as that computer knows it: its computers and a change to ask for (src/screens/MeshScreen.tsx). */
  Mesh: { machineId: string };
  ExtraKeysEditor: undefined;
  AgentHotkeysEditor: undefined;
  /** Settings > Keyboard > Pad keys: what the Befehlspad's nine positions do. */
  CommandPadKeysEditor: undefined;
  /** Settings › Licences: one component's licence texts, by the `name` and `version` of its notices entry. */
  LicenceNotice: { name: string; version: string };
  /** Settings › Devices › Crash reports: one kept crash report, by its id (iOS). */
  CrashReport: { id: string };
  /** Add Project step 1: pick a source on an already-chosen machine. */
  AddProjectSource: { machineId: string };
  /** Add Project › Ask an agent: say which project it should get. */
  AddProjectAsk: { machineId: string };
  /** Add Project local branch: type or browse a folder, then register it. */
  AddProjectLocal: { machineId: string; initialPath?: string };
  /** Add Project clone branch: enter a URL or a provider repository path. */
  AddProjectRepository: { machineId: string; source: AddProjectSourceId };
  /** Add Project clone branch: choose where the repository is cloned to. */
  AddProjectDestination: {
    machineId: string;
    remoteUrl: string;
    repositoryTitle: string;
    repositoryUrl: string;
  };
};
