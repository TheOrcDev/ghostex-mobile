import {
  EMPTY_AGENT_CHOICES,
  rememberAgentChoice,
  resolveAgentChoice,
  type AgentChoiceContext,
  type AgentChoiceScope,
} from './agentChoice';

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit`.
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(expected: unknown): void };

const agents = [{ agentId: 'codex' }, { agentId: 'claude' }, { agentId: 'pi' }];

function at(project: string, defaultAgentId: string, scope: AgentChoiceScope = 'project'): AgentChoiceContext {
  return { scope, place: { project: `m:${project}`, space: null }, defaultAgentId };
}

const started = (choices: typeof EMPTY_AGENT_CHOICES, context: AgentChoiceContext): string | undefined =>
  resolveAgentChoice(agents, choices, context)?.agentId;

test('without a Default agent a project with no pick starts the last one picked', () => {
  const choices = rememberAgentChoice(EMPTY_AGENT_CHOICES, 'codex', at('site', '').place, '');
  expect(started(choices, at('notes', ''))).toBe('codex');
});

test('the Default agent starts every project without its own pick', () => {
  const choices = rememberAgentChoice(EMPTY_AGENT_CHOICES, 'codex', at('site', 'pi').place, 'pi');
  expect(started(choices, at('notes', 'pi'))).toBe('pi');
  expect(started(choices, at('site', 'pi'))).toBe('codex');
});

test('starting the Default agent is no pick', () => {
  const choices = rememberAgentChoice(EMPTY_AGENT_CHOICES, 'pi', at('site', 'pi').place, 'pi');
  expect(started(choices, at('site', 'claude'))).toBe('claude');
});

test('one choice for every project: the newer of the default and the pick', () => {
  const choices = rememberAgentChoice(EMPTY_AGENT_CHOICES, 'codex', at('site', 'pi').place, 'pi');
  expect(started(choices, at('notes', 'pi', 'everywhere'))).toBe('codex');
  expect(started(choices, at('notes', 'claude', 'everywhere'))).toBe('claude');
});
