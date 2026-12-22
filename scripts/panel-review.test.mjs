import { expect, test } from 'bun:test';
import {
  actionAllowed,
  parsePanelAction,
  panelReviewRequest,
  panelReviewKey,
  splitPanelReviews,
} from '../src/contract/extensionPanels.ts';

const message = { project: '~/dev/app', draft: '  Review #10\nPlease check the diff.', submit: true };
const review = parsePanelAction({ messageCoordinator: message });
const place = { granted: ['coordinators.message'], revision: 12 };

test('only a literal submit flag and a send grant can create a request', () => {
  for (const submit of [undefined, false, 'true', 1]) {
    const legacy = parsePanelAction({ messageCoordinator: { ...message, submit } });
    expect(panelReviewRequest(legacy, place, 'b')).toBeNull();
    expect(actionAllowed(legacy, place.granted)).toBe(false);
  }
  expect(actionAllowed(review, ['sessions.open'])).toBe(true);
  expect(actionAllowed(review, ['sessions.message'])).toBe(false);
  expect(panelReviewRequest(review, { ...place, granted: ['sessions.open'] }, 'b')).toBeNull();
  const send = panelReviewRequest(review, place, 'b', 'i');
  expect(send).toMatchObject({ messageCoordinator: message, baseRevision: 12, blockId: 'b', itemId: 'i' });
  expect(send.sendRequestId).not.toEqual(panelReviewRequest(review, place, 'b', 'i').sendRequestId);
});

test('neither a regular row tap nor a menu title can trigger a send', () => {
  const open = { title: 'Open', action: { kind: 'openProject', project: 'app' } };
  const row = { id: 'one', action: review, menu: [open, { title: 'Open', action: review }] };
  const { base, reviews } = splitPanelReviews(row);
  expect(reviews).toEqual([review, review]);
  expect(base.action).toBeUndefined();
  expect(base.menu).toEqual([open]);
  expect(splitPanelReviews(base).reviews).toEqual([]);
  expect(row.action).toBe(review);
});

test('the same review shares one receipt until the row, message or revision changes', () => {
  const panel = { ...place, machineId: 'm', extensionId: 'reviews' };
  const key = panelReviewKey(panel, 'b', 'row', review);
  expect(panelReviewKey({ ...panel }, 'b', 'row', { ...review })).toBe(key);
  expect(panelReviewKey(panel, 'b', 'another', review)).not.toBe(key);
  expect(panelReviewKey(panel, 'b', 'row', { ...review, draft: 'new' })).not.toBe(key);
  expect(panelReviewKey({ ...panel, revision: 13 }, 'b', 'row', review)).not.toBe(key);
});
