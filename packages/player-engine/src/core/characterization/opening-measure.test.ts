import { resolveChart } from '@be-music/chart-model';
import { resolveReplayQuitUs } from '../../replay/end.ts';
import { parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseReplay, serializeReplay, type BeMusicReplay } from '../../replay/format.ts';
import type { RulesetId } from '../../ruleset/definitions.ts';
import { preparePlaybackChart } from '../bootstrap.ts';
import type { AudioSession } from '../engine-types.ts';
import { resolveOpeningMeasureSeconds } from '../opening-measure.ts';
import { resolvePlayChart } from '../play-chart.ts';
import type { PlayPractice } from '../practice.ts';
import {
  command,
  observePlay,
  tap,
  type CharacterizationPlay,
  type PlayObservation,
  type ScriptStep,
} from './harness.ts';

/**
 * A play that starts before its chart (`PlayerPlaySettings.openingMeasureSeconds`), the room in front of a note at the
 * chart's very start. Such a play must be the play without it, later: the same keys on the chart's time give the same
 * judgments, sounds, frames and replay.
 */

const RULESETS: readonly RulesetId[] = ['lr2', 'beatoraja', 'dx', 'plugout'];

/** BPM 240, a bar a second: a note at the very start, a long note, a mine, a STOP and BPM changes. */
const chart = (...lines: string[]): BeMusicJSON =>
  parseChart(
    [
      '#PLAYER 1',
      '#BPM 240',
      '#RANK 2',
      '#TOTAL 200',
      '#LNOBJ ZZ',
      '#STOP01 48',
      '#WAV00 mine.wav',
      '#WAV01 key.wav',
      '#WAV02 bgm.wav',
      '#VOLWAV 90',
      '#00001:02000200',
      '#00097:80',
      '#00011:01000100',
      '#00012:00010000',
      '#00109:0001',
      '#00113:0100ZZ00',
      '#001D4:000A0000000000',
      '#00203:78',
      '#00211:01010101',
      ...lines,
      '',
    ].join('\n'),
    'bms',
  );
const LEAD_SECONDS = 1;

/** Chart milliseconds the keys go down at, on lanes of the chart above; the first one early on the note at 0. */
const KEYS: readonly ScriptStep[] = [
  ...tap(20, '11'),
  ...tap(252, '12'),
  ...tap(400, '14'),
  ...tap(515, '11'),
  { atMs: 1000, down: ['13'] },
  { atMs: 1760, up: ['13'] },
  ...tap(2300, '11'),
];

const later = (script: readonly ScriptStep[], ms: number): ScriptStep[] =>
  script.map((step) => ({ ...step, atMs: step.atMs + ms }));

/** The entries of an observation, stamped `ms` earlier. */
const earlier = (entries: readonly string[], ms: number): string[] =>
  entries.map((entry) => entry.replace(/^\d+\.\d+/, (stamp) => (Number(stamp) - ms).toFixed(3)));

/** What of an observation is on the chart's time, with the play clock's stamps moved back by `ms`. */
const chartView = (play: PlayObservation, ms = 0) => ({
  outcome: play.outcome,
  summary: play.summary,
  audio: earlier(
    play.audio.filter((entry) => !/ (start|dispose|finish)$/.test(entry)),
    ms,
  ),
  // READY shows as the play starts, whenever its chart does.
  judges: earlier(
    play.judges.filter((entry) => !entry.includes(' READY ')),
    ms,
  ),
  ui: earlier(play.ui, ms),
  judged: earlier(play.frames.judged, ms),
  simulated: play.simulated,
});

const recorded = (play: PlayObservation): BeMusicReplay => parseReplay(serializeReplay(play.replay!));

/** The same play from the chart's start and from one measure before it, its keys on the same chart times. */
async function playBothWays(play: CharacterizationPlay, speed = 1) {
  const leadMs = (LEAD_SECONDS * 1000) / speed;
  const plain = await observePlay({ ...play, options: { ...play.options, speed } });
  const led = await observePlay({
    ...play,
    options: { ...play.options, speed, openingMeasureSeconds: LEAD_SECONDS },
    script: later(play.script ?? [], leadMs),
  });
  return { plain, led, leadMs };
}

describe.each(RULESETS)('a play that starts one measure before its chart (%s)', (judgeRuleset) => {
  test.each([
    ['manual', 1],
    ['manual', 0.5],
    ['auto', 1],
  ] as const)('%s at tempo %d: the play without it, later', async (driver, speed) => {
    const { plain, led, leadMs } = await playBothWays(
      {
        driver,
        chart: chart(),
        options: { judgeRuleset },
        script: driver === 'manual' ? later(KEYS, 0).map((step) => ({ ...step, atMs: step.atMs / speed })) : [],
        audio: { schedulesAhead: false },
      },
      speed,
    );
    expect(chartView(led, leadMs)).toEqual(chartView(plain));
    expect(led.endedAtMs).toBeCloseTo(plain.endedAtMs + leadMs, 3);
    const [plainReplay, ledReplay] = [recorded(plain), recorded(led)];
    expect(plainReplay.play.openingMeasureUs).toBeUndefined();
    expect(ledReplay.play.openingMeasureUs).toBe(1_000_000);
    expect(ledReplay.chart).toEqual(plainReplay.chart);
    expect(ledReplay.inputs).toEqual(plainReplay.inputs);
    expect(ledReplay.results).toEqual(plainReplay.results);
  });

  test('takes an early press on the first note, at a negative time, and re-judges to the same results', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: chart(),
      options: { judgeRuleset, openingMeasureSeconds: LEAD_SECONDS },
      script: later([...tap(-10, '11', 40), ...KEYS.slice(2)], LEAD_SECONDS * 1000),
    });
    const replay = recorded(play);
    expect(replay.inputs[0]).toMatchObject({ timeUs: -10_000, action: 'down' });
    expect(replay.chart.notes[0]).toMatchObject({ channel: '11', timeUs: 0 });
    expect(play.judges[1]).toMatch(/^990\.000 PERFECT combo=1 ch=11 delta=-10 /);
    expect(play.simulated![judgeRuleset]!.judge).toEqual(replay.results!.native!.judge);
    expect(play.simulated![judgeRuleset]!.gauge).toEqual(replay.results!.native!.gauge);
  });
});

describe('the time before the chart', () => {
  const options = { judgeRuleset: 'lr2', openingMeasureSeconds: LEAD_SECONDS } as const;

  test('runs from the lead-in to the chart without a gap, silent until its second 0', async () => {
    const frames: { seconds: number; beat: number }[] = [];
    const play = await observePlay({
      driver: 'auto',
      chart: chart(),
      options,
      onFrame: (frame) => frames.push({ seconds: frame.currentSeconds, beat: frame.currentBeat }),
    });
    expect(frames[0]).toEqual({ seconds: -1, beat: -4 });
    const lead = frames.filter((frame) => frame.seconds < 0);
    for (const frame of lead) expect(frame.beat).toBeCloseTo(frame.seconds * 4, 9);
    for (const [index, frame] of frames.entries())
      if (index > 0) expect(frame.seconds).toBeGreaterThan(frames[index - 1]!.seconds - 1e-9);
    const firstSound = play.audio.find((entry) => entry.includes('trigger'))!;
    expect(Number.parseFloat(firstSound)).toBeGreaterThanOrEqual(990);
    expect(Number.parseFloat(firstSound)).toBeLessThanOrEqual(1010);
  });

  test('tells the audio session where it starts, and only then', async () => {
    const starts: unknown[][] = [];
    const createAudioSession = async (): Promise<AudioSession> => ({
      chartStartDelayMs: 0,
      backendLabel: 'test',
      start: (...args: unknown[]) => void starts.push(args),
      pause: () => undefined,
      resume: () => undefined,
      finish: async () => undefined,
      dispose: async () => undefined,
      triggerEvent: () => undefined,
      stopChannel: () => undefined,
    });
    await observePlay({ driver: 'auto', chart: chart(), options: { ...options, createAudioSession } });
    await observePlay({ driver: 'auto', chart: chart(), options: { judgeRuleset: 'lr2', createAudioSession } });
    expect(starts).toEqual([[-1], []]);
  });

  test('is where a seek to the start goes, and a seek there plays the chart again as from the start', async () => {
    const straight = await observePlay({ driver: 'auto', chart: chart(), options, captureAt: [-0.5, 1.4] });
    for (const seconds of [-9, Number.NaN]) {
      const sought = await observePlay({
        driver: 'auto',
        chart: chart(),
        options,
        script: [command(2400, { kind: 'seek', seconds })],
        captureAt: [-0.5, 1.4],
      });
      expect(sought.frames.generations).toEqual([expect.stringMatching(/ generation=1 seconds=-1 /)]);
      expect(sought.captured).toEqual(straight.captured);
      expect(sought.summary).toEqual(straight.summary);
    }
    // One into the lead-in lands where it was asked to.
    const partway = await observePlay({
      driver: 'auto',
      chart: chart(),
      options,
      script: [command(2400, { kind: 'seek', seconds: -0.25 })],
    });
    expect(partway.frames.generations).toEqual([expect.stringMatching(/ generation=1 seconds=-0\.25 /)]);
    expect(partway.summary).toEqual(straight.summary);
  });

  test('a play left there records its end and changes at negative times, and parses back', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: chart(),
      options,
      script: [
        command(200, { kind: 'high-speed', action: 'increase' }),
        command(300, { kind: 'tempo', tempo: 1.25 }),
        command(400, { kind: 'interrupt', reason: 'escape' }),
      ],
    });
    expect(play.outcome).toBe('completed');
    const replay = recorded(play);
    expect(replay.play).toMatchObject({ end: { reason: 'quit' }, openingMeasureUs: 1_000_000 });
    const quitUs = resolveReplayQuitUs(replay.play.end);
    expect(quitUs).toBeLessThan(0);
    expect(quitUs).toBeGreaterThan(-700_000);
    expect(play.summary).toMatchObject({ perfect: 0, poor: 0 });
    expect(play.simulated!.lr2!.judge).toEqual(replay.results!.native!.judge);
  });

  test('a replay plays back from there', async () => {
    const live = await observePlay({
      driver: 'manual',
      chart: chart(),
      options,
      script: later([...tap(-10, '11', 40), ...KEYS.slice(2)], LEAD_SECONDS * 1000),
    });
    const replay = recorded(live);
    const played = await observePlay({
      driver: 'manual',
      chart: chart(),
      options: {
        judgeRuleset: 'lr2',
        openingMeasureSeconds: replay.play.openingMeasureUs! / 1_000_000,
        replayInputs: replay.inputs,
        replayInputSources: replay.play.inputSources,
      },
    });
    expect(played.summary).toEqual(live.summary);
    expect(recorded(played).inputs).toEqual(replay.inputs);
  });
});

describe('PRACTICE of the first bars', () => {
  const range = { startMs: 0, endMs: 1000, gauge: 'NORMAL', startGauge: 20, restBarsAfter: 0 } satisfies PlayPractice;

  test('loops back to the lead-in with its rest bar', async () => {
    const play = await observePlay({
      driver: 'auto',
      chart: chart(),
      options: { judgeRuleset: 'beatoraja', openingMeasureSeconds: LEAD_SECONDS, practice: { ...range, loop: true } },
      script: [command(4500, { kind: 'interrupt', reason: 'escape' })],
    });
    expect(play.outcome).toBe('completed');
    // Two seconds a round: the lead-in and the bar.
    expect(play.frames.generations?.map((entry) => entry.replace(/ output.*/, ''))).toEqual([
      expect.stringMatching(/^20[01]\d\.\d+ generation=1 seconds=-(1|0\.99\d*)$/),
      expect.stringMatching(/^40[01]\d\.\d+ generation=2 seconds=-(1|0\.9[89]\d*)$/),
    ]);
  });

  test('loops back to the range without one, and still opens with the lead-in', async () => {
    const seconds: number[] = [];
    const play = await observePlay({
      driver: 'auto',
      chart: chart(),
      options: {
        judgeRuleset: 'beatoraja',
        openingMeasureSeconds: LEAD_SECONDS,
        practice: { ...range, restBarsBefore: 0, loop: true },
      },
      script: [command(2500, { kind: 'interrupt', reason: 'escape' })],
      onFrame: (frame) => seconds.push(frame.currentSeconds),
    });
    expect(seconds[0]).toBe(-1);
    expect(play.frames.generations).toEqual([expect.stringMatching(/ generation=1 seconds=0(\.01\d*)? /)]);
  });
});

test('a #CONDITIONAL chart takes its branches at the chart’s own time behind the lead-in', async () => {
  const { chart: written, conditionalChart } = resolvePlayChart(
    parseChart(
      [
        '#BPM 240',
        '#WAV01 a.wav',
        '#00011:01010101',
        '#CONDITIONAL 2',
        '#WHEN MISS>0',
        '#00212:0101',
        '#DEFAULT',
        '#00213:0101',
        '#ENDCONDITIONAL',
        '',
      ].join('\n'),
      'bms',
    ),
    { conditionalBranches: true },
  );
  expect(resolveOpeningMeasureSeconds(written, 'lr2')).toBe(LEAD_SECONDS);
  const { plain, led, leadMs } = await playBothWays({
    driver: 'manual',
    chart: written,
    options: { judgeRuleset: 'lr2', conditionalChart },
    script: tap(2250, '12'),
  });
  // The notes of the branch not taken show as judged from the play's first frame.
  const taken = (view: ReturnType<typeof chartView>) => ({
    ...view,
    judged: view.judged.filter((entry) => !entry.includes(' note 12@')),
  });
  expect(taken(chartView(led, leadMs))).toEqual(taken(chartView(plain)));
  expect(recorded(led).chart).toEqual(recorded(plain).chart);
});

test('LR2’s ADD MINES can put a mine before the chart, and the replay rebuilds and re-judges it', async () => {
  // A note at the very start, then a long note on its lane: LR2 puts the mine at half the long note's time on its clock.
  const source = parseChart(
    ['#BPM 240', '#WAV01 a.wav', '#LNOBJ ZZ', '#00011:01000100ZZ000000', '#00111:01', ''].join('\n'),
    'bms',
  );
  const options = {
    judgeRuleset: 'lr2',
    openingMeasureSeconds: LEAD_SECONDS,
    lr2Mania: { addMines: 100, seed: '7' },
  } as const;
  // The lane is held across the mine.
  const play = await observePlay({
    driver: 'manual',
    chart: source,
    options,
    script: [{ atMs: 100, down: ['11'] }, { atMs: 900, up: ['11'] }, ...later(tap(0, '11'), LEAD_SECONDS * 1000)],
  });
  const replay = recorded(play);
  const mine = replay.chart.notes.find((note) => note.type === 'mine')!;
  expect(mine.timeUs).toBe(-375_500);
  expect(play.frames.judged[0]).toMatch(/ mine 11@-0\.3755$/);
  expect(play.simulated!.lr2!.judge).toEqual(replay.results!.native!.judge);
  expect(play.simulated!.lr2!.gauge).toEqual(replay.results!.native!.gauge);
  const again = preparePlaybackChart(resolveChart(source), {
    openingMeasureSeconds: replay.play.openingMeasureUs! / 1_000_000,
    lr2Mania: replay.play.lr2Mania!,
  });
  expect(again.landmineNotes.map((note) => Math.round(note.seconds * 1e6))).toEqual(
    replay.chart.notes.filter((note) => note.type === 'mine').map((note) => note.timeUs),
  );
});
