import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseBMDSoundDefinition } from './bmd-sound.ts';
import { isBMDSoundTempoDependent, planBMDSynthesis } from './bmd-synthesis.ts';
import { resolveChart } from './resolved-chart.ts';

function event(measure: number, channel: string, numerator: number, value: string): BeMusicEvent {
  return { measure, channel, position: [numerator, 4], value };
}

function bmdChart(events: BeMusicEvent[], wav: Record<string, string>): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.bms.base = 62;
  json.bms.bmd = true;
  json.resources.wav = wav;
  json.events = events;
  return json;
}

describe('isBMDSoundTempoDependent', () => {
  test('is true for a gate or a curve written in ticks', () => {
    expect(isBMDSoundTempoDependent(parseBMDSoundDefinition('P0 N60 G48')!)).toBe(true);
    expect(isBMDSoundTempoDependent(parseBMDSoundDefinition('D N38 E0=127,48=0')!)).toBe(true);
    expect(isBMDSoundTempoDependent(parseBMDSoundDefinition('D N38 A0=0,48=127')!)).toBe(true);
    expect(isBMDSoundTempoDependent(parseBMDSoundDefinition('D N38 W0=0,48=100')!)).toBe(true);
  });

  test('is false for a one-shot sound with fixed values, and for the vibrato curve', () => {
    expect(isBMDSoundTempoDependent(parseBMDSoundDefinition('D N38 V127 A32 C91=40')!)).toBe(false);
    expect(isBMDSoundTempoDependent(parseBMDSoundDefinition('D N38 M0=0,48=127')!)).toBe(false);
  });
});

describe('planBMDSynthesis', () => {
  test('is undefined for a chart that is not .bmd', () => {
    const json = bmdChart([event(0, '11', 0, '01')], { '01': 'P0 N60 V100 G48' });
    delete json.bms.bmd;
    expect(planBMDSynthesis(resolveChart(json))).toBeUndefined();
  });

  test('is undefined for a .bmd chart whose objects play files only', () => {
    const json = bmdChart([event(0, '11', 0, '01')], { '01': 'hand.ogg', '02': 'P0 N60 G48' });
    expect(planBMDSynthesis(resolveChart(json))).toBeUndefined();
  });

  test('lists one sound per definition and BPM, and the sound of each object', () => {
    const json = bmdChart(
      [
        event(0, '11', 0, '01'),
        event(0, '01', 0, '02'),
        event(0, '12', 2, '03'),
        // 0xF0 = 240 BPM from the second measure on.
        event(1, '03', 0, 'F0'),
        event(1, '11', 0, '01'),
        event(1, '11', 2, '01'),
        event(1, '12', 0, '02'),
      ],
      { '01': 'P0 N60 V100 G48', '02': 'D N38 V127', '03': 'hand.ogg' },
    );
    const resolved = resolveChart(json);
    const plan = planBMDSynthesis(resolved)!;
    expect(plan.renders.map((render) => [render.id, render.bpm])).toEqual([
      ['D N38 V127', 120],
      ['P0 N60 V100 G48@120', 120],
      ['P0 N60 V100 G48@240', 240],
    ]);
    expect(plan.renders[1]!.definition).toEqual(parseBMDSoundDefinition('P0 N60 V100 G48'));
    const idOf = (measure: number, channel: string, numerator: number): string | undefined =>
      plan.renderByEvent.get(
        json.events.find(
          (candidate) =>
            candidate.measure === measure && candidate.channel === channel && candidate.position[0] === numerator,
        )!,
      )?.id;
    expect(idOf(0, '11', 0)).toBe('P0 N60 V100 G48@120');
    expect(idOf(1, '11', 0)).toBe('P0 N60 V100 G48@240');
    expect(idOf(1, '11', 2)).toBe('P0 N60 V100 G48@240');
    expect(idOf(0, '01', 0)).toBe('D N38 V127');
    expect(idOf(1, '12', 0)).toBe('D N38 V127');
    expect(idOf(0, '12', 2)).toBeUndefined();
    expect(plan.soundFont).toBeUndefined();
  });

  test('shares a sound between slots that write the same definition', () => {
    const json = bmdChart([event(0, '11', 0, '01'), event(0, '12', 0, '02')], {
      '01': 'D N38 V127',
      '02': ' D N38 V127 ',
    });
    expect(planBMDSynthesis(resolveChart(json))!.renders).toHaveLength(1);
  });

  test('carries the chart’s #SOUNDFONT', () => {
    const json = bmdChart([event(0, '11', 0, '01')], { '01': 'D N38' });
    json.bms.bmd = true;
    json.bms.soundFont = ' my.sf2 ';
    expect(planBMDSynthesis(resolveChart(json))!.soundFont).toBe('my.sf2');
  });
});
