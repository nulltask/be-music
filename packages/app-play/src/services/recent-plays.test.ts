import type { LibraryChart } from '@be-music/player-scene-model';
import { canStartChart } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import {
  parseRecentPlays,
  RECENT_PLAYS_LIMIT,
  recentPlayOf,
  recentPlayRow,
  serializeRecentPlay,
  withRecentPlay,
  type RecentPlay,
} from './recent-plays.ts';

const play = (id: string, playedAt = 1): RecentPlay => ({ id, playedAt, title: id });

describe('recent plays', () => {
  test('puts a play first, once, keeps the newest ones and names those let go', () => {
    expect(withRecentPlay([play('a'), play('b')], play('b', 2)).plays.map(({ id }) => id)).toEqual(['b', 'a']);
    const many = Array.from({ length: RECENT_PLAYS_LIMIT }, (_, index) => play(`c${index}`));
    const { plays, dropped } = withRecentPlay(many, play('new'));
    expect(plays).toHaveLength(RECENT_PLAYS_LIMIT);
    expect(plays[0]?.id).toBe('new');
    expect(dropped).toEqual([`c${RECENT_PLAYS_LIMIT - 1}`]);
  });

  test('reads stored plays back newest first, once per chart, leaving out anything malformed', () => {
    const stored = [
      serializeRecentPlay({ ...play('a', 1), artist: 'X', playLevel: '★3', variant: '7' }),
      serializeRecentPlay(play('b', 3)),
      serializeRecentPlay(play('a', 2)),
      { ...serializeRecentPlay(play('old', 9)), version: 99 },
      { version: 0, id: 'c', playedAt: 'soon', title: 'c' },
      null,
    ];
    expect(parseRecentPlays(stored)).toEqual([play('b', 3), play('a', 2)]);
    expect(parseRecentPlays([stored[0]])).toEqual([{ ...play('a', 1), artist: 'X', playLevel: '★3', variant: '7' }]);
  });

  test("keeps what a chart's row showed, and lists it again as a row that does not start a play", () => {
    const chart = {
      id: 'x',
      title: 'Song',
      subtitle: '',
      artist: 'Someone',
      playLevel: 12,
      directoryLabel: 'Pack',
      chartPath: 'Pack/x.bms',
    } as LibraryChart;
    const kept = recentPlayOf('registry:x', chart, 42);
    expect(kept).toMatchObject({ id: 'registry:x', playedAt: 42, title: 'Song', artist: 'Someone', playLevel: 12 });
    expect(kept).not.toHaveProperty('subtitle');
    const row = recentPlayRow({ ...kept, variant: '14' });
    expect(row).toMatchObject({ id: 'registry:x', title: 'Song', artist: 'Someone', directoryLabel: 'Pack' });
    expect(row.availability).toBe('unavailable');
    expect(canStartChart(row)).toBe(false);
  });
});
