/**
 * Experience on this phone: Chill, Regular and Advanced, named sets of this phone's own settings for the chat box,
 * the chat and the sessions list. Picking a preset writes its settings; an area whose settings match none says
 * Custom, and the Experience row selects a preset only while every area matches it.
 *
 * CDXC:Experience 2026-11-15 DECISION:
 * The phone's copy of packages/settings-catalog/src/experience.rs, where the user's decisions are (issue #618,
 * Q3280 to Q3289). Q3288: no new syncing, so each device keeps its own picks: the chat box and the sessions list are
 * this phone's own settings, and the chat's Quiet View is this phone's own once Experience sets it (until then each
 * chat follows its computer, as before). The phone has no Maximize, its rows no git numbers, and the computer's hover
 * logos are this phone's agent icons; the rest matches the computer's tables.
 * CDXC:Experience 2026-12-02 DECISION:
 * Mirror desktop `packages/settings-catalog/src/experience.rs` (Q5662 to Q5665), adapted only where the phone differs:
 * no Maximize button in the chat box and no Power User Flags in Settings (Advanced adds the context ring in the chat
 * box instead), without mentioning the Terminal button.
 * SEE-ALSO: src/screens/settings/ExperiencePage.tsx (the page), src/screens/sessions-screen/ExperienceCard.tsx (the
 * first-run card), src/chat/rust/boot.ts and host.ts (what the chat core is told).
 */

import type { GhostexSettings, PhoneQuietView } from './store';

export type ExperiencePreset = 'chill' | 'regular' | 'advanced';
export type ExperienceAreaId = 'chatBox' | 'chat' | 'sessionsList';

export const EXPERIENCE_PRESETS: readonly { value: ExperiencePreset; label: string; description: string }[] = [
  {
    value: 'chill',
    label: 'Chill',
    description:
      'Minimal chat box, one-line status while agents work, and a clean sidebar with names only.',
  },
  {
    value: 'regular',
    label: 'Regular',
    description:
      'Balanced default: live tool calls and full sidebar icons without extra clutter.',
  },
  {
    value: 'advanced',
    label: 'Advanced',
    description:
      'Full control: everything in Regular, plus last-active times on sessions and the context ring in the chat box.',
  },
];

/** The preset the first-run card preselects (Q3286 A). */
export const FIRST_RUN_PRESET: ExperiencePreset = 'regular';

type AreaSettings = Partial<GhostexSettings>;

const QUIET: Record<ExperiencePreset, PhoneQuietView> = {
  chill: { coordinators: true, chats: true, expandLast: false, calm: true },
  regular: { coordinators: true, chats: true, expandLast: true, calm: false },
  advanced: { coordinators: true, chats: true, expandLast: true, calm: false },
};

/** What Quiet View is when this phone has none of its own: the computers' defaults. */
const QUIET_DEFAULT: PhoneQuietView = QUIET.regular;

export const EXPERIENCE_AREAS: readonly {
  id: ExperienceAreaId;
  label: string;
  description: string;
  presets: Record<ExperiencePreset, AreaSettings>;
}[] = [
  {
    id: 'chatBox',
    label: 'Chat box',
    description:
      'Chill and Regular: the field, the model, the effort, •••, attach, the mic and Send. Advanced adds the terminal button and the context ring.',
    presets: {
      chill: { chatComposerTerminalButton: false, chatComposerContextRing: false },
      regular: { chatComposerTerminalButton: false, chatComposerContextRing: false },
      advanced: { chatComposerTerminalButton: true, chatComposerContextRing: true },
    },
  },
  {
    id: 'chat',
    label: 'Chat',
    description:
      'Chill: Quiet View keeps the running turn as one line with its time and names only reports. Regular and Advanced: Quiet View with the last turn open.',
    presets: {
      chill: { chatQuietView: QUIET.chill, sessionChatDetailedView: false, sessionChatFileEditPreviews: false },
      regular: { chatQuietView: QUIET.regular, sessionChatDetailedView: false, sessionChatFileEditPreviews: false },
      advanced: { chatQuietView: QUIET.advanced, sessionChatDetailedView: false, sessionChatFileEditPreviews: false },
    },
  },
  {
    id: 'sessionsList',
    label: 'Sessions list',
    description:
      'Chill: names and status dots. Regular adds project and agent icons. Advanced adds when each session was last active.',
    presets: {
      chill: { sessionsShowProjectIcons: false, sessionsShowAgentIcons: false, sessionsShowLastActive: false },
      regular: { sessionsShowProjectIcons: true, sessionsShowAgentIcons: true, sessionsShowLastActive: false },
      advanced: { sessionsShowProjectIcons: true, sessionsShowAgentIcons: true, sessionsShowLastActive: true },
    },
  },
];

const ORDER: readonly ExperiencePreset[] = ['chill', 'regular', 'advanced'];

function sameValue(key: string, wanted: unknown, settings: GhostexSettings): boolean {
  const current = (settings as Record<string, unknown>)[key];
  if (key === 'chatQuietView') {
    const have = (current as PhoneQuietView | null) ?? QUIET_DEFAULT;
    const want = wanted as PhoneQuietView;
    return (
      have.coordinators === want.coordinators &&
      have.chats === want.chats &&
      have.expandLast === want.expandLast &&
      have.calm === want.calm
    );
  }
  return current === wanted;
}

/** The presets an area's settings match; Regular and Advanced give the chat the same settings. */
export function areaMatches(areaId: ExperienceAreaId, settings: GhostexSettings): ExperiencePreset[] {
  const area = EXPERIENCE_AREAS.find((candidate) => candidate.id === areaId);
  if (area === undefined) return [];
  return ORDER.filter((preset) =>
    Object.entries(area.presets[preset]).every(([key, wanted]) => sameValue(key, wanted, settings)),
  );
}

/** The preset every area matches, which the Experience row selects; `null` is Custom. */
export function overallPreset(settings: GhostexSettings): ExperiencePreset | null {
  const matches = EXPERIENCE_AREAS.map((area) => areaMatches(area.id, settings));
  return ORDER.find((preset) => matches.every((area) => area.includes(preset))) ?? null;
}

/**
 * The preset an area's row selects; `null` is Custom. An area that matches several shows the one the whole of
 * Experience is on, else the one most other areas match, else the calmest (the computer's `experience::shown`).
 */
export function shownPreset(areaId: ExperienceAreaId, settings: GhostexSettings): ExperiencePreset | null {
  const matches = areaMatches(areaId, settings);
  if (matches.length <= 1) return matches[0] ?? null;
  const overall = overallPreset(settings);
  if (overall !== null && matches.includes(overall)) return overall;
  const votes = (preset: ExperiencePreset) =>
    EXPERIENCE_AREAS.filter((other) => other.id !== areaId).filter((other) => {
      const otherMatches = areaMatches(other.id, settings);
      return otherMatches.length === 1 && otherMatches[0] === preset;
    }).length;
  const most = Math.max(...matches.map(votes));
  return matches.find((preset) => votes(preset) === most) ?? null;
}

/** The settings picking `preset` for one area writes. */
export function areaPatch(areaId: ExperienceAreaId, preset: ExperiencePreset): AreaSettings {
  return { ...(EXPERIENCE_AREAS.find((area) => area.id === areaId)?.presets[preset] ?? {}) };
}

/** The settings picking `preset` for the whole of Experience writes. */
export function experiencePatch(preset: ExperiencePreset): AreaSettings {
  return Object.assign({}, ...EXPERIENCE_AREAS.map((area) => area.presets[preset]));
}

/**
 * Whether a Native chat offers Switch to Terminal-based: not while the whole of Experience is on Regular.
 *
 * CDXC:Experience 2026-12-03 DECISION:
 * User: "when user picks "Regular" experience please don't show this [Switch to Terminal-based] just show switching
 * from terminal based to native, not other way around". The computer's rule (packages/settings-catalog/src/
 * experience.rs `offers_switch_to_terminal_based`) on this phone's own Experience: on Regular the chat core drops a
 * Native chat's Switch to Terminal-based row and its cards' Terminal view buttons, and the chat screen ignores a
 * request that still asks (NativeChatScreen.tsx). Switch to Native stays; Chill and Advanced keep both.
 */
export function offersSwitchToTerminalBased(settings: GhostexSettings): boolean {
  return overallPreset(settings) !== 'regular';
}

/** The chat core's `composerRow` switches (gx-chat-core `composer/row.rs`); the phone has no Maximize. */
export function composerRowSettings(settings: GhostexSettings) {
  return {
    terminalButton: settings.chatComposerTerminalButton,
    contextRing: settings.chatComposerContextRing,
    maximize: true,
    switchToTerminalBased: offersSwitchToTerminalBased(settings),
  };
}
