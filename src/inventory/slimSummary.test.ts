/** Run with `bun test src/inventory/slimSummary.test.ts`: the list the phone saved before an update still opens after it. */

import { isChosenIcon, NO_PROJECT_ICON } from '../contract/mobileSummary';
import { decodeCachedSummary, INVENTORY_CACHE_VERSION } from './slimSummary';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(value: unknown): void; toEqual(value: unknown): void };

const NOW = Date.parse('2026-12-25T12:00:00.000Z');

test('a list saved by an app version without the newer icon fields has them all when read', () => {
  // The icon as 14.2.0 saves it, and one from before icons had a glyph.
  const saved = JSON.stringify({
    v: INVENTORY_CACHE_VERSION,
    machineId: 'studio',
    savedAt: NOW - 60_000,
    summary: {
      sessions: [],
      projects: [
        {
          projectId: 'P1',
          icon: {
            imageDataUrl: '',
            discoveredIconDataUrl: '',
            discoveredIconRef: '890cfa19e597bb41',
            glyph: 'rocket',
            glyphColor: '#3aa675',
            isWorktree: false,
          },
        },
        { projectId: 'P2', icon: { imageDataUrl: '', discoveredIconDataUrl: '', isWorktree: true } },
      ],
    },
  });
  const projects = decodeCachedSummary(saved, NOW)?.summary.projects ?? [];
  expect(projects.length).toBe(2);
  expect(projects[0]?.icon).toEqual({
    ...NO_PROJECT_ICON,
    discoveredIconRef: '890cfa19e597bb41',
    glyph: 'rocket',
    glyphColor: '#3aa675',
  });
  expect(projects[1]?.icon).toEqual({ ...NO_PROJECT_ICON, isWorktree: true });
  expect(projects.map((project) => isChosenIcon(project.icon)).join()).toBe('true,false');
});
