import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import { parseCourseReplay, type BeMusicCourseReplay } from './course.ts';
import { isReplayGivenUp, resolveReplayQuitUs, type ReplayEnd } from './end.ts';
import { parseReplay, type BeMusicReplay, type ReplayRulesetResult } from './format.ts';

const RESULT: ReplayRulesetResult = {
  ruleset: 'be-music/native',
  judge: { pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
  fast: 0,
  slow: 0,
  exScore: 2,
  noteCount: 1,
  maxCombo: 1,
  gauge: { type: 'GROOVE', final: 80, cleared: true, failedMidPlay: false },
};

const REPLAY: BeMusicReplay = {
  format: 'be-music-replay',
  version: '0.0.0',
  createdAt: '2026-12-29T00:00:00.000Z',
  clock: { unit: 'us', origin: 'chart-zero' },
  chart: {
    sourceFormat: 'bms',
    laneMode: '7 KEY SP',
    lnMode: 1,
    judgeRank: { rank: { value: 2, unit: 'index' } },
    notes: [
      { channel: '11', type: 'normal', timeUs: 1_000_000 },
      { channel: '12', type: 'long', timeUs: 2_000_000, endTimeUs: 3_000_000 },
    ],
    reversalTimeUs: 4_000_000,
  },
  inputs: [{ timeUs: 1_000_000, action: 'down', channels: ['11'], source: 0 }],
  play: {
    inputSources: [{ id: 0, device: 'keyboard', kind: 'key', label: 'z' }],
    mode: 'manual',
    rules: createReplayRules('lr2'),
    autoScratch: { p1: false, p2: false },
    gauge: { p1: 'GROOVE' },
    dpFlip: true,
    endOnFailure: true,
    randomLane: { p1: 'lr2:S-RANDOM' },
    end: { reason: 'complete' },
  },
  results: { native: RESULT },
};

const COURSE: BeMusicCourseReplay = {
  format: 'be-music-course-replay',
  version: '0.0.0',
  createdAt: '2026-12-29T00:00:00.000Z',
  course: { name: 'Dan', kind: 'grade', constraints: ['grade_mirror', 'no_good', 'gauge_lr2'], trophies: [] },
  stages: [{ played: true, replay: REPLAY }],
};

type Path = readonly [string | number, ...(string | number)[]];

/** `file` as a file holds it, with `value` at `path`; `undefined` takes the field out. */
function withValue(file: object, path: Path, value: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(file)) as Record<string | number, unknown>;
  let holder = copy;
  for (const key of path.slice(0, -1)) holder = holder[key] as Record<string | number, unknown>;
  holder[path.at(-1)!] = value;
  return JSON.parse(JSON.stringify(copy));
}

/** Values another program or a later version could write, which a reader must not take for one it knows (ADR 0076). */
describe('a value the reader does not know', () => {
  test('is in none of the replays of these tests as they are', () => {
    expect(parseReplay(JSON.stringify(REPLAY))).toEqual(REPLAY);
    expect(parseCourseReplay(JSON.stringify(COURSE))).toEqual(COURSE);
  });

  test.each<[Path, unknown, string]>([
    [['createdAt'], 'not a date', 'createdAt: expected an ISO 8601 time in UTC'],
    [['createdAt'], '2026-12-29', 'createdAt: expected an ISO 8601 time in UTC'],
    [['chart', 'laneMode'], '7keys', 'chart.laneMode: unknown lane mode "7keys"'],
    [['chart', 'laneMode'], undefined, 'chart.laneMode: unknown lane mode undefined'],
    [['chart', 'notes', 0, 'channel'], 'zz', 'chart.notes[0].channel: expected a normalized playable lane'],
    [['chart', 'notes', 0, 'channel'], '1a', 'chart.notes[0].channel: expected a normalized playable lane'],
    [['chart', 'notes', 0, 'endTimeUs'], 2_000_000, 'chart.notes[0].endTimeUs: expected a tail on a long note'],
    [['chart', 'notes', 1, 'endTimeUs'], undefined, 'chart.notes[1].endTimeUs: expected a tail on a long note'],
    [['chart', 'notes', 1, 'endTimeUs'], 1_999_999, 'chart.notes[1].endTimeUs: expected a tail on a long note'],
    [['chart', 'bmd'], 'yes', 'chart.bmd: expected a boolean'],
    [['inputs', 0, 'channels'], ['zz'], 'inputs[0].channels[0]: expected a normalized playable lane'],
    [['inputs', 0, 'channels'], [], 'inputs[0].channels: expected at least one lane'],
    [['play', 'autoScratch'], true, 'play.autoScratch: expected an object'],
    [['play', 'autoScratch'], undefined, 'play.autoScratch: expected an object'],
    [['play', 'autoScratch', 'p1'], 'yes', 'play.autoScratch.p1: expected a boolean'],
    [['play', 'autoScratch', 'p2'], undefined, 'play.autoScratch.p2: expected a boolean'],
    [['play', 'dpFlip'], 1, 'play.dpFlip: expected a boolean'],
    [['play', 'endOnFailure'], 'yes', 'play.endOnFailure: expected a boolean'],
    [['play', 'randomLane', 'p1'], 'random', 'play.randomLane.p1: expected OFF | MIRROR | RANDOM'],
    [['play', 'randomLane', 'p1'], 'dx:S-RANDOM', 'play.randomLane.p1: expected OFF | MIRROR | RANDOM'],
    [['results', 'lr2'], RESULT, 'results.lr2: unknown field'],
    [['results', 'native', 'ruleset'], 'lr2/99', "results.native.ruleset: expected 'be-music/native'"],
    [['results', 'native', 'gauge', 'cleared'], 'yes', 'results.native.gauge.cleared: expected a boolean'],
    [['results', 'native', 'gauge', 'failedMidPlay'], 1, 'results.native.gauge.failedMidPlay: expected a boolean'],
  ])('is refused at %j: %j', (path, value, message) => {
    expect(() => parseReplay(withValue(REPLAY, path, value))).toThrow(message);
  });

  test.each<[Path, unknown, string]>([
    [['createdAt'], 'yesterday', 'createdAt: expected an ISO 8601 time in UTC'],
    [['course', 'constraints', 0], 'MIRROR', 'course.constraints[0]: expected grade | grade_mirror'],
    [['course', 'release'], 'no', 'course.release: expected a boolean'],
  ])('is refused in a course replay at %j: %j', (path, value, message) => {
    expect(() => parseCourseReplay(withValue(COURSE, path, value))).toThrow(message);
  });
});

describe('how a play ended', () => {
  test.each<[ReplayEnd, number | undefined]>([
    [{ reason: 'complete' }, undefined],
    [{ reason: 'complete-at-reversal' }, undefined],
    [{ reason: 'quit', timeUs: -250_000 }, -250_000],
    [{ reason: 'quit-after-reversal', timeUs: 5_000_000 }, 5_000_000],
  ])('is read back: %j', (end, quitUs) => {
    const { play } = parseReplay(withValue(REPLAY, ['play', 'end'], end));
    expect(play.end).toEqual(end);
    expect(resolveReplayQuitUs(play.end)).toBe(quitUs);
    expect(isReplayGivenUp(play)).toBe(quitUs !== undefined);
  });

  test.each<[unknown, string]>([
    [undefined, 'play.end: expected an object'],
    [{ reason: 'aborted' }, 'play.end.reason: expected complete | complete-at-reversal | quit | quit-after-reversal'],
    // A play given up without the time it was given up at would be judged to its end.
    [{ reason: 'quit' }, 'play.end.timeUs: expected a finite number'],
    [{ reason: 'complete', timeUs: 1 }, 'play.end.timeUs: unknown field'],
  ])('is refused when it is half told: %j', (end, message) => {
    expect(() => parseReplay(withValue(REPLAY, ['play', 'end'], end))).toThrow(message);
  });

  test.each([{ reason: 'complete-at-reversal' }, { reason: 'quit-after-reversal', timeUs: 5_000_000 }])(
    'is by a reversal only on a chart that has one: %j',
    (end) => {
      const replay = withValue(REPLAY, ['chart', 'reversalTimeUs'], undefined) as object;
      expect(() => parseReplay(withValue(replay, ['play', 'end'], end))).toThrow('on a chart without a reversal');
    },
  );
});
