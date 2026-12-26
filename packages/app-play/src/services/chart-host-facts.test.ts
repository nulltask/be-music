import { EMPTY_PLAYER_TOTALS } from '@be-music/player-engine/records';
import type { ChartRanking, LibraryChart } from '@be-music/player-scene-model';
import { expect, test, vi } from 'vite-plus/test';
import { resolveChartHostFacts } from './chart-host-facts.ts';

const chart = { id: 'a' } as LibraryChart;
const app = { version: 'Be-Music Play 1.2.3', rankingName: 'Be-Music Scoreboard' };

test('looks up what the app keeps of a chart, and the player alone on another bar', () => {
  const records = {
    separateLampRecords: vi.fn(() => ({ extra: { lamp: 'EASY' } }) as const),
    peekChartHashes: vi.fn(() => ({ md5: 'm', sha256: 's' })),
    playerTotals: EMPTY_PLAYER_TOTALS,
  };
  const ranking = (asked: LibraryChart | undefined): ChartRanking => ({ state: asked ? 'waiting' : 'none' });
  const deps = { records, chartSummaries: { ranking }, version: '1.2.3' };
  expect(resolveChartHostFacts(chart, deps)).toEqual({
    app,
    playerTotals: EMPTY_PLAYER_TOTALS,
    ranking: { state: 'waiting' },
    separateLamps: { extra: { lamp: 'EASY' } },
    hashes: { md5: 'm', sha256: 's' },
  });
  records.separateLampRecords.mockClear();
  expect(resolveChartHostFacts(undefined, deps)).toEqual({
    app,
    playerTotals: EMPTY_PLAYER_TOTALS,
    ranking: { state: 'none' },
  });
  expect(records.separateLampRecords).not.toHaveBeenCalled();
});
