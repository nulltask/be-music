import type { ScoreboardChartsAPI } from '@be-music/registry-schema';
import { describe, expect, it, vi } from 'vite-plus/test';
import { agreedChartset, scoreboardChartSummaries, scoreboardChartsets } from './lookups.ts';

const fp = (n: number) => `bmfp0:${String(n).padStart(64, '0')}`;
const scoreboard = (methods: Partial<ScoreboardChartsAPI>): ScoreboardChartsAPI => ({
  chartFingerprints: async () => ({}),
  ...methods,
});

describe('agreedChartset', () => {
  const work = { id: '1', title: 'Work' };

  it('names the one chartset the filed charts agree on', () => {
    expect(agreedChartset({ [fp(1)]: work, [fp(2)]: work }, [fp(1), fp(2), fp(3)])).toEqual(work);
  });

  it('names none when the charts disagree or none is filed', () => {
    expect(agreedChartset({ [fp(1)]: work, [fp(2)]: { id: '2', title: 'Other' } }, [fp(1), fp(2)])).toBeUndefined();
    expect(agreedChartset({}, [fp(1)])).toBeUndefined();
  });
});

describe('Scoreboard lookups', () => {
  it('asks only for well-formed fingerprints', async () => {
    const chartSummaries = vi.fn(async () => ({ [fp(1)]: { players: 2, plays: 3, clears: 1 } }));
    const found = await scoreboardChartSummaries({ SCOREBOARD: scoreboard({ chartSummaries }) }, [fp(1), 'nope']);
    expect(chartSummaries).toHaveBeenCalledWith([fp(1)]);
    expect(found.get(fp(1))).toEqual({ players: 2, plays: 3, clears: 1 });
  });

  it('answers nothing without the binding, from an older Scoreboard, or when it fails', async () => {
    expect((await scoreboardChartSummaries({}, [fp(1)])).size).toBe(0);
    expect(await scoreboardChartsets({ SCOREBOARD: scoreboard({}) }, [fp(1)])).toEqual({});
    const failing = scoreboard({ chartsets: () => Promise.reject(new Error('down')) });
    expect(await scoreboardChartsets({ SCOREBOARD: failing }, [fp(1)])).toEqual({});
  });
});
