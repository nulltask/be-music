import { describe, expect, test } from 'vite-plus/test';
import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '../../chart-source/src/index.ts';
import {
  countScoredNotes,
  detectFootPedal,
  isCountedNote,
  isFreeZoneChannel,
  isHeldLongNote,
  isInvisibleNoteChannel,
  resolveChart,
  resolveChartTotal,
} from './index.ts';

function event(measure: number, channel: string, value: string, position: [number, number] = [0, 1]): BeMusicEvent {
  return { measure, channel, position, value };
}

function bmsChart(events: BeMusicEvent[]): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.events = events;
  return json;
}

describe('resolveChart', () => {
  test('resolves taps, #LNOBJ long notes, mines and invisible objects onto their lanes', () => {
    const json = bmsChart([
      event(1, '11', '01'),
      event(1, '12', '02'),
      event(2, '12', 'ZZ'),
      event(1, 'D3', '0A'),
      event(1, '34', '03'),
    ]);
    json.bms.lnObjs = ['ZZ'];
    json.metadata.lnMode = 2;
    const resolved = resolveChart(json);
    expect(resolved.notes).toEqual([
      expect.objectContaining({ kind: 'tap', channel: '11', beat: 4, seconds: 2, sampleKey: '01' }),
      expect.objectContaining({ kind: 'ln', channel: '12', beat: 4, endBeat: 8, endSeconds: 4, lnMode: 2 }),
    ]);
    expect(resolved.mines).toEqual([
      expect.objectContaining({ kind: 'mine', channel: '13', seconds: 2, sampleKey: '0A', damage: 10 }),
    ]);
    expect(resolved.invisibleNotes).toEqual([
      expect.objectContaining({ kind: 'invisible', channel: '14', seconds: 2, sampleKey: '03' }),
    ]);
    expect(resolved.lnMode).toBe(2);
    expect(resolved.lastNoteSeconds).toBe(4);
  });

  test('keeps one judged note per lane and position and reports the shadowed keysounds', () => {
    const resolved = resolveChart(bmsChart([event(0, '11', '02'), event(0, '11', '01'), event(0, '11', '01')]));
    expect(resolved.notes.map((note) => note.sampleKey)).toEqual(['01']);
    expect(resolved.shadowedNotes.map((note) => note.sampleKey)).toEqual(['02']);
  });

  test('drops the mines a note of their lane takes the place of', () => {
    const json = bmsChart([
      event(1, '11', '01'),
      event(1, 'D1', '0A'),
      event(1, 'D2', '0A'),
      event(2, '53', '01'),
      event(2, 'D3', '01'),
      event(2, 'D3', '02', [1, 2]),
      event(3, '53', '01'),
      event(3, 'D3', '03'),
      event(3, 'D3', '04', [1, 192]),
    ]);
    json.bms.lnType = 1;
    const mines = resolveChart(json).mines.map(({ channel, beat, damage }) => [channel, beat, damage]);
    expect(mines).toEqual([
      ['12', 4, 10],
      ['13', 12 + 4 / 192, 4],
    ]);
  });

  test('keeps every mine with keepCoveredMines', () => {
    const json = bmsChart([
      { channel: '11', measure: 0, position: [0, 4], value: '01' },
      { channel: 'D1', measure: 0, position: [0, 4], value: '0A' },
      { channel: 'D2', measure: 0, position: [1, 4], value: '0B' },
      { channel: 'D2', measure: 0, position: [1, 4], value: '0C' },
    ]);
    const damageOf = (keepCoveredMines?: boolean) =>
      resolveChart(json, { keepCoveredMines }).mines.map(({ channel, damage }) => [channel, damage]);
    expect(damageOf(true)).toEqual([
      ['11', 10],
      ['12', 11],
      ['12', 12],
    ]);
    expect(damageOf()).toEqual([['12', 11]]);
  });

  test('keeps the mine of the first line at one position', () => {
    const at = (value: string, bmsLineOrder: number): BeMusicEvent => ({ ...event(1, 'D1', value), bmsLineOrder });
    for (const events of [
      [at('0A', 2), at('05', 7)],
      [at('05', 7), at('0A', 2)],
    ])
      expect(resolveChart(bmsChart(events)).mines.map(({ damage }) => damage)).toEqual([10]);
  });

  test('drops a mine on a FREE ZONE note, but not one under its tail', () => {
    const mines = resolveChart(
      bmsChart([event(0, '16', '01'), event(1, '17', '01'), event(1, 'D7', '01'), event(1, 'D7', '02', [1, 8])]),
    ).mines;
    expect(mines.map(({ channel, beat }) => [channel, beat])).toEqual([['17', 4.5]]);
  });

  test('gives FREE ZONE notes their fixed tail only in the That-Which-Must-Not-Be-Named families', () => {
    const json = bmsChart([event(0, '11', '01'), event(0, '16', '01'), event(0, '17', '01')]);
    expect(resolveChart(json).notes.find((note) => note.channel === '17')).toMatchObject({
      kind: 'ln',
      freeZone: true,
      endBeat: 1,
    });
    // Under POPN-9 (`.pms`) channel 17 is an ordinary key.
    const popn = resolveChart(json, { chartPath: 'chart.pms' });
    expect(popn.playVariant).toBe('9');
    expect(popn.notes.find((note) => note.channel === '17')).toMatchObject({ kind: 'tap' });
  });

  test('sounds the notes it judges where 17 is an ordinary key: a long note in place of a tap of its sample', () => {
    const json = bmsChart([event(0, '17', '02'), event(0, '57', '02'), event(0, '57', '02', [1, 2])]);
    json.bms.lnType = 1;
    const sounded = (options: Parameters<typeof resolveChart>[1]) => {
      const { notes, sampleTriggers } = resolveChart(json, options);
      return [notes.map((note) => note.event.channel), sampleTriggers.map((trigger) => trigger.channel)];
    };
    // As a FREE ZONE, the object on 17 holds the place.
    expect(sounded({ playVariant: '7' })).toEqual([['17'], ['17']]);
    expect(sounded({ chartPath: 'chart.pms' })).toEqual([['57'], ['57']]);
    expect(sounded({ playVariant: '24' })).toEqual([['57'], ['57']]);
  });

  test('countScoredNotes counts the resolved notes without FREE ZONE ones, with the variant that decided it', () => {
    const json = bmsChart([event(0, '11', '01'), event(0, '16', '01'), event(0, '17', '01'), event(1, '51', '02')]);
    json.events.push(event(2, '51', '02'));
    const scored = (options: Parameters<typeof countScoredNotes>[1]) => {
      const resolved = resolveChart(json, options);
      return {
        notes: resolved.notes.filter((note) => note.freeZone !== true).length,
        playVariant: resolved.playVariant,
      };
    };
    // That-Which-Must-Not-Be-Named 7 KEY: `17` is FREE ZONE and not scored; the `51` pair is one long note.
    expect(countScoredNotes(json, { inferBmsLNTypeWhenMissing: true })).toEqual(
      scored({ inferBmsLNTypeWhenMissing: true }),
    );
    expect(countScoredNotes(json, { inferBmsLNTypeWhenMissing: true }).notes).toBe(3);
    // POPN 9 (`.pms`): `17` is an ordinary key and counts.
    expect(countScoredNotes(json, { chartPath: 'chart.pms', inferBmsLNTypeWhenMissing: true })).toEqual({
      notes: 4,
      playVariant: '9',
    });
    // A variant the host decided wins over the chart's.
    expect(countScoredNotes(json, { playVariant: '9' }).playVariant).toBe('9');
  });

  test('takes the play variant from the host when given', () => {
    const resolved = resolveChart(bmsChart([event(0, '11', '01')]), { playVariant: '14' });
    expect(resolved.playVariant).toBe('14');
    expect(resolved.layouts.map((layout) => layout.id)).toEqual(['14']);
  });

  test('reads bmson long notes with the per-note type over info.ln_type', () => {
    const json = createEmptyJSON('bmson');
    json.metadata.bpm = 120;
    json.bmson.info.resolution = 240;
    json.metadata.lnMode = 2;
    json.events = [
      { measure: 0, channel: '11', position: [0, 1], value: '01', bmson: { l: 480 } },
      { measure: 0, channel: '12', position: [0, 1], value: '01', bmson: { l: 240, t: 3 } },
    ];
    const resolved = resolveChart(json);
    expect(resolved.notes.map((note) => [note.channel, note.endBeat, note.lnMode])).toEqual([
      ['11', 2, 2],
      ['12', 1, 3],
    ]);
    // The bmson default.
    expect(resolved.total).toEqual({ value: 100, unit: 'percent' });
  });

  test('collects the judge-rank inputs and TOTAL as authored', () => {
    const json = bmsChart([event(1, 'A0', '01')]);
    json.metadata.rank = { value: 3, unit: 'index' };
    json.metadata.total = { value: 300, unit: 'absolute' };
    json.bms.defExRank = 120;
    json.resources.exRank['01'] = '50';
    const resolved = resolveChart(json);
    expect(resolved.judgeRank).toEqual({
      rank: 3,
      exRank: 120,
      changes: [{ seconds: 2, exRankValue: 50, event: json.events[0] }],
    });
    expect(resolved.total).toEqual({ value: 300, unit: 'absolute' });
  });

  test('reads a rank and a TOTAL by their units, in a chart of either format', () => {
    for (const sourceFormat of ['bms', 'bmson'] as const) {
      const json = createEmptyJSON(sourceFormat);
      json.metadata.rank = { value: 80, unit: 'percent' };
      json.metadata.total = { value: 150, unit: 'percent' };
      expect(resolveChart(json).judgeRank).toEqual({ exRank: 80, changes: [] });
      expect(resolveChart(json).total).toEqual({ value: 150, unit: 'percent' });
      json.metadata.rank = { value: 1, unit: 'index' };
      json.metadata.total = { value: 260, unit: 'absolute' };
      expect(resolveChart(json).judgeRank).toEqual({ rank: 1, changes: [] });
      expect(resolveChart(json).total).toEqual({ value: 260, unit: 'absolute' });
    }
  });

  test('a chart without a TOTAL has the default of its format', () => {
    expect(resolveChartTotal(createEmptyJSON('bms'))).toEqual({ unit: 'absolute' });
    expect(resolveChartTotal(createEmptyJSON('bmson'))).toEqual({ value: 100, unit: 'percent' });
    const invalid = createEmptyJSON('bmson');
    invalid.metadata.total = { value: Number.NaN, unit: 'percent' };
    expect(resolveChartTotal(invalid)).toEqual({ value: 100, unit: 'percent' });
  });

  test('lists bar lines unless the chart suppresses them', () => {
    const json = bmsChart([event(1, '11', '01')]);
    json.measures = [{ index: 0, length: 0.5 }];
    // One line per measure start, 0..1 — none after the last measure.
    expect(resolveChart(json).barLines).toEqual([0, 2]);
    json.bmson.barLines = 0;
    const suppressed = resolveChart(json);
    expect(suppressed.barLinesSuppressed).toBe(true);
    expect(suppressed.barLines).toEqual([]);
  });

  test('collects sample triggers, SCROLL / SPEED keyframes and BGA cues', () => {
    const json = bmsChart([event(0, '01', '01'), event(0, '04', '02'), event(1, 'SC', '01'), event(1, 'SP', '01')]);
    json.resources.wav['01'] = 'bgm.wav';
    json.resources.scroll['01'] = 0.5;
    json.resources.speed['01'] = 2;
    const resolved = resolveChart(json);
    expect(resolved.sampleTriggers.map((trigger) => [trigger.channel, trigger.samplePath])).toEqual([
      ['01', 'bgm.wav'],
    ]);
    expect(resolved.scroll).toEqual([{ beat: 4, speed: 0.5 }]);
    expect(resolved.speed).toEqual([{ beat: 4, speed: 2 }]);
    expect(resolved.bga.base).toEqual([{ seconds: 0, key: '02' }]);
  });

  test('records the draws and flags control flow left on the chart', () => {
    const json = bmsChart([event(0, '11', '01')]);
    const draws = [{ command: 'RANDOM' as const, range: 2, value: 1 }];
    const resolved = resolveChart(json, { randomDraws: draws });
    expect(resolved.randomDraws).toBe(draws);
    expect(resolved.hasUnresolvedControlFlow).toBe(false);
    json.bms.controlFlow = [{ kind: 'directive', command: 'RANDOM', value: '2' }];
    expect(resolveChart(json).hasUnresolvedControlFlow).toBe(true);
  });

  test('is deterministic and computes each part once', () => {
    const json = bmsChart([event(0, '11', '01'), event(0, 'D1', '02')]);
    const resolved = resolveChart(json);
    expect(resolved.notes).toBe(resolved.notes);
    expect(resolved.mines).toBe(resolved.mines);
    expect(resolveChart(json).notes).toEqual(resolved.notes);
  });
  test('lists BMS dynamic volume changes per bus', () => {
    const json = bmsChart([event(1, '97', '40'), event(2, '98', 'FF'), event(3, '97', 'ZZ')]);
    const resolved = resolveChart(json);
    expect(resolved.volumeChanges.map((change) => [change.seconds, change.bus])).toEqual([
      [2, 'bgm'],
      [4, 'play'],
    ]);
    expect(resolved.volumeChanges[1]!.gain).toBe(1);
  });
  test('lists volume changes of a bmson chart stitched from BMS stages', () => {
    const json = bmsChart([event(1, '97', '40')]);
    json.sourceFormat = 'bmson';
    expect(resolveChart(json).volumeChanges.map((change) => change.bus)).toEqual(['bgm']);
  });

  test('isInvisibleNoteChannel matches 3x / 4x lane channels only', () => {
    expect(['31', '49', '3A', '4z', '11', 'D1', '30', '3'].map((channel) => isInvisibleNoteChannel(channel))).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('bmson layered sound events', () => {
  function layered(lengths: number[]) {
    const json = createEmptyJSON('bmson');
    json.metadata.bpm = 120;
    json.bmson.info.resolution = 240;
    json.events = lengths.map((l, index) => ({ ...event(0, '11', `0${index + 1}`), bmson: { l, c: index === 1 } }));
    return resolveChart(json);
  }

  test.each([0, 240])('keeps all source slices on one judged note of length %s', (length) => {
    const resolved = layered([length, length]);
    expect(resolved.notes).toHaveLength(1);
    expect(resolved.notes[0]?.soundEvents?.map((event) => event.value)).toEqual(['01', '02']);
    expect(resolved.shadowedNotes).toHaveLength(1);
    expect(resolved.sampleTriggers).toHaveLength(2);
    expect(resolved.notes[0]?.endBeat).toBe(length ? 1 : undefined);
  });

  test.each([
    [0, 240],
    [240, 480],
    [240, 0],
  ])('keeps the first channel and drops a layer of another length %s / %s, as beatoraja does', (a, b) => {
    const resolved = layered([a, b]);
    expect(resolved.notes).toHaveLength(1);
    expect(resolved.notes[0]?.event.value).toBe('01');
    expect(resolved.notes[0]?.endBeat).toBe(a ? a / 240 : undefined);
    expect(resolved.notes[0]?.soundEvents?.map((event) => event.value)).toEqual(['01']);
    expect(resolved.sampleTriggers.map((trigger) => trigger.sampleKey)).toEqual(['01']);
  });

  test('layers only the notes that match the first channel length', () => {
    const resolved = layered([240, 0, 240]);
    expect(resolved.notes[0]?.soundEvents?.map((event) => event.value)).toEqual(['01', '03']);
    expect(resolved.sampleTriggers.map((trigger) => trigger.sampleKey).sort()).toEqual(['01', '03']);
  });
});

test('a bmson long note that ends on the pulse of a STOP ends before the STOP, on any grid and bar lines', () => {
  const resolution = 240;
  const late: string[] = [];
  for (const measureLength of [1, 0.75, 1 / 3]) {
    const measurePulses = resolution * 4 * measureLength;
    const at = (pulse: number, channel: string): BeMusicEvent =>
      event(Math.floor(pulse / measurePulses), channel, '01', [pulse % measurePulses, measurePulses]);
    for (const step of [80, 40, 20, 60]) {
      for (let start = 0; start < 24; start += 1) {
        for (let length = 1; length <= 24; length += 1) {
          const end = (start + length) * step;
          const json = createEmptyJSON('bmson');
          json.metadata.bpm = 120;
          json.bmson.info.resolution = resolution;
          json.resources.stop = { '01': 48 };
          if (measureLength !== 1)
            json.measures = Array.from({ length: 16 }, (_, index) => ({ index, length: measureLength }));
          json.events = [{ ...at(start * step, '11'), bmson: { l: length * step } }, at(end, '09')];
          const { endSeconds } = resolveChart(json).notes[0]!;
          if (Math.abs(endSeconds! - end / resolution / 2) > 1e-6) late.push(`${start * step}-${end}`);
        }
      }
    }
  }
  expect(late).toEqual([]);
});

test('a bmson long note keeps an end between two pulses', () => {
  const json = createEmptyJSON('bmson');
  json.bmson.info.resolution = 240;
  json.events = [{ ...event(0, '11', '01', [1, 4]), bmson: { l: 100.5 } }];
  expect(resolveChart(json).notes[0]!.endBeat).toBe(1 + 100.5 / 240);
});

test('pairs bmson LN end sounds by pulse despite floating-point beat addition', () => {
  const source = createEmptyJSON('bmson');
  source.bmson.info.resolution = 10;
  source.events = [
    { ...event(0, '11', '01', [1, 40]), bmson: { l: 2 } },
    { ...event(0, '11', '02', [3, 40]), bmson: { up: true } },
  ];
  const note = resolveChart(source).notes[0]!;
  // 0.1 + 2 / 10 is one rounding step more than 0.3, the beat of the end sound's own event.
  expect(note.beat + 2 / 10).not.toBe(0.3);
  expect(note.endBeat).toBe(0.3);
  expect(note.endSoundEvent).toBe(source.events[1]);
});

test('pairs a bmson LN with an end sound between two pulses, a trace after its end', () => {
  const source = createEmptyJSON('bmson');
  source.bmson.info.resolution = 1;
  source.events = [
    { ...event(0, '11', '01', [0, 1]), bmson: { l: 2.4999 } },
    { ...event(0, '11', '02', [5, 8]), bmson: { up: true } },
  ];
  expect(resolveChart(source).notes[0]!.endSoundEvent).toBe(source.events[1]);
});

describe('isHeldLongNote / isFreeZoneChannel', () => {
  test('a long note with a tail is held, a FREE ZONE note is not', () => {
    expect(isHeldLongNote({ kind: 'ln', endBeat: 4 })).toBe(true);
    expect(isHeldLongNote({ kind: 'ln', endBeat: 4, freeZone: true })).toBe(false);
    expect(isHeldLongNote({ kind: 'tap', endBeat: undefined })).toBe(false);
  });

  test('a FREE ZONE of 17 / 27 and a tap inside a judged zone are not counted, a judged zone is', () => {
    expect(isCountedNote({ freeZone: true })).toBe(false);
    expect(isCountedNote({ zoneInner: true })).toBe(false);
    expect(isCountedNote({})).toBe(true);
  });

  test('17 and 27 are FREE ZONE only where the play variant has one', () => {
    expect(isFreeZoneChannel('17', '7')).toBe(true);
    expect(isFreeZoneChannel('27', '14')).toBe(true);
    expect(isFreeZoneChannel('17', '9')).toBe(false);
    expect(isFreeZoneChannel('16', '7')).toBe(false);
  });
});

test('identifies pedal lanes without reinterpreting PMS or double play', () => {
  const chart = bmsChart([event(0, '11', '01'), event(1, '57', '01')]);
  expect(detectFootPedal(chart, '7', 'FP.bms')).toBe('17');
  expect(detectFootPedal(chart, '7', 'FP.pms')).toBeUndefined();
  expect(detectFootPedal(chart, '7')).toBeUndefined();
  const second = bmsChart([event(0, '11', '01'), event(1, '26', '01')]);
  expect(detectFootPedal(second, '14')).toBe('26');
  second.events.push(event(2, '21', '01'));
  expect(detectFootPedal(second, '14')).toBeUndefined();
});

test('recorded pedal and scratch modes take priority over live channel 26 detection', () => {
  const chart = bmsChart([event(0, '11', '01'), event(1, '26', '01')]);
  expect(resolveChart(chart, { recordedLaneMode: '5 KEY DP' }).footPedalChannel).toBeUndefined();
  (chart.prepared ??= {}).channel26Role = 'scratch';
  expect(detectFootPedal(chart, '10', 'pedal.bms')).toBeUndefined();
  expect(resolveChart(chart).footPedalChannel).toBeUndefined();
  expect(resolveChart(chart, { recordedLaneMode: 'FOOTPEDAL' }).footPedalChannel).toBe('26');
});

test('a bmson chart has a foot pedal only where its preparation says channel 26 is one', () => {
  const chart = bmsChart([event(0, '11', '01'), event(1, '26', '01'), event(2, '17', '01')]);
  chart.sourceFormat = 'bmson';
  expect(detectFootPedal(chart, '14', 'FP.bmson')).toBeUndefined();
  (chart.prepared ??= {}).channel26Role = 'pedal';
  expect(detectFootPedal(chart, '14')).toBe('26');
  expect(resolveChart(chart, { recordedLaneMode: 'FOOTPEDAL' }).footPedalChannel).toBe('26');
  chart.events = chart.events.filter(({ channel }) => channel !== '26');
  expect(detectFootPedal(chart, '7', 'FP.bmson')).toBeUndefined();
});
