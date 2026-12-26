/**
 * The voice agent's provider and API key on one computer, for Settings › Voice Agent: which provider calls use and whether
 * it has a key (`readVoiceAgent`, never the key itself), a pasted key or "Use my ChatGPT sign-in" sent once to
 * `setVoiceAgentKey` (gxserver checks it with the provider, then seals it on that computer), and the provider through
 * `setVoiceAgentSettings`'s `selectedProvider` (`providerChoice` says the computer takes it).
 *
 * CDXC:VoiceMode 2026-12-17 DECISION: GitHub #1740: a computer that runs gxserver only had no way to get its voice
 * agent key, so calls to it failed with "needs a key". The phone's Settings › Voice Agent gives the picked computer its
 * provider and key (or ChatGPT sign-in), as the desktop's Settings › Voice Agent does with that machine picked; the
 * key stays on that computer. SEE-ALSO: server/src/voice_agent/http.rs, server/src/voice_agent/settings_http.rs.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';

export type VoiceKeyProvider = 'xai' | 'openai';

export const VOICE_KEY_PROVIDERS: readonly { value: VoiceKeyProvider; label: string; keyName: string }[] = [
  { value: 'xai', label: 'xAI Grok Voice', keyName: 'xAI API key' },
  { value: 'openai', label: 'OpenAI GPT Realtime', keyName: 'OpenAI API key' },
];

export type VoiceKeyStatus = {
  configured: boolean;
  /** A key is saved but can't be read anymore, so it has to be pasted again. */
  unreadable: boolean;
  /** The 1Password reference the key is read from, when it is kept there. */
  reference: string | null;
  /** The key is the ChatGPT sign-in Codex keeps on that computer (OpenAI only). */
  chatgptSignIn: boolean;
};

export type VoiceAgentKeys = {
  provider: VoiceKeyProvider;
  /** The computer takes `selectedProvider` (an older one keeps the provider set on it). */
  providerChoice: boolean;
  /** Codex is signed in with ChatGPT on that computer, so OpenAI can use that sign-in. */
  chatgptSignInAvailable: boolean;
  keys: Record<VoiceKeyProvider, VoiceKeyStatus>;
};

const READ_TIMEOUT_MS = 15_000;
/** Saving checks the key with the provider first (and 1Password, for a reference). */
const SAVE_TIMEOUT_MS = 60_000;

function keyStatus(value: unknown): VoiceKeyStatus {
  const key = (value ?? {}) as Record<string, unknown>;
  return {
    configured: key.configured === true,
    unreadable: key.unreadable === true,
    reference: typeof key.reference === 'string' ? key.reference : null,
    chatgptSignIn: key.chatgptSignIn === true,
  };
}

/** `machine`'s provider and whether each provider has a key, or why it couldn't be read. Never throws. */
export async function readVoiceAgentKeys(
  machine: MachineConnectionTarget,
): Promise<VoiceAgentKeys | { error: string }> {
  try {
    const answer = await chatMachineLink(machine).rpc('readVoiceAgent', {}, READ_TIMEOUT_MS);
    if (answer.error !== null) return { error: answer.error.message };
    const result = (answer.result ?? {}) as Record<string, unknown>;
    const keys = (result.keys ?? {}) as Record<string, unknown>;
    return {
      provider: result.provider === 'openai' ? 'openai' : 'xai',
      providerChoice: result.providerChoice === true,
      chatgptSignInAvailable: result.chatgptSignInAvailable === true,
      keys: { xai: keyStatus(keys.xai), openai: keyStatus(keys.openai) },
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Couldn't reach your computer." };
  }
}

/**
 * Saves `provider`'s key on `machine`: a pasted key (empty removes it) or, for OpenAI, the ChatGPT sign-in Codex has
 * there. Answers gxserver's own sentence when it refuses (a key the provider turned down), or null when saved.
 */
export async function saveVoiceAgentKey(
  machine: MachineConnectionTarget,
  provider: VoiceKeyProvider,
  change: { apiKey: string } | { chatgptSignIn: true },
): Promise<string | null> {
  try {
    const answer = await chatMachineLink(machine).rpc('setVoiceAgentKey', { provider, ...change }, SAVE_TIMEOUT_MS);
    return answer.error !== null ? answer.error.message : null;
  } catch (error) {
    return error instanceof Error ? error.message : "Couldn't reach your computer.";
  }
}

/** Makes `provider` the one calls on `machine` use; answers the computer's refusal, or null when saved. */
export async function saveVoiceAgentProvider(
  machine: MachineConnectionTarget,
  provider: VoiceKeyProvider,
): Promise<string | null> {
  try {
    const answer = await chatMachineLink(machine).rpc(
      'setVoiceAgentSettings',
      { selectedProvider: provider },
      READ_TIMEOUT_MS,
    );
    return answer.error !== null ? answer.error.message : null;
  } catch (error) {
    return error instanceof Error ? error.message : "Couldn't reach your computer.";
  }
}
