/**
 * Another agent's model picked in Ghostex AI's own chat on a computer whose Ghostex is from before 2026-12-24 (the
 * core's `changeChiefAgent`): Ghostex AI moves to a new chat on that agent with its memory and threads, asked as Change
 * Agent on its row does there. A newer computer changes the agent of the same chat, as in every other chat.
 * SEE-ALSO: apps/desktop/src/app/native_sidebar/chief_agents.rs (`change_chief_agent_from_chat`),
 * screens/SessionsScreen.tsx (`runChief`, the row's Change Agent).
 */

import { useState } from 'react';

import { reportMissingAgentError } from '../../agents/missingAgent';
import { chiefSetAgentCommand, chiefStatusCommand } from '../../commands/ghostexCli';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { runGhostexCli } from '../../components/sessions/cli';
import { CHIEF_CHANGE_AGENT_BODY, CHIEF_CHANGE_AGENT_TITLE, parseChiefAgents } from '../../contract/chief';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { openSessionTab } from './sessionShell';

/** The core's `changeChiefAgent` params. */
export type ChiefAgentPick = { provider: string; model: string; effort: string };

const FAILED_TITLE = "The agent didn't change";

export function ChiefAgentChange({
  pick,
  machine,
  projectId,
  sessionId,
  onClose,
  onFailure,
}: {
  pick: ChiefAgentPick | null;
  machine: MachineConnectionTarget;
  /** The chat the pick was made in. */
  projectId: string;
  sessionId: string;
  onClose: () => void;
  onFailure: (title: string, message: string) => void;
}) {
  const [starting, setStarting] = useState(false);
  if (pick === null) return null;

  const change = async (): Promise<void> => {
    const status = await runGhostexCli(machine, chiefStatusCommand());
    // An open chat can still say it is Ghostex AI after another client replaced it.
    const current = (status.json as { chief?: { projectId?: unknown; sessionId?: unknown } } | null)?.chief;
    if (current?.projectId !== projectId || current.sessionId !== sessionId) {
      onFailure(
        'This is an earlier chat',
        'Ghostex AI has moved to a newer chat. Open it from the list to change its agent.',
      );
      return;
    }
    const agent = parseChiefAgents(status.json).find((candidate) => candidate.family === pick.provider);
    if (agent === undefined) {
      onFailure("Ghostex AI can't run on that agent", 'Pick one that Change Agent lists: hold Ghostex AI in the list.');
      return;
    }
    const answer = await runGhostexCli(machine, chiefSetAgentCommand(agent.agentId, pick));
    const chief = (answer.json as { chief?: { projectId?: unknown; sessionId?: unknown } } | null)?.chief;
    if (typeof chief?.sessionId === 'string' && typeof chief.projectId === 'string') {
      await openSessionTab(machine, chief.sessionId, chief.projectId);
    }
  };

  return (
    <ConfirmDialog
      visible
      title={CHIEF_CHANGE_AGENT_TITLE}
      body={CHIEF_CHANGE_AGENT_BODY}
      confirmLabel="Change Agent"
      onConfirm={() => {
        if (starting) return;
        setStarting(true);
        onClose();
        void change()
          .catch((error: unknown) => {
            if (reportMissingAgentError(machine.id, error)) return;
            onFailure(FAILED_TITLE, error instanceof Error ? error.message : String(error));
          })
          .finally(() => setStarting(false));
      }}
      onCancel={onClose}
    />
  );
}
