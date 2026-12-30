import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { arrangeChartLanes } from '../lane-arrangement.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import { resolveChartModifiers } from './chart-modifiers.ts';
import { retireDummyNotes } from './dummy-notes.ts';
import { removeSessionMines } from './play-session-chart.ts';
import { resetPlayNotes } from './play-seek.ts';

// BPM 240: measure `n` starts at `n` s. Seven keys, so MIRROR has lanes to turn around.
const CHART = [
  '#BPM 240',
  '#00111:01',
  '#00112:01',
  '#00113:01',
  '#00114:01',
  '#00115:01',
  '#00118:01',
  '#00119:01',
  '#00116:01',
  '#001H1:01',
  '#002J2:01',
  '#004J2:01',
  '#002F3:0A',
  '#002D3:0A',
  '#003L4:01',
  '#003N5:01',
].join('\n');

function prepare(options: Parameters<typeof preparePlaybackChart>[1] = {}) {
  return preparePlaybackChart(resolveChart(parseChart(CHART, 'bms'), { playVariant: '7' }), options);
}

describe('KaleidBeat dummy notes and potions in a prepared chart', () => {
  test('dummy taps and long notes are drawn and not judged', () => {
    const prepared = prepare();
    expect(prepared.dummyNotes?.map((note) => [note.channel, note.seconds, note.endSeconds, note.dummy])).toEqual([
      ['11', 1, undefined, true],
      ['12', 2, 4, true],
    ]);
    expect(prepared.notes.some((note) => note.dummy === true)).toBe(false);
    expect(prepared.renderNotes.filter((note) => note.dummy === true)).toEqual(prepared.dummyNotes);
    expect(prepared.renderNotes.map((note) => note.beat)).toEqual(
      [...prepared.renderNotes].map((note) => note.beat).sort((left, right) => left - right),
    );
    expect(prepared.laneSoundNotes.some((note) => note.dummy === true)).toBe(false);
  });

  test('potions, dummy mines and dummy potions travel with the mines', () => {
    const marks = prepare().landmineNotes.map((mine) => [
      mine.channel,
      mine.seconds,
      mine.potion,
      mine.dummy,
      mine.silent,
    ]);
    expect(marks).toEqual([
      ['13', 2, undefined, undefined, undefined],
      ['13', 2, true, undefined, true],
      ['14', 3, undefined, true, true],
      ['15', 3, true, true, true],
    ]);
  });

  test('mine REMOVE keeps the potions and counts the real mines only', () => {
    const atPreparation = prepare({ mineModifier: 'REMOVE' });
    expect(atPreparation.landmineNotes.map((mine) => [mine.channel, mine.potion, mine.dummy])).toEqual([
      ['13', true, undefined],
      ['15', true, true],
    ]);
    const atSession = prepare();
    const mines = atSession.landmineNotes;
    atSession.modifiers = resolveChartModifiers({ mineModifier: 'REMOVE' });
    removeSessionMines(atSession);
    expect(atSession.landmineNotes).toBe(mines);
    expect(mines.map((mine) => [mine.channel, mine.potion, mine.dummy])).toEqual([
      ['13', true, undefined],
      ['15', true, true],
    ]);
    expect(atSession.mineModifierChangeCount).toBe(1);
  });

  test('a lane option moves the dummies with the notes', () => {
    const prepared = prepare();
    arrangeChartLanes(prepared, { selection: { random1P: 'MIRROR' }, randomSeed1P: '1', random: () => 0 });
    expect(prepared.dummyNotes?.map((note) => note.channel)).toEqual(['19', '18']);
    expect(prepared.landmineNotes.map((mine) => mine.channel)).toEqual(['15', '15', '14', '13']);
  });
});

describe('retireDummyNotes', () => {
  test('a dummy leaves at the judgment line, a dummy long note at its end', () => {
    const prepared = prepare();
    const [tap, long] = prepared.dummyNotes!;
    retireDummyNotes(prepared.dummyNotes, 0.99);
    expect([tap!.judged, long!.judged]).toEqual([false, false]);
    retireDummyNotes(prepared.dummyNotes, 1);
    expect([tap!.judged, tap!.visibleUntilBeat, long!.judged]).toEqual([true, undefined, false]);
    retireDummyNotes(prepared.dummyNotes, 2.5);
    expect([long!.judged, long!.visibleUntilBeat]).toEqual([true, long!.endBeat]);
  });

  test('a seek that clears the marks starts the list over', () => {
    const prepared = prepare();
    retireDummyNotes(prepared.dummyNotes, 10);
    resetPlayNotes(prepared);
    expect(prepared.dummyNotes!.map((note) => note.judged)).toEqual([false, false]);
    retireDummyNotes(prepared.dummyNotes, 1.5);
    expect(prepared.dummyNotes!.map((note) => note.judged)).toEqual([true, false]);
  });

  test('a chart without dummies has nothing to retire', () => {
    expect(() => retireDummyNotes(undefined, 1)).not.toThrow();
    expect(() => retireDummyNotes([], 1)).not.toThrow();
  });
});
