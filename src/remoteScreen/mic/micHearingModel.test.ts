/**
 * Run with `bun test src/remoteScreen/mic/micHearingModel.test.ts`.
 * Uses ambient `bun test` globals typed for `tsc --noEmit` (matching `MicController.test.ts`).
 */
type Matchers = {
  toBe(expected: unknown): void;
  toContain(expected: unknown): void;
  not: Matchers;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (actual: unknown) => Matchers;

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import { computerHearing, type MicHearingInput } from './micHearingModel';
import type { RemoteScreenMicListeners } from './types';

const computer = 'Studio Mac';

/** Talking on a computer that switched to Ghostex Microphone for the press. */
function talking(listeners: RemoteScreenMicListeners | null, extra: Partial<MicHearingInput> = {}): MicHearingInput {
  return {
    hearing: 'silent',
    listeners,
    route: { routed: true, switched: true, previous: 'MacBook Pro Microphone', current: null, reason: null },
    routeContradicted: false,
    nobodyListening: false,
    isTalking: true,
    switchesOnPress: true,
    elsewhereAfterSwitch: false,
    ...extra,
  };
}

const nobody: RemoteScreenMicListeners = {
  apps: [],
  any: false,
  defaultInput: 'Ghostex Microphone',
  defaultIsVirtualMic: true,
  elsewhere: [],
};

describe('the line under the panel when the computer hears nothing', () => {
  test('with no app recording from Ghostex Microphone, the silence is not called lost sound', () => {
    const line = computerHearing(talking(nobody), computer);
    expect(line?.text ?? '').not.toContain('Restart sound');
    // Once an app had time to open it and none did, that is what the line says.
    const later = computerHearing(talking(nobody, { nobodyListening: true }), computer);
    expect(later?.text).toBe(RemoteScreenMicCopy.noAppListening(computer));
    expect(later?.warning).toBe(true);
  });

  test('silence while an app records from Ghostex Microphone means the sound does not arrive', () => {
    const line = computerHearing(talking({ ...nobody, apps: ['Skydive'], any: true }), computer);
    expect(line?.text).toBe(RemoteScreenMicCopy.notReachingComputer(computer));
    // An app records from it, so the driver is loaded and the computer shows no Restart
    // sound button then (only Ready, Update and Remove); the line names what can be done there.
    expect(line?.text ?? '').not.toContain('Restart sound');
    expect(line?.text ?? '').toContain('reopen the app that should hear you');
  });

  test('a computer that does not say who records keeps the line about the sound', () => {
    expect(computerHearing(talking(null), computer)?.text).toBe(RemoteScreenMicCopy.notReachingComputer(computer));
  });
});
