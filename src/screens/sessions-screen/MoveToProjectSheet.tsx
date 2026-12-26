/**
 * Move to Project for a chat in No project: the project sheet, what the move asks before it goes, and the move
 * (./move-to-project.ts, where the user's decision lives).
 *
 * CDXC:Projects 2026-12-25 WHY:
 * The question used to be a dialog window of its own, opened as this sheet's window closed. iOS cannot present a window
 * while another is still closing, so it never showed: the pick did nothing and the list took no more presses. A window's
 * end can also be reported late, so "Stop and move" went out only at the next touch. The sheet now stays open until no
 * more questions can come, and `showAlert` draws them inside it (dialog/AlertHost.tsx).
 */

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { ChatMoveStopped, moveChat, readMoveQuestion, workingQuestion, type MoveQuestion } from '../../chat/native/chatMove';
import { ProjectPickerSheet } from '../../chat/native/composer/ProjectPickerSheet';
import { showAlert } from '../../components/common/dialog/alert';
import { moveToProjectChoicesNow, projectMoveRequest } from './move-to-project';
import type { SessionContext } from './session-actions';

export function MoveToProjectSheet({
  ctx,
  onClose,
  onNotMoved,
}: {
  /** The chat to move, or null while the sheet is closed. */
  ctx: SessionContext | null;
  onClose: () => void;
  onNotMoved: (error: unknown) => void;
}) {
  const [busy, setBusy] = useState(false);
  // The opening a question was read for: one closed meanwhile asks nothing.
  const opening = useRef(0);
  useEffect(() => {
    opening.current += 1;
    setBusy(false);
  }, [ctx]);

  const pick = async (from: SessionContext, projectId: string, project: string): Promise<void> => {
    const asked = opening.current;
    const open = (): boolean => opening.current === asked;
    const chat = { projectId: from.item.session.projectId, sessionId: from.item.session.sessionId };
    const close = (): void => {
      if (open()) onClose();
    };
    const fail = (error: unknown): void => {
      close();
      onNotMoved(error);
    };
    const ask = (question: MoveQuestion): void => {
      setBusy(false);
      showAlert(question.title, question.body, [
        { text: 'Cancel', style: 'cancel' },
        { text: question.go, onPress: () => go(question) },
      ]);
    };
    const go = (question: MoveQuestion): void => {
      // Stopping the agent can take a while, and nothing is left to ask.
      if (question.stopsWork) close();
      else if (open()) setBusy(true);
      moveChat(from.machine, chat, projectMoveRequest(from.machine, projectId, question), close).catch((error: unknown) => {
        // It started working after the question, or its computer's Ghostex is too old to have said so in it.
        const works = error instanceof ChatMoveStopped && error.code === 'agentWorking';
        if (works && !question.stopsWork && open()) ask(workingQuestion(error.message));
        else fail(error);
      });
    };
    setBusy(true);
    try {
      const question = await readMoveQuestion(from.machine, chat, projectId, project);
      if (open()) ask(question);
    } catch (error) {
      if (open()) fail(error);
    }
  };

  return (
    <ProjectPickerSheet
      visible={ctx !== null}
      title="Move to Project"
      choices={ctx !== null ? moveToProjectChoicesNow(ctx.machine.id) : []}
      accessory={busy ? <ActivityIndicator size="small" accessibilityLabel="Working" /> : undefined}
      onClose={onClose}
      onPick={(choice) => {
        const target = choice.machines[0];
        if (ctx !== null && target !== undefined && !busy) void pick(ctx, target.projectId, choice.label);
      }}
    />
  );
}
