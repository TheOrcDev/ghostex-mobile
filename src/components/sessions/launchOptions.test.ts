import { createdLaunchOptions } from './launchOptions';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toEqual(expected: unknown): void };

test('Uses the actual launch choice, even when unknown or different from the pin', () => {
  const session = { runtimeSettings: { agentModelPin: { model: 'haiku' } } };
  const selectedOptions = { model: { value: 'sonnet', label: 'Sonnet', source: 'launch' } };
  expect(createdLaunchOptions({ session, launchPresentation: { selectedOptions } })).toEqual(selectedOptions);
  expect(createdLaunchOptions({ session, launchPresentation: { selectedOptions: null } })).toEqual(null);
  expect(createdLaunchOptions({ session })).toEqual({ model: { value: 'haiku', label: 'haiku', source: 'launch' } });
  expect(createdLaunchOptions(null)).toEqual(undefined);
});
