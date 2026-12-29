import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { createReplayRecorder, parseReplay, serializeReplay } from '@be-music/player-engine/replay';
import { createEmptyScore } from '@be-music/player-engine/ruleset';
import type { LibraryChart } from '@be-music/player-scene-model';
import { prepareChart } from '../../../session/play/play-chart.ts';
import { PlaySession } from '../../../session/play/play-session.ts';
import {
  mapBeatorajaScroll,
  resolveBeatorajaPlayedChart,
  resolveBeatorajaPlayScroll,
  resolveBeatorajaScrollPlacement,
} from './scroll-placement.ts';

const SCROLL_CHART = parseBMS(
  ['#BPM 120', '#WAV01 a.wav', '#SCROLL01 0.5', '#00111:01', '#001SC:01', '#00211:01'].join('\n'),
);

const NOT_PREPARED = { resolvedPlayChart: undefined };

describe('mapBeatorajaScroll', () => {
  it('builds a distance mapper from the chart #SCROLL', () => {
    const mapper = mapBeatorajaScroll(resolveChart(SCROLL_CHART));
    expect(mapper).toBeDefined();
    // Measure 1 (beats 4..8) scrolls at half speed.
    expect(mapper!.distanceBetween(0, 4)).toBeCloseTo(4, 9);
    expect(mapper!.distanceBetween(4, 8)).toBeCloseTo(2, 9);
  });

  it('is undefined for a chart without #SCROLL or #SPEED, so plain charts keep the beat-difference path', () => {
    expect(mapBeatorajaScroll(resolveChart(parseBMS(['#BPM 120', '#00111:01'].join('\n'))))).toBeUndefined();
  });

  it('is undefined when every #SCROLL / #SPEED point is 1, so the chart keeps LR2 drawing rules', () => {
    const chart = parseBMS(
      ['#BPM 120', '#WAV01 a.wav', '#SCROLL01 1', '#SPEED01 1', '#00111:01', '#001SC:01', '#001SP:01'].join('\n'),
    );
    expect(mapBeatorajaScroll(resolveChart(chart))).toBeUndefined();
  });
});

describe('resolveBeatorajaPlayedChart', () => {
  const source = parseBMS(['#BPM 120', '#00111:01', '#00116:01', '#00222:01'].join('\n'));
  const channelsOf = (chart: ResolvedChart) => chart.notes.map((note) => note.channel);

  it("has the play's lanes, whatever the chart's own are, and DP FLIP's sides", () => {
    const nine = resolveBeatorajaPlayedChart(source, { chartPlayVariant: '9' });
    expect(nine.playVariant).toBe('9');
    expect(channelsOf(nine)).toEqual(['11', '16', '22']);
    const flipped = resolveBeatorajaPlayedChart(source, { chartPlayVariant: '14' }, true);
    expect(channelsOf(flipped)).toEqual(['21', '26', '12']);
    expect(flipped.source.events.map((event) => event.channel)).toEqual(['21', '26', '12']);
  });

  it("has the play's foot pedal", () => {
    const pedal = parseBMS(['#BPM 120', '#00111:01', '#00126:01'].join('\n'));
    const play = { chartPlayVariant: '7', footPedalChannel: '26' } as const;
    expect(resolveBeatorajaPlayedChart(pedal, play).footPedalChannel).toBe('26');
  });
});

describe('resolveBeatorajaPlayScroll', () => {
  // 120 BPM, then 240 from beat 4 with a one-second STOP at beat 8; SCROLL 0.5 from beat 4 and 2 from beat 8.
  const chart = parseBMS(
    [
      '#BPM 120',
      '#BPM01 240',
      '#STOP01 192',
      '#SCROLL01 0.5',
      '#SCROLL02 2',
      '#00111:01',
      '#00108:01',
      '#001SC:01',
      '#00211:01',
      '#00209:01',
      '#002SC:02',
      '#00311:01',
      '#00411:01',
    ].join('\n'),
  );
  const entry: LibraryChart = {
    id: 'scroll',
    sourceId: 'scroll',
    sourceLabel: 'Scroll',
    sourceKind: 'directory',
    chartPath: 'scroll.bms',
    directoryLabel: '',
    fileLabel: 'scroll.bms',
    title: 'Scroll',
    totalNotes: 4,
    chart,
  };
  type PlayOptions = ConstructorParameters<typeof PlaySession>[0];

  function prepare(options: PlayOptions): PlaySession {
    const play = new PlaySession({ judgeRuleset: 'beatoraja', ...options });
    play.chart = entry;
    prepareChart(play, entry);
    return play;
  }
  /** The scroll rate the skin draws each measure at. */
  const ratesOf = (scroll: ReturnType<typeof resolveBeatorajaPlayScroll>) =>
    scroll.barLines.map((beat) => scroll.scrollMapper?.rateAt?.(beat) ?? 1);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scrolls by the chart's own values without a modifier, prepared or not", () => {
    for (const play of [prepare({}), prepare({ scrollModifier: 'OFF' }), NOT_PREPARED]) {
      const scroll = resolveBeatorajaPlayScroll(chart, play);
      expect(scroll.barLines).toEqual([0, 4, 8, 12, 16]);
      expect(ratesOf(scroll)).toEqual([1, 0.5, 2, 2, 2]);
      expect([...scroll.timelineBeats!]).toEqual([0, 4, 8, 12, 16]);
      expect(scroll.beatToSeconds(8)).toBeCloseTo(3, 9);
      expect(scroll.steadyBPM).toBeUndefined();
    }
  });

  it('REMOVE scrolls at a constant speed, with the bar lines on the notes', () => {
    const play = prepare({ scrollModifier: 'REMOVE' });
    const scroll = resolveBeatorajaPlayScroll(chart, play);
    expect(scroll.scrollMapper).toBeUndefined();
    expect(scroll.timelineBeats).toBeUndefined();
    // Every timeline sits where 120 BPM puts its time: 2, 3, 5 (after the STOP) and 6 seconds.
    expect(scroll.barLines).toEqual([0, 4, 6, 10, 12]);
    expect(play.notes.map((note) => note.beat)).toEqual([4, 6, 10, 12]);
    expect(scroll.barLines.map(scroll.beatToSeconds)).toEqual([0, 2, 3, 5, 6]);
    expect(scroll.steadyBPM).toBe(120);
  });

  it("REMOVE keeps the first timeline's SCROLL, and times its lines by the flattened tempo", () => {
    const slow = parseBMS(
      ['#BPM 120', '#BPM01 240', '#SCROLL01 0.5', '#000SC:01', '#00108:01', '#00211:01'].join('\n'),
    );
    const play = new PlaySession({ judgeRuleset: 'beatoraja', scrollModifier: 'REMOVE' });
    play.chart = { ...entry, chart: slow };
    prepareChart(play, play.chart);
    const scroll = resolveBeatorajaPlayScroll(slow, play);
    expect(ratesOf(scroll)).toEqual([0.5, 0.5, 0.5]);
    expect([...scroll.timelineBeats!]).toEqual([0, 4, 6]);
    expect(scroll.beatToSeconds(6)).toBe(3);
  });

  it.each([
    // The rate is 1 + 0.75 * 0.5 * 2 - 0.5 from every second bar line on.
    ['ADD', { scrollSection: 2, scrollRate: 0.5 }, [1, 1.25, 1.25, 1.25, 1.25]],
    // A draw of 0.75 picks the reciprocal side, and 75 of 0..100: 100 / 175 at every measure.
    ['SOFTLANDING-1', {}, Array.from({ length: 5 }, () => 100 / 175)],
    ['SOFTLANDING-2', {}, Array.from({ length: 5 }, () => 100 / 175)],
  ] as const)('%s scrolls by the drawn values, which a replay restores', (scrollModifier, options, rates) => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.75);
    const play = prepare({ scrollModifier, ...options });
    const drawn = resolveBeatorajaPlayScroll(chart, play);
    expect(drawn.barLines).toEqual([0, 4, 8, 12, 16]);
    ratesOf(drawn).forEach((rate, index) => expect(rate).toBeCloseTo(rates[index]!, 9));
    // The tempo stays the chart's.
    expect(drawn.beatToSeconds(8)).toBeCloseTo(3, 9);
    expect(drawn.steadyBPM).toBeUndefined();

    const prepared = play.preparedChart!;
    const timeline = prepared.scrollModifierTimeline!.map(({ beat, speed }) => ({
      timeUs: Math.round(play.timingResolver!.beatToSeconds(beat) * 1e6),
      speed,
    }));
    const replay = parseReplay(
      serializeReplay(
        createReplayRecorder({
          json: chart,
          chart: prepared,
          play: {
            mode: 'manual',
            autoScratch: { p1: false, p2: false },
            judgeRuleset: 'beatoraja',
            scroll:
              scrollModifier === 'ADD'
                ? { modifier: scrollModifier, section: 2, rate: 0.5, timeline }
                : { modifier: scrollModifier, timeline },
          },
        }).finalize({ summary: { ...createEmptyScore(play.notes.length), fast: 0, slow: 0 } }),
      ),
    );
    // Another draw, or the option as the viewer has it now, would scroll differently.
    random.mockReturnValue(0.1);
    const restored = resolveBeatorajaPlayScroll(chart, prepare({ scrollModifier: 'OFF', replay }));
    expect(ratesOf(restored)).toEqual(ratesOf(drawn));
  });

  it('scrolls as the shared playfield of the LR2 and built-in skins does', () => {
    for (const scrollModifier of ['OFF', 'REMOVE', 'ADD', 'SOFTLANDING-1', 'SOFTLANDING-2'] as const) {
      const play = prepare({ scrollModifier, scrollSection: 1 });
      const scroll = resolveBeatorajaPlayScroll(chart, play);
      expect(ratesOf(scroll)).toEqual(scroll.barLines.map((beat) => play.scrollMapper?.rateAt?.(beat) ?? 1));
      if (scroll.timelineBeats !== undefined) expect([...scroll.timelineBeats]).toEqual([...play.laneTimelineBeats]);
    }
  });

  it('reads the rate by chart time, as the notes scroll at it', () => {
    for (const scrollModifier of ['OFF', 'ADD', 'SOFTLANDING-1', 'SOFTLANDING-2'] as const) {
      const scroll = resolveBeatorajaPlayScroll(chart, prepare({ scrollModifier, scrollSection: 1 }));
      for (const beat of [1, 5, 9, 13])
        expect(scroll.rateAtSeconds!(scroll.beatToSeconds(beat))).toBeCloseTo(scroll.scrollMapper!.rateAt!(beat), 9);
    }
    // The STOP at 3 seconds stands on the beat SCROLL 2 starts at.
    const off = resolveBeatorajaPlayScroll(chart, prepare({}));
    expect([1, 2.5, 3, 3.5, 4.5].map(off.rateAtSeconds!)).toEqual([1, 0.5, 2, 2, 2]);
    // The time before the chart scrolls at 1, as beatoraja's margin does.
    const early = parseBMS(['#BPM 120', '#SCROLL01 2', '#000SC:01', '#00011:01', '#00111:01'].join('\n'));
    const led = { resolvedPlayChart: resolveChart(early), chartStartSeconds: -2 };
    expect([-2, -0.5, 0, 1].map(resolveBeatorajaPlayScroll(early, led).rateAtSeconds!)).toEqual([1, 1, 2, 2]);
    // REMOVE leaves this chart nothing to scroll by.
    expect(resolveBeatorajaPlayScroll(chart, prepare({ scrollModifier: 'REMOVE' })).rateAtSeconds).toBeUndefined();
  });

  it('leaves #SPEED out under Visual CONSTANT, and never takes HS-FIX in', () => {
    const speed = parseBMS(['#BPM 120', '#SPEED01 2', '#SPEED02 3', '#000SP:01', '#001SP:02', '#00211:01'].join('\n'));
    const play = new PlaySession({ judgeRuleset: 'beatoraja', hsFix: 'CONSTANT' });
    play.chart = { ...entry, chart: speed };
    prepareChart(play, play.chart);
    expect(resolveBeatorajaPlayScroll(speed, play).scrollMapper).toBeDefined();
    expect(resolveBeatorajaPlayScroll(speed, play, { ignoreSpeed: true }).scrollMapper).toBeUndefined();
    // HS-FIX CONSTANT gives the shared playfield its own mapper; this skin does not apply it.
    expect(play.scrollMapper).toBeDefined();
    expect(
      resolveBeatorajaPlayScroll(chart, prepare({ hsFix: 'CONSTANT', scrollModifier: 'REMOVE' })).scrollMapper,
    ).toBe(undefined);
  });
});

describe('resolveBeatorajaScrollPlacement', () => {
  const SCROLL = resolveBeatorajaPlayScroll(SCROLL_CHART, NOT_PREPARED);

  it('without a mapper places objects by beat difference and draws by LR2 rules', () => {
    const placement = resolveBeatorajaScrollPlacement({
      currentBeat: 2,
      nowSeconds: 1,
      mapper: undefined,
      laneBeats: 4,
      stageBottomY: 720,
    });
    // A beatoraja skin is a display choice, not a ruleset: a chart that does not scroll draws as in the other skins.
    expect(placement.window).toMatchObject({ rules: 'lr2', currentBeat: 2, nowSeconds: 1, stageBottomY: 720 });
    expect(placement.distance(5)).toBe(3);
  });

  it('with a mapper follows SCROLL and walks the lane by beatoraja LaneRenderer rules', () => {
    const placement = resolveBeatorajaScrollPlacement({
      currentBeat: 4,
      nowSeconds: 2,
      mapper: SCROLL.scrollMapper,
      laneBeats: 2,
      stageBottomY: 720,
    });
    expect(placement.distance(6)).toBeCloseTo(1, 9);
    // Two beats of lane distance reach four chart beats ahead at half speed.
    expect(placement.window).toMatchObject({ rules: 'beatoraja', currentBeat: 4, nowSeconds: 2, stageBottomY: 720 });
    expect(placement.window.lastBeat).toBeGreaterThanOrEqual(8);
  });

  it('takes in the first timeline past the lane top', () => {
    const placement = resolveBeatorajaScrollPlacement({
      currentBeat: 0,
      nowSeconds: 0,
      mapper: SCROLL.scrollMapper,
      laneBeats: 2,
      timelineBeats: SCROLL.timelineBeats,
      stageBottomY: 720,
    });
    // The lane is overrun at beat 2; the next timeline is the measure-1 note and #SCROLL point at beat 4.
    expect(placement.window.lastBeat).toBe(4);
  });
});

describe('resolveBeatorajaScrollPlacement past an LR2 negative-BPM reversal', () => {
  it('draws against the mirrored judge clock and keeps the reversal as the furthest beat reached', () => {
    const placement = resolveBeatorajaScrollPlacement({
      currentBeat: 14,
      nowSeconds: 9,
      reversal: { beat: 16, seconds: 8 },
      mapper: undefined,
      laneBeats: 4,
      stageBottomY: 720,
    });
    expect(placement.window).toMatchObject({ rules: 'lr2', currentBeat: 14, nowSeconds: 7, reachedBeat: 16 });
    // Objects scroll from the mirrored display beat: one ahead of the reversal sits further up the lane.
    expect(placement.distance(17)).toBe(3);
  });
});
