/**
 * The settings Settings search finds that only the computer has: under "Only on the computer" each says where it is,
 * with a button that opens that page in Ghostex there.
 *
 * CDXC:Settings 2026-12-24 DECISION: User (phone Settings page 2) picked "Say where it is, and open it there": "The button opens that page in Ghostex on the computer. It needs a computer with the new Ghostex; an older one shows only where it is." They show only in a search. Among them are the pages and rows that left the phone the same day: Background model; Media Gen's API keys, workers, models and main computer; Customize coordinator; and No project chats start in.
 *
 * What a window of one computer looks like (its themes, fonts, sizes, sidebar and window layout) is left out: the user's
 * rule in AGENTS.md, "phone shouldn't care about theme being changed on the pc".
 *
 * The words come from the computer's own Settings catalog. After changing a list here run
 * `node scripts/generate-settings-search-words.mjs`, which writes computerOnlySettings.generated.ts from them.
 * SEE-ALSO: packages/gx-core/src/renderer_commands/verbs.rs (`SETTINGS_MODAL_TABS`, the pages a computer opens by name).
 */

import { COMPUTER_ONLY_SETTINGS, type ComputerOnlySetting } from './computerOnlySettings.generated';
import { anyMatches, SearchPattern, searchTrim } from './fuzzyMatch';

/** Pages of the computer's Settings whose every row is listed, but for `ON_THE_PHONE_TOO`. */
export const COMPUTER_ONLY_PAGES = [
  'backgroundModel',
  'mediaGen',
  'projects',
  'workspaces',
  'cloudBoxes',
  'storage',
  'system',
  'browser',
  'browserUse',
  'browserProfiles',
  'computerUse',
  'tools',
  'sharing',
  'secrets',
  'osIntegration',
  'beads',
  'freefall',
  'grokBot',
  'debugging',
];

/** Pages found only by their own name: their rows are lists of apps, extensions or shortcuts. */
export const COMPUTER_ONLY_PAGE_NAMES = ['extensions', 'openTargets', 'actions', 'hotkeys'];

/** Rows of those pages the phone changes somewhere too. */
export const ON_THE_PHONE_TOO = [
  'keepAwakeAlways',
  'memoryGuardEnabled',
  'memoryGuardNotify',
  'mediaGenConfirmAbove',
  'mediaGenDailyCap',
  // The phone's own Media Gen page is the result for that name.
  'page:mediaGen',
];

/** Rows of pages the phone has as well, which only the computer shows. */
export const COMPUTER_ONLY_ROWS = [
  // Chat, Chat Box
  'workItemTopics',
  'chatSendOnPick',
  'chatAnswersWaitForIdle',
  'chatPageOpenTarget',
  'sessionChatConfirmEscapeInterrupt',
  'chatTabQueues',
  'chatAutoList',
  'chatBranchChangedCard',
  // Sessions
  'closeEmptySessionsOnNew',
  'confirmSessionClose',
  'sleepSessionWhenParking',
  'autoParkIdleSessions',
  'autoParkWhenPullRequestMerges',
  'showTagMenuWhenParking',
  'unparkAfterSendingMessage',
  'titleSessionsByBranch',
  'offerCleanupWhenPrMerges',
  // Terminal
  'ghosttySettingsActions',
  // Notifications
  'workerNotifications',
  'resetExpirySystemNotifications',
  // Updates
  'updatesAutoUpdate',
  'downloadProxy',
  // Accounts
  'claudeFableFallbackToOpus',
  'claudeAutoRedeemExpiringResets',
  'claudeAutoRedeemResetsAtLimit',
  'codexAutoRedeemExpiringResets',
  'codexAutoRedeemResetsAtLimit',
  // Agents
  'defaultPromptAgent',
  'addCustomAgent',
  'claudeInChrome',
  'chatStatusLineCommand',
  'claudeMemory',
  'codexMemory',
  'piMessagesWhileWorking',
  'agentModelsFollowNewest',
  'leanCodexWorkers',
  'gbotsChiefAddsOnItsOwn',
  'readAgentLiveStatus',
  'useAgentHooks',
  'agentGhostexNote',
  'sessionDetailsClaudeTaskTools',
  // Permissions and Autopilot
  'permissionsOpenPages',
  'permissionsAgentModes',
  'permissionsHomeFolders',
  'autopilotAnswerLivePages',
  // Coordinators
  'orchestratorPlaybook',
  'coordinatorAwayAfter',
  'coordinatorKeepMemoryFree',
  'coordinatorKeepStorageFree',
  'coordinatorAccounts',
  'coordinatorBoardView',
  // Dictation
  'dictateHotkey',
  'dictateHotkeyMode',
  'dictateInsertSpacing',
  // Sync
  'syncSpaces',
  'syncAppearance',
  'syncAgentDefaults',
  'syncAgents',
  'syncSkills',
  'syncAccounts',
  'syncBoosts',
  'syncSoundsAndNotifications',
  'syncKeybindings',
  'syncCoordinator',
  'syncAutopilot',
  'syncComputerList',
  'settingsExport',
  'settingsImport',
];

/** Words the phone called a row by before it left. */
const FORMER_NAMES: Readonly<Record<string, readonly string[]>> = {
  ghosttySettingsActions: ['Import from Ghostty'],
  orchestratorPlaybook: ['playbook', 'overrides', 'extra rules', 'worker rules', 'reply length', 'reminders'],
  mediaGenImageModels: ['fallback', 'default model'],
  mediaGenVideoModels: ['fallback', 'default model', 'ask which video model'],
  noProjectChatsFolder: ['no project folder'],
};

export type { ComputerOnlySetting };

/** The computer-only settings `query` finds, a match in the name before one in the other words. */
export function searchComputerOnlySettings(query: string): ComputerOnlySetting[] {
  const trimmed = searchTrim(query);
  if (trimmed === '') return [];
  const lower = trimmed.toLowerCase();
  const pattern = new SearchPattern(trimmed);
  const ranked: { setting: ComputerOnlySetting; rank: number }[] = [];
  for (const setting of COMPUTER_ONLY_SETTINGS) {
    const title = setting.title.toLowerCase();
    if (title.startsWith(lower) || title.includes(` ${lower}`)) ranked.push({ setting, rank: 0 });
    else if (anyMatches(pattern, [setting.title])) ranked.push({ setting, rank: 1 });
    else if (anyMatches(pattern, [setting.page, ...setting.words, ...(FORMER_NAMES[setting.key] ?? [])])) {
      ranked.push({ setting, rank: 2 });
    }
  }
  return ranked.sort((a, b) => a.rank - b.rank).map(({ setting }) => setting);
}
