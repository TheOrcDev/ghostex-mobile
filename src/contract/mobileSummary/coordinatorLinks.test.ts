import { normalizeMobileSummary } from './parseSummary';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(expected: unknown): void };

test('Changing the links flag on cached sessions hides coordinator work and preserves workers', () => {
  const shared = {
    provider: 'zmx',
    projectId: 'P1',
    links: { items: [{ key: 'pr:a/b#3', kind: 'pullRequest', label: '#3' }] },
    work: { branch: 'release', pullRequest: { number: 3 }, offerCleanup: true },
  };
  const sessions = [
    { ...shared, sessionId: 'C', coordinatorRole: 'coordinator' },
    { ...shared, sessionId: 'W', coordinatorSessionId: 'C' },
    { ...shared, sessionId: 'S' },
  ];
  for (const showCoordinatorLinks of [undefined, true, false]) {
    const rows = normalizeMobileSummary({ sessions, showCoordinatorLinks })!.sessions;
    expect(rows[0].links?.items[0].label).toBe(showCoordinatorLinks ? '#3' : undefined);
    expect(rows[0].work?.pullRequestNumber).toBe(showCoordinatorLinks ? 3 : undefined);
    expect(rows[0].gitBranch || rows[0].work?.branch).toBe('release');
    for (const row of rows.slice(1)) {
      expect(row.links?.items[0].label).toBe('#3');
      expect(row.work?.pullRequestNumber).toBe(3);
    }
  }
});
