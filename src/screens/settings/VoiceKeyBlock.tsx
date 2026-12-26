/**
 * Settings › Voice Agent's provider and API key for the voice agent on the picked computer (voice/voiceAgentKey.ts): the
 * provider calls use, and its key, pasted once in a secure dialog and sealed on that computer, or OpenAI's "Use my
 * ChatGPT sign-in" when Codex is signed in there. The desktop's Settings › Voice Agent does the same with that
 * machine picked. A key is never shown again; the rows say only whether one is saved.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import PromptDialog from '../../components/common/PromptDialog';
import type { MachineRecord } from '../../machines/store';
import {
  readVoiceAgentKeys,
  saveVoiceAgentKey,
  saveVoiceAgentProvider,
  VOICE_KEY_PROVIDERS,
  type VoiceAgentKeys,
  type VoiceKeyProvider,
} from '../../voice/voiceAgentKey';
import { computerName } from './voiceComputer';
import { Caption, LinkRow, NoticeCard, PickerRow, type RowCardSpec, SettingsGroup } from './SettingsControls';

type Busy = null | 'provider' | 'key' | 'signIn' | 'remove';

export function VoiceKeyBlock({ machine }: { machine: MachineRecord }) {
  const name = computerName(machine);
  const [read, setRead] = useState<VoiceAgentKeys | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [failure, setFailure] = useState<{ where: 'provider' | 'key'; message: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  // Answers for another computer (the picker moved meanwhile) change nothing here.
  const shownFor = useRef(machine.id);

  const load = useCallback(async () => {
    const asked = machine.id;
    setReadError(null);
    const answer = await readVoiceAgentKeys(machine);
    if (shownFor.current !== asked) return;
    if ('error' in answer) setReadError(answer.error);
    else setRead(answer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id]);

  useEffect(() => {
    shownFor.current = machine.id;
    setRead(null);
    setFailure(null);
    setSaved(null);
    setBusy(null);
    void load();
  }, [machine.id, load]);

  if (read === null) {
    return readError === null ? (
      <Caption>{`Reading the voice agent's key on ${name}…`}</Caption>
    ) : (
      <NoticeCard
        title="Couldn't read the voice key"
        detail={`${name}: ${readError}`}
        actions={[{ label: 'Try again', onPress: () => void load() }]}
      />
    );
  }

  const provider = read.provider;
  const entry = VOICE_KEY_PROVIDERS.find((choice) => choice.value === provider) ?? VOICE_KEY_PROVIDERS[0];
  const key = read.keys[provider];
  const offerSignIn = provider === 'openai' && read.chatgptSignInAvailable && !key.chatgptSignIn;

  const run = async (kind: Exclude<Busy, null>, save: () => Promise<string | null>, done: string) => {
    if (busy !== null) return;
    const asked = machine.id;
    setBusy(kind);
    setFailure(null);
    setSaved(null);
    const refusal = await save();
    if (shownFor.current !== asked) return;
    setBusy(null);
    if (refusal !== null) setFailure({ where: kind === 'provider' ? 'provider' : 'key', message: refusal });
    else setSaved(done);
    await load();
  };

  const chooseProvider = (next: VoiceKeyProvider) => {
    if (next === provider || !read.providerChoice) return;
    void run(
      'provider',
      () => saveVoiceAgentProvider(machine, next),
      `Calls to ${name} now use ${providerLabel(next)}.`,
    );
  };

  const keyStatus = (): string => {
    if (busy === 'key' || busy === 'signIn') return `Checking with ${entry.label}…`;
    if (busy === 'remove') return 'Removing…';
    if (key.unreadable) return "The saved key can't be read anymore. Paste it again.";
    if (key.chatgptSignIn) return `Using the ChatGPT sign-in Codex has on ${name}.`;
    if (key.configured) return key.reference !== null ? `Read from 1Password: ${key.reference}` : `Saved on ${name}.`;
    return 'No key yet. Calls need one.';
  };
  const failureCard = (where: 'provider' | 'key'): RowCardSpec | null =>
    failure !== null && failure.where === where
      ? {
          tone: 'error',
          title: where === 'provider' ? "Couldn't change the provider" : "The key wasn't saved",
          detail: failure.message,
        }
      : null;
  const keyWarning: RowCardSpec | null =
    failure === null && key.unreadable
      ? { tone: 'warning', title: "Saved key can't be read", detail: 'Paste the key again to keep calls working.' }
      : null;

  return (
    <>
      <SettingsGroup>
        {read.providerChoice ? (
          <PickerRow
            label="Provider"
            help={[
              `The realtime voice model that calls to ${name} use. The provider bills your account while a call is open.`,
              "It is the voice agent's own: Dictate's engine never changes it.",
            ]}
            sheetTitle="Voice agent provider"
            options={VOICE_KEY_PROVIDERS.map((choice) => ({ value: choice.value, label: choice.label }))}
            value={provider}
            onChange={chooseProvider}
            card={failureCard('provider')}
          />
        ) : null}
        <LinkRow
          title={key.configured || key.unreadable ? `Replace ${entry.keyName}` : `Add ${entry.keyName}`}
          help={
            provider === 'openai'
              ? `Get a key at platform.openai.com under API keys. It is sent once, checked with OpenAI and kept on ${name}; Dictate there uses it too when its engine is OpenAI.`
              : `Get a key at console.x.ai under API Keys. It is sent once, checked with xAI and kept on ${name}; Dictate there uses it too when its engine is xAI.`
          }
          description={keyStatus()}
          onPress={() => {
            if (busy === null) setPasting(true);
          }}
          card={[failureCard('key'), keyWarning]}
        />
        {offerSignIn ? (
          <LinkRow
            title="Use my ChatGPT sign-in"
            help={`Codex is signed in with ChatGPT on ${name}; calls can use that instead of a key.`}
            onPress={() =>
              void run(
                'signIn',
                () => saveVoiceAgentKey(machine, 'openai', { chatgptSignIn: true }),
                'Saved. OpenAI accepted your ChatGPT sign-in.',
              )
            }
          />
        ) : null}
        {key.configured || key.unreadable ? (
          <LinkRow
            title={key.chatgptSignIn ? 'Stop using my ChatGPT sign-in' : `Remove ${entry.keyName}`}
            description="Calls stop working until a key is added again."
            onPress={() =>
              void run('remove', () => saveVoiceAgentKey(machine, provider, { apiKey: '' }), `Removed from ${name}.`)
            }
          />
        ) : null}
      </SettingsGroup>
      {read.providerChoice ? null : (
        <Caption>{`Calls to ${name} use ${entry.label}. Update Ghostex on ${name} to change the provider from here.`}</Caption>
      )}
      {saved !== null ? <Caption>{saved}</Caption> : null}
      <PromptDialog
        visible={pasting}
        title={`${entry.keyName} for ${name}`}
        body="Paste the key or a 1Password reference. It is checked with the provider, then kept on that computer and never shown again."
        placeholder="Paste the key"
        secureTextEntry
        confirmLabel="Save"
        onSubmit={(value) => {
          setPasting(false);
          const apiKey = value.trim();
          if (apiKey.length === 0) return;
          void run(
            'key',
            () => saveVoiceAgentKey(machine, provider, { apiKey }),
            `Saved. ${entry.label.split(' ')[0]} accepted the key.`,
          );
        }}
        onCancel={() => setPasting(false)}
      />
    </>
  );
}

function providerLabel(provider: VoiceKeyProvider): string {
  return VOICE_KEY_PROVIDERS.find((choice) => choice.value === provider)?.label ?? provider;
}
