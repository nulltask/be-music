import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { describe, expect, test } from 'vite-plus/test';
import {
  isAutoPlay,
  PLAY_RULES,
  playAgain,
  replayOf,
  resolvePlay,
  type Play,
  type PlayKind,
  type PlayRules,
  type PlayStart,
} from './play-kind.ts';

const recordedAs = (mode: 'manual' | 'auto') => ({ play: { mode } }) as unknown as BeMusicReplay;
const MANUAL = recordedAs('manual');
const AUTO = recordedAs('auto');
/** A course's stage and a NONSTOP run, live or played back from `replay`. */
const stage = (replay?: BeMusicReplay) => ({ index: 0, replay }) as unknown as NonNullable<PlayStart['courseStage']>;
const run = (replay?: BeMusicReplay) =>
  ({ prepared: {}, replay: replay && { nonstop: { replay } } }) as unknown as NonNullable<PlayStart['nonstop']>;

/** The play `start` makes with the Options dialog's AUTO and PRACTICE off, unless `picked` says. */
const made = (start: PlayStart, picked: { autoPlay?: boolean; practice?: boolean } = {}): Play =>
  resolvePlay(start, { autoPlay: false, practice: false, ...picked });

/** A start of each kind. */
const PLAYS: Record<PlayKind, Play> = {
  single: made({}),
  auto: made({}, { autoPlay: true }),
  practice: made({}, { practice: true }),
  replay: made({ replay: MANUAL }),
  stage: made({ courseStage: stage() }),
  'auto-stage': made({ courseStage: stage() }, { autoPlay: true }),
  'replay-stage': made({ courseStage: stage(MANUAL) }),
  nonstop: made({ nonstop: run() }),
  'auto-nonstop': made({ nonstop: run() }, { autoPlay: true }),
  'replay-nonstop': made({ nonstop: run(MANUAL) }),
};

describe('PLAY_RULES', () => {
  /** One rule's answer for every kind. A table by rule reads across the kinds, where the source reads down each one. */
  const answers = <Rule extends keyof PlayRules>(rule: Rule) =>
    Object.fromEntries(Object.entries(PLAY_RULES).map(([kind, rules]) => [kind, rules[rule]])) as Record<
      PlayKind,
      PlayRules[Rule]
    >;
  /** Every kind answers `other`, but those named. */
  const all = <Answer>(other: Answer, named: Partial<Record<PlayKind, Answer>>) => ({
    ...(Object.fromEntries(Object.keys(PLAYS).map((kind) => [kind, other])) as Record<PlayKind, Answer>),
    ...named,
  });

  test('only a play the player made of a chart, or of a course stage, betters a record and counts', () => {
    expect(answers('record')).toEqual(all('none', { single: 'play', stage: 'course-stage' }));
    // A NONSTOP run has no stage to count: its stitched play is one play.
    expect(answers('totals')).toEqual(all('none', { single: 'play', stage: 'course-stage', nonstop: 'play' }));
  });

  test('only a single play is sent, saved into slots and saved as a file; a course is as its run', () => {
    expect(answers('sent')).toEqual(all('no', { single: 'yes', auto: 'refused' }));
    expect(answers('replaySlots')).toEqual(all('none', { single: 'saves', auto: 'shows', replay: 'shows' }));
    expect(answers('replayFile')).toEqual(all(false, { single: true, auto: true }));
  });

  test('a ghost and a chosen arrangement are for a live play of a chart; practice pins none', () => {
    expect(answers('ghost')).toEqual(all(false, { single: true, auto: true, practice: true }));
    expect(answers('fixedArrangement')).toEqual(all(false, { single: true, auto: true, practice: true }));
    expect(answers('remembersArrangement')).toEqual(all(false, { single: true, auto: true }));
  });

  test('a play is paced against its chart’s best, practice by its bars and a NONSTOP run by its course’s', () => {
    expect(answers('pacedBy')).toEqual(
      all('chart', {
        practice: 'practice-bars',
        nonstop: 'course',
        'auto-nonstop': 'course',
        'replay-nonstop': 'course',
      }),
    );
  });

  test('ESC, F5 and the end of the chart', () => {
    expect(answers('onExit')).toEqual({
      single: 'save-as-failed',
      auto: 'leave',
      practice: 'leave',
      replay: 'leave',
      stage: 'give-up-course',
      'auto-stage': 'give-up-course',
      'replay-stage': 'stop-course-replay',
      nonstop: 'nonstop-result',
      'auto-nonstop': 'nonstop-result',
      'replay-nonstop': 'stop-course-replay',
    });
    const stages = {
      stage: 'abandon-course',
      'auto-stage': 'abandon-course',
      'replay-stage': 'abandon-course',
    } as const;
    const runs = { nonstop: 'restitch', 'auto-nonstop': 'restitch', 'replay-nonstop': 'restitch' } as const;
    expect(answers('onRestart')).toEqual(all('play-again', { ...stages, ...runs }));
    expect(answers('onFinish')).toEqual({
      single: 'result',
      auto: 'result',
      practice: 'play-again',
      replay: 'result',
      stage: 'stage',
      'auto-stage': 'stage',
      'replay-stage': 'stage',
      nonstop: 'nonstop-result',
      'auto-nonstop': 'nonstop-result',
      'replay-nonstop': 'nonstop-result',
    });
  });
});

describe('resolvePlay', () => {
  test('names each kind of play by what it is of and how it is played', () => {
    for (const [kind, play] of Object.entries(PLAYS)) expect(play.kind).toBe(kind);
  });

  test('a replay stays one with AUTO and PRACTICE on, and a course is not practised', () => {
    const picked = { autoPlay: true, practice: true };
    expect(made({ replay: MANUAL }, picked).kind).toBe('replay');
    expect(made({ courseStage: stage(MANUAL) }, picked).kind).toBe('replay-stage');
    expect(made({ nonstop: run(MANUAL) }, picked).kind).toBe('replay-nonstop');
    expect(made({ courseStage: stage() }, { practice: true }).kind).toBe('stage');
    expect(made({ nonstop: run() }, { practice: true }).kind).toBe('nonstop');
  });
});

test('isAutoPlay: AUTO, practice on AUTO, and the replay of an AUTO play', () => {
  const auto = Object.entries(PLAYS).filter(([, play]) => isAutoPlay(play));
  expect(auto.map(([kind]) => kind)).toEqual(['auto', 'auto-stage', 'auto-nonstop']);
  expect(isAutoPlay(made({}, { practice: true, autoPlay: true }))).toBe(true);
  for (const start of [{ replay: AUTO }, { courseStage: stage(AUTO) }, { nonstop: run(AUTO) }] as PlayStart[]) {
    expect(isAutoPlay(made(start))).toBe(true);
    expect(replayOf(start)).toBe(AUTO);
  }
});

test('playAgain: the same play, whatever the Options dialog says by then', () => {
  for (const kind of ['single', 'auto', 'practice', 'replay', 'nonstop', 'auto-nonstop', 'replay-nonstop'] as const) {
    const again = playAgain(PLAYS[kind]);
    for (const autoPlay of [false, true])
      expect(made(again, { autoPlay: again.autoPlay ?? autoPlay, practice: again.practice ?? false })).toEqual(
        PLAYS[kind],
      );
  }
  expect(playAgain(made({}, { practice: true, autoPlay: true }))).toEqual({ practice: true, autoPlay: true });
  // A stage plays again as its chart alone.
  expect(playAgain(PLAYS.stage)).toEqual({ autoPlay: false });
  expect(playAgain(PLAYS['auto-stage'])).toEqual({ autoPlay: true });
  expect(playAgain(PLAYS['replay-stage'])).toEqual({ replay: MANUAL });
});
