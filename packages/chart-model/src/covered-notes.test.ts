import { describe, expect, test } from 'vite-plus/test';
import { parseBMS, parseBmson, parseLRX, resolveBMSControlFlowWithDraws } from '../../chart-parser/src/index.ts';
import type { BeMusicJSON } from '../../chart-source/src/index.ts';
import {
  createChartFingerprintDocument,
  createPlayFingerprintDocument,
  drawRandomOutcomes,
  matchChartDocumentOutcome,
  resolveChart,
  type ResolveChartOptions,
} from './index.ts';

/*
 * A lane is held from the start of a long note to its end, so a note there is none: LR2 leaves a BMS object out with its
 * sound, and beatoraja plays a bmson note in the background.
 */

const bms = (...lines: string[]): BeMusicJSON => parseBMS(['#BPM 120', ...lines].join('\n'));

/** The judged notes as `sound start-end` in beats, and what sounds without a press. */
function played(json: BeMusicJSON, options?: ResolveChartOptions) {
  const { notes, sampleTriggers } = resolveChart(json, options);
  return {
    notes: notes.map(({ event, beat, endBeat }) =>
      endBeat === undefined ? `${event.value} ${beat}` : `${event.value} ${beat}-${endBeat}`,
    ),
    lane: sampleTriggers.filter(({ channel }) => channel !== '01').map(({ event }) => event.value),
    background: sampleTriggers.filter(({ channel }) => channel === '01').map(({ event }) => event.value),
  };
}

describe('BMS notes a long note covers', () => {
  test.each([
    { title: 'inside it', line: '#00111:0000BB00', notes: ['AA 4-8'] },
    { title: 'at its end', line: '#00211:BB', notes: ['AA 4-8'] },
    { title: 'after its end', line: '#00211:00BB', notes: ['AA 4-8', 'BB 10'] },
    { title: 'on another lane', line: '#00112:00BB', notes: ['AA 4-8', 'BB 6'] },
    { title: 'before it', line: '#00011:00BB', notes: ['BB 2', 'AA 4-8'] },
  ])('a tap $title', ({ line, notes }) => {
    const result = played(bms('#LNTYPE 1', '#00151:AA', '#00251:AA', line));
    expect(result.notes).toEqual(notes);
    // A covered object does not sound either.
    expect(result.lane.sort()).toEqual(notes.map((note) => note.slice(0, 2)).sort());
    expect(result.background).toEqual([]);
  });

  test('a tap at the start still sounds with the long note', () => {
    expect(played(bms('#LNTYPE 1', '#00151:AA', '#00251:AA', '#00111:BB'))).toEqual({
      notes: ['AA 4-8'],
      lane: ['BB', 'AA'],
      background: [],
    });
  });

  test('a #LNOBJ long note inside a 5x one', () => {
    const json = bms('#LNTYPE 1', '#LNOBJ ZZ', '#00151:AA', '#00351:AA', '#00211:BB00ZZ00', '#00411:CC');
    expect(played(json)).toEqual({ notes: ['AA 4-12', 'CC 16'], lane: ['AA', 'CC'], background: [] });
  });

  test('a 5x long note that starts inside a #LNOBJ one', () => {
    // The `5x` start stands between the two `1x` objects, so `ZZ` ends the `5x` note.
    const json = bms('#LNTYPE 1', '#LNOBJ ZZ', '#00111:AA', '#00151:00BB', '#00211:ZZ', '#00311:CC');
    expect(played(json).notes).toEqual(['AA 4', 'BB 6-8', 'CC 12']);
  });

  test('a note right after an #LNTYPE 2 run, which holds no object at its end', () => {
    const json = bms('#LNTYPE 2', '#00151:AAAA0000', '#00111:00BBCC00');
    expect(played(json).notes).toEqual(['AA 4-6', 'CC 6']);
  });

  test('a FREE ZONE covers nothing', () => {
    expect(played(bms('#00116:01', '#00117:AABB0000')).notes).toEqual(['01 4', 'AA 4-5', 'BB 5-6']);
  });

  test('stay with keepCoveredNotes, as before they were left out', () => {
    const json = bms('#LNTYPE 1', '#00151:AA', '#00251:AA', '#00111:0000BB00', '#00211:CC');
    expect(played(json)).toEqual({ notes: ['AA 4-8'], lane: ['AA'], background: [] });
    expect(played(json, { keepCoveredNotes: true })).toEqual({
      notes: ['AA 4-8', 'BB 6', 'CC 8'],
      lane: ['AA', 'BB', 'CC'],
      background: [],
    });
  });
});

describe('bmson notes a long note covers', () => {
  type Note = readonly [y: number, l: number];
  /** One sound channel per list, all on the first key. */
  const bmson = (...channels: Note[][]): BeMusicJSON =>
    parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 1 },
        sound_channels: channels.map((notes, index) => ({
          name: `${index}.wav`,
          notes: notes.map(([y, l]) => ({ x: 1, y, l, c: false })),
        })),
      }),
    );

  test.each<{ title: string; channels: Note[][]; notes: string[]; background: string[] }>([
    { title: 'a tap inside', channels: [[[4, 4]], [[6, 0]]], notes: ['01 4-8'], background: ['02'] },
    { title: 'a tap at the end', channels: [[[4, 4]], [[8, 0]]], notes: ['01 4-8'], background: ['02'] },
    { title: 'a tap after the end', channels: [[[4, 4]], [[9, 0]]], notes: ['01 4-8', '02 9'], background: [] },
    { title: 'a long note from its end on', channels: [[[4, 4]], [[8, 4]]], notes: ['01 4-8'], background: ['02'] },
    { title: 'a tap of an earlier channel', channels: [[[6, 0]], [[4, 4]]], notes: ['01 6'], background: ['02'] },
    {
      title: 'a tap of an earlier channel at its end',
      channels: [[[8, 0]], [[4, 4]]],
      notes: ['01 8'],
      background: ['02'],
    },
    {
      title: 'a note under a long note that was not placed',
      channels: [[[6, 0]], [[4, 4]], [[5, 0]]],
      notes: ['03 5', '01 6'],
      background: ['02'],
    },
    {
      title: 'notes of one channel',
      channels: [
        [
          [4, 4],
          [6, 0],
          [10, 0],
        ],
      ],
      notes: ['01 4-8', '01 10'],
      background: ['01'],
    },
  ])('$title', ({ channels, notes, background }) => {
    const result = played(bmson(...channels));
    expect(result.notes).toEqual(notes);
    expect(result.background).toEqual(background);
  });

  test('are listed in coveredBmsonEvents, and stay notes with keepCoveredNotes', () => {
    const json = bmson([[4, 4]], [[6, 0]]);
    expect([...resolveChart(json).coveredBmsonEvents].map(({ value }) => value)).toEqual(['02']);
    expect(resolveChart(json, { keepCoveredNotes: true }).coveredBmsonEvents.size).toBe(0);
    expect(played(json, { keepCoveredNotes: true })).toEqual({
      notes: ['01 4-8', '02 6'],
      lane: ['01', '02'],
      background: [],
    });
  });

  test('a layered sound at the start stays on the note', () => {
    const { notes, coveredBmsonEvents } = resolveChart(bmson([[4, 4]], [[4, 4]]));
    expect(notes.map(({ soundEvents }) => soundEvents?.map(({ value }) => value))).toEqual([['01', '02']]);
    expect(coveredBmsonEvents.size).toBe(0);
  });
});

test('an LRX chart keeps a note inside a long note', () => {
  const json = parseLRX({
    lrs: `<?xml version="1.0"?><lrs><information rank="2" total="300"/><sound id="0" filename="a.wav"/><n c="301" s="0" p="120"/><n c="2" s="480" e="960" p="0"/><n c="2" s="720" p="0"/></lrs>`,
  });
  expect(resolveChart(json).notes).toHaveLength(2);
});

describe('fingerprints', () => {
  const OPTIONS = { chartPath: undefined };
  const play = (json: BeMusicJSON) => createPlayFingerprintDocument(json, OPTIONS);

  test('a covered note is not in the document', () => {
    const longNote = ['#LNTYPE 1', '#00151:AA', '#00251:AA'];
    expect(play(bms(...longNote, '#00111:0000BB00'))).toEqual(play(bms(...longNote)));
    expect(play(bms(...longNote, '#00211:00BB'))).not.toEqual(play(bms(...longNote)));
  });

  const branch = (...lines: string[]): string[] => ['#RANDOM 2', '#IF 1', ...lines, '#ENDIF', '#ENDRANDOM'];
  const tap = '#00111:0000BB00';

  // The notes of the outcomes 1-1, 1-2, 2-1 and 2-2, or 1 and 2 with one `#RANDOM`.
  test.each([
    { title: 'the long note is in a branch', lines: [tap, ...branch('#00151:AA', '#00251:AA')], counts: [1, 1] },
    { title: 'the tap is in a branch', lines: ['#00151:AA', '#00251:AA', ...branch(tap)], counts: [1, 1] },
    {
      title: 'each is in a branch of its own',
      lines: [...branch('#00151:AA', '#00251:AA'), ...branch(tap)],
      counts: [1, 1, 1, 0],
    },
    {
      title: 'a branch ends the long note before the tap of another',
      lines: ['#00151:AA', '#00251:AA', ...branch('#00151:00AA0000'), ...branch(tap)],
      counts: [3, 2, 1, 1],
    },
  ])('every outcome is one of the chart’s when $title', ({ lines, counts }) => {
    const json = bms('#LNTYPE 1', ...lines);
    const document = createChartFingerprintDocument(json, OPTIONS);
    const outcomes = counts.map((_, index) => {
      const draws = counts.length === 2 ? [index] : [index >> 1, index & 1];
      return play(
        resolveBMSControlFlowWithDraws(
          json,
          drawRandomOutcomes(json, () => draws.shift()! * 0.9),
        ),
      );
    });
    expect(outcomes.map(({ notes }) => notes.length)).toEqual(counts);
    expect(outcomes.map((outcome) => matchChartDocumentOutcome(document, outcome))).toEqual(
      counts.map(() => 'outcome'),
    );
  });
});
