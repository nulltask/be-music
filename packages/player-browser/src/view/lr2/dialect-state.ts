/**
 * What a skin of beatoraja's LR2 dialect (`LR2Skin.dialect`) reads of a scene. beatoraja keeps most of LR2's ids and
 * adds its own (the FAST / SLOW counts, the visible time, the gauge's decimals, the lamps, …). Some it keeps mean
 * something else: number 71 is LR2's best EX score and, on a beatoraja result, the play's; an option's button lists the
 * choices in beatoraja's order. So beatoraja's resolvers answer the numbers and the buttons first, from the inputs the
 * beatoraja screens read, and LR2's state what they leave open. Most ops and all texts the two share mean the same, and
 * LR2's state answers those; beatoraja answers the shared ops it lights by a rule of its own.
 */

import { OFFSET_LANECOVER, type BeatorajaGaugeState } from '@be-music/skin-beatoraja';
import {
  beatorajaClearLampOp,
  beatorajaLaneJudgeRef,
  beatorajaPlannedPlayStyle,
  resolveBeatorajaAssignedLane,
  resolveBeatorajaDecideNumber,
  resolveBeatorajaDecideOps,
  resolveBeatorajaResultGaugeGraph,
  resolveBeatorajaResultGaugeState,
  resolveBeatorajaResultNumber,
  resolveBeatorajaResultReplayOps,
  resolveBeatorajaResultText,
  resolveBMZIndex,
  resolveBMZNumber,
  resolveBMZOps,
  resolveBMZText,
  type BeatorajaDecideInput,
  type BeatorajaLaneMove,
  type BeatorajaSelectRecord,
} from '@be-music/skin-beatoraja/scene';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { ClearLamp } from '@be-music/player-engine/ruleset';
import { resolveLibraryChartPlayVariant, type LibraryChart, type LibraryEntry } from '@be-music/player-scene-model';
import type { LR2Skin, LR2SkinOffset } from '@be-music/skin-lr2';
import { LR2_OP } from '@be-music/skin-lr2/ids';
import type { LR2SceneState } from '@be-music/skin-lr2/state';
import {
  computeBeatorajaBPMGraph,
  computeBeatorajaShownBPMGraph,
  type BeatorajaBPMGraph,
} from '../../chart/beatoraja/bpm-graph.ts';
import {
  computeBeatorajaChartNoteDistribution,
  type BeatorajaChartNoteDistribution,
} from '../../chart/beatoraja/note-distribution.ts';
import { resolveShownChart, resolveShownChartMainBPM } from '../../chart/main-bpm.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import { resolvePreparedLaneMoves, type PreparedLaneNotes } from '../beatoraja/play/lane-moves.ts';
import {
  resolveBeatorajaPlayedChart,
  resolveBeatorajaPlayScroll,
  type BeatorajaPreparedScroll,
} from '../beatoraja/play/scroll-placement.ts';
import { BeatorajaPlayBridge } from '../beatoraja/play-bridge.ts';
import {
  beatorajaPlayBridgeFrame,
  beatorajaPlayBridgeStart,
  type BeatorajaPlayBridgeSource,
} from '../beatoraja/play-bridge-frame.ts';
import { resolveBeatorajaOptionRef } from '../beatoraja/option-refs.ts';
import { resolveResultAssignedLane } from '../beatoraja/result-lanes.ts';
import { readBeatorajaResult, type BeatorajaResultReading } from '../beatoraja/result-view.ts';
import { readBMZDecideFacts } from '../beatoraja/bmz-scene-facts.ts';
import { beatorajaHostInputs } from '../beatoraja/host-inputs.ts';
import { FrameRate, readScreenClock, showsChartBGA } from '../beatoraja/screen-clock.ts';
import { resolveBeatorajaChartText } from '../beatoraja/scene-frame.ts';
import { resolveBeatorajaSelectButton, type BeatorajaListOptions } from '../beatoraja/select/buttons.ts';
import { selectChartFacts } from '../beatoraja/select/chart-facts.ts';
import { FolderStatusCache } from '../beatoraja/select/folder-status.ts';
import { BeatorajaSelectSkinState } from '../beatoraja/select/skin-state.ts';
import { beatorajaVolumesOf } from '../beatoraja/volumes.ts';
import type { PlayfieldRuntime } from '../shared/playfield/context.ts';
import type { LR2DialectChartSources } from './dialect-charts.ts';
import type { DecideFrame, PlayFrame, ResultFrame, SelectFrame, SelectIntent, SelectRecords } from '../types.ts';

/** beatoraja's answers for a scene. `undefined` leaves an id undrawn. */
export interface BeatorajaIdReader {
  readonly ops: Iterable<number>;
  number(id: number): number | undefined;
  text(id: number): string | undefined;
  /** The cell of a button that shows an option or a lamp, or the picture of an image set. */
  button(type: number): number | undefined;
  /** How far a slider is (0..1), where beatoraja has it otherwise than LR2. */
  slider?(type: number): number | undefined;
}

const LR2_OPS: ReadonlySet<number> = new Set<number>(Object.values(LR2_OP));

/**
 * The shared ops beatoraja lights by a rule of its own (`BooleanPropertyFactory`), first and last of each run: whatever
 * LR2's state says of them does not hold on a skin of its dialect.
 */
const BEATORAJA_RULED_OPS: ReadonlyArray<readonly [first: number, last: number]> = [
  // Whether the play may better the record's score (60 / 61), and its clear with it (62). LR2's 62 is a gauge's.
  [LR2_OP.SCORE_SAVE_OFF, LR2_OP.CLEAR_SAVE_OFF],
  // The rank of the score so far. 220-227 light every rank the score reaches, F included, which LR2 leaves out.
  [LR2_OP.RANK_1P_AAA, LR2_OP.RANK_1P_F],
  [LR2_OP.RANK_SECURED_AAA, LR2_OP.RANK_SECURED_F],
  // The gauge's range, as a share of the most it holds, and of a play alone.
  [LR2_OP.GAUGE_1P_0_9, LR2_OP.GAUGE_1P_100],
  // START or SELECT held, and SUDDEN+ on. LR2's 271 is the lane cover of the 2P side moving.
  [LR2_OP.LANE_COVER_CHANGING_1P, LR2_OP.LANE_COVER_CHANGING_2P],
  [LR2_OP.RESULT_RANK_AAA, LR2_OP.RESULT_RANK_0],
  // The record from before the run. A first play has a record of rank F, and beats its BP and its rate; LR2 lights
  // neither without a record.
  [LR2_OP.PREVIOUS_RANK_AAA, LR2_OP.PREVIOUS_RANK_F],
  [LR2_OP.SCORE_UPDATED, LR2_OP.RANK_UPDATED],
  [LR2_OP.UPDATED_RANK_AAA, LR2_OP.UPDATED_RANK_F],
  // Against the target, and none of the three without one.
  [LR2_OP.RESULT_WIN, LR2_OP.RESULT_DRAW],
  // 400 is CONSTANT; LR2's key-config pages, which its result lights by the key mode.
  [LR2_OP.KEY_CONFIG_7_14, LR2_OP.KEY_CONFIG_5_10],
  // The ranking of the bar and whether it has a rival, on select alone: 606 is lit wherever none has been read, on a
  // folder and offline too, and beatoraja has no op for a ranking that is loading or loaded.
  [LR2_OP.IR_NONE, LR2_OP.IR_BUSY],
  [LR2_OP.RIVAL_SCORE_NONE, LR2_OP.RIVAL_SCORE_SHOWN],
];

function isBeatorajaRuledOp(op: number): boolean {
  return BEATORAJA_RULED_OPS.some(([first, last]) => op >= first && op <= last);
}

/** The last of the panel buttons (1-9), which LR2's actions answer. */
const LAST_PANEL_BUTTON = 9;

/**
 * What a click on a button of a dialect skin asks for as beatoraja's (`resolveBeatorajaSelectButton`), or `undefined`
 * for a button LR2's actions answer. An option steps through beatoraja's choices, the ones its cells show.
 */
export function beatorajaButtonIntents(
  type: number,
  direction: 1 | -1,
  frame: Pick<SelectFrame, 'entries' | 'cursor' | 'playOptions'> & {
    readonly browse: { readonly list: BeatorajaListOptions };
  },
): readonly SelectIntent[] | undefined {
  return type <= LAST_PANEL_BUTTON ? undefined : resolveBeatorajaSelectButton(type, direction, frame);
}

/** `state` as a skin of beatoraja's dialect reads it: see the module comment. */
export function withBeatorajaIds<State extends LR2SceneState & { button(type: number): number | undefined }>(
  state: State,
  beatoraja: BeatorajaIdReader,
): State {
  const ops = new Set<number>();
  for (const op of state.ops) if (!isBeatorajaRuledOp(op)) ops.add(op);
  for (const op of beatoraja.ops) if (!LR2_OPS.has(op) || isBeatorajaRuledOp(op)) ops.add(op);
  return {
    ...state,
    ops,
    number: (num: number) => beatoraja.number(num) ?? state.number(num),
    text: (st: number) => state.text(st) ?? beatoraja.text(st),
    button: (type: number) => beatoraja.button(type) ?? state.button(type),
    ...(beatoraja.slider !== undefined
      ? { slider: (type: number) => beatoraja.slider?.(type) ?? state.slider(type) }
      : {}),
  };
}

/** beatoraja's ids on the decide screen. */
export function readDecideIds(frame: DecideFrame, frameRate: FrameRate): BeatorajaIdReader {
  frameRate.tick(frame.clock.nowMs);
  const { chart, playChart, playOptions } = frame;
  const { online, playerTotals, host } = beatorajaHostInputs(frame.chartFacts, frame.playerName);
  const input: BeatorajaDecideInput = {
    chart,
    online,
    ...(playerTotals !== undefined ? { playerTotals } : {}),
    facts: selectChartFacts(chart),
    bga: showsChartBGA(playOptions.bga, playOptions.autoPlay),
    playConfig: playOptions,
    ...readScreenClock(frameRate),
    get mainBPM() {
      return resolveShownChartMainBPM(playChart, chart.chartPath);
    },
    progress: frame.progress ?? 1,
    volumes: beatorajaVolumesOf(frame.volumes),
    savesScore: frame.savesScore,
    playStyle: beatorajaPlannedPlayStyle(resolveLibraryChartPlayVariant(chart), playOptions.battleMode),
  };
  const bmz = readBMZDecideFacts(frame);
  return {
    ops: [...resolveBeatorajaDecideOps(input), ...resolveBMZOps(bmz)],
    number: (id) => resolveBeatorajaDecideNumber(id, input) ?? resolveBMZNumber(id, bmz),
    text: (id) =>
      resolveBMZText(id, bmz) ??
      resolveBeatorajaChartText(id, { chart, skin: {}, playOptions, hostFacts: frame.chartFacts, host }),
    button: (type) => resolveBeatorajaOptionRef(type, { chart: playChart, playOptions }) ?? resolveBMZIndex(type, bmz),
  };
}

/** beatoraja's ids on the result screen; what it works out of a result is kept while the result stays. */
export class ResultIds {
  private readonly skin: Pick<LR2Skin, 'name'>;
  private readonly frameRate = new FrameRate();
  private reading: BeatorajaResultReading | undefined;
  /** What the skin's graphs show: the chart as played, and the play's judgments. */
  public readonly charts: LR2DialectChartSources = {
    resolveNoteDistribution: () => this.reading?.distribution,
    resolveBPMGraphData: () => this.reading?.bpmGraph,
    resolveJudgeStateBuckets: (type) => this.reading?.judgeStates?.graph(type),
    resolveTimingDistribution: () => {
      const { timingDistribution: distribution, result } = this.reading ?? {};
      return distribution !== undefined ? { distribution, windows: result?.judgeWindows } : undefined;
    },
    resolveGaugeGraph: (side) => {
      const { input, result } = this.reading ?? {};
      if (input === undefined || side === '1P') return input && resolveBeatorajaResultGaugeGraph(input);
      const second = result?.secondPlayer;
      return second && resolveBeatorajaResultGaugeGraph({ ...input, result: second });
    },
  };

  public constructor(skin: Pick<LR2Skin, 'name'>) {
    this.skin = skin;
  }

  /** The final gauge as beatoraja's gauge draws it, in the frame {@link read} last. */
  public get gauge(): BeatorajaGaugeState | undefined {
    return this.reading && resolveBeatorajaResultGaugeState(this.reading.input);
  }

  public read(frame: ResultFrame): BeatorajaIdReader {
    this.frameRate.tick(frame.clock.nowMs);
    const { result, playChart, chartFacts, previousBest, playerName } = frame;
    const kept = this.reading;
    const reading =
      kept !== undefined &&
      kept.result === result &&
      kept.playChart === playChart &&
      kept.player.chartFacts === chartFacts &&
      kept.player.previousBest === previousBest &&
      kept.player.playerName === playerName
        ? kept
        : readBeatorajaResult(result, playChart, { name: this.skin.name }, frame);
    this.reading = reading;
    const input = Object.assign(reading.input, readScreenClock(this.frameRate), {
      ranking: frame.ranking,
      volumes: beatorajaVolumesOf(frame.volumes),
    });
    return {
      ops: [...reading.ops, ...reading.bmzOps, ...resolveBeatorajaResultReplayOps(frame.replaySlots ?? [])],
      number: (id) => resolveBeatorajaResultNumber(id, input) ?? resolveBMZNumber(id, reading.bmz),
      text: (id) => resolveBMZText(id, reading.bmz) ?? resolveBeatorajaResultText(id, input),
      button: (type) =>
        resolveBeatorajaOptionRef(type, {
          ...(playChart !== undefined ? { chart: playChart } : {}),
          ...(result.playOptions !== undefined ? { playOptions: result.playOptions } : {}),
          lamp: result.lamp,
          previousLamp: input.previousBest?.lamp ?? 'NO_PLAY',
        }) ??
        resolveResultAssignedLane(type, result) ??
        resolveBMZIndex(type, reading.bmz),
    };
  }
}

/** The best record of a chart or course bar. */
function recordOf(
  records: SelectRecords,
  entry: LibraryEntry,
): (BeatorajaSelectRecord & { readonly lamp: ClearLamp }) | undefined {
  if (entry.kind === 'chart') return records.chart(entry.chart);
  return entry.kind === 'course' ? records.course(entry.course) : undefined;
}

/** beatoraja's ids on the select screen. */
export class SelectIds {
  private readonly frameRate = new FrameRate();
  private readonly folderStatus = new FolderStatusCache();
  private readonly skin: Pick<LR2Skin, 'name'>;
  /** The chart under the cursor. */
  private focused: LibraryChart | undefined;
  // Kept by the parsed chart, which a Registry chart's entry takes another of once its file is read.
  private readonly distributions = new WeakMap<BeMusicJSON, BeatorajaChartNoteDistribution>();
  private readonly bpmGraphs = new WeakMap<BeMusicJSON, { readonly graph: BeatorajaBPMGraph | undefined }>();
  /** What the skin's graphs show: the chart under the cursor, and nothing on another bar. */
  public readonly charts: LR2DialectChartSources = {
    resolveNoteDistribution: () => this.focusedDistribution(),
    resolveBPMGraphData: () => this.focusedBPMGraph(),
  };

  public constructor(skin: Pick<LR2Skin, 'name'>) {
    this.skin = skin;
  }

  public read(frame: SelectFrame): BeatorajaIdReader {
    this.frameRate.tick(frame.clock.nowMs);
    const { browse, records } = frame;
    const focused = frame.entries[frame.cursor];
    this.focused = focused?.kind === 'chart' ? focused.chart : undefined;
    const state = new BeatorajaSelectSkinState({
      options: { skin: { name: this.skin.name } },
      playOptions: frame.playOptions,
      entries: frame.entries,
      currentIndex: frame.cursor,
      searchQuery: browse.searchText,
      list: browse.list,
      currentFolderLabel: () => browse.path.at(-1)?.label ?? '',
      lampOpOf: (entry) => {
        const lamp = recordOf(records, entry)?.lamp;
        return lamp !== undefined ? beatorajaClearLampOp(lamp) : undefined;
      },
      recordOf: (entry) => recordOf(records, entry),
      folderStatusOf: (folder) =>
        this.folderStatus.read(folder, browse.list.keysFilter, frame.revision, (chart) => records.chart(chart)),
      ...(frame.replaySlots !== undefined ? { replaySlots: frame.replaySlots } : {}),
      replayAutoSave: frame.replayAutoSave,
      volumes: frame.volumes,
      savesScore: frame.savesScore,
      ...(frame.panel !== undefined ? { panel: frame.panel } : {}),
      ...(frame.playerName !== undefined ? { playerName: frame.playerName } : {}),
      hostFacts: records.hostFacts?.(this.focused),
      readClock: () => readScreenClock(this.frameRate),
    });
    state.frameInput = state.selectInput();
    return {
      ops: state.computeActiveOps(),
      number: (id) => state.resolveSelectionNumber(id),
      text: (id) => state.resolveSelectionText(id),
      button: (type) => state.resolveSelectionRefValue(type),
    };
  }

  private focusedDistribution(): BeatorajaChartNoteDistribution | undefined {
    const { focused, distributions } = this;
    if (focused === undefined) return undefined;
    let distribution = distributions.get(focused.chart);
    if (distribution === undefined) {
      const resolved = resolveShownChart(focused.chart, focused.chartPath);
      if (resolved === undefined) return undefined;
      distribution = computeBeatorajaChartNoteDistribution(resolved);
      distributions.set(focused.chart, distribution);
    }
    return distribution;
  }

  private focusedBPMGraph(): BeatorajaBPMGraph | undefined {
    const { focused, bpmGraphs } = this;
    if (focused === undefined) return undefined;
    let kept = bpmGraphs.get(focused.chart);
    if (kept === undefined) {
      kept = { graph: computeBeatorajaShownBPMGraph(focused.chart, { chartPath: focused.chartPath }) };
      bpmGraphs.set(focused.chart, kept);
    }
    return kept.graph;
  }
}

/** The lane covers' slider types (`SLIDER_LANECOVER`, `SLIDER_LANECOVER2`). beatoraja's follow SUDDEN+ above the LIFT. */
const LANE_COVER_SLIDERS: ReadonlySet<number> = new Set([4, 5]);
/** `OFFSET_LANECOVER_2P`: outside a two-player play the 1P side's. */
const OFFSET_LANECOVER_2P = 6;

/** beatoraja's ids during a play, through the bridge the beatoraja play screen reads. */
export class PlayIds {
  private readonly bridge: BeatorajaPlayBridge;
  private readonly lanes: Pick<PlayfieldRuntime, 'chartPlayVariant'> & { readonly preparedChart?: PreparedLaneNotes };
  private laneMoves: readonly BeatorajaLaneMove[] | undefined;
  private current: BeatorajaRenderContext | undefined;
  /** What the skin's graphs show: the chart, where the play is in it, and the judgments so far. */
  public readonly charts: LR2DialectChartSources;

  /**
   * `judgePlates` is how many judgments the skin shows at once, `laneHeight` how tall its lanes are, which the covers
   * move along, and `bombJudge` the worst judgment that sets a bomb off.
   */
  public constructor(
    skin: Pick<LR2Skin, 'name'>,
    play: BeatorajaPlayBridgeSource &
      BeatorajaPreparedScroll &
      Pick<PlayfieldRuntime, 'chartPlayVariant' | 'footPedalChannel'> & {
        readonly preparedChart?: PreparedLaneNotes | undefined;
      },
    options: {
      readonly autoPlay: boolean;
      readonly judgePlates: number;
      readonly laneHeight?: number;
      readonly bombJudge?: number;
    },
  ) {
    this.lanes = play;
    const chart = play.resolvedChart ?? play.chart?.chart;
    const played = chart !== undefined ? resolveBeatorajaPlayedChart(chart, play) : undefined;
    const scroll = chart !== undefined ? resolveBeatorajaPlayScroll(chart, play) : undefined;
    let distribution: BeatorajaChartNoteDistribution | undefined;
    let bpmGraph: { readonly value: BeatorajaBPMGraph | undefined } | undefined;
    this.charts = {
      resolveNoteDistribution: () => {
        if (played === undefined) return undefined;
        distribution ??= computeBeatorajaChartNoteDistribution(played);
        return distribution;
      },
      resolveBPMGraphData: () => {
        if (played === undefined) return undefined;
        // The chart the engine plays has its scroll modifier applied.
        bpmGraph ??= { value: computeBeatorajaBPMGraph(play.resolvedPlayChart ?? played) };
        return bpmGraph.value;
      },
      resolveJudgeStateBuckets: (type) => this.bridge.resolveJudgeStateBuckets(type),
      resolveCurrentTimeMs: () => {
        const seconds = play.engineFrame?.currentSeconds;
        return seconds !== undefined && Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : undefined;
      },
      resolveTimingSamples: () => this.bridge.resolveTimingSamples(),
      resolveTimingJudgeWindows: () => this.bridge.resolveTimingJudgeWindows(),
    };
    this.bridge = new BeatorajaPlayBridge({
      ...beatorajaPlayBridgeStart(play, options.autoPlay),
      baseOps: new Set(),
      judgePlates: options.judgePlates,
      ...(options.laneHeight !== undefined ? { laneHeight: options.laneHeight } : {}),
      ...(options.bombJudge !== undefined ? { bombJudge: options.bombJudge } : {}),
      ...(played !== undefined && scroll !== undefined ? { chart: played, scroll } : {}),
      skinHeaderName: skin.name,
    });
  }

  /** Follows a frame of the play, and reads it. */
  public read(play: BeatorajaPlayBridgeSource, frame: PlayFrame, loaded: boolean): BeatorajaIdReader {
    this.current = this.bridge.update(beatorajaPlayBridgeFrame(play, frame, loaded));
    return {
      ops: this.current.activeOps,
      number: (id) => this.bridge.resolveNumberValue(id),
      text: (id) => this.bridge.resolveTextContent(id),
      button: (type) =>
        beatorajaLaneJudgeRef(type) !== undefined
          ? this.bridge.resolveRefValue(type)
          : (resolveBeatorajaOptionRef(type, {
              ...(play.resolvedChart !== undefined ? { chart: play.resolvedChart } : {}),
              playOptions: frame.playOptions,
            }) ??
            resolveBeatorajaAssignedLane(type, {
              playVariant: this.lanes.chartPlayVariant,
              playOptions: frame.playOptions,
              moves: () => this.resolveLaneMoves(frame.playOptions?.dpFlip === true),
            }) ??
            this.bridge.resolveBMZIndex(type)),
      slider: (type) => (LANE_COVER_SLIDERS.has(type) ? this.bridge.resolveSliderValue(type) : undefined),
    };
  }

  /** Whether the skin draws the chart's text itself. */
  public get drawsChartText(): boolean {
    return this.bridge.drawsChartText;
  }

  /** The play's timers and conditions in the frame {@link read} last; absent before the first. */
  public get frame(): BeatorajaRenderContext | undefined {
    return this.current;
  }

  /** What the lane options did to the notes, once they are prepared. */
  private resolveLaneMoves(flipped: boolean): readonly BeatorajaLaneMove[] {
    const { preparedChart, chartPlayVariant } = this.lanes;
    if (preparedChart?.notes === undefined) return [];
    this.laneMoves ??= resolvePreparedLaneMoves(preparedChart, chartPlayVariant, flipped);
    return this.laneMoves;
  }

  /** Takes how long the play motions of the skin's characters run (timers 900-907). */
  public setCharacterMotions(durationsMs: readonly number[]): void {
    this.bridge.setPmCharaMotionDurationsMs(durationsMs);
  }

  /** How far LIFT, SUDDEN+ and HIDDEN+ move what follows them, in the skin's pixels. */
  public coverOffset(id: number): LR2SkinOffset | undefined {
    return this.bridge.resolveOffset(id === OFFSET_LANECOVER_2P ? OFFSET_LANECOVER : id);
  }

  /** Joins a play that runs already, as {@link BeatorajaPlayBridge.joinRunning} does. */
  public joinRunning(atMs: number, chartStarted: boolean): void {
    this.bridge.joinRunning(atMs, chartStarted);
  }
}
