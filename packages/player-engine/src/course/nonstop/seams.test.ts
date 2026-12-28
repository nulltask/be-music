import { resolveChart, type ResolvedNote } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { NonstopConnection } from '../definition.ts';
import { stitchNonstopCourse } from './compose.ts';

const bms = (...lines: string[]) => parseChart(lines.join('\n'), 'bms');
const round = (seconds: number): number => Math.round(seconds * 1000) / 1000;

function stitch(charts: BeMusicJSON[], options: { connections?: NonstopConnection[]; stitch?: number } = {}) {
  const result = stitchNonstopCourse(
    charts.map((chart) => ({ chart })),
    { connections: ['cut'], ...options },
  );
  if (!result.ok) throw new Error(result.reason);
  return { ...result, resolved: resolveChart(result.chart) };
}

const spans = (notes: readonly ResolvedNote[], channel?: string): number[][] =>
  notes
    .filter((note) => channel === undefined || note.channel === channel)
    .map((note) => (note.endSeconds === undefined ? [note.seconds] : [note.seconds, note.endSeconds]).map(round));

/** A bmson chart of 240 pulses to a beat, with a sound of its own for each note. */
const bmson = (notes: Array<{ x: number; y: number; l?: number }>, stops: number[][] = [], bpm = 120) =>
  parseChart(
    JSON.stringify({
      version: '1.0.0',
      info: { title: '', artist: '', genre: '', init_bpm: bpm, judge_rank: 100, total: 100, level: 1, resolution: 240 },
      lines: [0, 960, 1920, 2880, 3840].map((y) => ({ y })),
      stop_events: stops.map(([y, duration]) => ({ y, duration })),
      sound_channels: notes.map((note, index) => ({
        name: `n${index}.wav`,
        notes: [{ x: note.x, y: note.y, l: note.l ?? 0, c: false }],
      })),
    }),
    'bmson',
  );

// At 120 BPM a measure is 2 s, so stage A's boundary line (measure 2) is at 4 s and stage B's first note lands there.
describe('an object of one stage inside a STOP of another', () => {
  // Stage B stops for 1 s from a quarter into its first measure: 4.5 s to 5.5 s of the course.
  const next = bms('#BPM 120', '#WAV01 b.wav', '#STOP01 96', '#00118:01', '#00109:00010000', '#00218:01');
  const last = bms(
    '#BPM 120',
    '#WAV01 a.wav',
    '#WAV02 bgm.wav',
    '#00111:01',
    '#00212:0000000100000000',
    '#00201:0000000002000200',
  );

  test('keeps its own time, and what follows the STOP keeps its own', () => {
    const { resolved } = stitch([last, next]);
    expect(spans(resolved.notes)).toEqual([[2], [4.75], [7]]);
    const bgm = resolved.sampleTriggers.filter((trigger) => trigger.samplePath === 'bgm.wav');
    expect(bgm.map((trigger) => round(trigger.seconds))).toEqual([5, 5.5]);
    // The STOP still lasts a second in all.
    expect(resolved.timing.stopPoints.length).toBeGreaterThan(1);
    expect(round(resolved.timing.stopPoints.at(-1)!.cumulativeSeconds)).toBe(1);
  });

  test('stays at the start of the STOP for a replay of an earlier rule version', () => {
    const { resolved, chart } = stitch([last, next], { stitch: 5 });
    expect(spans(resolved.notes)).toEqual([[2], [4.5], [7]]);
    expect(Object.values(chart.resources.stop)).toHaveLength(1);
  });

  test('changes nothing for a course whose STOPs hold no object', () => {
    const stage = bms('#BPM 120', '#WAV01 a.wav', '#STOP01 96', '#00111:01', '#00109:01', '#00212:01');
    const build = (stitchVersion: number) =>
      stitch([stage, stage], { connections: ['blank2'], stitch: stitchVersion }).chart;
    expect(build(6)).toEqual(build(5));
  });

  test.each([
    ['bms', next],
    // The same STOP in a bmson stage, 240 pulses long.
    [
      'bmson',
      bmson(
        [
          { x: 8, y: 960 },
          { x: 8, y: 1920 },
        ],
        [[1200, 480]],
      ),
    ],
  ] as const)('keeps the end of a long note there (%s output)', (_format, stage) => {
    const held = bms('#BPM 120', '#LNTYPE 1', '#WAV01 a.wav', '#00111:01', '#00252:0100000100000000');
    expect(spans(stitch([held, stage]).resolved.notes, '12')).toEqual([[4, 4.75]]);
  });
});

test('a long note that ends on a STOP of its own stage ends as the STOP starts in bmson output', () => {
  // At 133 BPM no pulse falls on the grid of the stitched chart.
  const notes = [
    { x: 1, y: 960 },
    { x: 2, y: 1013, l: 427 },
    { x: 3, y: 1100, l: 500 },
  ];
  const stops = [
    [1440, 240],
    [1600, 240],
  ];
  const stage = bmson(notes, stops, 133);
  const alone = resolveChart(stage).notes;
  const { resolved } = stitch([stage, stage], { connections: ['blank2'] });
  for (const from of [0, 3]) {
    const own = resolved.notes.slice(from, from + 3);
    const offset = own[0]!.seconds - alone[0]!.seconds;
    for (const [index, note] of own.entries()) {
      expect(note.seconds - offset).toBeCloseTo(alone[index]!.seconds, 3);
      if (index > 0) expect(note.endSeconds! - offset).toBeCloseTo(alone[index]!.endSeconds!, 3);
    }
  }
});

describe('a note that starts inside a long note of the stage before', () => {
  // Stage A holds key 1 from 4 s to 4.75 s of the course.
  const last = bms('#BPM 120', '#LNTYPE 1', '#WAV01 a.wav', '#00111:01', '#00251:0100000100000000');
  // Stage B has a long note on key 1 from 4.25 s to 5 s, then a tap at 5.25 s.
  const next = bms(
    '#BPM 120',
    '#LNTYPE 1',
    '#WAV01 b.wav',
    '#00118:01',
    '#00151:0001000001000000',
    '#00111:0000000000010000',
  );

  test('is left out, as LR2 leaves it out of the lane', () => {
    const { resolved } = stitch([last, next]);
    expect(spans(resolved.notes, '11')).toEqual([[2], [4, 4.75], [5.25]]);
    // Its sound goes with it.
    expect(resolved.sampleTriggers.filter((trigger) => round(trigger.seconds) === 4.25)).toEqual([]);
  });

  test('is left out when it is a tap, and kept once the long note has ended', () => {
    const taps = bms('#BPM 120', '#WAV01 b.wav', '#00118:01', '#00111:0001000100000000', '#00112:0001000000000000');
    // 4.25 s is inside the long note, and 4.75 s is its end.
    const { resolved } = stitch([last, taps]);
    expect(spans(resolved.notes, '11')).toEqual([[2], [4, 4.75]]);
    expect(spans(resolved.notes, '12')).toEqual([[4.25]]);
  });

  test('is left out of bmson output with its release sound', () => {
    const stage = bmson([
      { x: 8, y: 960 },
      { x: 1, y: 1080, l: 360 },
      { x: 1, y: 1560 },
    ]);
    const { resolved, map } = stitch([last, stage]);
    expect(spans(resolved.notes, '11')).toEqual([[2], [4, 4.75], [5.25]]);
    expect(map.stages).toHaveLength(2);
  });

  test('takes the ends of both for a replay of an earlier rule version', () => {
    expect(spans(stitch([last, next], { stitch: 5 }).resolved.notes, '11')).toEqual([
      [2],
      [4, 4.25],
      [4.75, 5],
      [5.25],
    ]);
  });

  describe('in one stage', () => {
    const covering = ['#LNTYPE 1', '#00151:0100000100000000', '#00111:0002000000000000'];
    const stage = bms('#BPM 120', '#WAV01 a.wav', '#WAV02 b.wav', ...covering);
    const stageBmson = bmson([
      { x: 1, y: 960, l: 360 },
      { x: 1, y: 1080 },
    ]);

    test.each([
      { format: 'BMS', stage, background: [] },
      { format: 'bmson', stage: stageBmson, background: ['n1.wav'] },
    ])('is left out as in the stage alone ($format)', ({ stage, background }) => {
      const { resolved, chart } = stitch([stage, stage], { connections: ['blank2'] });
      expect(spans(resolved.notes.slice(0, 1))).toEqual(spans(resolveChart(stage).notes));
      expect(resolved.notes).toHaveLength(2);
      const heard = resolved.sampleTriggers.filter(({ channel }) => channel === '01');
      expect(heard.map(({ samplePath }) => samplePath)).toEqual([...background, ...background]);
      // It is not in the stitched chart as a note at all.
      expect(resolveChart(chart, { keepCoveredNotes: true }).notes).toHaveLength(2);
    });

    test.each([
      { format: 'BMS', stage },
      { format: 'bmson', stage: stageBmson },
    ])('stays for a replay of an earlier rule version ($format)', ({ stage }) => {
      const { chart } = stitch([stage, stage], { connections: ['blank2'], stitch: 8 });
      const { notes } = resolveChart(chart, { keepCoveredNotes: true });
      expect(spans(notes.slice(0, 2))).toEqual(spans(resolveChart(stage, { keepCoveredNotes: true }).notes));
      expect(notes).toHaveLength(4);
    });
  });
});

// Stage A's last note head is at 3.95 s on key 2, and its long note on key 1 ends 0.05 s before that. Stage B's first
// note, on key 1, comes at 4 s.
describe('a note of the next stage where a long note of the stage before ends', () => {
  const next = bms('#BPM 120', '#WAV01 b.wav', '#00111:01', '#00218:01');
  const last = bms(
    '#BPM 120',
    '#WAV01 a.wav',
    '#LNTYPE 1',
    `#00151:${'00'.repeat(20)}01${'00'.repeat(17)}0100`,
    `#00112:${'00'.repeat(39)}01`,
  );
  // The same stage in bmson, where the long note also has a release sound.
  const lastBmson = bmson([
    { x: 1, y: 960 + 480, l: 432 },
    { x: 2, y: 960 + 936 },
  ]);

  test.each([
    ['BMS', last],
    ['bmson', lastBmson],
  ] as const)('is judged (%s output)', (_format, stage) => {
    const { resolved } = stitch([stage, next]);
    expect(spans(resolved.notes, '11').at(-1)).toEqual([4]);
  });

  test('was background sound in BMS output for a replay of an earlier rule version', () => {
    expect(spans(stitch([last, next], { stitch: 6 }).resolved.notes, '11')).toEqual([[3, 3.9]]);
    expect(spans(stitch([lastBmson, next], { stitch: 6 }).resolved.notes, '11').at(-1)).toEqual([4]);
  });
});

describe('a long note of the next stage that becomes background sound', () => {
  const last = bms('#BPM 120', '#WAV01 a.wav', '#00111:01', '#00211:01');
  // Its head is on key 1 at the time of stage A's last note, and its release sounds a beat later.
  const next = (): BeMusicJSON => {
    const chart = bmson([
      { x: 1, y: 960, l: 480 },
      { x: 1, y: 1440 },
      { x: 2, y: 2400 },
    ]);
    chart.events[1]!.bmson = { ...chart.events[1]!.bmson, up: true };
    return chart;
  };

  test('leaves no release sound behind', () => {
    expect(resolveChart(next()).notes).toHaveLength(2);
    const { resolved } = stitch([last, next()]);
    expect(spans(resolved.notes)).toEqual([[2], [4], [7]]);
    expect(resolved.sampleTriggers.map(({ samplePath }) => samplePath)).not.toContain('n1.wav');
  });
});

describe('potions and dummy notes of a BMD stage', () => {
  const stage = bms(
    '#BPM 120',
    '#WAV01 a.wav',
    '#00111:01',
    '#001F2:0Z',
    '#001H3:01',
    '#001J4:0101',
    '#001L5:0A',
    '#001N6:0A',
    '#00211:01',
  );
  const facts = (notes: readonly ResolvedNote[]) =>
    notes.map(({ kind, channel, recovery, dummy }) => ({ kind, channel, recovery, dummy }));

  test.each([
    ['bms', stage],
    ['bmson', bmson([{ x: 1, y: 960 }])],
  ] as const)('are kept at their own times (%s output)', (_format, other) => {
    const alone = resolveChart(stage);
    expect([alone.potions.length, alone.dummyNotes.length]).toEqual([1, 4]);
    const { resolved } = stitch([stage, other], { connections: ['blank2'] });
    expect(facts(resolved.potions.slice(0, 1))).toEqual(facts(alone.potions));
    expect(spans(resolved.potions.slice(0, 1))).toEqual(spans(alone.potions));
    expect(facts(resolved.dummyNotes.slice(0, 4))).toEqual(facts(alone.dummyNotes));
    expect(spans(resolved.dummyNotes.slice(0, 4))).toEqual(spans(alone.dummyNotes));
    expect(resolved.potions).toHaveLength(other === stage ? 2 : 1);
    expect(resolved.dummyNotes).toHaveLength(other === stage ? 8 : 4);
  });

  test('a dummy long note that starts inside one of the stage before is left out', () => {
    const last = bms('#BPM 120', '#WAV01 a.wav', '#00111:01', '#00211:01', '#002J4:0100000100000000');
    const next = bms('#BPM 120', '#WAV01 a.wav', '#00118:01', '#001J4:0001000001000101');
    expect(spans(stitch([last, next]).resolved.dummyNotes)).toEqual([
      [4, 4.75],
      [5.5, 5.75],
    ]);
  });

  test('are left out for a replay of an earlier rule version', () => {
    const { resolved } = stitch([stage, stage], { connections: ['blank2'], stitch: 5 });
    expect([resolved.potions.length, resolved.dummyNotes.length]).toEqual([0, 0]);
  });
});
