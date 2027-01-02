import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { resolveLNOBJLongNotes } from './long-notes.ts';
import { isLongNoteMode, resolveChartLongNoteMode } from './note-rules.ts';
import { resolveChart } from './resolved-chart.ts';

function event(measure: number, channel: string, value: string, bmsLineOrder?: number): BeMusicEvent {
  return { measure, channel, position: [0, 1], value, ...(bmsLineOrder === undefined ? {} : { bmsLineOrder }) };
}

function chart(events: BeMusicEvent[], bms: Partial<BeMusicJSON['bms']> = {}, lnMode?: number): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  if (lnMode !== undefined) json.metadata.lnMode = lnMode;
  Object.assign(json.bms, bms);
  json.events = events;
  return json;
}

const longNotes = (json: BeMusicJSON) =>
  resolveChart(json)
    .notes.filter((note) => note.kind === 'ln')
    .map((note) => [note.channel, note.beat, note.endBeat, note.lnMode]);

describe('#CNOBJ, #HCNOBJ and #HLNOBJ', () => {
  test('each ends a long note of its own mode, next to #LNOBJ notes of the chart mode', () => {
    const json = chart(
      [
        event(1, '11', '01'),
        event(2, '11', 'ZZ'),
        event(1, '12', '01'),
        event(2, '12', 'ZY'),
        event(1, '13', '01'),
        event(2, '13', 'ZX'),
        event(1, '14', '01'),
        event(2, '14', 'ZW'),
      ],
      { lnObjs: ['ZZ'], cnObjs: ['ZY'], hcnObjs: ['ZX'], hlnObjs: ['ZW'] },
    );
    expect(longNotes(json)).toEqual([
      ['11', 4, 8, 1],
      ['12', 4, 8, 2],
      ['13', 4, 8, 3],
      ['14', 4, 8, 4],
    ]);
    expect(resolveLNOBJLongNotes(json).startToMode.size).toBe(3);
  });

  test('the #LNOBJ notes follow #LNMODE and the others keep their own mode', () => {
    const json = chart(
      [event(1, '11', '01'), event(2, '11', 'ZZ'), event(1, '12', '01'), event(2, '12', 'ZW')],
      { lnObjs: ['ZZ'], hlnObjs: ['ZW'] },
      3,
    );
    expect(longNotes(json)).toEqual([
      ['11', 4, 8, 3],
      ['12', 4, 8, 4],
    ]);
  });

  test('an #LNOBJ end with a line order still ends its note under a note that has none, which it replaces', () => {
    const json = chart([event(1, '11', '01'), event(2, '11', '02'), event(2, '11', 'ZZ', 5)], {
      lnObjs: ['ZZ'],
    });
    expect(resolveChart(json).notes.map(({ kind, beat, endBeat }) => [kind, beat, endBeat])).toEqual([['ln', 4, 8]]);
  });

  test('a header names one end object, the last line replacing the others; an end object does not start a note', () => {
    const json = chart(
      [event(1, '11', '01'), event(2, '11', 'ZY'), event(3, '11', 'ZX'), event(4, '11', '02'), event(5, '11', 'ZX')],
      { cnObjs: ['ZY', 'ZX'] },
    );
    // `ZY` is an ordinary note again; the `ZX` at measure 3 ends the note it follows.
    expect(longNotes(json)).toEqual([
      ['11', 8, 12, 2],
      ['11', 16, 20, 2],
    ]);
    expect(resolveChart(json).notes.map((note) => [note.kind, note.beat])).toEqual([
      ['tap', 4],
      ['ln', 8],
      ['ln', 16],
    ]);
  });

  test('an id named by several headers is the #HLNOBJ, then the #HCNOBJ, the #CNOBJ and the #LNOBJ', () => {
    const events = [event(1, '11', '01'), event(2, '11', 'ZZ')];
    const mode = (bms: Parameters<typeof chart>[1]) => longNotes(chart(events, bms))[0]?.[3];
    expect(mode({ lnObjs: ['ZZ'], cnObjs: ['ZZ'] })).toBe(2);
    expect(mode({ lnObjs: ['ZZ'], cnObjs: ['ZZ'], hcnObjs: ['ZZ'] })).toBe(3);
    expect(mode({ hlnObjs: ['ZZ'], hcnObjs: ['ZZ'], cnObjs: ['ZZ'] })).toBe(4);
  });

  test('an ordinary object stacked on the end object is the release sound, whatever the line order', () => {
    for (const [endOrder, soundOrder] of [
      [1, 2],
      [2, 1],
    ]) {
      const end = event(2, '11', 'ZY', endOrder);
      const sound = event(2, '11', '05', soundOrder);
      const json = chart([event(1, '11', '01', 0), end, sound], { cnObjs: ['ZY'] });
      const resolved = resolveChart(json);
      expect(resolved.notes).toHaveLength(1);
      expect(resolved.notes[0]).toMatchObject({ kind: 'ln', endBeat: 8, lnMode: 2 });
      expect(resolved.notes[0]!.endSoundEvent?.value).toBe('05');
    }
  });

  test('an #LNOBJ end of a later line leaves the object it is stacked on a note', () => {
    const json = chart([event(1, '11', '01', 0), event(2, '11', '05', 1), event(2, '11', 'ZZ', 2)], { lnObjs: ['ZZ'] });
    expect(resolveChart(json).notes.map(({ kind, sampleKey }) => [kind, sampleKey])).toEqual([
      ['tap', '01'],
      ['tap', '05'],
    ]);
  });

  test('an object stacked on an #LNOBJ end of an earlier line is under the long note', () => {
    const json = chart([event(1, '11', '01', 0), event(2, '11', 'ZZ', 1), event(2, '11', '05', 2)], { lnObjs: ['ZZ'] });
    const resolved = resolveChart(json);
    expect(resolved.notes.map((note) => [note.kind, note.beat])).toEqual([['ln', 4]]);
  });

  test('a chart without them resolves as before', () => {
    const resolution = resolveLNOBJLongNotes(chart([event(1, '11', '01'), event(2, '11', 'ZZ')], { lnObjs: ['ZZ'] }));
    expect(resolution.startToEndBeat.size).toBe(1);
    expect(resolution.startToMode.size).toBe(0);
    expect(resolution.endSoundEvents.size).toBe(0);
  });
});

describe('long-note mode 4 (HLN)', () => {
  test('#LNMODE 4 and bmson ln_type 4 are chart modes', () => {
    expect(resolveChartLongNoteMode(chart([], {}, 4))).toBe(4);
    const bmson = createEmptyJSON('bmson');
    bmson.metadata.lnMode = 4;
    expect(resolveChartLongNoteMode(bmson)).toBe(4);
    expect(resolveChartLongNoteMode(chart([], {}, 5))).toBe(1);
  });

  test('isLongNoteMode accepts 1 to 4', () => {
    expect([0, 1, 2, 3, 4, 5, '4', undefined].map(isLongNoteMode)).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});
