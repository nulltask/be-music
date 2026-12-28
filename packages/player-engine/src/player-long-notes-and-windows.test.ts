import { manualPlay } from './test-support/node-audio-player.ts';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';

// The engine writes to a mocked Node audio sink (shared state in test-support/player-fixtures.ts).
vi.mock('../../player-node-audio/src/audio-sink.ts', async () =>
  (await import('./test-support/player-fixtures.ts')).mockAudioSinkModule(),
);

import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '../../chart-source/src/index.ts';

import { createVirtualClock } from './core/characterization/virtual-clock.ts';
import { extractPlayableNotes, resolveDisplayedJudgeRankLabel, resolveDisplayedJudgeRankValue } from './display.ts';
import { resolveJudgeWindowsMs } from './ruleset/vocabulary.ts';
import {
  applyHighSpeedControlAction,
  resolveHighSpeedControlActionFromLaneChannels,
  type PlayerInputCommand,
} from './signals.ts';
import {
  resetAudioSinkState,
  createLNOBJLongNoteChart,
  createDynamicExRankChart,
  createScheduledInputRuntime,
} from './test-support/player-fixtures.ts';

beforeEach(resetAudioSinkState);

describe('player', () => {
  test('player: LNMODE=1 treats early release as BAD', async () => {
    const summary = await manualPlay(createLNOBJLongNoteChart(1), {
      speed: 1,
      leadInMs: 0,
      audio: false,
      tui: false,
      createInputRuntime: createScheduledInputRuntime([
        { delayMs: 520, command: { kind: 'kitty-state', pressTokens: ['z'], repeatTokens: [], releaseTokens: [] } },
        { delayMs: 520, command: { kind: 'lane-input', tokens: ['z'] } },
        { delayMs: 900, command: { kind: 'kitty-state', pressTokens: [], repeatTokens: [], releaseTokens: ['z'] } },
        { delayMs: 1200, command: { kind: 'interrupt', reason: 'escape' } },
      ]),
    });

    expect(summary.total).toBe(1);
    expect(summary.bad).toBe(1);
    expect(summary.poor).toBe(0);
  });

  test('player: LNMODE=2 keeps long notes active until the end timing', async () => {
    const summary = await manualPlay(createLNOBJLongNoteChart(2), {
      speed: 1,
      leadInMs: 0,
      audio: false,
      tui: false,
      createInputRuntime: createScheduledInputRuntime([
        { delayMs: 520, command: { kind: 'lane-input', tokens: ['z'] } },
        { delayMs: 1100, command: { kind: 'interrupt', reason: 'escape' } },
      ]),
    });

    // The CN's head is judged on the press; its tail, never reached, is a miss. (LR2 used to play it as an LN.)
    expect(summary.total).toBe(2);
    expect(summary.perfect + summary.great).toBe(1);
    expect(summary.bad + summary.poor).toBe(1);
  });

  test('player: a mine inside an LN is not there to set off', async () => {
    // A lane holds nothing between the ends of a long note, in LR2 and beatoraja alike. Holding the note and pressing its
    // lane again at the mine (0.75 s, from 0.5 to 1.5 s at BPM 480) both leave the play as it is without the mine.
    const press = (delayMs: number) => ({
      delayMs,
      command: { kind: 'lane-input', tokens: ['z'] } as PlayerInputCommand,
    });
    const inputSchedule = [
      press(520),
      ...Array.from({ length: 8 }, (_, index) => press(600 + index * 50)),
      { delayMs: 1700, command: { kind: 'interrupt', reason: 'escape' } as PlayerInputCommand },
    ];
    const play = (json: ReturnType<typeof createLNOBJLongNoteChart>) =>
      createVirtualClock().run(() =>
        manualPlay(json, {
          speed: 1,
          leadInMs: 0,
          audio: false,
          tui: false,
          createInputRuntime: createScheduledInputRuntime(inputSchedule),
        }),
      );
    const mined = createLNOBJLongNoteChart(2);
    mined.events.push({ measure: 1, channel: 'D1', position: [1, 2] as const, value: '08' });

    const summary = await play(mined);
    expect(summary.minePoor ?? 0).toBe(0);
    expect(summary).toEqual(await play(createLNOBJLongNoteChart(2)));
  });

  test('player: LNMODE=3 drains groove gauge while the hold is broken', async () => {
    expect(extractPlayableNotes(createLNOBJLongNoteChart(3))[0]?.longNoteMode).toBe(3);
    // HCN is a beatoraja mechanic — the chart's `#LNMODE` only reaches the engine under the rulesets that honour
    // it. LR2 plays every long note as a plain LN (asserted below).
    async function playLongNote(mode: 2 | 3) {
      const output: string[] = [];
      const summary = await createVirtualClock().run(() =>
        manualPlay(createLNOBJLongNoteChart(mode), {
          speed: 1,
          leadInMs: 0,
          audio: false,
          tui: false,
          judgeRuleset: 'beatoraja',
          writeOutput: (line) => output.push(line),
          createInputRuntime: createScheduledInputRuntime([
            { delayMs: 520, command: { kind: 'lane-input', tokens: ['z'] } },
            { delayMs: 1700, command: { kind: 'interrupt', reason: 'escape' } },
          ]),
        }),
      );
      const drains = output.flatMap((line) => {
        const match = /time:(\S+).*delta:(-?[\d.]+) reason:hold-drain/.exec(line);
        return match ? [[match[1], Number(match[2])]] : [];
      });
      return { summary, drains };
    }

    const cn = await playLongNote(2);
    const hcn = await playLongNote(3);
    expect(cn.drains).toEqual([]);
    // Drain ticks are 200 ms apart and cost half the beatoraja NORMAL gauge's 3-point BAD loss.
    expect(hcn.drains).toEqual([
      ['0:01.28', -1.5],
      ['0:01.48', -1.5],
    ]);
    expect(hcn.summary.total).toBe(2);
    expect(hcn.summary.bad + hcn.summary.poor).toBe(1);
    expect(cn.summary.gauge?.current).toBeCloseTo(94);
    expect(hcn.summary.gauge?.current).toBeCloseTo(91);
  });

  // ADR 0063: LR2 used to play this HCN as an LN, one judgment; a ruleset no longer changes a chart's long notes.
  test('player: an HCN is judged at its head and its tail under LR2 too', async () => {
    const summary = await manualPlay(createLNOBJLongNoteChart(3), {
      speed: 1,
      leadInMs: 0,
      audio: false,
      tui: false,
      createInputRuntime: createScheduledInputRuntime([
        { delayMs: 520, command: { kind: 'lane-input', tokens: ['z'] } },
        { delayMs: 1700, command: { kind: 'interrupt', reason: 'escape' } },
      ]),
    });

    expect(summary.total).toBe(2);
    expect(summary.perfect + summary.great + summary.good + summary.bad + summary.poor).toBe(2);
  });

  test('player: no-TUI logs long-note, gauge, combo, sample-stop, and result events', async () => {
    const output: string[] = [];

    await manualPlay(createLNOBJLongNoteChart(3), {
      speed: 1,
      leadInMs: 0,
      audio: false,
      tui: false,
      // The hold-drain ticks this asserts on are beatoraja's.
      judgeRuleset: 'beatoraja',
      writeOutput: (text) => {
        output.push(text);
      },
      createInputRuntime: createScheduledInputRuntime([
        { delayMs: 520, command: { kind: 'lane-input', tokens: ['z'] } },
        { delayMs: 1700, command: { kind: 'interrupt', reason: 'escape' } },
      ]),
    });

    expect(
      output.some(
        (line) =>
          line.includes('kind:long-note') &&
          line.includes('state:start') &&
          line.includes('mode:3') &&
          line.includes('file:ln.wav'),
      ),
    ).toBe(true);
    expect(
      output.some(
        (line) =>
          line.includes('kind:long-note') &&
          line.includes('state:release') &&
          line.includes('mode:3') &&
          line.includes('file:ln.wav'),
      ),
    ).toBe(true);
    expect(
      output.some(
        (line) =>
          line.includes('kind:sample-stop') &&
          line.includes('reason:long-note-release') &&
          line.includes('sample:01') &&
          line.includes('file:ln.wav'),
      ),
    ).toBe(true);
    expect(output.some((line) => line.includes('kind:gauge-change') && line.includes('reason:hold-drain'))).toBe(true);
    expect(
      output.some(
        (line) => line.includes('kind:combo-change') && line.includes('value:0') && line.includes('judge:POOR'),
      ),
    ).toBe(true);
    const resultLine = output.find((line) => line.includes('kind:result') && line.includes('reason:complete'));
    expect(resultLine).toBeDefined();
    // One HCN is two judgments under beatoraja: the head scored on the press, the tail POORed by the early release; the
    // gauge then keeps draining in 200 ms ticks while the note passes with the lane up.
    expect(resultLine).toContain('total:2');
    expect(resultLine).toContain('great:1');
    expect(resultLine).toContain('poor:1');
  });

  test('player: uses baseline judge windows for bms RANK=2', () => {
    const json = createEmptyJSON('bms');
    json.metadata.rank = 2;
    const windows = resolveJudgeWindowsMs(json);
    expect(windows.pgreat).toBeCloseTo(18, 6);
    expect(windows.great).toBeCloseTo(40, 6);
    expect(windows.good).toBeCloseTo(100, 6);
    expect(windows.bad).toBe(200);
  });

  test('player: narrows judge windows for bms RANK=0 (LR2 VERY HARD)', () => {
    const json = createEmptyJSON('bms');
    json.metadata.rank = 0;
    const windows = resolveJudgeWindowsMs(json);
    expect(windows.pgreat).toBeCloseTo(8, 6);
    expect(windows.great).toBeCloseTo(24, 6);
    expect(windows.good).toBeCloseTo(40, 6);
    expect(windows.bad).toBe(200);
  });

  test('player: bms RANK=4 maps onto NORMAL windows (LR2 behavior)', () => {
    const json = createEmptyJSON('bms');
    json.metadata.rank = 4;
    const windows = resolveJudgeWindowsMs(json);
    expect(windows.pgreat).toBeCloseTo(18, 6);
    expect(windows.great).toBeCloseTo(40, 6);
    expect(windows.good).toBeCloseTo(100, 6);
    expect(windows.bad).toBe(200);
  });

  test('player: scales the #RANK 2 judge windows by bms DEFEXRANK', () => {
    const json = createEmptyJSON('bms');
    json.metadata.rank = 0;
    json.bms.defExRank = 120; // 120 % of #RANK 2
    const windows = resolveJudgeWindowsMs(json);
    expect(windows.pgreat).toBeCloseTo(21.6, 6);
    expect(windows.great).toBeCloseTo(48, 6);
    expect(windows.good).toBeCloseTo(120, 6);
    expect(windows.bad).toBe(200);
  });

  test('player: resolves displayed judge rank from bms DEFEXRANK and defaults', () => {
    const defExRankChart = createEmptyJSON('bms');
    defExRankChart.metadata.rank = 1;
    defExRankChart.bms.defExRank = 199.97;
    expect(resolveDisplayedJudgeRankValue(defExRankChart)).toBe(199.97);

    const defaultChart = createEmptyJSON('bms');
    expect(resolveDisplayedJudgeRankValue(defaultChart)).toBe(2);

    const truncatedRankChart = createEmptyJSON('bms');
    truncatedRankChart.metadata.rank = 3.9;
    expect(resolveDisplayedJudgeRankValue(truncatedRankChart)).toBe(3);
  });

  test('player: shows RANDOM label when dynamic EXRANK changes exist', () => {
    const json = createDynamicExRankChart();
    expect(resolveDisplayedJudgeRankLabel(json)).toBe('RANDOM');
  });

  test('player: reads the displayed judge rank from a resolved chart', () => {
    const json = createDynamicExRankChart();
    const resolved = resolveChart(json);
    expect(resolveDisplayedJudgeRankValue(resolved)).toBe(2);
    expect(resolveDisplayedJudgeRankLabel(resolved)).toBe('RANDOM');

    json.bms.exRank['AA'] = '0';
    json.bms.exRank['CC'] = '-5';
    json.bms.defExRank = 120;
    expect(resolveDisplayedJudgeRankLabel(resolveChart(json))).toBe('120');

    const bmson = createEmptyJSON('bmson');
    expect(resolveDisplayedJudgeRankLabel(resolveChart(bmson))).toBe('100');
  });

  test('player: resolves displayed judge rank from bmson judge rank', () => {
    const json = createEmptyJSON('bmson');
    expect(resolveDisplayedJudgeRankValue(json)).toBe(100);

    json.bmson.info.judgeRank = 199.97;
    expect(resolveDisplayedJudgeRankValue(json)).toBe(199.97);
  });

  test('player: updates manual judge windows from dynamic EXRANK events', async () => {
    const json = createDynamicExRankChart();
    const summary = await manualPlay(json, {
      audio: false,
      tui: false,
      leadInMs: 0,
      createInputRuntime: createScheduledInputRuntime([
        {
          delayMs: 580,
          command: { kind: 'lane-input', tokens: ['z'] },
        },
        {
          delayMs: 1580,
          command: { kind: 'lane-input', tokens: ['z'] },
        },
      ]),
    });

    expect(summary.total).toBe(2);
    expect(summary.bad).toBe(1);
    expect(summary.good).toBe(1);
    expect(summary.perfect).toBe(0);
    expect(summary.great).toBe(0);
  });

  test('player: uses NORMAL windows for bmson judge_rank=100', () => {
    const json = createEmptyJSON('bmson');
    json.bmson.info.judgeRank = 100;
    const windows = resolveJudgeWindowsMs(json);
    expect(windows.pgreat).toBeCloseTo(18, 6);
    expect(windows.great).toBeCloseTo(40, 6);
    expect(windows.good).toBeCloseTo(100, 6);
    expect(windows.bad).toBe(200);
  });

  test('player: debug judge window override affects BAD only', () => {
    const json = createEmptyJSON('bms');
    json.metadata.rank = 4;
    const windows = resolveJudgeWindowsMs(json, 180);
    expect(windows.pgreat).toBeCloseTo(18, 6);
    expect(windows.great).toBeCloseTo(40, 6);
    expect(windows.good).toBeCloseTo(100, 6);
    expect(windows.bad).toBe(180);
  });

  test('player: maps in-play HIGH-SPEED control by odd/even lane channel', () => {
    expect(resolveHighSpeedControlActionFromLaneChannels(['11'])).toBe('decrease');
    expect(resolveHighSpeedControlActionFromLaneChannels(['12'])).toBe('increase');
    expect(resolveHighSpeedControlActionFromLaneChannels(['1A'])).toBe('increase');
    expect(resolveHighSpeedControlActionFromLaneChannels(['11', '13'])).toBe('decrease');
    expect(resolveHighSpeedControlActionFromLaneChannels(['12', '14'])).toBe('increase');
    expect(resolveHighSpeedControlActionFromLaneChannels(['11', '12'])).toBeUndefined();
    expect(resolveHighSpeedControlActionFromLaneChannels(['01'])).toBeUndefined();
  });

  test('player: applies in-play HIGH-SPEED controls with 0.5 steps and clamp', () => {
    expect(applyHighSpeedControlAction(1, 'increase')).toBe(1.5);
    expect(applyHighSpeedControlAction(1, 'decrease')).toBe(0.5);
    expect(applyHighSpeedControlAction(10, 'increase')).toBe(10);
    expect(applyHighSpeedControlAction(0.5, 'decrease')).toBe(0.5);
  });
});
