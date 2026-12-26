/**
 * Where a compaction setting the chat names is in Settings: every agent's on Settings › Agents, one agent's on that
 * agent's page. Plain data, so a chat does not load Settings search for it.
 * SEE-ALSO: packages/gx-chat-core/src/transcript/compaction.rs `setting_title` (the names it is asked with).
 */

import type { AgentPageId, SettingsPageId } from './pages';
import type { SettingsSearchFocus } from './search/settingsSearchFocus';

const AGENT_OF: Readonly<Record<string, AgentPageId>> = {
  'Compact idle Claude chats automatically': 'agent-claude',
  'Compact idle Antigravity chats automatically': 'agent-antigravity',
  'Compact idle OpenCode chats automatically': 'agent-opencode',
  'Compact idle Grok Build chats automatically': 'agent-grok',
};

export function compactionPlace(title: string): { page: SettingsPageId; focus: SettingsSearchFocus } {
  const at = Date.now();
  const agent = AGENT_OF[title];
  if (agent !== undefined) {
    const label = 'Compact idle chats automatically';
    return { page: agent, focus: { section: 'settings:agent:long-chats', target: { kind: 'row', label }, at } };
  }
  const target = { kind: 'row', label: title } as const;
  return title === 'Compact workers before a coordinator returns to them'
    ? { page: 'agent-claude', focus: { section: 'settings:agent:long-chats', target, at } }
    : { page: 'agents', focus: { section: 'settings:agents:every-agent', target, at } };
}
