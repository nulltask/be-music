import { describe, expect, it } from 'vite-plus/test';
import { resolveChart, type ResolveChartOptions } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { computeBeatorajaShownBPMGraph } from './bpm-graph.ts';
import {
  computeBeatorajaChartNoteDistribution as computeResolvedNoteDistribution,
  NOTE_DISTRIBUTION_CATEGORIES,
  trackBeatorajaJudgeStates,
} from './note-distribution.ts';

function makeChart(
  events: ReadonlyArray<{ measure?: number; channel: string; value?: string; pos?: [number, number] }>,
  bpm = 120,
  resources?: { bpm?: Record<string, number>; stop?: Record<string, number> },
  lnObjs?: string[],
): BeMusicJSON {
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = bpm;
  chart.metadata.title = 'test';
  chart.events = events.map((e) => ({
    measure: e.measure ?? 0,
    channel: e.channel,
    position: e.pos ?? [0, 1],
    value: e.value ?? '01',
  }));
  chart.bms.lnObjs = lnObjs ?? [];
  chart.resources.bpm = resources?.bpm ?? {};
  chart.resources.stop = resources?.stop ?? {};
  return chart;
}

const computeBeatorajaChartNoteDistribution = (chart: BeMusicJSON, options?: ResolveChartOptions) =>
  computeResolvedNoteDistribution(resolveChart(chart, options));

describe('computeBeatorajaChartNoteDistribution', () => {
  it('buckets every playable note into 1-second windows by category', () => {
    // 120 BPM = 0.5 sec/beat. Position `[N, D]` is `(N/D) * 4 beats` into its measure.
    // Notes at beat 0 / 2 / 4 (= ms 0 / 1000 / 2000) → buckets 0 / 1 / 2.
    const chart = makeChart([
      { channel: '11', pos: [0, 1] }, // beat 0
      { channel: '12', pos: [0, 1] }, // beat 0
      { channel: '11', pos: [2, 4] }, // beat 2
      { channel: '11', pos: [0, 1], measure: 1 }, // beat 4 (start of measure 1)
    ]);
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.buckets[0]?.[NOTE_DISTRIBUTION_CATEGORIES.KEY_NORMAL]).toBe(2);
    expect(out.buckets[1]?.[NOTE_DISTRIBUTION_CATEGORIES.KEY_NORMAL]).toBe(1);
    expect(out.buckets[2]?.[NOTE_DISTRIBUTION_CATEGORIES.KEY_NORMAL]).toBe(1);
  });

  it('classifies scratch (lane 6) separately from key lanes', () => {
    const chart = makeChart([
      { channel: '11', pos: [0, 1] }, // 1P key 1 → KEY_NORMAL
      { channel: '16', pos: [0, 1] }, // 1P scratch → SCRATCH_NORMAL
      { channel: '21', pos: [0, 1] }, // 2P key 1 → KEY_NORMAL
      { channel: '26', pos: [0, 1] }, // 2P scratch → SCRATCH_NORMAL
    ]);
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.buckets[0]?.[NOTE_DISTRIBUTION_CATEGORIES.KEY_NORMAL]).toBe(2);
    expect(out.buckets[0]?.[NOTE_DISTRIBUTION_CATEGORIES.SCRATCH_NORMAL]).toBe(2);
  });

  it('classifies mine notes (D / E channels) into the mine category', () => {
    const chart = makeChart([
      { channel: 'D1', pos: [0, 1] }, // 1P mine key 1
      { channel: 'E5', pos: [0, 1] }, // 2P mine key 5
    ]);
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.buckets[0]?.[NOTE_DISTRIBUTION_CATEGORIES.MINE]).toBe(2);
  });

  it('caps maxCount at 100 even when a single bucket has 200+ notes', () => {
    const events = Array.from({ length: 200 }, (_, i) => ({
      channel: '11',
      pos: [i, 200] as [number, number],
    }));
    const chart = makeChart(events);
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.maxCount).toBeLessThanOrEqual(100);
    expect(out.maxCount).toBeGreaterThanOrEqual(20);
  });

  it('floors maxCount at 20 for sparse charts', () => {
    const chart = makeChart([{ channel: '11', pos: [0, 1] }]);
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.maxCount).toBe(20);
  });

  it('emits BPM segments with the initial entry at timeMs=0', () => {
    // BPM change at beat 4 (= start of measure 1, pos [0, 1]). At 120 BPM that's 2000ms.
    const chart = makeChart(
      [
        { channel: '11', pos: [0, 1] },
        { channel: '08', value: 'XX', pos: [0, 1], measure: 1 },
      ],
      120,
      { bpm: { XX: 180 } },
    );
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.bpmSegments[0]).toEqual({ timeMs: 0, bpm: 120 });
    expect(out.bpmSegments[1]?.bpm).toBe(180);
    expect(out.bpmSegments[1]?.timeMs).toBeCloseTo(2000, 0);
  });

  it.each([
    { name: 'half-length', length: 0.5, changeMs: 500, noteMs: 750 },
    { name: '6/4', length: 1.5, changeMs: 1500, noteMs: 2250 },
  ])('times the events inside a $name measure by its length', ({ length, changeMs, noteMs }) => {
    // At 120 BPM, then 240 from the middle of measure 0; the note opens measure 1.
    const chart = makeChart(
      [
        { channel: '08', value: 'XX', pos: [1, 2] },
        { channel: '11', measure: 1 },
      ],
      120,
      { bpm: { XX: 240 } },
    );
    chart.measures = [{ index: 0, length }];
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.bpmSegments).toEqual([
      { timeMs: 0, bpm: 120 },
      { timeMs: changeMs, bpm: 240 },
    ]);
    expect(out.totalMs).toBe(noteMs);
    const { timing } = resolveChart(chart);
    expect(chart.events.map((event) => timing.eventToSeconds(event) * 1000)).toEqual([changeMs, noteMs]);
  });

  it('picks mainBPM as the BPM with the highest note count', () => {
    // 1 note at 120 BPM, BPM change at beat 2, then 5 notes at 180.
    const chart = makeChart(
      [
        { channel: '11', pos: [0, 1] }, // beat 0 at 120 BPM
        { channel: '08', value: 'XX', pos: [2, 4] }, // BPM change at beat 2
        { channel: '11', pos: [3, 4] }, // 5 notes at 180 BPM, beat 3+
        { channel: '11', pos: [0, 1], measure: 1 }, // beat 4
        { channel: '11', pos: [1, 4], measure: 1 }, // beat 5
        { channel: '11', pos: [2, 4], measure: 1 }, // beat 6
        { channel: '11', pos: [3, 4], measure: 1 }, // beat 7
      ],
      120,
      { bpm: { XX: 180 } },
    );
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.mainBPM).toBe(180);
  });

  it("counts only the judged notes toward mainBPM, as beatoraja's TimeLine.getTotalNotes does", () => {
    // At 120: two taps and a long note's head. At 180: the long note's end (not judged under LN) and three mines.
    const chart = makeChart(
      [
        { channel: '11', pos: [0, 1] },
        { channel: '12', pos: [0, 1] },
        { channel: '51', pos: [1, 2] },
        { channel: '08', value: 'XX', measure: 1 },
        { channel: '51', pos: [1, 2], measure: 1 },
        { channel: 'D4', pos: [1, 4], measure: 1 },
        { channel: 'D2', pos: [1, 4], measure: 1 },
        { channel: 'D3', pos: [1, 4], measure: 1 },
      ],
      120,
      { bpm: { XX: 180 } },
    );
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.mainBPM).toBe(120);
    // The distribution still shows the mines.
    expect(out.buckets.reduce((sum, bucket) => sum + bucket[NOTE_DISTRIBUTION_CATEGORIES.MINE]!, 0)).toBe(3);
  });

  it('reads a negative BPM by its size, and drops a STOP without a length', () => {
    const chart = makeChart(
      [
        { channel: '11' },
        { channel: '08', value: 'XX', measure: 1 },
        { channel: '09', value: 'YY', measure: 1, pos: [1, 2] },
        { channel: '11', measure: 2 },
      ],
      120,
      { bpm: { XX: -240 } },
    );
    expect(computeBeatorajaChartNoteDistribution(chart).bpmSegments).toEqual([
      { timeMs: 0, bpm: 120 },
      { timeMs: 2000, bpm: 240 },
    ]);
  });

  it("starts at beatoraja's 130 where the header has no BPM above 0", () => {
    for (const bpm of [0, -120])
      expect(computeBeatorajaChartNoteDistribution(makeChart([{ channel: '11' }], bpm)).bpmSegments).toEqual([
        { timeMs: 0, bpm: 130 },
      ]);
  });

  it('emits stop pairs as `(stopStart, 0)` and `(stopEnd, prevBPM)` segments', () => {
    // STOP at beat 4 (start of measure 1) with `XX = 192` units (= 1 standard measure =
    // 4 beats). At 120 BPM: pre-stop time = 4*500 = 2000ms; stop duration = 4*500 = 2000ms;
    // restore at 4000ms.
    const chart = makeChart(
      [
        { channel: '09', value: 'XX', pos: [0, 1], measure: 1 },
        { channel: '11', pos: [0, 1], measure: 2 },
      ],
      120,
      { stop: { XX: 192 } },
    );
    const out = computeBeatorajaChartNoteDistribution(chart);
    const stopStart = out.bpmSegments.find((s) => s.bpm === 0);
    expect(stopStart).toBeDefined();
    expect(stopStart?.timeMs).toBeCloseTo(2000, 0);
    const restored = out.bpmSegments[out.bpmSegments.indexOf(stopStart!) + 1];
    expect(restored?.bpm).toBe(120);
    expect(restored?.timeMs).toBeCloseTo(4000, 0);
  });

  it('counts the seconds a long note spans, its end apart from its body, and `#LNOBJ` ends as ends', () => {
    // At 120 BPM a measure is 2 s: a long note over measures 0-1 (3 s), and an `#LNOBJ` pair in measure 2.
    const chart = makeChart(
      [
        { channel: '51', pos: [0, 1] },
        { channel: '51', pos: [1, 2], measure: 1 },
        { channel: '12', pos: [0, 1], measure: 2 },
        { channel: '12', pos: [1, 2], measure: 2, value: 'ZZ' },
      ],
      120,
      undefined,
      ['ZZ'],
    );
    const { buckets, judgedNotes } = computeBeatorajaChartNoteDistribution(chart);
    const { KEY_LN_BODY, KEY_LN_END } = NOTE_DISTRIBUTION_CATEGORIES;
    expect(buckets.map((bucket) => bucket[KEY_LN_BODY])).toEqual([1, 1, 1, 0, 1, 0, 0]);
    expect(buckets.map((bucket) => bucket[KEY_LN_END])).toEqual([0, 0, 0, 1, 0, 1, 0]);
    // Under LN the head's judgment is the long note's only one.
    expect(judgedNotes).toEqual([
      { channel: '11', startMs: 0, endMs: 3000 },
      { channel: '12', startMs: 4000, endMs: 5000 },
    ]);
  });

  it("lists a CN's end as a note of its own, and no mine", () => {
    const chart = makeChart([
      { channel: '51', pos: [0, 1] },
      { channel: '51', pos: [1, 2] },
      { channel: 'D2', pos: [0, 1] },
    ]);
    chart.metadata.lnMode = 2;
    const { buckets, judgedNotes } = computeBeatorajaChartNoteDistribution(chart);
    expect(judgedNotes).toEqual([
      { channel: '11', startMs: 0, endMs: 0, head: true },
      { channel: '11', startMs: 1000, endMs: 1000 },
    ]);
    expect(buckets.map((bucket) => bucket[NOTE_DISTRIBUTION_CATEGORIES.KEY_LN_END])).toEqual([0, 0, 0]);
  });

  it('tells a 9-key chart, which has no scratch', () => {
    const chart = makeChart([{ channel: '11' }, { channel: '16' }]);
    for (const options of [{ chartPath: 'chart.pms' }, { playVariant: '9' }] as const) {
      const { popn, buckets } = computeBeatorajaChartNoteDistribution(chart, options);
      expect(popn).toBe(true);
      expect(buckets[0]?.[NOTE_DISTRIBUTION_CATEGORIES.KEY_NORMAL]).toBe(2);
    }
    expect(computeBeatorajaChartNoteDistribution(chart).popn).toBe(false);
  });

  it('ends the graphs with the last sound or image, not with the last tempo change', () => {
    // At 120 BPM a measure is 2 s.
    const chart = makeChart(
      [{ channel: '11' }, { channel: '01', measure: 2, pos: [1, 4] }, { channel: '08', value: 'XX', measure: 4 }],
      120,
      { bpm: { XX: 240 } },
    );
    const distribution = computeBeatorajaChartNoteDistribution(chart);
    expect(distribution.totalMs).toBe(4500);
    // The note graph has one second more than the chart (`SongInformation`), the judge graphs do not.
    expect(distribution.buckets).toHaveLength(6);
    expect(trackBeatorajaJudgeStates(distribution).graph(1)?.buckets).toHaveLength(5);
    expect(computeBeatorajaShownBPMGraph(chart)).toMatchObject({
      segments: [
        { timeMs: 0, bpm: 120 },
        { timeMs: 8000, bpm: 240 },
      ],
      totalMs: distribution.totalMs + 1000,
    });
  });

  it('leaves the note graph of a chart too long to analyse empty', () => {
    const chart = makeChart([{ channel: '11', pos: [1, 2] }], 120, undefined);
    chart.metadata.bpm = 0.005;
    expect(computeBeatorajaChartNoteDistribution(chart).buckets).toEqual([]);
  });

  it('lists the BPM changes and STOPs without the scroll the BPM graph plots', () => {
    const chart = makeChart(
      [
        { channel: 'SC', value: '01', pos: [1, 4] },
        { channel: '09', value: 'XX', pos: [2, 4] },
        { channel: '01', pos: [3, 4] },
        { channel: 'SC', value: '02', measure: 1 },
        { channel: '08', value: 'XX', measure: 2 },
        { channel: '11', measure: 3 },
      ],
      120,
      { bpm: { XX: 60 }, stop: { XX: 48 } },
    );
    chart.resources.scroll = { '01': 0.5, '02': 2 };
    const { bpmSegments, mainBPM } = computeBeatorajaChartNoteDistribution(chart);
    const graph = computeBeatorajaShownBPMGraph(chart);
    expect(graph?.segments).toEqual([
      { timeMs: 0, bpm: 120 },
      { timeMs: 500, bpm: 60 },
      { timeMs: 1000, bpm: 0 },
      // The STOP is half a second; the sound a beat after it is the next thing.
      { timeMs: 2000, bpm: 60 },
      { timeMs: 2500, bpm: 240 },
      { timeMs: 4500, bpm: 120 },
    ]);
    expect(bpmSegments.map(({ bpm }) => bpm)).toEqual([120, 0, 120, 60]);
    expect(mainBPM).toBe(60);
    expect(graph).toMatchObject({ mainBPM: 60, minBPM: 60, maxBPM: 240 });
  });

  it('returns sane defaults for an empty chart', () => {
    const chart = makeChart([]);
    const out = computeBeatorajaChartNoteDistribution(chart);
    expect(out.buckets).toEqual([]);
    expect(out.maxCount).toBe(20);
    expect(out.totalMs).toBe(0);
  });
});

describe('FREE ZONE', () => {
  // 120 BPM: a key at 2 s and 2.5 s, a scratch at 3 s.
  const PLAYED = [
    { channel: '11', measure: 1 },
    { channel: '11', measure: 1, pos: [1, 4] as [number, number] },
    { channel: '16', measure: 1, pos: [2, 4] as [number, number] },
  ];
  const FREE_ZONES = [
    { channel: '17', measure: 1 },
    { channel: '17', measure: 1, pos: [2, 4] as [number, number] },
  ];

  it.each([1, 2, 3, 4] as const)('is in no graph and moves no main BPM under #LNMODE %i', (lnMode) => {
    const chartOf = (events: typeof PLAYED) => {
      const chart = makeChart([...events, { channel: '11', measure: 3 }]);
      chart.metadata.lnMode = lnMode;
      return computeBeatorajaChartNoteDistribution(chart);
    };
    const { judgedNotes, buckets, mainBPM } = chartOf([...PLAYED, ...FREE_ZONES]);
    const without = chartOf(PLAYED);
    expect({ judgedNotes, buckets, mainBPM }).toEqual({
      judgedNotes: without.judgedNotes,
      buckets: without.buckets,
      mainBPM: without.mainBPM,
    });
  });

  it('leaves no note waiting in the judge graphs once every note is judged', () => {
    const states = trackBeatorajaJudgeStates(
      computeBeatorajaChartNoteDistribution(makeChart([...PLAYED, ...FREE_ZONES])),
    );
    states.follow([
      { seconds: 2, judge: 'PERFECT', deltaMs: 0, channel: '11' },
      { seconds: 2.5, judge: 'PERFECT', deltaMs: 0, channel: '11' },
      { seconds: 3, judge: 'PERFECT', deltaMs: 0, channel: '16' },
    ]);
    expect(states.graph(1)!.buckets.map((bucket) => bucket[0])).toEqual([0, 0, 0, 0]);
  });

  it.each([1, 2] as const)('is one judged note of the scratch at its end when judged, under #LNMODE %i', (lnMode) => {
    const chart = makeChart([
      { channel: 'SG', measure: 1 },
      { channel: '16', measure: 1 },
      { channel: '16', measure: 1, pos: [1, 4] },
      { channel: 'SG', measure: 2 },
      { channel: '11', measure: 3 },
    ]);
    chart.metadata.lnMode = lnMode;
    const { judgedNotes, buckets } = computeBeatorajaChartNoteDistribution(chart);
    expect(judgedNotes).toEqual([
      { channel: '16', startMs: 4000, endMs: 4000 },
      { channel: '11', startMs: 6000, endMs: 6000 },
    ]);
    // The note graph has beatoraja's reading of the chart: no zone, and the taps inside it.
    expect(buckets.map((bucket) => bucket.reduce((sum, count) => sum + count, 0))).toEqual([0, 0, 2, 0, 0, 0, 1, 0]);
  });
});

describe('trackBeatorajaJudgeStates', () => {
  it("starts with every judged note of the chart unjudged, in the note graph's seconds and height", () => {
    const distribution = computeBeatorajaChartNoteDistribution(
      makeChart([{ channel: '11' }, { channel: '12' }, { channel: 'D1' }, { channel: '11', measure: 1 }]),
    );
    const graph = trackBeatorajaJudgeStates(distribution).graph(1);
    expect(graph?.buckets.map((bucket) => bucket[0])).toEqual([2, 0, 1]);
    expect(graph?.buckets.flat().reduce((sum, count) => sum + count, 0)).toBe(3);
    expect(graph?.totalMs).toBe(distribution.totalMs);
    expect(graph?.popn).toBe(false);
  });
});
