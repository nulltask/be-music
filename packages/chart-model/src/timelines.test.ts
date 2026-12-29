import { createEmptyJSON, type BeMusicEvent } from '../../chart-source/src/index.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  createBeatAtSecondsResolver,
  createBeatAtSecondsResolverFromTimingResolver,
  createBPMTimeline,
  createMeasureBoundariesBeats,
  createMeasureTimeline,
  createScrollTimeline,
  createSpeedTimeline,
  createStopBeatWindows,
} from './timelines.ts';
import { createBeatResolver } from './index.ts';
import { createTimingResolver } from './timing.ts';

function createStopEvent(measure: number, numerator: number, denominator: number, value: string): BeMusicEvent {
  return {
    measure,
    channel: '09',
    position: [numerator, denominator],
    value,
  };
}

describe('timeline', () => {
  test('a signed initial BMS tempo assigns negative object times until a tempo change', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = -120;
    expect(createTimingResolver(json).beatToSeconds(4)).toBe(-2);
    expect(createTimingResolver(json).reversal).toBeUndefined();
    expect(createBeatAtSecondsResolver(json)(0.01)).toBe(3996);
    json.events = [{ measure: 1, position: [0, 1], channel: '03', value: '78' }];
    const timing = createTimingResolver(json);
    expect(timing.beatToSeconds(10)).toBe(1);
    expect(createBeatAtSecondsResolver(json)(1)).toBe(10);
  });
  test('createBeatAtSecondsResolver: keeps beat fixed while a stop window is active', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 120;
    json.resources.stop['01'] = 192;
    json.events = [createStopEvent(0, 2, 4, '01')];

    const beatAtSeconds = createBeatAtSecondsResolver(json);
    expect(beatAtSeconds(0)).toBe(0);
    expect(beatAtSeconds(0.5)).toBeCloseTo(1, 6);
    expect(beatAtSeconds(1.2)).toBeCloseTo(2, 6);
    expect(beatAtSeconds(2.8)).toBeCloseTo(2, 6);
    expect(beatAtSeconds(3.5)).toBeCloseTo(3, 6);
  });

  test('createBeatAtSecondsResolverFromTimingResolver: runs the header BPM from a start before the chart', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 60;
    json.events = [
      { measure: 0, position: [0, 1], channel: '03', value: '78' },
      { measure: 0, position: [0, 1], channel: '11', value: '01' },
    ];
    const timing = createTimingResolver(json);
    const beatAt = createBeatAtSecondsResolverFromTimingResolver(timing, -4);
    expect([-5, -4, -1, 0, 1].map(beatAt)).toEqual([-4, -4, -1, 0, 2]);
    // Without a start, or with one inside the chart, the chart's first beat is the earliest.
    for (const start of [undefined, 0, 3, Number.NaN])
      expect([-4, 0, 1].map(createBeatAtSecondsResolverFromTimingResolver(timing, start))).toEqual([0, 0, 2]);
  });

  test('createBeatAtSecondsResolver: works for non-monotonic queries', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 120;
    json.resources.stop['01'] = 192;
    json.events = [createStopEvent(0, 2, 4, '01')];

    const beatAtSeconds = createBeatAtSecondsResolver(json);
    expect(beatAtSeconds(4.2)).toBeCloseTo(4.4, 6);
    expect(beatAtSeconds(0.5)).toBeCloseTo(1, 6);
    expect(beatAtSeconds(3.5)).toBeCloseTo(3, 6);
  });

  test('createBeatAtSecondsResolver: jumps ahead at a negative STOP, not before it', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 120;
    json.resources.stop['01'] = -192;
    json.events = [createStopEvent(0, 2, 4, '01')];

    // LR2 plays it as -1/192 of a measure: 2 / 192 s at 120 BPM, which is 1/48 beat.
    const beatAtSeconds = createBeatAtSecondsResolver(json);
    expect(beatAtSeconds(0.995)).toBeCloseTo(1.99, 6);
    expect(beatAtSeconds(1)).toBe(2);
    expect(beatAtSeconds(1.000001)).toBeCloseTo(2.000002 + 1 / 48, 9);
    expect(beatAtSeconds(1)).toBe(2);
    expect(beatAtSeconds(1.5)).toBeCloseTo(3 + 1 / 48, 6);
    expect(beatAtSeconds(0.5)).toBeCloseTo(1, 6);
  });

  test('createBeatAtSecondsResolver: keeps beat fixed during bemaniaDX-style STP windows', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 120;
    json.bms.stp = ['001.500 500', '001.500 4000'];

    const beatAtSeconds = createBeatAtSecondsResolver(json);
    expect(beatAtSeconds(2.9)).toBeCloseTo(5.8, 6);
    expect(beatAtSeconds(3.2)).toBeCloseTo(6, 6);
    expect(beatAtSeconds(7.4)).toBeCloseTo(6, 6);
    expect(beatAtSeconds(8.0)).toBeCloseTo(7, 6);
  });

  test('SCROLL/BPM/STOP: keeps zero and negative scroll with LR2-style stop compensation', () => {
    const json = createEmptyJSON('bms');
    const baseBPM = 150;
    json.metadata.bpm = baseBPM;
    json.resources.bpm['01'] = baseBPM * 100001;
    json.resources.stop['01'] = 30000;
    json.resources.scroll['01'] = 0;
    json.resources.scroll['02'] = -1;
    json.events = [
      { measure: 0, channel: '08', position: [0, 1], value: '01' },
      { measure: 0, channel: '09', position: [0, 1], value: '01' },
      { measure: 0, channel: 'SC', position: [0, 1], value: '01' },
      { measure: 0, channel: 'SC', position: [1, 2], value: '02' },
    ];

    const resolver = createTimingResolver(json);
    const beatResolver = createBeatResolver(json);
    const scrollTimeline = createScrollTimeline(json, beatResolver);
    expect(scrollTimeline).toEqual([
      { beat: 0, speed: 0 },
      { beat: 2, speed: -1 },
    ]);

    const bpmTimeline = createBPMTimeline(json, resolver);
    expect(bpmTimeline).toHaveLength(1);
    expect(bpmTimeline[0]).toEqual({ bpm: baseBPM * 100001, seconds: 0 });

    const stopWindows = createStopBeatWindows(resolver);
    expect(stopWindows).toHaveLength(1);
    expect(stopWindows[0]?.durationSeconds).toBeCloseTo((3 / 1920) * (240 / baseBPM), 6);
  });

  test('SPEED: extracts visual speed keyframes from SP channel references', () => {
    const json = createEmptyJSON('bms');
    json.resources.speed['01'] = 1;
    json.resources.speed['02'] = 0.5;
    json.events = [
      { measure: 1, channel: 'SP', position: [1, 2], value: '02' },
      { measure: 1, channel: 'SP', position: [0, 2], value: '01' },
    ];

    const beatResolver = createBeatResolver(json);
    expect(createSpeedTimeline(json, beatResolver)).toEqual([
      { beat: 4, speed: 1 },
      { beat: 6, speed: 0.5 },
    ]);
  });

  test('createMeasureTimeline includes the trailing boundary, bar lines stop at the last measure, invalid points skipped', () => {
    const json = createEmptyJSON('bms');
    json.events = [{ measure: 2, channel: '11', position: [0, 1], value: '01' }];
    json.measures = [
      { index: 3, length: 0 },
      { index: 4, length: 1 },
    ];

    const resolver = {
      beatToSeconds: (beat: number) => (beat === 16 ? Number.NaN : beat / 2),
    } as unknown as ReturnType<typeof createTimingResolver>;
    const beatResolver = {
      measureToBeat: (measure: number) => (measure <= 2 ? measure * 4 : 8),
    } as unknown as ReturnType<typeof createBeatResolver>;

    expect(createMeasureTimeline(json, resolver, beatResolver)).toEqual([
      { measure: 0, seconds: 0 },
      { measure: 1, seconds: 2 },
      { measure: 2, seconds: 4 },
      { measure: 3, seconds: 4 },
      { measure: 4, seconds: 4 },
      { measure: 5, seconds: 4 },
    ]);
    // Bar lines start measures 0..4 (the last one with data); measures 3 and 4 collapse onto beat 8. No line after the
    // last measure: beatoraja (jbms-parser `BMSDecoder`) builds sections 0..maxsec, each starting with its bar line.
    expect(createMeasureBoundariesBeats(json, beatResolver)).toEqual([0, 4, 8]);
    expect(createMeasureBoundariesBeats(json, { measureToBeat: (measure: number) => measure * 4 } as never)).toEqual([
      0, 4, 8, 12, 16,
    ]);
  });

  test('createMeasureBoundariesBeats adds a bar line at each KaleidBeat ST object', () => {
    const json = createEmptyJSON('bms');
    json.events = [
      { measure: 1, channel: '11', position: [0, 1], value: '01' },
      { measure: 0, channel: 'ST', position: [1, 2], value: '01' },
      { measure: 1, channel: 'st', position: [0, 4], value: 'ZZ' },
      { measure: 1, channel: 'ST', position: [3, 4], value: '01' },
      { measure: 1, channel: 'ST', position: [3, 4], value: '02' },
      { measure: 1, channel: 'ST', position: [1, 4], value: '00' },
    ];
    // Measure starts 0 and 4, and the objects at beats 2 and 7; the one on the measure start adds nothing.
    expect(createMeasureBoundariesBeats(json, createBeatResolver(json))).toEqual([0, 2, 4, 7]);
    json.sourceFormat = 'bmson';
    expect(createMeasureBoundariesBeats(json, createBeatResolver(json))).toEqual([0, 4]);
  });

  test('createMeasureBoundariesBeats draws exactly the lines a bmson chart authors', () => {
    const json = createEmptyJSON('bmson');
    json.events = [{ measure: 1, channel: '11', position: [0, 1], value: '01' }];
    json.preservation.bmson.lines = [0, 960, 1920, 2880];
    const beatResolver = { measureToBeat: (measure: number) => measure * 4 } as never;
    expect(createMeasureBoundariesBeats(json, beatResolver)).toEqual([0, 4, 8, 12]);
  });

  test('createBPMTimeline deduplicates identical points and falls back to metadata/default BPM', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 144;
    const resolver = {
      tempoPoints: [
        { beat: 0, bpm: 144, seconds: 0 },
        { beat: 0, bpm: 144, seconds: 0 },
        { beat: 2, bpm: Number.NaN, seconds: 1 },
        { beat: 4, bpm: 180, seconds: 2 },
      ],
      beatToSeconds: (beat: number) => beat / 2,
    } as unknown as ReturnType<typeof createTimingResolver>;

    expect(createBPMTimeline(json, resolver)).toEqual([
      { bpm: 144, seconds: 0 },
      { bpm: 180, seconds: 2 },
    ]);

    const emptyResolver = {
      tempoPoints: [],
      beatToSeconds: () => 0,
      stopPoints: [],
      eventToSeconds: () => 0,
      bpmAtBeat: () => 0,
    } as unknown as ReturnType<typeof createTimingResolver>;
    expect(createBPMTimeline(json, emptyResolver)).toEqual([{ bpm: 144, seconds: 0 }]);
    expect(createBPMTimeline(createEmptyJSON('bms'), emptyResolver)).toEqual([{ bpm: 130, seconds: 0 }]);
  });

  test('createBPMTimeline shows negative #BPMxx as |trunc(BPM)| (LR2 NOWBPM)', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 120;
    json.resources.bpm['02'] = -65.5;
    json.resources.bpm['03'] = -0.5;
    json.events = [
      { measure: 1, channel: '08', position: [0, 1], value: '02' },
      { measure: 2, channel: '08', position: [0, 1], value: '03' },
    ];

    // Timing still runs at the full |BPM| (measure 1 lasts 240 / 65.5 s); only the readout truncates.
    expect(createBPMTimeline(json, createTimingResolver(json))).toEqual([
      { bpm: 120, seconds: 0 },
      { bpm: 65, seconds: 2 },
      { bpm: 0, seconds: expect.closeTo(2 + 240 / 65.5, 9) },
    ]);
  });

  test('createScrollTimeline and createSpeedTimeline ignore missing and invalid values', () => {
    const json = createEmptyJSON('bms');
    json.resources.scroll['01'] = 1.5;
    json.resources.scroll['02'] = Number.NaN;
    json.resources.speed['01'] = 1;
    json.resources.speed['02'] = -1;
    json.resources.speed['03'] = Number.POSITIVE_INFINITY;
    json.events = [
      { measure: -1, channel: 'SC', position: [0, 1], value: '01' },
      { measure: 0, channel: 'SC', position: [0, 1], value: '02' },
      { measure: 1, channel: 'SC', position: [0, 1], value: '01' },
      { measure: 0, channel: 'SP', position: [0, 1], value: '02' },
      { measure: 1, channel: 'SP', position: [0, 1], value: '03' },
      { measure: 1, channel: 'SP', position: [0, 1], value: '04' },
      { measure: 2, channel: 'SP', position: [0, 1], value: '01' },
    ];

    const beatResolver = {
      eventToBeat: (event: BeMusicEvent) => {
        if (event.measure < 0) {
          return Number.NaN;
        }
        return event.measure * 4;
      },
    } as unknown as ReturnType<typeof createBeatResolver>;
    expect(createScrollTimeline(json, beatResolver)).toEqual([{ beat: 4, speed: 1.5 }]);
    // A negative SPEED counts, as in Bemuse and beatoraja.
    expect(createSpeedTimeline(json, beatResolver)).toEqual([
      { beat: 0, speed: -1 },
      { beat: 8, speed: 1 },
    ]);
  });

  test('createBeatAtSecondsResolverFromTimingResolver falls back cleanly without tempo points', () => {
    const beatAtSeconds = createBeatAtSecondsResolverFromTimingResolver({
      tempoPoints: [],
      stopPoints: [],
      beatToSeconds: () => 0,
      eventToSeconds: () => 0,
      endSeconds: 0,
      bpmAtBeat: () => 0,
    } as unknown as ReturnType<typeof createTimingResolver>);

    expect(beatAtSeconds(Number.NaN)).toBe(0);
    expect(beatAtSeconds(2)).toBe(0);
  });
});
