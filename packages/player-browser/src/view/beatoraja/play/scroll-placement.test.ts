import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { createReplayRecorder, parseReplay, serializeReplay } from '@be-music/player-engine/replay';
import { createEmptyScore } from '@be-music/player-engine/ruleset';
import type { LibraryChart } from '@be-music/player-scene-model';
import { prepareChart, resolveChartScroll } from '../../../session/play/play-chart.ts';
import { PlaySession } from '../../../session/play/play-session.ts';
import {
  resolveBeatorajaPlayedChart,
  resolveBeatorajaPlayScroll,
  resolveBeatorajaScrollPlacement,
} from './scroll-placement.ts';

const SCROLL_CHART = parseBMS(
  ['#BPM 120', '#WAV01 a.wav', '#SCROLL01 0.5', '#00111:01', '#001SC:01', '#00211:01'].join('\n'),
);

/** A play of `chart` as the player set it, without a lane option or a scroll modifier. */
function playOf(chart: ReturnType<typeof parseBMS>, options: Parameters<typeof resolveChartScroll>[0] = {}) {
  const resolvedPlayChart = resolveChart(chart);
  return { resolvedPlayChart, ...resolveChartScroll(options, resolvedPlayChart) };
}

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

  it("scrolls by the chart's own values without a modifier", () => {
    for (const play of [prepare({}), prepare({ scrollModifier: 'OFF' }), playOf(chart)]) {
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

  it('scrolls as the shared playfield of the LR2 and built-in skins does, whatever changes the scroll', () => {
    const modifiers = ['OFF', 'REMOVE', 'ADD', 'SOFTLANDING-1', 'SOFTLANDING-2'] as const;
    for (const options of [
      ...modifiers.map((scrollModifier) => ({ scrollModifier, scrollSection: 1 })),
      { hsFix: 'CONSTANT' as const },
      { visualConstant: true },
    ]) {
      const play = prepare(options);
      const scroll = resolveBeatorajaPlayScroll(chart, play);
      expect(scroll.noteDrawRules).toBe(play.noteDrawRules);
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
    const led = { ...playOf(early), chartStartSeconds: -2 };
    expect([-2, -0.5, 0, 1].map(resolveBeatorajaPlayScroll(early, led).rateAtSeconds!)).toEqual([1, 1, 2, 2]);
    // REMOVE leaves this chart nothing to scroll by.
    expect(resolveBeatorajaPlayScroll(chart, prepare({ scrollModifier: 'REMOVE' })).rateAtSeconds).toBeUndefined();
  });

  it('leaves #SPEED out under Visual CONSTANT', () => {
    const speed = parseBMS(['#BPM 120', '#SPEED01 2', '#SPEED02 3', '#000SP:01', '#001SP:02', '#00211:01'].join('\n'));
    expect(resolveBeatorajaPlayScroll(speed, playOf(speed)).scrollMapper).toBeDefined();
    expect(resolveBeatorajaPlayScroll(speed, playOf(speed, { visualConstant: true })).scrollMapper).toBeUndefined();
  });

  it('scrolls at 150 BPM under HS-FIX CONSTANT, by the rules of a chart that does not scroll', () => {
    const play = prepare({ hsFix: 'CONSTANT' });
    const scroll = resolveBeatorajaPlayScroll(chart, play);
    // Four beats at 120 BPM take 2 s, and at 240 BPM 1 s: 5 and 2.5 beats of a 150-BPM lane.
    expect(scroll.scrollMapper!.distanceBetween(0, 4)).toBeCloseTo(5, 9);
    expect(scroll.scrollMapper!.distanceBetween(4, 8)).toBeCloseTo(2.5, 9);
    expect(scroll.noteDrawRules).toBe('lr2');
    // The BPM the skin times its green number by, tempo × rate, stays 150.
    expect([1, 2.5].map((seconds) => scroll.rateAtSeconds!(seconds) * (seconds < 2 ? 120 : 240))).toEqual([150, 150]);
    const placement = resolveBeatorajaScrollPlacement({
      ...scroll,
      currentBeat: 4,
      nowSeconds: 2,
      laneBeats: 2.5,
      overscanBeats: 0,
      stageBottomY: 720,
    });
    expect(placement.window).toMatchObject({ rules: 'lr2', lastBeat: 8 });
    expect(placement.distance(8)).toBeCloseTo(2.5, 9);
  });

  it('scrolls the path a `#CONDITIONAL` play takes once it has taken one', () => {
    const plain = resolveChart(parseBMS(['#BPM 120', '#00111:01'].join('\n')));
    const path = resolveChart(SCROLL_CHART);
    const play = { resolvedPlayChart: plain, activePlayChart: path, ...resolveChartScroll({}, path) };
    const scroll = resolveBeatorajaPlayScroll(SCROLL_CHART, play);
    expect(scroll.source).toBe(path);
    expect(ratesOf(scroll)).toEqual([1, 0.5, 0.5]);
  });
});

describe('resolveBeatorajaScrollPlacement', () => {
  const SCROLL = resolveBeatorajaPlayScroll(SCROLL_CHART, playOf(SCROLL_CHART));
  const { scrollMapper, noteDrawRules, timelineBeats } = SCROLL;

  it('without a mapper places objects by beat difference and draws by LR2 rules', () => {
    const placement = resolveBeatorajaScrollPlacement({
      currentBeat: 2,
      nowSeconds: 1,
      scrollMapper: undefined,
      noteDrawRules: 'lr2',
      timelineBeats: undefined,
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
      scrollMapper,
      noteDrawRules,
      timelineBeats: undefined,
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
      scrollMapper,
      noteDrawRules,
      timelineBeats,
      laneBeats: 2,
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
      scrollMapper: undefined,
      noteDrawRules: 'lr2',
      timelineBeats: undefined,
      laneBeats: 4,
      stageBottomY: 720,
    });
    expect(placement.window).toMatchObject({ rules: 'lr2', currentBeat: 14, nowSeconds: 7, reachedBeat: 16 });
    // Objects scroll from the mirrored display beat: one ahead of the reversal sits further up the lane.
    expect(placement.distance(17)).toBe(3);
  });
});
