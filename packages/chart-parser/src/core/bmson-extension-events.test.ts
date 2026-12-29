import { buildChartTextTimeline, createChartFingerprintDocument, resolveChart } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import { parseBmson, parseChart } from '../index.ts';
import {
  countBmsonExtensionValues,
  countBmsonFreeZoneSounds,
  listBmsonExtensionLaneNotes,
} from './bmson-extension-events.ts';

function parse(fields: Record<string, unknown>, info: Record<string, unknown> = {}) {
  return parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 'T', init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', ...info },
      sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 0 }] }],
      ...fields,
    }),
  );
}

/** `[channel, beat, value, bmson]` of the events on matching channels, in event order (4/4 measures). */
function eventsOn(json: ReturnType<typeof parse>, pattern: RegExp) {
  return json.events
    .filter((event) => pattern.test(event.channel))
    .map((event) => [
      event.channel,
      event.measure * 4 + (4 * event.position[0]) / event.position[1],
      event.value,
      event.bmson,
    ]);
}

describe('KaleidBeat bmson event fields', () => {
  test('text_events become channel 99 with #TEXT definitions; the last on a pulse wins', () => {
    const json = parse({
      text_events: [
        { y: 0, text: 'Intro' },
        { y: 960, text: 'gone' },
        { y: 960, text: '' },
        { y: 1920, text: 'Intro' },
        { y: 2880 },
      ],
    });
    expect(json.resources.text).toEqual({ '01': 'Intro', '02': '' });
    expect(eventsOn(json, /^99$/)).toEqual([
      ['99', 0, '01', undefined],
      ['99', 4, '02', undefined],
      ['99', 8, '01', undefined],
    ]);
    expect(buildChartTextTimeline(json).cues.map((cue) => [cue.seconds, cue.text])).toEqual([
      [0, 'Intro'],
      [2, ''],
      [4, 'Intro'],
    ]);
  });

  test('judge_rank_events become #EXRANK changes on the judge_rank scale', () => {
    const json = parse({
      judge_rank_events: [
        { y: 960, judge_rank: 50 },
        { y: 1920, judge_rank: 0 },
      ],
    });
    expect(json.resources.exRank).toEqual({ '01': '50' });
    expect(eventsOn(json, /^A0$/)).toEqual([['A0', 4, '01', undefined]]);
    expect(resolveChart(json).judgeRank.changes).toMatchObject([{ seconds: 2, exRankValue: 50 }]);
  });

  test('speed_events become #SPEED keyframes, zero and negative rates included', () => {
    const json = parse({
      speed_events: [
        { y: 0, rate: 1 },
        { y: 480, rate: 0 },
        { y: 960, rate: -1 },
      ],
    });
    expect(json.resources.speed).toEqual({ '01': 1, '02': 0, '03': -1 });
    expect(eventsOn(json, /^SP$/)).toEqual([
      ['SP', 0, '01', undefined],
      ['SP', 2, '02', undefined],
      ['SP', 4, '03', undefined],
    ]);
  });

  test('potion_notes become F / G objects through the mode_hint lane map, with their exact recovery', () => {
    const json = parse(
      {
        potion_notes: [
          { x: 2, y: 480, recovery: 10 },
          { x: 10, y: 480, recovery: 2.5 },
          { x: 8, y: 0, recovery: 5000 },
          { x: 3, y: 0, recovery: 0 },
          { x: 3, y: 0 },
        ],
      },
      { mode_hint: 'beat-14k' },
    );
    expect(eventsOn(json, /^[FG]/)).toEqual([
      ['F6', 0, 'ZZ', { recovery: 5000 }],
      ['F2', 2, '0A', { recovery: 10 }],
      ['G2', 2, '03', { recovery: 2.5 }],
    ]);
    expect(resolveChart(json).potions.map((note) => [note.channel, note.beat, note.recovery])).toEqual([
      ['16', 0, 5000],
      ['12', 2, 10],
      ['22', 2, 2.5],
    ]);
  });

  test('dummy notes become H-O objects; a dummy long note is a J / K start and end with its own type', () => {
    const json = parse({
      dummy_notes: [
        { x: 4, y: 480, l: 0 },
        { x: 5, y: 480, l: 240, t: 3 },
        { x: 1, y: 0, l: 480 },
      ],
      dummy_mine_notes: [{ x: 6, y: 720 }],
      dummy_potion_notes: [{ x: 7, y: 720 }],
    });
    expect(eventsOn(json, /^[H-O]/)).toEqual([
      ['J1', 0, '01', undefined],
      ['H4', 2, '01', undefined],
      ['J1', 2, '01', undefined],
      ['J5', 2, '01', { t: 3 }],
      ['J5', 3, '01', undefined],
      ['L8', 3, '01', undefined],
      ['N9', 3, '01', undefined],
    ]);
    const resolved = resolveChart(json);
    expect(resolved.dummyNotes.map((note) => [note.kind, note.channel, note.beat, note.endBeat, note.lnMode])).toEqual([
      ['ln', '11', 0, 2, 1],
      ['tap', '14', 2, undefined, undefined],
      ['ln', '15', 2, 3, 3],
      ['mine', '18', 3, undefined, undefined],
      ['potion', '19', 3, undefined, undefined],
    ]);
    expect(resolved.notes).toHaveLength(1);
  });

  test('free_zone_channels become SG / SI zones beside the scratch, with their sound at each start', () => {
    const json = parse(
      {
        free_zone_channels: [
          {
            name: 'fz.wav',
            notes: [
              { x: 8, y: 960, l: 960 },
              { x: 16, y: 480 },
            ],
          },
          // No name: no sound. x 1 is no scratch lane, so it places nothing.
          {
            notes: [
              { x: 8, y: 2880, l: 240 },
              { x: 1, y: 0 },
            ],
          },
        ],
      },
      { mode_hint: 'beat-14k' },
    );
    expect(json.resources.wav['02']).toBe('fz.wav');
    expect(eventsOn(json, /^S[FGHI]$/)).toEqual([
      ['SI', 2, '01', undefined],
      ['SI', 3, '01', undefined],
      ['SG', 4, '01', undefined],
      ['SG', 8, '01', undefined],
      ['SG', 12, '01', undefined],
      ['SG', 13, '01', undefined],
    ]);
    expect(eventsOn(json, /^01$/).filter(([, , value]) => value === '02')).toEqual([
      ['01', 2, '02', { freeZoneSound: true }],
      ['01', 4, '02', { freeZoneSound: true }],
    ]);
    const zones = resolveChart(json)
      .notes.filter((note) => note.judgedZone === true)
      .map((note) => [note.channel, note.beat, note.endBeat]);
    expect(zones).toEqual([
      ['27', 2, 3],
      ['17', 4, 8],
      ['17', 12, 13],
    ]);
  });

  test('a bmson chart lists its free zones in the fingerprint as SG / SI objects', () => {
    const notes = createChartFingerprintDocument(
      parse({ free_zone_channels: [{ name: 'fz.wav', notes: [{ x: 8, y: 960, l: 960 }] }] }),
      { chartPath: undefined },
    ).notes;
    expect(notes.filter((note) => note.lane === 'SG')).toEqual([
      { m: '1', p: '0', lane: 'SG' },
      { m: '2', p: '0', lane: 'SG' },
    ]);
  });

  test('free zones that overlap or touch on one side are merged into one', () => {
    const json = parse({
      free_zone_channels: [
        {
          notes: [
            { x: 8, y: 0, l: 480 },
            { x: 8, y: 240, l: 480 },
          ],
        },
        {
          notes: [
            { x: 8, y: 720, l: 240 },
            { x: 8, y: 1920, l: 240 },
          ],
        },
      ],
    });
    expect(eventsOn(json, /^SG$/).map(([, beat]) => beat)).toEqual([0, 4, 8, 9]);
  });

  test('the fields stay in the unknown fields and survive the IR round trip', () => {
    const fields = {
      text_events: [{ y: 0, text: 'Intro' }],
      potion_notes: [{ x: 2, y: 480, recovery: 2.5 }],
      dummy_notes: [{ x: 5, y: 480, l: 240, t: 4 }],
    };
    const json = parse(fields);
    expect(json.bmson.extraFields).toMatchObject(fields);
    const reparsed = parseChart(JSON.stringify(json), 'json');
    expect(reparsed.events).toEqual(json.events);
    expect(reparsed.resources.text).toEqual(json.resources.text);
  });

  test('many distinct texts move the chart to base-62 keys', () => {
    const json = parse({ text_events: Array.from({ length: 1300 }, (_, index) => ({ y: index, text: `t${index}` })) });
    expect(json.idBase).toBe(62);
    expect(Object.keys(json.resources.text)).toHaveLength(1300);
  });
});

describe('countBmsonExtensionValues', () => {
  test('counts the distinct text, judge-rank and speed values', () => {
    expect(
      countBmsonExtensionValues({
        text_events: [
          { y: 0, text: 'a' },
          { y: 1, text: 'a' },
          { y: 2, text: 'b' },
        ],
        judge_rank_events: [
          { y: 0, judge_rank: 50 },
          { y: 0, judge_rank: -1 },
        ],
        speed_events: 'not a list',
      }),
    ).toEqual([2, 1, 0]);
    expect(countBmsonExtensionValues(null)).toEqual([0, 0, 0]);
  });
});

describe('countBmsonFreeZoneSounds', () => {
  test('counts the free zone channels that name a sound', () => {
    expect(
      countBmsonFreeZoneSounds({ free_zone_channels: [{ name: 'a.wav', notes: [] }, { name: '' }, {}, 'x'] }),
    ).toBe(1);
    expect(countBmsonFreeZoneSounds(undefined)).toBe(0);
  });
});

describe('listBmsonExtensionLaneNotes', () => {
  test('lists the lanes the potion and dummy fields use, without unusable entries', () => {
    expect(
      listBmsonExtensionLaneNotes({
        potion_notes: [
          { x: 2.7, y: 0, recovery: 1 },
          { x: 0, y: 0 },
        ],
        dummy_mine_notes: [
          { x: 3, y: -1 },
          { x: 4, y: 5 },
        ],
      }).map((channel) => channel.notes),
    ).toEqual([[{ x: 2, y: 0 }], [], [{ x: 4, y: 5 }], []]);
  });
});
