import { columnMeasurements, measureChatColumn } from './chatColumn';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(expected: unknown): void };

const initial = { height: -1, transcriptTop: -1, between: -1, composerHeight: -1 };

test('touching rows stay settled when their offsets round independently on a 3x screen', () => {
  // The transcript starts at 2/3 pt and is 300 2/3 pt tall. Its bottom is the box's top, 301 1/3 pt.
  const column = { offsetHeight: 501 };
  const transcript = { offsetTop: Math.round(2 / 3), offsetHeight: Math.round(300 + 2 / 3) };
  const box = { offsetTop: Math.round(301 + 1 / 3), offsetHeight: 200 };
  const measure = () => measureChatColumn(column, transcript, box);
  const first = measure()(initial);
  expect(measure()(first)).toBe(first);
  expect(first.between).toBe(0);
  box.offsetTop += 1;
  expect(measure()(first)).toBe(first);
});

test('separate layout events use one snapshot as the box grows and a notice appears', () => {
  const column = { offsetHeight: 600 };
  const transcript = { offsetTop: 0, offsetHeight: 400 };
  const box = { offsetTop: 400, offsetHeight: 200 };
  const measure = () => measureChatColumn(column, transcript, box);
  const first = measure()(initial);
  transcript.offsetHeight -= 60;
  box.offsetTop -= 60;
  box.offsetHeight += 60;
  const grew = measure();
  transcript.offsetHeight -= 40;
  const notice = measure();
  const second = grew(first);
  expect(second.between).toBe(0);
  expect(second.composerHeight).toBe(260);
  const third = notice(second);
  expect(third.between).toBe(40);
  expect(measure()(third)).toBe(third);
});

test('a burst of layout events during rotation reads the final geometry once, outside the commit', () => {
  const queue = new Map<number, (time: number) => void>();
  let height = 0;
  const reads: number[] = [];
  const measurements = columnMeasurements(() => reads.push(height), {
    requestAnimationFrame(callback) {
      const id = queue.size;
      queue.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      if (id != null) queue.delete(id);
    },
  });
  for (let i = 1; i <= 100; i++) {
    height = i;
    measurements.measure();
  }
  expect(reads.length).toBe(0);
  expect(queue.size).toBe(1);
  queue.get(0)!(0);
  queue.clear();
  expect(reads[0]).toBe(100);
  measurements.measure();
  expect(queue.size).toBe(1);
  measurements.cancel();
  expect(queue.size).toBe(0);
});
