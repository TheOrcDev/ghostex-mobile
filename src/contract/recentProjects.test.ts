declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toEqual(expected: unknown): void };

import { sessionsListCommand } from '../commands/ghostexCli';
import { parseMobileSummary, parseRecentProjects } from './mobileSummary/parseSummary';

test('Only a shortened history needs a second read', () => {
  expect(sessionsListCommand().includes('--recent-preview')).toEqual(true);
  const recentProjects = Array.from({ length: 1115 }, (_, i) => ({ projectId: 'P' + i, path: '/Volumes/Offline/' + i }));
  const parse = (fields: object) => parseMobileSummary(JSON.stringify({ sessions: [], ...fields }));
  const preview = parse({ recentProjects: recentProjects.slice(0, 30), moreRecentProjects: true });
  expect(preview?.moreRecentProjects).toEqual(true);
  expect(preview?.recentProjects.length).toEqual(30);
  const history = parseRecentProjects(recentProjects);
  expect(history[1114]?.path).toEqual('/Volumes/Offline/1114');
  const legacy = parse({ recentProjects });
  expect(legacy?.moreRecentProjects === true).toEqual(false);
  expect(legacy?.recentProjects[1114]?.path).toEqual('/Volumes/Offline/1114');
});
