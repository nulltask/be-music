import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser/core';
import { simulateReplay } from '../replay/index.ts';
import { basicChart, longNoteChart, mineChart } from './characterization/charts.ts';
import { command, observePlay, type PlayObservation, type ScriptStep } from './characterization/harness.ts';
import type { PlayerInputCommand } from './input-signal-bus.ts';

/** A replay's inputs as `action lanes @us`, with `inferred` on an inferred release. */
const loggedInputs = (observation: PlayObservation): string[] =>
  (observation.replay?.inputs ?? []).map(
    (input) =>
      `${input.action} ${input.channels.join(',')} @${input.timeUs}${input.inferred === true ? ' inferred' : ''}`,
  );

describe('manual play: an input runtime that declares its key releases', () => {
  // The play's first key: a press alone, and its release 300 ms later (the basic chart's note on 11 is at 0.5 s).
  const firstKey: ScriptStep[] = [
    { atMs: 500, press: ['11'] },
    { atMs: 800, up: ['11'] },
  ];

  test('a runtime that declares its releases judges its first press as key-state input, with no inferred release', async () => {
    const declared = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      script: firstKey,
      reportsKeyReleases: true,
    });
    expect(loggedInputs(declared)).toEqual(['down 11 @500000', 'up 11 @800000']);
  });

  test('without the declaration the first press goes through the inference until a key-state command arrives', async () => {
    const detected = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      script: firstKey,
      reportsKeyReleases: false,
    });
    // The inference let the key go after its 120 ms grace; the input's own release came later.
    expect(loggedInputs(detected)).toEqual(['down 11 @500000', 'up 11 @620000 inferred', 'up 11 @800000']);
  });

  test('a web-style play judges its first key the same whether or not the runtime declares its releases', async () => {
    // Each key is a `lane-input` and a `kitty-state` press, as the web input runtime sends them. The first key holds a
    // Hell Charge note, which gains from the press only when the press is judged as key-state input.
    const script: ScriptStep[] = [
      { atMs: 500, down: ['11'] },
      { atMs: 1010, down: ['12'] },
      { atMs: 1500, up: ['11'] },
      { atMs: 2000, up: ['12'] },
    ];
    const play = { driver: 'manual', chart: longNoteChart(3), script, options: { judgeRuleset: 'dx' } } as const;
    const declared = await observePlay({ ...play, reportsKeyReleases: true });
    const detected = await observePlay({ ...play, reportsKeyReleases: false });
    expect(declared.judges).toEqual(detected.judges);
    expect(declared.summary).toEqual(detected.summary);
    expect(loggedInputs(declared)).toEqual(loggedInputs(detected));
  });
});

describe('manual play: a tap whose release is drained right after its press', () => {
  // Web Audio's `currentTime` moves a render quantum (128 frames, 2.67 ms at 48 kHz) at a time while `pressedAt` moves
  // smoothly. A finger tapping 11 at 0.5 s lifts 0.1 ms after it touched, and the release is drained 0.5 ms after the
  // press, within the same quantum: both read the same audible time, so the release, drained later, reads 0.4 ms older
  // than the press (the 0.5 ms between the drains less the 0.1 ms between the events). The mines on 11 at 1.0 and 1.5 s
  // pass a lane that is up, so neither goes off.
  const script: ScriptStep[] = [
    { atMs: 500, down: ['11'], pressedAtMs: 500 },
    { atMs: 500.5, up: ['11'], pressedAtMs: 500.1 },
  ];
  const audio = { quantumMs: 128 / 48 };

  test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
    '%s: logs the release no earlier than its press, and the replay and the simulator judge the play as it was judged',
    async (ruleset) => {
      const live = await observePlay({
        driver: 'manual',
        chart: mineChart(),
        script,
        audio,
        options: { judgeRuleset: ruleset },
      });
      const replay = live.replay!;
      expect(loggedInputs(live)).toHaveLength(2);
      const [down, up] = replay.inputs;
      expect([down!.action, up!.action]).toEqual(['down', 'up']);
      expect(up!.timeUs).toBeGreaterThanOrEqual(down!.timeUs);

      const replayed = await observePlay({
        driver: 'manual',
        chart: mineChart(),
        audio,
        options: { judgeRuleset: ruleset, replayInputs: replay.inputs, replayInputSources: replay.play.inputSources },
      });
      expect(replayed.summary).toEqual(live.summary);
      expect(replayed.replay?.inputs).toEqual(replay.inputs);
      // The replay simulator re-derives the engine's own result.
      expect(live.simulated![ruleset]).toEqual({ ...replay.results?.native, ruleset: expect.any(String) });
    },
  );

  test('a key pressed again just after it came up is stamped no earlier than its release', async () => {
    // The release at 0.7 s is drained at once; the next press, 0.1 ms after it, is drained 0.5 ms after it, within the
    // same quantum, so it reads older than the release.
    const live = await observePlay({
      driver: 'manual',
      chart: mineChart(),
      script: [
        { atMs: 500, down: ['11'], pressedAtMs: 500 },
        { atMs: 700, up: ['11'], pressedAtMs: 700 },
        { atMs: 700.5, down: ['11'], pressedAtMs: 700.1 },
        { atMs: 760, up: ['11'], pressedAtMs: 760 },
      ],
      audio,
    });
    const inputs = live.replay!.inputs;
    expect(inputs.map((input) => input.action)).toEqual(['down', 'up', 'down', 'up']);
    for (let index = 1; index < inputs.length; index += 1) {
      expect(inputs[index]!.timeUs).toBeGreaterThanOrEqual(inputs[index - 1]!.timeUs);
    }
  });
});

describe('manual play: the physical input behind a key', () => {
  test('the replay records the code each key command carries, and a replay of it keeps them', async () => {
    // A key and a touch on 11 (the basic chart binds `z` to it), as the web runtime and the touch lanes send them.
    const key = (code: string): PlayerInputCommand[] => [
      { kind: 'lane-input', tokens: ['z'], code },
      { kind: 'kitty-state', pressTokens: ['z'], repeatTokens: [], releaseTokens: [], code },
    ];
    const release = (code: string): PlayerInputCommand => ({
      kind: 'kitty-state',
      pressTokens: [],
      repeatTokens: [],
      releaseTokens: ['z'],
      code,
    });
    const live = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      reportsKeyReleases: true,
      script: [
        { atMs: 500, commands: key('KeyZ') },
        { atMs: 560, command: release('KeyZ') },
        { atMs: 900, commands: key('touch') },
        { atMs: 960, command: release('touch') },
      ],
    });
    const inputs = live.replay!.inputs;
    expect(inputs.map((input) => `${input.action} ${input.code}`)).toEqual([
      'down KeyZ',
      'up KeyZ',
      'down touch',
      'up touch',
    ]);

    const replayed = await observePlay({ driver: 'manual', chart: basicChart(), options: { replayInputs: inputs } });
    expect(replayed.replay?.inputs).toEqual(inputs);
  });
});

describe('manual play: the control buttons pressed during it', () => {
  test('the replay records START / SELECT as the host sends them', async () => {
    const live = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      reportsKeyReleases: true,
      script: [
        { atMs: 400, command: { kind: 'control-input', button: '1P-start', action: 'down', code: 'KeyQ' } },
        { atMs: 450, command: { kind: 'control-input', button: '1P-start', action: 'up', code: 'KeyQ' } },
      ],
    });
    expect(live.replay!.play.controlInputs?.map((input) => `${input.action} ${input.button} ${input.code}`)).toEqual([
      'down 1P-start KeyQ',
      'up 1P-start KeyQ',
    ]);
  });
});

describe('manual play: a lane is down from a press the replay records', () => {
  const keyState = (
    keys: Partial<Record<'pressTokens' | 'repeatTokens' | 'releaseTokens', string[]>>,
  ): PlayerInputCommand => ({ kind: 'kitty-state', pressTokens: [], repeatTokens: [], releaseTokens: [], ...keys });
  /** `z` as a terminal with key release events sends it: the key's state first, then the press. */
  const pressed: PlayerInputCommand[] = [keyState({ pressTokens: ['z'] }), { kind: 'lane-input', tokens: ['z'] }];

  /** Plays `lines` at BPM 240, a measure a second, and checks that judging the replay again gives the same result. */
  const play = async (lines: readonly string[], script: ScriptStep[], judgeRuleset: 'lr2' | 'beatoraja') => {
    const chart = parseBMS(['#BPM 240', '#RANK 3', '#WAV01 a.wav', ...lines].join('\n'));
    const { summary, replay } = await observePlay({ driver: 'manual', chart, options: { judgeRuleset }, script });
    const { judge, gauge } = simulateReplay(replay!, { ruleset: judgeRuleset });
    expect(judge).toMatchObject({ bad: summary!.bad, poor: summary!.poor });
    expect(gauge).toEqual(replay!.results!.native!.gauge);
    return summary!;
  };

  test('a mine that waited behind a missed note is gone before the key of a terminal goes down', async () => {
    // The note at 1 s is missed at 1.2 s, and lets the mine at 1.1 s go with it: the key goes down at 1.201 s, before the
    // next frame has settled either.
    const lines = ['#00111:01', '#001D1:00010000000000000000', '#00311:01'];
    for (let atMs = 1190; atMs < 1220; atMs += 1) {
      const script = [{ atMs, commands: pressed }, command(atMs + 50, keyState({ releaseTokens: ['z'] }))];
      expect((await play(lines, script, 'lr2')).minePoor ?? 0).toBe(atMs <= 1200 ? 1 : 0);
    }
  });

  const lines = ['#001D1:0001', '#002D1:0001', '#00311:01'];

  test.each(['lr2', 'beatoraja'] as const)('%s: a key pressed during a pause sets off no mine', async (ruleset) => {
    const script: ScriptStep[] = [
      command(1000, { kind: 'toggle-pause' }),
      { atMs: 1100, down: ['11'] },
      command(1300, { kind: 'toggle-pause' }),
      { atMs: 2900, up: ['11'] },
    ];
    const { gauge } = await play(lines, script, ruleset);
    expect(gauge).toEqual((await play(lines, [], ruleset)).gauge);
  });

  test.each(['lr2', 'beatoraja'] as const)(
    '%s: a key held since before the chart, which a terminal repeats, sets off no mine',
    async (ruleset) => {
      const script = [1000, 1250, 1500, 2000].map((atMs) => command(atMs, keyState({ repeatTokens: ['z'] })));
      const { gauge } = await play(lines, script, ruleset);
      expect(gauge).toEqual((await play(lines, [], ruleset)).gauge);
    },
  );

  test('a long note let go during a pause stays let go when the key goes down again in it', async () => {
    const script: ScriptStep[] = [
      { atMs: 1000, down: ['11'] },
      command(1400, { kind: 'toggle-pause' }),
      { atMs: 1500, up: ['11'] },
      { atMs: 1600, down: ['11'] },
      command(1800, { kind: 'toggle-pause' }),
      { atMs: 2600, up: ['11'] },
    ];
    for (const ruleset of ['lr2', 'beatoraja'] as const)
      expect(await play(['#LNTYPE 1', '#LNMODE 2', '#00151:01000001', '#00311:01'], script, ruleset)).toBeDefined();
  });
});
