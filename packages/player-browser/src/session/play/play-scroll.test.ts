import { expect, test, vi } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { createReplayRecorder, parseReplay, serializeReplay } from '@be-music/player-engine/replay';
import { createEmptyScore } from '@be-music/player-engine/ruleset';
import type { LibraryChart } from '@be-music/player-scene-model';
import { computeBeatorajaBPMGraph, computeBeatorajaShownBPMGraph } from '../../chart/beatoraja/bpm-graph.ts';
import { PlaySession } from './play-session.ts';
import { prepareChart } from './play-chart.ts';

const entry: LibraryChart = {
  id: 'scroll',
  sourceId: 'scroll',
  sourceLabel: 'Scroll',
  sourceKind: 'directory',
  chartPath: 'scroll.bms',
  directoryLabel: '',
  fileLabel: 'scroll.bms',
  title: 'Scroll',
  totalNotes: 2,
  chart: parseChart(
    '#BPM 120\n#BPM01 240\n#STOP01 192\n#SCROLL01 -1\n#LNOBJ AA\n#00111:01\n#00108:01\n#00209:01\n#002SC:01\n#00312:01\n#00412:AA',
    'bms',
  ),
};
function prepare(options: ConstructorParameters<typeof PlaySession>[0]) {
  const play = new PlaySession(options);
  play.chart = entry;
  prepareChart(play, entry);
  return play;
}

test('scroll REMOVE shares the flattened coordinate map across notes, bar lines, BPM readout and replay', () => {
  const original = prepare({ judgeRuleset: 'beatoraja', scrollModifier: 'REMOVE' });
  expect(original.notes.map((note) => [note.beat, note.seconds, note.endBeat, note.endSeconds])).toEqual([
    [4, 2, undefined, undefined],
    [10, 5, 12, 6],
  ]);
  expect(original.timingResolver!.stopPoints).toEqual([]);
  expect(original.beatAtSeconds!(3.5)).toBe(7);
  expect(original.chartBPMRange).toEqual({ minBPM: 120, maxBPM: 120, mainBPM: 120 });
  expect(original.preparedChart!.resolvedChart).toBe(original.resolvedPlayChart);
  const replay = parseReplay(
    serializeReplay(
      createReplayRecorder({
        json: entry.chart,
        chart: original.preparedChart!,
        play: {
          mode: 'manual',
          autoScratch: { p1: false, p2: false },
          judgeRuleset: 'beatoraja',
          scroll: { modifier: 'REMOVE', changed: true },
        },
      }).finalize({ summary: { ...createEmptyScore(original.notes.length), fast: 0, slow: 0 } }),
    ),
  );
  for (const options of [{ replay }, { fixedArrangement: replay }]) {
    const restored = prepare({ judgeRuleset: 'beatoraja', scrollModifier: 'OFF', ...options });
    expect(restored.notes.map((note) => [note.beat, note.seconds, note.endBeat, note.endSeconds])).toEqual(
      original.notes.map((note) => [note.beat, note.seconds, note.endBeat, note.endSeconds]),
    );
    expect(restored.beatAtSeconds!(3.5)).toBe(7);
    expect(restored.chartBPMRange).toEqual(original.chartBPMRange);
    expect(restored.preparedChart!.scrollModifierChanged).toBe(true);
  }
  // Scroll REMOVE only changes how the chart is drawn, so LR2 rules take it too (#774).
  expect(prepare({ judgeRuleset: 'lr2', scrollModifier: 'REMOVE' }).preparedChart!.scrollModifierChanged).toBe(true);
});

test('scroll ADD restores the exact generated curve and parameters without rerolling for replay or previous layout', () => {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.25);
  try {
    const original = prepare({ judgeRuleset: 'beatoraja', scrollModifier: 'ADD', scrollSection: 4, scrollRate: 0.5 });
    const timeline = original.preparedChart!.scrollModifierTimeline!;
    expect(timeline).toEqual([
      { beat: 0, speed: 1 },
      { beat: 12, speed: 0.75 },
    ]);
    expect(original.timingResolver!.stopPoints.length).toBeGreaterThan(0);
    expect(original.notes.map((note) => [note.beat, note.seconds, note.endBeat, note.endSeconds])).toEqual([
      [4, 2, undefined, undefined],
      [12, 5, 16, 6],
    ]);
    const replay = parseReplay(
      serializeReplay(
        createReplayRecorder({
          json: entry.chart,
          chart: original.preparedChart!,
          play: {
            mode: 'manual',
            autoScratch: { p1: false, p2: false },
            judgeRuleset: 'beatoraja',
            scroll: {
              modifier: 'ADD',
              section: 4,
              rate: 0.5,
              timeline: timeline.map(({ beat, speed }) => ({
                timeUs: Math.round(original.timingResolver!.beatToSeconds(beat) * 1e6),
                speed,
              })),
            },
          },
        }).finalize({ summary: { ...createEmptyScore(original.notes.length), fast: 0, slow: 0 } }),
      ),
    );
    random.mockClear().mockReturnValue(0.99);
    for (const options of [{ replay }, { fixedArrangement: replay }]) {
      const restored = prepare({
        judgeRuleset: 'beatoraja',
        scrollModifier: 'OFF',
        scrollSection: 1,
        scrollRate: 0,
        ...options,
      });
      expect(restored.preparedChart).toMatchObject({
        modifiers: { scrollSection: 4, scrollRate: 0.5 },
        scrollModifierTimeline: timeline,
      });
      expect(restored.resolvedPlayChart!.scroll).toEqual(timeline);
      expect(restored.notes.map((note) => [note.beat, note.seconds, note.endBeat, note.endSeconds])).toEqual(
        original.notes.map((note) => [note.beat, note.seconds, note.endBeat, note.endSeconds]),
      );
    }
    expect(random).not.toHaveBeenCalled();
    expect(prepare({ judgeRuleset: 'lr2', scrollModifier: 'ADD' }).preparedChart!.modifiers.scrollModifier).toBe('ADD');
  } finally {
    random.mockRestore();
  }
});

test('the result says the scroll modifier the play ran with, a replay’s recorded one over the option', () => {
  const modifierOf = (options: ConstructorParameters<typeof PlaySession>[0]) =>
    prepare({ judgeRuleset: 'beatoraja', ...options }).getResultData()!.scrollModifier;
  expect(modifierOf({ scrollModifier: 'REMOVE' })).toBe('REMOVE');
  expect(modifierOf({ scrollModifier: 'REMOVE', practice: true })).toBe('REMOVE');
  expect(modifierOf({ scrollModifier: 'OFF' })).toBeUndefined();
  const replayOf = (scrollModifier: 'OFF' | 'REMOVE') =>
    parseReplay(
      serializeReplay(
        createReplayRecorder({
          json: entry.chart,
          chart: prepare({ judgeRuleset: 'beatoraja', scrollModifier }).preparedChart!,
          play: {
            mode: 'manual',
            autoScratch: { p1: false, p2: false },
            judgeRuleset: 'beatoraja',
            ...(scrollModifier === 'REMOVE' ? { scroll: { modifier: scrollModifier, changed: true } } : {}),
          },
        }).finalize({ summary: { ...createEmptyScore(2), fast: 0, slow: 0 } }),
      ),
    );
  expect(modifierOf({ scrollModifier: 'OFF', replay: replayOf('REMOVE') })).toBe('REMOVE');
  expect(modifierOf({ scrollModifier: 'REMOVE', replay: replayOf('OFF') })).toBeUndefined();
});

test('the result carries what the play needs to plot the same BPM graph as the play did', () => {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.25);
  try {
    for (const options of [
      { scrollModifier: 'OFF' },
      { scrollModifier: 'REMOVE' },
      { scrollModifier: 'ADD', scrollSection: 1, scrollRate: 0.5 },
      { scrollModifier: 'SOFTLANDING-2' },
    ] as const) {
      const play = prepare({ judgeRuleset: 'beatoraja', ...options });
      const played = computeBeatorajaBPMGraph(play.resolvedPlayChart!)!;
      const result = play.getResultData()!;
      const shown = computeBeatorajaShownBPMGraph(play.resolvedChart!, result)!;
      expect(shown.segments.map((segment) => segment.bpm)).toEqual(played.segments.map((segment) => segment.bpm));
      for (const [index, segment] of shown.segments.entries())
        expect(segment.timeMs).toBeCloseTo(played.segments[index]!.timeMs, 6);
      expect(shown).toMatchObject({ mainBPM: played.mainBPM, minBPM: played.minBPM, maxBPM: played.maxBPM });
      expect(shown.totalMs).toBeCloseTo(played.totalMs, 6);
      const drawsScroll = options.scrollModifier === 'ADD' || options.scrollModifier === 'SOFTLANDING-2';
      expect(result.scrollModifierTimeline !== undefined).toBe(drawsScroll);
      expect(shown.segments.length > 1).toBe(options.scrollModifier !== 'REMOVE');
    }
  } finally {
    random.mockRestore();
  }
});
