/**
 * A computer's reason for a screen that failed, in the phone's language, and the report Copy report copies.
 *
 * CDXC:RemoteScreen 2026-12-24 DECISION: "I want the people to have an error message they can copy, so they can
 * actually tell us that they had this issue, or they can send it to their agent". The computer writes the report without
 * any names (server/src/remote_screen/report.rs in the main repo); the phone adds its own system, which only it knows.
 */
import { feedbackClient } from '../feedback/feedbackRelay';
import { t } from '../i18n';
import type { RemoteScreenProblem } from './api';

/** `problem` in the phone's language where its sentences are known (RemoteScreenProblemWords in copy.ts). */
export function localizedProblem(problem: RemoteScreenProblem): RemoteScreenProblem {
  return { ...problem, title: t(problem.title), steps: t(problem.steps) };
}

export function reportWithPhone(report: string): string {
  const phone = feedbackClient();
  return `${report.trimEnd()}\n\nViewed from:\n- System: ${phone.os}\n- Ghostex: ${phone.version}\n`;
}
