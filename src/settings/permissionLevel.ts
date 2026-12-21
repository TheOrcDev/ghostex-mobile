/**
 * A computer's permission level, read and set from the phone: Ask for everything, Ask for risky
 * things, Skip permissions (Settings > Permissions on the computer).
 *
 * CDXC:Permissions 2026-12-06 DECISION:
 * The user, on the Permissions design page's phone section (Q720 "Yes, build it on the phone"): the phone
 * has Settings › Permissions with a computer picker at the top and the three levels; lowering is one tap,
 * and Skip permissions shows the responsibility notice and then the phone's Face ID or fingerprint check.
 * Pairing a computer that has no level yet asks for one once. Only a computer whose gxserver lists
 * `permissionLevels` gets any of this; an older one keeps the Autopilot page it had.
 * SEE-ALSO: packages/settings-catalog/src/permission_level.rs in the Ghostex repo (the same reading and
 * presets), server/src/settings_agent_writable.rs there (a paired phone may raise the level).
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';
import { machineNameById } from '../machines/store';
import { approverKeyPublic, approverKeySign } from '../security/approverKey';

const CALL_TIMEOUT_MS = 12_000;

/** The gxserver capability that says the computer has permission levels. */
export const PERMISSION_LEVELS_CAPABILITY = 'permissionLevels';

export type PermissionLevel = 'ask-everything' | 'ask-risky' | 'skip-permissions';

/** The levels from strictest, the order the page shows them. */
export const PERMISSION_LEVELS: readonly PermissionLevel[] = ['ask-everything', 'ask-risky', 'skip-permissions'];

const LEVEL_KEY = 'agentPermissionLevel';
const CONFIRMED_KEY = 'agentPermissionLevelConfirmedAt';
const ACCEPT_ALL_KEY = 'agentAcceptAllEnabled';
const NEVER_STOP_KEY = 'nativeNeverStopApprovals';
const NEVER_STOP_CONFIRMED_KEY = 'nativeNeverStopApprovalsConfirmedAt';
const TRUST_KEY = 'trustProjectFoldersAutomatically';
const TRUST_CONFIRMED_KEY = 'trustProjectFoldersConfirmedAt';
const PLAN_EXIT_KEY = 'agentApprovePlanExit';
const DELETE_CHECK_KEY = 'agentCheckDeletesWithSupervisor';

type Settings = Record<string, unknown>;

function parseLevel(raw: unknown): PermissionLevel | null {
  return raw === 'ask-everything' || raw === 'ask-risky' || raw === 'skip-permissions' ? raw : null;
}

function rank(level: PermissionLevel): number {
  return PERMISSION_LEVELS.indexOf(level);
}

function filled(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim() !== '';
}

function skipConfirmed(settings: Settings): boolean {
  return filled(settings[CONFIRMED_KEY]);
}

/** The level a file from before levels stands for, from its Agent approvals switch. */
function legacyLevel(settings: Settings): PermissionLevel | null {
  const acceptAll = settings[ACCEPT_ALL_KEY];
  if (typeof acceptAll !== 'boolean') return null;
  return acceptAll ? 'skip-permissions' : 'ask-everything';
}

/**
 * The computer's level as it counts (permission_level.rs `computer_level`): Skip permissions without its
 * confirmation is Ask for risky things, and with Agent approvals turned off since it is Ask for everything.
 */
export function computerLevel(settings: Settings): PermissionLevel {
  const saved = parseLevel(settings[LEVEL_KEY]);
  if (saved === null) return legacyLevel(settings) ?? 'ask-risky';
  if (saved !== 'skip-permissions') return saved;
  if (settings[ACCEPT_ALL_KEY] === false) return 'ask-everything';
  return skipConfirmed(settings) ? saved : 'ask-risky';
}

/** Whether the computer has never had a level: no level saved and no Agent approvals choice to read one from. */
export function hasNoLevel(settings: Settings): boolean {
  return parseLevel(settings[LEVEL_KEY]) === null && legacyLevel(settings) === null;
}

/** The switches a level sets (permission_level.rs `preset_patch`). */
function presetPatch(level: PermissionLevel, confirmedAt: string): Settings {
  const skip = level === 'skip-permissions';
  const trust = level !== 'ask-everything';
  return {
    [LEVEL_KEY]: level,
    ...(skip ? { [CONFIRMED_KEY]: confirmedAt } : {}),
    [ACCEPT_ALL_KEY]: skip,
    [NEVER_STOP_KEY]: skip,
    [NEVER_STOP_CONFIRMED_KEY]: skip ? confirmedAt : '',
    [TRUST_KEY]: trust,
    [TRUST_CONFIRMED_KEY]: trust ? confirmedAt : '',
    [PLAN_EXIT_KEY]: skip,
    [DELETE_CHECK_KEY]: true,
  };
}

/**
 * Whether the switches still match the level (`preset_matching`); false shows Custom, as on the computer.
 */
export function matchesPreset(settings: Settings): boolean {
  const level = computerLevel(settings);
  const preset = presetPatch(level, 'x');
  const neverStopOn = settings[NEVER_STOP_KEY] === true && filled(settings[NEVER_STOP_CONFIRMED_KEY]);
  const trustOn = settings[TRUST_KEY] === true && filled(settings[TRUST_CONFIRMED_KEY]);
  return Object.entries(preset).every(([key, want]) => {
    switch (key) {
      case LEVEL_KEY:
      case CONFIRMED_KEY:
      case NEVER_STOP_CONFIRMED_KEY:
      case TRUST_CONFIRMED_KEY:
        return true;
      case NEVER_STOP_KEY:
        return neverStopOn === (want === true);
      case TRUST_KEY:
        return trustOn === (want === true);
      default:
        return (settings[key] === true) === (want === true);
    }
  });
}

export type LevelReading =
  | { kind: 'values'; serverId?: string; level: PermissionLevel; custom: boolean; noLevel: boolean }
  | { kind: 'unsupported'; message: string }
  | { kind: 'failed'; message: string };

/** Reads the computer's level, or says why it can't. */
export async function readPermissionLevel(machine: MachineConnectionTarget): Promise<LevelReading> {
  const computer = machineNameById(machine.id);
  const link = chatMachineLink(machine);
  const route = await link.routeOrRepair();
  if (route === 'legacy') {
    return {
      kind: 'unsupported',
      message: `Update Ghostex on ${computer} to set its permission level from the phone.`,
    };
  }
  if (route !== 'socket') {
    return { kind: 'failed', message: `Couldn't reach Ghostex on ${computer}. Try again in a moment.` };
  }
  const caps = link.capabilities();
  if (caps === null || !caps.includes(PERMISSION_LEVELS_CAPABILITY)) {
    return {
      kind: 'unsupported',
      message: `Update Ghostex on ${computer} to set its permission level from the phone.`,
    };
  }
  const answer = await link.rpc('readSharedSettings', {}, CALL_TIMEOUT_MS);
  if (answer.error !== null) return { kind: 'failed', message: answer.error.message };
  const serverId = (answer.result as { serverId?: unknown } | null)?.serverId;
  const raw = (answer.result as { settings?: unknown } | null | undefined)?.settings;
  const settings = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Settings) : {};
  return {
    kind: 'values',
    ...(typeof serverId === 'string' && serverId ? { serverId } : {}),
    level: computerLevel(settings),
    custom: !matchesPreset(settings),
    noLevel: hasNoLevel(settings),
  };
}

/** Whether moving from `from` to `to` asks for more trust (Skip permissions needs the notice and Face ID). */
export function raises(from: PermissionLevel, to: PermissionLevel): boolean {
  return rank(to) > rank(from);
}

/**
 * Sets the computer's level. Skip permissions asks for Face ID or the fingerprint here first, through the
 * approver key's own prompt, as "Never stop for approvals" does (security/approvals.ts `setNeverStop`); the
 * caller has already shown the notice. Returns an error message, or null when saved.
 */
export async function savePermissionLevel(
  machine: MachineConnectionTarget,
  level: PermissionLevel,
  reason: string,
  expectedServerId?: string,
): Promise<string | null> {
  if (level === 'skip-permissions') {
    // The key is made on first use; a phone that never approved anything has none yet.
    await approverKeyPublic();
    await approverKeySign(`ghostex-skip-permissions\n${Date.now()}`, reason);
  }
  const link = chatMachineLink(machine);
  await link.route();
  const answer = await link.rpc(
    'dispatchRendererCommand',
    {
      action: 'updateSettingsPatch',
      payload: {
        ...(expectedServerId ? { expectedServerId } : {}),
        patch: presetPatch(level, new Date().toISOString()),
        source: 'mobile:permissionLevel',
      },
    },
    CALL_TIMEOUT_MS,
  );
  return answer.error === null ? null : answer.error.message;
}
