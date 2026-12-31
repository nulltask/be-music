import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import type { Answer, playerSummaryResponse } from '../../app-scoreboard/src/api/schemas.ts';
import {
  formatPlayTime,
  parseScoreboardSummary,
  scoreboardSummaryItems,
  scoreboardSummaryState,
  scoreboardSummaryTemplate,
} from './scoreboard-summary.ts';

// The schema `GET /api/v0/me/summary` answers by. The Scoreboard is deployed apart and shares no types with the
// Dashboard, so a field renamed there fails to compile here instead of leaving the card unavailable.
const SUMMARY: Answer<typeof playerSummaryResponse> = {
  accountId: 'sam',
  handle: 'dj_sam',
  plays: 1234,
  charts: 56,
  playsThisWeek: 7,
  playTimeMs: (2 * 60 + 5) * 60_000 + 59_000,
  courseRuns: 3,
  lastPlayedAt: Date.UTC(2026, 11, 7, 12),
};
const ORIGIN = 'https://scoreboard.be-music.app/';

describe('scoreboardSummaryState', () => {
  test("shows only the Dashboard account's summary", () => {
    expect(scoreboardSummaryState(200, SUMMARY, 'sam')).toEqual({ kind: 'ready', summary: SUMMARY });
    expect(scoreboardSummaryState(200, SUMMARY, 'other')).toEqual({ kind: 'signed-out' });
    expect(scoreboardSummaryState(401, null, 'sam')).toEqual({ kind: 'signed-out' });
    expect(scoreboardSummaryState(404, null, 'sam')).toEqual({ kind: 'unavailable' });
    expect(scoreboardSummaryState(200, { ...SUMMARY, plays: -1 }, 'sam')).toEqual({ kind: 'unavailable' });
  });

  test('takes a player who has not played yet', () => {
    expect(parseScoreboardSummary({ ...SUMMARY, lastPlayedAt: null })?.lastPlayedAt).toBeNull();
    expect(parseScoreboardSummary({ ...SUMMARY, lastPlayedAt: 'yesterday' })).toBeUndefined();
    expect(parseScoreboardSummary({ ...SUMMARY, handle: undefined })).toBeUndefined();
    expect(parseScoreboardSummary(null)).toBeUndefined();
  });
});

describe('scoreboardSummaryItems', () => {
  test("links each figure to the player's page", () => {
    const items = scoreboardSummaryItems(SUMMARY, 'en', ORIGIN, 'UTC');
    expect(items.map((item) => [item.label, item.value])).toEqual([
      ['Plays', '1,234'],
      ['Plays this week', '7'],
      ['Charts played', '56'],
      ['Play time', '2h 5m'],
      ['Last played', 'Dec 7, 2026'],
    ]);
    expect(new Set(items.map((item) => item.href))).toEqual(
      new Set(['https://scoreboard.be-music.app/players/dj_sam']),
    );
    const ja = scoreboardSummaryItems({ ...SUMMARY, lastPlayedAt: null }, 'ja', ORIGIN, 'UTC');
    expect(ja.map((item) => item.label)).toEqual(['プレイ回数', '今週のプレイ', 'プレイした譜面', 'プレイ時間']);
  });

  test('formats play time in hours and minutes', () => {
    expect(formatPlayTime(59_999, 'en')).toBe('0m');
    expect(formatPlayTime(61 * 60_000, 'en')).toBe('1h 1m');
    expect(formatPlayTime(61 * 60_000, 'ja')).toBe('1時間1分');
  });
});

test.each(['ja', 'en'] as const)('distinguishes a first play from missing records in %s', (locale) => {
  const draw = (state: Parameters<typeof scoreboardSummaryTemplate>[0]) =>
    renderHTML(scoreboardSummaryTemplate(state, locale, ORIGIN, 'https://play.example/'));
  const empty = draw({ kind: 'ready', summary: { ...SUMMARY, plays: 0, lastPlayedAt: null } });
  expect(empty).toContain('href="https://play.example/"');
  expect(empty).not.toContain('<dl');
  expect(draw({ kind: 'signed-out' })).toContain('/api/auth/sign-in');
  expect(draw({ kind: 'unavailable' })).not.toContain('https://play.example/');
  const active = draw({ kind: 'ready', summary: SUMMARY });
  expect(active).toContain('1,234');
  expect(active).not.toMatch(/Course runs|コースのプレイ/);
});
