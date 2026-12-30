import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import type { AccountSummary } from '../../app-registry/src/summary.ts';
import {
  parseRegistrySummary,
  registrySummaryItems,
  registrySummaryState,
  registrySummaryTemplate,
} from './registry-summary.ts';

// What the Registry's `GET /v0/me/summary` answers. The Registry is deployed apart and shares no types with the
// Dashboard, so a field renamed there fails to compile here instead of leaving the card unavailable.
const SUMMARY: AccountSummary = {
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

  test('refuses a summary that does not count the Packages', () => {
    const { packages, ...published } = SUMMARY.published;
    expect(parseRegistrySummary({ ...SUMMARY, published: { ...published, compilations: packages } })).toBeUndefined();
  });
});

describe('registrySummaryItems', () => {
  test('links each figure to its page and shows a warning only when there is one', () => {
    const items = registrySummaryItems(SUMMARY, 'en', ORIGINS);
    expect(items.map((item) => [item.label, item.value, item.href])).toEqual([
      ['Drafts in progress', 2, 'https://registry.be-music.app/studio'],
      ['Drafts to fix', 1, 'https://registry.be-music.app/studio'],
      ['Releases', 3, 'https://registry.be-music.app/studio'],
      ['Packages', 1, 'https://registry.be-music.app/packages'],
      ['In your library', 4, 'https://play.be-music.app/'],
      ['Updated this week', 2, 'https://play.be-music.app/'],
    ]);
    expect(registrySummaryItems(SUMMARY, 'ja', ORIGINS)[0]!.label).toBe('編集中の下書き');
    expect(registrySummaryItems(SUMMARY, 'ja', ORIGINS)[3]!.label).toBe('パッケージ');
    expect(registrySummaryItems(SUMMARY, 'ja', ORIGINS).map((item) => item.label)).toContain('追加済み');
  });
});

test.each(['ja', 'en'] as const)('offers independent library and publishing actions in %s', (locale) => {
  const draw = (summary: typeof SUMMARY) =>
    renderHTML(registrySummaryTemplate({ kind: 'ready', summary }, locale, ORIGINS));
  const empty = {
    ...SUMMARY,
    subscriptions: { total: 0, updated: 0 },
    drafts: { inProgress: 0, needsAttention: 0 },
    published: { ...SUMMARY.published, releases: 0, packages: 0 },
  };
  const page = draw(empty);
  expect(page).not.toContain('<dl');
  expect(page).toContain('href="https://registry.be-music.app/tracks"');
  expect(page).toContain('href="https://registry.be-music.app/studio"');
  expect(draw({ ...empty, subscriptions: SUMMARY.subscriptions }).match(/<dl/g)).toHaveLength(1);
  expect(draw(SUMMARY)).not.toMatch(/\/courses|\/tables/);
  expect(draw(SUMMARY)).toContain('text-destructive');
});
