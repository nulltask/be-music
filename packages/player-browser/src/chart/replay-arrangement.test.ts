import { resolveChart, resolveLandmineDamage } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import {
  parseReplay,
  serializeReplay,
  type BeMusicReplay,
  type ReplayNote,
  createReplayRules,
} from '@be-music/player-engine/replay';
import { applyReplayArrangement } from './replay-arrangement.ts';

function note(channel: string, seconds: number, endSeconds?: number) {
  return endSeconds === undefined ? { channel, seconds } : { channel, seconds, endSeconds };
}

function replayNote(overrides: Partial<ReplayNote> & Pick<ReplayNote, 'channel' | 'timeUs'>): ReplayNote {
  return { type: 'normal', ...overrides };
}

describe('replay-arrangement', () => {
  test('a long note SCATTER moved returns to its recorded lane', () => {
    const replay: BeMusicReplay = {
      format: 'be-music-replay',
      version: '0.0.0',
      clock: { unit: 'us', origin: 'chart-zero' },
      chart: {
        sourceFormat: 'bms',
        laneMode: '7 KEY SP',
        lnMode: 1,
        judgeRank: { rank: { value: 2, unit: 'index' } },
        notes: [
          replayNote({
            channel: '15',
            sourceChannel: '11',
            timeUs: 1_000_000,
            endTimeUs: 2_000_000,
            type: 'long',
            lnMode: 1,
          }),
        ],
      },
      inputs: [],
      play: {
        inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
        mode: 'manual',
        autoScratch: { p1: false, p2: false },
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        gauge: { p1: 'GROOVE' },
        randomLane: { p1: 'SCATTER' },
      },
    };
    const parsed = parseReplay(serializeReplay(replay));
    const target = {
      notes: [note('11', 1, 2)],
      landmineNotes: [],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
    };
    expect(parsed.play.randomLane).toEqual({ p1: 'SCATTER' });
    expect(applyReplayArrangement(parsed.chart.notes, target)).toEqual({ ok: true });
    expect(target.notes).toEqual([note('15', 1, 2)]);
  });

  test('re-applies a mirrored arrangement onto the original channels', () => {
    // Original chart: lane 11 at 1.0s, lane 13 at 2.0s. Recorded (mirrored): 15 at 1.0s, 13 at 2.0s.
    const target = {
      notes: [note('11', 1), note('13', 2)],
      landmineNotes: [],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
    };
    const result = applyReplayArrangement(
      [
        replayNote({ channel: '15', sourceChannel: '11', timeUs: 1_000_000 }),
        replayNote({ channel: '13', timeUs: 2_000_000 }),
      ],
      target,
    );
    expect(result).toEqual({ ok: true });
    expect(target.notes.map((entry) => entry.channel)).toEqual(['15', '13']);
  });

  test('tells the notes of two #CONDITIONAL branches on one lane at one time apart', () => {
    const branchNote = (branch: number) => ({
      ...note('11', 1),
      event: { channel: '11', prepared: { conditional: { block: 0, branch } } },
    });
    const recorded = (channel: string, branch: number) =>
      replayNote({ channel, sourceChannel: '11', timeUs: 1_000_000, conditional: { block: 0, branch } });
    const target = {
      notes: [branchNote(0), branchNote(1)],
      landmineNotes: [],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
    };
    expect(applyReplayArrangement([recorded('15', 1), recorded('13', 0)], target)).toEqual({ ok: true });
    expect(target.notes.map((entry) => entry.channel)).toEqual(['13', '15']);
  });

  test('matches long notes by tail time and keeps mines / invisibles / freezones separate', () => {
    const target = {
      notes: [note('11', 1, 2), note('12', 1), note('17', 3, 4)],
      landmineNotes: [note('13', 1)],
      invisibleNotes: [note('14', 1)],
      activeFreeZoneChannels: new Set(['17']),
    };
    const result = applyReplayArrangement(
      [
        replayNote({
          channel: '15',
          sourceChannel: '11',
          type: 'long',
          timeUs: 1_000_000,
          endTimeUs: 2_000_000,
          lnMode: 1,
        }),
        replayNote({ channel: '11', sourceChannel: '12', timeUs: 1_000_000 }),
        replayNote({ channel: '17', type: 'freezone', timeUs: 3_000_000, endTimeUs: 4_000_000 }),
        replayNote({ channel: '12', sourceChannel: '13', type: 'mine', timeUs: 1_000_000, damage: 4 }),
        replayNote({ channel: '13', sourceChannel: '14', type: 'invisible', timeUs: 1_000_000 }),
      ],
      target,
    );
    expect(result).toEqual({ ok: true });
    // The long note takes the recorded long channel — never the same-time normal note's channel.
    expect(target.notes.map((entry) => entry.channel)).toEqual(['15', '11', '17']);
    expect(target.landmineNotes[0]!.channel).toBe('12');
    expect(target.invisibleNotes[0]!.channel).toBe('13');
  });

  test('a KaleidBeat potion takes its recorded lane apart from a mine at the same time, and a dummy keeps its own', () => {
    const target = {
      notes: [note('11', 1)],
      landmineNotes: [
        note('13', 2),
        { ...note('13', 2), potion: true as const },
        { ...note('14', 2), dummy: true as const },
        { ...note('15', 2), potion: true as const, dummy: true as const },
      ],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
    };
    const result = applyReplayArrangement(
      [
        replayNote({ channel: '19', sourceChannel: '11', timeUs: 1_000_000 }),
        replayNote({ channel: '18', sourceChannel: '13', type: 'potion', timeUs: 2_000_000, recovery: 10 }),
        replayNote({ channel: '12', sourceChannel: '13', type: 'mine', timeUs: 2_000_000, damage: 4 }),
      ],
      target,
    );
    expect(result).toEqual({ ok: true });
    expect(target.landmineNotes.map((entry) => entry.channel)).toEqual(['12', '18', '14', '15']);
  });

  test('fails without mutating when the prepared chart has a note the log does not', () => {
    const target = {
      notes: [note('11', 1), note('12', 1.5)],
      landmineNotes: [],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
    };
    const result = applyReplayArrangement([replayNote({ channel: '11', timeUs: 1_000_000 })], target);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain('1500000');
    }
    expect(target.notes.map((entry) => entry.channel)).toEqual(['11', '12']);
  });

  test('fails when the log has extra notes the prepared chart does not', () => {
    const target = {
      notes: [note('11', 1)],
      landmineNotes: [],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
    };
    const result = applyReplayArrangement(
      [replayNote({ channel: '11', timeUs: 1_000_000 }), replayNote({ channel: '12', timeUs: 2_000_000 })],
      target,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain('unmatched');
    }
  });

  test('each note of a chord takes the lane recorded for its own', () => {
    const target = {
      notes: [note('11', 1), note('12', 1), note('13', 1)],
      landmineNotes: [],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
    };
    const result = applyReplayArrangement(
      [
        replayNote({ channel: '13', timeUs: 1_000_000 }),
        replayNote({ channel: '14', sourceChannel: '12', timeUs: 1_000_000 }),
        replayNote({ channel: '15', sourceChannel: '11', timeUs: 1_000_000 }),
      ],
      target,
    );
    expect(result).toEqual({ ok: true });
    expect(target.notes.map((entry) => entry.channel)).toEqual(['15', '14', '13']);
  });
});

test('original lanes keep simultaneous keysounds and unequal mine damage attached to their arranged lanes', () => {
  const target = {
    notes: [
      { channel: '11', seconds: 1, event: { channel: '11', value: '01' } },
      { channel: '12', seconds: 1, event: { channel: '12', value: '02' } },
      { channel: '13', seconds: 1, event: { channel: '13', value: '03' } },
    ],
    landmineNotes: [
      { channel: '11', seconds: 2, event: { channel: 'D1', damage: 1 } },
      { channel: '12', seconds: 2, event: { channel: 'D2', damage: 10 } },
    ],
    invisibleNotes: [],
    activeFreeZoneChannels: new Set<string>(),
  };
  const recorded = [
    replayNote({ channel: '11', sourceChannel: '12', timeUs: 1_000_000 }),
    replayNote({ channel: '12', sourceChannel: '11', timeUs: 1_000_000 }),
    replayNote({ channel: '13', timeUs: 1_000_000 }),
    replayNote({ channel: '11', sourceChannel: '12', timeUs: 2_000_000, type: 'mine', damage: 10 }),
    replayNote({ channel: '12', sourceChannel: '11', timeUs: 2_000_000, type: 'mine', damage: 1 }),
  ];
  expect(applyReplayArrangement(recorded, target)).toEqual({ ok: true });
  expect(target.notes.map((note) => [note.channel, note.event.value])).toEqual([
    ['12', '01'],
    ['11', '02'],
    ['13', '03'],
  ]);
  expect(target.landmineNotes.map((mine) => [mine.channel, mine.event.damage])).toEqual([
    ['12', 1],
    ['11', 10],
  ]);
});

test('a mismatched original lane fails atomically instead of assigning a different note', () => {
  const target = {
    notes: [note('11', 1), note('12', 1)],
    landmineNotes: [],
    invisibleNotes: [],
    activeFreeZoneChannels: new Set<string>(),
  };
  const before = structuredClone(target.notes);
  expect(
    applyReplayArrangement(
      [
        replayNote({ channel: '15', sourceChannel: '11', timeUs: 1_000_000 }),
        replayNote({ channel: '14', sourceChannel: '13', timeUs: 1_000_000 }),
      ],
      target,
    ).ok,
  ).toBe(false);
  expect(target.notes).toEqual(before);
});

describe('two objects of one lane at one time', () => {
  const resolvedChart = resolveChart(parseChart('#LNMODE 2\n#00111:01', 'bms'));
  const place = (target: Partial<Parameters<typeof applyReplayArrangement>[1]>, recorded: ReplayNote[]) =>
    applyReplayArrangement(recorded, {
      notes: [],
      landmineNotes: [],
      invisibleNotes: [],
      activeFreeZoneChannels: new Set<string>(),
      resolvedChart,
      ...target,
    });
  const long = { channel: '11', sourceChannel: '11', type: 'long' as const, timeUs: 1_000_000, endTimeUs: 2_000_000 };

  test('long notes keep the mode and the marks recorded for their lanes', () => {
    // The second is of the chart's mode, CN. The third is a copy of the first, which has no mark of the option.
    const notes = [
      { ...note('11', 1, 2), longNoteMode: 3 as const, generatedLongNote: true },
      { ...note('11', 1, 2) },
      { ...note('11', 1, 2), longNoteMode: 3 as const },
    ];
    const recorded = [
      replayNote({ ...long, channel: '13', lnMode: 2 }),
      replayNote({ ...long, channel: '14', lnMode: 3 }),
      replayNote({ ...long, channel: '15', lnMode: 3, generatedLongNote: true }),
    ];
    expect(place({ notes }, recorded)).toEqual({ ok: true });
    expect(notes.map(({ channel }) => channel)).toEqual(['15', '13', '14']);
  });

  test('a note and a copy of NOTES DOUBLE go to the lanes recorded for each', () => {
    const notes = [{ ...note('11', 1), doubled: true }, note('11', 1)];
    const invisibleNotes = [note('11', 1), { ...note('11', 1), doubled: true }];
    const at = { sourceChannel: '11', timeUs: 1_000_000 };
    const recorded = [
      replayNote({ ...at, channel: '13', type: 'normal' }),
      replayNote({ ...at, channel: '15', type: 'normal', doubled: true }),
      replayNote({ ...at, channel: '12', type: 'invisible', doubled: true }),
      replayNote({ ...at, channel: '14', type: 'invisible' }),
    ];
    expect(place({ notes, invisibleNotes }, recorded)).toEqual({ ok: true });
    expect(notes.map(({ channel }) => channel)).toEqual(['15', '13']);
    expect(invisibleNotes.map(({ channel }) => channel)).toEqual(['14', '12']);
  });

  test.each([
    ['the lanes recorded for each', 1, ['15', '13']],
    ['the lanes in order, when the replay does not number them', undefined, ['13', '15']],
  ] as const)('notes that share a place and a tag go to %s', (_, alternate, lanes) => {
    const conditional = { block: 0, branch: 3 };
    const event = { channel: '11', value: '0A', prepared: { conditional } };
    const alternates = () => [
      { ...note('11', 1), event },
      { ...note('11', 1), event, alternate: 1 },
    ];
    const [notes, invisibleNotes, landmineNotes] = [alternates(), alternates(), alternates()];
    const recorded = (['normal', 'invisible', 'mine'] as const).flatMap((type) => {
      const at = { sourceChannel: '11', timeUs: 1_000_000, type, ...(type === 'mine' ? { damage: 10 } : {}) };
      return [
        replayNote({ ...at, channel: '13', conditional: { ...conditional, alternate } }),
        replayNote({ ...at, channel: '15', conditional }),
      ];
    });
    expect(place({ notes, invisibleNotes, landmineNotes }, recorded)).toEqual({ ok: true });
    for (const list of [notes, invisibleNotes, landmineNotes])
      expect(list.map(({ channel }) => channel)).toEqual(lanes);
  });

  test.each([
    ['the lanes recorded for each', 1, ['15', '13']],
    ['the lanes in order, when the replay does not number them', undefined, ['13', '15']],
  ] as const)('notes without a tag that share a place go to %s', (_, alternate, lanes) => {
    const notes = [note('11', 1), { ...note('11', 1), alternate: 1 }];
    const at = { sourceChannel: '11', timeUs: 1_000_000, type: 'normal' } as const;
    const recorded = [replayNote({ ...at, channel: '13', alternate }), replayNote({ ...at, channel: '15' })];
    expect(place({ notes }, recorded)).toEqual({ ok: true });
    expect(notes.map(({ channel }) => channel)).toEqual(lanes);
  });

  test('a replay that does not mark the copies still tells long notes of two modes apart', () => {
    const notes = [{ ...note('11', 1, 2), longNoteMode: 3 as const, doubled: true }, note('11', 1, 2)];
    const recorded = [
      replayNote({ ...long, channel: '13', lnMode: 2 }),
      replayNote({ ...long, channel: '14', lnMode: 3 }),
    ];
    expect(place({ notes }, recorded)).toEqual({ ok: true });
    expect(notes.map(({ channel }) => channel)).toEqual(['14', '13']);
  });

  test('mines keep the damage and the silence recorded for their lanes', () => {
    const mine = { channel: '11', seconds: 1 };
    const landmineNotes = [
      { ...mine, event: { channel: 'D1', value: '0A' } },
      { ...mine, event: { channel: 'D1', value: 'ZZ' } },
      { ...mine, event: { channel: 'D1', value: '0A', bmson: { damage: 1.5 } } },
      { ...mine, event: { channel: 'D1', value: '0A' }, silent: true as const },
    ];
    const recordedMine = { sourceChannel: '11', type: 'mine' as const, timeUs: 1_000_000 };
    const recorded = [
      replayNote({ ...recordedMine, channel: '12', damage: 10, silent: true }),
      replayNote({ ...recordedMine, channel: '13', damage: 1.5 }),
      replayNote({ ...recordedMine, channel: '14', damage: 10 }),
      replayNote({ ...recordedMine, channel: '15', damage: resolveLandmineDamage({ value: 'ZZ' }) }),
    ];
    expect(place({ landmineNotes }, recorded)).toEqual({ ok: true });
    expect(landmineNotes.map(({ channel }) => channel)).toEqual(['14', '15', '13', '12']);
  });

  test('a note whose mode is not the recorded one still takes the lane', () => {
    const notes = [{ ...note('11', 1, 2), longNoteMode: 1 as const }];
    expect(place({ notes }, [replayNote({ ...long, channel: '15', lnMode: 3 })])).toEqual({ ok: true });
    expect(notes[0]!.channel).toBe('15');
  });
});
