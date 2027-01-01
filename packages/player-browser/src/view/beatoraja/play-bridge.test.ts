/**
 * The beatoraja play bridge, fed as the play session feeds it: the session's moments go through
 * `playViewEventFromMoment` into frame events, judgments also reduce the frame's `PlayState`, and the engine's frames
 * come in as `engine`. Ported from the removed `BeatorajaRuntimeAdapter` tests (`skin/beatoraja/runtime-adapter.test.ts`).
 */

import { resolveChart, type ChartPlayVariant } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { manualPlay } from '@be-music/player-engine';
import { EMPTY_PLAYER_TOTALS } from '@be-music/player-engine/records';
import { chartToPlaySeconds, resolvePlayTime } from '@be-music/player-engine/replay';
import type { PlayerUICommand } from '@be-music/player-engine/signals';
import {
  createPlayState,
  DEFAULT_PLAY_OPTIONS,
  reducePlayState,
  type LaneCoverCommand,
  type LaneCoverState,
  type PlayEvent,
  type PlayState,
} from '@be-music/player-scene-model';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  BEATORAJA_NUM,
  BEATORAJA_OP,
  bombTimerId,
  comboTimerId,
  judgeTimerId,
  keyOffTimerId,
  keyOnTimerId,
  lnHoldTimerId,
  SYNTHETIC_NUM_JUDGE_COMBO_1P,
  SYNTHETIC_NUM_JUDGE_COMBO_2P,
  SYNTHETIC_NUM_JUDGE_COMBO_3P,
  TIMER_ENDOFNOTE_1P,
  TIMER_ENDOFNOTE_2P,
  TIMER_FADEOUT,
  TIMER_FULLCOMBO_1P,
  TIMER_PLAY,
  TIMER_PREVIEW,
  TIMER_READY,
  TIMER_RHYTHM,
  TIMER_SCENE_START,
  TIMER_STARTINPUT,
} from '@be-music/skin-beatoraja';
import { drainWebUISignals } from '../../runtime/web-ui-runtime.ts';
import { prepareChart, resolveChartScroll } from '../../session/play/play-chart.ts';
import { PlaySession } from '../../session/play/play-session.ts';
import { playViewEventFromMoment } from '../../session/play/play-view-events.ts';
import type { PlayViewEvent } from '../types.ts';
import {
  BeatorajaPlayBridge,
  type BeatorajaPlayBridgeOptions,
  type BeatorajaPlayEngineInput,
  type BeatorajaPlaySummaryInput,
} from './play-bridge.ts';
import { resolveBeatorajaPlayedChart, resolveBeatorajaPlayScroll } from './play/scroll-placement.ts';

/** No covers on 1P, as a beatoraja play starts. */
const NO_COVER: LaneCoverState = { side: '1P', sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0 };

/** An engine frame as the tests write it: anything left out is 0. */
interface TestEngineFrame {
  /** The chart second the play starts at; 0 by default. */
  readonly startSeconds?: number;
  readonly currentSeconds?: number;
  /** The tempo the play runs at; 1 by default. */
  readonly tempo?: number;
  readonly currentBeat?: number;
  readonly totalSeconds?: number;
  readonly reversalSeconds?: number;
  readonly hcnLanes?: BeatorajaPlayEngineInput['hcnLanes'];
  readonly judgedNoteCount?: number;
  readonly summary?: Partial<BeatorajaPlaySummaryInput>;
}

function engineOf(frame: TestEngineFrame): BeatorajaPlayEngineInput {
  const currentSeconds = frame.currentSeconds ?? 0;
  const totalSeconds = frame.totalSeconds ?? 100;
  const played = { tempo: frame.tempo };
  return {
    runSeconds: chartToPlaySeconds(currentSeconds, played, frame.startSeconds),
    currentSeconds,
    currentBeat: frame.currentBeat ?? 0,
    totalSeconds,
    time: resolvePlayTime(currentSeconds, totalSeconds, played),
    hcnLanes: frame.hcnLanes,
    judgedNoteCount: frame.judgedNoteCount,
    ...(frame.reversalSeconds !== undefined ? { reversalSeconds: frame.reversalSeconds } : {}),
    summary: {
      total: 0,
      perfect: 0,
      great: 0,
      good: 0,
      bad: 0,
      poor: 0,
      exScore: 0,
      score: 0,
      fast: 0,
      slow: 0,
      ...frame.summary,
    },
  };
}

const resolvePlayed = (chart: BeMusicJSON, chartPlayVariant: ChartPlayVariant = '7') =>
  resolveBeatorajaPlayedChart(chart, { chartPlayVariant });

/**
 * A bridge driven as the play session drives it, with a play clock the test moves. The first frame is drawn at 0, so
 * the scene starts there. `chart` is the source chart, which the play view resolves for the bridge.
 */
/** How a play without options scrolls `chart`. */
function scrollOf(chart: BeMusicJSON) {
  const resolvedPlayChart = resolveChart(chart);
  return resolveBeatorajaPlayScroll(chart, { resolvedPlayChart, ...resolveChartScroll({}, resolvedPlayChart) });
}

function createHarness({
  chart,
  ...options
}: Omit<Partial<BeatorajaPlayBridgeOptions>, 'chart'> & { readonly chart?: BeMusicJSON } = {}) {
  let now = 0;
  let state: PlayState = createPlayState({ totalSeconds: 100, view: { covers: [NO_COVER] } });
  let engine: BeatorajaPlayEngineInput | undefined;
  const variant = options.chartPlayVariant ?? '7';
  // The covers take each setting at once here; the slide has its own test.
  const bridge = new BeatorajaPlayBridge({
    chartPlayVariant: variant,
    baseOps: new Set(),
    coverTransitionMs: 0,
    ...(chart !== undefined ? { chart: resolvePlayed(chart, variant) } : {}),
    ...options,
  });
  const update = (events: readonly PlayViewEvent[] = []) =>
    bridge.update({ nowMs: now, state, ...(engine !== undefined ? { engine } : {}), events });
  update();
  return {
    bridge,
    advance(ms: number): void {
      now += ms;
    },
    update,
    /** An engine lane command, as the session hands it on (`lane-command` moment). */
    command(command: PlayerUICommand): void {
      const event = playViewEventFromMoment({ kind: 'lane-command', command, at: now });
      update(event !== undefined ? [event] : []);
    },
    /** A judgment the engine published: the play state takes it, and the session's judge moment goes to the bridge. */
    judge(judgment: {
      judge: string;
      combo: number;
      channel?: string;
      deltaMs?: number;
      emptyPoor?: true;
      emptyPoorDeltaMs?: number;
    }): void {
      const { emptyPoor, ...played } = judgment;
      state = reducePlayState(state, {
        type: 'judge',
        judge: { ...played, ...(emptyPoor === true ? { poor: 'empty' } : {}) },
        seconds: engine?.currentSeconds ?? 0,
        atMs: now,
      });
      const side = variant !== '9' && judgment.channel?.startsWith('2') === true ? '2P' : '1P';
      const event = playViewEventFromMoment({
        kind: 'judge',
        side,
        at: now,
        judge: judgment.judge,
        ...(judgment.channel !== undefined ? { channel: judgment.channel } : {}),
        ...(judgment.deltaMs !== undefined ? { deltaMs: judgment.deltaMs } : {}),
        ...(judgment.emptyPoor === true ? { emptyPoor: true } : {}),
        ...(judgment.emptyPoorDeltaMs !== undefined ? { emptyPoorDeltaMs: judgment.emptyPoorDeltaMs } : {}),
        combo: judgment.combo,
      });
      update(event !== undefined ? [event] : []);
    },
    /** An engine frame: the bridge reads its clock and summary, the play state its EX score and gauge. */
    frame(frame: TestEngineFrame): void {
      engine = engineOf(frame);
      const gauge = engine.summary.gauge;
      state = reducePlayState(state, {
        type: 'frame',
        frame: {
          totalSeconds: engine.totalSeconds,
          summary: {
            exScore: engine.summary.exScore,
            ...(gauge !== undefined ? { gauge: { ...gauge, cleared: false } } : {}),
          },
        },
      });
      update();
    },
    /** The play sought: the state is rebuilt from the judgments kept, and the bridge gets the event. */
    seek(
      seconds: number,
      gauge: number,
      judgments: Extract<PlayViewEvent, { kind: 'seek' }>['judgments'],
      atMs: number,
    ): void {
      const summary = engine?.summary ?? engineOf({ currentSeconds: seconds, totalSeconds: 100 }).summary;
      state = reducePlayState(state, {
        type: 'seek',
        snapshot: {
          combo: 0,
          maxCombo: 0,
          summary: { exScore: summary.exScore },
          judgments: judgments.map((judgment) => ({ ...judgment, combo: 0, exScore: 0 })),
        },
        seconds,
        atMs,
      });
      update([{ kind: 'seek', seconds, gauge, judgments, atMs }]);
    },
    /** A change of the play state (a cover, the hi-speed). */
    play(event: PlayEvent | LaneCoverCommand): void {
      state = reducePlayState(state, event);
      update();
    },
    state: (): PlayState => state,
  };
}

/** A cover command setting the 1P cover outright. */
function setCover(cover: Partial<LaneCoverState>): LaneCoverCommand {
  return { type: 'cover-set', covers: [{ side: '1P', ...cover }] };
}

describe('BeatorajaPlayBridge — construction', () => {
  it('seeds activeOps with base option ops + scene-start timer + autoplay-off + now-loading', () => {
    const { bridge } = createHarness({ baseOps: new Set([920, 901]) });
    expect(bridge.hasOp(920)).toBe(true);
    expect(bridge.hasOp(901)).toBe(true);
    expect(bridge.hasOp(BEATORAJA_OP.AUTOPLAY_OFF)).toBe(true);
    expect(bridge.hasOp(BEATORAJA_OP.AUTOPLAY_ON)).toBe(false);
    expect(bridge.hasOp(BEATORAJA_OP.NOW_LOADING)).toBe(true);
    expect(bridge.getTimerStart(TIMER_SCENE_START)).toBe(0);
  });

  it('does not seed a speculative play-mode op (1..5 are reserved for per-keys mode)', () => {
    const { bridge } = createHarness();
    for (const op of [1, 2, 3, 4, 5]) {
      expect(bridge.hasOp(op)).toBe(false);
    }
  });

  it('surfaces AUTOPLAY_ON and clears AUTOPLAY_OFF in autoplay mode', () => {
    const { bridge } = createHarness({ autoPlay: true });
    expect(bridge.hasOp(BEATORAJA_OP.AUTOPLAY_ON)).toBe(true);
    expect(bridge.hasOp(BEATORAJA_OP.AUTOPLAY_OFF)).toBe(false);
  });

  it('follows AUTO switched during the play, and leaves the other start ops as they are', () => {
    const { bridge, state } = createHarness({ autoPlay: false, bga: false, playStyle: 'SINGLE' });
    const frame = { nowMs: 0, state: state(), events: [] };
    const opsAfter = (autoPlay: boolean) => {
      bridge.update({ ...frame, autoState: { autoPlay, bga: autoPlay } });
      const { AUTOPLAY_ON, AUTOPLAY_OFF, BGA_ON, BGA_OFF, REPLAY_OFF } = BEATORAJA_OP;
      return [AUTOPLAY_ON, AUTOPLAY_OFF, BGA_ON, BGA_OFF, REPLAY_OFF].map((op) => bridge.hasOp(op));
    };
    bridge.update({ ...frame, events: [{ kind: 'play-start', atMs: 0 }] });
    const loading = bridge.hasOp(BEATORAJA_OP.NOW_LOADING);
    expect(opsAfter(false)).toEqual([false, true, false, true, true]);
    expect(opsAfter(true)).toEqual([true, false, true, false, false]);
    expect(bridge.hasOp(BEATORAJA_OP.NOW_LOADING)).toBe(loading);
    expect(opsAfter(false)).toEqual([false, true, false, true, true]);
  });

  it('starts the scene timer on the first frame shown, or at the scene start before it', () => {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const state = createPlayState();
    bridge.update({ nowMs: 300, state, events: [{ kind: 'scene-start', atMs: 250 }] });
    expect(bridge.getTimerStart(TIMER_SCENE_START)).toBe(250);
    // Once started, a later scene start does not start it again.
    bridge.update({ nowMs: 900, state, events: [{ kind: 'scene-start', atMs: 900 }] });
    expect(bridge.getTimerStart(TIMER_SCENE_START)).toBe(250);
  });

  it('never starts the preview timer, which gates the "Pattern Preview..." text of ModernChic', () => {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const state = createPlayState();
    const previewAfter = (nowMs: number, events: Parameters<typeof bridge.update>[0]['events']) => {
      bridge.update({ nowMs, state, events });
      return bridge.getTimerStart(TIMER_PREVIEW);
    };
    expect(previewAfter(0, [{ kind: 'scene-start', atMs: 0 }])).toBeUndefined();
    expect(previewAfter(500, [{ kind: 'load-end', atMs: 500 }])).toBeUndefined();
    expect(previewAfter(1500, [{ kind: 'play-start', atMs: 1500 }])).toBeUndefined();

    const joined = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const started = (['scene-start', 'load-end', 'play-start'] as const).map((kind) => ({ kind, atMs: 100 }));
    joined.update({ nowMs: 2000, state, events: started });
    expect(joined.getTimerStart(TIMER_PLAY)).toBe(100);
    expect(joined.getTimerStart(TIMER_PREVIEW)).toBeUndefined();
  });

  it('lights OPTION_CONSTANT (400) while the frame carries Visual CONSTANT on', () => {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const state = createPlayState();
    bridge.update({ nowMs: 0, state, events: [] });
    expect(bridge.hasOp(BEATORAJA_OP.CONSTANT)).toBe(false);
    bridge.update({ nowMs: 16, state, events: [], visualConstant: true });
    expect(bridge.hasOp(BEATORAJA_OP.CONSTANT)).toBe(true);
    bridge.update({ nowMs: 32, state, events: [], visualConstant: false });
    expect(bridge.hasOp(BEATORAJA_OP.CONSTANT)).toBe(false);
  });

  it('hides the judge[] display while the frame carries LR2 SILENT', () => {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const state = createPlayState();
    bridge.update({ nowMs: 0, state, events: [], judgeTimingAutoAdjust: 'LR2-ON' });
    expect(bridge.hasOp(BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN)).toBe(false);
    bridge.update({ nowMs: 16, state, events: [], judgeTimingAutoAdjust: 'LR2-SILENT' });
    expect(bridge.hasOp(BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN)).toBe(true);
    // A replay's mode can change back mid-play; the display returns with it.
    bridge.update({ nowMs: 32, state, events: [], judgeTimingAutoAdjust: 'OFF' });
    expect(bridge.hasOp(BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN)).toBe(false);
  });
});

describe('BeatorajaPlayBridge — a view that takes over a running play', () => {
  const judge = (atMs: number, rest: Partial<Extract<PlayViewEvent, { kind: 'judge' }>>): PlayViewEvent => ({
    kind: 'judge',
    judge: 'PERFECT',
    side: '1P',
    channel: '11',
    combo: 1,
    ...rest,
    atMs,
  });
  const EVENTS: readonly PlayViewEvent[] = [
    { kind: 'scene-start', atMs: 10 },
    { kind: 'input-start', atMs: 20 },
    { kind: 'load-end', atMs: 30 },
    { kind: 'play-start', atMs: 40 },
    { kind: 'lane', channel: '11', action: 'flash', atMs: 1000 },
    judge(1001, { judge: 'GREAT', deltaMs: -12 }),
    { kind: 'lane', channel: '16', action: 'press', atMs: 1100 },
    judge(1101, { judge: 'GOOD', channel: '16', deltaMs: 40, combo: 2 }),
    { kind: 'lane', channel: '16', action: 'release', atMs: 1150 },
    { kind: 'lane', channel: '13', action: 'press', atMs: 1200 },
    { kind: 'long-note-start', channel: '13', beat: 4, mode: 'ln', atMs: 1200 },
    { kind: 'lane-hold', channel: '13', untilBeat: 8, atMs: 1200 },
    { kind: 'lane', channel: '14', action: 'press', atMs: 1300 },
    { kind: 'hell-charge', channel: '14', beat: 5, state: 'gaining', atMs: 1310 },
    judge(1400, { judge: 'POOR', channel: '15', combo: 0 }),
    { kind: 'poor-bga', shown: true, seconds: 1.4, atMs: 1400 },
    judge(1500, { channel: '15', deltaMs: 3, combo: 1 }),
    { kind: 'full-combo', atMs: 1500 },
    judge(1600, { judge: 'POOR', channel: '12', combo: 1, emptyPoor: true, emptyPoorDeltaMs: 90 }),
    { kind: 'lane', channel: '12', action: 'flash', atMs: 1990 },
  ];
  const engine = engineOf({ currentSeconds: 1.9, currentBeat: 3.8, summary: { total: 9, fullCombo: true } });

  /** What a skin reads at 2000 of a bridge that got `events` as they came, or all at once then. */
  function shown(events: readonly PlayViewEvent[], frames: 'live' | 'taken-over') {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const state = createPlayState({ totalSeconds: 100, view: { covers: [NO_COVER] } });
    if (frames === 'live') {
      for (const event of events) {
        // The engine's verdict comes with the judgment that completes the full combo.
        const summary = { ...engine.summary, fullCombo: event.atMs >= 1500 };
        bridge.update({ nowMs: event.atMs, state, engine: { ...engine, summary }, events: [event] });
      }
    }
    bridge.update({ nowMs: 2000, state, engine, events: frames === 'live' ? [] : events });
    // The best score's timer and the character's follow the frames, not the events: they run from the take-over.
    const ofFrames = new Set([351, 900, 905, 909]);
    return {
      timers: bridge.timerSnapshot().filter(([id]) => !ofFrames.has(id)),
      ops: bridge.activeOpSnapshot(),
      lanes: Array.from({ length: 10 }, (_, lane) => bridge.resolveRefValue(500 + lane)),
      held: ['11', '13', '14', '16'].map((channel) => [
        bridge.isLaneLNHeld(channel),
        bridge.hellChargeState(channel, 5),
      ]),
      inputs: Array.from({ length: 9 }, (_, index) => bridge.isInputHeld(index)),
      combo: bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P),
      deltas: [525, 526, 527].map((ref) => bridge.resolveNumberValue(ref)),
      poor: bridge.isPoorBGAActive(1.7),
    };
  }

  it('shows what a view that was there from the start shows', () => {
    const live = shown(EVENTS, 'live');
    expect(live.timers).toContainEqual([lnHoldTimerId(1, 3), 1200]);
    expect(live.timers).toContainEqual([TIMER_FULLCOMBO_1P, 1500]);
    expect(live.timers).toContainEqual([judgeTimerId(1), 1600]);
    expect(live.poor).toBe(true);
    expect(shown(EVENTS, 'taken-over')).toEqual(live);
  });

  it('shows the same after a seek', () => {
    const sought: PlayViewEvent = { kind: 'seek', seconds: 1, gauge: 20, judgments: [], atMs: 1700 };
    const after: PlayViewEvent[] = [sought, judge(1800, { judge: 'BAD', channel: '14', deltaMs: 70, combo: 0 })];
    // The session drops what the seek made void before it.
    expect(shown([...EVENTS.slice(0, 4), ...after], 'taken-over')).toEqual(shown([...EVENTS, ...after], 'live'));
  });
});

describe('BeatorajaPlayBridge — the play and its options', () => {
  it('lights how the play is played, and whether it may better the record until a seek makes it a practice', () => {
    const { bridge } = createHarness({ playStyle: 'DOUBLE' });
    const lit = () => [50, 51, 60, 61, 62, 350, 10, 11, 12, 13].filter((op) => bridge.hasOp(op));
    expect(lit()).toEqual([50, 61, 62, 350, 10, 12]);
    const state = createPlayState();
    bridge.update({ nowMs: 0, state, events: [], savesScore: false });
    expect(lit()).toEqual([50, 60, 350, 10, 12]);
    // The ranking coming on leaves the others as they are.
    const hostFacts = { ranking: { state: 'loaded' } } as const;
    bridge.update({ nowMs: 8, state, events: [], savesScore: false, hostFacts });
    expect(lit()).toEqual([51, 60, 350, 10, 12]);
    bridge.update({ nowMs: 16, state, events: [], savesScore: true, hostFacts });
    expect(lit()).toEqual([51, 61, 62, 350, 10, 12]);
  });

  it("names the options and the ruleset, and tells the chart's judge rank", () => {
    const chart = parseBMS('#TITLE a\n#RANK 3\n#00111:01');
    const { bridge } = createHarness({
      chart,
      chartFacts: { judgeRank: 3 },
      judgeRuleset: 'beatoraja',
    });
    const playOptions = { ...DEFAULT_PLAY_OPTIONS, gauge: 'HARD' as const };
    bridge.update({ nowMs: 0, state: createPlayState(), events: [], playOptions });
    expect(bridge.resolveTextContent(1011)).toBe('beatoraja');
    expect(bridge.resolveTextContent(61)).toBeTruthy();
    expect(bridge.resolveNumberValue(400)).toBe(3);
  });
});

describe("BeatorajaPlayBridge — bmz-player's ids", () => {
  const chart = parseBMS('#BPM 120\n#TEXT01 one\n#00199:01\n#00203:F0\n#00311:01');
  const scroll = scrollOf(chart);

  it('answers them beside its own, without a value where BMZ has none', () => {
    const { bridge, frame } = createHarness({ chart, scroll, bmz: { facts: { keyMode: 7 }, bpmLeadMs: 2000 } });
    frame({ currentSeconds: 3 });
    expect([1903, 19060, 19061, 160].map((id) => bridge.resolveNumberValue(id))).toEqual([7, 1000, 240, 120]);
    expect([1908, 19064].map((op) => bridge.hasOp(op))).toEqual([true, true]);
    frame({ currentSeconds: 5 });
    expect([bridge.resolveNumberValue(19060), bridge.hasOp(19064)]).toEqual([undefined, false]);
    expect(bridge.getTimerStart(19069)).toBe(-1000);
  });

  it("names the chart's difficulty tables from the host's facts", () => {
    const { bridge, state } = createHarness({ chart, scroll, bmz: { facts: { sessionMode: 2 } } });
    bridge.update({ nowMs: 8, state: state(), events: [], hostFacts: { tableLevels: ['★11'] } });
    expect([bridge.resolveTextContent(20400), bridge.hasOp(20411)]).toEqual(['★11', true]);
    expect(bridge.resolveNumberValue(1970)).toBe(2);
  });

  it("splits the judgments of the keys and the scratch, and tells the 1P plate's direction", () => {
    const { bridge, judge, seek } = createHarness({ chart, scroll });
    expect(bridge.resolveNumberValue(19170)).toBe(0);
    judge({ judge: 'GREAT', combo: 1, channel: '16', deltaMs: 12 });
    judge({ judge: 'PERFECT', combo: 2, channel: '11', deltaMs: -3 });
    expect([19040, 19021].map((op) => bridge.hasOp(op))).toEqual([true, true]);
    expect([19050, 19051].map((id) => bridge.resolveNumberValue(id))).toEqual([-12, 3]);
    judge({ judge: 'GREAT', combo: 3, channel: '11', deltaMs: 9 });
    expect(bridge.resolveNumberValue(19170)).toBe(2);
    seek(0, 20, [], 0);
    expect([19040, 19041].map((op) => bridge.hasOp(op))).toEqual([false, false]);
    expect([19010, 19011].map((id) => bridge.getTimerStart(id))).toEqual([undefined, undefined]);
  });
});

describe('BeatorajaPlayBridge — what the chart holds', () => {
  it('lights the long note op, and counts the notes, of an `#LNOBJ` chart', () => {
    const { bridge } = createHarness({ chart: parseBMS('#BPM 120\n#LNOBJ ZZ\n#00111:01ZZ\n#00112:01') });
    expect([172, 173].filter((op) => bridge.hasOp(op))).toEqual([BEATORAJA_OP.HAS_LN]);
    expect([350, 351, 352, 353].map((id) => bridge.resolveNumberValue(id))).toEqual([1, 1, 0, 0]);
  });

  it("ends a 9 KEY play's notes once, with the last of its nine keys", () => {
    const chart = parseBMS('#BPM 120\n#00111:01\n#00222:01');
    const harness = createHarness({ chartPlayVariant: '9', chart });
    const ends = () => [TIMER_ENDOFNOTE_1P, TIMER_ENDOFNOTE_2P].map((id) => harness.bridge.getTimerStart(id));
    harness.advance(500);
    harness.frame({ currentSeconds: 2, currentBeat: 4 });
    expect(ends()).toEqual([undefined, undefined]);
    harness.advance(500);
    harness.frame({ currentSeconds: 4, currentBeat: 8 });
    expect(ends()).toEqual([1000, undefined]);
  });
});

describe('BeatorajaPlayBridge — split judgments', () => {
  it('times the keys and the scratch of a plate apart, and a seek clears them', () => {
    const harness = createHarness();
    const { bridge } = harness;
    harness.advance(100);
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: -12 });
    harness.advance(100);
    harness.judge({ judge: 'GOOD', combo: 2, channel: '16', deltaMs: 40 });
    // The keys keep their own judgment when the scratch is judged.
    expect([528, 531].map((id) => bridge.resolveNumberValue(id))).toEqual([12, -40]);
    expect([240, 243].map((id) => bridge.getTimerStart(id))).toEqual([100, 200]);
    const lit = () => [1244, 1245, 1246, 1247].filter((op) => bridge.hasOp(op));
    expect(new Set(lit())).toEqual(new Set([BEATORAJA_OP.P1_KEYS_EARLY, BEATORAJA_OP.P1_SCRATCH_LATE]));
    harness.judge({ judge: 'PERFECT', combo: 3, channel: '11', deltaMs: 5 });
    expect(lit()).toEqual([BEATORAJA_OP.P1_SCRATCH_LATE]);
    harness.seek(1, 50, [], 200);
    expect(lit()).toEqual([]);
    expect([240, 243].map((id) => bridge.getTimerStart(id))).toEqual([undefined, undefined]);
  });
});

describe('BeatorajaPlayBridge — built-in timers', () => {
  it('stamps input, READY and PLAY at their own stages, and fadeout at exit', () => {
    // The adapter stamped them as the engine came up (its input bus, then its start); the play session raises one
    // The session raises each stage independently; READY precedes chart time.
    const { bridge, advance, update } = createHarness();
    advance(120);
    update([{ kind: 'load-end', atMs: 120 }]);
    expect(bridge.getTimerStart(TIMER_STARTINPUT)).toBeUndefined();
    expect(bridge.getTimerStart(TIMER_READY)).toBe(120);
    expect(bridge.getTimerStart(TIMER_PLAY)).toBeUndefined();
    update([{ kind: 'input-start', atMs: 150 }]);
    expect(bridge.getTimerStart(TIMER_STARTINPUT)).toBe(150);
    update([{ kind: 'play-start', atMs: 1120 }]);
    expect(bridge.getTimerStart(TIMER_PLAY)).toBe(1120);
    expect(bridge.hasOp(BEATORAJA_OP.NOW_LOADING)).toBe(false);
    expect(bridge.hasOp(BEATORAJA_OP.LOADED)).toBe(true);

    advance(61_300);
    update([{ kind: 'exit-fade-out', atMs: 61_420 }]);
    expect(bridge.getTimerStart(TIMER_FADEOUT)).toBe(61_420);
    // A second fade (the engine's stop after the held outro) does not restart it.
    update([{ kind: 'exit-fade-out', atMs: 62_000 }]);
    expect(bridge.getTimerStart(TIMER_FADEOUT)).toBe(61_420);
  });

  it('runs PLAY for the time played up to the chart second of the engine, through seeks and pauses', () => {
    const { bridge, update, advance, frame } = createHarness();
    frame({ currentSeconds: -1 });
    expect(bridge.getTimerStart(TIMER_PLAY)).toBeUndefined();
    update([{ kind: 'play-start', atMs: 0 }]);
    advance(1000);
    frame({ currentSeconds: 2 });
    expect(1000 - bridge.getTimerStart(TIMER_PLAY)!).toBe(2000);
    advance(1000);
    frame({ currentSeconds: 2.5 });
    expect(2000 - bridge.getTimerStart(TIMER_PLAY)!).toBe(2500);
    // At tempo 0.5 the chart second takes twice as long to reach.
    frame({ currentSeconds: 2.5, tempo: 0.5 });
    expect(2000 - bridge.getTimerStart(TIMER_PLAY)!).toBe(5000);
    // A seek or pause is represented by the engine's chart clock too.
    advance(1000);
    frame({ currentSeconds: 1 });
    expect(3000 - bridge.getTimerStart(TIMER_PLAY)!).toBe(1000);
    advance(1000);
    frame({ currentSeconds: 1 });
    expect(4000 - bridge.getTimerStart(TIMER_PLAY)!).toBe(1000);
  });

  it('counts PLAY and the rhythm from the start of a play that opens before its chart', () => {
    const { bridge, update, advance, frame } = createHarness({
      chart: parseBMS(['#BPM 240', '#00011:01', '#00111:01'].join('\n')),
    });
    const startSeconds = -1;
    update([{ kind: 'play-start', atMs: 0 }]);
    const elapsed = (timer: number, nowMs: number) => nowMs - bridge.getTimerStart(timer)!;
    frame({ startSeconds, currentSeconds: -1, currentBeat: -4 });
    expect([elapsed(TIMER_PLAY, 0), elapsed(TIMER_RHYTHM, 0)]).toEqual([0, 0]);
    advance(500);
    frame({ startSeconds, currentSeconds: -0.5, currentBeat: -2 });
    expect([elapsed(TIMER_PLAY, 500), elapsed(TIMER_RHYTHM, 500)]).toEqual([500, 2000]);
    // The chart's first bar line starts the rhythm again.
    advance(500);
    frame({ startSeconds, currentSeconds: 0, currentBeat: 0 });
    expect([elapsed(TIMER_PLAY, 1000), elapsed(TIMER_RHYTHM, 1000)]).toEqual([1000, 0]);
  });

  it('starts `TIMER_FAILED` (3), not `fadeout`, as a failed play stops', () => {
    const { bridge, advance, update } = createHarness();
    advance(5000);
    update([{ kind: 'exit-close', atMs: 5000 }]);
    expect(bridge.getTimerStart(3)).toBe(5000);
    expect(bridge.getTimerStart(TIMER_FADEOUT)).toBeUndefined();
    // Started once: a later stop moment does not restart it.
    update([{ kind: 'exit-close', atMs: 6000 }]);
    expect(bridge.getTimerStart(3)).toBe(5000);
  });
});

describe('BeatorajaPlayBridge — lane events', () => {
  it('starts the per-lane key-on timer on press-lane (1P channel 13 → key 3 → timer 103)', () => {
    const harness = createHarness();
    harness.advance(500);
    harness.command({ kind: 'press-lane', channel: '13' });
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 3)!)).toBe(500);
  });

  it('starts the key-off timer on release-lane (2P channel 22 → key 2 → timer 132)', () => {
    const harness = createHarness({ chartPlayVariant: '14' });
    harness.advance(800);
    harness.command({ kind: 'release-lane', channel: '22' });
    expect(harness.bridge.getTimerStart(keyOffTimerId(2, 2)!)).toBe(800);
  });

  it('flash-lane stamps KEY_ON (not bomb) — autoplay path that bypasses press-lane', () => {
    // `flash-lane` is the engine's "key was pressed / autoplay consumed a note" signal. It fires regardless of judge
    // severity, so it can't drive the bomb explosion (a positive-feedback cue for clean hits), which a PERFECT / GREAT
    // judgment starts.
    const harness = createHarness();
    harness.advance(1200);
    harness.command({ kind: 'flash-lane', channel: '15' });
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 5)!)).toBe(1200);
    expect(harness.bridge.getTimerStart(bombTimerId(1, 5)!)).toBeUndefined();
  });

  it('ends a flash 60 ms on (key-off on, key-on off), unless a press took the lane meanwhile', () => {
    // AUTO PLAY sends no release: the key beam comes off on its own, at the flash's end, on the next frame past it.
    const harness = createHarness();
    harness.advance(1000);
    harness.command({ kind: 'flash-lane', channel: '15' });
    harness.command({ kind: 'flash-lane', channel: '14' });
    harness.command({ kind: 'press-lane', channel: '14' });
    harness.advance(59);
    harness.update();
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 5)!)).toBe(1000);
    harness.advance(10);
    harness.update();
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 5)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOffTimerId(1, 5)!)).toBe(1060);
    // The pressed lane keeps its key-on timer.
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 4)!)).toBe(1000);
  });

  it('press-lane deactivates the previously-active KEY_OFF timer (lane laser visibility gate)', () => {
    // Beatoraja's `KeyInputProccessor` does `setTimerOn(KEY_ON); setTimerOff(KEY_OFF)` symmetrically: a destination
    // keyed on KEY_OFF must stop drawing once the player presses the key again.
    const harness = createHarness();
    harness.advance(100);
    harness.command({ kind: 'release-lane', channel: '13' });
    expect(harness.bridge.getTimerStart(keyOffTimerId(1, 3)!)).toBe(100);
    harness.advance(50);
    harness.command({ kind: 'press-lane', channel: '13' });
    expect(harness.bridge.getTimerStart(keyOffTimerId(1, 3)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 3)!)).toBe(150);
  });

  it('release-lane deactivates the previously-active KEY_ON timer (laser disappears on release)', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.command({ kind: 'press-lane', channel: '13' });
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 3)!)).toBe(100);
    harness.advance(200);
    harness.command({ kind: 'release-lane', channel: '13' });
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 3)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOffTimerId(1, 3)!)).toBe(300);
  });

  it('starts the LN-hold timer on hold-lane-until-beat', () => {
    const harness = createHarness();
    harness.advance(2000);
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 64 });
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(2000);
  });

  it("runs the LN-hold timer from the head to the tail, and not on the tail's judgment", () => {
    // beatoraja's `switchTimer(timerHold, processing != null)`: ModernChic's `lnbomb` loops while the note is held.
    const harness = createHarness();
    harness.advance(100);
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 64 });
    harness.command({ kind: 'long-note-start', channel: '19', beat: 32, mode: 'ln' });
    harness.advance(2000);
    harness.update();
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(100);
    harness.command({ kind: 'long-note-end', channel: '19', outcome: 'complete' });
    harness.command({ kind: 'release-lane', channel: '19' });
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBeUndefined();
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '19' });
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBeUndefined();
    // The tail's bomb and combo timers start on its judgment, as a tap's do.
    expect(harness.bridge.getTimerStart(bombTimerId(1, 7)!)).toBe(2100);
    expect(harness.bridge.getTimerStart(446)).toBe(2100);
  });

  it.each(['cn', 'hcn'] as const)("keeps the LN-hold timer of a held %s through its head's judgment", (mode) => {
    const harness = createHarness();
    harness.advance(100);
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 64 });
    harness.command({ kind: 'long-note-start', channel: '19', beat: 32, mode });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '19' });
    harness.advance(1000);
    harness.update();
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(100);
  });

  it('keeps the LN-hold timer of a long note that starts right after another on its lane', () => {
    const harness = createHarness();
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 4 });
    harness.command({ kind: 'long-note-start', channel: '19', beat: 0, mode: 'ln' });
    harness.advance(500);
    harness.command({ kind: 'long-note-end', channel: '19', outcome: 'complete' });
    harness.command({ kind: 'release-lane', channel: '19' });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '19' });
    harness.advance(100);
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 12 });
    harness.command({ kind: 'long-note-start', channel: '19', beat: 5, mode: 'ln' });
    harness.advance(1000);
    harness.update();
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(600);
  });

  it('keeps the LN-hold timer through a release the long note outlives', () => {
    // A key let go early and pressed again within the ruleset's release margin: beatoraja still processes the note.
    const harness = createHarness();
    harness.advance(100);
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 64 });
    harness.command({ kind: 'long-note-start', channel: '19', beat: 32, mode: 'ln' });
    harness.advance(500);
    harness.command({ kind: 'release-lane', channel: '19' });
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(100);
    expect(harness.bridge.isLaneLNHeld('19')).toBe(true);
    expect(harness.bridge.getTimerStart(keyOffTimerId(1, 7)!)).toBe(600);
    harness.command({ kind: 'press-lane', channel: '19' });
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(100);
    harness.command({ kind: 'long-note-end', channel: '19', outcome: 'dropped' });
    harness.command({ kind: 'release-lane', channel: '19' });
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBeUndefined();
  });

  it('runs the LN-hold timer of a let-go HCN again while it gains', () => {
    const harness = createHarness();
    const timer = lnHoldTimerId(1, 7)!;
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 64 });
    harness.command({ kind: 'long-note-start', channel: '19', beat: 32, mode: 'hcn' });
    harness.command({ kind: 'hell-charge', channel: '19', beat: 32, state: 'gaining' });
    harness.advance(500);
    harness.command({ kind: 'hell-charge', channel: '19', beat: 32, state: 'draining' });
    expect(harness.bridge.getTimerStart(timer)).toBe(0);
    harness.command({ kind: 'long-note-end', channel: '19', outcome: 'dropped' });
    harness.command({ kind: 'release-lane', channel: '19' });
    expect(harness.bridge.getTimerStart(timer)).toBeUndefined();
    harness.advance(500);
    harness.command({ kind: 'hell-charge', channel: '19', beat: 32, state: 'gaining' });
    expect(harness.bridge.getTimerStart(timer)).toBe(1000);
    harness.advance(500);
    harness.command({ kind: 'hell-charge', channel: '19', beat: 32, state: 'passed' });
    expect(harness.bridge.getTimerStart(timer)).toBeUndefined();
  });

  it('leaves the LN-hold timer of a held long note alone on an empty POOR of its lane', () => {
    // LR2 charges an empty POOR for a press on a lane whose long note is held (two keys on one lane): the hold goes on.
    const harness = createHarness();
    harness.advance(100);
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 64 });
    harness.advance(200);
    harness.judge({ judge: 'POOR', combo: 1, channel: '19', emptyPoor: true });
    harness.advance(1000);
    harness.update();
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(100);
  });

  it('does not start the LN-hold timer for tap-note verdicts (no LN context)', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '19' });
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBeUndefined();
  });

  it('isLaneLNHeld flips on hold-lane-until-beat and clears on release-lane', () => {
    // Drives the modern-mode `lnBodyHeld` / `lnBodyUnheld` sprites.
    const harness = createHarness();
    expect(harness.bridge.isLaneLNHeld('19')).toBe(false);
    harness.advance(1000);
    harness.command({ kind: 'hold-lane-until-beat', channel: '19', beat: 64 });
    expect(harness.bridge.isLaneLNHeld('19')).toBe(true);
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBe(1000);
    expect(harness.bridge.isLaneLNHeld('11')).toBe(false);
    harness.advance(500);
    harness.command({ kind: 'release-lane', channel: '19' });
    expect(harness.bridge.isLaneLNHeld('19')).toBe(false);
    // The timer goes off on release, as upstream `JudgeManager.java:546-547` switches it off once the sustain ends.
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 7)!)).toBeUndefined();
  });

  it('keeps the LN-hold state on hold-lane / release-lane, not the long-note start / end commands', () => {
    const harness = createHarness();
    harness.advance(1000);
    harness.command({ kind: 'hold-lane-until-beat', channel: '11', beat: 64 });
    harness.command({ kind: 'long-note-start', channel: '11', beat: 32, mode: 'cn' });
    expect(harness.bridge.isLaneLNHeld('11')).toBe(true);
    harness.command({ kind: 'long-note-end', channel: '11', outcome: 'dropped' });
    expect(harness.bridge.isLaneLNHeld('11')).toBe(true);
    expect(harness.bridge.getTimerStart(lnHoldTimerId(1, 1)!)).toBe(1000);
    harness.command({ kind: 'long-note-start', channel: '12', beat: 32, mode: 'ln' });
    expect(harness.bridge.isLaneLNHeld('12')).toBe(false);
  });

  it('routes scratch (16 / 26) onto lane 0 → timer 100 (1P) / 110 (2P)', () => {
    const harness = createHarness();
    harness.advance(50);
    harness.command({ kind: 'press-lane', channel: '16' });
    expect(harness.bridge.getTimerStart(100)).toBe(50);
    harness.advance(50);
    harness.command({ kind: 'press-lane', channel: '26' });
    expect(harness.bridge.getTimerStart(110)).toBe(100);
  });

  it('5K variant rejects channels 18/19 — no phantom KEY_ON timers stamped', () => {
    const harness = createHarness({ chartPlayVariant: '5' });
    harness.advance(50);
    harness.command({ kind: 'press-lane', channel: '18' });
    harness.command({ kind: 'press-lane', channel: '19' });
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 6)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 7)!)).toBeUndefined();
    harness.command({ kind: 'press-lane', channel: '15' });
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 5)!)).toBe(50);
  });

  it('10K variant rejects channels 18/19/28/29 on both sides', () => {
    const harness = createHarness({ chartPlayVariant: '10' });
    harness.advance(75);
    for (const channel of ['18', '19', '28', '29']) {
      harness.command({ kind: 'press-lane', channel });
    }
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 6)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 7)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(2, 6)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(2, 7)!)).toBeUndefined();
  });

  it('9K (POPN) variant routes channels 16..19 to lanes 6..9 (timers 106..109)', () => {
    const harness = createHarness({ chartPlayVariant: '9' });
    harness.advance(100);
    for (const channel of ['16', '17', '18', '19']) {
      harness.command({ kind: 'press-lane', channel });
    }
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 6)!)).toBe(100);
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 7)!)).toBe(100);
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 8)!)).toBe(100);
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 9)!)).toBe(100);
    // POPN_9K has no scratch lane.
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 0)!)).toBeUndefined();
  });

  it('9K (PMS-STD) collapses channels 22..25 onto the 1P-side timer bank (lanes 6..9)', () => {
    const harness = createHarness({ chartPlayVariant: '9' });
    harness.advance(100);
    for (const channel of ['22', '23', '24', '25']) {
      harness.command({ kind: 'press-lane', channel });
    }
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 6)!)).toBe(100);
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 7)!)).toBe(100);
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 8)!)).toBe(100);
    expect(harness.bridge.getTimerStart(keyOnTimerId(1, 9)!)).toBe(100);
    expect(harness.bridge.getTimerStart(keyOnTimerId(2, 6)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(2, 7)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(2, 8)!)).toBeUndefined();
    expect(harness.bridge.getTimerStart(keyOnTimerId(2, 9)!)).toBeUndefined();
  });

  it("shows a break on POPN 9 KEY's third plate as its own, and none of it on the first plate", () => {
    const harness = createHarness({ chartPlayVariant: '9' });
    harness.judge({ judge: 'BAD', combo: 0, channel: '11' });
    harness.judge({ judge: 'POOR', combo: 0, channel: '25', emptyPoor: true, emptyPoorDeltaMs: -300 });
    const { P1_JUDGE_BAD, P1_JUDGE_MISS, P3_JUDGE_BAD, P3_JUDGE_POOR, P3_JUDGE_MISS } = BEATORAJA_OP;
    const lit = () =>
      [P1_JUDGE_BAD, P1_JUDGE_MISS, P3_JUDGE_BAD, P3_JUDGE_POOR, P3_JUDGE_MISS].filter((op) =>
        harness.bridge.hasOp(op),
      );
    expect(lit()).toEqual([P1_JUDGE_BAD, P3_JUDGE_MISS]);
    harness.judge({ judge: 'POOR', combo: 0, channel: '25', deltaMs: 200 });
    expect(lit()).toEqual([P1_JUDGE_BAD, P3_JUDGE_POOR]);
    harness.judge({ judge: 'BAD', combo: 0, channel: '25', deltaMs: 100 });
    expect(lit()).toEqual([P1_JUDGE_BAD, P3_JUDGE_BAD]);
  });

  it('9K judgments dispatch per judge plate (PMS-STD lane groups → plate 1/2/3)', () => {
    // Upstream `JudgeManager.notifyJudge`: `judgeindex = lane / (lanes / plates)`; POPN-9's lane bombs stay on 1P.
    const harness = createHarness({ chartPlayVariant: '9' });
    harness.advance(100);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11' });
    harness.judge({ judge: 'PERFECT', combo: 4, channel: '14' });
    harness.judge({ judge: 'PERFECT', combo: 6, channel: '22' });
    harness.judge({ judge: 'PERFECT', combo: 7, channel: '23' });
    harness.judge({ judge: 'PERFECT', combo: 9, channel: '25' });
    expect(harness.bridge.getTimerStart(judgeTimerId(1))).toBe(100);
    expect(harness.bridge.getTimerStart(judgeTimerId(2))).toBe(100);
    expect(harness.bridge.getTimerStart(judgeTimerId(3))).toBe(100);
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(100);
    expect(harness.bridge.getTimerStart(comboTimerId(2))).toBe(100);
    expect(harness.bridge.getTimerStart(comboTimerId(3))).toBe(100);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(true);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P2_JUDGE_PERFECT)).toBe(true);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P3_JUDGE_PERFECT)).toBe(true);
    expect(harness.bridge.getTimerStart(56)).toBe(100);
    expect(harness.bridge.getTimerStart(59)).toBe(100);
    expect(harness.bridge.getTimerStart(66)).toBeUndefined();
    expect(harness.bridge.getTimerStart(69)).toBeUndefined();
  });
});

describe('BeatorajaPlayBridge — seek', () => {
  it("stops the judgments' and the lanes' timers and ops, keeps the scene's, and lets the once-per-play ones start again", () => {
    const harness = createHarness();
    harness.update([
      { kind: 'load-end', atMs: 0 },
      { kind: 'play-start', atMs: 1000 },
    ]);
    harness.advance(100);
    harness.command({ kind: 'press-lane', channel: '13' });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '13' });
    harness.command({ kind: 'hold-lane-until-beat', channel: '14', beat: 8 });
    expect(harness.bridge.getTimerStart(judgeTimerId(1))).toBe(100);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(true);
    expect(harness.bridge.isLaneLNHeld('14')).toBe(true);
    harness.advance(100);
    harness.update([{ kind: 'seek', seconds: 2, gauge: 50, judgments: [], atMs: 200 }]);
    for (const timer of [
      judgeTimerId(1),
      comboTimerId(1),
      bombTimerId(1, 3)!,
      keyOnTimerId(1, 3)!,
      lnHoldTimerId(1, 4)!,
    ]) {
      expect(harness.bridge.getTimerStart(timer)).toBeUndefined();
    }
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(false);
    expect(harness.bridge.isLaneLNHeld('14')).toBe(false);
    for (const timer of [TIMER_SCENE_START, TIMER_READY, TIMER_PLAY]) {
      expect(harness.bridge.getTimerStart(timer)).toBeDefined();
    }
  });
});

describe('BeatorajaPlayBridge — judgments', () => {
  it('stamps the side-relative judge timer + adds the prop.lua judge op (PERFECT 1P → 241)', () => {
    const harness = createHarness();
    harness.advance(1500);
    harness.judge({ judge: 'PERFECT', combo: 12, channel: '13' });
    expect(harness.bridge.getTimerStart(judgeTimerId(1))).toBe(1500);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(true);
  });

  it('clears the previous side-1 judge op when a new one comes in', () => {
    const harness = createHarness();
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11' });
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(true);
    harness.judge({ judge: 'GREAT', combo: 2, channel: '11' });
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(false);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_GREAT)).toBe(true);
  });

  it('keeps the side-2 judge op independent of the side-1 op', () => {
    const harness = createHarness({ chartPlayVariant: '14' });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '13' });
    harness.judge({ judge: 'BAD', combo: 1, channel: '23' });
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(true);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P2_JUDGE_BAD)).toBe(true);
  });

  it('restarts the side-relative combo timer (446 / 447) on every PERFECT / GREAT / GOOD verdict', () => {
    const harness = createHarness({ chartPlayVariant: '14' });
    harness.advance(100);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '13' });
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(100);
    expect(harness.bridge.getTimerStart(comboTimerId(2))).toBeUndefined();
    harness.advance(150);
    harness.judge({ judge: 'GREAT', combo: 2, channel: '23' });
    expect(harness.bridge.getTimerStart(comboTimerId(2))).toBe(250);
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(100);
    harness.advance(100);
    harness.judge({ judge: 'GOOD', combo: 3, channel: '13' });
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(350);
  });

  it('fires the lane bomb timer on PERFECT and GREAT (clean hit verdicts)', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '14' });
    expect(harness.bridge.getTimerStart(bombTimerId(1, 4)!)).toBe(100);
    harness.advance(100);
    harness.judge({ judge: 'GREAT', combo: 2, channel: '15' });
    expect(harness.bridge.getTimerStart(bombTimerId(1, 5)!)).toBe(200);
  });

  it('does NOT fire the bomb timer on GOOD / BAD / POOR (skin only flashes bomb on clean hits)', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.judge({ judge: 'GOOD', combo: 1, channel: '11' });
    expect(harness.bridge.getTimerStart(bombTimerId(1, 1)!)).toBeUndefined();
    harness.advance(100);
    harness.judge({ judge: 'BAD', combo: 0, channel: '12' });
    expect(harness.bridge.getTimerStart(bombTimerId(1, 2)!)).toBeUndefined();
    harness.advance(100);
    harness.judge({ judge: 'POOR', combo: 0, channel: '13' });
    expect(harness.bridge.getTimerStart(bombTimerId(1, 3)!)).toBeUndefined();
  });

  it('restarts the combo timer on every judgment, a combo break included, as `updateMicro` does', () => {
    const harness = createHarness();
    harness.advance(50);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11' });
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(50);
    harness.advance(100);
    harness.judge({ judge: 'BAD', combo: 0, channel: '11' });
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(150);
    harness.advance(50);
    harness.judge({ judge: 'POOR', combo: 0, channel: '11' });
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(200);
    harness.advance(100);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11' });
    expect(harness.bridge.getTimerStart(comboTimerId(1))).toBe(300);
  });

  it('latches the per-side judge combo into the synthetic JUDGE_COMBO_1P / 2P refs (upstream `getNowCombo`)', () => {
    // `JudgeManager.notifyJudge` records the live combo of each judgment for its plate's popup.
    const harness = createHarness();
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11' });
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P)).toBe(1);
    harness.judge({ judge: 'GREAT', combo: 2, channel: '11' });
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P)).toBe(2);
    // A combo break reads 0, not the max combo.
    harness.judge({ judge: 'BAD', combo: 0, channel: '11' });
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P)).toBe(0);
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_2P)).toBe(0);
    harness.judge({ judge: 'PERFECT', combo: 5, channel: '21' });
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_2P)).toBe(5);
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P)).toBe(0);
  });

  it('shows every judgment on the one plate of a skin that has no other', () => {
    for (const [chartPlayVariant, channel] of [
      ['9', '25'],
      ['14', '21'],
    ] as const) {
      const harness = createHarness({ chartPlayVariant, judgePlates: 1 });
      harness.judge({ judge: 'PERFECT', combo: 7, channel: '11' });
      harness.judge({ judge: 'GREAT', combo: 8, channel });
      expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P)).toBe(8);
      expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_GREAT)).toBe(true);
      expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(false);
    }
  });

  it('latches per-plate combo for POPN-9 (`_1P` / `_2P` / `_3P` synthetic refs)', () => {
    const harness = createHarness({ chartPlayVariant: '9' });
    harness.judge({ judge: 'PERFECT', combo: 7, channel: '11' });
    harness.judge({ judge: 'PERFECT', combo: 8, channel: '14' });
    harness.judge({ judge: 'PERFECT', combo: 9, channel: '25' });
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P)).toBe(7);
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_2P)).toBe(8);
    expect(harness.bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_3P)).toBe(9);
  });

  it.each([
    ['17', '7'],
    ['26', '14'],
  ] as const)("lights a pedal chart's lanes where the skin draws them (pedal %s)", (channel, chartPlayVariant) => {
    const lit = (skinType: number, judgePlates: number, played: string) => {
      const harness = createHarness({ chartPlayVariant, footPedal: { channel, skinType, judgePlates } });
      harness.judge({ judge: 'PERFECT', combo: 6, channel: played });
      return {
        bombs: [1, 2].flatMap((side) =>
          [0, 1, 7, 8, 9].flatMap((lane) =>
            harness.bridge.getTimerStart(bombTimerId(side as 1 | 2, lane)!) !== undefined ? [`${side}P ${lane}`] : [],
          ),
        ),
        plates: [SYNTHETIC_NUM_JUDGE_COMBO_1P, SYNTHETIC_NUM_JUDGE_COMBO_2P, SYNTHETIC_NUM_JUDGE_COMBO_3P].map((ref) =>
          harness.bridge.resolveNumberValue(ref),
        ),
      };
    };
    // A FOOTPEDAL skin, with one judge plate and with the three of 9 KEY.
    expect(lit(19, 1, channel)).toEqual({ bombs: ['1P 8'], plates: [6, 0, 0] });
    expect(lit(19, 1, '16')).toEqual({ bombs: ['1P 9'], plates: [6, 0, 0] });
    expect(lit(4, 3, channel)).toEqual({ bombs: ['1P 8'], plates: [0, 0, 6] });
    expect(lit(4, 3, '11')).toEqual({ bombs: ['1P 1'], plates: [6, 0, 0] });
    // A 14KEYS skin: the pedal is the 2P scratch, judged on the player's own plate.
    expect(lit(2, 2, channel)).toEqual({ bombs: ['2P 0'], plates: [6, 0, 0] });
    expect(lit(2, 2, '16')).toEqual({ bombs: ['1P 0'], plates: [6, 0, 0] });
  });

  it("gives a pedal chart the lane judgment values of the skin's lanes", () => {
    const play = (skinType: number) =>
      createHarness({ chartPlayVariant: '7', footPedal: { channel: '17', skinType, judgePlates: 1 } });
    // A 14KEYS skin: the pedal is the 2P scratch (510).
    const double = play(2);
    expect(double.bridge.resolveRefValue(510)).toBe(0);
    double.judge({ judge: 'PERFECT', combo: 1, channel: '17' });
    expect(double.bridge.resolveRefValue(510)).toBe(1);
    // A 9KEYS skin has no 2P side: the pedal is its lane 8.
    const nine = play(4);
    expect(nine.bridge.resolveRefValue(510)).toBe(-1);
    nine.judge({ judge: 'PERFECT', combo: 1, channel: '17' });
    expect(nine.bridge.resolveRefValue(508)).toBe(1);
  });

  it('keeps each plate its own combo when two judgments land in one frame', () => {
    // The judge event carries its own combo, so a DP chord judged in one frame shows each side's.
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '14', baseOps: new Set() });
    bridge.update({
      nowMs: 10,
      state: createPlayState(),
      events: [
        { kind: 'judge', judge: 'PERFECT', side: '1P', channel: '11', combo: 3, atMs: 10 },
        { kind: 'judge', judge: 'PERFECT', side: '2P', channel: '21', combo: 4, atMs: 10 },
      ],
    });
    expect(bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_1P)).toBe(3);
    expect(bridge.resolveNumberValue(SYNTHETIC_NUM_JUDGE_COMBO_2P)).toBe(4);
  });

  it.each([
    ['PERFECT', 1, 1],
    ['GREAT', 2, 3],
    ['GOOD', 4, 5],
    ['BAD', 6, 7],
  ])('gives the lane of a FAST and a SLOW %s its value on refs 500-519', (judge, fast, slow) => {
    // The key beam and bomb imagesets read them (`ref = 500 + lane`).
    const harness = createHarness({ chartPlayVariant: '14' });
    expect(harness.bridge.resolveRefValue(503)).toBe(0);
    harness.judge({ judge, combo: 1, channel: '13', deltaMs: -8 });
    harness.judge({ judge, combo: 1, channel: '26', deltaMs: 8 });
    expect(harness.bridge.resolveRefValue(503)).toBe(fast);
    expect(harness.bridge.resolveRefValue(510)).toBe(slow);
    // AUTO PLAY judges without a timing.
    harness.judge({ judge, combo: 1, channel: '13' });
    expect(harness.bridge.resolveRefValue(503)).toBe(slow);
  });

  it('keeps the value of a lane however long, and through a missed POOR', () => {
    const harness = createHarness();
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '14' });
    harness.advance(10_000);
    harness.update();
    expect(harness.bridge.resolveRefValue(504)).toBe(1);
    harness.judge({ judge: 'POOR', combo: 0, channel: '14', deltaMs: 200 });
    expect(harness.bridge.resolveRefValue(504)).toBe(1);
  });

  it('puts a lane back to 0 on a press that judges nothing, and to the judgment of one that does', () => {
    const harness = createHarness();
    harness.command({ kind: 'flash-lane', channel: '13' });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '13' });
    harness.judge({ judge: 'PERFECT', combo: 2, channel: '14' });
    expect(harness.bridge.resolveRefValue(503)).toBe(1);
    harness.command({ kind: 'release-lane', channel: '13' });
    expect(harness.bridge.resolveRefValue(503)).toBe(1);
    harness.command({ kind: 'press-lane', channel: '13' });
    harness.command({ kind: 'flash-lane', channel: '13' });
    expect(harness.bridge.resolveRefValue(503)).toBe(0);
    expect(harness.bridge.resolveRefValue(504)).toBe(1);
  });

  it("shows an empty POOR on the plate of the lane pressed, and gives the lane beatoraja's value of a MISS", () => {
    const harness = createHarness({ chartPlayVariant: '14' });
    harness.advance(100);
    harness.judge({ judge: 'GREAT', combo: 4, channel: '13' });
    harness.advance(50);
    harness.judge({ judge: 'POOR', combo: 4, channel: '23', emptyPoor: true, emptyPoorDeltaMs: -300 });
    expect(harness.bridge.hasOp(BEATORAJA_OP.P2_JUDGE_MISS)).toBe(true);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P2_JUDGE_POOR)).toBe(false);
    expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_GREAT)).toBe(true);
    expect(harness.bridge.getTimerStart(judgeTimerId(2))).toBe(150);
    expect(harness.bridge.getTimerStart(judgeTimerId(1))).toBe(100);
    expect(harness.bridge.resolveRefValue(513)).toBe(10);
    expect(harness.bridge.resolveRefValue(503)).toBe(3);
    harness.judge({ judge: 'POOR', combo: 4, channel: '13', emptyPoor: true, emptyPoorDeltaMs: 140 });
    expect(harness.bridge.resolveRefValue(503)).toBe(11);
  });

  it('holds 8 on a lane from the head of an LN to the judgment of its tail', () => {
    const harness = createHarness();
    harness.command({ kind: 'flash-lane', channel: '13' });
    harness.command({ kind: 'long-note-start', channel: '13', beat: 8, mode: 'ln' });
    expect(harness.bridge.resolveRefValue(503)).toBe(8);
    // A key let go within the release margin and pressed again is still the long note's.
    harness.command({ kind: 'release-lane', channel: '13' });
    harness.command({ kind: 'flash-lane', channel: '13' });
    expect(harness.bridge.resolveRefValue(503)).toBe(8);
    harness.command({ kind: 'long-note-end', channel: '13', outcome: 'complete' });
    expect(harness.bridge.resolveRefValue(503)).toBe(8);
    harness.judge({ judge: 'GREAT', combo: 1, channel: '13', deltaMs: -20 });
    expect(harness.bridge.resolveRefValue(503)).toBe(2);
    harness.command({ kind: 'flash-lane', channel: '13' });
    expect(harness.bridge.resolveRefValue(503)).toBe(0);
  });

  it.each(['cn', 'hcn'] as const)("keeps the head's judgment on a lane while a %s is held", (mode) => {
    const harness = createHarness();
    harness.command({ kind: 'flash-lane', channel: '13' });
    harness.command({ kind: 'long-note-start', channel: '13', beat: 8, mode });
    expect(harness.bridge.resolveRefValue(503)).toBe(0);
    harness.judge({ judge: 'GOOD', combo: 1, channel: '13', deltaMs: 60 });
    harness.command({ kind: 'flash-lane', channel: '13' });
    expect(harness.bridge.resolveRefValue(503)).toBe(5);
  });

  it('starts the lanes at 0 again after a seek, and at 8 the LNs held across it', () => {
    const harness = createHarness();
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '13' });
    harness.command({ kind: 'long-note-start', channel: '14', beat: 8, mode: 'ln' });
    harness.update([
      { kind: 'seek', seconds: 2, gauge: 50, judgments: [], atMs: 200 },
      { kind: 'long-note-start', channel: '15', beat: 8, mode: 'ln', atMs: 200 },
    ]);
    expect([503, 504, 505].map((ref) => harness.bridge.resolveRefValue(ref))).toEqual([0, 0, 8]);
    // The long note dropped by the seek no longer holds its lane.
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '14' });
    expect(harness.bridge.resolveRefValue(504)).toBe(1);
    harness.command({ kind: 'flash-lane', channel: '14' });
    expect(harness.bridge.resolveRefValue(504)).toBe(0);
  });

  it('follows a play of the engine: an empty POOR, a hit, a press near no note and a held LN', async () => {
    vi.useFakeTimers();
    try {
      // 120 BPM: a note on key 1 at 1.0 s and an LN on key 2 from 2.0 s to 3.0 s.
      const chart = parseBMS('#PLAYER 1\n#BPM 120\n#TOTAL 300\n#LNTYPE 1\n#WAV01 a.wav\n#00011:0001\n#00152:0101');
      const harness = createHarness();
      let drain = (): void => {};
      const run = manualPlay(chart, {
        judgeRuleset: 'beatoraja',
        leadInMs: 0,
        audio: false,
        writeOutput: () => {},
        createInputRuntime: ({ inputSignals, inputTokenToChannels }) => {
          const tokenOf = (lane: string): string =>
            [...inputTokenToChannels].find(([, channels]) => channels.includes(lane))![0];
          const key = (atMs: number, lane: string, holdMs: number): void => {
            const token = tokenOf(lane);
            setTimeout(() => {
              inputSignals.pushCommand({ kind: 'lane-input', tokens: [token] });
              inputSignals.pushCommand({
                kind: 'kitty-state',
                pressTokens: [token],
                repeatTokens: [],
                releaseTokens: [],
              });
            }, atMs);
            setTimeout(
              () =>
                inputSignals.pushCommand({
                  kind: 'kitty-state',
                  pressTokens: [],
                  repeatTokens: [],
                  releaseTokens: [token],
                }),
              atMs + holdMs,
            );
          };
          return {
            reportsKeyReleases: true,
            start: () => {
              for (const atMs of [600, 1000, 1130, 1700]) key(atMs, '11', 50);
              key(2000, '12', 1000);
            },
            stop: () => {},
          };
        },
        createUIRuntime: async ({ uiSignals, stateSignals }) => {
          drain = () =>
            void drainWebUISignals(
              uiSignals,
              {
                onCommand: (command) => harness.command(command),
                onJudgeCombo: ({ judge, combo, channel, deltaMs, poor, emptyPoorDeltaMs }) =>
                  harness.judge({
                    judge,
                    combo,
                    ...(channel !== undefined ? { channel } : {}),
                    ...(deltaMs !== undefined ? { deltaMs } : {}),
                    ...(poor === 'empty' ? { emptyPoor: true } : {}),
                    ...(emptyPoorDeltaMs !== undefined ? { emptyPoorDeltaMs } : {}),
                  }),
              },
              { stateSignals },
            );
          return {
            tuiEnabled: true,
            start: () => {},
            stop: () => {},
            dispose: () => {},
            triggerPoor: () => {},
            clearPoor: () => {},
          };
        },
      });
      const seen: string[] = [];
      const timings: string[] = [];
      for (let ms = 0; ms < 4000; ms += 10) {
        await vi.advanceTimersByTimeAsync(10);
        drain();
        const values = `${harness.bridge.resolveRefValue(501)} ${harness.bridge.resolveRefValue(502)}`;
        if (values !== seen.at(-1)) seen.push(values);
        const { activeOps } = harness.update();
        const timing = activeOps.has(1242) ? 'FAST' : activeOps.has(1243) ? 'SLOW' : '-';
        const shown = `${timing} ${harness.bridge.resolveNumberValue(525)}`;
        if (shown !== timings.at(-1)) timings.push(shown);
      }
      // Key 1: 400 ms early, on time, 130 ms late, near nothing. Key 2: held, then its tail.
      expect(seen).toEqual(['0 0', '10 0', '1 0', '11 0', '0 0', '0 8', '0 1']);
      // The plate keeps the last judgment's timing through the press near nothing, until the LN's.
      expect(timings).toEqual(['- 0', 'FAST 400', '- 0', 'SLOW -130', '- 0']);
      await vi.advanceTimersByTimeAsync(10_000);
      await run;
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads -1 on a lane the play variant lacks', () => {
    const { bridge } = createHarness({ chartPlayVariant: '5' });
    expect([500, 505, 506].map((ref) => bridge.resolveRefValue(ref))).toEqual([0, 0, 0]);
    expect([507, 510, 515].map((ref) => bridge.resolveRefValue(ref))).toEqual([-1, -1, -1]);
  });

  it('per-lane keybeam ref is independent across lanes (one PERFECT does not light the others)', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '13' });
    expect(harness.bridge.resolveRefValue(503)).toBe(1);
    expect(harness.bridge.resolveRefValue(504)).toBe(0);
    expect(harness.bridge.resolveRefValue(505)).toBe(0);
  });
});

describe('BeatorajaPlayBridge — render context', () => {
  it('returns the same context and activeOps Set instance on every frame (no per-frame allocation)', () => {
    const harness = createHarness({ baseOps: new Set([920]) });
    const a = harness.update();
    const b = harness.update();
    expect(a).toBe(b);
    expect(a.activeOps).toBe(b.activeOps);
  });

  it("threads the frame's play clock into the context", () => {
    const harness = createHarness();
    harness.advance(750);
    expect(harness.update().nowMs).toBe(750);
  });

  it('resolves timer starts through the same map the lane events wrote to', () => {
    const harness = createHarness();
    harness.advance(400);
    harness.command({ kind: 'press-lane', channel: '14' });
    const ctx = harness.update();
    expect(ctx.getTimerStart(keyOnTimerId(1, 4)!)).toBe(400);
    expect(ctx.getTimerStart(99999)).toBeUndefined();
  });

  it('exposes resolveOffset — undefined for unset offsets, value for set ones', () => {
    const harness = createHarness();
    const ctx = harness.update();
    // OFFSET_LIFT (id 3) defaults to undefined — no shift.
    expect(ctx.resolveOffset?.(3)).toBeUndefined();
    harness.bridge.setOffset(3, { y: -120 });
    const updated = harness.update().resolveOffset?.(3);
    expect(updated?.y).toBe(-120);
    // Default fields stay zero, alpha included (an additive delta, 0 = no change).
    expect(updated?.x).toBe(0);
    expect(updated?.a).toBe(0);
  });

  it('merges partial setOffset values with the previously set ones', () => {
    const { bridge } = createHarness();
    bridge.setOffset(40, { x: 10, y: 20 });
    bridge.setOffset(40, { y: 50 });
    const lanecover = bridge.resolveOffset(40);
    expect(lanecover?.x).toBe(10);
    expect(lanecover?.y).toBe(50);
  });

  it("hands the skin's Lua sound calls to the skin sounds", () => {
    const calls: string[] = [];
    const harness = createHarness({
      skinSounds: {
        play: (path) => (calls.push(`play ${path}`), true),
        loop: (path) => (calls.push(`loop ${path}`), true),
        stop: (path) => (calls.push(`stop ${path}`), true),
      },
    });
    const ctx = harness.update();
    ctx.audioPlay?.('a.wav', 1);
    ctx.audioLoop?.('b.wav', 0.5);
    ctx.audioStop?.('b.wav');
    expect(calls).toEqual(['play a.wav', 'loop b.wav', 'stop b.wav']);
    expect(createHarness().update().audioPlay).toBeUndefined();
  });
});

describe('BeatorajaPlayBridge — lane cover (the play state’s 1P cover)', () => {
  it('drives `slider[].type = 4` and `BEATORAJA_NUM.LANECOVER1` from the same SUDDEN+ height', () => {
    const harness = createHarness();
    expect(harness.bridge.resolveSliderValue(4)).toBe(0);
    expect(harness.bridge.resolveNumberValue(14)).toBe(0);
    harness.play(setCover({ sudden: 0.6, suddenOn: true }));
    expect(harness.bridge.resolveSliderValue(4)).toBeCloseTo(0.6, 6);
    expect(harness.bridge.resolveNumberValue(14)).toBe(600);
    // 2P reads the same cover in single-side play (`type = 5` == `type = 4`).
    expect(harness.bridge.resolveSliderValue(5)).toBeCloseTo(0.6, 6);
  });

  it('clamps cover moves to [0, 1]', () => {
    // The play state moves the cover (`reduceLaneCovers`), clamped to the lane.
    const harness = createHarness();
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: 2 });
    expect(harness.bridge.resolveSliderValue(4)).toBe(1);
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: -1.5 });
    expect(harness.bridge.resolveSliderValue(4)).toBe(0);
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: 0.3 });
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: 0.5 });
    expect(harness.bridge.resolveSliderValue(4)).toBeCloseTo(0.8, 6);
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: 0.5 });
    expect(harness.bridge.resolveSliderValue(4)).toBe(1);
  });

  it('holds the lane cover and LIFT numbers (14, 314) at the setting while the drawn ones slide off and on', () => {
    // `LaneRenderer.getLanecover()` and `getLiftRegion()` are the stored heights, whether or not they are shown.
    const harness = createHarness({ coverTransitionMs: 100 });
    harness.play(setCover({ sudden: 0.3, suddenOn: true, lift: 0.1, liftOn: true }));
    harness.advance(100);
    harness.update();
    const read = () => [14, 314].map((id) => harness.bridge.resolveNumberValue(id));
    expect(read()).toEqual([300, 100]);
    for (const direction of ['off', 'on']) {
      harness.play({ type: 'cover-toggle', part: 'sudden' });
      harness.play({ type: 'cover-toggle', part: 'lift' });
      for (let elapsed = 0; elapsed <= 100; elapsed += 25) {
        expect(read(), `${elapsed} ms after switching ${direction}`).toEqual([300, 100]);
        harness.advance(25);
        harness.update();
      }
    }
  });

  it('ignores non-finite moves', () => {
    const harness = createHarness();
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: 0.4 });
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: Number.NaN });
    expect(harness.bridge.resolveSliderValue(4)).toBeCloseTo(0.4, 6);
    harness.play({ type: 'cover-adjust', part: 'sudden', delta: Number.POSITIVE_INFINITY });
    expect(harness.bridge.resolveSliderValue(4)).toBeCloseTo(0.4, 6);
  });
});

describe('BeatorajaPlayBridge — timing samples', () => {
  it('reads signed deltaMs samples off the play state (oldest-first)', () => {
    const harness = createHarness();
    expect(harness.bridge.resolveTimingSamples()).toEqual([]);
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11', deltaMs: -8 });
    harness.judge({ judge: 'GREAT', combo: 2, channel: '11', deltaMs: 22 });
    harness.judge({ judge: 'BAD', combo: 0, channel: '12', deltaMs: -110 });
    expect(harness.bridge.resolveTimingSamples()).toEqual([
      { deltaMs: -8, kind: 'PERFECT' },
      { deltaMs: 22, kind: 'GREAT' },
      { deltaMs: -110, kind: 'BAD' },
    ]);
  });

  it('skips publishes without a deltaMs (READY / AUTO PLAY / mine BAD)', () => {
    const harness = createHarness();
    harness.judge({ judge: 'READY', combo: 0 });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11' });
    harness.judge({ judge: 'PERFECT', combo: 2, channel: '12', deltaMs: -3 });
    expect(harness.bridge.resolveTimingSamples()).toEqual([{ deltaMs: -3, kind: 'PERFECT' }]);
  });

  it('leaves out the notes nobody pressed, which push no press out of the latest 100 either', () => {
    const harness = createHarness();
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: 20 });
    for (let i = 0; i < 100; i += 1) harness.judge({ judge: 'POOR', combo: 0, channel: '11', deltaMs: 220 });
    harness.judge({ judge: 'BAD', combo: 0, channel: '11', deltaMs: -180 });
    expect(harness.bridge.resolveTimingSamples()).toEqual([
      { deltaMs: 20, kind: 'GREAT' },
      { deltaMs: -180, kind: 'BAD' },
    ]);
    // The same list after another of them, as no press was added.
    const samples = harness.bridge.resolveTimingSamples();
    harness.judge({ judge: 'POOR', combo: 0, channel: '11', deltaMs: 220 });
    expect(harness.bridge.resolveTimingSamples()).toBe(samples);
  });

  it('keeps the latest 100 (`recentJudges`), dropping the oldest past that', () => {
    const harness = createHarness();
    for (let i = 0; i < 110; i += 1) {
      harness.judge({ judge: 'PERFECT', combo: i + 1, channel: '11', deltaMs: i });
    }
    const samples = harness.bridge.resolveTimingSamples();
    expect(samples).toHaveLength(100);
    expect(samples[0]?.deltaMs).toBe(10);
    expect(samples[samples.length - 1]?.deltaMs).toBe(109);
    // The same list until a new judgment comes.
    expect(harness.bridge.resolveTimingSamples()).toBe(samples);
  });
});

describe('BeatorajaPlayBridge — FAST / SLOW gate ops (1242 / 1243)', () => {
  it('publishes P1_JUDGE_EARLY on a negative deltaMs and clears it on the next late hit', () => {
    const harness = createHarness();
    expect(harness.update().activeOps.has(1242)).toBe(false);
    expect(harness.update().activeOps.has(1243)).toBe(false);
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: -28 });
    expect(harness.update().activeOps.has(1242)).toBe(true);
    expect(harness.update().activeOps.has(1243)).toBe(false);
    harness.judge({ judge: 'GREAT', combo: 2, channel: '11', deltaMs: 22 });
    expect(harness.update().activeOps.has(1242)).toBe(false);
    expect(harness.update().activeOps.has(1243)).toBe(true);
  });

  it('clears both EARLY and LATE on a PERFECT, early, late, on time or by AUTO PLAY, and shows its offset', () => {
    for (const [deltaMs, number] of [
      [-8, 8],
      [8, -8],
      [0, 0],
      [undefined, 0],
    ] as const) {
      const harness = createHarness();
      harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: 22 });
      expect(timingOf(harness)).toEqual([false, true, -22]);
      harness.judge({ judge: 'PERFECT', combo: 2, channel: '11', ...(deltaMs !== undefined ? { deltaMs } : {}) });
      expect(timingOf(harness)).toEqual([false, false, number]);
    }
  });

  it('preserves the prior gate when a publish other than a PERFECT has no deltaMs (READY / mine BAD)', () => {
    const harness = createHarness();
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: -28 });
    expect(harness.update().activeOps.has(1242)).toBe(true);
    harness.judge({ judge: 'BAD', combo: 0, channel: '11' });
    expect(harness.update().activeOps.has(1242)).toBe(true);
  });

  /** The FAST and SLOW ops lit and the timing number, of the 1P plate or the 2P one. */
  function timingOf(harness: ReturnType<typeof createHarness>, plate: 1 | 2 = 1): [boolean, boolean, number] {
    const [early, late, number] = plate === 1 ? [1242, 1243, 525] : [1262, 1263, 526];
    return [harness.bridge.hasOp(early), harness.bridge.hasOp(late), harness.bridge.resolveNumberValue(number) ?? NaN];
  }

  it('follows the press of an empty POOR, early or late, in place of the judgment before it', () => {
    const harness = createHarness();
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: 22 });
    expect(timingOf(harness)).toEqual([false, true, -22]);
    harness.judge({ judge: 'POOR', combo: 1, channel: '11', emptyPoor: true, emptyPoorDeltaMs: -300.5 });
    expect(timingOf(harness)).toEqual([true, false, 300]);
    harness.judge({ judge: 'POOR', combo: 1, channel: '11', emptyPoor: true, emptyPoorDeltaMs: 140 });
    expect(timingOf(harness)).toEqual([false, true, -140]);
  });

  it('shows a missed POOR as late', () => {
    const harness = createHarness();
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: -22 });
    harness.judge({ judge: 'POOR', combo: 0, channel: '11', deltaMs: 281 });
    expect(timingOf(harness)).toEqual([false, true, -281]);
  });

  it('counts an empty POOR as neither FAST nor SLOW and leaves the timing graphs alone', () => {
    const harness = createHarness();
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: 22 });
    const { earlyLate, judgeTimings } = harness.state();
    harness.judge({ judge: 'POOR', combo: 1, channel: '11', emptyPoor: true, emptyPoorDeltaMs: -300 });
    expect(harness.state().earlyLate).toEqual(earlyLate);
    expect(harness.state().judgeTimings).toEqual(judgeTimings);
    expect(harness.bridge.resolveTimingSamples()).toEqual([{ deltaMs: 22, kind: 'GREAT' }]);
  });

  it('keeps the timing of each plate, and drops them on a seek', () => {
    const harness = createHarness({ chartPlayVariant: '14' });
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: 22 });
    harness.judge({ judge: 'POOR', combo: 1, channel: '21', emptyPoor: true, emptyPoorDeltaMs: -300 });
    expect(timingOf(harness)).toEqual([false, true, -22]);
    expect(timingOf(harness, 2)).toEqual([true, false, 300]);
    harness.update([{ kind: 'seek', seconds: 2, gauge: 50, judgments: [], atMs: 200 }]);
    expect(timingOf(harness)).toEqual([false, false, 0]);
    expect(timingOf(harness, 2)).toEqual([false, false, 0]);
  });
});

describe('BeatorajaPlayBridge — early / late counts', () => {
  it("reads the play state's counts, with beatoraja's MISS rows at 0 rather than POOR's", () => {
    // The engine has no MISS judgment; the adapter kept a MISS count of 0, so `EARLY_MISS` / `LATE_MISS` (421 / 422)
    // read 0 instead of falling back to POOR's.
    const harness = createHarness();
    harness.judge({ judge: 'POOR', combo: 0, channel: '11', deltaMs: -150 });
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: 30 });
    expect(harness.state().earlyLate.POOR).toEqual({ early: 1, late: 0 });
    expect(harness.bridge.resolveNumberValue(421)).toBe(0);
    expect(harness.bridge.resolveNumberValue(422)).toBe(0);
  });
});

describe('BeatorajaPlayBridge — slider type=6 (SLIDER_MUSIC_PROGRESS)', () => {
  it('returns 0 before any frame has been applied', () => {
    const { bridge } = createHarness();
    expect(bridge.resolveSliderValue(6)).toBe(0);
  });

  it('returns the time over the chart and the 5 s after it, clamped to [0, 1]', () => {
    const harness = createHarness();
    harness.frame({ currentSeconds: 0, totalSeconds: 100 });
    expect(harness.bridge.resolveSliderValue(6)).toBe(0);
    // `createMusicProgress` divides by the play time, which ends 5 s past the last note.
    harness.frame({ currentSeconds: 26.25, totalSeconds: 100 });
    expect(harness.bridge.resolveSliderValue(6)).toBe(0.25);
    // Past the end (the last long note's tail): pinned at 1.
    harness.frame({ currentSeconds: 110, totalSeconds: 100 });
    expect(harness.bridge.resolveSliderValue(6)).toBe(1);
  });

  it('returns 0 for a degenerate chart with totalSeconds <= 0', () => {
    const harness = createHarness();
    harness.frame({ currentSeconds: 5, totalSeconds: 0 });
    expect(harness.bridge.resolveSliderValue(6)).toBe(0);
  });
});

describe('BeatorajaPlayBridge — JUDGE_1P_OFFSET_MS (ref 525)', () => {
  it('returns 0 before any 1P judgement has fired', () => {
    const { bridge } = createHarness();
    expect(bridge.resolveNumberValue(525)).toBe(0);
  });

  it('returns the most recent timing sample with beatoraja’s sign: positive when early', () => {
    const harness = createHarness();
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11', deltaMs: -8 });
    expect(harness.bridge.resolveNumberValue(525)).toBe(8);
    harness.judge({ judge: 'GREAT', combo: 2, channel: '11', deltaMs: 22 });
    expect(harness.bridge.resolveNumberValue(525)).toBe(-22);
    harness.judge({ judge: 'GOOD', combo: 3, channel: '11', deltaMs: -45 });
    expect(harness.bridge.resolveNumberValue(525)).toBe(45);
  });

  it('truncates fractional ms toward zero so the digit display picks an integer cleanly', () => {
    const harness = createHarness();
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11', deltaMs: -3.7 });
    expect(harness.bridge.resolveNumberValue(525)).toBe(3);
    harness.judge({ judge: 'GREAT', combo: 2, channel: '11', deltaMs: 19.4 });
    expect(harness.bridge.resolveNumberValue(525)).toBe(-19);
  });
});

describe('BeatorajaPlayBridge — lift and HIDDEN+', () => {
  it('drives `OFFSET_LIFT` (id 3) y-shift and `BEATORAJA_NUM.LIFT1` from the LIFT', () => {
    const harness = createHarness();
    expect(harness.bridge.resolveOffset(3)).toBeUndefined();
    expect(harness.bridge.resolveNumberValue(314)).toBe(0);
    // LIFT at 50 %: OFFSET_LIFT.y = 0.5 × 580 (the default lane height).
    harness.play(setCover({ lift: 0.5 }));
    const lift = harness.bridge.resolveOffset(3);
    expect(lift?.y).toBeCloseTo(290, 6);
    expect(lift?.x).toBe(0);
    expect(lift?.a).toBe(0);
    expect(harness.bridge.resolveNumberValue(314)).toBe(500);
  });

  it('slides the drawn LIFT to a new setting over the transition', () => {
    const harness = createHarness({ coverTransitionMs: 200 });
    harness.play(setCover({ lift: 0.5, liftOn: true }));
    expect(harness.bridge.laneCover?.lift).toBe(0);
    harness.advance(100);
    harness.update();
    const midway = harness.bridge.laneCover?.lift ?? 0;
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(0.5);
    expect(harness.bridge.laneCovers[0]?.lift).toBe(midway);
    harness.advance(100);
    harness.update();
    expect(harness.bridge.laneCover?.lift).toBe(0.5);
  });

  it('clamps LIFT moves to [0, 1] and ignores NaN', () => {
    const harness = createHarness();
    harness.play({ type: 'cover-adjust', part: 'lift', delta: 2 });
    expect(harness.bridge.resolveNumberValue(314)).toBe(1000);
    harness.play({ type: 'cover-adjust', part: 'lift', delta: -2 });
    expect(harness.bridge.resolveNumberValue(314)).toBe(0);
    harness.play({ type: 'cover-adjust', part: 'lift', delta: 0.6 });
    harness.play({ type: 'cover-adjust', part: 'lift', delta: 0.5 });
    expect(harness.bridge.resolveNumberValue(314)).toBe(1000);
    harness.play({ type: 'cover-adjust', part: 'lift', delta: -0.7 });
    harness.play({ type: 'cover-adjust', part: 'lift', delta: Number.NaN });
    expect(harness.bridge.resolveNumberValue(314)).toBe(300);
  });

  it('drives OFFSET_HIDDEN_COVER (id 5) per LaneRenderer formulas', () => {
    // `LaneRenderer.java:282-296`: off → a = -255 (the cover hides); on → y = (1 - lift) × height × laneHeight.
    const harness = createHarness({ laneHeight: 580 });
    expect(harness.bridge.resolveOffset(5)).toMatchObject({ a: -255, y: 0 });
    harness.play(setCover({ hidden: 0.5, hiddenOn: true }));
    expect(harness.bridge.resolveOffset(5)).toMatchObject({ a: 0, y: 290 });
    // With the LIFT at 0.4 the cover follows: 0.5 × (1 - 0.4) × 580.
    harness.play(setCover({ lift: 0.4 }));
    expect(harness.bridge.resolveOffset(5)?.y).toBeCloseTo(174, 6);
    // Off hides it again; its height is kept, so on again it comes back where it was.
    harness.play({ type: 'cover-toggle', part: 'hidden' });
    expect(harness.bridge.resolveOffset(5)).toMatchObject({ a: -255 });
    harness.play({ type: 'cover-toggle', part: 'hidden' });
    expect(harness.bridge.resolveOffset(5)?.y).toBeCloseTo(174, 6);
    // Moves are clamped to the lane; moved down to nothing, HIDDEN+ goes off (the play state's rule).
    harness.play({ type: 'cover-adjust', part: 'hidden', delta: 2 });
    expect(harness.bridge.resolveOffset(5)?.y).toBeCloseTo(348, 6);
    harness.play({ type: 'cover-adjust', part: 'hidden', delta: -2 });
    expect(harness.bridge.resolveOffset(5)).toMatchObject({ a: -255 });
  });

  it('judge-word-shift offset (id 20001 / 20002) honors width + space (audit B-1)', () => {
    // `SkinJudge.java:108-109`: the judge word moves left by half the combo digits' width.
    const harness = createHarness({ judgeComboMetrics: { 1: { width: 50, space: 4 }, 2: { width: 60, space: 0 } } });
    // No combo yet: one digit. (50 + 4) × 1 / 2 = 27.
    expect(harness.bridge.resolveOffset(20001)).toMatchObject({ x: -27 });
    // Combo 121: three digits. (50 + 4) × 3 / 2 = 81.
    for (let i = 1; i <= 121; i += 1) {
      harness.judge({ judge: 'PERFECT', combo: i, channel: '11' });
    }
    expect(harness.bridge.resolveOffset(20001)).toMatchObject({ x: -81 });
    // 2P has its own metrics and its own combo, still none: 60 × 1 / 2 = 30.
    expect(harness.bridge.resolveOffset(20002)).toMatchObject({ x: -30 });
    // After a break the word follows the combo it shows, not the best one.
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11' });
    expect(harness.bridge.resolveOffset(20001)).toMatchObject({ x: -27 });
  });

  it('lets a host setOffset(3, ...) win while the LIFT is 0', () => {
    const harness = createHarness();
    harness.bridge.setOffset(3, { y: -100 });
    expect(harness.bridge.resolveOffset(3)?.y).toBe(-100);
    harness.play(setCover({ lift: 0.25 }));
    expect(harness.bridge.resolveOffset(3)?.y).toBeCloseTo(145, 6);
  });

  it('uses the active note geometry for LIFT, HIDDEN+ and lane cover readouts', () => {
    const h = createHarness({ laneHeight: 580 });
    h.play(setCover({ lift: 0.25, sudden: 0.5, suddenOn: true, hidden: 0.5, hiddenOn: true }));
    h.bridge.setLaneHeight(840);
    expect(h.bridge.resolveOffset(3)?.y).toBe(210);
    expect(h.bridge.resolveOffset(4)?.y).toBe(-315);
    expect(h.bridge.resolveOffset(5)?.y).toBe(315);
    h.bridge.setLaneHeight(Number.NaN);
    expect(h.bridge.resolveOffset(3)?.y).toBe(210);
  });

  it('honors a per-skin `laneHeight` option for the OFFSET_LIFT scale', () => {
    const harness = createHarness({ laneHeight: 720 });
    harness.play(setCover({ lift: 0.5 }));
    expect(harness.bridge.resolveOffset(3)?.y).toBeCloseTo(360, 6);
  });

  it('toggles `LANECOVER1_ON` / `LIFT1_ON` with the covers, and keeps `LANECOVER1_CHANGING` lit briefly after each move', () => {
    const harness = createHarness();
    let ctx = harness.update();
    expect(ctx.activeOps.has(271)).toBe(false);
    expect(ctx.activeOps.has(272)).toBe(false);
    expect(ctx.activeOps.has(270)).toBe(false);

    harness.play(setCover({ sudden: 0.4, suddenOn: true }));
    ctx = harness.update();
    expect(ctx.activeOps.has(271)).toBe(true);
    expect(ctx.activeOps.has(270)).toBe(true);

    harness.advance(600);
    ctx = harness.update();
    expect(ctx.activeOps.has(271)).toBe(true);
    expect(ctx.activeOps.has(270)).toBe(false);

    harness.play(setCover({ lift: 0.3 }));
    ctx = harness.update();
    expect(ctx.activeOps.has(272)).toBe(true);
    expect(ctx.activeOps.has(270)).toBe(true);

    harness.play(setCover({ sudden: 0, suddenOn: false }));
    harness.play(setCover({ lift: 0 }));
    harness.advance(600);
    ctx = harness.update();
    expect(ctx.activeOps.has(271)).toBe(false);
    expect(ctx.activeOps.has(272)).toBe(false);
    expect(ctx.activeOps.has(270)).toBe(false);
  });

  it('does not light `LANECOVER1_CHANGING` for the covers the play starts with', () => {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const state = createPlayState({ view: { covers: [{ ...NO_COVER, sudden: 0.3, suddenOn: true }] } });
    const ctx = bridge.update({ nowMs: 0, state, events: [] });
    expect(ctx.activeOps.has(271)).toBe(true);
    expect(ctx.activeOps.has(270)).toBe(false);
  });

  it('falls back to the default lane height when the option is missing or non-positive', () => {
    const a = createHarness({ laneHeight: 0 });
    a.play(setCover({ lift: 1 }));
    expect(a.bridge.resolveOffset(3)?.y).toBe(580);
    const b = createHarness({ laneHeight: Number.NaN });
    b.play(setCover({ lift: 1 }));
    expect(b.bridge.resolveOffset(3)?.y).toBe(580);
  });
});

describe('BeatorajaPlayBridge — rhythm timer', () => {
  /** 120 BPM with a 3/4 first measure: bar lines at beats 0, 3 and 7. */
  const chart = parseBMS('#BPM 120\n#00002:0.75\n#00011:01\n#00111:01\n#00211:01');
  const elapsed = (harness: ReturnType<typeof createHarness>, nowMs: number): number =>
    nowMs - harness.bridge.getTimerStart(140)!;

  it('starts with the play and counts 1,000 ms a beat from every bar line', () => {
    const harness = createHarness({ chart });
    harness.advance(100);
    harness.frame({ currentBeat: 0 });
    expect(harness.bridge.getTimerStart(140)).toBeUndefined();
    harness.update([{ kind: 'play-start', atMs: 100 }]);
    expect(elapsed(harness, 100)).toBe(0);
    harness.advance(750);
    harness.frame({ currentSeconds: 0.75, currentBeat: 1.5 });
    expect(elapsed(harness, 850)).toBeCloseTo(1500);
    harness.advance(750);
    harness.frame({ currentSeconds: 1.5, currentBeat: 3 });
    expect(elapsed(harness, 1600)).toBe(0);
    harness.advance(1000);
    harness.frame({ currentSeconds: 2.5, currentBeat: 5 });
    expect(elapsed(harness, 2600)).toBeCloseTo(2000);
  });

  it('stands as far into the bar as the beat sought, and goes on from there', () => {
    const harness = createHarness({ chart });
    harness.update([{ kind: 'play-start', atMs: 0 }]);
    harness.advance(3000);
    harness.frame({ currentSeconds: 3, currentBeat: 6 });
    harness.frame({ currentSeconds: 2, currentBeat: 4 });
    harness.seek(2, 50, [], 3000);
    expect(elapsed(harness, 3000)).toBeCloseTo(1000);
    harness.advance(250);
    harness.frame({ currentSeconds: 2.25, currentBeat: 4.5 });
    expect(elapsed(harness, 3250)).toBeCloseTo(1500);
  });

  it('counts no further beats once the play has failed', () => {
    const harness = createHarness({ chart });
    harness.update([{ kind: 'play-start', atMs: 0 }]);
    harness.advance(500);
    harness.frame({ currentSeconds: 0.5, currentBeat: 1 });
    const start = harness.bridge.getTimerStart(140);
    harness.update([{ kind: 'exit-close', atMs: 500 }]);
    harness.advance(1000);
    harness.frame({ currentSeconds: 1.5, currentBeat: 3 });
    expect(harness.bridge.getTimerStart(140)).toBe(start);
  });

  it('ignores non-finite beat values (NaN / Infinity from a degenerate frame)', () => {
    const harness = createHarness({ chart });
    harness.update([{ kind: 'play-start', atMs: 0 }]);
    harness.frame({ currentBeat: 0 });
    harness.advance(50);
    harness.frame({ currentSeconds: 0, currentBeat: Number.NaN });
    expect(elapsed(harness, 50)).toBe(0);
  });
});

describe('BeatorajaPlayBridge — TIMER_ENDOFNOTE (143 / 144)', () => {
  function makeChartWithEvents(
    events: Array<{ channel: string; measure: number; position?: readonly [number, number] }>,
    measureLength = 1,
  ): BeMusicJSON {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = events.map((e) => ({ index: e.measure, length: measureLength }));
    chart.events = events.map((e) => ({
      measure: e.measure,
      channel: e.channel,
      position: e.position ?? [0, 1],
      value: '01',
    }));
    return chart;
  }

  it('stamps TIMER_ENDOFNOTE_1P (143) when currentBeat passes the 1P last-note beat', () => {
    const chart = makeChartWithEvents([
      { channel: '11', measure: 0, position: [0, 1] },
      { channel: '13', measure: 2, position: [2, 4] },
    ]);
    const harness = createHarness({ chart });
    harness.advance(100);
    harness.frame({ currentBeat: 5 });
    expect(harness.bridge.getTimerStart(143)).toBeUndefined();
    harness.advance(50);
    harness.frame({ currentBeat: 10 });
    expect(harness.bridge.getTimerStart(143)).toBe(150);
    harness.advance(50);
    harness.frame({ currentBeat: 20 });
    expect(harness.bridge.getTimerStart(144)).toBeUndefined();
  });

  it('stamps TIMER_ENDOFNOTE_2P (144) independently when the chart has 2P notes', () => {
    const chart = makeChartWithEvents([
      { channel: '12', measure: 1, position: [0, 1] },
      { channel: '23', measure: 3, position: [0, 1] },
    ]);
    const harness = createHarness({ chartPlayVariant: '14', chart });
    harness.advance(100);
    harness.frame({ currentBeat: 4.0 });
    expect(harness.bridge.getTimerStart(143)).toBe(100);
    expect(harness.bridge.getTimerStart(144)).toBeUndefined();
    harness.advance(200);
    harness.frame({ currentBeat: 12.0 });
    expect(harness.bridge.getTimerStart(143)).toBe(100);
    expect(harness.bridge.getTimerStart(144)).toBe(300);
  });

  it('also recognizes LN channels (5* for 1P, 6* for 2P) as note events', () => {
    const chart = makeChartWithEvents([
      { channel: '52', measure: 4, position: [0, 1] },
      { channel: '63', measure: 5, position: [0, 1] },
    ]);
    const harness = createHarness({ chartPlayVariant: '14', chart });
    harness.advance(100);
    harness.frame({ currentBeat: 20 });
    expect(harness.bridge.getTimerStart(143)).toBe(100);
    expect(harness.bridge.getTimerStart(144)).toBe(100);
  });

  it('skips BGM (channel 01) so a chart with only background audio never fires endofnote', () => {
    const chart = makeChartWithEvents([{ channel: '01', measure: 8, position: [0, 1] }]);
    const harness = createHarness({ chart });
    harness.advance(100);
    harness.frame({ currentBeat: 50 });
    expect(harness.bridge.getTimerStart(143)).toBeUndefined();
    expect(harness.bridge.getTimerStart(144)).toBeUndefined();
  });

  it('does not re-stamp once latched (subsequent frames preserve the original timestamp)', () => {
    const chart = makeChartWithEvents([{ channel: '11', measure: 0, position: [0, 1] }]);
    const harness = createHarness({ chart });
    harness.advance(100);
    harness.frame({ currentBeat: 0 });
    expect(harness.bridge.getTimerStart(143)).toBe(100);
    harness.advance(500);
    harness.frame({ currentBeat: 20 });
    expect(harness.bridge.getTimerStart(143)).toBe(100);
  });
});

describe('BeatorajaPlayBridge — TIMER_FAILED (3)', () => {
  function gaugeFrame(currentBeat: number, current: number | undefined): TestEngineFrame {
    return {
      currentBeat,
      summary: current !== undefined ? { gauge: { current, max: 100, clearThreshold: 80, effectiveTotal: 200 } } : {},
    };
  }

  it('stamps TIMER_FAILED on the gauge crossing into 0 mid-play', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.frame(gaugeFrame(0, 50));
    expect(harness.bridge.getTimerStart(3)).toBeUndefined();
    harness.advance(50);
    harness.frame(gaugeFrame(0.2, 20));
    expect(harness.bridge.getTimerStart(3)).toBeUndefined();
    harness.advance(50);
    harness.frame(gaugeFrame(0.4, 0));
    expect(harness.bridge.getTimerStart(3)).toBe(200);
  });

  it('does not re-stamp on subsequent zero-gauge frames (latch is sticky)', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.frame(gaugeFrame(0, 10));
    harness.advance(50);
    harness.frame(gaugeFrame(0.2, 0));
    expect(harness.bridge.getTimerStart(3)).toBe(150);
    harness.advance(50);
    harness.frame(gaugeFrame(0.4, 0));
    expect(harness.bridge.getTimerStart(3)).toBe(150);
  });

  it('does not stamp when the very first frame already shows gauge=0 (load-state baseline)', () => {
    const harness = createHarness();
    harness.advance(100);
    harness.frame(gaugeFrame(0, 0));
    expect(harness.bridge.getTimerStart(3)).toBeUndefined();
  });
});

describe('BeatorajaPlayBridge — POOR BGA tracking', () => {
  it("shows the POOR image for beatoraja's 500 ms miss layer from the miss, whatever is judged meanwhile", () => {
    const harness = createHarness();
    expect(harness.bridge.isPoorBGAActive(12)).toBe(false);
    harness.command({ kind: 'trigger-poor-bga', seconds: 12 });
    expect(harness.bridge.isPoorBGAActive(12)).toBe(true);
    // The next judgment does not end it.
    harness.judge({ judge: 'PERFECT', channel: '11', combo: 1 });
    expect(harness.bridge.isPoorBGAActive(12.2)).toBe(true);
    expect(harness.bridge.isPoorBGAActive(12.5)).toBe(false);
    // A later miss restarts the window.
    harness.command({ kind: 'trigger-poor-bga', seconds: 13 });
    expect(harness.bridge.isPoorBGAActive(13.4)).toBe(true);
    // A seek does.
    harness.command({ kind: 'clear-poor-bga' });
    expect(harness.bridge.isPoorBGAActive(13.4)).toBe(false);
  });
});

/** A chart with this header and no events. */
function metadataChart(metadata: Partial<BeMusicJSON['metadata']>): BeMusicJSON {
  const chart = createEmptyJSON('bms');
  return { ...chart, metadata: { ...chart.metadata, ...metadata } };
}

describe('BeatorajaPlayBridge — resolveTextContent', () => {
  it('resolves prop.lua text refs from the parsed chart metadata', () => {
    const chart = metadataChart({ title: 'Demo Title', subtitle: '[ANOTHER]', genre: 'Electro', artist: 'me' });
    const { bridge } = createHarness({
      chart: { ...chart, bmson: { ...chart.bmson, info: { ...chart.bmson.info, subartists: ['obj:and you'] } } },
    });
    expect(bridge.resolveTextContent(10)).toBe('Demo Title');
    expect(bridge.resolveTextContent(11)).toBe('[ANOTHER]');
    expect(bridge.resolveTextContent(12)).toBe('Demo Title [ANOTHER]');
    expect(bridge.resolveTextContent(13)).toBe('Electro');
    expect(bridge.resolveTextContent(14)).toBe('me');
    expect(bridge.resolveTextContent(15)).toBe('obj:and you');
    expect(bridge.resolveTextContent(16)).toBe('me obj:and you');
  });

  it('returns undefined for unknown refs (the text node renders empty)', () => {
    const { bridge } = createHarness({ chart: metadataChart({ title: 'X' }) });
    expect(bridge.resolveTextContent(9999)).toBeUndefined();
  });
});

describe("BeatorajaPlayBridge — the play state's graphs", () => {
  it("reads the timings off the play state's judgments", () => {
    const harness = createHarness();
    harness.frame({ currentSeconds: 10, totalSeconds: 100, summary: { total: 2, exScore: 2 } });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11', deltaMs: -4 });
    expect(harness.state().scoreHistory).toHaveLength(1);
    expect(harness.bridge.resolveTimingSamples()).toHaveLength(1);
  });

  it('fills the score graph (110) to the rate over all the notes, and 111 over the notes judged', () => {
    // beatoraja draws `graph[]` 110 as a bar; it has no line graph of the score.
    const harness = createHarness();
    harness.frame({ currentSeconds: 10, totalSeconds: 100, summary: { total: 4, perfect: 1, exScore: 2 } });
    expect(harness.bridge.resolveGraphValue(110)).toBe(0.25);
    expect(harness.bridge.resolveGraphValue(111)).toBe(1);
    harness.frame({ currentSeconds: 20, totalSeconds: 100, summary: { total: 4, perfect: 1, bad: 1, exScore: 2 } });
    expect(harness.bridge.resolveGraphValue(111)).toBe(0.5);
  });
});

// judgegraph types 1 (TYPE_JUDGE) and 2 (TYPE_EARLYLATE): `SkinNoteDistributionGraph`'s per-second stacks of each note's
// judge state, which follow the play state's judgments.
describe('BeatorajaPlayBridge — judgegraph types 1 and 2 (per-second judge state)', () => {
  function makeJudgeChart(
    events: ReadonlyArray<{ channel: string; pos?: [number, number]; measure?: number }>,
  ): BeMusicJSON {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.metadata.title = 'judge-state';
    chart.metadata.rank = { value: 2, unit: 'index' };
    chart.events = events.map((e) => ({
      measure: e.measure ?? 0,
      channel: e.channel,
      position: e.pos ?? [0, 1],
      value: '01',
    }));
    return chart;
  }

  it('returns undefined when no chart is loaded (decide / select scenes)', () => {
    const { bridge } = createHarness();
    expect(bridge.resolveJudgeStateBuckets(1)).toBeUndefined();
  });

  it('leaves the note kinds (type 0) to the chart, and parts type 2 into early and late', () => {
    const chart = makeJudgeChart([
      { channel: '11', pos: [0, 1] },
      { channel: '12', pos: [0, 1] },
    ]);
    const harness = createHarness({ chart });
    expect(harness.bridge.resolveJudgeStateBuckets(0)).toBeUndefined();
    harness.frame({ currentSeconds: 0.03, totalSeconds: 100 });
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11', deltaMs: 30 });
    harness.judge({ judge: 'GOOD', combo: 2, channel: '12', deltaMs: -30 });
    expect(harness.bridge.resolveJudgeStateBuckets(2)!.buckets[0]).toEqual([0, 0, 0, 1, 0, 0, 1, 0, 0, 0]);
  });

  it('initialises all judgeable notes into the unjudged (state 0) slot per chart-second', () => {
    // 120 BPM: notes at beats 0 / 2 / 4 land in seconds 0 / 1 / 2; mines are left out.
    const chart = makeJudgeChart([
      { channel: '11', pos: [0, 1] },
      { channel: '12', pos: [0, 1] },
      { channel: '11', pos: [2, 4] },
      { channel: '11', pos: [0, 1], measure: 1 },
      { channel: 'D1', pos: [0, 1] },
    ]);
    const { bridge } = createHarness({ chart });
    const data = bridge.resolveJudgeStateBuckets(1);
    expect(data).toBeDefined();
    expect(data!.buckets[0]).toEqual([2, 0, 0, 0, 0, 0]);
    expect(data!.buckets[1]).toEqual([1, 0, 0, 0, 0, 0]);
    expect(data!.buckets[2]).toEqual([1, 0, 0, 0, 0, 0]);
    expect(data!.maxCount).toBe(20);
    expect(data!.totalMs).toBeGreaterThan(0);
  });

  it('moves a note from unjudged into the verdict slot on a judgment', () => {
    const harness = createHarness({ chart: makeJudgeChart([{ channel: '11', pos: [0, 1] }]) });
    // The engine frame's clock places the judgment's note: 50 ms - 5 ms = 45 ms, second 0.
    harness.frame({ currentSeconds: 0.05, totalSeconds: 100 });
    harness.judge({ judge: 'PERFECT', combo: 1, channel: '11', deltaMs: 5 });
    expect(harness.bridge.resolveJudgeStateBuckets(1)!.buckets[0]).toEqual([0, 1, 0, 0, 0, 0]);
  });

  it('routes each verdict kind to its upstream-numbered state slot', () => {
    const chart = makeJudgeChart([
      { channel: '11', pos: [0, 1] },
      { channel: '11', pos: [2, 4] },
      { channel: '11', pos: [0, 1], measure: 1 },
      { channel: '11', pos: [2, 4], measure: 1 },
      { channel: '11', pos: [0, 1], measure: 2 },
    ]);
    const harness = createHarness({ chart });
    const fireAt = (seconds: number, judge: string): void => {
      harness.frame({ currentSeconds: seconds, totalSeconds: 100 });
      harness.judge({ judge, combo: 0, channel: '11', deltaMs: 0 });
    };
    fireAt(0.1, 'PERFECT');
    fireAt(1.1, 'GREAT');
    fireAt(2.1, 'GOOD');
    fireAt(3.1, 'BAD');
    fireAt(4.1, 'POOR');
    const data = harness.bridge.resolveJudgeStateBuckets(1);
    expect(data!.buckets[0]).toEqual([0, 1, 0, 0, 0, 0]);
    expect(data!.buckets[1]).toEqual([0, 0, 1, 0, 0, 0]);
    expect(data!.buckets[2]).toEqual([0, 0, 0, 1, 0, 0]);
    expect(data!.buckets[3]).toEqual([0, 0, 0, 0, 1, 0]);
    expect(data!.buckets[4]).toEqual([0, 0, 0, 0, 0, 1]);
  });

  it('moves a note for a judgment without a timing too (AUTO PLAY), at the frame time', () => {
    const harness = createHarness({ chart: makeJudgeChart([{ channel: '11', pos: [0, 1] }]) });
    harness.frame({ currentSeconds: 0.2, totalSeconds: 100 });
    harness.judge({ judge: 'GREAT', combo: 1, channel: '11' });
    expect(harness.bridge.resolveJudgeStateBuckets(1)!.buckets[0]).toEqual([0, 0, 1, 0, 0, 0]);
  });

  it('leaves every note as it was on an empty POOR, and counts a missed POOR', () => {
    const chart = makeJudgeChart([
      { channel: '11', pos: [0, 1] },
      { channel: '11', pos: [1, 4] },
    ]);
    const harness = createHarness({ chart });
    harness.frame({ currentSeconds: 0.2, totalSeconds: 100 });
    harness.judge({ judge: 'POOR', combo: 0, channel: '11', emptyPoor: true, emptyPoorDeltaMs: -300 });
    expect(harness.bridge.resolveJudgeStateBuckets(1)!.buckets[0]).toEqual([2, 0, 0, 0, 0, 0]);
    harness.judge({ judge: 'POOR', combo: 0, channel: '11' });
    expect(harness.bridge.resolveJudgeStateBuckets(1)!.buckets[0]).toEqual([1, 0, 0, 0, 0, 1]);
  });

  it('rebuilds the notes from the judgments before a seek, but for the empty POORs', () => {
    const chart = makeJudgeChart([
      { channel: '11', pos: [0, 1] },
      { channel: '11', pos: [1, 4] },
      { channel: '11', pos: [2, 4] },
    ]);
    const harness = createHarness({ chart });
    harness.frame({ currentSeconds: 0.2, totalSeconds: 100 });
    harness.judge({ judge: 'BAD', combo: 0, channel: '11', deltaMs: 180 });
    const judgments = [
      { judge: 'GREAT', seconds: 0.03, deltaMs: 30, channel: '11' },
      { judge: 'POOR', seconds: 0.2, poor: 'empty' as const, channel: '11' },
      { judge: 'POOR', seconds: 1.3, deltaMs: 300, channel: '11' },
    ];
    harness.seek(2, 50, judgments, 200);
    const { buckets } = harness.bridge.resolveJudgeStateBuckets(1)!;
    expect(buckets[0]).toEqual([1, 0, 1, 0, 0, 0]);
    expect(buckets[1]).toEqual([0, 0, 0, 0, 0, 1]);
  });

  it('skips unjudged kinds (READY / unknown) without mutating buckets', () => {
    const harness = createHarness({ chart: makeJudgeChart([{ channel: '11', pos: [0, 1] }]) });
    harness.frame({ currentSeconds: 0.1, totalSeconds: 100 });
    harness.judge({ judge: 'READY', combo: 0, channel: '11' });
    expect(harness.bridge.resolveJudgeStateBuckets(1)!.buckets[0]).toEqual([1, 0, 0, 0, 0, 0]);
  });
});

// HISPEED (10 / 310 / 311), as upstream `IntegerPropertyFactory`: the integer part, × 100, and the two decimals.
describe('BeatorajaPlayBridge — resolveNumberValue HISPEED', () => {
  it("returns the integer part for HISPEED (310) and × 100 for HISPEED_LR2 (10), from the play state's hi-speed", () => {
    const harness = createHarness();
    harness.play({ type: 'hi-speed-set', value: 3.42 });
    expect(harness.bridge.resolveNumberValue(310)).toBe(3);
    expect(harness.bridge.resolveNumberValue(10)).toBe(342);
    expect(harness.bridge.resolveNumberValue(311)).toBe(42);
  });

  it('handles fractional hispeed values like 1.555 with `(int)` truncation semantics', () => {
    const harness = createHarness();
    harness.play({ type: 'hi-speed-set', value: 1.555 });
    expect(harness.bridge.resolveNumberValue(310)).toBe(1);
    expect(harness.bridge.resolveNumberValue(10)).toBe(155);
    expect(harness.bridge.resolveNumberValue(311)).toBe(55);
  });
});

// DURATION (312), upstream `LaneRenderer`: `240000 / bpm / hispeed × (1 - lanecover)`.
describe('BeatorajaPlayBridge — resolveNumberValue DURATION', () => {
  it('matches upstream `LaneRenderer.getCurrentDuration()` for the no-cover case', () => {
    // BPM 140, hi-speed 3.42: 240000 / 140 / 3.42 = 501.05 → 501.
    const harness = createHarness({ chart: metadataChart({ bpm: 140 }) });
    harness.play({ type: 'hi-speed-set', value: 3.42 });
    expect(harness.bridge.resolveNumberValue(312)).toBe(501);
  });

  it('shrinks proportionally to lanecover for the LANECOVER_ON variant', () => {
    const harness = createHarness({ chart: metadataChart({ bpm: 130 }) });
    harness.play({ type: 'hi-speed-set', value: 1.0 });
    harness.play(setCover({ sudden: 0.5, suddenOn: true }));
    expect(harness.bridge.resolveNumberValue(312)).toBe(923);
    expect(harness.bridge.resolveNumberValue(1314)).toBe(1846);
  });

  it('holds the LANECOVER_ON variants at the kept cover while the drawn one slides off', () => {
    const harness = createHarness({ chart: metadataChart({ bpm: 120 }), coverTransitionMs: 200 });
    harness.play({ type: 'hi-speed-set', value: 1.0 });
    harness.play(setCover({ sudden: 0.5, suddenOn: true }));
    harness.advance(200);
    harness.update();
    const read = () => [312, 1312, 1313].map((id) => harness.bridge.resolveNumberValue(id));
    expect(read()).toEqual([1000, 1000, 600]);
    harness.play({ type: 'cover-toggle', part: 'sudden' });
    expect(read()).toEqual([1000, 1000, 600]);
    harness.advance(100);
    harness.update();
    const [midway, ...kept] = read();
    expect(midway).toBeGreaterThan(1000);
    expect(midway).toBeLessThan(2000);
    expect(kept).toEqual([1000, 600]);
    harness.advance(100);
    harness.update();
    expect(read()).toEqual([2000, 1000, 600]);
  });

  it('does NOT factor lift into the DURATION readout (mirrors upstream)', () => {
    const harness = createHarness({ chart: metadataChart({ bpm: 130 }) });
    harness.play({ type: 'hi-speed-set', value: 1.0 });
    const before = harness.bridge.resolveNumberValue(312);
    harness.play(setCover({ lift: 0.5 }));
    expect(harness.bridge.resolveNumberValue(312)).toBe(before);
  });

  it('returns 60% of the white duration for DURATION_GREEN (313)', () => {
    const harness = createHarness({ chart: metadataChart({ bpm: 130 }) });
    harness.play({ type: 'hi-speed-set', value: 1.0 });
    const white = harness.bridge.resolveNumberValue(312);
    const green = harness.bridge.resolveNumberValue(313);
    expect(white).toBe(1846);
    // `getCurrentDuration() * 3 / 5` on Java ints: 1107.6 drops its fraction.
    expect(green).toBe(1107);
  });

  it("returns 0 when the chart's BPM is 0 / missing (defensive guard)", () => {
    const { bridge } = createHarness({ chart: metadataChart({ bpm: 0 }) });
    expect(bridge.resolveNumberValue(312)).toBe(0);
  });
});

// BPM (90 / 91 / 92 / 160), upstream `IntegerPropertyFactory` `maxbpm` / `minbpm` / `mainbpm` / `nowbpm`.
describe('BeatorajaPlayBridge — resolveNumberValue BPM', () => {
  function makeBPMChart(opts: {
    bpm: number;
    bpmTable?: Record<string, number>;
    events?: ReadonlyArray<{ measure?: number; channel: string; value?: string; pos?: [number, number] }>;
  }): BeMusicJSON {
    const chart = createEmptyJSON();
    chart.metadata.bpm = opts.bpm;
    chart.metadata.title = 'bpm-test';
    chart.events = (opts.events ?? []).map((e) => ({
      measure: e.measure ?? 0,
      channel: e.channel,
      position: (e.pos ?? [0, 1]) as unknown as BeMusicJSON['events'][0]['position'],
      value: e.value ?? '01',
    }));
    chart.resources.bpm = opts.bpmTable ?? {};
    return chart;
  }

  it("returns the chart's BPM for all variants on a constant-tempo chart", () => {
    const { bridge } = createHarness({ chart: makeBPMChart({ bpm: 140 }) });
    expect(bridge.resolveNumberValue(90)).toBe(140);
    expect(bridge.resolveNumberValue(91)).toBe(140);
    expect(bridge.resolveNumberValue(92)).toBe(140);
    expect(bridge.resolveNumberValue(160)).toBe(140);
  });

  it('reports the chart-wide max / min on a SOFLAN chart with channel-03 BPM events', () => {
    const { bridge } = createHarness({
      chart: makeBPMChart({
        bpm: 140,
        events: [
          { channel: '03', value: 'F0', pos: [0, 1] },
          { channel: '03', value: 'A0', pos: [2, 4] },
          { channel: '11', pos: [0, 1] },
        ],
      }),
    });
    expect(bridge.resolveNumberValue(90)).toBe(240);
    expect(bridge.resolveNumberValue(91)).toBe(140);
  });

  it('tracks live BPM at the playhead via NOWBPM (160) — SOFLAN-aware', () => {
    // 140 BPM, then 240 at beat 4 (1714 ms in).
    const harness = createHarness({
      chart: makeBPMChart({
        bpm: 140,
        events: [
          { channel: '11', pos: [0, 1] },
          { channel: '03', value: 'F0', pos: [0, 1], measure: 1 },
          { channel: '11', pos: [0, 1], measure: 1 },
        ],
      }),
    });
    expect(harness.bridge.resolveNumberValue(160)).toBe(140);
    harness.frame({ currentSeconds: 0.5, totalSeconds: 100 });
    expect(harness.bridge.resolveNumberValue(160)).toBe(140);
    harness.frame({ currentSeconds: 2.0, totalSeconds: 100 });
    expect(harness.bridge.resolveNumberValue(160)).toBe(240);
  });

  it('holds NOWBPM (160) at the reversal value past an LR2 negative-BPM reversal', () => {
    const harness = createHarness({
      chart: makeBPMChart({
        bpm: 140,
        events: [
          { channel: '11', pos: [0, 1] },
          { channel: '03', value: 'F0', pos: [0, 1], measure: 1 },
          { channel: '11', pos: [0, 1], measure: 1 },
        ],
      }),
    });
    harness.frame({ currentSeconds: 2.0, reversalSeconds: 1.0, totalSeconds: 100 });
    expect(harness.bridge.resolveNumberValue(160)).toBe(140);
  });

  it('uses the most-frequent (note-weighted) BPM for MAINBPM (92)', () => {
    const { bridge } = createHarness({
      chart: makeBPMChart({
        bpm: 140,
        events: [
          { channel: '11', pos: [0, 1] },
          { channel: '11', pos: [2, 4] },
          { channel: '11', pos: [0, 1], measure: 1 },
          { channel: '03', value: '46', pos: [2, 4], measure: 1 },
          { channel: '11', pos: [3, 4], measure: 1 },
        ],
      }),
    });
    expect(bridge.resolveNumberValue(92)).toBe(140);
  });
});

describe('BeatorajaPlayBridge — timing visualizer windows', () => {
  /** beatoraja's 7 KEY NORMAL windows (ms): BAD reaches 220 early and 280 late, unlike LR2's ±200. */
  const window = (earlyMs: number, lateMs: number) => ({ earlyMs, lateMs });
  const BEATORAJA_7K_NORMAL = {
    perfect: window(20, 20),
    great: window(60, 60),
    good: window(150, 150),
    bad: window(220, 280),
  };
  const SCRATCH = { perfect: window(30, 30), great: window(70, 70), good: window(160, 160), bad: window(230, 290) };

  it("shows the play's own key-lane windows, which the frames carry, and none before the engine reports them", () => {
    const { bridge } = createHarness({ chart: createEmptyJSON('bms') });
    expect(bridge.resolveTimingJudgeWindows()).toBeUndefined();
    const judgeWindows = { note: BEATORAJA_7K_NORMAL, scratch: SCRATCH, longNoteEnd: BEATORAJA_7K_NORMAL };
    bridge.update({ nowMs: 0, state: createPlayState(), events: [], judgeWindows });
    expect(bridge.resolveTimingJudgeWindows()).toEqual(BEATORAJA_7K_NORMAL);
    // A play started again has none until its engine reports them.
    bridge.update({ nowMs: 16, state: createPlayState(), events: [] });
    expect(bridge.resolveTimingJudgeWindows()).toBeUndefined();
  });
});

describe('BeatorajaPlayBridge — chart TOTAL (368)', () => {
  it('reports the effective TOTAL the gauge runs on once a frame arrives', () => {
    // beatoraja's ref 368 reads the TOTAL after `BMSPlayerRule.validate`: a bmson `total: 100` shows the resolved one.
    const harness = createHarness({ chart: metadataChart({ total: { value: 100, unit: 'absolute' } }) });
    harness.frame({
      summary: { gauge: { current: 20, max: 100, clearThreshold: 80, effectiveTotal: 260.5 } },
    });
    expect(harness.bridge.resolveNumberValue(368)).toBe(260);
  });

  it('falls back to the chart header before the first frame', () => {
    const { bridge } = createHarness({ chart: metadataChart({ total: { value: 320, unit: 'absolute' } }) });
    expect(bridge.resolveNumberValue(368)).toBe(320);
  });
});

describe('beatoraja animation timer producers', () => {
  it('uses the judge HCN state for active/damage, rehold, end, DP and extended keys', () => {
    const h = createHarness({ chartPlayVariant: '48' });
    h.frame({ hcnLanes: [{ channel: '11', gaining: true }] });
    expect(h.bridge.getTimerStart(251)).toBeDefined();
    h.advance(100);
    h.frame({ hcnLanes: [{ channel: '11', gaining: false }] });
    expect(h.bridge.getTimerStart(251)).toBeUndefined();
    expect(h.bridge.getTimerStart(271)).toBe(100);
    h.advance(100);
    h.frame({ hcnLanes: [{ channel: '11', gaining: true }] });
    expect(h.bridge.getTimerStart(251)).toBe(200);
    expect(h.bridge.getTimerStart(271)).toBeUndefined();
    h.frame({ hcnLanes: [{ channel: '21', gaining: true }] });
    expect(h.bridge.getTimerStart(261)).toBeDefined();
    expect(h.bridge.getTimerStart(251)).toBeUndefined();
    h.frame({ hcnLanes: [{ channel: '2Q', gaining: true }] });
    expect(h.bridge.getTimerStart(1926)).toBeDefined();
    h.frame({ hcnLanes: [{ channel: '2Q', gaining: false }] });
    expect(h.bridge.getTimerStart(1926)).toBeUndefined();
    expect(h.bridge.getTimerStart(2126)).toBeDefined();
    h.frame({ hcnLanes: [] });
    expect(h.bridge.getTimerStart(261)).toBeUndefined();
    expect(h.bridge.getTimerStart(2126)).toBeUndefined();
  });
  it('starts score thresholds on a judgment, preserves their start and resets them on seek', () => {
    const h = createHarness();
    h.frame({ summary: { total: 27, exScore: 0 } });
    expect(h.bridge.getTimerStart(351)).toBeUndefined();
    h.advance(100);
    h.judge({ judge: 'GREAT', combo: 1 });
    h.frame({ judgedNoteCount: 1, summary: { total: 27, exScore: 36 } });
    expect(h.bridge.getTimerStart(348)).toBe(100);
    expect(h.bridge.getTimerStart(351)).toBe(100);
    h.advance(100);
    h.frame({ judgedNoteCount: 1, summary: { total: 27, exScore: 36 } });
    expect(h.bridge.getTimerStart(348)).toBe(100);
    h.frame({ judgedNoteCount: 0, summary: { total: 27, exScore: 0 } });
    h.update([{ kind: 'seek', seconds: 0, gauge: 20, atMs: 200, judgments: [] }]);
    expect(h.bridge.getTimerStart(348)).toBeUndefined();
    expect(h.bridge.getTimerStart(351)).toBeUndefined();
  });
  it('starts MUSIC_END only at chart completion and stops neutral/dance timers', () => {
    const h = createHarness();
    h.update([
      { kind: 'load-end', atMs: 0 },
      { kind: 'play-start', atMs: 0 },
    ]);
    h.frame({ currentSeconds: 1, totalSeconds: 2 });
    expect(h.bridge.getTimerStart(909)).toBeDefined();
    expect(h.bridge.getTimerStart(908)).toBeUndefined();
    h.advance(1000);
    h.frame({ currentSeconds: 2, totalSeconds: 2 });
    expect(h.bridge.getTimerStart(908)).toBeUndefined();
    h.update([{ kind: 'music-end', atMs: 1000 }]);
    expect(h.bridge.getTimerStart(908)).toBe(1000);
    expect(h.bridge.getTimerStart(900)).toBeUndefined();
    expect(h.bridge.getTimerStart(909)).toBeUndefined();
    h.advance(1000);
    h.frame({ currentSeconds: 3, totalSeconds: 2 });
    expect(h.bridge.getTimerStart(908)).toBe(1000);
  });
});

it('passes PMS raw gauge bounds to the skin and percentage to its number', () => {
  const harness = createHarness({ chartPlayVariant: '9' });
  harness.frame({ summary: { gauge: { current: 30, max: 120, clearThreshold: 85, type: 'NORMAL' } } });
  expect(harness.bridge.resolveGaugeState()).toMatchObject({ value: 30, max: 120, border: 85 });
  expect(harness.bridge.resolveGaugePercent()).toBe(25);
});

it('switches skin gauge frame conditions when the reported gauge changes', () => {
  const harness = createHarness();
  for (const [type, expected] of [
    ['NORMAL', [42]],
    ['HARD', [43]],
    ['EX-HARD', [43, 1046]],
    ['EASY', [42, 1046]],
  ] as const) {
    harness.frame({ summary: { gauge: { type, current: 50, max: 100 } } });
    expect([42, 43, 1046].filter((op) => harness.bridge.hasOp(op))).toEqual(expected);
  }
});

it('forwards the engine empty-POOR count to beatoraja play numbers', () => {
  const harness = createHarness();
  harness.frame({ summary: { bad: 2, poor: 3, emptyPoor: 7 } });
  expect([BEATORAJA_NUM.POOR, 420, 426, 427].map((id) => harness.bridge.resolveNumberValue(id))).toEqual([
    3, 7, 10, 12,
  ]);
});

describe('BeatorajaPlayBridge — GAUGE_MAX intervals', () => {
  it.each([100, 200])('stops and restarts the effect while preserving its age at max %s', (max) => {
    const harness = createHarness();
    const frame = (current: number) =>
      harness.frame({
        summary: {
          gauge: {
            type: 'NORMAL',
            current,
            max,
            clearThreshold: 80,
            effectiveTotal: 160,
          },
        },
      });
    harness.advance(100);
    frame(max - 1);
    expect(harness.bridge.getTimerStart(44)).toBeUndefined();
    harness.advance(100);
    frame(max);
    expect(harness.bridge.getTimerStart(44)).toBe(200);
    harness.advance(100);
    frame(max);
    expect(harness.bridge.getTimerStart(44)).toBe(200);
    harness.advance(100);
    frame(max - 1);
    expect(harness.bridge.getTimerStart(44)).toBeUndefined();
    harness.advance(100);
    frame(max);
    expect(harness.bridge.getTimerStart(44)).toBe(500);
    const fresh = createHarness();
    expect(fresh.bridge.getTimerStart(44)).toBeUndefined();
  });
});

it('generic keyboards borrow SP theme gates and keep second-bank judgments on the first player plate', () => {
  const harness = createHarness({ chartPlayVariant: 'generic-70' });
  expect(harness.bridge.hasOp(BEATORAJA_OP.KEYSONG_7K)).toBe(true);
  harness.advance(100);
  harness.judge({ judge: 'PERFECT', combo: 1, channel: '2Z' });
  expect(harness.bridge.getTimerStart(judgeTimerId(1))).toBe(100);
  expect(harness.bridge.getTimerStart(judgeTimerId(2))).toBeUndefined();
  expect(harness.bridge.hasOp(BEATORAJA_OP.P1_JUDGE_PERFECT)).toBe(true);
  expect(harness.bridge.hasOp(BEATORAJA_OP.P2_JUDGE_PERFECT)).toBe(false);
});

it('gives the first nine lanes of a generic keyboard the 1P lane judgment values', () => {
  const harness = createHarness({ chartPlayVariant: 'generic-70' });
  const values = () => Array.from({ length: 20 }, (_, index) => harness.bridge.resolveRefValue(500 + index));
  const none = Array.from({ length: 10 }, () => -1);
  expect(values()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...none]);
  // Lanes 1, 9 and 10, then one of the second bank: the refs reach lane 9, and the keyboard has one side.
  for (const channel of ['11', '19', '1A', '2Z']) harness.judge({ judge: 'PERFECT', combo: 1, channel });
  expect(values()).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 1, ...none]);
});

describe('BeatorajaPlayBridge — scroll REMOVE', () => {
  // 240 BPM from beat 4: the note at beat 8 comes at 3 seconds, which 120 BPM puts at beat 6. The STOP comes after it.
  const chart = parseBMS(['#BPM 120', '#BPM01 240', '#STOP01 48', '#00108:01', '#00211:01', '#00309:01'].join('\n'));
  const { MAINBPM, MINBPM, MAXBPM, NOWBPM, DURATION } = BEATORAJA_NUM;
  const readouts = (harness: ReturnType<typeof createHarness>) =>
    [MAINBPM, MINBPM, MAXBPM, NOWBPM, DURATION].map((id) => harness.bridge.resolveNumberValue(id));

  it("shows the play's one BPM, and its note duration, in place of the chart's tempo map", () => {
    const off = createHarness({ chart });
    const removed = createHarness({ chart, scroll: { steadyBPM: 120 } });
    for (const harness of [off, removed]) harness.frame({ currentSeconds: 2.5, currentBeat: 5 });
    // A lane of four beats at hi-speed 2.
    expect(readouts(off)).toEqual([240, 120, 240, 240, 500]);
    expect(readouts(removed)).toEqual([120, 120, 120, 120, 1000]);
    for (const op of [BEATORAJA_OP.HAS_BPMCHANGE, BEATORAJA_OP.HAS_BPMSTOP]) {
      expect(off.bridge.hasOp(op)).toBe(true);
      expect(removed.bridge.hasOp(op)).toBe(false);
    }
  });

  it('ends the notes on the beat the play has the last note at', () => {
    const harness = createHarness({ chart, scroll: { steadyBPM: 120 } });
    harness.frame({ currentSeconds: 2.5, currentBeat: 5 });
    expect(harness.bridge.getTimerStart(TIMER_ENDOFNOTE_1P)).toBeUndefined();
    harness.advance(500);
    harness.frame({ currentSeconds: 3, currentBeat: 6 });
    expect(harness.bridge.getTimerStart(TIMER_ENDOFNOTE_1P)).toBe(500);
  });
});

describe('BeatorajaPlayBridge — the path of a `#CONDITIONAL` play', () => {
  // The branch taken doubles the tempo from beat 4 on, scrolls at half the rate and ends the notes at beat 6.
  const chart = parseBMS(['#BPM 120', '#00011:01', '#00211:01'].join('\n'));
  const path = parseBMS(
    ['#BPM 120', '#BPM01 240', '#SCROLL01 0.5', '#00011:01', '#00108:01', '#001SC:01', '#00111:0001'].join('\n'),
  );
  const { MAINBPM, MINBPM, MAXBPM, NOWBPM, DURATION } = BEATORAJA_NUM;

  it('takes the current BPM and the note duration from the path, and the main BPM from the chart', () => {
    const { bridge, frame } = createHarness({ chart, scroll: scrollOf(chart) });
    const read = (ids: readonly number[]) => ids.map((id) => bridge.resolveNumberValue(id));
    frame({ currentSeconds: 2.5, currentBeat: 6 });
    // A lane of four beats at hi-speed 2.
    expect(read([NOWBPM, DURATION])).toEqual([120, 1000]);
    bridge.followPath(resolvePlayed(path), scrollOf(path));
    frame({ currentSeconds: 1.5, currentBeat: 3 });
    expect(read([NOWBPM, DURATION])).toEqual([120, 1000]);
    frame({ currentSeconds: 2.25, currentBeat: 5 });
    // Twice the tempo at half the scroll rate.
    expect(read([NOWBPM, DURATION])).toEqual([240, 1000]);
    expect(read([MAINBPM, MINBPM, MAXBPM])).toEqual([120, 120, 120]);
    bridge.followPath(resolvePlayed(chart), scrollOf(chart));
    frame({ currentSeconds: 2.5, currentBeat: 5 });
    expect(read([NOWBPM, DURATION])).toEqual([120, 1000]);
  });

  it('ends the notes at the last note of the path', () => {
    const harness = createHarness({ chart, scroll: scrollOf(chart) });
    harness.bridge.followPath(resolvePlayed(path), scrollOf(path));
    harness.advance(500);
    harness.frame({ currentSeconds: 2.4, currentBeat: 5.6 });
    expect(harness.bridge.getTimerStart(TIMER_ENDOFNOTE_1P)).toBeUndefined();
    harness.advance(500);
    harness.frame({ currentSeconds: 2.5, currentBeat: 6 });
    expect(harness.bridge.getTimerStart(TIMER_ENDOFNOTE_1P)).toBe(1000);
  });

  it("ends each player's notes at the last note of their own branches", () => {
    const sides = parseBMS(['#BPM 120', '#00011:01', '#00111:01', '#00021:01', '#00321:01'].join('\n'));
    const harness = createHarness({ chartPlayVariant: '14', chart: sides, scroll: scrollOf(sides) });
    // The 1P player's branch has the 2P side end at beat 12, the branch the 2P player took at beat 8.
    const second = parseBMS(['#BPM 120', '#00021:01', '#00221:01'].join('\n'));
    harness.bridge.followPath(resolvePlayed(sides, '14'), scrollOf(sides), resolvePlayed(second, '14'));
    const ends = () => [TIMER_ENDOFNOTE_1P, TIMER_ENDOFNOTE_2P].map((id) => harness.bridge.getTimerStart(id));
    harness.advance(500);
    harness.frame({ currentSeconds: 2, currentBeat: 4 });
    expect(ends()).toEqual([500, undefined]);
    harness.advance(500);
    harness.frame({ currentSeconds: 4, currentBeat: 8 });
    expect(ends()).toEqual([500, 1000]);
  });

  it('never ends the notes of a player whose branches have none', () => {
    const sides = parseBMS(['#BPM 120', '#00011:01', '#00121:01'].join('\n'));
    const harness = createHarness({ chartPlayVariant: '14', chart: sides, scroll: scrollOf(sides) });
    harness.bridge.followPath(
      resolvePlayed(sides, '14'),
      scrollOf(sides),
      resolvePlayed({ ...sides, events: [] }, '14'),
    );
    harness.frame({ currentSeconds: 4, currentBeat: 8 });
    expect(harness.bridge.getTimerStart(TIMER_ENDOFNOTE_2P)).toBeUndefined();
  });
});

describe('BeatorajaPlayBridge — white and green numbers on a chart that scrolls', () => {
  // 120 BPM, a measure every two seconds: SCROLL 0.5, 0, -1 and 0.5 again, then SPEED from 1 at 8 s to 2 at 10 s.
  const chart = parseBMS(
    [
      '#BPM 120',
      '#SCROLL01 0.5',
      '#SCROLL02 0',
      '#SCROLL03 -1',
      '#SPEED01 1',
      '#SPEED02 2',
      '#00111:01',
      '#001SC:01',
      '#002SC:02',
      '#003SC:03',
      '#004SC:01',
      '#004SP:01',
      '#005SP:02',
      '#00611:01',
    ].join('\n'),
  );
  const { DURATION, DURATION_GREEN, DURATION_LANECOVER_ON } = BEATORAJA_NUM;
  const whiteNumbers = (options: ConstructorParameters<typeof PlaySession>[0]) => {
    const play = new PlaySession({ judgeRuleset: 'beatoraja', ...options });
    play.chart = {
      id: 'scroll',
      sourceId: 'scroll',
      sourceLabel: 'Scroll',
      sourceKind: 'directory',
      chartPath: 'scroll.bms',
      directoryLabel: '',
      fileLabel: 'scroll.bms',
      title: 'Scroll',
      totalNotes: 2,
      chart,
    };
    prepareChart(play, play.chart);
    const harness = createHarness({ chart, scroll: resolveBeatorajaPlayScroll(chart, play) });
    return [1, 3, 5, 7, 9, 11].map((currentSeconds) => {
      harness.frame({ currentSeconds, currentBeat: currentSeconds * 2 });
      const white = harness.bridge.resolveNumberValue(DURATION)!;
      expect(harness.bridge.resolveNumberValue(DURATION_GREEN)).toBe(Math.trunc((white * 3) / 5));
      expect(harness.bridge.resolveNumberValue(DURATION_LANECOVER_ON)).toBe(1000);
      return white;
    });
  };

  it('follows the SCROLL and SPEED in effect, 0 while the chart stands still or runs backwards', () => {
    // A lane of four beats at hi-speed 2 is 1000 ms.
    expect(whiteNumbers({})).toEqual([1000, 2000, 0, 0, 1333, 1000]);
  });

  it('drops the SCROLL that scroll REMOVE removes, and keeps the SPEED as beatoraja does', () => {
    expect(whiteNumbers({ scrollModifier: 'REMOVE' })).toEqual([1000, 1000, 1000, 1000, 667, 500]);
  });

  it('leaves SPEED out while Visual CONSTANT draws the lane', () => {
    expect(whiteNumbers({ visualConstant: true })).toEqual([1000, 2000, 0, 0, 2000, 2000]);
  });

  it('stays at the time of 150 BPM under HS-FIX CONSTANT', () => {
    expect(whiteNumbers({ hsFix: 'CONSTANT' })).toEqual([800, 800, 800, 800, 800, 800]);
  });
});

describe('what the play reads of the player', () => {
  const player = {
    playerName: 'DJ TEST',
    record: { lamp: 'HARD' as const, exScore: 150, missCount: 12, maxCombo: 88, playCount: 3 },
    heldButtons: { start: true, select: false },
    volumes: { key: 0.5, bgm: 0.25 },
  };

  it('compares with the best record, and gives it to Lua', () => {
    const { bridge, state } = createHarness();
    expect(bridge.resolveBestRecord()).toBeUndefined();
    bridge.update({ nowMs: 0, state: state(), events: [], ...player });
    expect(bridge.resolveNumberValue(BEATORAJA_NUM.HIGHSCORE)).toBe(150);
    expect(bridge.resolveBestRecord()).toEqual({ clear: 6, missCount: 12, maxCombo: 88, playCount: 3 });
  });

  it('reads the volumes, the system one whole, and START and SELECT', () => {
    const { bridge, state } = createHarness();
    expect(bridge.resolveHeldButtons()).toEqual({ start: false, select: false });
    bridge.update({ nowMs: 0, state: state(), events: [], ...player });
    expect([17, 18, 19].map((type) => bridge.resolveSliderValue(type))).toEqual([1, 0.5, 0.25]);
    expect(bridge.resolveHeldButtons()).toEqual({ start: true, select: false });
    expect(bridge.hasOp(BEATORAJA_OP.LANECOVER1_CHANGING)).toBe(true);
    bridge.update({ nowMs: 10, state: state(), events: [], ...player, heldButtons: { start: false, select: false } });
    expect(bridge.hasOp(BEATORAJA_OP.LANECOVER1_CHANGING)).toBe(false);
  });

  it('reads the inputs of the lanes held', () => {
    const { bridge, state } = createHarness();
    const press = (channel: string, held: boolean): PlayViewEvent =>
      ({ kind: 'lane', channel, action: held ? 'press' : 'release', atMs: 0 }) as PlayViewEvent;
    bridge.update({ nowMs: 0, state: state(), events: [press('11', true), press('16', true)] });
    expect([0, 1, 7, 8].map((index) => bridge.isInputHeld(index))).toEqual([true, false, true, true]);
    bridge.update({ nowMs: 10, state: state(), events: [press('11', false)] });
    expect([0, 7].map((index) => bridge.isInputHeld(index))).toEqual([false, true]);
  });
});

describe('BeatorajaPlayBridge — what the host tells', () => {
  const update = (
    bridge: BeatorajaPlayBridge,
    frame: Partial<Parameters<BeatorajaPlayBridge['update']>[0]>,
  ): ReturnType<BeatorajaPlayBridge['update']> =>
    bridge.update({ nowMs: 0, state: createPlayState({ totalSeconds: 100 }), events: [], ...frame });

  it('is offline until a ranking is read, and reads the totals, the hashes and the app', () => {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const online = (ctx: { readonly activeOps: ReadonlySet<number> }) => [50, 51].filter((op) => ctx.activeOps.has(op));
    expect(online(update(bridge, {}))).toEqual([50]);
    const hostFacts = {
      app: { version: 'APP 1.0' },
      hashes: { md5: 'aa' },
      playerTotals: { ...EMPTY_PLAYER_TOTALS, plays: 12, clears: 7 },
      ranking: { state: 'waiting' },
    } as const;
    expect(online(update(bridge, { hostFacts }))).toEqual([51]);
    expect([30, 31, 32].map((id) => bridge.resolveNumberValue(id))).toEqual([12, 7, 5]);
    expect(online(update(bridge, { hostFacts: { ...hostFacts, ranking: { state: 'offline' } } }))).toEqual([50]);
  });

  it('tells a chart with a text file from one without, whatever text its notes show', () => {
    const { bridge } = createHarness({ chart: parseBMS('#BPM 120\n#TEXT01 hello\n#00111:01\n#00199:01') });
    const text = (ctx: { readonly activeOps: ReadonlySet<number> }) => [174, 175].filter((op) => ctx.activeOps.has(op));
    expect(text(update(bridge, {}))).toEqual([]);
    expect(text(update(bridge, { hostFacts: { readme: true } }))).toEqual([175]);
    expect(text(update(bridge, { hostFacts: { readme: false } }))).toEqual([174]);
  });

  it('paces the difference to the best score by its course, or by a share of it', () => {
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const engine = engineOf({
      currentSeconds: 1,
      judgedNoteCount: 50,
      summary: { total: 100, perfect: 40, great: 10, exScore: 90 },
    });
    const state = reducePlayState(createPlayState({ totalSeconds: 100 }), {
      type: 'frame',
      frame: { totalSeconds: 100, summary: { exScore: 90 } },
    });
    update(bridge, { engine, state, scoreTargets: { bestEXScore: 150 } });
    expect(bridge.resolveNumberValue(152)).toBe(90 - 75);
    update(bridge, { engine, state, scoreTargets: { bestEXScore: 150, bestPaceEXScore: 60 } });
    expect(bridge.resolveNumberValue(152)).toBe(90 - 60);
  });
});
