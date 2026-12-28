import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '../../chart-parser/src/index.ts';
import { collectSampleTriggers, resolveChart } from './index.ts';

const HEADER = ['#PLAYER 1', '#BPM 120', ...['AA', 'BB', 'CC', 'DD', 'EE', 'FF'].map((id) => `#WAV${id} ${id}.wav`)];

function chart(...lines: string[]) {
  return parseBMS([...HEADER, ...lines].join('\n'));
}

/** `[sound, beat, end beat]` of every judged note, in play order. */
function notes(...lines: string[]) {
  return resolveChart(chart(...lines)).notes.map((note) => [note.event.value, note.beat, note.endBeat]);
}

/** `sound@beat` of everything that sounds when the chart is played or rendered. */
function sounds(...lines: string[]): string[] {
  const sounded = collectSampleTriggers(chart(...lines)).map((trigger) => `${trigger.sampleKey}@${trigger.beat}`);
  return sounded.sort();
}

describe('5x / 6x objects at one position', () => {
  test('two are a start and an end, so the objects after them keep their part', () => {
    expect(notes('#LNTYPE 1', '#00151:AA00CC00', '#00151:BB000000', '#00251:DD00EE00')).toEqual([
      ['AA', 4, undefined],
      ['CC', 6, 8],
      ['EE', 10, undefined],
    ]);
  });
});

describe('an #LNOBJ object at the position of a 5x object', () => {
  test('ends no note, on whichever grid each of them is written', () => {
    const base = ['#LNTYPE 1', '#LNOBJ ZZ', '#00111:BB', '#00151:00AA', '#00251:AA'];
    const expected = [
      ['BB', 4, undefined],
      ['AA', 6, 8],
    ];
    expect(notes(...base, '#00111:00ZZ')).toEqual(notes(...base, '#00111:0000ZZ00'));
    expect(notes(...base, '#00111:0000ZZ00').slice(0, 1)).toEqual(expected.slice(0, 1));
    expect(notes(...base, '#00111:0000ZZ00')).toContainEqual(expected[1]);
  });
});

describe('a 5x start that an #LNOBJ object ends', () => {
  test('is one long note', () => {
    expect(notes('#LNTYPE 1', '#LNOBJ ZZ', '#00151:AA', '#00211:ZZ')).toEqual([['AA', 4, 8]]);
    expect(sounds('#LNTYPE 1', '#LNOBJ ZZ', '#00151:AA', '#00211:ZZ')).toEqual(['AA@4']);
  });

  test('ends there even when a 5x object follows, which starts the next note', () => {
    expect(
      notes('#LNTYPE 1', '#LNOBJ ZZ', '#00151:AA', '#00211:ZZ', '#00351:BB', '#00451:BB', '#00551:CC', '#00611:ZZ'),
    ).toEqual([
      ['AA', 4, 8],
      ['BB', 12, 16],
      ['CC', 20, 24],
    ]);
  });

  test('ends at the 5x object when both share the position', () => {
    expect(notes('#LNTYPE 1', '#LNOBJ ZZ', '#00151:AA', '#00211:ZZ', '#00251:AA', '#00351:BB')).toEqual([
      ['AA', 4, 8],
      ['ZZ', 8, undefined],
      ['BB', 12, undefined],
    ]);
  });

  test('is left alone when an ordinary note comes first', () => {
    expect(notes('#LNTYPE 1', '#LNOBJ ZZ', '#00151:AA', '#00211:BB', '#00311:ZZ')).toEqual([
      ['AA', 4, undefined],
      ['BB', 8, 12],
    ]);
  });
});

describe('an #LNOBJ object with no note to end', () => {
  test('is an ordinary note that the next one ends, and only the start sounds', () => {
    const lines = ['#LNOBJ ZZ', '#WAVZZ zz.wav', '#00111:AA00ZZ00', '#00211:ZZ00ZZ00', '#00311:ZZ00BB00'];
    expect(notes(...lines)).toEqual([
      ['AA', 4, 6],
      ['ZZ', 8, 10],
      ['ZZ', 12, undefined],
      ['BB', 14, undefined],
    ]);
    expect(sounds(...lines)).toEqual(['AA@4', 'BB@14', 'ZZ@12', 'ZZ@8']);
  });

  test('after a 5x note leaves the note before that one a tap', () => {
    const lines = ['#LNTYPE 1', '#LNOBJ ZZ', '#00111:AA', '#00251:BB00BB00', '#00311:ZZ'];
    expect(notes(...lines)).toEqual([
      ['AA', 4, undefined],
      ['BB', 8, 10],
      ['ZZ', 12, undefined],
    ]);
  });
});

describe('sample triggers of replaced objects', () => {
  test('a lane object a later line replaces does not sound', () => {
    expect(notes('#00111:AA', '#00111:BB')).toEqual([['BB', 4, undefined]]);
    expect(sounds('#00111:AA', '#00111:BB')).toEqual(['BB@4']);
  });

  test('an object the end of a long note replaces does not sound, whatever the other lanes hold', () => {
    const lines = ['#LNOBJ ZZ', '#00111:AA00', '#00111:00BB', '#00111:00ZZ'];
    expect(notes(...lines)).toEqual([['AA', 4, 6]]);
    expect(sounds(...lines)).toEqual(['AA@4']);
    expect(sounds(...lines, '#00112:CC', '#00112:DD')).toEqual(['AA@4', 'DD@4']);
  });

  test('a note under the start of a 5x note sounds in the background when its sound differs', () => {
    expect(sounds('#LNTYPE 1', '#00111:BB', '#00151:AA00CC00')).toEqual(['AA@4', 'BB@4']);
  });

  test('background objects at one position all sound', () => {
    expect(sounds('#00101:AA', '#00101:BB')).toEqual(['AA@4', 'BB@4']);
  });
});
