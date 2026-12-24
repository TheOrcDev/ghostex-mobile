/**
 * What a computer's Hex setup says (`setupState` of its gxserver's `/api/managedTools`, from
 * server/src/managed_tools/hex_setup/mod.rs `view`) and the sheet's words for it, matching the desktop's dialog
 * (apps/desktop/src/app/window/hex_setup_modal.rs). Kept free of React Native.
 */

export type HexSetupPart = 'waiting' | 'running' | 'done';

export type HexSetupDownload = { state: HexSetupPart; bytes: number; totalBytes: number };

export type HexSetupView = {
  phase: string;
  running: boolean;
  /** The computer is offline; the setup carries on by itself once it is back. */
  waitingForNetwork: boolean;
  supported: boolean;
  unsupportedReason: string | null;
  installed: boolean;
  ready: boolean;
  /** A stopped setup kept something that can be deleted. */
  saved: boolean;
  app: HexSetupDownload;
  check: { state: HexSetupPart };
  model: HexSetupDownload;
  failure: {
    code: string;
    message: string;
    /** The exact reason, behind Details. */
    detail: string | null;
    parts: string[];
    /** The command that adds `parts`, when that computer can't ask for its password itself. */
    command: string | null;
  } | null;
};

export type HexSetupStep = 'intro' | 'working' | 'offline' | 'unfinished' | 'failed' | 'ready';

export function hexSetupStep(view: HexSetupView): HexSetupStep {
  if (view.running) return view.waitingForNetwork ? 'offline' : 'working';
  if ((!view.supported && !view.installed) || view.phase === 'failed') return 'failed';
  if (view.ready) return 'ready';
  return view.phase === 'stopped' || view.saved || view.installed ? 'unfinished' : 'intro';
}

export function hexSetupPercent(view: HexSetupView): number | null {
  if (!view.running) return null;
  const total = Math.max(1, view.app.totalBytes + view.model.totalBytes);
  return Math.min(99, Math.floor(((view.app.bytes + view.model.bytes) * 100) / total));
}

export function megabytes(bytes: number): number {
  return Math.round(bytes / 1_000_000);
}

function listed(parts: readonly string[]): string {
  if (parts.length === 0) return 'a part Hex needs';
  if (parts.length === 1) return parts[0]!;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function failureTitle(code: string, parts: number, computer: string): string {
  switch (code) {
    case 'unsupported':
      return `Hex doesn't run on ${computer}`;
    case 'unverified':
      return "That wasn't the official Hex";
    case 'missingParts':
      return parts > 1 ? 'Hex needs a few more system parts' : 'Hex needs one more system part';
    case 'disk':
      return 'Not enough free space';
    case 'model':
      return "The speech model didn't download";
    case 'open':
      return "Hex didn't open";
    default:
      return "Hex couldn't be installed";
  }
}

/** The sheet's title and sentence for `view` on `computer`. */
export function hexSetupWords(view: HexSetupView, computer: string): { title: string; text: string } {
  switch (hexSetupStep(view)) {
    case 'intro':
      return {
        title: `Set up Hex on ${computer}`,
        text: `Hex is a free app that turns what you say into text. The microphone in your chats on ${computer} uses it.`,
      };
    case 'working':
      return { title: `Setting up Hex on ${computer}`, text: 'You can hide this and keep working. It carries on.' };
    case 'offline':
      return {
        title: `${computer} is offline`,
        text: "Hex needs the internet once, to download. This carries on by itself when it's back.",
      };
    case 'unfinished': {
      const left = megabytes(
        Math.max(0, view.app.totalBytes - view.app.bytes) + Math.max(0, view.model.totalBytes - view.model.bytes),
      );
      const saved = view.app.state === 'done' ? view.model.bytes : view.app.bytes;
      return {
        title: 'Finish setting up Hex',
        text:
          saved > 0
            ? `${megabytes(saved)} MB is saved, so ${left} MB is left.`
            : `Hex is installed. Only its speech model is missing, ${left} MB.`,
      };
    }
    case 'ready':
      return { title: 'Dictation is ready', text: `Press the microphone in any chat on ${computer}, and talk.` };
    case 'failed': {
      if (view.failure === null)
        return {
          title: failureTitle('unsupported', 0, computer),
          text: `${view.unsupportedReason ?? 'Hex has no version for it.'} You can dictate with your own OpenAI or xAI key instead.`,
        };
      const { code, parts, command, message } = view.failure;
      const title = failureTitle(code, parts.length, computer);
      if (code !== 'missingParts') return { title, text: message };
      return {
        title,
        text:
          command !== null
            ? `${computer} doesn't have ${listed(parts)}. Run this in a terminal there, then try again.`
            : `${computer} doesn't have ${listed(parts)}. It asks for its password on its own screen to add ${parts.length > 1 ? 'them' : 'it'}.`,
      };
    }
  }
}
