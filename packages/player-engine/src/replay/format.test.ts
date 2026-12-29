import { resolveReplayArrangedNotes } from './arranged-notes.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  isReplayDefaultNote,
  isReplayNotePlayed,
  resolveReplayNotesEndUs,
  resolveReplayConditionalBranch,
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  parseReplay,
  REPLAY_FILE_SUFFIX,
  ReplayParseError,
  resolveReplayFilename,
  serializeReplay,
  type BeMusicReplay,
  type ReplayConditionalBlock,
  type ReplayNote,
} from './format.ts';
import { resolveReplayBlockTimes, resolveReplayNoteEntry } from './conditional-blocks.ts';

function makeReplay(): BeMusicReplay {
  return {
    format: BE_MUSIC_REPLAY_FORMAT,
    version: BE_MUSIC_REPLAY_VERSION,
    createdAt: '2026-08-17T01:02:03.456Z',
    recorder: { name: 'be-music-web', version: '0.5.0', build: '6471cd16', engine: '0.8.0', platform: 'web' },
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      title: 'Song / Title: Test',
      subtitle: 'ANOTHER',
      artist: 'composer',
      genre: 'genre',
      playLevel: '12',
      difficulty: 3,
      sha256: 'a'.repeat(64),
      md5: 'c'.repeat(32),
      chartFingerprint: `bmfp0:${'a'.repeat(64)}`,
      playFingerprint: `bmfp0:${'b'.repeat(64)}`,
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      total: { value: 300, unit: 'absolute' },
      lnMode: 2,
      judgeRank: {
        rank: { value: 2, unit: 'index' },
        defExRank: 100,
        timeline: [{ timeUs: 4_000_000, exRankValue: 48 }],
      },
      notes: [
        { channel: '11', type: 'normal', timeUs: 500_000 },
        { channel: '12', type: 'long', timeUs: 1_000_000, endTimeUs: 2_000_000, lnMode: 2 },
        { channel: '13', type: 'mine', timeUs: 1_500_000, damage: 10 },
        { channel: '14', type: 'invisible', timeUs: 1_600_000 },
        { channel: '17', type: 'freezone', timeUs: 1_700_000, endTimeUs: 1_900_000 },
      ],
    },
    inputs: [
      { timeUs: 499_000, action: 'down', channels: ['11'], source: 0, code: 'KeyZ' },
      { timeUs: 520_000, action: 'up', channels: ['11', '12'], source: 3, code: 'touch' },
      { timeUs: 600_000, action: 'down', channels: ['16'], source: 1, spin: 'ccw' },
      { timeUs: 640_000, action: 'up', channels: ['13'], source: 2, inferred: true },
    ],
    play: {
      inputSources: [
        { id: 0, kind: 'key', device: 'keyboard', label: 'z' },
        { id: 1, kind: 'turntable', device: 'controller', label: 'tt', direction: 'down' },
        { id: 2, kind: 'key', device: 'keyboard', label: 'x' },
        { id: 3, kind: 'button', device: 'touch', label: 'z' },
      ],
      analogScratch: { algorithm: 'be-music/1', thresholdTicks: 2, stopMs: 100 },
      mode: 'manual',
      autoScratch: true,
      longNoteSemantics: 0,
      beatorajaRules: '0.9.0',
      controlInputs: [
        { timeUs: 300_000, action: 'down', button: '1P-start', code: 'KeyQ' },
        { timeUs: 350_000, action: 'up', button: '1P-start' },
      ],
      gauge: 'HARD',
      randomLane: { p1: 'MIRROR', p2: 'RANDOM' },
      dpFlip: true,
      judgeWindowOverrideMs: 500,
      randomDraws: [
        { command: 'RANDOM', range: 3, value: 2 },
        { command: 'SETRANDOM', range: 1, value: 4 },
        { command: 'SWITCH', range: 2, value: 1 },
      ],
      end: { reason: 'quit', timeUs: 1_234_567 },
      endOnFailure: true,
      course: { kind: 'grade', gaugeSet: 'lr2', judge: 'no-good', carryIn: { gauge: 62.4, combo: 31, maxCombo: 120 } },
      native: { hiSpeed: 2.5, skin: 'default', assist: false, memo: null },
    },
    results: {
      native: {
        ruleset: 'be-music/native',
        judge: { pgreat: 1, great: 1, good: 0, bad: 0, poor: 1, emptyPoor: 2 },
        fast: 1,
        slow: 0,
        exScore: 3,
        noteCount: 3,
        maxCombo: 2,
        score: 100000,
        djLevel: 'AA',
        gauge: { type: 'HARD', final: 0, cleared: false, failedMidPlay: true },
        course: { combo: 0, maxCombo: 120 },
      },
    },
  };
}

function corrupt(mutate: (value: any) => void): unknown {
  const value = JSON.parse(serializeReplay(makeReplay()));
  mutate(value);
  return value;
}

describe('replay format', () => {
  test('keeps the .bmd mark, drops a false one and rejects one that is not a boolean', () => {
    const replay = makeReplay();
    replay.chart.bmd = true;
    expect(parseReplay(serializeReplay(replay))).toEqual(replay);
    const unmarked = JSON.parse(serializeReplay(makeReplay()));
    unmarked.chart.bmd = false;
    expect(parseReplay(JSON.stringify(unmarked)).chart).not.toHaveProperty('bmd');
    unmarked.chart.bmd = 'yes';
    expect(() => parseReplay(JSON.stringify(unmarked))).toThrow(/chart\.bmd/);
  });

  test.each(['minePoor', 'judgedNotes'] as const)('preserves %s and rejects negative or fractional counts', (field) => {
    const replay = makeReplay();
    replay.results!.native![field] = 1;
    expect(parseReplay(serializeReplay(replay))).toEqual(replay);
    for (const value of [-1, 0.5, '1']) {
      expect(() =>
        parseReplay(
          corrupt((log) => {
            log.results.native[field] = value;
          }),
        ),
      ).toThrow(`${field}: expected a non-negative integer`);
    }
  });

  test.each([true, false])('preserves fullCombo=%s and rejects non-boolean values', (fullCombo) => {
    const replay = makeReplay();
    replay.results!.native!.fullCombo = fullCombo;
    expect(parseReplay(serializeReplay(replay)).results!.native!.fullCombo).toBe(fullCombo);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.results.native.fullCombo = 0;
        }),
      ),
    ).toThrow(/fullCombo: expected a boolean/);
    expect(parseReplay(serializeReplay(makeReplay())).results!.native).not.toHaveProperty('fullCombo');
  });

  test('preserves playedNoteCount, leaves an older result without it, and rejects anything but a count', () => {
    const replay = makeReplay();
    replay.results!.native!.playedNoteCount = 7;
    expect(parseReplay(serializeReplay(replay)).results!.native!.playedNoteCount).toBe(7);
    for (const invalid of [-1, 1.5, '7', null]) {
      const value = JSON.parse(serializeReplay(replay));
      value.results.native.playedNoteCount = invalid;
      expect(() => parseReplay(value)).toThrow(/playedNoteCount: expected a non-negative integer/);
    }
    expect(parseReplay(serializeReplay(makeReplay())).results!.native).not.toHaveProperty('playedNoteCount');
  });

  test('serializeReplay → parseReplay round-trips every field', () => {
    const replay = makeReplay();
    expect(parseReplay(serializeReplay(replay))).toEqual(replay);
    // An already-parsed value is accepted too.
    expect(parseReplay(JSON.parse(serializeReplay(replay)))).toEqual(replay);
  });

  test('round-trips a minimal replay without any optional field', () => {
    const minimal: BeMusicReplay = {
      format: BE_MUSIC_REPLAY_FORMAT,
      version: BE_MUSIC_REPLAY_VERSION,
      clock: { unit: 'us', origin: 'chart-zero' },
      chart: {
        sourceFormat: 'bmson',
        laneMode: '7 KEY SP',
        lnMode: 1,
        judgeRank: {},
        notes: [],
      },
      inputs: [],
      play: {
        inputSources: [],
        mode: 'auto',
        autoScratch: false,
        longNoteSemantics: 0,
        end: { reason: 'complete' },
        beatorajaRules: '0.9.0',
        gauge: 'GROOVE',
      },
    };
    const parsed = parseReplay(serializeReplay(minimal));
    expect(parsed).toEqual(minimal);
    expect(parsed.results).toBeUndefined();
    expect(parsed.chart).not.toHaveProperty('sha256');
    expect(parsed.chart).not.toHaveProperty('md5');
    expect(parsed.chart).not.toHaveProperty('chartFingerprint');
    expect(parsed.chart).not.toHaveProperty('playFingerprint');
  });

  test('rejects #RANDOM draws that no control-flow line could have made', () => {
    for (const randomDraws of [
      3,
      [2],
      [{ command: 'IF', range: 2, value: 1 }],
      [{ command: 'RANDOM', range: 0, value: 1 }],
      [{ command: 'RANDOM', range: 2, value: 3 }],
      [{ command: 'RANDOM', range: 2, value: 1.5 }],
      [{ command: 'SETRANDOM', range: 2, value: 1 }],
      [{ command: 'SWITCH', range: 2, value: '1' }],
    ]) {
      const log = makeReplay() as unknown as { play: Record<string, unknown> };
      log.play.randomDraws = randomDraws;
      expect(() => parseReplay(JSON.stringify(log))).toThrow(/play\.randomDraws/);
    }
  });

  test('chart.reversalTimeUs survives the round-trip and stays absent when the chart has none', () => {
    // LR2 negative-BPM reversal (#134): the recorder stamps the reversal instant so re-simulations freeze
    // judging at the same point. It must survive serialize → parse untouched.
    const replay = makeReplay();
    replay.chart.reversalTimeUs = 2_000_000;
    const parsed = parseReplay(serializeReplay(replay));
    expect(parsed.chart.reversalTimeUs).toBe(2_000_000);
    expect(parsed).toEqual(replay);

    // A chart without a reversal keeps the key ABSENT (deleted), not `undefined`, so `toEqual` comparisons and
    // JSON output stay canonical.
    const withoutReversal = parseReplay(serializeReplay(makeReplay()));
    expect(withoutReversal.chart).not.toHaveProperty('reversalTimeUs');
  });

  test('play.tempo survives the round-trip, a tempo of 1 is dropped and a non-positive one is refused', () => {
    const replay = makeReplay();
    replay.play.tempo = 0.75;
    const parsed = parseReplay(serializeReplay(replay));
    expect(parsed.play.tempo).toBe(0.75);
    expect(parsed).toEqual(replay);
    // Logs without the field (every log before it existed) played at tempo 1.
    expect(parseReplay(serializeReplay(makeReplay())).play).not.toHaveProperty('tempo');
    const unit = makeReplay() as unknown as { play: Record<string, unknown> };
    unit.play.tempo = 1;
    expect(parseReplay(JSON.stringify(unit)).play).not.toHaveProperty('tempo');
    for (const tempo of [0, -0.5, 'fast']) {
      const log = makeReplay() as unknown as { play: Record<string, unknown> };
      log.play.tempo = tempo;
      expect(() => parseReplay(JSON.stringify(log))).toThrow(/play\.tempo/);
    }
  });

  test('writes the unstable version 0.0.0 and rejects a replay of any other', () => {
    expect(BE_MUSIC_REPLAY_VERSION).toBe('0.0.0');
    // Replays had the number 0 before.
    for (const version of [0, 1, '1.0.0', undefined])
      expect(() =>
        parseReplay(
          corrupt((value) => {
            value.version = version;
          }),
        ),
      ).toThrow(/^version:/);
  });

  test('round-trips the input-source table and the analog scratch algorithm', () => {
    const parsed = parseReplay(serializeReplay(makeReplay()));
    expect(parsed.play.inputSources).toEqual(makeReplay().play.inputSources);
    expect(parsed.play.analogScratch).toEqual({ algorithm: 'be-music/1', thresholdTicks: 2, stopMs: 100 });
    expect(parsed.inputs.map((input) => input.source)).toEqual([0, 3, 1, 2]);
  });

  // Replays recorded before input sources are rejected rather than guessed (#605): the format is still revision 0.
  test('rejects a log without input sources, or whose inputs name no source', () => {
    expect(() =>
      parseReplay(
        corrupt((value) => {
          delete (value.play as Record<string, unknown>).inputSources;
        }),
      ),
    ).toThrow(/^play\.inputSources: required/);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          const input = (value.inputs as Array<Record<string, unknown>>)[0]!;
          delete input.source;
        }),
      ),
    ).toThrow(/^inputs\[0\]\.source: expected a non-negative integer/);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          (value.inputs as Array<Record<string, unknown>>)[1]!.source = 9;
        }),
      ),
    ).toThrow(/^inputs\[1\]\.source: no input source 9/);
  });

  test('validates the input-source table: unique ids, kinds, devices, labels and turntable directions', () => {
    const withSources = (inputSources: unknown[]) =>
      corrupt((value) => {
        value.inputs = [];
        (value.play as Record<string, unknown>).inputSources = inputSources;
      });
    const key = { id: 0, kind: 'key', device: 'keyboard', label: 'z' };
    expect(parseReplay(withSources([key])).play.inputSources).toEqual([key]);
    expect(() => parseReplay(withSources([key, { ...key, label: 'x' }]))).toThrow(/\[1\]\.id: duplicate id 0/);
    expect(() => parseReplay(withSources([{ ...key, kind: 'pedal' }]))).toThrow(/\.kind:/);
    expect(() => parseReplay(withSources([{ ...key, device: 'gamepad' }]))).toThrow(/\.device:/);
    // Labels are normalised names, never device strings.
    expect(() => parseReplay(withSources([{ ...key, label: 'Xbox 360 Controller (Vendor: 045e)' }]))).toThrow(
      /\.label:/,
    );
    expect(() => parseReplay(withSources([{ ...key, label: '' }]))).toThrow(/\.label:/);
    expect(() => parseReplay(withSources([{ ...key, id: -1 }]))).toThrow(/\.id:/);
    const turntable = { id: 1, kind: 'turntable', device: 'controller', label: 'tt' };
    expect(() => parseReplay(withSources([turntable]))).toThrow(/\.direction: expected 'up' \| 'down' on a turntable/);
    expect(() => parseReplay(withSources([{ ...turntable, direction: 'left' }]))).toThrow(/\.direction:/);
    expect(() => parseReplay(withSources([{ ...key, direction: 'up' }]))).toThrow(/only a turntable source/);
    // A device name (recorded only when the player opted in) is kept when well-formed.
    const pad = { ...turntable, direction: 'up', deviceName: 'Controller (Vendor: 1ccf Product: 1018)' };
    expect(parseReplay(withSources([pad])).play.inputSources).toEqual([pad]);
    expect(() => parseReplay(withSources([{ ...pad, deviceName: '' }]))).toThrow(/\.deviceName:/);
    expect(() => parseReplay(withSources([{ ...pad, deviceName: 'x'.repeat(129) }]))).toThrow(/\.deviceName:/);
    expect(() => parseReplay(withSources([{ ...pad, deviceName: 'pad\n' }]))).toThrow(/\.deviceName:/);
    expect(() => parseReplay(withSources([{ ...pad, deviceName: 1018 }]))).toThrow(/\.deviceName:/);
    // Fields that are not part of a source are refused.
    expect(() => parseReplay(withSources([{ ...turntable, direction: 'up', gamepadId: 'Vendor 045e' }]))).toThrow(
      /^play\.inputSources\[0\]\.gamepadId: unknown field$/,
    );
  });

  test('validates play.analogScratch', () => {
    const withAnalog = (analogScratch: unknown) =>
      corrupt((value) => {
        (value.play as Record<string, unknown>).analogScratch = analogScratch;
      });
    expect(parseReplay(withAnalog({ algorithm: 'be-music/1' })).play.analogScratch).toEqual({
      algorithm: 'be-music/1',
    });
    expect(() => parseReplay(withAnalog({ algorithm: '' }))).toThrow(/analogScratch\.algorithm/);
    expect(() => parseReplay(withAnalog({ algorithm: 'x', stopMs: -1 }))).toThrow(/analogScratch\.stopMs/);
    expect(() => parseReplay(withAnalog({ algorithm: 'x', thresholdTicks: 1.5 }))).toThrow(
      /analogScratch\.thresholdTicks/,
    );
  });

  test('rejects invalid JSON and wrong format / version / clock markers', () => {
    expect(() => parseReplay('{oops')).toThrow(ReplayParseError);
    expect(() => parseReplay('{oops')).toThrow(/invalid JSON/);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.format = 'other-format';
        }),
      ),
    ).toThrow(/^format:/);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.version = 2;
        }),
      ),
    ).toThrow(/^version:/);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.clock.unit = 'ms';
        }),
      ),
    ).toThrow(/^clock:/);
  });

  test('reads a course stage without a carry-in and rejects malformed course fields', () => {
    const first = parseReplay(
      corrupt((value) => {
        value.play.course = { kind: 'expert' };
      }),
    );
    expect(first.play.course).toEqual({ kind: 'expert' });
    for (const [mutate, message] of [
      [(value: any) => (value.play.course.kind = 'dan'), "play.course.kind: expected 'grade' | 'expert' | 'nonstop'"],
      [(value: any) => (value.play.course.gaugeSet = '8k'), 'play.course.gaugeSet'],
      [(value: any) => (value.play.course.judge = 'no-bad'), 'play.course.judge'],
      [
        (value: any) => (value.play.course.carryIn.combo = -1),
        'play.course.carryIn.combo: expected a non-negative integer',
      ],
      [(value: any) => (value.play.course.carryIn.gauge = 'full'), 'play.course.carryIn.gauge'],
    ] as const) {
      expect(() => parseReplay(corrupt(mutate))).toThrow(message);
    }
  });

  test('reports the field path of structural problems', () => {
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs = {};
        }),
      ),
    ).toThrow('inputs: expected an array');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs[0].inferred = true;
        }),
      ),
    ).toThrow("inputs[0].inferred: expected true on an 'up'");
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs[0].code = '';
        }),
      ),
    ).toThrow('inputs[0].code: expected a non-empty string');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs[0].code = 90;
        }),
      ),
    ).toThrow('inputs[0].code: expected a non-empty string');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.play.controlInputs[0].button = '';
        }),
      ),
    ).toThrow('play.controlInputs[0].button: expected a non-empty string');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.play.controlInputs[1].action = 'press';
        }),
      ),
    ).toThrow("play.controlInputs[1].action: expected 'down' | 'up'");
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.play.controlInputs = {};
        }),
      ),
    ).toThrow('play.controlInputs: expected an array');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs[0].spin = 'left';
        }),
      ),
    ).toThrow("inputs[0].spin: expected 'cw' | 'ccw' on a 'down'");
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs[1].spin = 'cw';
        }),
      ),
    ).toThrow("inputs[1].spin: expected 'cw' | 'ccw' on a 'down'");
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs[0].action = 'press';
        }),
      ),
    ).toThrow("inputs[0].action: expected 'down' | 'up'");
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.inputs[0].channels = [11];
        }),
      ),
    ).toThrow('inputs[0].channels[0]: expected a normalized playable lane');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.chart.notes[1].type = 'weird';
        }),
      ),
    ).toThrow(/chart\.notes\[1\]\.type/);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          delete value.chart.notes[0].timeUs;
        }),
      ),
    ).toThrow('chart.notes[0].timeUs: expected a finite number');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.chart.judgeRank.rank = 2;
        }),
      ),
    ).toThrow('chart.judgeRank.rank: expected an object');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.chart.judgeRank.rank = { value: 2, unit: 'rank' };
        }),
      ),
    ).toThrow('chart.judgeRank.rank.unit: expected index or percent');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.chart.lnMode = 5;
        }),
      ),
    ).toThrow('chart.lnMode: expected 1 | 2 | 3');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.chart.chartFingerprint = 42;
        }),
      ),
    ).toThrow('chart.chartFingerprint: expected a string');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.chart.playFingerprint = 42;
        }),
      ),
    ).toThrow('chart.playFingerprint: expected a string');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.play.gauge = 'SUPER';
        }),
      ),
    ).toThrow(/play\.gauge/);
    expect(() =>
      parseReplay(
        corrupt((value) => {
          delete value.results.native.judge.pgreat;
        }),
      ),
    ).toThrow('results.native.judge.pgreat: expected a finite number');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.recorder = 'be-music-web';
        }),
      ),
    ).toThrow('recorder: expected an object');
    expect(() =>
      parseReplay(
        corrupt((value) => {
          value.recorder.version = 5;
        }),
      ),
    ).toThrow('recorder.version: expected a string');
  });

  test('keeps only the recorder fields that are present', () => {
    const parsed = parseReplay(
      corrupt((value) => {
        value.recorder = { engine: '0.8.0' };
      }),
    );
    expect(parsed.recorder).toEqual({ engine: '0.8.0' });
  });

  test('refuses a field it does not know instead of dropping it (ADR 0075)', () => {
    // `unknown-fields.test.ts` tries every object of the format.
    for (const [add, message] of [
      [(value: any) => (value.futureRootField = true), 'futureRootField: unknown field'],
      [(value: any) => (value.chart.futureChartField = 'x'), 'chart.futureChartField: unknown field'],
      [(value: any) => (value.chart.notes[0].futureNoteField = 1), 'chart.notes[0].futureNoteField: unknown field'],
      [(value: any) => (value.inputs[0].futureInputField = 1), 'inputs[0].futureInputField: unknown field'],
      [(value: any) => (value.play.futurePlayField = 1), 'play.futurePlayField: unknown field'],
      [(value: any) => (value.results.native.futureResultField = 1), 'results.native.futureResultField: unknown field'],
      [(value: any) => (value.recorder.futureRecorderField = 'x'), 'recorder.futureRecorderField: unknown field'],
    ] as const)
      expect(() => parseReplay(corrupt(add))).toThrow(new ReplayParseError(message));
  });

  test('resolveReplayFilename sanitizes the title and stamps createdAt', () => {
    const replay = makeReplay();
    expect(resolveReplayFilename(replay)).toBe('Song Title Test-2026-08-17T01-02-03-456Z.bmplay.json');
    // An explicit `when` wins over the replay's own createdAt.
    expect(resolveReplayFilename(replay, new Date('2027-02-03T04:05:06.007Z'))).toBe(
      'Song Title Test-2027-02-03T04-05-06-007Z.bmplay.json',
    );
  });

  test("resolveReplayFilename falls back to 'play' / 'unknown-time'", () => {
    const replay = makeReplay();
    delete replay.chart.title;
    delete replay.createdAt;
    expect(resolveReplayFilename(replay)).toBe(`play-unknown-time${REPLAY_FILE_SUFFIX}`);

    // A title made entirely of filesystem-hostile characters sanitizes to nothing → 'play'.
    const hostile = makeReplay();
    hostile.chart.title = '<>:"/\\|?*';
    expect(resolveReplayFilename(hostile)).toBe('play-2026-08-17T01-02-03-456Z.bmplay.json');

    // A createdAt that does not parse as a date is reported as unknown-time.
    const badDate = makeReplay();
    badDate.createdAt = 'not-a-date';
    expect(resolveReplayFilename(badDate)).toBe(`Song Title Test-unknown-time${REPLAY_FILE_SUFFIX}`);
    expect(resolveReplayFilename(badDate).endsWith('.bmplay.json')).toBe(true);
  });
});

test('replay round-trip preserves mixed NONSTOP rank units and absolute TOTAL', () => {
  const replay = makeReplay();
  replay.chart.sourceFormat = 'bmson';
  replay.chart.total = { value: 300, unit: 'absolute' };
  replay.chart.judgeRank.stageRanks = [
    { timeUs: 0, rank: 125, table: 'bmson' },
    { timeUs: 1e6, rank: 150, table: 'bms-exrank' },
    { timeUs: 2e6, rank: 50, table: 'bms-exrank-change' },
  ];
  const parsed = parseReplay(serializeReplay(replay));
  expect(parsed.chart.total).toEqual({ value: 300, unit: 'absolute' });
  expect(parsed.chart.judgeRank.stageRanks).toEqual(replay.chart.judgeRank.stageRanks);
  for (const total of [{ value: 300, unit: 'bad' }, { value: 300 }, 300])
    expect(() => parseReplay({ ...replay, chart: { ...replay.chart, total } })).toThrow(/chart\.total/);
  expect(() =>
    parseReplay({
      ...replay,
      chart: {
        ...replay.chart,
        judgeRank: { ...replay.chart.judgeRank, stageRanks: [{ timeUs: 0, rank: 125, table: 'bad' }] },
      },
    }),
  ).toThrow(/stageRanks/);
});

test('preserves independent AUTO SCRATCH sides and rejects non-boolean switches', () => {
  const replay = makeReplay();
  replay.play.autoScratch1P = false;
  replay.play.autoScratch2P = true;
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject({
    autoScratch: true,
    autoScratch1P: false,
    autoScratch2P: true,
  });
  for (const key of ['autoScratch1P', 'autoScratch2P']) {
    const invalid = JSON.parse(serializeReplay(replay));
    invalid.play[key] = 1;
    expect(() => parseReplay(invalid)).toThrow(ReplayParseError);
  }
});

test('preserves the ANY KEY switch and rejects a non-boolean one', () => {
  const replay = makeReplay();
  expect(parseReplay(serializeReplay(replay)).play.anyKey).toBeUndefined();
  replay.play.anyKey = true;
  expect(parseReplay(serializeReplay(replay)).play.anyKey).toBe(true);
  const invalid = JSON.parse(serializeReplay(replay));
  invalid.play.anyKey = 'yes';
  expect(() => parseReplay(invalid)).toThrow(ReplayParseError);
});

test("round-trips the player's nanasigroove options, which must be part of the chart program (#1243)", () => {
  const replay = makeReplay();
  expect(parseReplay(serializeReplay(replay)).play.playerChartPlayOptions).toBeUndefined();
  replay.chart.chartPlayOptions = { version: 0, options: { random: 'MIRROR', notes: 'COPY', hellJudge: true } };
  replay.play.playerChartPlayOptions = { notes: 'COPY', hellJudge: true };
  expect(parseReplay(serializeReplay(replay)).play.playerChartPlayOptions).toEqual({ notes: 'COPY', hellJudge: true });
  const invalid = (mutate: (play: Record<string, unknown>) => void) => {
    const value = JSON.parse(serializeReplay(replay));
    mutate(value.play.playerChartPlayOptions);
    return value;
  };
  // A value the player cannot choose, a key that is no player option, and a value the program does not hold.
  expect(() => parseReplay(invalid((options) => (options.notes = 'TRIPLE')))).toThrow(ReplayParseError);
  expect(() => parseReplay(invalid((options) => (options.random = 'MIRROR')))).toThrow(ReplayParseError);
  expect(() => parseReplay(invalid((options) => (options.judge = 'GOOD2BAD')))).toThrow(ReplayParseError);
});

test('round-trips source long-note modifiers and rejects unknown variants', () => {
  for (const longNoteModifier of ['OFF', 'LEGACY', 'REMOVE'] as const) {
    const replay = makeReplay();
    replay.play.longNoteModifier = longNoteModifier;
    expect(parseReplay(serializeReplay(replay)).play.longNoteModifier).toBe(longNoteModifier);
  }
  const invalid = JSON.parse(serializeReplay(makeReplay()));
  invalid.play.longNoteModifier = 'CUSTOM';
  expect(() => parseReplay(invalid)).toThrow(ReplayParseError);
});

test('records EX-HARD independently of DEATH', () => {
  for (const gauge of ['EX-HARD', 'DEATH'] as const) {
    const replay = makeReplay();
    replay.play.gauge = gauge;
    expect(parseReplay(serializeReplay(replay)).play.gauge).toBe(gauge);
  }
});

test('round-trips the ASSIST EASY gauge without an AUTO SCRATCH flag', () => {
  const replay = makeReplay();
  replay.play.gauge = 'ASSIST-EASY';
  replay.play.autoScratch = false;
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject({ gauge: 'ASSIST-EASY', autoScratch: false });
});

test('round-trips confirmed beatoraja algorithms and rejects the internal Score variant', () => {
  for (const judgeAlgorithm of ['combo', 'duration', 'lowest'] as const) {
    const replay = makeReplay();
    replay.play.judgeAlgorithm = judgeAlgorithm;
    expect(parseReplay(serializeReplay(replay)).play.judgeAlgorithm).toBe(judgeAlgorithm);
  }
  const invalid = JSON.parse(serializeReplay(makeReplay()));
  invalid.play.judgeAlgorithm = 'score';
  expect(() => parseReplay(invalid)).toThrow(ReplayParseError);
});

test("round-trips LR2's GAMBOL level and rejects anything else", () => {
  for (const lr2Gambol of [1, 2] as const) {
    const replay = makeReplay();
    replay.play.lr2Gambol = lr2Gambol;
    expect(parseReplay(serializeReplay(replay)).play.lr2Gambol).toBe(lr2Gambol);
  }
  expect(parseReplay(serializeReplay(makeReplay())).play.lr2Gambol).toBeUndefined();
  const invalid = JSON.parse(serializeReplay(makeReplay()));
  invalid.play.lr2Gambol = 3;
  expect(() => parseReplay(invalid)).toThrow(ReplayParseError);
});

test('round-trips resolved BPM extrema and rejects invalid ranges', () => {
  const replay = makeReplay();
  replay.chart.bpmRange = { min: 120, max: 240 };
  replay.chart.headerBPM = 150;
  expect(parseReplay(serializeReplay(replay)).chart.bpmRange).toEqual({ min: 120, max: 240 });
  expect(parseReplay(serializeReplay(replay)).chart.headerBPM).toBe(150);
  for (const bpmRange of [{ min: 240, max: 120 }, { min: null, max: 240 }, { max: 240 }]) {
    const invalid = JSON.parse(serializeReplay(replay));
    invalid.chart.bpmRange = bpmRange;
    expect(() => parseReplay(invalid)).toThrow(ReplayParseError);
  }
});

test('mine modifiers and actual change counts round-trip with strict validation', () => {
  const replay = makeReplay();
  replay.play.mineModifier = 'REMOVE';
  replay.play.mineModifierChangeCount = 0;
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject({
    mineModifier: 'REMOVE',
    mineModifierChangeCount: 0,
  });
  expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, mineModifier: 'HIDE' } }))).toThrow(
    ReplayParseError,
  );
  for (const mineModifierChangeCount of [-1, 0.5, '1'])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, mineModifierChangeCount } }))).toThrow(
      ReplayParseError,
    );
});

test.each(['ADD_RANDOM', 'ADD_NEAR', 'ADD_BLANK'] as const)(
  '%s and silent mine flags round-trip with type validation',
  (mode) => {
    const replay = makeReplay();
    replay.play.mineModifier = mode;
    replay.chart.notes.push({ channel: '16', type: 'mine', timeUs: 0, damage: 10, silent: true });
    const parsed = parseReplay(serializeReplay(replay));
    expect(parsed.play.mineModifier).toBe(mode);
    expect(parsed.chart.notes.at(-1)?.silent).toBe(true);
    replay.chart.notes.at(-1)!.type = 'normal';
    expect(() => parseReplay(serializeReplay(replay))).toThrow(ReplayParseError);
  },
);

test.each(['NONE', 'CONTINUE', 'SURVIVAL_TO_GROOVE', 'BEST_CLEAR', 'SELECT_TO_UNDER'] as const)(
  'gauge policy %s round-trips and rejects unknown policies',
  (gaugeAutoShift) => {
    const replay = makeReplay();
    replay.play.gaugeAutoShift = gaugeAutoShift;
    expect(parseReplay(serializeReplay(replay)).play.gaugeAutoShift).toBe(gaugeAutoShift);
    expect(() =>
      parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, gaugeAutoShift: 'REVIVE' } })),
    ).toThrow(ReplayParseError);
  },
);

test('replay original lanes round-trip and reject malformed source identifiers', () => {
  const replay = makeReplay();
  replay.chart.notes[0]!.sourceChannel = '11';
  expect(parseReplay(serializeReplay(replay)).chart.notes[0]!.sourceChannel).toBe('11');
  for (const sourceChannel of ['D1', '1a', '111', 11, null])
    expect(() =>
      parseReplay(
        JSON.stringify({ ...replay, chart: { ...replay.chart, notes: [{ ...replay.chart.notes[0], sourceChannel }] } }),
      ),
    ).toThrow(ReplayParseError);
});

test.each([
  ['ADD_LN', 1],
  ['ADD_CN', 2],
  ['ADD_HCN', 3],
  ['ADD_ALL', 1],
] as const)('%s endpoints and effective modifier rate/count survive serialization', (longNoteModifier, lnMode) => {
  const replay = makeReplay();
  replay.play.longNoteModifier = longNoteModifier;
  replay.play.longNoteRate = 0.375;
  replay.play.longNoteModifierChangeCount = 1;
  replay.chart.notes = [
    {
      channel: '15',
      sourceChannel: '11',
      timeUs: 1_000_000,
      type: 'long',
      endTimeUs: 1_500_000,
      lnMode,
      generatedLongNote: true,
    },
  ];
  const parsed = parseReplay(serializeReplay(replay));
  expect(parsed.chart.notes).toEqual(replay.chart.notes);
  expect(parsed.play).toMatchObject({
    longNoteModifier,
    longNoteRate: 0.375,
    longNoteModifierChangeCount: 1,
  });
  for (const longNoteRate of [-0.1, 1.1, '1'])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, longNoteRate } }))).toThrow(
      ReplayParseError,
    );
  for (const bad of [{ type: 'normal' }, { endTimeUs: 1_000_000 }, { lnMode: undefined }, { generatedLongNote: false }])
    expect(() =>
      parseReplay(
        JSON.stringify({ ...replay, chart: { ...replay.chart, notes: [{ ...replay.chart.notes[0], ...bad }] } }),
      ),
    ).toThrow(ReplayParseError);
});

test('BEST CLEAR round-trips independent class gauges and the configured lower bound', () => {
  const replay = makeReplay();
  replay.play.gaugeAutoShift = 'BEST_CLEAR';
  replay.play.bottomShiftableGauge = 'EASY';
  replay.play.course = {
    kind: 'grade',
    carryIn: { gauge: 40, combo: 2, maxCombo: 4, gauges: { CLASS: 60, EXCLASS: 40, EXHARDCLASS: 0 } },
  };
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject(replay.play);
  for (const gauges of [
    { CLASS: 60 },
    { CLASS: 60, EXCLASS: 40, EXHARDCLASS: -1 },
    { CLASS: 60, EXCLASS: 40, EXHARDCLASS: 101 },
    { CLASS: 60, EXCLASS: 40, EXHARDCLASS: 0, NORMAL: 80 },
  ]) {
    const altered = {
      ...replay,
      play: { ...replay.play, course: { ...replay.play.course, carryIn: { ...replay.play.course.carryIn, gauges } } },
    };
    expect(() => parseReplay(JSON.stringify(altered))).toThrow(ReplayParseError);
  }
  expect(() =>
    parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, bottomShiftableGauge: 'HARD' } })),
  ).toThrow(ReplayParseError);
});

test('auto-shift gauge values take any ruleset’s ladder, and a course carry one course ladder whole (#933)', () => {
  const replay = makeReplay();
  replay.play.judgeRuleset = 'lr2';
  replay.play.gaugeAutoShift = 'BEST_CLEAR';
  replay.play.course = {
    kind: 'expert',
    carryIn: {
      gauge: 40,
      combo: 0,
      maxCombo: 0,
      gauges: { 'COURSE-EASY': 70, COURSE: 50, 'COURSE-HARD': 40, 'COURSE-DEATH': 0 },
    },
  };
  expect(parseReplay(serializeReplay(replay)).play.course?.carryIn?.gauges).toEqual(replay.play.course.carryIn!.gauges);
  for (const gauges of [
    { 'COURSE-EASY': 70, COURSE: 50, 'COURSE-HARD': 40 },
    { GRADE: 70, 'GRADE-HARD': 40, 'GRADE-DEATH': 0, CLASS: 50 },
    { GROOVE: 70, HARD: 40 },
  ]) {
    const altered = {
      ...replay,
      play: { ...replay.play, course: { ...replay.play.course, carryIn: { ...replay.play.course.carryIn!, gauges } } },
    };
    expect(() => parseReplay(JSON.stringify(altered))).toThrow(ReplayParseError);
  }
});

test('scroll modifier selection and actual-change fact round trip independently', () => {
  for (const changed of [false, true]) {
    const replay = makeReplay();
    replay.play.scrollModifier = 'REMOVE';
    replay.play.scrollModifierChanged = changed;
    expect(parseReplay(serializeReplay(replay)).play).toMatchObject({
      scrollModifier: 'REMOVE',
      scrollModifierChanged: changed,
    });
  }
  const replay = makeReplay();
  expect(() => parseReplay({ ...replay, play: { ...replay.play, scrollModifier: 'HIDE' } })).toThrow(/scrollModifier/);
  expect(() => parseReplay({ ...replay, play: { ...replay.play, scrollModifierChanged: 1 } })).toThrow(
    /scrollModifierChanged/,
  );
});

test("LR2's mania chart generators round-trip and reject malformed records", () => {
  const lr2Mania = {
    addNotes: 30,
    loudness: 0,
    addLongNotes: 100,
    addMines: 10,
    seed: '16777215',
    changes: { addNotes: 4, loudness: 0, addLongNotes: 9, addMines: 1 },
  };
  const replay = makeReplay();
  replay.play.lr2Mania = lr2Mania;
  expect(parseReplay(serializeReplay(replay)).play.lr2Mania).toEqual(lr2Mania);
  const broken = (change: (mania: Record<string, unknown>) => void) => {
    const raw = JSON.parse(serializeReplay(replay));
    change(raw.play.lr2Mania);
    return () => parseReplay(raw);
  };
  expect(broken((mania) => (mania.addNotes = 110))).toThrow(/0\.\.100/);
  expect(broken((mania) => (mania.seed = -1))).toThrow(/seed/);
  expect(broken((mania) => delete mania.changes)).toThrow(ReplayParseError);
  expect(broken((mania) => Object.assign(mania, { addNotes: 0, loudness: 0, addLongNotes: 0, addMines: 0 }))).toThrow(
    /at least one/,
  );
});

test('SOFTLANDING round-trips its level and drawn factors, and needs its timeline', () => {
  for (const scrollModifier of ['SOFTLANDING-1', 'SOFTLANDING-2'] as const) {
    const replay = makeReplay();
    const scrollModifierTimeline = [
      { beat: 0, speed: 1.5 },
      { beat: 4, speed: 0.5 },
    ];
    Object.assign(replay.play, { scrollModifier, scrollModifierChanged: true, scrollModifierTimeline });
    expect(parseReplay(serializeReplay(replay)).play).toMatchObject({ scrollModifier, scrollModifierTimeline });
    const missing = JSON.parse(serializeReplay(replay));
    delete missing.play.scrollModifierTimeline;
    expect(() => parseReplay(missing)).toThrow(/SOFTLANDING requires/);
    const late = JSON.parse(serializeReplay(replay));
    late.play.scrollModifierTimeline[0].beat = 1;
    expect(() => parseReplay(late)).toThrow(/initial beat zero/);
  }
});

test('scroll ADD preserves its parameters and effective curve, rejecting incomplete or malformed replay data', () => {
  const replay = makeReplay();
  Object.assign(replay.play, {
    scrollModifier: 'ADD',
    scrollSection: 4,
    scrollRate: 0.5,
    scrollModifierTimeline: [
      { beat: 0, speed: 1 },
      { beat: 12, speed: 0.75 },
    ],
  });
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject({
    scrollModifier: 'ADD',
    scrollSection: 4,
    scrollRate: 0.5,
    scrollModifierTimeline: replay.play.scrollModifierTimeline,
  });
  for (const changes of [
    { scrollSection: 0 },
    { scrollSection: 1025 },
    { scrollSection: 1.5 },
    { scrollRate: -0.1 },
    { scrollRate: 1.1 },
    { scrollModifierTimeline: undefined },
    { scrollModifierTimeline: [] },
    { scrollModifierTimeline: [{ beat: 1, speed: 1 }] },
    { scrollModifierTimeline: [{ beat: -1, speed: 1 }] },
    { scrollModifierTimeline: [{ beat: 0, speed: 'fast' }] },
    {
      scrollModifierTimeline: [
        { beat: 0, speed: 1 },
        { beat: 12, speed: 1 },
        { beat: 4, speed: 1 },
      ],
    },
  ])
    expect(() => parseReplay({ ...replay, play: { ...replay.play, ...changes } })).toThrow();
});

test('LR2 EXTRA records source and effective levels separately from conversion count and source tempo', () => {
  const replay = makeReplay();
  Object.assign(replay.play, {
    lr2ExtraMode: true,
    lr2ExtraLevel: 0,
    lr2ExtraEffectiveLevel: 2,
    lr2ExtraConvertedObjectCount: 12,
    lr2ExtraTempo: 0.75,
  });
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject({
    lr2ExtraMode: true,
    lr2ExtraLevel: 0,
    lr2ExtraEffectiveLevel: 2,
    lr2ExtraConvertedObjectCount: 12,
    lr2ExtraTempo: 0.75,
  });
  for (const field of ['lr2ExtraLevel', 'lr2ExtraEffectiveLevel'])
    for (const value of [-1, 1.5, 3, '1'])
      expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, [field]: value } }))).toThrow(
        ReplayParseError,
      );
  for (const lr2ExtraTempo of [0, -1, '1'])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, lr2ExtraTempo } }))).toThrow(
      ReplayParseError,
    );
  for (const lr2ExtraConvertedObjectCount of [-1, 1.5, '1'])
    expect(() =>
      parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, lr2ExtraConvertedObjectCount } })),
    ).toThrow(ReplayParseError);
  expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, lr2ExtraMode: 1 } }))).toThrow(
    ReplayParseError,
  );
});

test('EXTRA records depth, scratch and actual conversions with strict validation', () => {
  const replay = makeReplay();
  replay.play.extraNoteDepth = 2;
  replay.play.extraNoteScratch = true;
  replay.play.extraNoteChangeCount = 8;
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject({
    extraNoteDepth: 2,
    extraNoteScratch: true,
    extraNoteChangeCount: 8,
  });
  for (const extraNoteDepth of [-1, 1.5, 101, '1'])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, extraNoteDepth } }))).toThrow(
      ReplayParseError,
    );
  for (const extraNoteChangeCount of [-1, 1.5, '1'])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, extraNoteChangeCount } }))).toThrow(
      ReplayParseError,
    );
  expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, extraNoteScratch: 1 } }))).toThrow(
    ReplayParseError,
  );
});

test('battle reconstruction fields retain source variant, tempo and layout assists with strict parsing', () => {
  const replay = makeReplay();
  const descriptor = {
    battleMode: 'SP-TO-DP',
    battleSourceVariant: '7',
    battleTempo: 0.75,
    battleAssist1P: false,
    battleAssist2P: true,
    battleChangedObjectCount: 4,
    battleDroppedObjectCount: 1,
  };
  Object.assign(replay.play, descriptor);
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject(descriptor);
  for (const [field, value] of [
    ['battleMode', 'DUPLICATE'],
    ['battleSourceVariant', '8'],
    ['battleSourceVariant', 7],
    ['battleTempo', 0],
    ['battleTempo', -1],
    ['battleAssist1P', 1],
    ['battleAssist2P', 'true'],
    ['battleChangedObjectCount', -1],
    ['battleDroppedObjectCount', 1.5],
  ])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, [String(field)]: value } }))).toThrow(
      ReplayParseError,
    );
});

test('7-to-9 descriptors round-trip and reject invalid source settings', () => {
  const replay = makeReplay();
  const descriptor = {
    sevenToNinePattern: 6,
    sevenToNineType: 2,
    sevenToNineThresholdBPM: 120,
    sevenToNineApplied: true,
  };
  Object.assign(replay.play, descriptor);
  expect(parseReplay(serializeReplay(replay)).play).toMatchObject(descriptor);
  for (const [field, value] of [
    ['sevenToNinePattern', 7],
    ['sevenToNinePattern', -1],
    ['sevenToNinePattern', 1.5],
    ['sevenToNinePattern', '1'],
    ['sevenToNineType', 3],
    ['sevenToNineType', -1],
    ['sevenToNineThresholdBPM', '120'],
    ['sevenToNineApplied', 1],
  ])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, [String(field)]: value } }))).toThrow(
      ReplayParseError,
    );
});

test('bmson zero-total policy round-trips, preserves legacy absence and rejects invalid modes', () => {
  for (const bmsonTotalMode of ['beatoraja', 'spec'] as const) {
    const replay = makeReplay();
    replay.play.bmsonTotalMode = bmsonTotalMode;
    expect(parseReplay(serializeReplay(replay)).play.bmsonTotalMode).toBe(bmsonTotalMode);
  }
  expect(parseReplay(serializeReplay(makeReplay())).play).not.toHaveProperty('bmsonTotalMode');
  for (const bmsonTotalMode of ['SPEC', '', null, 0, true, {}]) {
    const replay = makeReplay();
    expect(() => parseReplay({ ...replay, play: { ...replay.play, bmsonTotalMode } })).toThrow(/play.bmsonTotalMode/);
  }
});

test('strict replay facts require normalized percentage TOTAL', () => {
  const replay = makeReplay();
  replay.play.bmsonTotalMode = 'spec';
  replay.chart.sourceFormat = 'bmson';
  replay.chart.total = { value: -100, unit: 'percent' };
  expect(() => parseReplay(serializeReplay(replay))).toThrow(/chart.total.*normalized/);
  delete replay.play.bmsonTotalMode;
  expect(() => parseReplay(serializeReplay(replay))).not.toThrow();
});

test('an LRX chart is recorded as LRX and read back', () => {
  const replay = makeReplay();
  replay.chart.sourceFormat = 'lrx';
  expect(parseReplay(serializeReplay(replay)).chart.sourceFormat).toBe('lrx');
  expect(() => parseReplay({ ...replay, chart: { ...replay.chart, sourceFormat: 'lrs' } })).toThrow(/sourceFormat/);
});

test('replay chart: #CONDITIONAL blocks and note tags round-trip and decide which notes were played', () => {
  const replay = makeReplay();
  const blocks = [{ timeUs: 2_000_000, defaultBranch: 1, branch: 0 }];
  replay.chart.conditionalBlocks = blocks;
  replay.chart.conditionalLamp = 'HARD';
  replay.chart.notes = [
    { channel: '11', type: 'normal', timeUs: 1_500_000, conditional: { block: 0, branch: 1 } },
    { channel: '11', type: 'normal', timeUs: 1_500_000, conditional: { block: 0, branch: 0 } },
    { channel: '11', type: 'normal', timeUs: 2_500_000, conditional: { block: 0, branch: 0 } },
    { channel: '11', type: 'normal', timeUs: 2_500_000, conditional: { block: 0, branch: 1 } },
  ];
  const parsed = parseReplay(serializeReplay(replay));
  expect(parsed.chart.conditionalBlocks).toEqual(blocks);
  expect(parsed.chart.conditionalLamp).toBe('HARD');
  expect(parsed.chart.notes.map((note) => isReplayNotePlayed(note, blocks))).toEqual([true, false, true, false]);
  expect(parsed.chart.notes.map((note) => isReplayDefaultNote(note, blocks))).toEqual([true, false, false, true]);
  // A block the play never evaluated keeps its default.
  const unreached = [{ timeUs: 2_000_000, defaultBranch: 1 }];
  expect(parsed.chart.notes.map((note) => isReplayNotePlayed(note, unreached))).toEqual([true, false, false, true]);
  expect(() =>
    parseReplay({ ...replay, chart: { ...replay.chart, conditionalBlocks: [{ timeUs: 0, defaultBranch: -1 }] } }),
  ).toThrow(/defaultBranch/);
  for (const conditionalLamp of [5, 'hard'])
    expect(() => parseReplay({ ...replay, chart: { ...replay.chart, conditionalLamp } })).toThrow(/conditionalLamp/);
});

test('a note tagged with a #CONDITIONAL block the chart does not have is rejected', () => {
  // The simulation would leave the note out, and a play that missed it would pass for a full combo.
  const replay = makeReplay();
  const tagged = { channel: '11', type: 'normal', timeUs: 1_500_000, conditional: { block: 0, branch: 0 } };
  const parse = (chart: object) => () => parseReplay({ ...replay, chart: { ...replay.chart, ...chart } });
  const blocks = [{ timeUs: 0, defaultBranch: 0 }];
  expect(parse({ notes: [tagged] })).toThrow(/chart\.notes\[0\]\.conditional\.block/);
  expect(parse({ notes: [tagged], conditionalBlocks: [] })).toThrow(/conditional\.block/);
  expect(parse({ notes: [tagged], conditionalBlocks: blocks })).not.toThrow();
  const beyond = { ...tagged, conditional: { block: 1, branch: 0 } };
  expect(parse({ notes: [tagged, beyond], conditionalBlocks: blocks })).toThrow(/chart\.notes\[1\]/);
  expect(parse({ arrangedNotes: { removed: [], added: [beyond] }, conditionalBlocks: blocks })).toThrow(
    /chart\.arrangedNotes\.added\[0\]/,
  );
});

test('the notes as the play laid them out round-trip beside those a #CONDITIONAL branch moved', () => {
  const replay = makeReplay();
  expect(resolveReplayArrangedNotes(replay.chart)).toBe(replay.chart.notes);
  replay.chart.conditionalBlocks = [{ timeUs: 2_000_000, defaultBranch: 1, branch: 0 }];
  replay.chart.notes = [{ channel: '11', type: 'normal', timeUs: 2_500_000 }];
  const added: ReplayNote[] = [
    { channel: '11', type: 'normal', timeUs: 1_500_000, conditional: { block: 0, branch: 1 } },
  ];
  replay.chart.arrangedNotes = { removed: [0], added };
  const parsed = parseReplay(serializeReplay(replay));
  expect(parsed.chart).toMatchObject({ notes: replay.chart.notes, arrangedNotes: replay.chart.arrangedNotes });
  expect(resolveReplayArrangedNotes(parsed.chart)).toEqual(added);
  for (const [arrangedNotes, error] of [
    [added, /chart\.arrangedNotes/],
    [{}, /chart\.arrangedNotes: expected the lists/],
    [{ removed: [], added: [{ channel: '11', type: 'tap', timeUs: 0 }] }, /chart\.arrangedNotes\.added\[0\]\.type/],
    [{ removed: [1], added: [] }, /chart\.arrangedNotes\.removed\[0\]/],
    [{ removed: [0, 0], added: [] }, /chart\.arrangedNotes\.removed\[1\]/],
  ] as const)
    expect(() => parseReplay({ ...replay, chart: { ...replay.chart, arrangedNotes } })).toThrow(error);
});

test('the tail a #CONDITIONAL branch moved round-trips beside the default one, and only on a note with a tail', () => {
  const replay = makeReplay();
  const note = { channel: '11', timeUs: 1_000_000, type: 'long' as const, endTimeUs: 3_000_000 };
  replay.chart.notes = [{ ...note, playedEndTimeUs: 4_000_000 }];
  expect(parseReplay(serializeReplay(replay)).chart.notes).toEqual(replay.chart.notes);
  const withNote = (value: object) => ({ ...replay, chart: { ...replay.chart, notes: [value] } });
  for (const bad of [
    { ...note, playedEndTimeUs: 1.5 },
    { ...note, playedEndTimeUs: '4' },
    { ...note, type: 'normal', endTimeUs: undefined, playedEndTimeUs: 4_000_000 },
    { ...note, playedEndTimeUs: 999_999 },
  ])
    expect(() => parseReplay(withNote(bad))).toThrow(/playedEndTimeUs/);
});

test('the notes of a replay end where the last note played does', () => {
  const tap = { channel: '11', type: 'normal' as const };
  const long = { ...tap, type: 'long' as const, timeUs: 1_000_000, endTimeUs: 3_000_000 };
  const branches = [0, 1].map((branch) => ({
    ...tap,
    timeUs: 5_000_000 + branch * 1e6,
    conditional: { block: 0, branch },
  }));
  expect(resolveReplayNotesEndUs({ notes: [] })).toBeUndefined();
  expect(resolveReplayNotesEndUs({ notes: [{ ...tap, timeUs: 2_000_000 }, long] })).toBe(3_000_000);
  expect(resolveReplayNotesEndUs({ notes: [long, { ...long, playedEndTimeUs: 4_000_000 }] })).toBe(4_000_000);
  const block = { timeUs: 5_000_000, defaultBranch: 0 };
  expect(resolveReplayNotesEndUs({ notes: branches, conditionalBlocks: [block] })).toBe(5_000_000);
  expect(resolveReplayNotesEndUs({ notes: branches, conditionalBlocks: [{ ...block, branch: 1 }] })).toBe(6_000_000);
});

test('replay chart: a two-player play keeps the branches of each player', () => {
  const replay = makeReplay();
  const note = (id: number, channel: string, branch: number): ReplayNote => ({
    channel,
    type: 'normal',
    timeUs: 2_500_000,
    conditional: { block: 0, branch },
  });
  replay.chart.notes = [note(0, '11', 0), note(1, '11', 1), note(2, '21', 0), note(3, '21', 1)];
  const played = (block: ReplayConditionalBlock): boolean[] => {
    replay.chart.conditionalBlocks = [block];
    const { chart } = parseReplay(serializeReplay(replay));
    expect(chart.conditionalBlocks).toEqual([block]);
    return chart.notes.map((entry) => isReplayNotePlayed(entry, chart.conditionalBlocks));
  };
  const block = { timeUs: 2_000_000, defaultBranch: 1 };
  expect(played({ ...block, branch: 0, secondPlayer: { branch: 1 } })).toEqual([true, false, false, true]);
  expect(played({ ...block, branch: 1, secondPlayer: { branch: 0 } })).toEqual([false, true, true, false]);
  // The 2P player never reached the block: their side keeps the default, whatever the 1P player took.
  expect(played({ ...block, branch: 0, secondPlayer: {} })).toEqual([true, false, false, true]);
  // Without the 2P player's own branch, one branch stands for every lane (an older replay, or a double-play one).
  expect(played({ ...block, branch: 0 })).toEqual([true, false, true, false]);
  expect(resolveReplayConditionalBranch({ branch: 0, secondPlayer: { branch: 1 } }, '16')).toBe(0);
  expect(resolveReplayConditionalBranch({ branch: 0, secondPlayer: { branch: 1 } }, '26')).toBe(1);
  expect(resolveReplayConditionalBranch({ branch: 0, secondPlayer: {} }, '26')).toBeUndefined();
  // A nested block that closed for the 2P player alone did so at its own time.
  expect(played({ ...block, branch: 0, secondPlayer: { branch: 0, timeUs: 3_000_000 } })).toEqual([
    true,
    false,
    false,
    true,
  ]);
  for (const [secondPlayer, message] of [
    [1, /secondPlayer/],
    [{ branch: -1 }, /secondPlayer\.branch/],
    [{ timeUs: 'soon' }, /secondPlayer\.timeUs/],
  ] as const) {
    expect(() =>
      parseReplay({ ...replay, chart: { ...replay.chart, conditionalBlocks: [{ ...block, secondPlayer }] } }),
    ).toThrow(message);
  }
});

test("replay chart: the 1P player's branch decides the notes its tempo moved, on either side", () => {
  const replay = makeReplay();
  replay.chart.conditionalBlocks = [{ timeUs: 2_000_000, defaultBranch: 1, branch: 0, secondPlayer: { branch: 1 } }];
  const withNote = (channel: string, branch: number, clock: unknown = true) => ({
    ...replay,
    chart: {
      ...replay.chart,
      notes: [{ channel, type: 'normal', timeUs: 2_500_000, conditional: { block: 0, branch, clock } }],
    },
  });
  const played = (channel: string, branch: number): boolean => {
    const { chart } = parseReplay(serializeReplay(parseReplay(withNote(channel, branch))));
    expect(chart.notes[0]!.conditional).toEqual({ block: 0, branch, clock: true });
    return isReplayNotePlayed(chart.notes[0]!, chart.conditionalBlocks);
  };
  for (const channel of ['11', '21']) {
    expect(played(channel, 0)).toBe(true);
    expect(played(channel, 1)).toBe(false);
  }
  expect(() => parseReplay(withNote('21', 0, 1))).toThrow(/conditional\.clock/);
});

test('replay chart: when a branch put a note where it is recorded', () => {
  const blocks = [
    { timeUs: 2_000_000, defaultBranch: 1, branch: 0, secondPlayer: { branch: 0, timeUs: 3_000_000 } },
    { timeUs: 4_000_000, defaultBranch: 1, branch: 0 },
  ];
  const entry = (note: Partial<ReplayNote>) => resolveReplayNoteEntry({ channel: '11', timeUs: 0, ...note }, blocks);
  expect(entry({})).toBeUndefined();
  expect(entry({ conditional: { block: 0, branch: 1 } })).toBeUndefined();
  // A `#DEFAULT` note was there from the start. At or after its block, the branch taken decides whether it stays.
  expect(entry({ conditional: { block: 0, branch: 1 }, timeUs: 1_999_999 })).toBeUndefined();
  expect(entry({ conditional: { block: 0, branch: 1 }, timeUs: 2_000_000 })).toEqual({
    fromUs: -Infinity,
    blockUs: 2_000_000,
  });
  expect(entry({ conditional: { block: 1, branch: 1 }, timeUs: 5_000_000, movedAtUs: 2_000_000 })).toEqual({
    fromUs: 2_000_000,
    blockUs: 4_000_000,
  });
  expect(entry({ conditional: { block: 0, branch: 0 } })).toEqual({ fromUs: 2_000_000, blockUs: 2_000_000 });
  // The 2P player reached the block of their own at another time.
  expect(entry({ channel: '21', conditional: { block: 0, branch: 0 } })).toEqual({
    fromUs: 3_000_000,
    blockUs: 3_000_000,
  });
  // A later block moved the note its branch had brought in, or one that belongs to no branch.
  expect(entry({ conditional: { block: 0, branch: 0 }, movedAtUs: 4_000_000 })).toEqual({
    fromUs: 4_000_000,
    blockUs: 2_000_000,
  });
  expect(entry({ conditional: { block: 0, branch: 0, clock: true }, movedAtUs: 4_000_000 })).toEqual({
    fromUs: 4_000_000,
  });
  // The blocks are taken in the order of the chart, so one stands back until those before it are past.
  const outOfOrder = [
    { timeUs: 4_000_000, defaultBranch: 1, branch: 0 },
    { timeUs: 3_000_000, defaultBranch: 1, branch: 0 },
  ];
  expect(resolveReplayBlockTimes(outOfOrder, '11')).toEqual([4_000_000, 4_000_000]);
  expect(resolveReplayBlockTimes(blocks, '21')).toEqual([3_000_000, 4_000_000]);
  // A nested block closes with the outer one, whose branch it is not in, at once.
  const closed = [
    { timeUs: 2_000_000, defaultBranch: 1, branch: 1 },
    { timeUs: 3_000_000, defaultBranch: 1, branch: 0 },
    { timeUs: 2_000_000, defaultBranch: 1, branch: 2 },
  ];
  expect(resolveReplayBlockTimes(closed, '11')).toEqual([2_000_000, 3_000_000, 2_000_000]);
  expect(
    resolveReplayNoteEntry({ channel: '11', timeUs: 3_000_000, conditional: { block: 1, branch: 0 } }, outOfOrder),
  ).toEqual({ fromUs: 4_000_000, blockUs: 4_000_000 });
});

test('what a press near a block had ahead survives serialization, and bad values are refused', () => {
  const replay = makeReplay();
  const down = (undecided: unknown, action = 'down') => ({
    ...replay,
    inputs: [{ ...replay.inputs[0]!, action, undecided }],
  });
  for (const undecided of [{}, { waited: true }, { noteTimeUs: 1_500 }, { waited: true, noteTimeUs: 1_500 }]) {
    const parsed = parseReplay(serializeReplay(parseReplay(down(undecided))));
    expect(parsed.inputs[0]!.undecided).toEqual(undecided);
  }
  expect(() => parseReplay(down({}, 'up'))).toThrow(/inputs\[0\]\.undecided/);
  expect(() => parseReplay(down({ waited: false }))).toThrow(/undecided\.waited/);
  expect(() => parseReplay(down({ noteTimeUs: 'soon' }))).toThrow(/undecided\.noteTimeUs/);
  const moved = (movedAtUs: unknown) => ({
    ...replay,
    chart: { ...replay.chart, notes: [{ channel: '11', type: 'normal', timeUs: 1_000, movedAtUs }] },
  });
  expect(parseReplay(serializeReplay(parseReplay(moved(500)))).chart.notes[0]!.movedAtUs).toBe(500);
  expect(() => parseReplay(moved('soon'))).toThrow(/movedAtUs/);
});

test('the rule markers and the Long Note Override survive serialization, and other values are refused', () => {
  const replay = makeReplay();
  replay.play.longNoteOverride = 'FORCE_CN';
  replay.play.longNoteOverrideChangeCount = 1;
  replay.chart.notes = [
    { channel: '11', timeUs: 1_000_000, type: 'long', endTimeUs: 1_500_000, lnMode: 2, sourceLNMode: 4 },
  ];
  const parsed = parseReplay(serializeReplay(replay));
  expect(parsed.play).toMatchObject({
    longNoteSemantics: 0,
    beatorajaRules: '0.9.0',
    longNoteOverride: 'FORCE_CN',
    longNoteOverrideChangeCount: 1,
  });
  expect(parsed.chart.notes).toEqual(replay.chart.notes);
  for (const bad of [
    { longNoteSemantics: undefined },
    { longNoteSemantics: 1 },
    { beatorajaRules: undefined },
    { beatorajaRules: '0.8.9' },
    { longNoteOverride: 'FORCE_HLN' },
    { longNoteOverrideChangeCount: -1 },
  ])
    expect(() => parseReplay(JSON.stringify({ ...replay, play: { ...replay.play, ...bad } }))).toThrow(
      ReplayParseError,
    );
});

test('keeps DX Mode wherever a replay names the ruleset', () => {
  const replay = makeReplay();
  Object.assign(replay.play, {
    judgeRuleset: 'dx',
    gauge: 'dx:EX-HARD',
    gauge2P: 'dx:HARD',
    battleMode: 'dx:BATTLE',
    randomLane: { p1: 'SYNCHRONIZE-RANDOM', p2: 'SYNCHRONIZE-RANDOM' },
    options: { judgeRuleset: 'dx', gauge: 'dx:EX-HARD', hiSpeed: 2 },
    optionChanges: [{ timeUs: 1, values: { gauge: 'dx:HARD' } }],
  });
  const { native } = replay.results!;
  replay.results = { native: { ...native!, gauge: { ...native!.gauge, source: 'dx' } } };
  expect(parseReplay(serializeReplay(replay))).toEqual(replay);
});

describe('play.openingMeasureUs', () => {
  test('round-trips with the negative times recorded before the chart', () => {
    const replay = makeReplay();
    replay.play.openingMeasureUs = 2_000_000;
    replay.play.end = { reason: 'quit', timeUs: -250_000 };
    replay.inputs = [{ timeUs: -500_000, action: 'down', channels: ['11'], source: 0 }];
    replay.play.optionChanges = [{ timeUs: -1_000_000, values: { hiSpeed: 2 } }];
    const parsed = parseReplay(serializeReplay(replay));
    expect(parsed.play).toMatchObject({
      openingMeasureUs: 2_000_000,
      end: { reason: 'quit', timeUs: -250_000 },
      optionChanges: replay.play.optionChanges,
    });
    expect(parsed.inputs).toEqual(replay.inputs);
  });

  test('must be a positive number', () => {
    for (const value of [0, -1, '1000000', null]) {
      const replay = makeReplay();
      const text = JSON.stringify({ ...replay, play: { ...replay.play, openingMeasureUs: value } });
      expect(() => parseReplay(text)).toThrow(/^play\.openingMeasureUs: expected a (positive|finite) number/);
    }
  });
});
