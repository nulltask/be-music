import { createReplayRules } from '../replay/rules.ts';
import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, resolveIdBase, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayNote,
} from '../replay/format.ts';
import { simulateReplay } from '../replay/simulate.ts';
import { resolveRuleset, rulesetChartFactsFromChart, type RulesetId } from '../ruleset/index.ts';
import { createInitialPlayerSummary, preparePlaybackChart } from './bootstrap.ts';
import type { ConditionalPlay } from './conditional-play.ts';
import { readEmptyPoorNotes } from './judge-core-conditional.ts';
import { reopenRetiredLandmines } from './judge-core-mines.ts';
import {
  advanceJudgeCoreReplay,
  createJudgeCoreReplay,
  createJudgeCoreState,
  isJudgeCoreSettled,
  resolveInputSeconds,
  resolveJudgeInputChannels,
  runJudgeCoreStep,
  clampToReversal,
  resolveLandmineSampleKey,
  stepJudgeCore,
  toJudgeClock,
  type JudgeCoreEffect,
  type JudgeCoreState,
} from './judge-core.ts';
import { createScoreTracker } from './scoring.ts';

/** BPM 240 → one measure per second, so `measure` + `position` read directly as seconds. */
function chart(events: BeMusicJSON['events'], setup: (json: BeMusicJSON) => void = () => {}): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 2, unit: 'index' };
  json.events = events;
  setup(json);
  return json;
}

const NOTES = chart([
  { measure: 1, channel: '11', position: [0, 1], value: '01' },
  { measure: 1, channel: '12', position: [1, 2], value: '01' },
  { measure: 2, channel: '11', position: [0, 1], value: '01' },
  { measure: 2, channel: '16', position: [1, 4], value: '01' },
  { measure: 3, channel: '13', position: [0, 1], value: '01' },
]);

/** A long note on `11` from 1.0 s to 2.0 s via `#LNOBJ`, a mine on `12` at 2.5 s and a tap on `12` at 3.0 s. */
const LONG_AND_MINE = chart(
  [
    { measure: 1, channel: '11', position: [0, 1], value: '01' },
    { measure: 2, channel: '11', position: [0, 1], value: 'AA' },
    { measure: 2, channel: 'D2', position: [1, 2], value: '0A' },
    { measure: 3, channel: '12', position: [0, 1], value: '01' },
  ],
  (json) => {
    json.bms.lnObjs = ['AA'];
  },
);

function createCore(
  json: BeMusicJSON,
  ruleset: RulesetId = 'lr2',
  options: {
    autoScratch?: boolean;
    judgeMsPerChartSecond?: number;
    endOnFailure?: boolean;
    practiceFromSeconds?: number;
    omitTraceEffects?: boolean;
    conditional?: ConditionalPlay;
  } = {},
): JudgeCoreState {
  const source = structuredClone(json);
  const resolved = resolveChart(source);
  const prepared = preparePlaybackChart(resolved);
  const config = resolveRuleset(rulesetChartFactsFromChart(source, prepared), ruleset);
  return createJudgeCoreState(
    {
      ruleset: config,
      scorableNotes: prepared.scorableNotes,
      landmineNotes: prepared.landmineNotes,
      invisibleNotes: prepared.invisibleNotes,
      laneSoundNotes: prepared.laneSoundNotes,
      scratchChannels: new Set(
        prepared.laneBindings.filter((binding) => binding.isScratch).map((binding) => binding.channel),
      ),
      autoScratch: options.autoScratch ?? false,
      judgeMsPerChartSecond: options.judgeMsPerChartSecond ?? 1000,
      ...(options.omitTraceEffects ? { omitTraceEffects: true } : {}),
      endOnFailure: options.endOnFailure ?? false,
      practiceFromSeconds: options.practiceFromSeconds,
      wavResources: source.resources.wav,
      idBase: resolveIdBase(source),
      sourceFormat: source.sourceFormat,
      reversalSeconds: resolved.reversal?.seconds,
      ...(options.conditional !== undefined ? { conditional: options.conditional } : {}),
    },
    {
      ...createInitialPlayerSummary(config, config.noteCount),
      scoreTracker: createScoreTracker({ moneyScore: config.moneyScore }),
    },
  );
}

/**
 * LR2 negative-BPM reversal at 2.0 s (`#BPM02 -240` on channel 08; |BPM| keeps one measure per second). Taps on `11`
 * at 1.95 s and 3.0 s, a mine on `12` at 2.5 s, and an LN on `13` from 1.5 s to 2.5 s.
 */
const REVERSED = chart(
  [
    { measure: 1, channel: '11', position: [19, 20], value: '01' },
    { measure: 1, channel: '13', position: [1, 2], value: '01' },
    { measure: 2, channel: '08', position: [0, 1], value: '02' },
    { measure: 2, channel: '13', position: [1, 2], value: 'AA' },
    { measure: 2, channel: 'D2', position: [1, 2], value: '0A' },
    { measure: 3, channel: '11', position: [0, 1], value: '01' },
  ],
  (json) => {
    json.resources.bpm['02'] = -240;
    json.bms.lnObjs = ['AA'];
  },
);

function press(seconds: number, ...channels: string[]): Parameters<typeof stepJudgeCore>[1] {
  return { kind: 'press', channels: new Set(channels), tokens: [], nowSec: seconds, nowMs: seconds * 1000 };
}

function advance(seconds: number): Parameters<typeof stepJudgeCore>[1] {
  return { kind: 'advance', nowSec: seconds, nowMs: seconds * 1000 };
}

/** Effects stripped of the shared, mutable references so runs can be compared by value. */
function snapshot(effect: JudgeCoreEffect): unknown {
  if (effect.kind === 'record-input') {
    return { ...effect, channels: [...effect.channels] };
  }
  return effect;
}

/** Replays `inputs` through a fresh core, advancing it at the given chart-time ticks, and returns everything seen. */
function replay(json: BeMusicJSON, inputs: ReplayInputEvent[], ticks: readonly number[], ruleset: RulesetId) {
  const state = createCore(json, ruleset);
  const run = createJudgeCoreReplay(inputs);
  const effects: unknown[] = [];
  for (const tick of ticks) {
    advanceJudgeCoreReplay(state, run, tick, (effect) => effects.push(snapshot(effect)));
  }
  runJudgeCoreStep(state, { kind: 'finish', totalSeconds: 5 }, (effect) => effects.push(snapshot(effect)));
  return { summary: structuredClone(state.summary), combo: state.combo, effects };
}

function inputs(...events: Array<[timeUs: number, action: 'down' | 'up', channel: string]>): ReplayInputEvent[] {
  return events.map(([timeUs, action, channel]) => ({ timeUs, action, channels: [channel], source: 0 }));
}

describe('judge core', () => {
  test('a press inside the PGREAT window scores, sounds and counts the combo', () => {
    const state = createCore(NOTES);
    const effects = stepJudgeCore(state, press(1.002, '11'));

    expect(state.summary.perfect).toBe(1);
    expect(state.combo).toBe(1);
    expect(state.config.scorableNotes[0]!.judged).toBe(true);
    expect(effects.map((effect) => effect.kind)).toEqual([
      'record-input',
      'ui',
      'ui',
      'sound',
      'gauge',
      'poor-bga',
      'combo',
      'trace',
      'judge-combo',
      'poor-trace',
    ]);
    expect(effects.find((effect) => effect.kind === 'judge-combo')).toMatchObject({
      judge: 'PERFECT',
      combo: 1,
      channel: '11',
    });
  });

  test('advancing past a note’s late window misses it, and only then', () => {
    const state = createCore(NOTES);
    stepJudgeCore(state, advance(1.1));
    expect(state.summary.poor).toBe(0);

    const effects = stepJudgeCore(state, advance(1.5));
    expect(state.summary.poor).toBe(1);
    expect(state.combo).toBe(0);
    expect(effects.find((effect) => effect.kind === 'trace')).toMatchObject({
      name: 'judge',
      fields: expect.arrayContaining([['reason', 'miss']]),
    });
  });

  test('a press stamped before a judgment that already settled is judged and recorded right after it', () => {
    // The tap at 1 s is missed once time has moved past 1.2 s; the press at 1.19 s reaches the core after that.
    const state = createCore(NOTES);
    stepJudgeCore(state, advance(1.19));
    expect(resolveInputSeconds(state, 1.19)).toBe(1.19);
    stepJudgeCore(state, advance(1.21));
    expect(state.summary.poor).toBe(1);
    expect(resolveInputSeconds(state, 1.19)).toBe(1.200001);
    expect(resolveInputSeconds(state, 1.205)).toBe(1.205);

    const effects = stepJudgeCore(state, press(1.19, '11'));
    expect(effects.find((effect) => effect.kind === 'record-input')).toMatchObject({ seconds: 1.200001 });
    expect(state.summary).toMatchObject({ poor: 1, bad: 0 });
  });

  test('a press stamped before the last advance keeps its instant while nothing settled in between', () => {
    const state = createCore(NOTES);
    stepJudgeCore(state, advance(1.05));
    const effects = stepJudgeCore(state, press(1.001, '11'));
    expect(effects.find((effect) => effect.kind === 'record-input')).toMatchObject({ seconds: 1.001 });
    expect(state.summary.perfect).toBe(1);
    expect(state.advancedThroughSeconds).toBe(1.001);
  });

  test('a key event is judged at the whole microsecond its replay records', () => {
    // LR2's PGREAT ends 18 ms before the tap at 1 s. A press 0.4 µs inside it is recorded, and so judged, at its edge;
    // one 0.4 µs outside, too. One 0.6 µs outside is a microsecond past the edge.
    const judgeAt = (seconds: number) => {
      const state = createCore(NOTES);
      const effects = stepJudgeCore(state, press(seconds, '11'));
      const recorded = effects.find((effect) => effect.kind === 'record-input');
      return [recorded?.kind === 'record-input' && recorded.seconds, state.summary.perfect];
    };
    expect(judgeAt(0.9820004)).toEqual([0.982, 1]);
    expect(judgeAt(0.9819996)).toEqual([0.982, 1]);
    expect(judgeAt(0.9819994)).toEqual([0.981999, 0]);
  });

  test('a replay applies each input at its recorded instant, however its advances are spaced', () => {
    const state = createCore(NOTES);
    const run = createJudgeCoreReplay(inputs([1_250_000, 'down', '11'], [1_260_000, 'up', '11']));
    advanceJudgeCoreReplay(state, run, 3.5, () => undefined);
    expect(state.summary.poor).toBeGreaterThan(0);
    expect(state.settledThroughSeconds).toBe(Number.NEGATIVE_INFINITY);
  });

  test('omitting trace effects drops only the traces', () => {
    const inputs = [press(1, '11'), advance(1.5), press(2.2, '12'), advance(2.6), press(3.4, '13'), advance(4)];
    const play = (omitTraceEffects: boolean) => {
      const state = createCore(NOTES, 'lr2', { omitTraceEffects });
      const effects = inputs.flatMap((input) => stepJudgeCore(state, input)).map(snapshot);
      stepJudgeCore(state, { kind: 'finish', totalSeconds: 5 });
      return { state, effects };
    };
    const traced = play(false);
    const untraced = play(true);
    const traces = traced.effects.filter((effect) => (effect as JudgeCoreEffect).kind === 'trace');
    expect(traces.length).toBeGreaterThan(2);
    expect(untraced.effects.some((effect) => (effect as JudgeCoreEffect).kind === 'trace')).toBe(false);
    expect(untraced.effects).toEqual(traced.effects.filter((effect) => !traces.includes(effect)));
    expect(untraced.state.summary).toEqual(traced.state.summary);
  });

  test('resetting the score removes mine-POOR state before rebuilding a seek', () => {
    const state = createCore(NOTES);
    const score = createInitialPlayerSummary(state.config.ruleset, state.config.ruleset.noteCount);
    score.summary.poor = 1;
    score.summary.minePoor = 1;
    score.reset();
    expect(score.summary.poor).toBe(0);
    expect(score.summary).not.toHaveProperty('minePoor');
  });

  test.each([
    [150, 'perfect', 2],
    [175, 'great', 1],
    [225, 'good', 0],
  ] as const)('LR2 re-judges the next tap at its own offset (%d ms)', (nextMs, kind, exScore) => {
    const json = chart([
      { measure: 1, channel: '11', position: [0, 1], value: '01' },
      { measure: 1, channel: '11', position: [nextMs, 1000], value: '02' },
      { measure: 1, channel: '11', position: [nextMs + 5, 1000], value: '03' },
    ]);
    const state = createCore(json, 'lr2');
    const effects = stepJudgeCore(state, press(1.15, '11'));
    expect(state.summary.bad).toBe(1);
    expect(state.summary[kind]).toBe(1);
    expect(state.summary.exScore).toBe(exScore);
    expect(state.combo).toBe(1);
    expect(state.config.scorableNotes[2]!.judged).toBe(false);
    expect(effects.filter((effect) => effect.kind === 'sound' && effect.source === 'manual-note')).toHaveLength(2);
  });

  test.each([
    // An LN is judged once, 50 ms late, and not held; a CN or HCN is left alone.
    { lnMode: 1, good: 1, judged: 2 },
    { lnMode: 2, good: 0, judged: 1 },
    { lnMode: 3, good: 0, judged: 1 },
  ] as const)(
    'LR2 follows only the consumed lane, up to a long note in #LNMODE $lnMode',
    ({ lnMode, good, judged }) => {
      const json = chart(
        [
          { measure: 1, channel: '11', position: [0, 1000], value: '01' },
          { measure: 1, channel: '12', position: [10, 1000], value: '01' },
          { measure: 1, channel: '51', position: [100, 1000], value: '01' },
          { measure: 1, channel: '11', position: [450, 1000], value: '01' },
          { measure: 1, channel: '51', position: [400, 1000], value: '01' },
        ],
        (json) => {
          json.bms.lnType = 1;
          json.metadata.lnMode = lnMode;
        },
      );
      const state = createCore(json, 'lr2');
      stepJudgeCore(state, press(1.15, '11', '12'));
      expect(state.summary).toMatchObject({ bad: 1, perfect: 0, good });
      expect(state.config.scorableNotes.filter((note) => note.judged)).toHaveLength(judged);
      expect(state.activeLongNotes.size).toBe(0);
    },
  );

  test.each([
    ['beatoraja', 100],
    ['dx', 150],
  ] as const)('%s does not reuse a BAD press', (ruleset, lateMs) => {
    // The offset is a BAD under the ruleset, and the next tap lies right under the press.
    const json = chart([
      { measure: 1, channel: '11', position: [0, 1000], value: '01' },
      { measure: 1, channel: '11', position: [lateMs, 1000], value: '02' },
    ]);
    const state = createCore(json, ruleset);
    stepJudgeCore(state, press(1 + lateMs / 1000, '11'));
    expect(state.config.scorableNotes.filter((note) => note.judged)).toHaveLength(1);
    expect(state.summary.bad + state.summary.perfect).toBe(1);
  });

  test('a note-less press near a note is an empty POOR that never consumes the note', () => {
    const state = createCore(NOTES);
    const effects = stepJudgeCore(state, press(0.5, '11'));

    expect(state.summary.emptyPoor).toBe(1);
    expect(state.config.scorableNotes[0]!.judged).toBe(false);
    expect(effects.some((effect) => effect.kind === 'record-empty-poor')).toBe(true);
  });

  test.each(['lr2', 'beatoraja'] as const)('%s: an LN pressed after its tail settles with the press', (ruleset) => {
    // Its tail lies 30 ms behind its head, and the press comes 60 ms after the head.
    const short = chart(
      [
        { measure: 1, channel: '11', position: [0, 100], value: '01' },
        { measure: 1, channel: '11', position: [3, 100], value: 'AA' },
        { measure: 1, channel: '12', position: [1, 2], value: '01' },
      ],
      (json) => {
        json.bms.lnObjs = ['AA'];
      },
    );
    const state = createCore(short, ruleset);
    stepJudgeCore(state, press(1.06, '11'));
    expect(state.activeLongNotes.size).toBe(0);
    expect(state.combo).toBe(1);
    // One whose tail is still to come is held.
    const held = createCore(short, ruleset);
    stepJudgeCore(held, press(1.03, '11'));
    expect(held.activeLongNotes.size).toBe(1);
  });

  test('an LN released early is a BAD at the release instant under LR2', () => {
    const state = createCore(LONG_AND_MINE, 'lr2');
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['11']) });
    stepJudgeCore(state, press(1, '11'));
    expect(state.activeLongNotes.has('11')).toBe(true);
    stepJudgeCore(state, advance(1.4));
    // With key-state input the release settles the LN itself, at its own instant.
    const effects = stepJudgeCore(state, {
      kind: 'release',
      channels: new Set(['11']),
      tokens: [],
      nowSec: 1.5,
      nowMs: 1500,
    });

    expect(state.summary.bad).toBe(1);
    expect(state.activeLongNotes.size).toBe(0);
    expect(effects.find((effect) => effect.kind === 'stop-sound')).toMatchObject({
      channel: '11',
      reason: 'long-note-release',
    });
  });

  test.each([
    { name: 'inside it', tapSeconds: 1.9375, great: 1 },
    { name: 'at its tail', tapSeconds: 2, great: 1 },
    { name: 'past its tail', tapSeconds: 3, great: 0 },
  ])('beatoraja: an LN let go early settles at once when the next note is $name', ({ tapSeconds, great }) => {
    const state = createCore(LONG_AND_MINE, 'beatoraja');
    // The tap goes to the long note's lane here, since a chart may leave such a note out.
    const tap = state.config.scorableNotes[1]!;
    Object.assign(tap, { channel: '11', seconds: tapSeconds });
    state.emptyPoorNotesByChannel = readEmptyPoorNotes(state.config);

    stepJudgeCore(state, { kind: 'hold', channels: new Set(['11']) });
    stepJudgeCore(state, press(1, '11'));
    stepJudgeCore(state, { kind: 'release', channels: new Set(['11']), tokens: [], nowSec: 1.9, nowMs: 1900 });
    // The release 100 ms before the tail is a GREAT; the long note waits for its tail when it has the lane to itself.
    expect(state.summary.great).toBe(great);
    expect(state.activeLongNotes.has('11')).toBe(great === 0);
  });

  test('a long note’s judgment is marked as one, and a BAD carries its instant', () => {
    const state = createCore(LONG_AND_MINE, 'lr2');
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['11']) });
    stepJudgeCore(state, press(1, '11'));
    stepJudgeCore(state, advance(1.4));
    const effects = stepJudgeCore(state, {
      kind: 'release',
      channels: new Set(['11']),
      tokens: [],
      nowSec: 1.5,
      nowMs: 1500,
    });
    expect(effects.find((effect) => effect.kind === 'judge-combo')).toMatchObject({
      judge: 'BAD',
      seconds: 1.5,
      longNote: true,
    });
    // A normal note's hit is not.
    const tap = stepJudgeCore(state, press(3.001, '12')).find((effect) => effect.kind === 'judge-combo');
    expect(tap).toMatchObject({ judge: 'PERFECT', channel: '12' });
    expect(tap).not.toHaveProperty('longNote');
  });

  test('a held LR2 mine drains the gauge and counts one POOR without breaking combo', () => {
    const state = createCore(LONG_AND_MINE, 'lr2');
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['12']) });
    const before = state.summary.gauge!.current;
    const effects = [...stepJudgeCore(state, advance(2.49)), ...stepJudgeCore(state, advance(2.6))];

    expect(effects.find((effect) => effect.kind === 'trace' && effect.name === 'mine-hit')).toBeDefined();
    expect(state.summary.gauge!.current).toBeLessThan(before);
    expect(state.summary.bad + state.summary.poor).toBe(2); // the missed LN head plus one mine POOR
    expect(state.summary.minePoor).toBe(1);
  });

  test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
    '%s: a lane held through a mine detonates it',
    (ruleset) => {
      const state = createCore(LONG_AND_MINE, ruleset);
      stepJudgeCore(state, { kind: 'hold', channels: new Set(['12']) });
      const effects = [...stepJudgeCore(state, advance(2.49)), ...stepJudgeCore(state, advance(2.6))];
      expect(effects.filter((effect) => effect.kind === 'trace' && effect.name === 'mine-hit')).toHaveLength(1);
    },
  );

  test.each([
    ['lr2', 0],
    ['dx', 0],
    ['beatoraja', 0],
  ] as const)('%s: a press just after a mine crossed, inside PGREAT, detonates it %i time(s)', (ruleset, hits) => {
    // LR2beta3 has no late press window, That-Which-Must-Not-Be-Named imports LR2's policy, and beatoraja is hold-only.
    const state = createCore(LONG_AND_MINE, ruleset);
    const effects = [...stepJudgeCore(state, advance(2.501)), ...stepJudgeCore(state, press(2.505, '12'))];
    effects.push(...stepJudgeCore(state, advance(2.6)));
    expect(effects.filter((effect) => effect.kind === 'trace' && effect.name === 'mine-hit')).toHaveLength(hits);
  });

  test('a mine behind a note goes off once, also when a press that waited looks at it again', () => {
    const behindNote = chart([
      { measure: 2, channel: '12', position: [9, 20], value: '01' },
      { measure: 2, channel: 'D2', position: [1, 2], value: '0A' },
    ]);
    const state = createCore(behindNote, 'lr2');
    // It crosses the line behind the note, and goes off once a press has judged that one.
    const effects = [...stepJudgeCore(state, advance(2.51)), ...stepJudgeCore(state, press(2.52, '12'))];
    expect(effects.filter((effect) => effect.kind === 'trace' && effect.name === 'mine-hit')).toHaveLength(1);
    // A press at 2.46 s that waited for its lane has the mines crossed since checked again, but for those that went off.
    reopenRetiredLandmines(state, 2.46);
    expect(state.config.landmineNotes.map(({ judged }) => judged)).toEqual([true]);
  });

  test('beatoraja: a mine held through detonates as soon as time moves past the crossing', () => {
    const state = createCore(LONG_AND_MINE, 'beatoraja');
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['12']) });
    expect(
      stepJudgeCore(state, advance(2.499)).some((effect) => effect.kind === 'trace' && effect.name === 'mine-hit'),
    ).toBe(false);
    // At the crossing's very instant an input at that instant may still come (inputs come first at a tie).
    expect(
      stepJudgeCore(state, advance(2.5)).some((effect) => effect.kind === 'trace' && effect.name === 'mine-hit'),
    ).toBe(false);
    expect(
      stepJudgeCore(state, advance(2.501)).some((effect) => effect.kind === 'trace' && effect.name === 'mine-hit'),
    ).toBe(true);
  });

  describe('mines under each ruleset: live play, replay and the simulator agree', () => {
    /** A mine on `12` at 2.5 s (10 % damage) and a tap on `12` at 3.0 s. */
    const MINE_LANE = chart([
      { measure: 2, channel: 'D2', position: [1, 2], value: '0A' },
      { measure: 3, channel: '12', position: [0, 1], value: '01' },
    ]);
    /** `[ms, action, token]`: a key on lane `12`. */
    type KeyEvent = readonly [ms: number, action: 'down' | 'up', token?: string];
    const FRAME_MS = 1000 / 60;
    const isMineHit = (effect: JudgeCoreEffect): boolean => effect.kind === 'trace' && effect.name === 'mine-hit';

    /** Live play: each 60 Hz frame first applies the key events up to it (at their own instants), then advances. */
    function liveMineHits(ruleset: RulesetId, events: readonly KeyEvent[]): number {
      const state = createCore(MINE_LANE, ruleset);
      let hits = 0;
      const sink = (effect: JudgeCoreEffect): void => {
        if (isMineHit(effect)) hits += 1;
      };
      let cursor = 0;
      for (let frame = 0; frame * FRAME_MS <= 3200; frame += 1) {
        const frameMs = frame * FRAME_MS;
        while (cursor < events.length && events[cursor]![0] <= frameMs) {
          const [ms, action, token] = events[cursor]!;
          const tokens = token === undefined ? [] : [token];
          cursor += 1;
          const input = { channels: new Set(['12']), tokens, nowSec: ms / 1000, nowMs: ms };
          if (action === 'down') {
            // The manual strategy sends a key's press, then the hold.
            runJudgeCoreStep(state, { kind: 'press', ...input }, sink);
            runJudgeCoreStep(state, { kind: 'hold', channels: input.channels }, sink);
          } else {
            runJudgeCoreStep(state, { kind: 'release', ...input }, sink);
          }
        }
        runJudgeCoreStep(state, advance(frameMs / 1000), sink);
      }
      return hits;
    }

    function toReplayInputs(events: readonly KeyEvent[]): ReplayInputEvent[] {
      return events.map(([ms, action, token]) => ({
        timeUs: Math.round(ms * 1000),
        action,
        channels: ['12'],
        source: 0,
        ...(token === undefined ? {} : { tokens: [token] }),
      }));
    }

    function replayMineHits(ruleset: RulesetId, events: readonly KeyEvent[]): number {
      const state = createCore(MINE_LANE, ruleset);
      const run = createJudgeCoreReplay(toReplayInputs(events));
      let hits = 0;
      for (let frame = 0; frame * FRAME_MS <= 3200; frame += 1) {
        advanceJudgeCoreReplay(state, run, (frame * FRAME_MS) / 1000, (effect) => {
          if (isMineHit(effect)) hits += 1;
        });
      }
      return hits;
    }

    function simulatedMineHits(ruleset: RulesetId, events: readonly KeyEvent[]): number {
      const tap: ReplayNote = { channel: '12', type: 'normal', timeUs: 3_000_000 };
      const mine: ReplayNote = { channel: '12', type: 'mine', timeUs: 2_500_000, damage: 10 };
      const replay = (notes: ReplayNote[]): BeMusicReplay => ({
        format: BE_MUSIC_REPLAY_FORMAT,
        version: BE_MUSIC_REPLAY_VERSION,
        clock: { unit: 'us', origin: 'chart-zero' },
        chart: {
          sourceFormat: 'bms',
          laneMode: '7 KEY SP',
          lnMode: 1,
          judgeRank: { rank: { value: 2, unit: 'index' } },
          notes,
        },
        inputs: toReplayInputs(events),
        play: {
          inputSources: [],
          mode: 'manual',
          autoScratch: { p1: false, p2: false },
          rules: createReplayRules('lr2'),
          end: { reason: 'complete' },
          gauge: { p1: 'GROOVE' },
        },
      });
      const withMine = simulateReplay(replay([tap, mine]), { ruleset });
      const without = simulateReplay(replay([tap]), { ruleset });
      return withMine.gauge.final < without.gauge.final ? 1 : 0;
    }

    function mineHits(ruleset: RulesetId, events: readonly KeyEvent[]): number[] {
      return [liveMineHits(ruleset, events), replayMineHits(ruleset, events), simulatedMineHits(ruleset, events)];
    }

    test.each([
      ['lr2', 1],
      ['dx', 1],
      ['beatoraja', 0],
    ] as const)('%s: a tap pressed and released just before the crossing detonates %i time(s)', (ruleset, hits) => {
      // Down 3 ms before the mine, up 1 ms before it. LR2 detonates on a press inside ahead-only GREAT; beatoraja only when the
      // key is down as the mine crosses, so the key already being up must count even within the 120 ms hold grace.
      expect(
        mineHits(ruleset, [
          [2497, 'down'],
          [2499, 'up'],
        ]),
      ).toEqual([hits, hits, hits]);
    });

    test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
      '%s: a key let go in the frame right after the crossing detonates',
      (r) => {
        expect(
          mineHits(r, [
            [2300, 'down'],
            [2505, 'up'],
          ]),
        ).toEqual([1, 1, 1]);
      },
    );

    test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
      '%s: at the same µs, the input comes before the crossing',
      (ruleset) => {
        // Down exactly at the crossing is down as it crosses.
        expect(
          mineHits(ruleset, [
            [2500, 'down'],
            [2600, 'up'],
          ]),
        ).toEqual([1, 1, 1]);
      },
    );

    test("AC imports LR2's policy: a late press inside PGREAT spares the mine", () => {
      expect(
        mineHits('dx', [
          [2503, 'down'],
          [2505, 'up'],
        ]),
      ).toEqual([0, 0, 0]);
    });

    test('AC reads the press reach on its own GREAT window, ahead of the line only', () => {
      // AC's GREAT reaches 33.33 ms: 30 ms ahead detonates, 40 ms ahead does not.
      expect(
        mineHits('dx', [
          [2470, 'down'],
          [2472, 'up'],
        ]),
      ).toEqual([1, 1, 1]);
      expect(
        mineHits('dx', [
          [2460, 'down'],
          [2462, 'up'],
        ]),
      ).toEqual([0, 0, 0]);
    });

    test('beatoraja: a key let go at the very µs of the crossing is up as it crosses', () => {
      // LR2beta3 also waits for crossing, so release at the same microsecond spares the mine.
      expect(
        mineHits('beatoraja', [
          [2300, 'down'],
          [2500, 'up'],
        ]),
      ).toEqual([0, 0, 0]);
      expect(
        mineHits('lr2', [
          [2300, 'down'],
          [2500, 'up'],
        ]),
      ).toEqual([0, 0, 0]);
    });

    test.each(['lr2', 'beatoraja'] as const)('%s: a second key on a held lane keeps the hold through', (ruleset) => {
      // Two keys on one lane (a scratch): the first is held through the crossing, the second goes down after it and
      // comes up first.
      const events: KeyEvent[] = [
        [2300, 'down', 'a'],
        [2505, 'down', 'b'],
        [2510, 'up', 'b'],
        [2700, 'up', 'a'],
      ];
      expect(mineHits(ruleset, events)).toEqual([1, 1, 1]);
    });
  });

  test('auto scratch plays the scratch lane and ignores input on it', () => {
    const state = createCore(NOTES, 'lr2', { autoScratch: true });
    const buffer = new Set<string>();
    const mapped = resolveJudgeInputChannels(
      state.config,
      new Map([
        ['a', ['16']],
        ['s', ['11']],
      ]),
      buffer,
      ['a', 's'],
    );
    expect([...mapped]).toEqual(['11']);

    // Timed judgments fall due once time has moved past their microsecond.
    stepJudgeCore(state, advance(2.25));
    expect(state.config.scorableNotes.find((note) => note.channel === '16')!.judged).toBe(false);
    stepJudgeCore(state, advance(2.250001));
    expect(state.config.scorableNotes.find((note) => note.channel === '16')!.judged).toBe(true);
    expect(state.summary.perfect).toBe(1);
  });

  test('finish charges every unjudged note and settles the state', () => {
    const state = createCore(NOTES);
    expect(isJudgeCoreSettled(state)).toBe(false);
    const effects = stepJudgeCore(state, { kind: 'finish', totalSeconds: 4 });

    expect(state.summary.poor).toBe(5);
    expect(isJudgeCoreSettled(state)).toBe(true); // finish settles every pending timed judgment at its own instant
    // Each note is missed at its own deadline, as the replay simulator does, rather than charged in one batch.
    expect(effects.filter((effect) => effect.kind === 'judge-combo')).toHaveLength(5);
  });

  test('the judge clock mirrors past an LR2 negative-BPM reversal, and the pump clamps strictly below it', () => {
    const config = { reversalSeconds: 2 };
    expect(toJudgeClock(config, 1.5)).toBe(1.5);
    expect(toJudgeClock(config, 2)).toBe(2);
    expect(toJudgeClock(config, 2.25)).toBeCloseTo(1.75, 9);
    expect(toJudgeClock({}, 2.25)).toBe(2.25);
    expect(clampToReversal(config, 1.5)).toBe(1.5);
    expect(clampToReversal(config, 5)).toBeLessThan(2);
    expect(clampToReversal({}, 5)).toBe(5);
  });

  test('past an LR2 reversal a press is judged on the mirrored clock but lands on the true one', () => {
    const state = createCore(REVERSED);
    expect(state.config.reversalSeconds).toBeCloseTo(2, 9);
    stepJudgeCore(state, advance(2.04));
    // 2.05 s mirrors to 1.95 s: a PGREAT on the note just before the reversal.
    const effects = stepJudgeCore(state, press(2.05, '11'));
    expect(state.summary.perfect).toBe(1);
    expect(effects.find((effect) => effect.kind === 'gauge')).toMatchObject({ seconds: 2.05 });
  });

  test('past an LR2 reversal nothing is missed or detonated, and finish empties the gauge', () => {
    const state = createCore(REVERSED);
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['12', '13']) });
    stepJudgeCore(state, press(1.5, '13'));
    for (const seconds of [1.6, 2.2, 2.6, 3.5, 10]) {
      stepJudgeCore(state, advance(seconds));
    }
    // Nothing is missed: the 1.95 s tap's late window closes behind the reversal, the 3.0 s tap and the mine sit behind
    // it, and the LN spanning the reversal stays open while held — its tail on the mirrored clock is never reached.
    expect(state.summary.poor).toBe(0);
    expect(state.config.landmineNotes[0]!.judged).toBe(false);
    expect(state.activeLongNotes.has('13')).toBe(true);

    const effects = stepJudgeCore(state, { kind: 'finish', totalSeconds: 4 });
    expect(state.summary.poor).toBe(0); // no remaining-notes POORs for what the reversal left behind
    expect(state.summary.gauge!.current).toBe(0);
    expect(state.summary.gauge!.cleared).toBe(false);
    expect(effects).toContainEqual({
      kind: 'trace',
      name: 'gauge',
      seconds: 4,
      fields: [
        ['value', 0],
        ['reason', 'notes-outstanding-past-reversal'],
      ],
    });
  });

  test('past an LR2 reversal a long note spanning it BADs on release', () => {
    const state = createCore(REVERSED);
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['13']) });
    stepJudgeCore(state, press(1.5, '13'));
    stepJudgeCore(state, advance(2.3));
    stepJudgeCore(state, {
      kind: 'release',
      channels: new Set(['13']),
      tokens: [],
      nowSec: 2.4,
      nowMs: 2400,
    });
    stepJudgeCore(state, advance(2.45));
    expect(state.summary.bad).toBe(1);
    expect(state.activeLongNotes.size).toBe(0);
  });

  test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
    '%s: a replay produces the same effects however its advances are spaced',
    (ruleset) => {
      const stream = inputs(
        [1_012_000, 'down', '11'],
        [1_500_000, 'up', '11'],
        [2_400_000, 'down', '12'],
        [2_600_000, 'up', '12'],
        [2_930_000, 'down', '12'],
        [2_970_000, 'up', '12'],
      );
      const once = replay(LONG_AND_MINE, stream, [5], ruleset);
      const frames = replay(
        LONG_AND_MINE,
        stream,
        Array.from({ length: 300 }, (_, index) => (index + 1) / 60),
        ruleset,
      );
      const ragged = replay(LONG_AND_MINE, stream, [0.3, 1.0115, 1.2, 2.45, 2.4501, 3.7, 5], ruleset);

      expect(frames).toEqual(once);
      expect(ragged).toEqual(once);
      expect(once.summary.total).toBeGreaterThan(0);
    },
  );
});

describe('practice start', () => {
  for (const ruleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const) {
    test(`${ruleset}: consumes earlier heads and tails without judgments or gauge changes`, () => {
      const state = createCore(LONG_AND_MINE, ruleset, { practiceFromSeconds: 2.75 });
      const gauge = state.summary.gauge?.current;
      expect(state.config.scorableNotes[0]!.judged).toBe(true);
      expect(state.config.landmineNotes[0]!.judged).toBe(true);
      expect(state.remainingScorableNotes).toBe(1);
      const effects = stepJudgeCore(state, advance(2.75));
      expect(effects.some((effect) => effect.kind === 'judge-combo')).toBe(false);
      expect(state.summary.exScore).toBe(0);
      expect(state.summary.poor).toBe(0);
      expect(state.summary.gauge?.current).toBe(gauge);
      stepJudgeCore(state, press(3, '12'));
      expect(state.summary.perfect).toBe(1);
      expect(state.summary.poor).toBe(0);
      expect(isJudgeCoreSettled(state)).toBe(true);
    });
  }
  test('keeps notes exactly at the target playable and skips an LN crossing the target', () => {
    const state = createCore(LONG_AND_MINE, 'beatoraja', { practiceFromSeconds: 1.5 });
    stepJudgeCore(state, advance(2.1));
    expect(state.summary.poor).toBe(0);
    expect(state.activeLongNotes.size).toBe(0);
    const boundary = createCore(NOTES, 'lr2', { practiceFromSeconds: 1.5 });
    stepJudgeCore(boundary, press(1.5, '12'));
    expect(boundary.summary.perfect).toBe(1);
    expect(boundary.summary.poor).toBe(0);
  });
  test('skips scratch and invisible notes without leaving outstanding work', () => {
    const json = chart([
      { measure: 1, channel: '16', position: [0, 1], value: '01' },
      { measure: 1, channel: '31', position: [0, 1], value: '01' },
    ]);
    const state = createCore(json, 'lr2', { autoScratch: true, practiceFromSeconds: 2 });
    stepJudgeCore(state, advance(2));
    expect(state.summary.exScore).toBe(0);
    expect(state.summary.poor).toBe(0);
    expect(isJudgeCoreSettled(state)).toBe(true);
  });

  describe('past a `#CONDITIONAL` block', () => {
    // A block at 3 s: its first branch has a tap and an invisible note on key 3 and a mine on key 4 at 3 and at 3.5 s,
    // its default a tap on key 1 at 3 s. Taps outside it at 1 and 5 s.
    const lanes = ['13', 'D4', '33'];
    const branches = chart([
      { measure: 1, channel: '12', position: [0, 1], value: '01' },
      ...lanes.flatMap((channel) =>
        ([0, 1] as const).map((half): BeMusicJSON['events'][number] => ({
          measure: 3,
          channel,
          position: [half, 2],
          value: '01',
          prepared: { conditional: { block: 0, branch: 0 } },
        })),
      ),
      { measure: 3, channel: '11', position: [0, 1], value: '01', prepared: { conditional: { block: 0, branch: 1 } } },
      { measure: 5, channel: '12', position: [0, 1], value: '01' },
    ]);
    const conditional = (when: string): ConditionalPlay => ({
      blocks: [{ seconds: 3, branches: [{ when }, { default: true }], defaultBranch: 1 }],
      startSeconds: [3],
      lamp: 'NO_PLAY',
      auto: false,
      selections: [undefined],
    });

    test.each([
      ['its first branch, from between its notes', 'MISS<1', 3.4, 0, [2, 1, 1]],
      ['its first branch, from a note of it', 'MISS<1', 3.5, 0, [2, 1, 1]],
      ['its first branch, from after its notes', 'MISS<1', 4, 0, [1, 0, 0]],
      ['its first branch, from the block', 'MISS<1', 3, 0, [3, 2, 2]],
      ['its default branch', 'MISS>0', 3.4, 1, [1, 0, 0]],
    ])('leaves the notes of %s on', (_name, when, from, branch, left) => {
      const play = conditional(when);
      const state = createCore(branches, 'lr2', { practiceFromSeconds: from, conditional: play });
      expect(play.selections).toEqual([branch]);
      expect([state.remainingScorableNotes, state.remainingLandmineNotes, state.remainingInvisibleNotes]).toEqual(left);
      const { scorableNotes, landmineNotes, invisibleNotes } = state.config;
      const unjudged = [scorableNotes, landmineNotes, invisibleNotes].map((notes) =>
        notes.filter((note) => note.judged !== true),
      );
      expect(unjudged.map((notes) => notes.length)).toEqual(left);
      expect(unjudged.flat().every((note) => note.seconds >= from && note.conditionalHidden !== true)).toBe(true);
      // Only the taps left are missed, and then nothing is left to judge.
      stepJudgeCore(state, advance(6));
      expect(state.summary.poor).toBe(left[0]);
      expect(isJudgeCoreSettled(state)).toBe(true);
    });

    test('leaves a block just ahead of the start to take its branch at its time', () => {
      const play = conditional('MISS<1');
      const state = createCore(branches, 'lr2', { practiceFromSeconds: 2.9, conditional: play });
      // Until then the default branch stands: its tap and the one at 5 s.
      expect(play.selections).toEqual([undefined]);
      expect([state.remainingScorableNotes, state.remainingLandmineNotes, state.remainingInvisibleNotes]).toEqual([
        2, 0, 0,
      ]);
      stepJudgeCore(state, advance(6));
      expect(play.selections).toEqual([0]);
      expect(state.summary.poor).toBe(3);
      expect(isJudgeCoreSettled(state)).toBe(true);
    });
  });
});

test('input filtering leaves the unassisted scratch side playable', () => {
  const mapped = resolveJudgeInputChannels(
    { autoScratch: true, scratchChannels: new Set(['16', '26']), autoScratchChannels: new Set(['16']) },
    new Map([['both', ['16', '26']]]),
    new Set(),
    ['both'],
  );
  expect([...mapped]).toEqual(['26']);
});

test.each([false, true])(
  'silent generated mines retain damage while suppressing their explosion sample (%s)',
  (silent) => {
    const json = structuredClone(LONG_AND_MINE);
    json.resources.wav['00'] = 'explosion.wav';
    const state = createCore(json, 'beatoraja');
    if (silent) state.config.landmineNotes[0]!.silent = true;
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['12']) });
    const effects = [...stepJudgeCore(state, advance(2.49)), ...stepJudgeCore(state, advance(2.6))];
    // beatoraja mines are gauge-only: the hit still deals its damage, with or without the sample.
    const hit = effects.find((effect) => effect.kind === 'trace' && effect.name === 'mine-hit');
    expect(hit?.kind === 'trace' ? Object.fromEntries(hit.fields).damage : undefined).toBeGreaterThan(0);
    expect(effects.filter((effect) => effect.kind === 'sound' && effect.source === 'mine-hit')).toHaveLength(
      silent ? 0 : 1,
    );
  },
);

test.each([
  [[{ seconds: 0, sampleKey: 'a1' }], 'a1'],
  [
    [
      { seconds: 0, sampleKey: 'a1' },
      { seconds: 2, sampleKey: 'b1' },
    ],
    'b1',
  ],
  [[{ seconds: 3, sampleKey: 'b1' }], '00'],
  [[{ seconds: 0, sampleKey: 'a1' }, { seconds: 2 }], undefined],
] as const)('a mine explodes with the slot its time cue names (%j)', (cues, expected) => {
  const json = structuredClone(LONG_AND_MINE);
  json.resources.wav['00'] = 'explosion.wav';
  json.resources.wav.a1 = 'a.wav';
  json.resources.wav.b1 = 'b.wav';
  const state = createCore(json, 'beatoraja');
  Object.assign(state.config, { landmineSampleKeys: cues });
  stepJudgeCore(state, { kind: 'hold', channels: new Set(['12']) });
  const effects = [...stepJudgeCore(state, advance(2.49)), ...stepJudgeCore(state, advance(2.6))];
  const sounds = effects.filter((effect) => effect.kind === 'sound' && effect.source === 'mine-hit');
  expect(sounds.map((effect) => (effect.kind === 'sound' ? effect.event.value : undefined))).toEqual(
    expected === undefined ? [] : [expected],
  );
});

test('resolveLandmineSampleKey reads #WAV00 without cues and the last cue at or before a mine', () => {
  expect(resolveLandmineSampleKey(undefined, 1)).toBe('00');
  expect(resolveLandmineSampleKey([{ seconds: 1, sampleKey: 'a1' }], 0.5)).toBe('00');
  expect(resolveLandmineSampleKey([{ seconds: 1, sampleKey: 'a1' }], 1)).toBe('a1');
  expect(resolveLandmineSampleKey([{ seconds: 1, sampleKey: 'a1' }, { seconds: 2 }], 2.5)).toBeUndefined();
});

describe('bmson layered input audio', () => {
  function layered(long = false) {
    const json = chart([
      { measure: 1, channel: '11', position: [0, 1], value: '01', bmson: { l: long ? 960 : 0 } },
      { measure: 1, channel: '11', position: [0, 1], value: '02', bmson: { l: long ? 960 : 0, c: true } },
    ]);
    json.sourceFormat = 'bmson';
    json.bmson.info.resolution = 240;
    json.bmson.info.modeHint = 'beat-7k';
    json.metadata.rank = { value: 100, unit: 'percent' };
    return json;
  }

  test.each([0.998, 1.002])('sounds both layers at the press time %s, with one judgment', (seconds) => {
    const state = createCore(layered());
    const effects: JudgeCoreEffect[] = [];
    runJudgeCoreStep(state, advance(0.9), (effect) => effects.push(effect));
    expect(effects.filter((effect) => effect.kind === 'sound')).toEqual([]);
    runJudgeCoreStep(state, press(seconds, '11'), (effect) => effects.push(effect));
    expect(effects.filter((effect) => effect.kind === 'sound')).toMatchObject([
      { event: { value: '01' }, seconds },
      { event: { value: '02' }, seconds },
    ]);
    expect(state.summary.total).toBe(1);
    expect(state.summary.perfect + state.summary.great + state.summary.good).toBe(1);
    expect(effects.filter((effect) => effect.kind === 'judge-combo')).toHaveLength(1);
  });

  test('missing the note emits no layer audio', () => {
    const state = createCore(layered());
    const effects: JudgeCoreEffect[] = [];
    runJudgeCoreStep(state, advance(3), (effect) => effects.push(effect));
    expect(effects.filter((effect) => effect.kind === 'sound')).toEqual([]);
    expect(state.summary.poor).toBe(1);
  });

  test('replay frame spacing preserves both layer sounds and their original input time', () => {
    const stream = inputs([1_020_000, 'down', '11'], [1_030_000, 'up', '11']);
    const once = replay(layered(), stream, [3], 'lr2');
    expect(once).toEqual(replay(layered(), stream, [0.5, 1, 1.02, 1.5, 3], 'lr2'));
    expect(once.effects.filter((effect) => (effect as JudgeCoreEffect).kind === 'sound')).toMatchObject([
      { event: { value: '01' }, seconds: 1.02 },
      { event: { value: '02' }, seconds: 1.02 },
    ]);
  });

  test('long note layers share one hold and are cut together on an early release', () => {
    const state = createCore(layered(true));
    const effects: JudgeCoreEffect[] = [];
    runJudgeCoreStep(state, press(1, '11'), (effect) => effects.push(effect));
    runJudgeCoreStep(
      state,
      { kind: 'release', channels: new Set(['11']), tokens: [], nowSec: 1.2, nowMs: 1200 },
      (effect) => effects.push(effect),
    );
    expect(effects.filter((effect) => effect.kind === 'sound')).toHaveLength(2);
    expect(effects.filter((effect) => effect.kind === 'stop-sound')).toMatchObject([{ channel: '11' }]);
    expect(state.config.scorableNotes).toHaveLength(1);
  });

  test('AUTO SCRATCH emits each layer once while judging one scratch', () => {
    const json = layered();
    for (const event of json.events) event.channel = '16';
    const state = createCore(json, 'lr2', { autoScratch: true });
    const effects = stepJudgeCore(state, advance(1.001));
    expect(effects.filter((effect) => effect.kind === 'sound')).toMatchObject([
      { source: 'auto-scratch', event: { value: '01' } },
      { source: 'auto-scratch', event: { value: '02' } },
    ]);
    expect(state.summary.perfect).toBe(1);
  });

  test('empty input after a missed layered note uses all of its keysounds', () => {
    const state = createCore(layered());
    stepJudgeCore(state, advance(2));
    const effects = stepJudgeCore(state, press(2.1, '11'));
    expect(effects.filter((effect) => effect.kind === 'sound')).toMatchObject([
      { source: 'lane-fallback', event: { value: '01' } },
      { source: 'lane-fallback', event: { value: '02' } },
    ]);
    expect(state.summary.poor).toBe(1);
  });

  test('practice starts after a layered note without sounding either skipped slice', () => {
    const state = createCore(layered(), 'lr2', { practiceFromSeconds: 1.5 });
    const effects: JudgeCoreEffect[] = [];
    runJudgeCoreStep(state, advance(2), (effect) => effects.push(effect));
    expect(effects.filter((effect) => effect.kind === 'sound')).toEqual([]);
  });
});

describe('bmson LN end keysounds', () => {
  function endChart(type: 1 | 2 | 3, channel = '11') {
    const json = chart([
      { measure: 1, channel, position: [0, 1], value: '01', bmson: { l: 960, t: type } },
      { measure: 2, channel, position: [0, 1], value: '02', bmson: { up: true } },
    ]);
    json.sourceFormat = 'bmson';
    json.bmson.info.resolution = 240;
    json.metadata.rank = { value: 100, unit: 'percent' };
    return json;
  }
  function release(seconds: number): Parameters<typeof stepJudgeCore>[1] {
    return {
      kind: 'release',
      channels: new Set(['11']),
      tokens: [],
      nowSec: seconds,
      nowMs: seconds * 1000,
    };
  }

  test.each([1, 2, 3] as const)(
    'type %s plays the end slice once on a successful tail without an extra tap',
    (type) => {
      const state = createCore(endChart(type), 'beatoraja');
      stepJudgeCore(state, { kind: 'hold', channels: new Set(['11']) });
      const head = stepJudgeCore(state, press(1, '11'));
      expect(head.filter((effect) => effect.kind === 'sound')).toMatchObject([{ event: { value: '01' } }]);
      const tail = type === 1 ? stepJudgeCore(state, advance(2.001)) : stepJudgeCore(state, release(2));
      expect(tail.filter((effect) => effect.kind === 'sound')).toMatchObject([
        { source: 'long-note-end', event: { value: '02' } },
      ]);
      expect(stepJudgeCore(state, advance(3)).filter((effect) => effect.kind === 'sound')).toEqual([]);
      expect(state.config.scorableNotes).toHaveLength(1);
    },
  );

  test.each([1, 2, 3] as const)('type %s early release plays the end sample once after stopping the head', (type) => {
    const state = createCore(endChart(type), 'beatoraja');
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['11']) });
    stepJudgeCore(state, press(1, '11'));
    const effects = [...stepJudgeCore(state, release(1.5)), ...stepJudgeCore(state, advance(1.6))];
    const sounds = effects.filter((effect) => effect.kind === 'sound');
    expect(sounds).toMatchObject([{ source: 'long-note-end', event: { value: '02' }, seconds: 1.5 }]);
    expect(effects.findIndex((effect) => effect.kind === 'stop-sound')).toBeLessThan(
      effects.findIndex((effect) => effect.kind === 'sound'),
    );
  });

  test.each([1, 2, 3] as const)('type %s missed head never emits its end slice', (type) => {
    const state = createCore(endChart(type), 'beatoraja');
    const effects = [...stepJudgeCore(state, advance(3)), ...stepJudgeCore(state, release(3.1))];
    expect(effects.filter((effect) => effect.kind === 'sound')).toEqual([]);
  });

  test.each([2, 3] as const)('type %s held past the release deadline misses silently', (type) => {
    const state = createCore(endChart(type), 'beatoraja');
    stepJudgeCore(state, { kind: 'hold', channels: new Set(['11']) });
    stepJudgeCore(state, press(1, '11'));
    const effects = stepJudgeCore(state, advance(3));
    expect(effects.filter((effect) => effect.kind === 'sound')).toEqual([]);
    expect(state.summary.poor).toBe(1);
  });

  test.each([1, 2, 3] as const)('type %s replay tail audio is independent of frame spacing', (type) => {
    const json = endChart(type);
    const stream = inputs([1_000_000, 'down', '11'], [2_000_000, 'up', '11']);
    const once = replay(json, stream, [3], 'beatoraja');
    expect(once).toEqual(replay(json, stream, [1, 1.5, 2, 2.1, 3], 'beatoraja'));
    expect(once.effects.filter((effect) => (effect as JudgeCoreEffect).kind === 'sound')).toHaveLength(2);
  });

  test.each([1, 2, 3] as const)('type %s AUTO SCRATCH plays its tail sound exactly once', (type) => {
    const state = createCore(endChart(type, '16'), 'beatoraja', { autoScratch: true });
    const effects = stepJudgeCore(state, advance(3));
    expect(effects.filter((effect) => effect.kind === 'sound')).toMatchObject([
      { event: { value: '01' } },
      { source: 'long-note-end', event: { value: '02' } },
    ]);
  });

  test('seeking past an unpressed head does not synthesize an LN end input', () => {
    const state = createCore(endChart(1), 'beatoraja', { practiceFromSeconds: 1.5 });
    expect(stepJudgeCore(state, advance(3)).filter((effect) => effect.kind === 'sound')).toEqual([]);
  });
});

test.each(['cw', 'ccw'] as const)('publishes %s scratch direction separately from judgment', (spin) => {
  const state = createCore(chart([]));
  const effects: JudgeCoreEffect[] = [];
  runJudgeCoreStep(
    state,
    { kind: 'press', channels: new Set(['16']), tokens: [], nowSec: 1, nowMs: 1000, spin },
    (effect) => effects.push(effect),
  );
  expect(effects).toContainEqual({ kind: 'ui', command: { kind: 'scratch-spin', channels: ['16'], spin } });
});

test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
  '%s: a scratch lane shows as pressed until its last source comes up',
  (ruleset) => {
    const state = createCore(NOTES, ruleset);
    const turntable = (direction: 'up' | 'down') =>
      ({ kind: 'turntable', device: 'controller', label: 'tt', direction }) as const;
    const channels = new Set(['16']);
    for (const direction of ['up', 'down'] as const) {
      stepJudgeCore(state, { kind: 'hold', channels });
      stepJudgeCore(state, {
        kind: 'press',
        channels,
        tokens: [],
        source: turntable(direction),
        nowSec: 1,
        nowMs: 1000,
      });
    }
    const shown = (direction: 'up' | 'down', seconds: number) =>
      stepJudgeCore(state, {
        kind: 'release',
        channels,
        tokens: [],
        source: turntable(direction),
        nowSec: seconds,
        nowMs: seconds * 1000,
      }).filter((effect) => effect.kind === 'ui');
    expect(shown('up', 1)).toEqual([]);
    expect(shown('down', 2)).toEqual([{ kind: 'ui', command: { kind: 'release-lane', channel: '16' } }]);
  },
);
