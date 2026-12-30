import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { resolveChart } from './resolved-chart.ts';
import { createSoundVoiceResolver, listAutoPlaySounds, listPlayedVolumeChanges } from './sound-playback.ts';

function event(measure: number, channel: string, numerator: number, value: string): BeMusicEvent {
  return { measure, channel, position: [numerator, 4], value };
}

/** A chart at 240 BPM: a measure lasts 1 s. */
function chartOf(events: BeMusicEvent[], sourceFormat: 'bms' | 'bmson' = 'bms'): BeMusicJSON {
  const json = createEmptyJSON(sourceFormat);
  json.metadata.bpm = 240;
  json.resources.wav = { '01': 'a.wav', '02': 'b.wav' };
  json.events = events;
  return json;
}

describe('listAutoPlaySounds', () => {
  test('lists the BGM and the notes of both sides in time order, without the invisible notes', () => {
    const json = chartOf([
      event(0, '01', 0, '01'),
      event(0, '31', 1, '02'),
      event(0, '3A', 1, '02'),
      event(0, '41', 1, '02'),
      event(0, '11', 2, '02'),
      event(1, '21', 0, '01'),
    ]);
    const resolved = resolveChart(json);
    expect(resolved.sampleTriggers).toHaveLength(6);
    expect(listAutoPlaySounds(resolved).map(({ seconds, channel }) => [seconds, channel])).toEqual([
      [0, '01'],
      [0.5, '11'],
      [1, '21'],
    ]);
  });

  test('stops at a negative-BPM reversal, where only the BGM still sounds', () => {
    const json = chartOf([
      event(1, '01', 0, '01'),
      event(2, '08', 0, '02'),
      event(2, '01', 0, '01'),
      event(2, '11', 0, '01'),
      event(3, '01', 0, '01'),
    ]);
    json.resources.bpm['02'] = -240;
    expect(listAutoPlaySounds(resolveChart(json)).map(({ event: source }) => [source.measure, source.channel])).toEqual(
      [
        [1, '01'],
        [2, '01'],
      ],
    );
  });
});

describe('listPlayedVolumeChanges', () => {
  test('keeps the volume changes before a negative-BPM reversal', () => {
    const json = chartOf([
      event(0, '97', 0, '80'),
      event(1, '98', 0, '40'),
      event(2, '08', 0, '02'),
      event(3, '97', 0, 'FF'),
    ]);
    json.resources.bpm['02'] = 120;
    const measuresOf = (): number[] =>
      listPlayedVolumeChanges(resolveChart(json)).map((change) => change.event.measure);
    expect(measuresOf()).toEqual([0, 1, 3]);
    json.resources.bpm['02'] = -240;
    expect(measuresOf()).toEqual([0, 1]);
  });
});

describe('createSoundVoiceResolver', () => {
  test('gives each BMS slot one voice, whatever the lane', () => {
    const json = chartOf([event(0, '11', 0, '01'), event(0, '12', 1, '01'), event(0, '01', 2, '02')]);
    const voiceOf = createSoundVoiceResolver(resolveChart(json));
    expect(json.events.map((source) => voiceOf(source, source.value))).toEqual(['01', '01', '02']);
  });

  test('gives no voice to the sounds of a bmson chart, except in the slots a BMS stage of a course left', () => {
    const json = chartOf([event(0, '11', 0, '01'), event(0, '12', 1, '02')], 'bmson');
    json.prepared = { wavSourceFormat: { '02': 'bms' } };
    const voiceOf = createSoundVoiceResolver(resolveChart(json));
    expect(json.events.map((source) => voiceOf(source, source.value))).toEqual([undefined, '02']);
  });

  test('gives a synthesized sound the voice of its slot and gate', () => {
    const json = chartOf([
      event(0, '11', 0, '01'),
      event(0, '12', 0, '02'),
      event(1, '03', 0, '78'),
      event(1, '11', 0, '01'),
      event(1, '12', 0, '02'),
    ]);
    json.bms.bmd = true;
    json.resources.wav['01'] = 'P0 N60 V100 G48';
    const voiceOf = createSoundVoiceResolver(resolveChart(json));
    const notes = json.events.filter(({ channel }) => channel !== '03');
    // 48 ticks at 240 BPM, then at 120 BPM. The file of slot 02 keeps one voice.
    expect(notes.map((source) => voiceOf(source, source.value))).toEqual(['01@250ms', '02', '01@500ms', '02']);
  });
});
