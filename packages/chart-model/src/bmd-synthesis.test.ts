import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseBMDSoundDefinition } from './bmd-sound.ts';
import { bmdGateMilliseconds, bmdVoiceKey, isBMDSoundTempoDependent, planBMDSynthesis } from './bmd-synthesis.ts';
import { resolveChart } from './resolved-chart.ts';

function event(measure: number, channel: string, numerator: number, value: string): BeMusicEvent {
  return { measure, channel, position: [numerator, 4], value };
}

function bmdChart(events: BeMusicEvent[], wav: Record<string, string>): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.idBase = 62;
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

  test('lists one sound per definition and gate length, and the sound and voice of each object', () => {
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
    expect(plan.renders.map((render) => [render.id, render.bpm, render.gateMs])).toEqual([
      ['D N38 V127', 120, undefined],
      ['P0 N60 V100 G48@500ms', 120, 500],
      ['P0 N60 V100 G48@250ms', 240, 250],
    ]);
    expect(plan.renders[1]!.definition).toEqual(parseBMDSoundDefinition('P0 N60 V100 G48'));
    const idOf = (measure: number, channel: string, numerator: number): string | undefined =>
      plan.renderByEvent.get(
        json.events.find(
          (candidate) =>
            candidate.measure === measure && candidate.channel === channel && candidate.position[0] === numerator,
        )!,
      )?.id;
    expect(idOf(0, '11', 0)).toBe('P0 N60 V100 G48@500ms');
    expect(idOf(1, '11', 0)).toBe('P0 N60 V100 G48@250ms');
    expect(idOf(1, '11', 2)).toBe('P0 N60 V100 G48@250ms');
    expect(idOf(0, '01', 0)).toBe('D N38 V127');
    expect(idOf(1, '12', 0)).toBe('D N38 V127');
    expect(idOf(0, '12', 2)).toBeUndefined();
    expect(plan.renders.every((render) => render.soundFont === undefined)).toBe(true);
    // The voice is the slot and the gate's length: the two gates of slot 01 sound together, a one-shot has its slot.
    const voiceOf = (measure: number, channel: string, numerator: number): string | undefined =>
      plan.voiceByEvent.get(
        json.events.find(
          (candidate) =>
            candidate.measure === measure && candidate.channel === channel && candidate.position[0] === numerator,
        )!,
      );
    expect(voiceOf(0, '11', 0)).toBe('01@500ms');
    expect(voiceOf(1, '11', 0)).toBe('01@250ms');
    expect(voiceOf(1, '11', 2)).toBe('01@250ms');
    expect(voiceOf(0, '01', 0)).toBe('02');
    expect(voiceOf(1, '12', 0)).toBe('02');
    expect(voiceOf(0, '12', 2)).toBeUndefined();
  });

  test('times a gate on the chart’s timeline, through a BPM change inside it', () => {
    const json = bmdChart(
      [
        // A half note at 120 BPM from the middle of the measure, then 240 BPM from its third beat: 0.5 s + 0.25 s.
        event(0, '11', 1, '01'),
        event(0, '03', 2, 'F0'),
        // The same definition wholly at 240 BPM.
        event(1, '11', 0, '01'),
      ],
      { '01': 'P0 N60 V100 G96' },
    );
    const plan = planBMDSynthesis(resolveChart(json))!;
    expect(plan.renders.map((render) => [render.id, render.gateMs])).toEqual([
      ['P0 N60 V100 G96@750ms', 750],
      ['P0 N60 V100 G96@500ms', 500],
    ]);
    // The BPM that makes 96 ticks last 750 ms.
    expect(plan.renders[0]!.bpm).toBeCloseTo(160, 9);
    expect([...plan.voiceByEvent.values()]).toEqual(['01@750ms', '01@500ms']);
  });

  test('gives one voice to a slot’s objects whose gates last as long', () => {
    const json = bmdChart([event(0, '11', 0, '01'), event(0, '11', 2, '01'), event(0, '12', 0, '02')], {
      '01': 'P0 N60 V100 G48',
      '02': 'P0 N60 V100 G48',
    });
    const plan = planBMDSynthesis(resolveChart(json))!;
    expect(plan.renders).toHaveLength(1);
    // Two slots that write the same definition share the sound, not the voice.
    expect([...plan.voiceByEvent.values()]).toEqual(['01@500ms', '02@500ms', '01@500ms']);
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
    expect(planBMDSynthesis(resolveChart(json))!.renders.map((render) => render.soundFont)).toEqual(['my.sf2']);
  });

  test('takes the sound a slot brings, whatever the tempo and the format of the chart', () => {
    const json = createEmptyJSON('bmson');
    json.metadata.bpm = 150;
    json.idBase = 62;
    json.resources.wav = { a1: 'P0 N60 V100 G48', a2: 'P0 N60 V100 G48', a3: 'kick.wav' };
    const sound = { definition: 'P0 N60 V100 G48', bpm: 120, gateMs: 500, voice: '0:01@500ms' };
    (json.prepared ??= {}).wavSynthesis = { a1: { ...sound, soundFont: 's0/own.sf2' }, a2: { ...sound, rate: 1.5 } };
    json.events = ['a1', 'a2', 'a3', 'a1'].map((value, index) => ({
      measure: 0,
      channel: '11',
      position: [index, 4],
      value,
    }));
    const plan = planBMDSynthesis(resolveChart(json))!;
    expect(plan.renders.map(({ bpm, gateMs, soundFont, rate }) => [bpm, gateMs, soundFont, rate])).toEqual([
      [120, 500, 's0/own.sf2', undefined],
      [120, 500, undefined, 1.5],
    ]);
    expect(new Set(plan.renders.map((render) => render.id)).size).toBe(2);
    expect(json.events.map((event) => plan.voiceByEvent.get(event))).toEqual([
      '0:01@500ms',
      '0:01@500ms',
      undefined,
      '0:01@500ms',
    ]);
  });
});

describe('bmdGateMilliseconds', () => {
  const timing = resolveChart(bmdChart([event(0, '03', 2, 'F0')], {})).timing;

  test('is the time from the object to the end of the gate, in whole milliseconds', () => {
    expect(bmdGateMilliseconds(timing, 0, 48)).toBe(500);
    expect(bmdGateMilliseconds(timing, 1, 96)).toBe(750);
    expect(bmdGateMilliseconds(timing, 4, 1)).toBe(5);
  });

  test('is at least 1, and undefined for a gate below one tick', () => {
    expect(bmdGateMilliseconds({ beatToSeconds: (beat) => beat / 10_000 }, 0, 1)).toBe(1);
    expect(bmdGateMilliseconds(timing, 0, 0)).toBeUndefined();
  });

  test('is undefined for a gate whose end the timeline never reaches', () => {
    expect(bmdGateMilliseconds({ beatToSeconds: (beat) => (beat > 0 ? Infinity : 0) }, 0, 48)).toBeUndefined();
  });
});

describe('bmdVoiceKey', () => {
  test('is the slot and the gate’s length, or the slot alone without a gate', () => {
    expect(bmdVoiceKey('01', 500)).toBe('01@500ms');
    expect(bmdVoiceKey('01', undefined)).toBe('01');
  });
});
