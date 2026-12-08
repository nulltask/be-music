import { describe, expect, test } from 'vite-plus/test';
import {
  formatPlayTime,
  parseScoreboardSummary,
  scoreboardSummaryItems,
  scoreboardSummaryState,
} from './scoreboard-summary.ts';

const SUMMARY = {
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
      ['Course runs', '3'],
      ['Play time', '2h 5m'],
      ['Last played', 'Dec 7, 2026'],
    ]);
    expect(new Set(items.map((item) => item.href))).toEqual(
      new Set(['https://scoreboard.be-music.app/players/dj_sam']),
    );
    const ja = scoreboardSummaryItems({ ...SUMMARY, lastPlayedAt: null }, 'ja', ORIGIN, 'UTC');
    expect(ja.map((item) => item.label)).toEqual([
      'プレイ回数',
      '今週のプレイ',
      'プレイした譜面',
      'コースのプレイ',
      'プレイ時間',
    ]);
  });

  test('formats play time in hours and minutes', () => {
    expect(formatPlayTime(59_999, 'en')).toBe('0m');
    expect(formatPlayTime(61 * 60_000, 'en')).toBe('1h 1m');
    expect(formatPlayTime(61 * 60_000, 'ja')).toBe('1時間1分');
  });
});
