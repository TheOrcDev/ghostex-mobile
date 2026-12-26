/**
 * The Tabler glyphs the chat cards draw, copied from the desktop's `apps/desktop/assets/titlebar/`
 * SVGs (the same files the GPUI cards name, e.g. `titlebar/help-circle.svg`).
 */

import Svg, { Path } from 'react-native-svg';

import { COORDINATOR_CROWN_PATHS, COORDINATOR_CROWN_STROKE } from '../../../components/sessions/icons';

type GlyphSpec = { paths: string[]; strokeWidth?: number; filled?: boolean; fills?: string[] };

const GLYPHS = {
  /** The "+N" pill and its sheet (desktop `titlebar/dots.svg`). */
  dots: {
    paths: [
      'M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    ],
  },
  'arrow-down': { paths: ['M12 5l0 14', 'M18 13l-6 6', 'M6 13l6 6'] },
  'question-mark': {
    paths: ['M8.5 8.5a3.5 3.5 0 1 1 4.9 3.2c-.8 .4 -1.4 1.1 -1.4 2v.3', 'M12 18.5v.01'],
    strokeWidth: 2.6,
  },
  'help-circle': {
    paths: [
      'M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0',
      'M12 16v.01',
      'M12 13a2 2 0 0 0 .914 -3.782a1.98 1.98 0 0 0 -2.414 .483',
    ],
  },
  'chevron-right': { paths: ['M9 6l6 6l-6 6'] },
  /** The Board pill (desktop `titlebar/layout-board-split.svg`). */
  'layout-board-split': {
    paths: [
      'M4.1 3h5.8a1.1 1.1 0 0 1 1.1 1.1v5.8a1.1 1.1 0 0 1 -1.1 1.1h-5.8a1.1 1.1 0 0 1 -1.1 -1.1v-5.8a1.1 1.1 0 0 1 1.1 -1.1z',
      'M14.1 3h5.8a1.1 1.1 0 0 1 1.1 1.1v2.8a1.1 1.1 0 0 1 -1.1 1.1h-5.8a1.1 1.1 0 0 1 -1.1 -1.1v-2.8a1.1 1.1 0 0 1 1.1 -1.1z',
      'M14.1 10h5.8a1.1 1.1 0 0 1 1.1 1.1v1.8a1.1 1.1 0 0 1 -1.1 1.1h-5.8a1.1 1.1 0 0 1 -1.1 -1.1v-1.8a1.1 1.1 0 0 1 1.1 -1.1z',
      'M14.1 16h5.8a1.1 1.1 0 0 1 1.1 1.1v2.8a1.1 1.1 0 0 1 -1.1 1.1h-5.8a1.1 1.1 0 0 1 -1.1 -1.1v-2.8a1.1 1.1 0 0 1 1.1 -1.1z',
      'M4.1 13h5.8a1.1 1.1 0 0 1 1.1 1.1v5.8a1.1 1.1 0 0 1 -1.1 1.1h-5.8a1.1 1.1 0 0 1 -1.1 -1.1v-5.8a1.1 1.1 0 0 1 1.1 -1.1z',
    ],
    filled: true,
  },
  'chevron-down': { paths: ['M6 9l6 6l6-6'] },
  /** The coordinator tips' pill and their cards (desktop `titlebar/<name>.svg`, CoordinatorIntro.tsx). */
  /** A suggestion's types (desktop `titlebar/bug.svg`, `bolt.svg`, `eraser.svg`). */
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
  bolt: { paths: ['M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11'] },
  eraser: {
    paths: [
      'M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3',
      'M18 13.3l-6.3 -6.3',
    ],
  },
  bulb: {
    paths: [
      'M3 12h1m8 -9v1m8 8h1m-15.4 -6.4l.7 .7m12.1 -.7l-.7 .7',
      'M9 16a5 5 0 1 1 6 0a3.5 3.5 0 0 0 -1 3a2 2 0 0 1 -4 0a3.5 3.5 0 0 0 -1 -3',
      'M9.7 17l4.6 0',
    ],
  },
  /** A coordinator: its outline crown (`COORDINATOR_CROWN_PATHS`, components/sessions/icons.tsx). */
  'coordinator-crown-points': { paths: COORDINATOR_CROWN_PATHS, strokeWidth: COORDINATOR_CROWN_STROKE },
  'file-type-html': {
    paths: [
      'M14 3v4a1 1 0 0 0 1 1h4',
      'M5 12v-7a2 2 0 0 1 2 -2h7l5 5v4',
      'M2 21v-6',
      'M5 15v6',
      'M2 18h3',
      'M20 15v6h2',
      'M13 21v-6l2 3l2 -3v6',
      'M7.5 15h3',
      'M9 15v6',
    ],
  },
  microscope: {
    paths: [
      'M5 21h14',
      'M6 18h2',
      'M7 18v3',
      'M9 11l3 3l6 -6l-3 -3l-6 6',
      'M10.5 12.5l-1.5 1.5',
      'M17 3l3 3',
      'M12 21a6 6 0 0 0 3.715 -10.712',
    ],
  },
  'users-group': {
    paths: [
      'M10 13a2 2 0 1 0 4 0a2 2 0 0 0 -4 0',
      'M8 21v-1a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v1',
      'M15 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0',
      'M17 10h2a2 2 0 0 1 2 2v1',
      'M5 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0',
      'M3 13v-1a2 2 0 0 1 2 -2h2',
    ],
  },
  checklist: {
    paths: [
      'M9.615 20h-2.615a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8',
      'M14 19l2 2l4 -4',
      'M9 8h4',
      'M9 12h2',
    ],
  },
  note: {
    paths: ['M13 20l7 -7', 'M13 20v-6a1 1 0 0 1 1 -1h6v-7a2 2 0 0 0 -2 -2h-12a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7'],
  },
  bell: {
    paths: [
      'M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6',
      'M9 17v1a3 3 0 0 0 6 0v-1',
    ],
  },
  'device-desktop': {
    paths: [
      'M3 5a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1v-10',
      'M7 20h10',
      'M9 16v4',
      'M15 16v4',
    ],
  },
  'arrow-down-left': { paths: ['M17 7l-10 10', 'M16 17l-9 0l0 -9'] },
  'arrow-up-right': { paths: ['M17 7l-10 10', 'M8 7l9 0l0 9'] },
  'chevron-left': { paths: ['M15 6l-6 6l6 6'] },
  'chevron-up': { paths: ['M6 15l6-6l6 6'] },
  'message-circle': {
    paths: [
      'M3 20l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c3.255 2.777 3.695 7.266 1.029 10.501c-2.666 3.235 -7.615 4.215 -11.574 2.293l-4.7 1',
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
    strokeWidth: 1.8,
  },
  check: { paths: ['M5 12l4 4L19 6'] },
  /** Mark all as read on the Inbox's section headers (desktop `titlebar/checks.svg`, Tabler checks). */
  checks: { paths: ['M7 12l5 5l10 -10', 'M2 12l5 5m5 -5l5 -5'] },
  /** The Recommended mark's star (desktop `titlebar/star-filled.svg`). */
  star: {
    paths: ['m12 17.27-5.18 3.04 1.4-5.9-4.58-3.98 6.04-.5L12 4.34l2.32 5.59 6.04.5-4.58 3.98 1.4 5.9z'],
    filled: true,
  },
  pencil: { paths: ['M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4', 'M13.5 6.5l4 4'] },
  x: { paths: ['M18 6l-12 12', 'M6 6l12 12'], strokeWidth: 1.8 },
  /** The page sheet's Hide (desktop `titlebar/window-minimize.svg`, the page window's Hide). */
  'window-minimize': { paths: ['M5 12h14'], strokeWidth: 1.8 },
  clock: { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0', 'M12 7v5l3 3'] },
  /** The Session Inbox header glyph (desktop `titlebar/inbox.svg`). */
  inbox: {
    paths: ['M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12', 'M4 13h3l3 3h4l3 -3h3'],
  },
  /** A blocked ping in the Inbox of every project (desktop `titlebar/barrier-block.svg`). */
  'barrier-block': {
    paths: [
      'M4 8a1 1 0 0 1 1 -1h14a1 1 0 0 1 1 1v7a1 1 0 0 1 -1 1h-14a1 1 0 0 1 -1 -1l0 -7',
      'M7 16v4',
      'M7.5 16l9 -9',
      'M13.5 16l6.5 -6.5',
      'M4 13.5l6.5 -6.5',
      'M17 16v4',
      'M5 20h4',
      'M15 20h4',
      'M17 7v-2',
      'M7 7v-2',
    ],
    strokeWidth: 1.8,
  },
  /** The Resources pill's glyph (desktop `titlebar/stack.svg`). */
  stack: { paths: ['M12 6l-8 4l8 4l8 -4l-8 -4', 'M4 14l8 4l8 -4'] },
  /** The Stashed pill's glyph (desktop `titlebar/stack-push.svg`). */
  'stack-push': { paths: ['M6 10l-2 1l8 4l8 -4l-2 -1', 'M4 15l8 4l8 -4', 'M12 4v7', 'M15 8l-3 3l-3 -3'] },
  /** The History pill above the chat box (desktop `titlebar/history.svg`). */
  history: { paths: ['M12 8v4l3 2', 'M3.05 11a9 9 0 1 1 2.64 6.36', 'M3 17v-6h6'] },
  /** A History card's Fork from here (desktop `titlebar/git-branch.svg`). */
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
  /** "Back to open" on a For later row (desktop `titlebar/arrow-back-up.svg`). */
  /** Mark up's tools (desktop `capture/crop.svg`, `rectangle.svg` and `text.svg`). */
  /** An app on the computer. */
  window: {
    paths: ['M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10', 'M6 8h.01', 'M9 8h.01'],
  },
  /** Opens a picture over the whole screen. */
  maximize: {
    paths: [
      'M4 8v-2a2 2 0 0 1 2 -2h2',
      'M4 16v2a2 2 0 0 0 2 2h2',
      'M16 4h2a2 2 0 0 1 2 2v2',
      'M16 20h2a2 2 0 0 0 2 -2v-2',
    ],
  },
  /** Uses the same words again. */
  repeat: {
    paths: ['M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3', 'M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3'],
  },
  'photo-edit': {
    paths: [
      'M15 8h.01',
      'M11 20h-4a3 3 0 0 1 -3 -3v-10a3 3 0 0 1 3 -3h10a3 3 0 0 1 3 3v4',
      'M4 15l4 -4c.928 -.893 2.072 -.893 3 0l3 3',
      'M14 14l1 -1c.31 -.298 .644 -.497 .987 -.596',
      'M18.42 15.61a2.1 2.1 0 0 1 2.97 2.97l-3.39 3.42h-3v-3l3.42 -3.39',
    ],
  },
  wand: {
    paths: [
      'M6 21l15 -15l-3 -3l-15 15l3 3',
      'M15 6l3 3',
      'M9 3a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2',
      'M19 13a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2',
    ],
  },
  'arrow-up': { paths: ['M12 5l0 14', 'M18 11l-6 -6', 'M6 11l6 -6'] },
  crop: { paths: ['M8 5v10a1 1 0 0 0 1 1h10', 'M5 8h10a1 1 0 0 1 1 1v10'] },
  rectangle: { paths: ['M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z'] },
  text: { paths: ['M6 4h12', 'M12 4v16'] },
  /** Star page (desktop `titlebar/star.svg`); `star` is the filled one. */
  'star-outline': {
    paths: [
      'M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873l-6.158 -3.245',
    ],
  },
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
  'arrow-back-up': { paths: ['M9 14l-4 -4l4 -4', 'M5 10h11a4 4 0 1 1 0 8h-1'] },
  /** An already-opened page row's read indicator (desktop `titlebar/mail-opened.svg`). */
  'mail-opened': {
    paths: ['M3 9l9 6l9 -6l-9 -6l-9 6', 'M21 9v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10', 'M3 19l6 -6', 'M15 13l6 6'],
  },
  /** A Needs you row's Jump to context (desktop `titlebar/focus-2.svg`). */
  'focus-2': {
    paths: [
      'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
      'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2',
    ],
  },
  /** The GBot added card's Open settings (desktop `titlebar/settings.svg`). */
  settings: {
    paths: [
      'M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065',
      'M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
    ],
  },
  messages: {
    paths: [
      'M21 14l-3 -3h-7a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1h9a1 1 0 0 1 1 1v10',
      'M14 15v2a1 1 0 0 1 -1 1h-7l-3 3v-10a1 1 0 0 1 1 -1h2',
    ],
  },
  trash: {
    paths: [
      'M4 7l16 0',
      'M10 11l0 6',
      'M14 11l0 6',
      'M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12',
      'M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3',
    ],
  },
  lock: {
    paths: [
      'M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z',
      'M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0',
      'M8 11v-4a4 4 0 1 1 8 0v4',
    ],
  },
  'shield-check': {
    paths: [
      'M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06',
      'M15 19l2 2l4 -4',
    ],
  },
  'alert-circle': { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0', 'M12 8v4', 'M12 16h.01'], strokeWidth: 1.8 },
  'alert-triangle': {
    paths: [
      'M12 9v4',
      'M12 17h.01',
      'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
    ],
  },
  'info-circle': { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0', 'M12 9h.01', 'M11 12h1v4h1'] },
  'terminal-2': {
    paths: [
      'M8 9l3 3l-3 3',
      'M13 15l3 0',
      'M3 6a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2l0 -12',
    ],
  },
  users: {
    paths: [
      'M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
      'M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2',
      'M16 3.13a4 4 0 0 1 0 7.75',
      'M21 21v-2a4 4 0 0 0 -3 -3.85',
    ],
    strokeWidth: 1.8,
  },
  list: {
    paths: ['M9 6l11 0', 'M9 12l11 0', 'M9 18l11 0', 'M5 6l0 .01', 'M5 12l0 .01', 'M5 18l0 .01'],
    strokeWidth: 2,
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
  loader: { paths: ['M12 3a9 9 0 1 0 9 9'], strokeWidth: 1.8 },
  /** Urgent in the Inbox (desktop `titlebar/flame-filled.svg`). */
  'flame-filled': {
    paths: [
      'M10 2c0 -.88 1.056 -1.331 1.692 -.722c1.958 1.876 3.096 5.995 1.75 9.12l-.08 .174l.012 .003c.625 .133 1.203 -.43 2.303 -2.173l.14 -.224a1 1 0 0 1 1.582 -.153c1.334 1.435 2.601 4.377 2.601 6.27c0 4.265 -3.591 7.705 -8 7.705s-8 -3.44 -8 -7.706c0 -2.252 1.022 -4.716 2.632 -6.301l.605 -.589c.241 -.236 .434 -.43 .618 -.624c1.43 -1.512 2.145 -2.924 2.145 -4.78',
    ],
    filled: true,
  },
  'circle-check-filled': {
    paths: [
      'M17 3.34a10 10 0 1 1 -14.995 8.984l-.005 -.324l.005 -.324a10 10 0 0 1 14.995 -8.336zm-1.293 5.953a1 1 0 0 0 -1.32 -.083l-.094 .083l-3.293 3.292l-1.293 -1.292l-.094 -.083a1 1 0 0 0 -1.403 1.403l.083 .094l2 2l.094 .083a1 1 0 0 0 1.226 0l.094 -.083l4 -4l.083 -.094a1 1 0 0 0 -.083 -1.32z',
    ],
    filled: true,
  },
  message: {
    paths: ['M8 9h8', 'M8 13h5', 'M5 19l2.5 -2h9.5a3 3 0 0 0 3 -3v-6a3 3 0 0 0 -3 -3h-10a3 3 0 0 0 -3 3v10.5z'],
  },
  'switch-horizontal': { paths: ['M16 3l4 4l-4 4', 'M10 7l10 0', 'M8 13l-4 4l4 4', 'M4 17l9 0'] },
  /** A computer that can't be reached (desktop `titlebar/unlink.svg`). */
  unlink: {
    paths: [
      'M17 22v-2',
      'M9 15l6 -6',
      'M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464',
      'M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463',
      'M20 17h2',
      'M2 7h2',
      'M7 2v2',
    ],
  },
  refresh: { paths: ['M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4', 'M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4'] },
  /** Save to Markdown on a plan card (desktop `titlebar/device-floppy.svg`). */
  'device-floppy': {
    paths: [
      'M6 4h10l4 4v10a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2',
      'M12 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
      'M14 4l0 4l-6 0l0 -4',
    ],
  },
  copy: {
    paths: [
      'M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666',
      'M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1',
    ],
  },
  /** The Autopilot pill (desktop `titlebar/plane.svg`). */
  plane: { paths: ['M16 10h4a2 2 0 0 1 0 4h-4l-4 7h-3l2 -7h-4l-2 2h-3l2 -4l-2 -4h3l2 2h4l-2 -7h3z'] },
  /** What Autopilot declined or left for you (desktop `titlebar/ban.svg`). */
  ban: { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M5.7 5.7l12.6 12.6'] },
  /** A GitHub PR or issue on a work item card (desktop `titlebar/brand-github.svg`). */
  'brand-github': {
    paths: [
      'M9 19c-4.3 1.4 -4.3 -2.5 -6 -3m12 5v-3.5c0 -1 .1 -1.4 -.5 -2c2.8 -.3 5.5 -1.4 5.5 -6a4.6 4.6 0 0 0 -1.3 -3.2a4.2 4.2 0 0 0 -.1 -3.2s-1.1 -.3 -3.5 1.3a12.3 12.3 0 0 0 -6.2 0c-2.4 -1.6 -3.5 -1.3 -3.5 -1.3a4.2 4.2 0 0 0 -.1 3.2a4.6 4.6 0 0 0 -1.3 3.2c0 4.6 2.7 5.7 5.5 6c-.6 .6 -.6 1.2 -.5 2v3.5',
    ],
  },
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
  folder: { paths: ['M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2'] },
  'photo-off': {
    paths: [
      'M15 8h.01',
      'M7 3h11a3 3 0 0 1 3 3v11m-.856 3.099a2.991 2.991 0 0 1 -2.144 .901h-12a3 3 0 0 1 -3 -3v-12c0 -.845 .349 -1.608 .91 -2.153',
      'M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5',
      'M16.33 12.338c.574 -.054 1.155 .166 1.67 .662l3 3',
      'M3 3l18 18',
    ],
  },
  /** Dictate's cards (desktop `titlebar/microphone.svg`, `titlebar/microphone-off.svg`). */
  microphone: {
    paths: [
      'M9 2m0 3a3 3 0 0 1 3 -3h0a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3h0a3 3 0 0 1 -3 -3z',
      'M5 10a7 7 0 0 0 14 0',
      'M8 21l8 0',
      'M12 17l0 4',
    ],
  },
  'microphone-off': {
    paths: [
      'M3 3l18 18',
      'M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1 -.13 .874m-2 2a3 3 0 0 1 -3.87 -2.872v-1',
      'M5 10a7 7 0 0 0 10.846 5.85m2 -2a6.967 6.967 0 0 0 1.152 -3.85',
      'M8 21l8 0',
      'M12 17l0 4',
    ],
  },
  'wifi-off': {
    paths: [
      'M12 18l.01 0',
      'M9.172 15.172a4 4 0 0 1 5.656 0',
      'M6.343 12.343a7.963 7.963 0 0 1 3.864 -2.14m4.163 .155a7.965 7.965 0 0 1 3.287 2',
      'M3.515 9.515a12 12 0 0 1 3.544 -2.455m3.101 -.92a12 12 0 0 1 10.325 3.374',
      'M3 3l18 18',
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
  photo: {
    paths: [
      'M15 8h.01',
      'M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12',
      'M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5',
      'M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3',
    ],
  },
  /** Board card menus and the Blocked pill (desktop `titlebar/*.svg` of the same names). */
  'external-link': {
    paths: ['M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6', 'M11 13l9 -9', 'M15 4h5v5'],
  },
  'message-plus': {
    paths: [
      'M8 9h8',
      'M8 13h6',
      'M12.01 18.594l-4.01 2.406v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v5.5',
      'M16 19h6',
      'M19 16v6',
    ],
  },
  circle: { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0'] },
  'circle-check': { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M9 12l2 2l4 -4'] },
  'circle-minus': { paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M9 12l6 0'] },
  /** The Blocked pill's icon (desktop `titlebar/circle-minus-filled.svg`). */
  'circle-minus-filled': {
    paths: [
      'M17 3.34a10 10 0 1 1 -14.995 8.984l-.005 -.324l.005 -.324a10 10 0 0 1 14.995 -8.336zm-2 7.66h-6l-.117 .007a1 1 0 0 0 0 1.986l.117 .007h6l.117 -.007a1 1 0 0 0 0 -1.986l-.117 -.007z',
    ],
    filled: true,
  },
  tag: {
    paths: [
      'M6.5 7.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
      'M3 6v5.172a2 2 0 0 0 .586 1.414l7.71 7.71a2.41 2.41 0 0 0 3.408 0l5.592 -5.592a2.41 2.41 0 0 0 0 -3.408l-7.71 -7.71a2 2 0 0 0 -1.414 -.586h-5.172a3 3 0 0 0 -3 3z',
    ],
  },
  /** The Share sheet (CollabShareMenu.tsx): the desktop popover's `titlebar/<name>.svg` glyphs. */
  puzzle: {
    paths: [
      'M4 7h3a1 1 0 0 0 1 -1v-1a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0 -1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-1a2 2 0 0 0 -4 0v1a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h1a2 2 0 0 0 0 -4h-1a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1',
    ],
  },
  eye: { paths: ['M2 12Q12 -4 22 12Q12 28 2 12Z', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0'] },
  'eye-off': {
    paths: [
      'M10.585 10.587a2 2 0 0 0 2.829 2.828',
      'M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87',
      'M3 3l18 18',
    ],
  },
  link: {
    paths: [
      'M9 15l6 -6',
      'M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464',
      'M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463',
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
  download: { paths: ['M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2', 'M7 11l5 5l5 -5', 'M12 4l0 12'] },
  /** The image viewer's Share (Tabler `upload`: the arrow out of the tray, as the share sheets draw it). */
  share: { paths: ['M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2', 'M7 9l5 -5l5 5', 'M12 4l0 12'] },
  'player-pause': {
    paths: [
      'M6 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z',
      'M14 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z',
    ],
  },
  'player-play': { paths: ['M7 4v16l13 -8z'] },
  'player-stop': { paths: ['M5 7a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -10'] },
  user: { paths: ['M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2'] },
  send: { paths: ['M10 14l11 -11', 'M21 3l-6.5 18a.55 .55 0 0 1 -1 0l-3.5 -7l-7 -3.5a.55 .55 0 0 1 0 -1l18 -6.5'] },
  /** A Workers row's phase and counts (desktop `coordinator_threads.rs` `stat_icon`). */
  'file-search': {
    paths: [
      'M14 3v4a1 1 0 0 0 1 1h4',
      'M12 21h-5a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v4.5',
      'M14 17.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
      'M18.5 19.5l2.5 2.5',
    ],
  },
  'pencil-code': {
    paths: [
      'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4',
      'M13.5 6.5l4 4',
      'M20 21l2 -2l-2 -2',
      'M17 17l-2 2l2 2',
    ],
  },
  package: {
    paths: [
      'M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5',
      'M12 12l8 -4.5',
      'M12 12l0 9',
      'M12 12l-8 -4.5',
      'M16 5.25l-8 4.5',
    ],
  },
  'test-pipe': {
    paths: [
      'M20 8.04l-12.122 12.124a2.857 2.857 0 1 1 -4.041 -4.04l12.122 -12.124',
      'M7 13h8',
      'M19 15l1.5 1.6a2 2 0 1 1 -3 0l1.5 -1.6',
      'M15 3l6 6',
    ],
  },
  tool: { paths: ['M7 10h3v-3l-3.5 -3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1 -3 3l-6 -6a6 6 0 0 1 -8 -8l3.5 3.5'] },
  flask: { paths: ['M9 3l6 0', 'M10 9l4 0', 'M10 3v6l-4 11a.7 .7 0 0 0 .5 1h11a.7 .7 0 0 0 .5 -1l-4 -11v-6'] },
  'loader-2': { paths: ['M12 3a9 9 0 1 0 9 9'] },
  /** Compact-before-sending card and button (desktop `titlebar/arrows-diagonal-minimize.svg`). */
  'arrows-diagonal-minimize': {
    paths: [
      'M4 4l6 6',
      'M4 10h6v-6',
      'M20 20l-6 -6',
      'M20 14h-6v6',
      'M20 4l-6 6',
      'M14 4v6h6',
      'M4 20l6 -6',
      'M10 20v-6h-6',
    ],
  },
  /** Inbox icons (Q4755-Q4764 and Keep desktop parity, desktop `titlebar/<name>.svg`). */
  'message-question': {
    paths: [
      'M8 9h8',
      'M8 13h6',
      'M14 18h-1l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v4.5',
      'M19 22v.01',
      'M19 19a2.003 2.003 0 0 0 .914 -3.782a1.98 1.98 0 0 0 -2.414 .483',
    ],
  },
  'message-share': {
    paths: [
      'M8 9h8',
      'M8 13h6',
      'M13 18l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v6',
      'M16 22l5 -5',
      'M21 21.5v-4.5h-4.5',
    ],
  },
  'shield-alert': {
    paths: [
      'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
      'M12 8v4',
      'M12 16h.01',
    ],
  },
  checkbox: {
    paths: ['M9 11l3 3l8 -8', 'M20 12v6a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h9'],
    strokeWidth: 1.8,
  },
  'alarm-off': {
    paths: [
      'M7.587 7.566a7 7 0 1 0 9.833 9.864m1.35 -2.645a7 7 0 0 0 -8.536 -8.56',
      'M12 12v1h1',
      'M5.261 5.265l-1.011 .735',
      'M17 4l2.75 2',
      'M3 3l18 18',
    ],
  },
  file: {
    paths: ['M14 3v4a1 1 0 0 0 1 1h4', 'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2'],
  },
  'circle-half': {
    paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0'],
    fills: ['M12 6a6 6 0 0 1 0 12z'],
  },
  'circle-x': {
    paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M10 10l4 4m0 -4l-4 4'],
  },
  'circle-dot': {
    paths: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0'],
    fills: ['M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0'],
  },
  'circle-dashed': {
    paths: [
      'M8.56 3.69a9 9 0 0 0 -2.92 1.95',
      'M3.69 8.56a9 9 0 0 0 -.69 3.44',
      'M3.69 15.44a9 9 0 0 0 1.95 2.92',
      'M8.56 20.31a9 9 0 0 0 3.44 .69',
      'M15.44 20.31a9 9 0 0 0 2.92 -1.95',
      'M20.31 15.44a9 9 0 0 0 .69 -3.44',
      'M20.31 8.56a9 9 0 0 0 -1.95 -2.92',
      'M15.44 3.69a9 9 0 0 0 -3.44 -.69',
    ],
  },
  'circle-off': {
    paths: ['M20.042 16.045a9 9 0 0 0 -12.087 -12.087m-2.318 1.677a9 9 0 1 0 12.725 12.73', 'M3 3l18 18'],
  },
  'calendar-clock': {
    paths: [
      'M10.5 21h-4.5a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v3',
      'M16 3v4',
      'M8 3v4',
      'M4 11h10',
      'M14 18a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
      'M18 16.5v1.5l.5 .5',
    ],
  },
  'message-circle-check': {
    paths: [
      'M11.042 19.933a9.798 9.798 0 0 1 -3.342 -.933l-4.7 1l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c2.127 1.814 3.052 4.36 2.694 6.808',
      'M15 19l2 2l4 -4',
    ],
  },
  archive: {
    paths: [
      'M3 6a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2',
      'M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-10',
      'M10 12l4 0',
    ],
  },
  'shield-x': {
    paths: [
      'M13.252 20.601c-.408 .155 -.826 .288 -1.252 .399a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.19 7.357',
      'M22 22l-5 -5',
      'M17 22l5 -5',
    ],
  },
  moon: {
    paths: ['M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008'],
  },
  sun: {
    paths: [
      'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
      'M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7',
    ],
  },
  search: { paths: ['M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0', 'M21 21l-6 -6'] },
  'mail-check': {
    paths: ['M11 19h-6a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v6', 'M3 7l9 6l9 -6', 'M15 19l2 2l4 -4'],
  },
  markdown: {
    paths: [
      'M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10',
      'M7 15v-6l2 2l2 -2v6',
      'M14 13l2 2l2 -2m-2 2v-6',
    ],
  },
  quote: {
    paths: [
      'M10 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5',
      'M19 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5',
    ],
  },
  /** Copy reference (desktop `titlebar/hash.svg`). */
  hash: { paths: ['M5 9l14 0', 'M5 15l14 0', 'M11 4l-4 16', 'M17 4l-4 16'] },
  /** Ask for changes (desktop `titlebar/edit.svg`). */
  edit: {
    paths: [
      'M7 7h-1a2 2 0 0 0 -2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2 -2v-1',
      'M20.385 6.585a2.1 2.1 0 0 0 -2.97 -2.97l-8.415 8.385v3h3l8.385 -8.415',
      'M16 5l3 3',
    ],
  },
  /** Withdraw page (desktop `titlebar/file-minus.svg`). */
  'file-minus': {
    paths: [
      'M14 3v4a1 1 0 0 0 1 1h4',
      'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z',
      'M9 14l6 0',
    ],
  },
} satisfies Record<string, GlyphSpec>;

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({
  name,
  size,
  color,
  strokeWidth,
}: {
  name: GlyphName;
  size: number;
  color: string;
  strokeWidth?: number;
}) {
  const spec: GlyphSpec = GLYPHS[name];
  const width = strokeWidth ?? spec.strokeWidth ?? 2;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {spec.paths.map((d) =>
        spec.filled ? (
          <Path key={d} d={d} fill={color} />
        ) : (
          <Path
            key={d}
            d={d}
            stroke={color}
            strokeWidth={width}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ),
      )}
      {(spec.fills ?? []).map((d, index) => (
        <Path key={`fill-${index}`} d={d} fill={color} stroke="none" />
      ))}
    </Svg>
  );
}

/** The working strip's spark (`sparkPath` in packages/gx-chat-core/visual/working-strip.json). */
export const SPARK_PATH =
  'M12 0.8c.5 4.6 1.8 7.4 3.6 9.1 1.6 1.6 4.2 2.5 7.6 2.1-3.4-.4-6 .5-7.6 2.1-1.8 1.7-3.1 4.5-3.6 9.1-.5-4.6-1.8-7.4-3.6-9.1C6.8 12.5 4.2 11.6.8 12c3.4.4 6-.5 7.6-2.1C10.2 8.2 11.5 5.4 12 .8z';

/** Transparent units around the glyph so the rotating spark never has opaque pixels on its edge (mirrors `SPARK_PAD` in apps/desktop/src/assets/chat_working.rs). */
const SPARK_PAD = 4;

export function Spark({ size, color }: { size: number; color: string }) {
  const box = (size * (24 + 2 * SPARK_PAD)) / 24;
  return (
    <Svg width={box} height={box} viewBox={`${-SPARK_PAD} ${-SPARK_PAD} ${24 + 2 * SPARK_PAD} ${24 + 2 * SPARK_PAD}`}>
      <Path d={SPARK_PATH} fill={color} />
    </Svg>
  );
}
