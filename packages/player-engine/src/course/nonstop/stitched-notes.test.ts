import { resolveChart, type ResolvedChart, type ResolvedNote } from '@be-music/chart-model';
import { parseBmson, parseBMS, parseLRX } from '@be-music/chart-parser/core';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import { expect, test } from 'vite-plus/test';
import {
  createRandomPlay,
  createSeededRandom,
  type RandomChartPart,
} from '../../core/characterization/random-plays.ts';
import type { NonstopConnection } from '../definition.ts';
import { prepareNonstopCourse } from './pipeline.ts';
import {
  STITCHED_NOTE_FIELDS,
  STITCHED_NOTE_KINDS,
  STITCHED_RESOLVED_FIELDS,
  type ResolvedNoteList,
} from './stitched-fields.ts';

const COURSES = 240;
const CONNECTIONS: readonly NonstopConnection[] = ['fade', 'fade-fit', 'cut', 'cut-fit', 'blank1', 'blank2'];
const FIRST_CELL = 24;
const LAST_CELL = 112;
const BMS_PARTS: readonly RandomChartPart[] = [
  'long-notes',
  'mines',
  'potions',
  'stops',
  'zones',
  'plain-zones',
  'end-objects',
  'stacked',
  'invisible',
  'dummies',
];

/**
 * What the stages below are laid out with: cells of a twentieth of a measure, from {@link FIRST_CELL} up to measure 5.
 * Each stage has a tap at {@link FIRST_CELL}, nearest to the bar line it starts at, and ends with one at
 * {@link LAST_CELL}, nearest to the bar line where the next one starts. So no two stages have notes at one time, and the
 * rules of the seam (`seams.test.ts`) take none away.
 */
function createLayout(seed: number) {
  const random = createSeededRandom(seed);
  const below = (limit: number) => Math.floor(random() * limit);
  /** Objects of up to `longest` cells that leave room for each other, in about one of `spacing` cells. */
  const place = (spacing: number, longest = 0): { cell: number; length: number }[] => {
    const placed = [];
    for (let cell = FIRST_CELL + 1 + below(spacing); cell + longest < 100; cell += 1 + below(2 * spacing)) {
      const length = longest > 0 ? 1 + below(longest) : 0;
      placed.push({ cell, length });
      cell += length;
    }
    return placed;
  };
  return { chance: (part: number) => random() < part, below, place, bpm: [240, 200, 160][below(3)]! };
}

/** A BMS stage. Some have measures whose lengths put nothing on the grid of the course. */
function createBMSStage(seed: number, parts: readonly RandomChartPart[]): BeMusicJSON {
  const { chance, bpm } = createLayout(seed);
  const lines = createRandomPlay(seed, parts, 'auto').lines.map((line) => (line === '#BPM 240' ? `#BPM ${bpm}` : line));
  return parseBMS(
    [...lines, ...(chance(0.3) ? ['#00202:0.7123'] : []), '#00115:0001000000', '#00515:0000000100'].join('\n'),
  );
}

/** A bmson stage: a sound channel with slices, layered notes, end sounds, and each kind of note bmson has. */
function createBmsonStage(seed: number): BeMusicJSON {
  const { chance, below, place, bpm } = createLayout(seed);
  const CELL = 48;
  const notes = <Fields extends object>(x: number, spacing: number, fields: () => Fields) =>
    place(spacing).map(({ cell }) => ({ x, y: cell * CELL, ...fields() }));
  const held = place(4, 8).map(({ cell, length }) => ({
    x: 3,
    y: cell * CELL,
    l: length * CELL,
    ...(chance(0.5) ? { t: 1 + below(4) } : {}),
  }));
  const layered = notes(2, 5, () => ({ c: chance(0.3) }));
  const zone = { x: 8, y: (30 + below(40)) * CELL, l: (4 + below(8)) * CELL };
  return parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { title: '', init_bpm: bpm, mode_hint: 'beat-7k', resolution: 240, ln_type: 1 + below(3) },
      lines: Array.from({ length: 7 }, (_, measure) => ({ y: measure * 960 })),
      bpm_events: chance(0.4) ? [{ y: 50 * CELL, bpm: 150 }] : [],
      stop_events: chance(0.4) ? [{ y: 70 * CELL, duration: 120 }] : [],
      sound_channels: [
        {
          name: 'song.wav',
          notes: [
            ...notes(1, 5, () => ({ c: chance(0.5) })),
            ...layered,
            ...held,
            ...[FIRST_CELL, LAST_CELL].map((cell) => ({ x: 1, y: cell * CELL, c: false })),
          ].sort((left, right) => left.y - right.y),
        },
        { name: 'layer.wav', notes: layered.filter(() => chance(0.5)).map(({ x, y }) => ({ x, y })) },
        {
          name: 'end.wav',
          notes: held.filter(() => chance(0.5)).map(({ x, y, l }) => ({ x, y: y + l, up: true })),
        },
      ],
      mine_channels: [{ name: 'mine.wav', notes: notes(4, 10, () => ({ damage: 0.5 + below(20) })) }],
      key_channels: [{ name: 'key.wav', notes: notes(5, 10, () => ({})) }],
      potion_notes: notes(6, 10, () => ({ recovery: 0.5 + below(20) })),
      dummy_notes: notes(7, 10, () => (chance(0.5) ? { l: CELL / 2, t: 1 + below(3) } : {})),
      dummy_mine_notes: notes(5, 20, () => ({})),
      dummy_potion_notes: notes(6, 20, () => ({})),
      free_zone_channels: [{ notes: [zone] }],
    }),
  );
}

/** An LRX stage: taps, long notes, chain notes and hidden notes, some with values of their own. */
function createLRXStage(seed: number): BeMusicJSON {
  const { chance, below, place, bpm } = createLayout(seed);
  const CELL = 96;
  const notes = [1, 2, 3].flatMap((lane) =>
    place(4, 6).map(({ cell, length }) => {
      const role = ['', ` e="${(cell + length) * CELL}"`, ' cn="1"', ' dmg="0"'][below(4)];
      const values = chance(0.4) ? ` vol="${1 + below(127)}" pan="${below(128)}"` : '';
      return `<n c="${lane}" s="${cell * CELL}" p="${below(2)}"${role}${values} />`;
    }),
  );
  return parseLRX({
    lrs: [
      `<LRS><sound id="0" filename="a.wav" /><sound id="1" filename="b.wav" /><n c="301" s="0" p="${bpm}" />`,
      ...Array.from({ length: 7 }, (_, measure) => `<n c="300" s="${measure * 1920}" />`),
      ...notes,
      ...[FIRST_CELL, LAST_CELL].map((cell) => `<n c="1" s="${cell * CELL}" p="0" />`),
      '</LRS>',
    ].join(''),
    lrh: '<LRH><information lanetype="0" /></LRH>',
  });
}

function createStages(seed: number): BeMusicJSON[] {
  const { chance } = createLayout(seed);
  const parts = BMS_PARTS.filter(() => chance(0.4));
  // LRX stages only go with each other.
  const allLRX = chance(0.15);
  return [0, 1, 2].map((stage) => {
    if (allLRX) return createLRXStage(seed * 10 + stage);
    return chance(0.2) ? createBmsonStage(seed * 10 + stage) : createBMSStage(seed * 10 + stage, parts);
  });
}

const LISTS = (Object.keys(STITCHED_RESOLVED_FIELDS) as (keyof ResolvedChart)[]).filter(
  (field): field is ResolvedNoteList => STITCHED_RESOLVED_FIELDS[field] === 'note by note',
);
const CARRIED = (Object.keys(STITCHED_NOTE_FIELDS) as (keyof ResolvedNote)[]).filter(
  (field) => STITCHED_NOTE_FIELDS[field] === 'carried',
);

/** The clock of the course, for what is in the seconds of a stage. */
interface CourseClock {
  at(seconds: number): number;
  rate: number;
}

/**
 * The notes and the sounds of `chart` as any chart that has them says it: times are on the clock of the course, and
 * what plays a sound is that sound.
 */
function readChart(chart: ResolvedChart, { at, rate }: CourseClock) {
  const triggers = new Map(chart.sampleTriggers.map((trigger) => [trigger.event, trigger]));
  const soundOf = (event: BeMusicEvent) => {
    const trigger = triggers.get(event);
    if (trigger === undefined) return undefined;
    // The course has another place, key and slice for it.
    const { event: _event, beat: _beat, channel: _channel, sampleKey: _key, sampleSliceId: _slice, ...sound } = trigger;
    return { ...sound, seconds: at(trigger.seconds) };
  };
  const readings: { [Field in keyof ResolvedNote]?: (note: ResolvedNote) => unknown } = {
    seconds: (note) => at(note.seconds),
    endSeconds: ({ endSeconds }) => endSeconds !== undefined && at(endSeconds),
    // Whatever mode its chart gives it, a FREE ZONE is judged as one.
    lnMode: (note) => note.judgedZone !== true && note.lnMode,
    // The key of a note without a sound says nothing.
    sampleKey: (note) => triggers.has(note.event) && chart.source.resources.wav[note.sampleKey],
    event: (note) => soundOf(note.event),
    soundEvents: (note) => note.soundEvents?.map(soundOf),
    endSoundEvent: (note) => note.endSoundEvent && soundOf(note.endSoundEvent),
    chainSounds: (note) => note.chainSounds?.map(({ event, delaySeconds }) => [soundOf(event), delaySeconds / rate]),
  };
  const unjudgedZones = new Set(chart.notes.filter((note) => note.freeZone === true).map((note) => note.event));
  const lists = LISTS.map((list) => {
    const notes = chart[list].filter((note) => note.freeZone !== true);
    return [
      list,
      notes.map((note) =>
        Object.fromEntries(CARRIED.map((field) => [field, (readings[field] ?? (() => note[field]))(note)])),
      ),
    ] as const;
  });
  const sounds = chart.sampleTriggers
    .filter(({ event }) => !unjudgedZones.has(event))
    .map(({ event }) => soundOf(event)!);
  return { ...(Object.fromEntries(lists) as Record<ResolvedNoteList, unknown[]>), sounds };
}

/** Whether two readings say the same. The course puts a place on its grid, less than a millisecond off. */
function agree(left: unknown, right: unknown): boolean {
  if (typeof left === 'number' && typeof right === 'number') return Math.abs(left - right) < 1e-3;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return left === right;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => agree(left[key as never], right[key as never]));
}

/** What each of the two lists has that the other has not. */
function differences(expected: readonly unknown[], actual: readonly unknown[]) {
  const missing = [...expected];
  const added = actual.filter((reading) => {
    const index = missing.findIndex((other) => agree(other, reading));
    if (index >= 0) missing.splice(index, 1);
    return index < 0;
  });
  return { missing, added };
}

test('the notes of a stitched chart are those of its stages, in every field that is carried', () => {
  const seenFields = new Set<string>();
  const seenKinds = new Set<string>();
  const seenFormats = new Set<string>();
  for (let seed = 1; seed <= COURSES; seed += 1) {
    const connection = CONNECTIONS[seed % CONNECTIONS.length]!;
    const prepared = prepareNonstopCourse(
      createStages(seed).map((chart) => ({ chart })),
      { constraints: [], connections: [connection, connection] },
    );
    if (!prepared.ok) throw new Error(`seed ${seed}: ${prepared.reason}`);
    const { chart, map, stageCharts } = prepared.course;
    seenFormats.add(chart.sourceFormat);
    const stages = stageCharts.map((stageChart, stage) => {
      const resolved = resolveChart(stageChart);
      for (const list of LISTS) {
        for (const note of resolved[list]) {
          seenKinds.add(`${note.kind} in ${list}`);
          for (const field of CARRIED) if (note[field] !== undefined) seenFields.add(field);
        }
      }
      const { offsetSeconds, rate } = map.stages[stage]!.placement;
      return readChart(resolved, { at: (seconds) => offsetSeconds + seconds / rate, rate });
    });
    const course = readChart(resolveChart(chart), { at: (seconds) => seconds, rate: 1 });
    for (const list of [...LISTS, 'sounds'] as const) {
      const expected = stages.flatMap((stage) => stage[list]);
      expect(differences(expected, course[list]), `seed ${seed}, ${connection}: ${list}`).toEqual({
        missing: [],
        added: [],
      });
    }
  }
  // A field, a kind or a list the stages never have would be compared with nothing.
  expect(CARRIED.filter((field) => !seenFields.has(field))).toEqual([]);
  const kinds = Object.entries(STITCHED_NOTE_KINDS).flatMap(([kind, lists]) =>
    lists.map((list) => `${kind} in ${list}`),
  );
  expect([...seenKinds].sort()).toEqual(kinds.sort());
  expect(LISTS.filter((list) => !Object.values(STITCHED_NOTE_KINDS).flat().includes(list))).toEqual([]);
  expect([...seenFormats].sort()).toEqual(['bms', 'bmson', 'lrx']);
});
