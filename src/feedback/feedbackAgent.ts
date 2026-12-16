/**
 * The agent and model Send Bug / Feedback's Start Agent runs, as the computer's pop-up shows them
 * (apps/desktop/src/app/window/feedback_modal/agent_pill.rs): the computer's gxserver lists its agents
 * and Default Prompt Agent (`feedbackAgentOptions`), and the agent and model picked for bug reports are
 * kept on this phone. Without a pick the phone sends no agent and gxserver starts Default Prompt Agent.
 *
 * CDXC:Feedback 2026-12-16 DECISION: see server/src/feedback/agent_choice.rs (issue #1706, Q1698 and
 * Q1700): the pill shows the agent and model before Start, picks another for bug reports, and where the
 * default comes from sits behind an info icon.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

export type FeedbackAgentOption = {
  agentId: string;
  name: string;
  icon: string;
  /** The model its new sessions start on; null when the agent picks its own. */
  usualModel: string | null;
  models: { value: string; label: string }[];
};

export type FeedbackAgentOptions = {
  defaultAgentId: string | null;
  agents: FeedbackAgentOption[];
};

export type FeedbackAgentPick = { agentId: string; model: string | null };

export type FeedbackAgentChoice = {
  agent: FeedbackAgentOption;
  /** The picked model, or null for the agent's usual one. */
  model: { value: string; label: string } | null;
  /** Differs from Default Prompt Agent on its usual model. */
  picked: boolean;
};

const PICK_KEY = 'feedback.agentPick.v1';

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** gxserver's `feedbackAgentOptions` answer, or null when it lists no agent. */
export function parseFeedbackAgentOptions(answer: unknown): FeedbackAgentOptions | null {
  if (answer === null || typeof answer !== 'object') return null;
  const raw = answer as { defaultAgentId?: unknown; agents?: unknown };
  const agents = (Array.isArray(raw.agents) ? raw.agents : [])
    .map((entry: unknown): FeedbackAgentOption | null => {
      if (entry === null || typeof entry !== 'object') return null;
      const agent = entry as Record<string, unknown>;
      const agentId = text(agent.agentId);
      if (agentId.length === 0) return null;
      const usual = text(agent.usualModel);
      const models = (Array.isArray(agent.models) ? agent.models : [])
        .map((row: unknown) => {
          const model = (row ?? {}) as Record<string, unknown>;
          return { value: text(model.value), label: text(model.label) };
        })
        .filter((model) => model.value.length > 0 && model.label.length > 0);
      return {
        agentId,
        name: text(agent.name) || agentId,
        icon: text(agent.icon),
        usualModel: usual.length > 0 ? usual : null,
        models,
      };
    })
    .filter((agent): agent is FeedbackAgentOption => agent !== null);
  if (agents.length === 0) return null;
  const defaultAgentId = text(raw.defaultAgentId);
  return { defaultAgentId: defaultAgentId.length > 0 ? defaultAgentId : null, agents };
}

function defaultAgent(options: FeedbackAgentOptions): FeedbackAgentOption {
  return options.agents.find((agent) => agent.agentId === options.defaultAgentId) ?? options.agents[0]!;
}

/** What Start Agent runs: the pick when this computer has that agent, else the default. */
export function feedbackAgentChoice(
  options: FeedbackAgentOptions,
  pick: FeedbackAgentPick | null,
): FeedbackAgentChoice {
  const fallback = defaultAgent(options);
  const agent = pick === null ? undefined : options.agents.find((entry) => entry.agentId === pick.agentId);
  if (agent === undefined) return { agent: fallback, model: null, picked: false };
  const model = pick?.model == null ? null : (agent.models.find((entry) => entry.value === pick.model) ?? null);
  return { agent, model, picked: agent.agentId !== fallback.agentId || model !== null };
}

/** The pick as stored: none when it is the default on its usual model. */
export function normalizedPick(options: FeedbackAgentOptions, pick: FeedbackAgentPick | null): FeedbackAgentPick | null {
  if (pick === null) return null;
  return pick.model === null && pick.agentId === defaultAgent(options).agentId ? null : pick;
}

export async function readFeedbackAgentPick(): Promise<FeedbackAgentPick | null> {
  try {
    const raw = await AsyncStorage.getItem(PICK_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as { agentId?: unknown; model?: unknown };
    const agentId = text(parsed.agentId);
    const model = text(parsed.model);
    return agentId.length === 0 ? null : { agentId, model: model.length > 0 ? model : null };
  } catch {
    return null;
  }
}

export function storeFeedbackAgentPick(pick: FeedbackAgentPick | null): void {
  const write = pick === null ? AsyncStorage.removeItem(PICK_KEY) : AsyncStorage.setItem(PICK_KEY, JSON.stringify(pick));
  void write.catch(() => undefined);
}
