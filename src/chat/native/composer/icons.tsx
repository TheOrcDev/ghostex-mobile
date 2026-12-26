/**
 * The Tabler glyphs the composer draws, the same files the GPUI composer names under
 * `apps/desktop/assets/titlebar/` (and React imports from `@tabler/icons-react`).
 */

import Svg, { Path, Rect } from 'react-native-svg';

import { COORDINATOR_CROWN_PATHS } from '../../../components/sessions/icons';

/** `fills`: extra paths drawn filled in the stroke colour, as `circle-half.svg`'s half disc. */
type GlyphSpec = { paths: string[]; filled?: boolean; fills?: string[] };

const GLYPHS = {
  // Ask Ghostex AI's welcome card (cards/ChiefWelcome.tsx), from `titlebar/<name>.svg`.
  palette: {
    paths: [
      'M12 21a9 9 0 0 1 0 -18c4.97 0 9 3.582 9 8c0 1.06 -.474 2.078 -1.318 2.828c-.844 .75 -1.989 1.172 -3.182 1.172h-2.5a2 2 0 0 0 -1 3.75a1.3 1.3 0 0 1 -1 2.25',
      'M7.5 10.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M11.5 7.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M15.5 10.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    ],
  },
  'layout-dashboard': {
    paths: [
      'M5 4h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1',
      'M5 16h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1',
      'M15 12h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1',
      'M15 4h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1',
    ],
  },
  'alert-circle': {
    paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M12 8v4', 'M12 16h.01'],
  },
  devices: {
    paths: [
      'M13 9a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1v-10',
      'M18 8v-3a1 1 0 0 0 -1 -1h-13a1 1 0 0 0 -1 1v12a1 1 0 0 0 1 1h9',
      'M16 9h2',
    ],
  },
  'coordinator-crown-points': {
    paths: COORDINATOR_CROWN_PATHS,
  },
  // The voice agent's headset (`titlebar/headset.svg`), for Voice call about this chat.
  headset: {
    paths: [
      'M4 14v-3a8 8 0 1 1 16 0v3',
      'M18 19c0 1.657 -2.686 3 -6 3',
      'M4 14a2 2 0 0 1 2 -2h1a2 2 0 0 1 2 2v3a2 2 0 0 1 -2 2h-1a2 2 0 0 1 -2 -2v-3z',
      'M15 14a2 2 0 0 1 2 -2h1a2 2 0 0 1 2 2v3a2 2 0 0 1 -2 2h-1a2 2 0 0 1 -2 -2v-3z',
    ],
  },
  dots: {
    paths: [
      'M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    ],
  },
  'list-details': {
    paths: [
      'M13 5h8',
      'M13 9h5',
      'M13 15h8',
      'M13 19h5',
      'M3 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4',
      'M3 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4',
    ],
  },
  'list-check': {
    paths: [
      'M3.5 5.5l1.5 1.5l2.5 -2.5',
      'M3.5 11.5l1.5 1.5l2.5 -2.5',
      'M3.5 17.5l1.5 1.5l2.5 -2.5',
      'M11 6l9 0',
      'M11 12l9 0',
      'M11 18l9 0',
    ],
  },
  note: {
    paths: ['M13 20l7 -7', 'M13 20v-6a1 1 0 0 1 1 -1h6v-7a2 2 0 0 0 -2 -2h-12a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7'],
  },
  'stack-push': { paths: ['M6 10l-2 1l8 4l8 -4l-2 -1', 'M4 15l8 4l8 -4', 'M12 4v7', 'M15 8l-3 3l-3 -3'] },
  paperclip: {
    paths: ['M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3l6.5 -6.5a3 3 0 0 0 -6 -6l-6.5 6.5a4.5 4.5 0 0 0 9 9l6.5 -6.5'],
  },
  microphone: {
    paths: [
      'M9 2m0 3a3 3 0 0 1 3 -3h0a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3h0a3 3 0 0 1 -3 -3z',
      'M5 10a7 7 0 0 0 14 0',
      'M8 21l8 0',
      'M12 17l0 4',
    ],
  },
  'player-stop': { paths: ['M5 7a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -10'] },
  volume: {
    paths: [
      'M15 8a5 5 0 0 1 0 8',
      'M17.7 5a9 9 0 0 1 0 14',
      'M6 15h-2a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h2l3.5 -4.5a.8 .8 0 0 1 1.5 .5v14a.8 .8 0 0 1 -1.5 .5l-3.5 -4.5',
    ],
  },
  'terminal-2': {
    paths: [
      'M8 9l3 3l-3 3',
      'M13 15l3 0',
      'M3 6a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2l0 -12',
    ],
  },
  'arrow-up': { paths: ['M12 5l0 14', 'M18 11l-6 -6', 'M6 11l6 -6'] },
  // Jump to message in a History card's ⋯ (cards/sentCardActions.ts).
  'arrow-up-right': { paths: ['M17 7l-10 10', 'M8 7l9 0l0 9'] },
  // A question's Reply in chat box (transcript/ReplySheet.tsx), Tabler `message-plus` as `cards/icons.tsx` has it.
  'message-plus': {
    paths: [
      'M8 9h8',
      'M8 13h6',
      'M12.01 18.594l-4.01 2.406v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v5.5',
      'M16 19h6',
      'M19 16v6',
    ],
  },
  'player-stop-filled': {
    paths: ['M17 4h-10a3 3 0 0 0 -3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3 -3v-10a3 3 0 0 0 -3 -3z'],
    filled: true,
  },
  refresh: { paths: ['M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4', 'M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4'] },
  pencil: { paths: ['M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4', 'M13.5 6.5l4 4'] },
  trash: {
    paths: [
      'M4 7l16 0',
      'M10 11l0 6',
      'M14 11l0 6',
      'M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12',
      'M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3',
    ],
  },
  'grip-vertical': {
    paths: [
      'M8 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M8 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M8 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M14 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M14 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M14 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    ],
  },
  loader: { paths: ['M12 3a9 9 0 1 0 9 9'] },
  x: { paths: ['M18 6l-12 12', 'M6 6l12 12'] },
  'chevron-down': { paths: ['M6 9l6 6l6 -6'] },
  'chevron-up': { paths: ['M6 15l6 -6l6 6'] },
  'chevron-right': { paths: ['M9 6l6 6l-6 6'] },
  'chevron-left': { paths: ['M15 6l-6 6l6 6'] },
  check: { paths: ['M5 12l5 5l10 -10'] },
  'file-text': {
    paths: [
      'M14 3v4a1 1 0 0 0 1 1h4',
      'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2',
      'M9 9l1 0',
      'M9 13l6 0',
      'M9 17l6 0',
    ],
  },
  file: { paths: ['M14 3v4a1 1 0 0 0 1 1h4', 'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2'] },
  folder: { paths: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'] },
  // The new chat bar's choices (`titlebar/folder-open.svg`, `git-fork.svg`, `stack.svg`): This folder, New worktree, Existing.
  'folder-open': {
    paths: [
      'M5 19l2.757 -7.351a1 1 0 0 1 .936 -.649h12.307a1 1 0 0 1 .986 1.164l-.996 5.211a2 2 0 0 1 -1.964 1.625h-14.026a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v2',
    ],
  },
  'git-fork': {
    paths: [
      'M10 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M5 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M15 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M7 8v2a2 2 0 0 0 2 2h6a2 2 0 0 0 2 -2v-2',
      'M12 12l0 4',
    ],
  },
  stack: { paths: ['M12 6l-8 4l8 4l8 -4l-8 -4', 'M4 14l8 4l8 -4'] },
  photo: {
    paths: [
      'M15 8h.01',
      'M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12',
      'M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5',
      'M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3',
    ],
  },
  // Video Gen Boost (`titlebar/movie.svg`).
  movie: {
    paths: [
      'M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12',
      'M8 4l0 16',
      'M16 4l0 16',
      'M4 8l4 0',
      'M4 16l4 0',
      'M4 12l16 0',
      'M16 8l4 0',
      'M16 16l4 0',
    ],
  },
  camera: {
    paths: [
      'M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2',
      'M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
    ],
  },
  sparkles: {
    paths: ['m12 3-1.9 5.1L5 10l5.1 1.9L12 18l1.9-5.1L19 11l-5.1-1.9z', 'M5 3v4', 'M3 5h4', 'M19 17v4', 'M17 19h4'],
  },
  link: {
    paths: [
      'M9 15l6 -6',
      'M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464',
      'M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463',
    ],
  },
  bolt: { paths: ['M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11'] },
  map: { paths: ['M3 7l6 -3l6 3l6 -3v13l-6 3l-6 -3l-6 3v-13', 'M9 4v13', 'M15 7v13'] },
  'alert-triangle': {
    paths: [
      'M12 9v4',
      'M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0',
      'M12 16h.01',
    ],
  },
  circle: { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0'] },
  star: {
    paths: [
      'M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873l-6.158 -3.245',
    ],
  },
  'star-filled': {
    paths: [
      'M8.243 7.34l-6.38 .925l-.113 .023a1 1 0 0 0 -.44 1.684l4.622 4.499l-1.09 6.355l-.013 .11a1 1 0 0 0 1.464 .944l5.706 -3l5.693 3l.1 .046a1 1 0 0 0 1.352 -1.1l-1.091 -6.355l4.624 -4.5l.078 -.085a1 1 0 0 0 -.633 -1.62l-6.38 -.926l-2.852 -5.78a1 1 0 0 0 -1.794 0l-2.853 5.78z',
    ],
    filled: true,
  },
  search: { paths: ['M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0', 'M21 21l-6 -6'] },
  plus: { paths: ['M12 5l0 14', 'M5 12l14 0'] },
  // The rows the chat's top bar menu held before it merged into More actions.
  'player-play': { paths: ['M7 4v16l13 -8z'] },
  'player-pause': {
    paths: [
      'M6 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z',
      'M14 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z',
    ],
  },
  // The permission mode's glyphs (`ModeGlyph`, `titlebar/mode-advance.svg` and `mode-pause.svg`) on a 24pt grid, for
  // the model sheet's Mode row (layout A, `OptionPills.tsx`).
  'mode-advance': { paths: [], fills: ['M2.5 5.2 11.3 12 2.5 18.8Z', 'M12.6 5.2 21.4 12 12.6 18.8Z'] },
  'mode-pause': { paths: [], fills: ['M5.2 5.2h4.6v13.6h-4.6Z', 'M14.2 5.2h4.6v13.6h-4.6Z'] },
  'file-diff': {
    paths: [
      'M14 3v4a1 1 0 0 0 1 1h4',
      'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z',
      'M12 10l0 4',
      'M10 12l4 0',
      'M10 17l4 0',
    ],
  },
  logout: {
    paths: [
      'M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2',
      'M9 12h12l-3 -3',
      'M18 15l3 -3',
    ],
  },
  axe: {
    paths: [
      'M13 9l7.383 7.418c.823 .82 .823 2.148 0 2.967a2.11 2.11 0 0 1 -2.976 0l-7.407 -7.385',
      'M6.66 15.66l-3.32 -3.32a1.25 1.25 0 0 1 .42 -2.044l3.24 -1.296l6 -6l3 3l-6 6l-1.296 3.24a1.25 1.25 0 0 1 -2.044 .42z',
    ],
  },
  eye: {
    paths: [
      'M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0',
      'M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6',
    ],
  },
  'eye-off': {
    paths: [
      'M10.585 10.587a2 2 0 0 0 2.829 2.828',
      'M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87',
      'M3 3l18 18',
    ],
  },
  'message-circle': {
    paths: [
      'M3 20l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c3.255 2.777 3.695 7.266 1.029 10.501c-2.666 3.235 -7.615 4.215 -11.574 2.293l-4.7 1',
    ],
  },
  leaf: {
    paths: [
      'M5 21c.5 -4.5 2.5 -8 7 -10',
      'M9 18c6.218 0 10.5 -3.288 11 -12v-2h-4.014c-9 0 -11.986 4 -12 9c0 1 0 3 2 5h3l.014 0',
    ],
  },
  clock: { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0', 'M12 7v5l3 3'] },
  'clock-check': { paths: ['M20.942 13.021a9 9 0 1 0 -9.407 7.967', 'M12 7v5l3 3', 'M15 19l2 2l4 -4'] },
  // The Boosts' icons (desktop titlebar/browser.svg, sitemap.svg and checklist.svg).
  browser: {
    paths: ['M4 5a1 1 0 0 1 1 -1h14a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-14a1 1 0 0 1 -1 -1z', 'M4 8h16', 'M8 4v4'],
  },
  sitemap: {
    paths: [
      'M3 17a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2l0 -2',
      'M15 17a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2l0 -2',
      'M9 5a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2l0 -2',
      'M6 15v-1a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v1',
      'M12 9l0 3',
    ],
  },
  checklist: {
    paths: ['M9.615 20h-2.615a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8', 'M14 19l2 2l4 -4', 'M9 8h4', 'M9 12h2'],
  },
  'layout-columns': {
    paths: ['M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12', 'M12 4l0 16'],
  },
  // Inbox it!, Fix and prove, and Add to Pings (desktop titlebar/inbox.svg, bug.svg and circle-dot.svg).
  inbox: {
    paths: ['M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12', 'M4 13h3l3 3h4l3 -3h3'],
  },
  'circle-dot': {
    paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0'],
    fills: ['M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0'],
  },
  bug: {
    paths: [
      'M9 9v-1a3 3 0 0 1 6 0v1',
      'M8 9h8a6 6 0 0 1 1 3v3a5 5 0 0 1 -10 0v-3a6 6 0 0 1 1 -3',
      'M3 13l4 0',
      'M17 13l4 0',
      'M12 20l0 -6',
      'M4 19l3.35 -2',
      'M20 19l-3.35 -2',
      'M4 7l3.75 2.4',
      'M20 7l-3.75 2.4',
    ],
  },
  'file-export': {
    paths: [
      'M14 3v4a1 1 0 0 0 1 1h4',
      'M11.5 21h-4.5a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v5m-5 6h7m-3 -3l3 3l-3 3',
    ],
  },
  'git-branch': {
    paths: [
      'M5 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M5 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M15 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M7 8l0 8',
      'M9 18h6a2 2 0 0 0 2 -2v-5',
      'M14 14l3 -3l3 3',
    ],
  },
  // The where pill's Changes and Pull request rows (`cards/WherePill.tsx`).
  'git-commit': { paths: ['M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0', 'M12 3l0 6', 'M12 15l0 6'] },
  'git-pull-request': {
    paths: [
      'M4 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M4 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M16 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M6 8l0 8',
      'M11 6h5a2 2 0 0 1 2 2v8',
      'M14 9l-3 -3l3 -3',
    ],
  },
  moon: { paths: ['M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008'] },
  sun: {
    paths: [
      'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
      'M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7',
    ],
  },
  'switch-horizontal': { paths: ['M16 3l4 4l-4 4', 'M10 7l10 0', 'M8 13l-4 4l4 4', 'M4 17l9 0'] },
  rocket: {
    paths: [
      'M4 13a8 8 0 0 1 7 7a6 6 0 0 0 3 -5a9 9 0 0 0 6 -8a3 3 0 0 0 -3 -3a9 9 0 0 0 -8 6a6 6 0 0 0 -5 3',
      'M7 14a6 6 0 0 0 -3 6a6 6 0 0 0 6 -3',
      'M14 9a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    ],
  },
  maximize: {
    paths: [
      'M4 8v-2a2 2 0 0 1 2 -2h2',
      'M4 16v2a2 2 0 0 0 2 2h2',
      'M16 4h2a2 2 0 0 1 2 2v2',
      'M16 20h2a2 2 0 0 0 2 -2v-2',
    ],
  },
  minimize: {
    paths: [
      'M15 19v-2a2 2 0 0 1 2 -2h2',
      'M15 5v2a2 2 0 0 0 2 2h2',
      'M5 15h2a2 2 0 0 1 2 2v2',
      'M5 9h2a2 2 0 0 0 2 -2v-2',
    ],
  },
  settings: {
    paths: [
      'M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065',
      'M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
    ],
  },
  /** View playbook (desktop `titlebar/book.svg`). */
  book: {
    paths: [
      'M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0',
      'M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0',
      'M3 6l0 13',
      'M12 6l0 13',
      'M21 6l0 13',
    ],
  },
  brain: {
    paths: [
      'M15.5 13a3.5 3.5 0 0 0 -3.5 3.5v1a3.5 3.5 0 0 0 7 0v-1.8',
      'M8.5 13a3.5 3.5 0 0 1 3.5 3.5v1a3.5 3.5 0 0 1 -7 0v-1.8',
      'M17.5 16a3.5 3.5 0 0 0 0 -7h-.5',
      'M19 9.3v-2.8a3.5 3.5 0 0 0 -7 0',
      'M6.5 16a3.5 3.5 0 0 1 0 -7h.5',
      'M5 9.3v-2.8a3.5 3.5 0 0 1 7 0v10',
    ],
  },
  'chart-bar': {
    paths: [
      'M3 13a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -6',
      'M15 9a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -10',
      'M9 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -14',
      'M4 20h14',
    ],
  },
  user: { paths: ['M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2'] },
  'info-circle': { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0', 'M12 9h.01', 'M11 12h1v4h1'] },
  // Copy reference and Reference in chat on messages, questions, work items and Live pages (desktop titlebar/hash.svg and quote.svg).
  hash: { paths: ['M5 9l14 0', 'M5 15l14 0', 'M11 4l-4 16', 'M17 4l-4 16'] },
  quote: {
    paths: [
      'M10 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5',
      'M19 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5',
    ],
  },
  copy: {
    paths: [
      'M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666',
      'M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1',
    ],
  },
  eraser: {
    paths: [
      'M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3',
      'M18 13.3l-6.3 -6.3',
    ],
  },
  'arrow-back-up': { paths: ['M9 14l-4 -4l4 -4', 'M5 10h11a4 4 0 1 1 0 8h-1'] },
  blockquote: {
    paths: [
      'M6 15h15',
      'M21 19h-15',
      'M15 11h6',
      'M21 7h-6',
      'M9 9h1a1 1 0 1 1 -1 1v-2.5a2 2 0 0 1 2 -2',
      'M3 9h1a1 1 0 1 1 -1 1v-2.5a2 2 0 0 1 2 -2',
    ],
  },
  world: {
    paths: [
      'M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0',
      'M3.6 9h16.8',
      'M3.6 15h16.8',
      'M11.5 3a17 17 0 0 0 0 18',
      'M12.5 3a17 17 0 0 1 0 18',
    ],
  },
  share: {
    paths: [
      'M3 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
      'M15 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
      'M15 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
      'M8.7 10.7l6.6 -3.4',
      'M8.7 13.3l6.6 3.4',
    ],
  },
  // The Run on row's chips (`run_location.rs`): this computer, a box on it, a server over SSH, the cloud.
  'device-desktop': {
    paths: [
      'M3 5a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1v-10',
      'M7 20h10',
      'M9 16v4',
      'M15 16v4',
    ],
  },
  box: { paths: ['M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5', 'M12 12l8 -4.5', 'M12 12l0 9', 'M12 12l-8 -4.5'] },
  cloud: {
    paths: [
      'M6.657 18c-2.572 0 -4.657 -2.007 -4.657 -4.483c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 1.927 -1.551 3.487 -3.465 3.487h-11.878',
    ],
  },
  server: {
    paths: [
      'M3 7a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3',
      'M3 15a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3l0 -2',
      'M7 8l0 .01',
      'M7 16l0 .01',
    ],
  },
  'adjustments-horizontal': {
    paths: [
      'M14 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M4 6l10 0',
      'M18 6l2 0',
      'M8 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M4 12l4 0',
      'M12 12l8 0',
      'M17 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M4 18l13 0',
      'M21 18l-0 0',
    ],
  },
  // The More actions rows of layout A (CDXC:SessionChat 2026-11-12 in `menus.ts`), each its own glyph.
  robot: {
    paths: [
      'M6 6a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2l0 -4',
      'M12 2v2',
      'M9 12v9',
      'M15 12v9',
      'M5 16l4 -2',
      'M15 14l4 2',
      'M9 18h6',
      'M10 8v.01',
      'M14 8v.01',
    ],
  },
  folders: {
    paths: [
      'M9 3h3l2 2h5a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2',
      'M17 16v2a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2h2',
    ],
  },
  edit: {
    paths: [
      'M7 7h-1a2 2 0 0 0 -2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2 -2v-1',
      'M20.385 6.585a2.1 2.1 0 0 0 -2.97 -2.97l-8.415 8.385v3h3l8.385 -8.415',
      'M16 5l3 3',
    ],
  },
  history: { paths: ['M12 8v4l3 2', 'M3.05 11a9 9 0 1 1 2.64 6.36', 'M3 17v-6h6'] },
  'circle-half': { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0'], fills: ['M12 6a6 6 0 0 1 0 12z'] },
  'arrows-diagonal-minimize': {
    paths: ['M4 4l6 6', 'M4 10h6v-6', 'M20 20l-6 -6', 'M20 14h-6v6', 'M20 4l-6 6', 'M14 4v6h6', 'M4 20l6 -6', 'M10 20v-6h-6'],
  },
  wand: {
    paths: [
      'M6 21l15 -15l-3 -3l-15 15l3 3',
      'M15 6l3 3',
      'M9 3a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2',
      'M19 13a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2',
    ],
  },
  puzzle: {
    paths: [
      'M4 7h3a1 1 0 0 0 1 -1v-1a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0 -1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-1a2 2 0 0 0 -4 0v1a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h1a2 2 0 0 0 0 -4h-1a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1',
    ],
  },
  // New terminal (Tabler `terminal`), apart from Terminal View's `terminal-2`.
  terminal: { paths: ['M5 7l5 5l-5 5', 'M12 19l7 0'] },
  // Export page / Import answers (Q4764, Lucide `file-down` / `file-up`).
  'file-down': {
    paths: [
      'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z',
      'M14 2v5a1 1 0 0 0 1 1h5',
      'M12 18v-6',
      'm9 15 3 3 3-3',
    ],
  },
  'file-up': {
    paths: [
      'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z',
      'M14 2v5a1 1 0 0 0 1 1h5',
      'M12 12v6',
      'm15 15-3-3-3 3',
    ],
  },
  // Withdraw page (desktop `titlebar/file-minus.svg`).
  'file-minus': {
    paths: [
      'M14 3v4a1 1 0 0 0 1 1h4',
      'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z',
      'M9 14l6 0',
    ],
  },
  // Unsnooze (Q4762, Tabler `alarm-off`).
  'alarm-off': {
    paths: [
      'M7.587 7.566a7 7 0 1 0 9.833 9.864m1.35 -2.645a7 7 0 0 0 -8.536 -8.56',
      'M12 12v1h1',
      'M5.261 5.265l-1.011 .735',
      'M17 4l2.75 2',
      'M3 3l18 18',
    ],
  },
} satisfies Record<string, GlyphSpec>;

export type GlyphName = keyof typeof GLYPHS;

/** Whether this file has a drawing for `name`. */
export function hasGlyph(name: string): name is GlyphName {
  return Object.prototype.hasOwnProperty.call(GLYPHS, name);
}

export function Glyph({
  name,
  size,
  color,
  strokeWidth = 2,
}: {
  name: GlyphName;
  size: number;
  color: string;
  strokeWidth?: number;
}) {
  const spec: GlyphSpec = GLYPHS[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {spec.paths.map((d, index) => (
        <Path
          key={index}
          d={d}
          fill={spec.filled === true ? color : 'none'}
          stroke={spec.filled === true ? 'none' : color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {(spec.fills ?? []).map((d, index) => (
        <Path key={`fill-${index}`} d={d} fill={color} stroke="none" />
      ))}
    </Svg>
  );
}

/** The permission mode pill's glyphs (`titlebar/mode-advance.svg`, `mode-pause.svg`). */
export function ModeGlyph({ mode, color }: { mode: 'advance' | 'pause'; color: string }) {
  return (
    <Svg width={16} height={14} viewBox="0 0 16 14">
      {mode === 'advance' ? (
        <Path d="M1 2.1 6.9 7 1 11.9V2.1Zm7.1 0L14 7l-5.9 4.9V2.1Z" fill={color} />
      ) : (
        <>
          <Rect x={2.1} y={2.1} width={3.2} height={9.8} rx={0.7} fill={color} />
          <Rect x={9.2} y={2.1} width={3.2} height={9.8} rx={0.7} fill={color} />
        </>
      )}
    </Svg>
  );
}
