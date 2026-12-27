import { describe, expect, test } from 'vite-plus/test';
import {
  computeChartFingerprint,
  computePlayFingerprint,
  resolveChart,
  resolveLRXPlayEndSeconds,
} from '@be-music/chart-model';
import { parseBMS, parseBmson, parseLRX } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { preparePlaybackChart } from './bootstrap.ts';
import { collectLR2ChartObjects } from './lr2-chart-objects.ts';
import {
  applyOpeningMeasure,
  needsOpeningMeasure,
  resolveChartBPMs,
  resolveChartStartBeat,
  resolveOpeningMeasureSeconds,
} from './opening-measure.ts';
import { resolvePlayChart } from './play-chart.ts';
import { movePracticeRange } from './practice.ts';
import { removeScrollChanges } from './scroll-modifier.ts';

const bms = (...lines: string[]): BeMusicJSON => parseBMS(['#BPM 120', '#WAV01 a.wav', ...lines].join('\n'));

/** `source` resolved and moved as a play moves it. */
function move(source: BeMusicJSON, mode: 'lr2' | 'OFF' = 'lr2', chartPath?: string): BeMusicJSON {
  return applyOpeningMeasure(resolvePlayChart(source, { random: () => 0 }), mode, { chartPath }).chart;
}

const noteTimes = (chart: BeMusicJSON): [string, number][] =>
  resolveChart(chart).notes.map((note) => [note.channel, note.seconds]);

describe('needsOpeningMeasure', () => {
  test.each([
    ['a note', '#00011:01', true],
    ['a note of the 2P side', '#00021:01', true],
    ['an invisible note', '#00031:01', true],
    ['a scratch', '#00016:0100', true],
    ['a lane past nine keys', '#0001A:01', true],
    ['a note later in measure 0', '#00011:0001', false],
    ['a note in measure 1', '#00111:01', false],
    ['a BGM object', '#00001:01', false],
    ['a #LNTYPE 1 long note', '#00051:01\n#00151:01', false],
    ['a mine', '#000D1:10', false],
    ['a channel LR2 has no lane for', '#00017:01', false],
  ])('%s at the start', (_name, objects, expected) => {
    expect(needsOpeningMeasure(bms(objects))).toBe(expected);
  });

  test('channel 17 is a lane in a .pms chart', () => {
    expect(needsOpeningMeasure(bms('#00017:01'), { chartPath: 'pack/chart.pms' })).toBe(true);
    expect(needsOpeningMeasure(bms('#00017:01'), { chartPath: 'pack/chart.bme' })).toBe(false);
  });
});

describe('applyOpeningMeasure', () => {
  test('moves notes, BGM, BGA, tempo changes, STOPs and bar lines one measure later', () => {
    const source = bms(
      '#BMP01 a.png',
      '#STOP01 96',
      '#00011:0101',
      '#00001:01',
      '#00004:01',
      '#00103:F0',
      '#00109:0001',
      '#00211:01',
    );
    const written = resolveChart(resolvePlayChart(source).chart);
    const moved = resolveChart(move(source));
    // Measure 0 at 120 BPM lasts two seconds.
    expect(moved.notes.map((note) => note.seconds)).toEqual(written.notes.map((note) => note.seconds + 2));
    expect(moved.sampleTriggers.map((trigger) => trigger.seconds)).toEqual(
      written.sampleTriggers.map((trigger) => trigger.seconds + 2),
    );
    const later = (points: readonly { beat: number }[]) => points.map((point) => point.beat + 4);
    expect(moved.sortedEvents.map((event) => event.measure)).toEqual(
      written.sortedEvents.map((event) => event.measure + 1),
    );
    expect(moved.timing.stopPoints.map((point) => point.beat)).toEqual(later(written.timing.stopPoints));
    expect(moved.timing.tempoPoints.slice(1).map((point) => point.beat)).toEqual(
      later(written.timing.tempoPoints.slice(1)),
    );
    // The blank measure has no bar line of its own.
    expect(written.barLines).toEqual([0, 4, 8]);
    expect(moved.barLines).toEqual([4, 8, 12]);
  });

  test('the blank measure is as long as measure 0 and runs at the header BPM', () => {
    const chart = move(bms('#BPM01 240', '#00002:0.5', '#00102:0.75', '#00008:01', '#00011:01', '#00111:01'));
    expect(chart.measures).toEqual([
      { index: 0, length: 0.5 },
      { index: 1, length: 0.5 },
      { index: 2, length: 0.75 },
    ]);
    // Two beats at 120 BPM, then two at 240.
    expect(noteTimes(chart)).toEqual([
      ['11', 1],
      ['11', 1.5],
    ]);
    expect(resolveOpeningMeasureSeconds(chart)).toBe(1);
  });

  test('moves #STP lines and #SCROLL and #SPEED objects', () => {
    const chart = move(
      bms(
        '#STP 000.500 1000',
        '#STP 999.000 500',
        '#SCROLL01 2',
        '#SPEED01 3',
        '#00011:0001',
        '#00011:01',
        '#001SC:01',
      ),
    );
    expect(chart.bms.stp).toEqual(['001.500 1000', '1000.000 500']);
    const resolved = resolveChart(chart);
    expect(resolved.timing.stopPoints.map((point) => point.beat)).toEqual([6]);
    expect(resolved.scroll.at(-1)).toMatchObject({ beat: 8, speed: 2 });
  });

  test('OFF plays the chart as written, and so does a chart that starts with a rest', () => {
    const opening = resolvePlayChart(bms('#00011:01'));
    expect(applyOpeningMeasure(opening, 'OFF')).toBe(opening);
    expect(resolveOpeningMeasureSeconds(opening.chart)).toBeUndefined();
    const rest = resolvePlayChart(bms('#00001:01', '#00111:01'));
    expect(applyOpeningMeasure(rest, 'lr2')).toBe(rest);
  });

  test('a second move changes nothing, and the source chart stays as written', () => {
    const source = bms('#00011:01', '#00111:01');
    const before = structuredClone(source);
    const options = { chartPath: 'chart.bms' };
    const fingerprints = [computeChartFingerprint(source, options), computePlayFingerprint(source, options)];
    const once = applyOpeningMeasure(resolvePlayChart(source), 'lr2');
    expect(applyOpeningMeasure(once, 'lr2')).toBe(once);
    expect(source).toEqual(before);
    expect([computeChartFingerprint(source, options), computePlayFingerprint(source, options)]).toEqual(fingerprints);
  });

  test('a #RANDOM branch decides whether the chart moves', () => {
    const source = bms('#RANDOM 2', '#IF 1', '#00011:01', '#ENDIF', '#IF 2', '#00111:01', '#ENDIF', '#ENDRANDOM');
    const [first, second] = [() => 0, () => 0.99].map((random) =>
      applyOpeningMeasure(resolvePlayChart(source, { random }), 'lr2'),
    );
    expect(noteTimes(first!.chart)).toEqual([['11', 2]]);
    expect(first!.chart.bms.openingMeasure).toBe(true);
    expect(noteTimes(second!.chart)).toEqual([['11', 2]]);
    expect(second!.chart.bms.openingMeasure).toBeUndefined();
  });

  test('both charts of a play with #CONDITIONAL branches move together and keep sharing events', () => {
    const source = bms(
      '#00011:0101',
      '#CONDITIONAL 2',
      '#WHEN COMBO>1',
      '#00212:01',
      '#DEFAULT',
      '#00213:01',
      '#ENDCONDITIONAL',
    );
    const written = resolvePlayChart(source, { conditionalBranches: true });
    expect(written.conditionalChart).toBeDefined();
    const moved = applyOpeningMeasure(written, 'lr2');
    expect(moved.conditionalChart!.bms.openingMeasure).toBe(true);
    expect(moved.conditionalChart!.bms.conditionalBlocks!.map((block) => block.measure)).toEqual(
      written.conditionalChart!.bms.conditionalBlocks!.map((block) => block.measure + 1),
    );
    const sharedBefore = written.chart.events.filter((event) => written.conditionalChart!.events.includes(event));
    const sharedAfter = moved.chart.events.filter((event) => moved.conditionalChart!.events.includes(event));
    expect(sharedAfter).toHaveLength(sharedBefore.length);
  });

  test('moves the notes, lines and BGA of a bmson chart', () => {
    const chart = move(
      parseBmson(
        JSON.stringify({
          version: '1.0.0',
          info: {
            title: 'b',
            artist: '',
            genre: '',
            level: 1,
            init_bpm: 120,
            resolution: 480,
            judge_rank: 100,
            total: 100,
          },
          lines: [{ y: 0 }, { y: 1920 }],
          bpm_events: [{ y: 1920, bpm: 240 }],
          sound_channels: [
            {
              name: 'a.wav',
              notes: [
                { x: 1, y: 0, l: 960, c: false },
                { x: 2, y: 1920, l: 0, c: false },
              ],
            },
          ],
          bga: {
            bga_header: [{ id: 1, name: 'a.png' }],
            bga_events: [{ y: 0, id: 1 }],
            layer_events: [],
            poor_events: [],
          },
        }),
      ),
    );
    const resolved = resolveChart(chart);
    expect(resolved.notes.map((note) => [note.channel, note.seconds, note.endSeconds])).toEqual([
      ['11', 2, 3],
      ['12', 4, undefined],
    ]);
    expect(resolved.barLines).toEqual([4, 8]);
    expect(resolved.timing.tempoPoints.at(-1)).toMatchObject({ beat: 8, bpm: 240 });
    expect(chart.bmson.bga.events).toEqual([expect.objectContaining({ y: 1920 })]);
  });

  test('moves the notes, bar lines, BGA and end of an LRX chart', () => {
    // BPM 120: 480 ticks is 0.5 s, and a measure is 1920.
    const source = parseLRX({
      lrs: '<LRS><sound id="0" filename="a.wav" /><n c="301" s="0" p="120" /><n c="300" s="0" /><n c="300" s="1920" /><n c="1" s="0" p="0" /><n c="1" s="960" p="0" /><n c="309" s="3840" /></LRS>',
      lrm: '<LRM><image id="0" filename="a.png" /><n c="200" s="0" e="960" p="0" dx="0" ddx="100" /></LRM>',
    });
    const written = resolveChart(resolvePlayChart(source).chart);
    const chart = move(source);
    const moved = resolveChart(chart);
    expect(written.notes.map((note) => note.seconds)).toEqual([0, 1]);
    expect(moved.notes.map((note) => note.seconds)).toEqual([2, 3]);
    expect(moved.barLines).toEqual(written.barLines.map((beat) => beat + 4));
    expect(chart.lrx!.barTicks).toEqual([0, 1920, 3840]);
    expect(resolveLRXPlayEndSeconds(moved)).toBe(resolveLRXPlayEndSeconds(written)! + 2);
    expect(source.lrx!.bga).toHaveLength(1);
    expect(chart.lrx!.bga![0]).toMatchObject({ tick: 1920, endTick: 2880 });
  });
});

describe('the start of a moved chart', () => {
  // The header BPM is replaced at the chart's first beat, so no note is played at it.
  const source = bms('#BPM01 150', '#BPM02 300', '#00008:01', '#00011:01', '#00108:02', '#00111:01');

  test('its BPMs are those from its own first beat on', () => {
    const moved = resolveChart(move(source));
    expect(resolveChartStartBeat(moved)).toBe(4);
    expect(resolveChartBPMs(moved)).toEqual([150, 300]);
    const written = resolveChart(resolvePlayChart(source).chart);
    expect(resolveChartStartBeat(written)).toBe(0);
    expect(resolveChartBPMs(written)).toEqual([150, 300]);
  });

  test('a chart with one BPM has no scroll change to remove for the header BPM in front of it', () => {
    const steady = resolveChart(move(bms('#BPM01 150', '#00008:01', '#00011:01', '#00111:01')));
    const removed = removeScrollChanges(steady);
    expect(removed.changed).toBe(false);
    expect(removed.chart.notes.map((note) => note.seconds)).toEqual(steady.notes.map((note) => note.seconds));
    expect(removed.chart.timing.bpmAtBeat(0)).toBe(150);
    expect(removeScrollChanges(resolveChart(move(source))).changed).toBe(true);
  });

  test('LR2’s object list has the measure markers and the fallback BGA one measure later, without a second lead', () => {
    const moved = resolveChart(move(bms('#00011:01', '#00111:01')), { playVariant: '7' });
    const plain = collectLR2ChartObjects(moved, { tempo: 1 });
    expect(collectLR2ChartObjects(moved, { tempo: 1, nativeLeadIn: true })).toEqual(plain);
    expect(plain.filter((object) => object.op === 2).map((object) => object.timeMs)).toEqual([2000, 4000, 6000]);
    expect(plain.filter((object) => object.op === 4).map((object) => object.timeMs)).toEqual([2000]);
    // The times are those LR2 gives the chart as written.
    const written = resolveChart(resolvePlayChart(bms('#00011:01', '#00111:01')).chart, { playVariant: '7' });
    const native = collectLR2ChartObjects(written, { tempo: 1, nativeLeadIn: true });
    const notes = (objects: typeof plain) => objects.filter((object) => object.note).map((object) => object.timeMs);
    expect(notes(plain)).toEqual(notes(native));
  });
});

describe('movePracticeRange', () => {
  const written = resolveChart(resolvePlayChart(bms('#00102:0.5', '#00011:01', '#00211:01', '#00311:01')).chart);
  const played = resolveChart(move(bms('#00102:0.5', '#00011:01', '#00211:01', '#00311:01')));

  test('keeps each time at its place in its bar', () => {
    const practice = { startMs: 2000, endMs: 3500, gauge: 'NORMAL', startGauge: 20 } as const;
    expect(movePracticeRange(practice, written, played)).toEqual({ ...practice, startMs: 4000, endMs: 5500 });
    expect(movePracticeRange({ ...practice, startMs: 0, endMs: undefined }, written, played)).toMatchObject({
      startMs: 2000,
    });
  });

  test('the notes in the range are the ones picked', () => {
    const practice = { startMs: 3000, endMs: 5000, gauge: 'NORMAL', startGauge: 20 } as const;
    const pick = (chart: typeof written, range: Parameters<typeof movePracticeRange>[0]) =>
      preparePlaybackChart(chart, { practice: range }).notes.map((note) => note.event.measure);
    const before = pick(written, practice);
    expect(before).toEqual([2]);
    expect(pick(played, movePracticeRange(practice, written, played))).toEqual(before.map((measure) => measure + 1));
  });
});
