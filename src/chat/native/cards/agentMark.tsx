/**
 * An agent's brand mark in its own color, as desktop's `brand_logo_color` paints it
 * (`workspace_tab_agent_icon_accent_color`), or the generic robot when the agent has no artwork.
 */

import { AGENT_ICONS } from '../../../assets/agentIcons.generated';
import { Glyph } from './icons';
import { useTranscriptTheme } from '../transcript/theme';

const ACCENTS: Record<string, string> = {
  'antigravity-cli': '#749bff',
  browser: '#82b7ff',
  claude: '#d97757',
  codebuddy: '#72d6ff',
  'command-code': '#22d3ee',
  'cursor-cli': '#edecec',
  empryo: '#1fa31d',
  'factory-droid': '#ff7a1a',
  'hermes-agent': '#f3c46b',
  kiro: '#a6e3ff',
  muse: '#0082fb',
  neon: '#37c38f',
  omp: '#c8ff62',
  openclaude: '#f0a68a',
  opencode: '#6d96c0',
  pi: '#c8ff62',
  qoder: '#a991ff',
  'rovo-dev': '#4fc3a1',
};

export function AgentMark({ icon, size }: { icon: string | null | undefined; size: number }) {
  const P = useTranscriptTheme();
  const Icon = icon ? AGENT_ICONS[icon] : undefined;
  if (Icon === undefined) return <Glyph name="robot" size={size} color={P.foreground} />;
  const accent = ACCENTS[icon ?? ''];
  // The near-white mark takes the foreground on the light chat (`brand_logo_color`).
  return <Icon size={size} color={accent === undefined || (P.light && accent === '#edecec') ? P.foreground : accent} />;
}
