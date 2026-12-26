/**
 * Waiting music in a voice agent call on this phone: a quiet loop while the agent thinks or runs a tool, so silence
 * does not sound like a dropped call. This file keeps the setting (on or off, its own volume, the piece), saved on this
 * phone, hands it to the native call, and plays Settings › Voice Agent's preview. When the music plays is decided natively
 * from the call's own `state` frames and reply audio (`GhostexWaitingMusicGate` in GhostexVoiceAudio.swift, which
 * holds the DECISION, and `WaitingMusicGate` in GhostexVoiceAudio.kt), so it works with the phone locked.
 *
 * CDXC:VoiceMode 2026-11-26 DECISION: The settings belong to this phone, one set per device, and the computer and its
 * desktop app are unchanged: a phone in a car holder can be set up differently from another one. They start at 30 %
 * of the call's playback, with six CC0 pieces to choose from (music/PROVENANCE.md), each with a short preview. The user chose Calm Loop as the piece a phone starts with; a piece already chosen and saved stays. The user
 * added Bossa Town and Coffee House Bump after the first four, at the end, so the list keeps its order.
 *
 * CDXC:VoiceMode 2026-11-28 DECISION: User: the waiting music starts off by default for now, also on a phone that
 * saved it on before, unless the user turned it on with the switch. Settings › Voice Agent turns it on as the PR made it.
 * WHY: The first build saved the whole setting, `enabled: true` included, on any change (volume, piece), so a saved
 * `true` alone does not say the user chose it; only a save from the switch itself marks `enabledByUser`.
 *
 * CDXC:VoiceMode 2026-12-03 DECISION: User (Q5945, "Do it"): only Calm Loop is built into the app; the other five
 * pieces download the first time one plays in a call or is previewed, so the app is 3.26 MB smaller. Each comes from
 * the phone's own update server by its SHA-256 (`<server>/v1/assets/<sha256>`, the same files the over-the-air
 * updates use), into the app's document folder, and plays only once its size and SHA-256 match `music/downloads.json`.
 * While a piece downloads, or the phone is offline, a call plays Calm Loop and switches to the piece once it is here;
 * a failure is quiet (Calm Loop plays) and the next play tries again. Settings › Voice Agent's preview waits for the
 * download, saying how far it is on the piece's row, and never plays another piece in its place.
 * WHY: The hashes ship inside the signed JavaScript bundle (expo-updates code signing, certs/certificate.pem), so a
 * file that matches them is the one this release meant, whoever served it. `music/downloads.json` is one list for
 * the app and the release tooling: ota-export.sh copies the files it names into the export and ota-publish.mjs
 * uploads them (HEAD first) before it posts any manifest, so an update never reaches phones before its music does.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Asset } from 'expo-asset';
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { logAppEvent } from '../app/appLog';
import MUSIC_DOWNLOADS from './music/downloads.json';

export type WaitingMusicPieceId =
  'ambientRelaxingLoop' | 'heavenlyLoop' | 'slowStride' | 'calmLoop' | 'bossaTown' | 'coffeeHouseBump';

/** A piece that is not built into the app: its file on the update server, found by its SHA-256. */
export type WaitingMusicDownload = {
  /** Its name in `music/` (and, with the first 8 of its SHA-256, on this phone). */
  readonly file: string;
  readonly sha256: string;
  readonly sizeBytes: number;
};

export type WaitingMusicPiece = {
  readonly id: WaitingMusicPieceId;
  readonly title: string;
  readonly author: string;
  /** Metro's asset id of the bundled `.m4a` (Calm Loop), or the piece to download the first time it plays. */
  readonly source: { readonly bundled: number } | { readonly download: WaitingMusicDownload };
};

/** `music/downloads.json`'s entry for `file`; the list and the pieces below are written together. */
function download(file: string): { download: WaitingMusicDownload } {
  const entry = (MUSIC_DOWNLOADS as readonly WaitingMusicDownload[]).find((candidate) => candidate.file === file);
  if (entry === undefined) throw new Error(`music/downloads.json has no ${file}`);
  return { download: entry };
}

/** The pieces, in Settings › Voice Agent's order. */
export const WAITING_MUSIC_PIECES: readonly WaitingMusicPiece[] = [
  {
    id: 'ambientRelaxingLoop',
    title: 'Ambient Relaxing Loop',
    author: 'isaiah658',
    source: download('ambient-relaxing-loop.m4a'),
  },
  { id: 'heavenlyLoop', title: 'Heavenly Loop', author: 'isaiah658', source: download('heavenly-loop.m4a') },
  { id: 'slowStride', title: 'Slow Stride', author: 'isaiah658', source: download('slow-stride.m4a') },
  {
    id: 'calmLoop',
    title: 'Calm Loop',
    author: 'wipics',
    source: { bundled: require('./music/calm-loop.m4a') as number },
  },
  { id: 'bossaTown', title: 'Bossa Town', author: 'KarateStudios', source: download('bossa-town.m4a') },
  { id: 'coffeeHouseBump', title: 'Coffee House Bump', author: 'OatCog', source: download('coffee-house-bump.m4a') },
];

/** The piece built into the app, played while another downloads or cannot. */
const BUILT_IN_PIECE: WaitingMusicPieceId = 'calmLoop';

export type WaitingMusicSettings = {
  enabled: boolean;
  /** Percent of the call's playback, the agent's voice playing at 100. */
  volumePercent: number;
  piece: WaitingMusicPieceId;
  /** The user set `enabled` with the switch (a saved `enabled: true` without it was the old default, read as off). */
  enabledByUser: boolean;
};

/** The volume is stepless between these, in percent of the call's playback; 0 is silent. */
export const WAITING_MUSIC_VOLUME_MIN = 0;
export const WAITING_MUSIC_VOLUME_MAX = 100;

export const WAITING_MUSIC_DEFAULTS: WaitingMusicSettings = {
  enabled: false,
  volumePercent: 30,
  piece: 'calmLoop',
  enabledByUser: false,
};

/** How long Settings › Voice Agent's preview of a piece plays before it fades out. */
export const WAITING_MUSIC_PREVIEW_SECONDS = 8;

const STORAGE_KEY = 'voice.waitingMusic';

/** A saved value as settings: anything missing or unreadable takes its default. */
export function sanitizeWaitingMusic(value: unknown): WaitingMusicSettings {
  const record = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const volume = record.volumePercent;
  const enabledByUser = record.enabledByUser === true;
  return {
    // Off unless the user turned it on with the switch; a saved off always stays off.
    enabled: record.enabled === true && enabledByUser,
    enabledByUser,
    volumePercent:
      typeof volume === 'number' && Number.isFinite(volume)
        ? Math.min(WAITING_MUSIC_VOLUME_MAX, Math.max(WAITING_MUSIC_VOLUME_MIN, volume))
        : WAITING_MUSIC_DEFAULTS.volumePercent,
    piece: WAITING_MUSIC_PIECES.some((piece) => piece.id === record.piece)
      ? (record.piece as WaitingMusicPieceId)
      : WAITING_MUSIC_DEFAULTS.piece,
  };
}

/** Whether this app build plays waiting music (builds from before it have no native side for it). */
export function waitingMusicSupported(): boolean {
  return typeof GhostexNative.voiceSetWaitingMusic === 'function';
}

type WaitingMusicState = {
  settings: WaitingMusicSettings;
  /** The saved settings were read (until then `settings` holds the defaults). */
  loaded: boolean;
  /** The piece Settings › Voice Agent previews now. */
  previewing: WaitingMusicPieceId | null;
  /** Pieces downloading now (how far, 0 to 1), or whose last download failed; absent once one is here. */
  downloads: Partial<Record<WaitingMusicPieceId, WaitingMusicDownloadState>>;
};

/** How a piece's download goes, for its row in Settings › Voice Agent. */
export type WaitingMusicDownloadState = { kind: 'downloading'; fraction: number } | { kind: 'failed' };

export const useWaitingMusicStore = create<WaitingMusicState>(() => ({
  settings: WAITING_MUSIC_DEFAULTS,
  loaded: false,
  previewing: null,
  downloads: {},
}));

let loading: Promise<WaitingMusicSettings> | null = null;

/** Reads the saved settings once per app run; the defaults when none were saved or they can't be read. */
export function loadWaitingMusic(): Promise<WaitingMusicSettings> {
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((saved) => (saved === null ? WAITING_MUSIC_DEFAULTS : sanitizeWaitingMusic(JSON.parse(saved))))
    .catch(() => WAITING_MUSIC_DEFAULTS)
    .then((settings) => {
      useWaitingMusicStore.setState({ settings, loaded: true });
      return settings;
    });
  return loading;
}

function pieceById(id: WaitingMusicPieceId): WaitingMusicPiece {
  return WAITING_MUSIC_PIECES.find((candidate) => candidate.id === id) ?? WAITING_MUSIC_PIECES[0]!;
}

/**
 * A built-in piece's file on this phone (expo-asset's copy), or null when this build or update has none.
 *
 * CDXC:VoiceMode 2026-11-26 WHY: expo-asset leaves the URI empty when it finds no local copy, and `downloadAsync()`
 * then answers `file:///`, a folder (CDXC:SessionChat 2026-11-02 in ChatCoreWebView.tsx), so both are taken as no file.
 */
async function bundledFile(piece: WaitingMusicPiece, asset: number): Promise<string | null> {
  try {
    const found = Asset.fromModule(asset);
    if (found.localUri == null && found.uri === '') return null;
    const downloaded = await found.downloadAsync();
    const uri = downloaded.localUri ?? '';
    return uri === '' || uri.endsWith('/') ? null : uri;
  } catch (error) {
    logAppEvent(
      `Voice agent: the waiting music ${piece.title} could not be found (${error instanceof Error ? error.message : String(error)})`,
    );
    return null;
  }
}

/**
 * The update server the pieces download from: the one this build's over-the-air updates come from
 * (app.config.js, `GHOSTEX_OTA_SERVER` for a test build), else ota.ghostex.dev (development builds have none).
 */
function musicServer(): string {
  const manifestUrl = Constants.expoConfig?.updates?.url;
  const match = manifestUrl === undefined ? null : /^(.*)\/v1\/manifest\/[^/]+$/u.exec(manifestUrl);
  return match?.[1] ?? 'https://ota.ghostex.dev';
}

function musicFolder(): Directory {
  return new Directory(Paths.document, 'waiting-music');
}

/** Where a downloaded piece is kept: its name with the first 8 of its SHA-256, so a changed file is a new one. */
function downloadedFile(item: WaitingMusicDownload): File {
  return new File(musicFolder(), item.file.replace(/\.m4a$/u, `-${item.sha256.slice(0, 8)}.m4a`));
}

/** A downloaded piece's file when it is on this phone (only checked files get its name), else null. */
function downloadedUri(item: WaitingMusicDownload): string | null {
  try {
    const file = downloadedFile(item);
    return file.exists && file.size === item.sizeBytes ? file.uri : null;
  } catch {
    return null;
  }
}

function setDownloadState(id: WaitingMusicPieceId, state: WaitingMusicDownloadState | undefined): void {
  const downloads = { ...useWaitingMusicStore.getState().downloads };
  if (state === undefined) delete downloads[id];
  else downloads[id] = state;
  useWaitingMusicStore.setState({ downloads });
}

/** Downloads running now, one per piece, whoever asked (a call, a preview, a pick in Settings). */
const downloading = new Map<WaitingMusicPieceId, Promise<string | null>>();

/**
 * Downloads `piece` into the app's document folder and answers its file, or null when it failed (offline, the server,
 * a size or SHA-256 that does not match). Never throws; a failure is logged, and the next play tries again.
 */
function downloadPiece(piece: WaitingMusicPiece, item: WaitingMusicDownload): Promise<string | null> {
  const running = downloading.get(piece.id);
  if (running !== undefined) return running;
  const task = (async (): Promise<string | null> => {
    const partial = new File(musicFolder(), `${item.file}.part`);
    setDownloadState(piece.id, { kind: 'downloading', fraction: 0 });
    try {
      const folder = musicFolder();
      if (!folder.exists) folder.create({ idempotent: true, intermediates: true });
      if (partial.exists) partial.delete();
      const file = await File.downloadFileAsync(`${musicServer()}/v1/assets/${item.sha256}`, partial, {
        idempotent: true,
        onProgress: ({ bytesWritten }) =>
          setDownloadState(piece.id, {
            kind: 'downloading',
            fraction: Math.min(1, Math.max(0, bytesWritten / item.sizeBytes)),
          }),
      });
      if (file.size !== item.sizeBytes) throw new Error(`it has ${file.size ?? 0} bytes, not ${item.sizeBytes}`);
      const digest = (await file.digest('SHA-256')).toLowerCase();
      if (digest !== item.sha256) throw new Error(`its SHA-256 is ${digest}, not ${item.sha256}`);
      const destination = downloadedFile(item);
      if (destination.exists) destination.delete();
      file.moveSync(destination);
      setDownloadState(piece.id, undefined);
      logAppEvent(`Voice agent: downloaded the waiting music ${piece.title}`);
      return destination.uri;
    } catch (error) {
      try {
        if (partial.exists) partial.delete();
      } catch {
        // Left for the next download, which replaces it.
      }
      setDownloadState(piece.id, { kind: 'failed' });
      logAppEvent(
        `Voice agent: the waiting music ${piece.title} could not download (${error instanceof Error ? error.message : String(error)})`,
      );
      return null;
    } finally {
      downloading.delete(piece.id);
    }
  })();
  downloading.set(piece.id, task);
  return task;
}

/**
 * The file `id` plays now: its own when built in or already downloaded; else Calm Loop's, with `download` the
 * download of its own that started (the caller hands the piece over once that answers a file).
 */
async function playableFile(
  id: WaitingMusicPieceId,
): Promise<{ path: string | null; download: Promise<string | null> | null }> {
  const piece = pieceById(id);
  if ('bundled' in piece.source) return { path: await bundledFile(piece, piece.source.bundled), download: null };
  const here = downloadedUri(piece.source.download);
  if (here !== null) return { path: here, download: null };
  const download = downloadPiece(piece, piece.source.download);
  const builtIn = pieceById(BUILT_IN_PIECE);
  const path = 'bundled' in builtIn.source ? await bundledFile(builtIn, builtIn.source.bundled) : null;
  return { path, download };
}

/**
 * Every change of the setting, and every call's hand-over, takes the next number when it is made; once its piece's
 * file is found, it goes to the native side only if no newer one came meanwhile. The native module runs its calls in
 * the order they are made, so the newest one is what the call keeps.
 *
 * CDXC:VoiceMode 2026-11-26 WHY: Finding a piece's file can take a while (expo-asset may copy or download it), and so
 * can saving, so an older change could finish after a newer one, such as turning the music off, and undo it natively
 * while Settings › Voice Agent shows the newer one.
 */
let generation = 0;

/**
 * The call the setting goes to: `voiceStart`'s session, while `current` says it still runs. A call starts natively
 * without music and plays only what is handed over with its own session (GhostexVoice.swift's `setWaitingMusic`).
 */
let call: { session: string; current: () => boolean } | null = null;

/** The session of the call running now, or null. */
function runningCall(): string | null {
  return call !== null && call.current() ? call.session : null;
}

/**
 * Hands `settings` (change number `sent`) to the native side for the call `session` (null: no call, only a preview's
 * volume), unless a newer change came or that call ended by the time the piece's file is found. An app build without
 * waiting music: nothing happens.
 */
async function sendWaitingMusic(settings: WaitingMusicSettings, sent: number, session: string | null): Promise<void> {
  if (!waitingMusicSupported()) return;
  const { path, download } = settings.enabled ? await playableFile(settings.piece) : { path: null, download: null };
  const stale = (): boolean => sent !== generation || (session !== null && runningCall() !== session);
  if (stale()) return;
  await GhostexNative.voiceSetWaitingMusic?.(
    settings.enabled && path !== null,
    settings.volumePercent / 100,
    path,
    session,
  );
  // Calm Loop went over while the piece downloads: the piece follows once it is here, unless a newer change came or
  // the call ended meanwhile (that one is handed what it needs itself).
  void download
    ?.then(async (file) => {
      if (file === null || stale()) return;
      await GhostexNative.voiceSetWaitingMusic?.(true, settings.volumePercent / 100, file, session);
    })
    .catch((error: unknown) =>
      logAppEvent(
        `Voice agent: the downloaded waiting music could not reach the call (${error instanceof Error ? error.message : String(error)})`,
      ),
    );
}

/**
 * A call has opened (`session`, `voiceStart`'s answer), or JavaScript found one still running after a reload: this
 * phone's settings follow it to the native side once the piece's file is found, while `current` says the call still
 * runs, and so do the changes made during it. Never throws; a failure leaves the call without music.
 *
 * CDXC:VoiceMode 2026-11-26 WHY: The music is optional, so the call never waits for it: finding the file or reading
 * the saved setting has no time limit of its own, and the call would stay at "Connecting…" meanwhile.
 */
export async function prepareWaitingMusicForCall(session: string, current: () => boolean): Promise<void> {
  if (!waitingMusicSupported()) return;
  call = { session, current };
  generation += 1;
  const sent = generation;
  try {
    await loadWaitingMusic();
    // The settings as shown now: a change made while they were read is in them.
    await sendWaitingMusic(useWaitingMusicStore.getState().settings, sent, session);
  } catch (error) {
    logAppEvent(
      `Voice agent: the waiting music could not be set up (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

/** Settings › Voice Agent changed a setting: shown at once, saved on this phone, and handed to a call that is running. */
export async function changeWaitingMusic(patch: Partial<WaitingMusicSettings>): Promise<void> {
  // Numbered as it is made, before any wait, so the order of the user's changes decides what the call gets; and meant
  // for the call running when it is made, never for one that starts later (that one is handed its own).
  generation += 1;
  const sent = generation;
  const session = runningCall();
  await loadWaitingMusic();
  const settings = sanitizeWaitingMusic({
    ...useWaitingMusicStore.getState().settings,
    ...patch,
    ...('enabled' in patch ? { enabledByUser: true } : {}),
  });
  useWaitingMusicStore.setState({ settings });
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    logAppEvent(
      `Voice agent: the waiting music setting could not be saved (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  try {
    await sendWaitingMusic(settings, sent, session);
  } catch (error) {
    logAppEvent(
      `Voice agent: the waiting music setting could not reach the call (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

let previewTimer: ReturnType<typeof setTimeout> | undefined;
/** Each preview start and each stop takes the next number: a start whose number is no longer the latest goes no further. */
let previewRun = 0;
/** A preview went to the native side and no stop since: it may still play (or fade out by itself). */
let previewHandedOver = false;

function clearPreviewTimer(): void {
  clearTimeout(previewTimer);
  previewTimer = undefined;
}

/** Plays a few seconds of `id` at the volume set, replacing a preview that plays. */
export async function previewWaitingMusic(id: WaitingMusicPieceId): Promise<void> {
  if (typeof GhostexNative.voicePreviewWaitingMusic !== 'function') return;
  // The preview that plays, or one still starting, ends now, also when this piece turns out to have no file.
  stopWaitingMusicPreview();
  const run = previewRun;
  useWaitingMusicStore.setState({ previewing: id });
  // A piece not on this phone downloads first (its row says how far); the preview never plays another in its place.
  const piece = pieceById(id);
  const path =
    'bundled' in piece.source
      ? await bundledFile(piece, piece.source.bundled)
      : (downloadedUri(piece.source.download) ?? (await downloadPiece(piece, piece.source.download)));
  // Stopped (Stop, or the page was left) or replaced while the file was looked up.
  if (run !== previewRun) return;
  if (path === null) {
    useWaitingMusicStore.setState({ previewing: null });
    return;
  }
  previewHandedOver = true;
  try {
    await GhostexNative.voicePreviewWaitingMusic(
      path,
      useWaitingMusicStore.getState().settings.volumePercent / 100,
      WAITING_MUSIC_PREVIEW_SECONDS,
    );
  } catch (error) {
    if (run === previewRun) useWaitingMusicStore.setState({ previewing: null });
    logAppEvent(
      `Voice agent: the waiting music preview could not play (${error instanceof Error ? error.message : String(error)})`,
    );
    return;
  }
  // A stop made while it started reached the native side after it (calls run in order) and ended it there.
  if (run !== previewRun) return;
  previewTimer = setTimeout(() => {
    previewTimer = undefined;
    if (run === previewRun) useWaitingMusicStore.setState({ previewing: null });
  }, WAITING_MUSIC_PREVIEW_SECONDS * 1000);
}

/** Stops the preview, and cancels one still starting (Stop, leaving Settings › Voice Agent, another piece's preview). */
export function stopWaitingMusicPreview(): void {
  previewRun += 1;
  clearPreviewTimer();
  if (useWaitingMusicStore.getState().previewing !== null) useWaitingMusicStore.setState({ previewing: null });
  if (!previewHandedOver) return;
  previewHandedOver = false;
  void GhostexNative.voiceStopWaitingMusicPreview?.().catch(() => undefined);
}
