import { describe, expect, test } from 'vite-plus/test';
import { parseBMS, parseBmson, parseLRX } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { needsOpeningMeasure, resolveOpeningMeasureSeconds } from './opening-measure.ts';
import { resolvePlayChart } from './play-chart.ts';

const bms = (...lines: string[]): BeMusicJSON => parseBMS(['#BPM 120', '#WAV01 a.wav', ...lines].join('\n'));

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

describe('resolveOpeningMeasureSeconds', () => {
  test('is one measure as long as measure 0, at the header BPM', () => {
    expect(resolveOpeningMeasureSeconds(bms('#00011:01'), 'lr2')).toBe(2);
    expect(resolveOpeningMeasureSeconds(bms('#00002:0.5', '#00102:0.75', '#00011:01'), 'lr2')).toBe(1);
    // A tempo change on the chart's first beat starts with the chart, not with the room in front of it.
    expect(resolveOpeningMeasureSeconds(bms('#BPM01 240', '#00008:01', '#00011:01'), 'lr2')).toBe(2);
    expect(resolveOpeningMeasureSeconds(bms('#00003:F0', '#00011:01'), 'lr2')).toBe(2);
    // A STOP on the first beat is the chart's own time.
    expect(resolveOpeningMeasureSeconds(bms('#STOP01 192', '#00009:01', '#00011:01'), 'lr2')).toBe(2);
  });

  test('there is none with OFF, for a chart that opens with a rest, or at a tempo that runs no measure', () => {
    expect(resolveOpeningMeasureSeconds(bms('#00011:01'), 'OFF')).toBeUndefined();
    expect(resolveOpeningMeasureSeconds(bms('#00001:01', '#00111:01'), 'lr2')).toBeUndefined();
    const reversed = bms('#00011:01');
    reversed.metadata.bpm = -120;
    expect(resolveOpeningMeasureSeconds(reversed, 'lr2')).toBeUndefined();
  });

  test('a #RANDOM branch decides, and the chart stays as it was', () => {
    const source = bms('#RANDOM 2', '#IF 1', '#00011:01', '#ENDIF', '#IF 2', '#00111:01', '#ENDIF', '#ENDRANDOM');
    const before = structuredClone(source);
    const leads = [() => 0, () => 0.99].map((random) =>
      resolveOpeningMeasureSeconds(resolvePlayChart(source, { random }).chart, 'lr2'),
    );
    expect(leads).toEqual([2, undefined]);
    expect(source).toEqual(before);
  });

  test('the lanes of a .pms chart count by their own table', () => {
    const source = bms('#00017:01');
    expect(resolveOpeningMeasureSeconds(source, 'lr2', { chartPath: '.pms' })).toBe(2);
    expect(resolveOpeningMeasureSeconds(source, 'lr2')).toBeUndefined();
  });

  test('a bmson and an LRX chart take LR2’s rule too', () => {
    const bmson = parseBmson(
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
        bpm_events: [{ y: 0, bpm: 240 }],
        sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 0, l: 960, c: false }] }],
      }),
    );
    expect(resolveOpeningMeasureSeconds(bmson, 'lr2')).toBe(2);
    // BPM 120: a measure is 1920 ticks.
    const lrx = parseLRX({
      lrs: '<LRS><sound id="0" filename="a.wav" /><n c="301" s="0" p="120" /><n c="300" s="0" /><n c="300" s="1920" /><n c="1" s="0" p="0" /><n c="309" s="3840" /></LRS>',
    });
    expect(resolveOpeningMeasureSeconds(lrx, 'lr2')).toBe(2);
  });
});
