import { describe, expect, test } from 'vite-plus/test';
import { parseRegistrySummary, registrySummaryItems, registrySummaryState } from './registry-summary.ts';

const SUMMARY = {
  accountId: 'sam',
  drafts: { inProgress: 2, needsAttention: 1 },
  failedJobs: 0,
  published: { releases: 3, packages: 1, courses: 0, tables: 1 },
  openReports: 0,
  subscriptions: { total: 4, updated: 2 },
};
const ORIGINS = { registry: 'https://registry.be-music.app/', play: 'https://play.be-music.app/' };

describe('registrySummaryState', () => {
  test("shows only the Dashboard account's summary", () => {
    expect(registrySummaryState(200, SUMMARY, 'sam')).toEqual({ kind: 'ready', summary: SUMMARY });
    expect(registrySummaryState(200, SUMMARY, 'other')).toEqual({ kind: 'signed-out' });
    expect(registrySummaryState(401, null, 'sam')).toEqual({ kind: 'signed-out' });
    expect(registrySummaryState(503, null, 'sam')).toEqual({ kind: 'unavailable' });
    expect(registrySummaryState(200, { ...SUMMARY, failedJobs: -1 }, 'sam')).toEqual({ kind: 'unavailable' });
    expect(parseRegistrySummary({ accountId: 'sam' })).toBeUndefined();
  });

  test('reads a Registry that still counts Packages as Compilations', () => {
    const { packages, ...published } = SUMMARY.published;
    expect(parseRegistrySummary({ ...SUMMARY, published: { ...published, compilations: packages } })).toEqual(SUMMARY);
  });
});

describe('registrySummaryItems', () => {
  test('links each figure to its page and shows a warning only when there is one', () => {
    const items = registrySummaryItems(SUMMARY, 'en', ORIGINS);
    expect(items.map((item) => [item.label, item.value, item.href])).toEqual([
      ['Drafts in progress', 2, 'https://registry.be-music.app/'],
      ['Drafts to fix', 1, 'https://registry.be-music.app/'],
      ['Releases', 3, 'https://registry.be-music.app/'],
      ['Packages', 1, 'https://registry.be-music.app/packages'],
      ['Courses', 0, 'https://registry.be-music.app/courses'],
      ['Difficulty tables', 1, 'https://registry.be-music.app/tables'],
      ['In your library', 4, 'https://play.be-music.app/'],
      ['Updated this week', 2, 'https://play.be-music.app/'],
    ]);
    expect(registrySummaryItems(SUMMARY, 'ja', ORIGINS)[0]!.label).toBe('編集中の下書き');
    expect(registrySummaryItems(SUMMARY, 'ja', ORIGINS)[3]!.label).toBe('パッケージ');
    expect(registrySummaryItems(SUMMARY, 'ja', ORIGINS).map((item) => item.label)).toContain('ライブラリに追加済み');
  });
});
