import { createEmptyJSON, type BeMusicEvent } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { toTimedPlayableNote, type TimedPlayableNote } from '../playable-notes.ts';
import { collectZoneInnerNotes, linkJudgedZones, moveJudgedZoneNotes, relinkZoneInnerNotes } from './judged-zones.ts';

function event(measure: number, channel: string, position: [number, number] = [0, 1]): BeMusicEvent {
  return { measure, channel, position, value: '01' };
}

/** BPM 240: measure `n` starts at `n` s. */
function prepare(events: BeMusicEvent[], active = ['17', '27'], change?: (note: TimedPlayableNote) => void) {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.events = events;
  const notes = resolveChart(json).notes.map(toTimedPlayableNote);
  for (const note of notes) change?.(note);
  const activeFreeZoneChannels = new Set(active);
  const scorableNotes = notes.filter((note) => !activeFreeZoneChannels.has(note.channel));
  const chart = { notes, scorableNotes, activeFreeZoneChannels };
  linkJudgedZones(chart);
  return chart;
}

/** Makes the tap at 2 s one of a branch not in play, which its branch has in a zone. */
function hideTap(note: TimedPlayableNote): void {
  if (note.channel === '16' && note.seconds === 2) Object.assign(note, { conditionalHidden: true, zoneInner: true });
}

const describeNote = (note: TimedPlayableNote) => `${note.channel}@${note.seconds}${note.zone ? ' zone' : ''}`;

describe('linkJudgedZones', () => {
  test('a zone becomes one silent note of its scratch lane at its end, and its taps leave the judged notes', () => {
    const chart = prepare([
      event(1, '11'),
      event(2, 'SG'),
      event(2, '16'),
      event(3, '16'),
      event(4, '16'),
      event(4, 'SG'),
      event(5, '16'),
    ]);
    expect(chart.scorableNotes.map(describeNote)).toEqual(['11@1', '16@4 zone', '16@5']);
    const zone = chart.scorableNotes[1]!;
    expect(zone.soundEvents).toEqual([]);
    expect(zone.zone!.column).toMatchObject({ channel: '17', seconds: 2, endSeconds: 4 });
    expect(zone.zone!.inner.map((note) => note.seconds)).toEqual([2, 3, 4]);
    expect(collectZoneInnerNotes(chart.scorableNotes).map((note) => note.seconds)).toEqual([2, 3, 4]);
    // The column and the inner notes stay among the notes that are drawn and sounded.
    expect(chart.notes).toHaveLength(6);
  });

  test('a chart without judged zones is left untouched', () => {
    const chart = prepare([event(1, '11'), event(2, '17'), event(2, '16')]);
    expect(chart.scorableNotes.map(describeNote)).toEqual(['11@1', '16@2']);
    expect(collectZoneInnerNotes(chart.scorableNotes)).toEqual([]);
  });

  test('a tap inside two zones belongs to the one that starts first', () => {
    const chart = prepare([event(1, 'SF'), event(1, 'SG', [1, 8]), event(1, '16', [3, 16]), event(2, 'SG')]);
    const zones = chart.scorableNotes.filter((note) => note.zone !== undefined);
    expect(zones.map((note) => [note.zone!.column.seconds, note.zone!.inner.length])).toEqual([
      [1, 1],
      [1.125, 0],
    ]);
  });

  test('linking again after the lanes moved follows them and keeps the zone notes', () => {
    const chart = prepare([event(1, 'SF'), event(1, '16'), event(2, 'SH'), event(2, '26')]);
    const before = chart.scorableNotes.filter((note) => note.zone !== undefined);
    expect(before.map(describeNote)).toEqual(['16@1.25 zone', '26@2.25 zone']);
    // DP FLIP swaps the sides.
    for (const note of chart.notes) note.channel = `${note.channel[0] === '1' ? '2' : '1'}${note.channel[1]}`;
    linkJudgedZones(chart);
    const after = chart.scorableNotes.filter((note) => note.zone !== undefined);
    expect(after.map(describeNote)).toEqual(['26@1.25 zone', '16@2.25 zone']);
    expect(after[0]).toBe(before[0]);
    expect(after.map((note) => note.zone!.inner.map((inner) => inner.channel))).toEqual([['26'], ['16']]);
    expect(chart.scorableNotes).toHaveLength(2);
  });

  test('a tap that left the zone lane is judged on its own again', () => {
    const chart = prepare([event(1, 'SF'), event(1, '16')]);
    chart.notes.find((note) => note.channel === '16')!.channel = '13';
    linkJudgedZones(chart);
    expect(chart.scorableNotes.map(describeNote)).toEqual(['13@1', '16@1.25 zone']);
    expect(chart.scorableNotes[1]!.zone!.inner).toEqual([]);
  });

  test('a tap of a branch not in play waits where no zone has it', () => {
    const events = [event(1, 'SF'), event(2, '16'), event(3, '16')];
    const chart = prepare(events, ['17', '27'], hideTap);
    expect(chart.scorableNotes.map(describeNote)).toEqual(['16@1.25 zone', '16@3']);
    const { inner, waiting } = chart.scorableNotes[0]!.zone!;
    expect([inner, waiting].map((taps) => taps?.map(({ seconds }) => seconds))).toEqual([[], [2]]);
    // Whoever visits the taps of the zones visits it too.
    expect(collectZoneInnerNotes(chart.scorableNotes).map(({ seconds }) => seconds)).toEqual([2]);
  });

  test('the note of a zone not in play is not in play either', () => {
    const chart = prepare([event(1, 'SF'), event(2, 'SF')], ['17', '27'], (note) => {
      if (note.seconds === 2) note.conditionalHidden = true;
    });
    expect(chart.scorableNotes.map(({ conditionalHidden }) => conditionalHidden)).toEqual([undefined, true]);
  });

  test('a lane mode without a FREE ZONE column has no zone', () => {
    const chart = prepare([event(1, 'SF'), event(1, '16')], []);
    expect(chart.scorableNotes.some((note) => note.zone !== undefined)).toBe(false);
  });
});

describe('relinkZoneInnerNotes', () => {
  // A zone from 1 s to 2 s and one from 1.125 s to 1.625 s, with taps at 1 s, 1.1875 s and 1.5 s.
  const prepareTwoZones = () => {
    const chart = prepare([
      event(1, 'SG'),
      event(2, 'SG'),
      event(1, 'SF', [1, 8]),
      event(1, '16'),
      event(1, '16', [3, 16]),
      event(1, '16', [1, 2]),
    ]);
    const zones = chart.scorableNotes.filter((note) => note.zone !== undefined);
    const [first, second] = zones.sort((left, right) => left.zone!.column.seconds - right.zone!.column.seconds);
    return { ...chart, first: first!, second: second! };
  };
  const innerSeconds = (zone: TimedPlayableNote) => zone.zone!.inner.map(({ seconds }) => seconds);

  test('leaves the taps where they are while the zones they are in are in play', () => {
    const { scorableNotes, first, second } = prepareTwoZones();
    const inner = first.zone!.inner;
    relinkZoneInnerNotes(scorableNotes);
    expect(first.zone!.inner).toBe(inner);
    expect(innerSeconds(first)).toEqual([1, 1.1875, 1.5]);
    expect(innerSeconds(second)).toEqual([]);
  });

  test('gives the taps of a zone that left the play to the one in play they are in', () => {
    const { scorableNotes, first, second } = prepareTwoZones();
    first.conditionalHidden = true;
    first.zone!.inner[2]!.judged = true;
    relinkZoneInnerNotes(scorableNotes);
    // The tap at 1 s is in no other zone, and the one at 1.5 s is judged.
    expect(innerSeconds(first)).toEqual([1, 1.5]);
    expect(innerSeconds(second)).toEqual([1.1875]);
    // They go back once the zone that starts first is in play again.
    delete first.conditionalHidden;
    relinkZoneInnerNotes(scorableNotes);
    expect(innerSeconds(first)).toEqual([1, 1.1875, 1.5]);
  });

  test('gives a tap that waits to the zone a branch puts around it', () => {
    const events = [event(1, 'SF'), event(2, '16')];
    const { scorableNotes } = prepare(events, ['17', '27'], hideTap);
    const zone = scorableNotes[0]!;
    const [tap] = zone.zone!.waiting!;
    // The branch with the tap alone does not put it in a zone.
    delete tap!.conditionalHidden;
    relinkZoneInnerNotes(scorableNotes);
    expect([zone.zone!.inner, zone.zone!.waiting]).toEqual([[], [tap]]);
    // One that moves the end of the zone behind it does.
    zone.zone!.column.endSeconds = 3;
    moveJudgedZoneNotes(scorableNotes);
    relinkZoneInnerNotes(scorableNotes);
    expect([zone.zone!.inner, zone.zone!.waiting]).toEqual([[tap], []]);
  });
});
