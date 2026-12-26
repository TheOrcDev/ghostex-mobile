/**
 * Dictate's settings as each computer's gxserver keeps them (`/api/readDictateSettings`): the
 * engine that transcribes (Hex 3 or Superwhisper on that computer, or the OpenAI or xAI key) and the
 * language.
 * The phone only reads and writes them; the microphone is the phone's own. Kept free of React Native so its rules are
 * testable under `bun test`.
 *
 * CDXC:VoiceMode 2026-11-05 DECISION: User (Q1275): the phone manages Dictate per computer in Settings › Voice, with a computer picker at the top, because the paired computer's gxserver is what transcribes.
 * CDXC:Dictate 2026-11-08 DECISION: User (Q1709 "Drop local now"): Ghostex's own local engine is gone and Hex is the recommended engine, "hex used even on the phone": the phone records and the computer transcribes, so the phone's dictation uses Hex on that computer. A computer still on an older Ghostex may answer `local`; the phone says to update Ghostex there.
 * CDXC:VoiceMode 2026-11-05 SEE-ALSO: the routes and shapes are gxserver's `server/src/voice_agent/speech/http.rs`; the desktop's Voice page draws the same settings.
 */

/** `local` only from a computer whose Ghostex predates Hex replacing the local engine. */
export type DictateEngineId = 'local' | 'openai' | 'xai' | 'hex' | 'superwhisper';

export type DictateSettings = {
  engine: DictateEngineId;
  /** The Hex model id; null uses Hex's first ready model. Older computers leave it out. */
  hexModel?: string | null;
  language: string;
};

export type DictateProblemCode = 'noKey' | 'keyUnreadable' | 'hexNotInstalled' | 'hexNotRunning' | 'hexModelNotReady';

/** What will transcribe on a computer: its label ("Hex, Parakeet v3") and why it can't yet. */
export type DictateEngine = {
  engine: DictateEngineId;
  label: string;
  ready: boolean;
  problem: { code: DictateProblemCode | string; message: string } | null;
  /** How far Ghostex is with setting Hex up there, 0 to 99; null or missing while it isn't. */
  setupPercent?: number | null;
};

/**
 * Where the user stands with Hex 3 on a computer (`hex` in `/api/readDictateSettings`, from
 * gxserver's `speech/hex.rs`): not offered where Hex 3 has no build, then not installed, not
 * running, a problem (a version Ghostex doesn't speak), or ready with the models Hex has ready.
 */
export type HexState = 'unsupported' | 'notInstalled' | 'notRunning' | 'problem' | 'ready';

export type HexModel = { id: string; name: string; languages: string[]; supportsLanguageDetection: boolean };

export type HexView = {
  available: boolean;
  state: HexState;
  version: string | null;
  olderVersion: string | null;
  models: HexModel[];
  /** The model Dictate uses now, or null. */
  model: string | null;
  ready: boolean;
  problem: { code: string; message: string } | null;
  downloadUrl: string;
  /** How far Ghostex is with setting Hex up there, 0 to 99; missing on a computer whose Ghostex can't. */
  setupPercent?: number | null;
};

/** Whether that computer's Ghostex sets Hex up by itself (`voice/hexSetup.ts`). */
export function setsUpHex(hex: HexView | undefined): boolean {
  return hex?.setupPercent !== undefined;
}

/**
 * Superwhisper on a computer (`superwhisper` in `/api/readDictateSettings`, from gxserver's
 * `speech/superwhisper.rs`): offered where it is installed (Linux; Omarchy comes with it).
 */
export type SuperwhisperView = {
  available: boolean;
  state: 'unsupported' | 'notInstalled' | 'installed';
  ready: boolean;
  problem: { code: string; message: string } | null;
};

export type DictateOverview = {
  settings: DictateSettings;
  engine: DictateEngine;
  keys: Record<'xai' | 'openai', { configured: boolean; unreadable: boolean }>;
  languages: { code: string; label: string }[];
  /** Missing on a computer whose Ghostex predates the Hex engine. */
  hex?: HexView;
  /** Missing on a computer whose Ghostex predates the Superwhisper engine. */
  superwhisper?: SuperwhisperView;
};

export const DICTATE_ENGINES: readonly { value: DictateEngineId; label: string }[] = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'xai', label: 'xAI' },
];

/**
 * The engines the picker offers for a computer: Hex first, as the recommended engine, where Hex 3
 * ships for it (gxserver says), then Superwhisper where it is installed there (or already picked),
 * then OpenAI and xAI.
 *
 * CDXC:Dictate 2026-11-07 DECISION: User: Hex wherever the dictation engine is chosen, shown only on systems Hex 3 supports (macOS on Apple silicon, Windows, Linux), with the row saying where the user stands in plain words. Since 2026-11-08 it leads the list (the local engine is gone).
 * CDXC:Dictate 2026-11-14 DECISION: User (Q21): the phone's engine picker and caption show Superwhisper too, as the desktop's Settings › Dictation does on a Linux computer that has it.
 */
export function dictateEngines(
  overview: (Pick<DictateOverview, 'hex' | 'superwhisper'> & { settings?: Pick<DictateSettings, 'engine'> }) | null,
): readonly { value: DictateEngineId; label: string }[] {
  const hex: { value: DictateEngineId; label: string }[] =
    overview?.hex?.available === true ? [{ value: 'hex', label: 'Hex' }] : [];
  const superwhisper: { value: DictateEngineId; label: string }[] =
    overview?.superwhisper?.available === true || overview?.settings?.engine === 'superwhisper'
      ? [{ value: 'superwhisper', label: 'Superwhisper' }]
      : [];
  return [...hex, ...superwhisper, ...DICTATE_ENGINES];
}

/** The engine row's caption while Superwhisper is the engine: what transcribes, or what is missing. */
export function superwhisperCaption(superwhisper: SuperwhisperView | undefined, computer: string): string {
  if (superwhisper?.available !== true)
    return `Superwhisper isn't installed on ${computer}. Install it there, or pick another engine.`;
  return `Superwhisper on ${computer} transcribes, in the language, tone and vocabulary set in Superwhisper there.`;
}

/**
 * Why the phone's dictation goes through the computer, so Hex there is what transcribes it; with Dictate on this
 * phone on (`onPhone`), that the phone transcribes instead.
 */
export function phoneDictationNote(computer: string, onPhone = false): string {
  if (onPhone)
    return `Dictate on this phone is on, so this phone transcribes what you dictate, not ${computer}. Turn it off in Settings › This phone › Dictation.`;
  return `Dictating on this phone records here and ${computer} transcribes it with its engine, so with Hex the words come from Hex on ${computer}. Nothing to install on the phone.`;
}

/** The Hex block's caption on the phone: what transcribes, or what to do on the computer. */
export function hexCaption(hex: HexView | undefined, computer: string): string {
  if (hex === undefined) return `Ghostex on ${computer} is too old for Hex. Update Ghostex on that computer.`;
  switch (hex.state) {
    case 'unsupported':
      return hex.problem?.message ?? `Hex 3 has no build for ${computer}.`;
    case 'notInstalled':
      return hex.olderVersion
        ? `${computer} has Hex ${hex.olderVersion}, which can't transcribe for Ghostex. Install Hex 3 there.`
        : setsUpHex(hex)
          ? `Hex 3 isn't installed on ${computer}. Ghostex can set it up for you.`
          : `Hex 3 isn't installed on ${computer}. Install Hex, then open it on ${computer}, allow the microphone and download a model in Hex's settings.`;
    case 'notRunning':
      return `Hex isn't running on ${computer}. Open Hex there, then check again. Turning on Open at login in Hex keeps dictation working after a restart.`;
    case 'ready': {
      if (hex.problem !== null)
        return hex.problem.code === 'hexNoModels'
          ? setsUpHex(hex)
            ? `Hex on ${computer} has no speech model yet. Ghostex can download one for you.`
            : `Hex on ${computer} has no model ready. Download one in Hex there, then check again.`
          : `The Hex model Dictate uses isn't ready on ${computer}. Download it in Hex there, or pick another model below.`;
      const model = hex.models.find((entry) => entry.id === hex.model);
      const hexName = hex.version ? `Hex ${hex.version}` : 'Hex';
      return `${hexName} on ${computer} transcribes${model ? ` with ${model.name}` : ''}. Recordings stay on ${computer}.`;
    }
    default:
      return hex.problem?.message ?? '';
  }
}

/** The name the language list gives `code` ("Auto-detect", "English"), or the code itself. */
export function languageLabel(languages: readonly { code: string; label: string }[], code: string): string {
  return languages.find((entry) => entry.code === code)?.label ?? code;
}

/**
 * A recording's engine line for the phone: "Hex, Parakeet v3", the engine label gxserver gives,
 * or null before the computer has answered.
 */
export function engineLine(engine: Pick<DictateEngine, 'label'> | null): string | null {
  const label = engine?.label.trim() ?? '';
  return label.length > 0 ? label : null;
}

/**
 * What the chat's long-press menu says under the engine: where it transcribes, or why it can't yet,
 * in the phone's words (gxserver's own sentences say "Click" and "in Settings").
 */
export function engineStatusLine(engine: DictateEngine, computer: string): string {
  if (engine.ready) return `Transcribes on ${computer}.`;
  switch (engine.problem?.code) {
    case 'hexNotInstalled':
      return `Hex 3 isn't installed on ${computer}. Install it in Dictation settings.`;
    case 'hexNotRunning':
      return `Hex isn't running on ${computer}. Open Hex there.`;
    case 'hexNoModels':
      return `Hex on ${computer} needs its speech model before Dictate can use it.`;
    case 'hexModelNotReady':
      return `Hex on ${computer} has no ready model for Dictate. Download one in Hex there, or pick another in Dictation settings.`;
    case 'superwhisperNotInstalled':
      return `Superwhisper isn't installed on ${computer}. Install it there, or pick another engine in Dictation settings.`;
    case 'superwhisperUnsupported':
      return `Superwhisper works with Ghostex on Linux only. Pick another engine in Dictation settings.`;
    case 'noKey':
      return `${computer} has no key for it yet. Add it in Ghostex Settings › Dictation there.`;
    case 'keyUnreadable':
      return `${computer} can't read its key anymore. Paste it again in Ghostex Settings › Dictation there.`;
    default:
      return engine.problem?.message ?? '';
  }
}

/** A gxserver too old to have these routes answers that the route is unknown. */
export function isUnknownRoute(error: { code?: string | null; message: string }): boolean {
  return error.code === 'notFound' || /unknown .*route|not found/i.test(error.message);
}

/** The engine row's caption on the phone: what transcribes, and what is missing for it. */
export function engineCaption(
  overview: Pick<DictateOverview, 'engine' | 'keys' | 'settings' | 'hex' | 'superwhisper'>,
  computer: string,
): string {
  const { engine, keys } = overview;
  if (engine.engine === 'hex') return hexCaption(overview.hex, computer);
  if (engine.engine === 'superwhisper') return superwhisperCaption(overview.superwhisper, computer);
  if (engine.engine === 'local')
    return `${computer} still dictates with Ghostex's own speech model, which newer Ghostex replaces with Hex. Update Ghostex on ${computer}, or pick another engine.`;
  const provider = engine.engine === 'xai' ? 'xAI' : 'OpenAI';
  const key = keys[engine.engine];
  if (key?.unreadable)
    return `${computer} can't read its ${provider} key anymore. Paste it again in Ghostex Settings › Dictation there.`;
  if (key?.configured !== true) return `${computer} has no ${provider} key yet. Add it in Ghostex Settings › Dictation there.`;
  return `Recordings go to ${provider} with the key saved on ${computer}.`;
}

/**
 * The engine's warning while it can't transcribe yet: a stable `code` for what is wrong and a two to six word `title`
 * for Settings › Dictation's card on the engine row, whose sentence is `engineCaption`. Null while the engine is ready.
 */
export function engineProblem(
  overview: Pick<DictateOverview, 'engine' | 'keys' | 'hex' | 'superwhisper'>,
): { code: string; title: string } | null {
  const { engine, keys } = overview;
  if (engine.engine === 'hex') {
    const hex = overview.hex;
    if (hex === undefined) return { code: 'hexOutdated', title: 'Hex needs a newer Ghostex' };
    switch (hex.state) {
      case 'unsupported':
        return { code: 'hexUnsupported', title: "Hex can't run there" };
      case 'notInstalled':
        return hex.olderVersion
          ? { code: 'hexOlderVersion', title: "Hex 3 isn't installed" }
          : { code: 'hexNotInstalled', title: "Hex isn't installed" };
      case 'notRunning':
        return { code: 'hexNotRunning', title: "Hex isn't running" };
      case 'ready':
        if (hex.problem === null) return null;
        return hex.problem.code === 'hexNoModels'
          ? { code: 'hexNoModels', title: 'Hex has no speech model yet' }
          : { code: 'hexModelNotReady', title: "The Hex model isn't ready" };
      default:
        return hex.problem !== null && hex.problem.message.length > 0
          ? { code: hex.problem.code || 'hexProblem', title: 'Hex has a problem' }
          : null;
    }
  }
  if (engine.engine === 'superwhisper')
    return overview.superwhisper?.available === true
      ? null
      : { code: 'superwhisperNotInstalled', title: "Superwhisper isn't installed" };
  if (engine.engine === 'local') return { code: 'local', title: 'Dictate needs a newer Ghostex' };
  const provider = engine.engine === 'xai' ? 'xAI' : 'OpenAI';
  const key = keys[engine.engine];
  if (key?.unreadable) return { code: 'keyUnreadable', title: `Can't read the ${provider} key` };
  if (key?.configured !== true) return { code: 'noKey', title: `${provider} needs an API key` };
  return null;
}

/** Codes that say the computer's engine is Hex 3 or Superwhisper and it isn't there. */
const LOCAL_ENGINE_MISSING: ReadonlySet<string> = new Set([
  'hexNotInstalled',
  'hexUnsupported',
  'superwhisperNotInstalled',
  'superwhisperUnsupported',
]);

/** Codes that say the computer is set to a key it doesn't have; it may still have Hex or Superwhisper. */
const KEY_MISSING: ReadonlySet<string> = new Set(['noKey', 'keyUnreadable']);

/** Whether `engine`'s answer may lead to the dictation choices, so the computer's overview is worth asking for. */
export function mightOfferDictationChoices(engine: Pick<DictateEngine, 'ready' | 'problem'>): boolean {
  const code = engine.problem?.code ?? '';
  return !engine.ready && (LOCAL_ENGINE_MISSING.has(code) || KEY_MISSING.has(code));
}

/**
 * Whether the microphone offers the dictation choices (`PhoneDictationSheet.tsx`) for `engine`'s answer: the computer
 * can't transcribe and has no Hex 3 or Superwhisper to do it with. `overview` (`readDictateSettings`, null when it
 * couldn't be read) settles it when it says where Hex and Superwhisper stand; without it only a missing Hex counts. A
 * Hex or Superwhisper that is there but not ready (closed, no model, a key typo) keeps the Dictate card that says what
 * to do on the computer.
 *
 * CDXC:Dictate 2026-12-03 DECISION: User (Q5444): "no hex/superwhisper on pc when he clicks we give him the options".
 */
export function offersDictationChoices(
  engine: Pick<DictateEngine, 'ready' | 'problem'>,
  overview: Pick<DictateOverview, 'hex' | 'superwhisper'> | null,
): boolean {
  if (!mightOfferDictationChoices(engine)) return false;
  const code = engine.problem?.code ?? '';
  if (overview === null) return code === 'hexNotInstalled' || code === 'hexUnsupported';
  const hexMissing =
    overview.hex === undefined || overview.hex.state === 'notInstalled' || overview.hex.state === 'unsupported';
  return hexMissing && overview.superwhisper?.available !== true;
}
