import { prepareMineModifier } from './mine-modifier.ts';
import { resolveLandmineGaugeEffect } from './landmine.ts';
import { expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { preparePlaybackChart } from './bootstrap.ts';

const source = () =>
  resolveChart(parseChart('#BPM 120\n#PLAYER 3\n#00011:01\n#00031:01\n#000D2:01\n#000D6:02\n#000E1:03', 'bms'), {
    playVariant: '14',
  });

test('mine REMOVE changes the shared judged/rendered mine list and leaves source facts intact', () => {
  const resolved = source();
  const original = structuredClone(resolved.mines);
  const ordinary = preparePlaybackChart(resolved);
  const removed = preparePlaybackChart(resolved, { mineModifier: 'REMOVE' });
  expect(ordinary.landmineNotes).toHaveLength(3);
  expect(removed.landmineNotes).toEqual([]);
  expect(removed.mineModifierChangeCount).toBe(3);
  expect(removed.notes).toEqual(ordinary.notes);
  expect(removed.invisibleNotes).toEqual(ordinary.invisibleNotes);
  expect(removed.renderNotes).toBe(removed.notes);
  expect(resolved.mines).toEqual(original);
});

test('REMOVE on a mine-free chart records zero actual changes; OFF retains every mine', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00011:01', 'bms'));
  expect(preparePlaybackChart(resolved, { mineModifier: 'REMOVE' }).mineModifierChangeCount).toBe(0);
  const off = preparePlaybackChart(source(), { mineModifier: 'OFF' });
  expect(off.mineModifierChangeCount).toBe(0);
  expect(off.landmineNotes).toHaveLength(3);
});

test('ADD RANDOM uses the strict source probability, draws only for blank lanes, and generates silent damage-10 mines', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00011:01', 'bms'), { playVariant: '7' });
  let draws = 0;
  expect(
    prepareMineModifier(resolved, 'ADD_RANDOM', {
      random: () => {
        draws += 1;
        return 0.9;
      },
    }).changes,
  ).toBe(0);
  expect(draws).toBe(7);
  const result = prepareMineModifier(resolved, 'ADD_RANDOM', { random: () => 0.90001 });
  expect(result.changes).toBe(7);
  expect(result.mines.map((mine) => mine.channel)).toEqual(['12', '13', '14', '15', '18', '19', '16']);
  for (const mine of result.mines) {
    expect(resolveLandmineGaugeEffect(mine.event).damage).toBe(10);
    expect(mine.silent).toBe(true);
  }
  expect(resolved.mines).toEqual([]);
});

test('ADD RANDOM visits measure starts and BGM/BPM positions, but not fractional POOR/text channel positions', () => {
  const resolved = resolveChart(
    parseChart('#BPM 120\n#00001:0001\n#00111:01\n#00103:0078\n#00106:000001\n#00199:000001', 'bms'),
    { playVariant: '7' },
  );
  const result = prepareMineModifier(resolved, 'ADD_RANDOM', { random: () => 0.99 });
  expect([...new Set(result.mines.map((mine) => mine.beat))]).toEqual([0, 2, 4, 6]);
  const prepared = preparePlaybackChart(resolved, { mineModifier: 'ADD_RANDOM' }, 0, () => 0.99);
  // The text clear extends presentation to 1 s after 10/3 s, without adding mine positions.
  expect(prepared.totalSeconds).toBeCloseTo(13 / 3);
});

test('ADD RANDOM reserves LN heads, interiors and exact tails; a removed LN tail becomes a blank cell', () => {
  const resolved = resolveChart(
    parseChart('#BPM 120\n#LNOBJ AA\n#00011:01\n#00111:AA\n#00001:0001\n#00212:01', 'bms'),
    { playVariant: '7' },
  );
  const held = preparePlaybackChart(resolved, { mineModifier: 'ADD_RANDOM' }, 0, () => 0.99);
  expect(held.landmineNotes.filter((mine) => mine.channel === '11').map((mine) => mine.beat)).toEqual([8]);
  const removed = preparePlaybackChart(
    resolved,
    { longNoteModifier: 'REMOVE', mineModifier: 'ADD_RANDOM' },
    0,
    () => 0.99,
  );
  expect(removed.landmineNotes.filter((mine) => mine.channel === '11').map((mine) => mine.beat)).toEqual([2, 4, 8]);
});

test('ADD RANDOM retains authored mines and counts only the newly added population', () => {
  const resolved = source();
  const before = structuredClone(resolved.mines);
  const result = prepareMineModifier(resolved, 'ADD_RANDOM', { random: () => 0.99 });
  expect(result.mines.length - result.changes).toBe(3);
  expect(result.mines.filter((mine) => !mine.silent)).toHaveLength(3);
  const keys = result.mines.map((mine) => `${mine.channel}:${mine.beat}`);
  expect(new Set(keys).size).toBe(keys.length);
  expect(resolved.mines).toEqual(before);
});

test('empty keyboard charts still expose all 24 keys and both wheel directions', () => {
  const resolved = resolveChart(parseChart('#BPM 120', 'bms'), { playVariant: '24' });
  const mines = prepareMineModifier(resolved, 'ADD_RANDOM', { random: () => 0.99 }).mines;
  expect(mines).toHaveLength(26);
  expect(mines.slice(-2).map((mine) => mine.channel)).toEqual(['1P', '1Q']);
});

test('recorded placements bypass generation, preserve damage/silence, and reject missing source timelines', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00111:01', 'bms'), { playVariant: '7' });
  const placements = [{ channel: '16', timeUs: 0, damage: 10, silent: true }];
  const restored = prepareMineModifier(resolved, 'ADD_RANDOM', {
    placements,
    random: () => {
      throw new Error('reroll');
    },
  });
  expect(restored.mines).toMatchObject([{ channel: '16', seconds: 0, silent: true }]);
  expect(() =>
    prepareMineModifier(resolved, 'ADD_RANDOM', { placements: [{ ...placements[0]!, timeUs: 123 }] }),
  ).toThrow(/source timeline/);
  expect(() => prepareMineModifier(resolved, 'ADD_RANDOM')).toThrow(/supplied randomness/);
});

test("nanasigroove's ADDMINE places mines between source rows, and recorded placements restore them there", () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00011:01\n#00111:01', 'bms'), { playVariant: '7' });
  // Every draw 0.95: each lane's first mine 366 positions (7.625 beats) in, past the last row at beat 4: no mine.
  expect(prepareMineModifier(resolved, 'NANASI_ADD', { random: () => 0.95 }).changes).toBe(0);
  // Every draw 0: a dense lane, its first mine 24 positions (half a beat) in, then every 24; four in five candidates draw
  // 0 (dropped), so none either. A draw of 0.5 keeps them: the first step is 84 + 24 → beat 2.25.
  const draws = [0, 0.5, 0.5, 0, 0, 0.99];
  let index = 0;
  const added = prepareMineModifier(resolved, 'NANASI_ADD', { random: () => draws[index++ % draws.length]! });
  const mine = added.mines.find((entry) => entry.channel === '11')!;
  expect(mine.beat).toBe(2.25);
  expect(mine.seconds).toBe(1.125);
  expect(resolveLandmineGaugeEffect(mine.event).damage).toBe(0.5);
  expect(added.changes).toBe(added.mines.length);
  // A replay restores the same mine off the source rows, from its time.
  const restored = prepareMineModifier(resolved, 'NANASI_ADD', {
    placements: [{ channel: '11', timeUs: 1_125_000, damage: 0.5 }],
  });
  expect(restored.mines).toMatchObject([{ channel: '11', beat: 2.25, seconds: 1.125 }]);
  expect(() => prepareMineModifier(resolved, 'NANASI_ADD')).toThrow(/supplied randomness/);
});

test('ADD NEAR uses original occupied neighbors without wrapping or expanding through new mines', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00013:01\n#00101:01', 'bms'), { playVariant: '7' });
  const result = prepareMineModifier(resolved, 'ADD_NEAR');
  expect(result.mines.map((mine) => [mine.channel, mine.beat])).toEqual([
    ['12', 0],
    ['14', 0],
  ]);
  expect(result.changes).toBe(2);
  expect(result.mines.every((mine) => mine.silent && resolveLandmineGaugeEffect(mine.event).damage === 10)).toBe(true);
});

test('ADD NEAR includes held LN lanes and exact tails but invisible notes remain blank', () => {
  const resolved = resolveChart(
    parseChart('#BPM 120\n#LNOBJ AA\n#00011:01\n#00001:0001\n#00111:AA\n#00231:01', 'bms'),
    { playVariant: '7' },
  );
  const result = prepareMineModifier(resolved, 'ADD_NEAR');
  expect(result.mines.map((mine) => [mine.channel, mine.beat])).toEqual([
    ['12', 0],
    ['12', 2],
    ['12', 4],
  ]);
});

test('ADD NEAR follows source key/scratch order across DP sides and retains existing mines', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#PLAYER 3\n#000D6:03', 'bms'), { playVariant: '14' });
  const result = prepareMineModifier(resolved, 'ADD_NEAR');
  expect(result.mines.map((mine) => mine.channel)).toEqual(['19', '16', '21']);
  expect(result.changes).toBe(2);
  expect(result.mines.find((mine) => mine.channel === '16')?.silent).toBeUndefined();
  const pms = resolveChart(parseChart('#BPM 120\n#00011:01', 'bms'), { playVariant: '9' });
  expect(prepareMineModifier(pms, 'ADD_NEAR').mines.map((mine) => mine.channel)).toEqual(['12']);
});

test('ADD ALL fills every blank timeline cell, including invisible-note lanes and empty rows, without randomness', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00013:01\n#00031:01\n#000D5:02\n#00101:01', 'bms'), {
    playVariant: '7',
  });
  const result = prepareMineModifier(resolved, 'ADD_BLANK', {
    random: () => {
      throw new Error('unused');
    },
  });
  expect(result.mines.filter((mine) => mine.beat === 0).map((mine) => mine.channel)).toEqual([
    '11',
    '12',
    '14',
    '15',
    '18',
    '19',
    '16',
  ]);
  expect(result.mines.filter((mine) => mine.beat === 4)).toHaveLength(8);
  expect(result.changes).toBe(14);
  expect(resolved.invisibleNotes).toHaveLength(1);
  expect(
    result.mines.filter((mine) => mine.silent).every((mine) => resolveLandmineGaugeEffect(mine.event).damage === 10),
  ).toBe(true);
});

test('ADD ALL reserves LN heads, held cells and exact tails but fills the lane after release', () => {
  const resolved = resolveChart(
    parseChart('#BPM 120\n#LNOBJ AA\n#00011:01\n#00001:0001\n#00111:AA\n#00212:01', 'bms'),
    { playVariant: '7' },
  );
  const held = preparePlaybackChart(resolved, { mineModifier: 'ADD_BLANK' });
  expect(held.landmineNotes.filter((mine) => mine.channel === '11').map((mine) => mine.beat)).toEqual([8]);
  const removed = preparePlaybackChart(resolved, { longNoteModifier: 'REMOVE', mineModifier: 'ADD_BLANK' });
  expect(removed.landmineNotes.filter((mine) => mine.channel === '11').map((mine) => mine.beat)).toEqual([2, 4, 8]);
});

test('restored generated mines retain original lanes after a recorded arrangement', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00111:01', 'bms'), { playVariant: '7' });
  const restored = prepareMineModifier(resolved, 'ADD_RANDOM', {
    placements: [{ channel: '15', sourceChannel: '11', timeUs: 0, damage: 10, silent: true }],
  });
  expect(restored.mines[0]).toMatchObject({ channel: '15', event: { channel: 'D1' }, silent: true });
  expect(() =>
    prepareMineModifier(resolved, 'ADD_RANDOM', { placements: [{ channel: '15', sourceChannel: 'D1', timeUs: 0 }] }),
  ).toThrow(/mine lane/);
});

test('a recorded ADDMINE mine less than a microsecond off a source row stays off it', () => {
  // Measure 2 starts 0.2 µs after beat 8, where the mine is. A cell of the row is open for the modifiers after this one.
  const resolved = resolveChart(parseChart('#BPM 120\n#00102:1.0000001\n#00201:01', 'bms'), { playVariant: '7' });
  expect(resolved.sampleTriggers[0]!.beat).toBeCloseTo(8.0000004, 9);
  const { mines } = prepareMineModifier(resolved, 'NANASI_ADD', {
    placements: [{ channel: '11', timeUs: 4_000_000, damage: 1 }],
  });
  expect(mines.map(({ beat, seconds }) => [beat, seconds])).toEqual([[8, 4]]);
});

test('a mine keeps its row where a very fast tempo puts several rows in one microsecond', () => {
  const text = '#BPM 120\n#BPM01 1e12\n#BPM02 120\n#00108:01\n#00101:01010101\n#00208:02\n#00211:01';
  const resolved = resolveChart(parseChart(text, 'bms'), { playVariant: '7' });
  const { mines } = prepareMineModifier(resolved, 'ADD_BLANK', {});
  const cells = mines.map(({ channel, beat }) => `${channel}:${beat}`);
  // Measure 1 and the start of measure 2 are at 2 s: only the mines of the last of those rows go without their beat.
  expect(mines.filter(({ recordsBeat }) => recordsBeat === true).map(({ beat }) => beat)).toEqual(
    [4, 5, 6, 7].flatMap((beat) => Array.from({ length: 8 }, () => beat)),
  );
  const placementOf = ({ channel, seconds, beat, recordsBeat }: (typeof mines)[number]) => ({
    channel,
    timeUs: Math.round(seconds * 1e6),
    damage: 10,
    silent: true,
    ...(recordsBeat === true ? { beat } : {}),
  });
  const placements = mines.map(placementOf);
  const restored = prepareMineModifier(resolved, 'ADD_BLANK', { placements }).mines;
  expect(restored.map(({ channel, beat }) => `${channel}:${beat}`)).toEqual(cells);
  expect(restored.map(placementOf)).toEqual(placements);
  // A beat that is not at the recorded time, or on no row, counts for nothing.
  const shared = placements.find(({ timeUs }) => timeUs === 2_000_000)!;
  const moved = [16, 4.5].map((beat) => ({ ...shared, beat }));
  expect(prepareMineModifier(resolved, 'ADD_BLANK', { placements: moved }).mines.map(({ beat }) => beat)).toEqual([
    8, 8,
  ]);
});

test('a mine keeps its row under scroll REMOVE, which puts the rows of a very fast tempo at nearly one beat', () => {
  const text = '#BPM 120\n#BPM01 1e12\n#BPM02 120\n#00108:01\n#00101:01010101\n#00208:02\n#00211:01';
  const resolved = resolveChart(parseChart(text, 'bms'), { playVariant: '7' });
  const options = { scrollModifier: 'REMOVE', mineModifier: 'ADD_BLANK', extraNoteDepth: 1 } as const;
  const played = preparePlaybackChart(resolved, options);
  const beats = [...new Set(played.landmineNotes.map(({ beat }) => beat))].filter((beat) => Math.abs(beat - 4) < 1e-9);
  expect(beats).toHaveLength(5);
  const mineModifierPlacements = played.landmineNotes.map(({ channel, seconds, beat, recordsBeat }) => ({
    channel,
    timeUs: Math.round(seconds * 1e6),
    damage: 10,
    silent: true,
    ...(recordsBeat === true ? { beat } : {}),
  }));
  const restored = preparePlaybackChart(resolved, { ...options, mineModifierPlacements });
  const cellsOf = ({ landmineNotes }: typeof played) => landmineNotes.map(({ channel, beat }) => `${channel}:${beat}`);
  expect(cellsOf(restored)).toEqual(cellsOf(played));
  // The mines fill every cell of the background sounds' rows, so EXTRA NOTE adds none.
  expect(restored.notes).toHaveLength(played.notes.length);
});

test("nanasigroove's ADDMINE takes a chart with more notes than a call takes arguments", () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#00011:01\n#00111:01', 'bms'), { playVariant: '7' });
  const note = resolved.notes[0]!;
  const notes = Array.from({ length: 200_000 }, (_, index) => ({ ...note, beat: index / 48 }));
  const large: typeof resolved = Object.create(resolved, { notes: { value: notes } });
  const added = prepareMineModifier(large, 'NANASI_ADD', { random: () => 0.5 });
  // Lane 11 holds a note at every position, so its candidates are all skipped.
  expect(added.mines.some((mine) => mine.channel === '11')).toBe(false);
  expect(Math.max(...added.mines.map((mine) => mine.beat))).toBeGreaterThan(4_000);
});

test("nanasigroove's ADDMINE finds the measure of a mine among measures of any length", () => {
  const chart = '#BPM 120\n#00002:0.5\n#00102:2\n#00302:0.25\n#00511:01';
  const resolved = resolveChart(parseChart(chart, 'bms'), { playVariant: '7' });
  // The measures start at beats 0, 2, 10, 14 and 15.
  const measureAt = (beat: number) =>
    prepareMineModifier(resolved, 'NANASI_ADD', {
      placements: [{ channel: '11', timeUs: beat * 500_000, damage: 1 }],
    }).mines.map((mine) => mine.event.measure);
  expect([1, 2, 9, 10, 14, 14.5, 15, 23].map(measureAt)).toEqual([[0], [1], [1], [2], [3], [3], [4], [6]]);
});

test("a replay leaves the mines of LR2's ADD MINES to its seed, and the chart's own to the chart", () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#WAV00 m.wav\n#000D1:0A\n#00112:01', 'bms'), {
    playVariant: '7',
  });
  const authored = { channel: '11', timeUs: 0, damage: resolved.mines[0]!.damage };
  const added = { channel: '13', timeUs: 2_000_000, damage: 10, silent: true };
  const byLR2 = { channel: '12', timeUs: 1_000_000, damage: 4, silent: true };
  const restore = (lr2AddMines: boolean) =>
    prepareMineModifier(resolved, 'ADD_RANDOM', { placements: [authored, byLR2, added], lr2AddMines });
  // LR2's is between the rows, where beatoraja puts none.
  expect(() => restore(false)).toThrow(/source timeline/);
  const { mines, changes } = restore(true);
  expect(mines.map((mine) => [mine.channel, mine.silent])).toEqual([
    ['11', undefined],
    ['13', true],
  ]);
  expect(mines[0]!.event).toBe(resolved.mines[0]!.event);
  expect(changes).toBe(1);
});

test('a replay may lack the mines of the lanes whose mines went to the background', () => {
  const resolved = resolveChart(parseChart('#BPM 120\n#000D6:0A\n#00119:01\n#00211:01', 'bms'), { playVariant: '7' });
  const live = prepareMineModifier(resolved, 'ADD_NEAR');
  const cells = (mines: typeof live.mines) => mines.map((mine) => `${mine.channel}@${mine.seconds}`);
  expect(cells(live.mines)).toEqual(['19@0', '16@0', '18@2', '16@2', '12@4']);
  const placements = live.mines
    .filter((mine) => mine.channel !== '16')
    .map((mine) => ({ channel: mine.channel, timeUs: mine.seconds * 1e6, damage: 10, silent: true }));
  // The chart's own mine stays where it is without a placement: a later conversion can drop it, as the play's did.
  expect(cells(prepareMineModifier(resolved, 'ADD_NEAR', { placements }).mines)).toEqual([
    '19@0',
    '16@0',
    '18@2',
    '12@4',
  ]);
  const restored = prepareMineModifier(resolved, 'ADD_NEAR', { placements, unrecordedLanes: new Set(['16']) });
  expect(cells(restored.mines)).toEqual(cells(live.mines));
});
