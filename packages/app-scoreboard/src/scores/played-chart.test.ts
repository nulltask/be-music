import { describe, expect, test } from 'vite-plus/test';
import { makeChart, makeReplay } from '../test-support/support.ts';
import { checkReplayChart, lowestVerification } from './played-chart.ts';

describe('checkReplayChart', () => {
  const chart = makeChart(['#00111:01010101']);

  test('raises a play whose chart is the one its play document describes from L4 to L5', () => {
    const replay = makeReplay(chart, { noteCount: 4, hits: 4 });
    expect(checkReplayChart(replay, chart.playDocument, 'L4')).toEqual({ ok: true, verification: 'L5' });
    // A branch outcome the server cannot derive stays where the fingerprints left it.
    expect(checkReplayChart(replay, chart.playDocument, 'L3')).toEqual({ ok: true, verification: 'L3' });
  });

  test('keeps the layer of a play it cannot compare', () => {
    // EXTRA NOTE builds another chart; an assist that leaves the notes alone is still compared.
    const rebuilt = makeReplay(chart, {
      noteCount: 4,
      hits: 4,
      play: { extraNotes: { depth: 1, scratch: false, changed: true } },
    });
    expect(checkReplayChart(rebuilt, chart.playDocument, 'L4')).toEqual({ ok: true, verification: 'L4' });
    const assisted = makeReplay(chart, { noteCount: 4, hits: 4, play: { autoScratch: { p1: true, p2: true } } });
    expect(checkReplayChart(assisted, chart.playDocument, 'L4')).toEqual({ ok: true, verification: 'L5' });
  });

  test('keeps the layer of a play that took another #CONDITIONAL branch, made up or not', () => {
    const replay = makeReplay(chart, { noteCount: 4, hits: 4 });
    replay.chart.conditionalBlocks = [{ timeUs: 0, defaultBranch: 0 }];
    expect(checkReplayChart(replay, chart.playDocument, 'L4')).toEqual({ ok: true, verification: 'L5' });
    replay.chart.conditionalBlocks[0]!.branch = 1;
    expect(checkReplayChart(replay, chart.playDocument, 'L4')).toEqual({ ok: true, verification: 'L4' });
  });

  test('rejects a replay whose notes are not the chart’s, naming what differs', () => {
    const replay = makeReplay(chart, { noteCount: 4, hits: 4 });
    replay.chart.notes[1]!.timeUs += 20_000;
    const result = checkReplayChart(replay, chart.playDocument, 'L4');
    expect(result).toMatchObject({ ok: false, reason: 'replay-chart-mismatch' });
    expect(result.ok ? '' : result.detail).toMatch(/^notes: /);
  });
});

describe('lowestVerification', () => {
  test('is the layer every stage passed', () => {
    expect(lowestVerification(['L5', 'L5'])).toBe('L5');
    expect(lowestVerification(['L5', 'L4', 'L5'])).toBe('L4');
    expect(lowestVerification(['L5', 'L4', 'L3'])).toBe('L3');
  });

  test('is L4 for a run without stage plays', () => {
    expect(lowestVerification([])).toBe('L4');
  });
});
