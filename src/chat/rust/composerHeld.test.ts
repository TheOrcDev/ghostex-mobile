/** Run with `bun test src/chat/rust/composerHeld.test.ts`. */

import { ComposerModel } from './composer';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(value: unknown): void };

/** A half-typed edit went out with a message whose chat was still on its way to its project. */
test('a message on its way is what was there at Send, with its pictures', () => {
  const model = new ComposerModel({
    onChange() {},
    dispatch() {},
    document: () => null,
    onFocusRequested() {},
    onSendBlocked() {},
  } as unknown as ConstructorParameters<typeof ComposerModel>[0]);
  model.edited('Bake it ', { start: 8, end: 8 });
  const [picture = 0] = model.placeUploads(['cake.png']);
  model.holdText();
  model.edited(`${model.state.text}and ice it`);
  model.landUpload(picture, ['/tmp/cake.png']);
  const held = model.heldText() ?? '';
  expect(held.trim()).toBe('Bake it [Image #1](/tmp/cake.png)');
  expect(model.typedSince(held)).toBe('and ice it');
  // Changed inside: the message goes as it was, and nothing of the edit is thrown away.
  model.edited('Bake two');
  expect(model.heldText()).toBe(held);
  expect(model.typedSince(held)).toBe('Bake two');
});
