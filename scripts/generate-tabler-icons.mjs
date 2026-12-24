#!/usr/bin/env node
/*
CDXC:Mobile 2026-08-21:
The React Native sessions list needs the same glyphs the gpui sidebar draws
from `@tabler/icons-react`: the thirteen session tag icons that replace a
tagged row's agent icon, and the project identity glyphs a user can pick from
the desktop's icon allowlist. The phone cannot import the React package, so
this converts the raw Tabler SVG sources into `react-native-svg` components,
following the same generated-asset pattern as `agentIcons.generated.tsx`.

Regenerate after changing SIDEBAR_COMMAND_ICON_IDS, the tag catalog, or the
Tabler dependency (the SVG sources come from the Ghostex main repo's
node_modules, the checkout this app sits in):

  bun run generate:tabler-icons          (here)
  bun run generate:mobile-tabler-icons   (from the Ghostex main repo)
*/

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ghostexRoot = path.resolve(mobileRoot, '..', '..', '..');
const tablerRoot =
  process.env.TABLER_ICONS_ROOT || path.join(ghostexRoot, 'node_modules', '@tabler', 'icons', 'icons');
const outFile = path.join(mobileRoot, 'src', 'assets', 'tablerIcons.generated.tsx');

/**
 * Session tag glyphs, mirroring SIDEBAR_SESSION_TAG_ICONS in
 * packages/core-ui/session-tag-ui.tsx. Every tag icon is an outline variant there.
 */
const TAG_ICONS = {
  blocked: 'barrier-block',
  bug: 'bug',
  design: 'palette',
  done: 'circle-check',
  favorite: 'star',
  feature: 'puzzle',
  'high-priority': 'alert-triangle',
  'in-progress': 'player-play',
  'low-priority': 'arrow-down',
  'on-hold': 'player-pause',
  research: 'microscope',
  testing: 'test-pipe',
  todo: 'checkbox',
};

/**
 * Project identity glyphs, mirroring ICON_COMPONENT_BY_ID in
 * packages/core-ui/sidebar-command-icon.tsx. `filled:` marks the ids the desktop draws
 * from Tabler's filled set rather than the outline set.
 */
const COMMAND_ICONS = {
  api: 'api',
  archive: 'filled:archive',
  bell: 'filled:bell',
  bolt: 'filled:bolt',
  book: 'filled:book',
  brain: 'brain',
  braces: 'braces',
  brandDocker: 'brand-docker',
  brandGithub: 'filled:brand-github',
  brandPython: 'brand-python',
  brandReact: 'brand-react',
  brandVscode: 'brand-vscode',
  bug: 'filled:bug',
  chartBar: 'chart-bar',
  checklist: 'checklist',
  clock: 'filled:clock',
  cloud: 'filled:cloud',
  code: 'code',
  command: 'command',
  cpu: 'cpu',
  database: 'filled:database',
  deviceDesktop: 'filled:device-desktop',
  deviceLaptop: 'device-laptop',
  download: 'filled:download',
  fileCode: 'filled:file-code',
  fileDiff: 'filled:file-diff',
  fileSearch: 'file-search',
  fileText: 'filled:file-text',
  flask: 'filled:flask',
  folder: 'filled:folder',
  folderOpen: 'filled:folder-open',
  gitBranch: 'git-branch',
  gitCommit: 'git-commit',
  gitMerge: 'git-merge',
  gitPullRequest: 'git-pull-request',
  key: 'filled:key',
  layoutDashboard: 'filled:layout-dashboard',
  link: 'link',
  lock: 'filled:lock',
  messageCircle: 'filled:message-circle',
  package: 'package',
  pencilCode: 'pencil-code',
  playerPlay: 'filled:player-play',
  refresh: 'refresh',
  robot: 'robot',
  route: 'route',
  rocket: 'rocket',
  search: 'filled:search',
  server: 'server',
  settings: 'filled:settings',
  shieldSearch: 'shield-search',
  sparkles: 'filled:sparkles',
  stack: 'filled:stack',
  terminal: 'terminal-2',
  testPipe: 'test-pipe',
  tool: 'tool',
  upload: 'upload',
  wand: 'wand',
  world: 'world',
};

/**
 * Workspace icons, mirroring WORKSPACE_ICONS in the Ghostex main repo's
 * packages/gx-protocol/src/side_state.rs (the desktop's assets/titlebar/<id>.svg). They are
 * their own set, none of them a Space icon, drawn in white on a disc of the workspace's colour
 * (CDXC:Workspaces 2026-11-20, Q4296 F).
 */
const WORKSPACE_ICONS = {
  home: 'home',
  briefcase: 'briefcase',
  building: 'building',
  user: 'user',
  users: 'users',
  coffee: 'coffee',
  camera: 'camera',
  music: 'music',
  palette: 'palette',
  plane: 'plane',
  leaf: 'leaf',
  moon: 'moon',
};

/** Fallbacks the project-icon chain lands on when a project ships no icon. */
const FALLBACK_ICONS = {
  folder: 'folder',
  folderOpen: 'folder-open',
  worktree: 'git-branch',
};

/**
 * Remote screen viewer icons (outline Tabler glyphs used across the viewer chrome, deck,
 * gesture guide, controls, actions, files, clipboard, settings, keyboard, voice and pickers).
 */
const REMOTE_SCREEN_ICONS = {
  'adjustments-horizontal': 'adjustments-horizontal',
  'alert-circle': 'alert-circle',
  'alert-triangle': 'alert-triangle',
  'app-window': 'app-window',
  'arrow-left': 'arrow-left',
  'arrow-right': 'arrow-right',
  'arrows-minimize': 'arrows-minimize',
  'arrows-move': 'arrows-move',
  'arrows-move-vertical': 'arrows-move-vertical',
  backspace: 'backspace',
  'browser-x': 'browser-x',
  camera: 'camera',
  'carousel-horizontal': 'carousel-horizontal',
  check: 'check',
  'chevron-down': 'chevron-down',
  'chevron-left': 'chevron-left',
  'chevron-right': 'chevron-right',
  'chevron-up': 'chevron-up',
  'circle-check': 'circle-check',
  'circle-dashed': 'circle-dashed',
  clipboard: 'clipboard',
  'clipboard-off': 'clipboard-off',
  clock: 'clock',
  command: 'command',
  copy: 'copy',
  'device-desktop': 'device-desktop',
  'device-laptop': 'device-laptop',
  'device-mobile': 'device-mobile',
  devices: 'devices',
  download: 'download',
  eye: 'eye',
  'eye-off': 'eye-off',
  'file-spreadsheet': 'file-spreadsheet',
  'file-text': 'file-text',
  'file-type-pdf': 'file-type-pdf',
  'file-zip': 'file-zip',
  folder: 'folder',
  'hand-click': 'hand-click',
  'hand-finger': 'hand-finger',
  'hand-grab': 'hand-grab',
  'hand-move': 'hand-move',
  'hand-two-fingers': 'hand-two-fingers',
  'layout-grid': 'layout-grid',
  lock: 'lock',
  'lock-open': 'lock-open',
  logout: 'logout',
  'message-circle': 'message-circle',
  microphone: 'microphone',
  'microphone-off': 'microphone-off',
  'mouse-2': 'mouse-2',
  movie: 'movie',
  music: 'music',
  parachute: 'parachute',
  photo: 'photo',
  'photo-down': 'photo-down',
  'player-stop': 'player-stop',
  plus: 'plus',
  pointer: 'pointer',
  power: 'power',
  presentation: 'presentation',
  refresh: 'refresh',
  'screen-share-off': 'screen-share-off',
  search: 'search',
  settings: 'settings',
  'share-2': 'share-2',
  'shield-check': 'shield-check',
  'shield-lock': 'shield-lock',
  'square-rounded-x': 'square-rounded-x',
  trash: 'trash',
  upload: 'upload',
  volume: 'volume',
  'volume-off': 'volume-off',
  'wifi-off': 'wifi-off',
  world: 'world',
  x: 'x',
  'zoom-in': 'zoom-in',
};

function componentName(prefix, id) {
  const cleaned = id.replace(/[^a-zA-Z0-9]+(.)?/g, (_, next) => (next ? next.toUpperCase() : ''));
  return `${prefix}${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}`;
}

/**
 * One Tabler SVG turned into a react-native-svg body. Tabler's first <path> is
 * the transparent 24×24 hit area, which react-native-svg does not need, and
 * the `filled` variant paints with fill instead of stroke — the two variants
 * are the only shapes in the pack, so the converter handles exactly those.
 */
function convert(spec) {
  const filled = spec.startsWith('filled:');
  const name = filled ? spec.slice('filled:'.length) : spec;
  const file = path.join(tablerRoot, filled ? 'filled' : 'outline', `${name}.svg`);
  const source = fs.readFileSync(file, 'utf8');
  const paths = [...source.matchAll(/<path\s([^>]*?)\/>/g)]
    .map((match) => match[1])
    .filter((attributes) => !/stroke="none"[^>]*fill="none"/.test(attributes))
    .map((attributes) => {
      const d = /(?:^|\s)d="([^"]+)"/.exec(attributes)?.[1];
      return d ?? null;
    })
    .filter((d) => d !== null);
  if (paths.length === 0) {
    throw new Error(`Tabler icon ${name} produced no drawable paths.`);
  }
  return { filled, paths };
}

function renderComponent(prefix, id, spec) {
  const { filled, paths } = convert(spec);
  const body = paths
    .map((d) =>
      filled
        ? `      <Path d=${JSON.stringify(d)} fill={color} />`
        : `      <Path d=${JSON.stringify(d)} stroke={color} />`,
    )
    .join('\n');
  const svgProps = filled
    ? `width={size} height={size} viewBox="0 0 24 24" fill={color}`
    : `width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"`;
  const signature = filled ? '{ size, color }: TablerIconProps' : '{ size, color, strokeWidth = 1.9 }: TablerIconProps';
  return `function ${componentName(prefix, id)}(${signature}) {
  return (
    <Svg ${svgProps}>
${body}
    </Svg>
  );
}
`;
}

const parts = [];
const tagEntries = [];
for (const [id, spec] of Object.entries(TAG_ICONS)) {
  parts.push(renderComponent('Tag', id, spec));
  tagEntries.push(`  ${JSON.stringify(id)}: ${componentName('Tag', id)},`);
}
const commandEntries = [];
for (const [id, spec] of Object.entries(COMMAND_ICONS)) {
  parts.push(renderComponent('Cmd', id, spec));
  commandEntries.push(`  ${JSON.stringify(id)}: ${componentName('Cmd', id)},`);
}
const workspaceEntries = [];
for (const [id, spec] of Object.entries(WORKSPACE_ICONS)) {
  parts.push(renderComponent('Workspace', id, spec));
  workspaceEntries.push(`  ${JSON.stringify(id)}: ${componentName('Workspace', id)},`);
}
const fallbackEntries = [];
for (const [id, spec] of Object.entries(FALLBACK_ICONS)) {
  parts.push(renderComponent('Fallback', id, spec));
  fallbackEntries.push(`  ${JSON.stringify(id)}: ${componentName('Fallback', id)},`);
}
const remoteScreenEntries = [];
for (const [id, spec] of Object.entries(REMOTE_SCREEN_ICONS)) {
  parts.push(renderComponent('RemoteScreen', id, spec));
  remoteScreenEntries.push(`  ${JSON.stringify(id)}: ${componentName('RemoteScreen', id)},`);
}

const output = `// GENERATED by scripts/generate-tabler-icons.mjs from @tabler/icons SVG sources;
// do not edit by hand. These mirror the glyphs the Ghostex main repo's
// packages/core-ui/session-tag-ui.tsx and packages/core-ui/sidebar-command-icon.tsx draw
// in the gpui sidebar. Regenerate with \`bun run generate:tabler-icons\`.
import * as React from 'react';
import Svg, { Path } from 'react-native-svg';

export type TablerIconProps = { size: number; color: string; strokeWidth?: number };
export type TablerIconComponent = (props: TablerIconProps) => React.JSX.Element;

${parts.join('\n')}
/** Session tag glyphs, keyed by the persisted tag value. */
export const TAG_ICONS: Record<string, TablerIconComponent> = {
${tagEntries.join('\n')}
};

/** Project identity glyphs, keyed by SIDEBAR_COMMAND_ICON_IDS. */
export const COMMAND_ICONS: Record<string, TablerIconComponent> = {
${commandEntries.join('\n')}
};

/** Workspace icons, keyed by the workspace's \`icon\` (gx-protocol WORKSPACE_ICONS). */
export const WORKSPACE_ICONS: Record<string, TablerIconComponent> = {
${workspaceEntries.join('\n')}
};

/** Project-icon fallbacks when a project ships no icon of its own. */
export const PROJECT_FALLBACK_ICONS: Record<string, TablerIconComponent> = {
${fallbackEntries.join('\n')}
};

/** Remote screen viewer outline glyphs, keyed by Tabler icon name. */
export const REMOTE_SCREEN_ICONS = {
${remoteScreenEntries.join('\n')}
} satisfies Record<string, TablerIconComponent>;
`;

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, output);
console.log(
  `Wrote ${path.relative(mobileRoot, outFile)} (${Object.keys(TAG_ICONS).length} tag, ${Object.keys(COMMAND_ICONS).length} command, ${Object.keys(WORKSPACE_ICONS).length} workspace, ${Object.keys(FALLBACK_ICONS).length} fallback, ${Object.keys(REMOTE_SCREEN_ICONS).length} remote-screen icons).`,
);
