/**
 * Run with `bun test src/contract/mobileSummary/neonHub.test.ts`. A Neon Hub session as a computer sends it (id
 * `neon-hub`, icon `neon`, name "Neon Hub"): its logo and name in the list, its place in the chat list, and its Live
 * Activity row. "Neon" is also Gemini 4 Neon, the model Antigravity runs, so the word alone is never Neon Hub.
 */

import { SESSION_CHAT_SUPPORTED_AGENT_IDS } from '../../chat/session-chat-agents.generated';
import {
  agentFamilyIcon,
  agentIconTint,
  agentOffersModel,
  resolveAgentArtId,
  resolveAgentIconId,
  sessionAgentName,
} from './agentIcons';
import { candidateFor } from '../../notifications/contentState';
import { normalizeMobileSummary } from './parseSummary';

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types).
type Matchers = { toBe(expected: unknown): void; toEqual(expected: unknown): void; not: Matchers };
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

const summaryOf = (session: Record<string, unknown>) =>
  normalizeMobileSummary({
    projects: [{ projectId: 'P1', name: 'Site' }],
    sessions: [{ sessionId: 'S1', projectId: 'P1', provider: 'zmx', title: 'Fix the page', ...session }],
  })!;
const NEON_HUB = { agent: 'neon-hub', agentIcon: 'neon', agentName: 'Neon Hub' };

test('a Neon Hub session has its own logo, color and name', () => {
  const session = summaryOf(NEON_HUB).sessions[0];
  expect(resolveAgentIconId(session.agentIcon, session.agentName)).toBe('neon');
  expect(resolveAgentArtId(session.agentIcon, session.agentName)).toBe('neon');
  expect(agentIconTint('neon')).toBe('#37C38F');
  expect(sessionAgentName(session)).toBe('Neon Hub');
});

test('its id and its name each lead to it without the icon', () => {
  for (const name of ['neon-hub', 'Neon Hub', ' NEON HUB ']) {
    expect(resolveAgentIconId(undefined, name)).toBe('neon');
    expect(resolveAgentIconId(name)).toBe('neon');
  }
  expect(sessionAgentName({ agent: 'neon-hub', agentName: 'neon-hub', agentIcon: 'neon' })).toBe('Neon Hub');
});

test('the word neon alone is no agent, and Antigravity stays Antigravity', () => {
  for (const name of ['neon', 'Neon', 'gemini-4-neon', 'Gemini 4 Neon']) {
    expect(resolveAgentIconId(undefined, name)).toBe('terminal');
    expect(resolveAgentIconId('antigravity-cli', name)).toBe('antigravity-cli');
    expect(sessionAgentName({ agent: 'antigravity', agentName: name, agentIcon: 'antigravity-cli' })).toBe(name);
  }
});

test('the chat list knows the icon id the phone looks agents up by', () => {
  for (const id of ['neon', 'neon-hub', 'opencode', 'antigravity-cli']) {
    expect(SESSION_CHAT_SUPPORTED_AGENT_IDS.includes(id)).toBe(true);
  }
});

test('it runs as OpenCode where only the agent under it counts', () => {
  expect(agentFamilyIcon('neon')).toBe('opencode');
  expect(agentFamilyIcon('opencode')).toBe('opencode');
  expect(agentFamilyIcon('antigravity-cli')).toBe('antigravity-cli');
});

test('a model pick handed off goes to Neon Hub only with a model of the gateway', () => {
  expect(agentOffersModel('neon', 'neon/kimi-k3')).toBe(true);
  expect(agentOffersModel('neon', 'openai/gpt-6-luna')).toBe(false);
  expect(agentOffersModel('opencode', 'openai/gpt-6-luna')).toBe(true);
});

test("a Live Activity row draws a mark the installed app has, under Neon Hub's name", () => {
  const at = Date.parse('2026-12-24T12:00:00Z');
  const summary = summaryOf({
    ...NEON_HUB,
    activity: 'working',
    status: 'working',
    isLive: true,
    workingStartedAt: '2026-12-24T11:59:00Z',
  });
  const row = candidateFor('m1', summary.sessions[0], summary.capabilities, at)?.shown?.row;
  expect(row?.agentIcon).toBe('opencode');
  expect(row?.agentTint).toBe(0x6d96c0);
  expect(row?.agentName).toBe('Neon Hub');
});
