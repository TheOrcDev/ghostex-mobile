/**
 * When a coordinator's effort may give the user a degraded experience: the phone's copy of
 * `coordinator_effort_may_degrade` in packages/gx-protocol/src/coordinator.rs (the Ghostex main repo),
 * which the phone cannot link outside the chat core, for the agent step of New Coordinator. Change
 * both together.
 *
 * CDXC:Coordinators 2026-12-07 SEE-ALSO: packages/gx-protocol/src/coordinator.rs (the user's decision: the warning "must show only when Low effort is actually selected"; "You might get a degraded experience." only at Low effort or below, Minimal or None, whatever the model; a default or unknown effort says nothing). Supersedes the 2026-11-18 GitHub #665 rule that also warned on low-end models at any effort and on Opus, Fable, Astra or Sol at Medium.
 */

export const COORDINATOR_DEGRADED_TEXT = 'You might get a degraded experience.';

const LOW_OR_BELOW = ['low', 'minimal', 'min', 'none'];

/**
 * "You might get a degraded experience.", or null when the coordinator's effort gives no reason to
 * say so. The model plays no part; an unknown effort is never a reason.
 */
export function coordinatorQualityWarning(effort?: string): string | null {
  return LOW_OR_BELOW.includes((effort ?? '').trim().toLowerCase()) ? COORDINATOR_DEGRADED_TEXT : null;
}
