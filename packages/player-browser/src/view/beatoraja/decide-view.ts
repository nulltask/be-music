/**
 * The beatoraja family's decide screen: a beatoraja decide skin (`header.type` 6, `decide.json` / `decidemain.lua`)
 * drawn by `BeatorajaPlaySkinView`, its canvas fitted into the window. It draws the decide session's frames through the
 * scene mapping (`resolveBeatorajaDecideOps` / `Number` / `GraphValue` of `@be-music/skin-beatoraja/scene`, and the
 * song texts) and beatoraja's scene timers, which it reads off each frame ({@link resolveBeatorajaSceneTimers}): the
 * chart's texts, level and BPM, its difficulty ops, the course's texts and ops before one of its stages, the loading
 * bar, the main BPM and the BPM and note-kind graphs of the chart as the play will play it (`DecideFrame.playChart`)
 * and the chart's own images. The session times the screen from the skin's `scene`, `input` and `fadeout`
 * ({@link resolveBeatorajaDecideTiming}). As on beatoraja, the screen takes keys only.
 */

import { resolveBeatorajaOptionRef } from './option-refs.ts';
import { buildBaseOpSet, type BeatorajaLuaRuntimeContext, type BeatorajaSkin } from '@be-music/skin-beatoraja';
import {
  beatorajaPlannedPlayStyle,
  resolveBeatorajaDecideFloat,
  resolveBeatorajaDecideGraphValue,
  resolveBeatorajaDecideNumber,
  resolveBeatorajaDecideOps,
  resolveBMZIndex,
  resolveBMZNumber,
  resolveBMZOps,
  resolveBMZText,
  type BeatorajaDecideInput,
  type BMZFacts,
} from '@be-music/skin-beatoraja/scene';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveLibraryChartPlayVariant, type LibraryChart } from '@be-music/player-scene-model';
import type { Container } from 'pixi.js';
import { BeatorajaChartGraphs } from '../../chart/beatoraja/chart-graphs.ts';
import { resolveShownChart, resolveShownChartMainBPM } from '../../chart/main-bpm.ts';
import type { BrowserAssetSource } from '../../collection/types.ts';
import type { BeatorajaKit } from '../../host/family-kit.ts';
import { logger } from '../../logger.ts';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import { BeatorajaSkinLuaContext } from './skin-view/lua-context.ts';
import type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaSkinAudio } from '../../skin/beatoraja/audio.ts';
import type { DecideFrame, DecideIntent, DecideView, IntentSink, SceneViewTiming } from '../types.ts';
import {
  BeatorajaSkinStage,
  BeatorajaViewChartImages,
  beatorajaSceneNowMs,
  resolveBeatorajaFadeOutMs,
  resolveBeatorajaSceneTimers,
  resolveBeatorajaSkinTimingMs,
  resolveSkinCustomOffsets,
  resolveBeatorajaChartText,
} from './scene-frame.ts';
import { skinPropertyOps } from './bmz-buttons.ts';
import { readBMZDecideFacts } from './bmz-scene-facts.ts';
import { FrameRate, readScreenClock, showsChartBGA } from './screen-clock.ts';
import { beatorajaHostInputs, type BeatorajaHostInputs } from './host-inputs.ts';
import { beatorajaVolumeIntent, beatorajaVolumesOf } from './volumes.ts';
import { selectChartFacts } from './select/chart-facts.ts';

const log = logger('decide');

/**
 * How long a beatoraja decide screen shows before it moves on by itself, for a skin without `scene`: the 3000 ms of
 * `decidemain.lua` (beatoraja's `MusicDecide` moves on once `Skin.scene` has passed). Upstream's `JSONSkin.Skin.scene`
 * has no initializer (Java's 0, which moves on at once), but the reference skin authors one, so an unauthored skin falls
 * back to it, as the fade-out does (`DEFAULT_BEATORAJA_FADEOUT_MS`).
 */
export const BEATORAJA_DECIDE_DEFAULT_SCENE_MS = 3000;

/** When a beatoraja decide screen takes input, for a skin without `input`: the 500 ms of `decidemain.lua`. */
export const BEATORAJA_DECIDE_DEFAULT_INPUT_MS = 500;

/**
 * The decide skin's timing: input opens after its `input` (500 ms without one) and holds back Escape until then, as
 * beatoraja's `MusicDecide` does; the screen moves on by itself after its `scene` (3000 ms without one) and fades out
 * over its `fadeout` (500 ms without one).
 *
 * A `scene` of 0 (or less) moves on at once, before input opens, as upstream's does: `MusicDecide.render` starts the
 * fade-out once `nowtime > getSkin().getScene()` (`src/bms/player/beatoraja/decide/MusicDecide.java`, lines 46-50, at
 * exch-bms2/beatoraja c2ed5db1), and `input()` takes no key once the fade-out has started.
 */
export function resolveBeatorajaDecideTiming(
  skin: Pick<BeatorajaSkin, 'scene' | 'input' | 'fadeout'>,
): SceneViewTiming {
  return {
    inputDelayMs: Math.max(0, resolveBeatorajaSkinTimingMs(skin.input, BEATORAJA_DECIDE_DEFAULT_INPUT_MS)),
    autoAdvanceMs: Math.max(0, resolveBeatorajaSkinTimingMs(skin.scene, BEATORAJA_DECIDE_DEFAULT_SCENE_MS)),
    fadeOutMs: resolveBeatorajaFadeOutMs(skin.fadeout),
    escapeWaitsForInput: true,
  };
}

/**
 * The graphs a decide skin draws of the chart as the play will play it. The BPM graph is of the chart's own BPM ×
 * SCROLL: beatoraja applies a scroll modifier only once the play starts.
 */
interface ShownGraphs {
  readonly playChart: BeMusicJSON;
  readonly of: BeatorajaChartGraphs;
}

/** What a decide skin reads of the play about to start: its {@link DecideFrame} without the screen's own times. */
type BeatorajaDecideFacts = Omit<DecideFrame, 'clock' | 'inputOpenAtMs' | 'leaving'>;

/** The play a skin is loaded for ({@link createBeatorajaDecideLoadState}): what its {@link DecideFrame} will hold. */
export type BeatorajaDecideLoadInput = Omit<BeatorajaDecideFacts, 'progress'>;

/** {@link BeatorajaDecideFacts} as the scene mapping takes them. */
interface BeatorajaDecideReading {
  readonly facts: BeatorajaDecideFacts;
  readonly input: BeatorajaDecideInput;
  readonly hostInputs: BeatorajaHostInputs;
  /** What bmz-player's own ids read. */
  readonly bmz: BMZFacts;
  /** The ops lit, without the ones of the skin's options. */
  readonly ops: readonly number[];
  /** bmz-player's own ops lit, which give way to the skin's options. */
  readonly bmzOps: readonly number[];
}

function readBeatorajaDecide(facts: BeatorajaDecideFacts, frameRate: FrameRate): BeatorajaDecideReading {
  const { chart, playChart, playOptions, course } = facts;
  const hostInputs = beatorajaHostInputs(facts.chartFacts, facts.playerName);
  const input: BeatorajaDecideInput = {
    chart,
    facts: selectChartFacts(chart),
    bga: showsChartBGA(playOptions.bga, playOptions.autoPlay),
    playConfig: playOptions,
    online: hostInputs.online,
    ...(hostInputs.readme !== undefined ? { readme: hostInputs.readme } : {}),
    ...(hostInputs.playerTotals !== undefined ? { playerTotals: hostInputs.playerTotals } : {}),
    ...readScreenClock(frameRate),
    volumes: beatorajaVolumesOf(facts.volumes),
    savesScore: facts.savesScore,
    playStyle: beatorajaPlannedPlayStyle(resolveLibraryChartPlayVariant(chart), playOptions.battleMode),
    // Resolving the chart takes a while and few skins show the number, so it waits for one that does.
    get mainBPM(): number | undefined {
      return resolveShownChartMainBPM(playChart, chart.chartPath);
    },
    ...(course !== undefined ? { course } : {}),
    // Without the host's progress or an auto advance, nothing is loading: the play is ready.
    progress: facts.progress ?? 1,
  };
  const bmz = readBMZDecideFacts(facts);
  return { facts, input, hostInputs, bmz, ops: resolveBeatorajaDecideOps(input), bmzOps: resolveBMZOps(bmz) };
}

/**
 * How a skin reads the play `readingOf` gives by beatoraja's property ids; numbers and texts of it are `undefined`
 * before there is one.
 */
function decideSkinResolvers(
  readingOf: () => BeatorajaDecideReading | undefined,
  skinOf: () => Pick<BeatorajaSkin, 'name' | 'author'>,
): Pick<
  BeatorajaPlaySkinViewOptions,
  | 'resolveRefValue'
  | 'resolveTextContent'
  | 'resolveNumberValue'
  | 'resolveFloatValue'
  | 'resolveGraphValue'
  | 'resolveSliderValue'
> {
  const read = <T>(resolve: (input: BeatorajaDecideInput) => T): T | undefined => {
    const reading = readingOf();
    return reading !== undefined ? resolve(reading.input) : undefined;
  };
  const bmzOf = (): BMZFacts => readingOf()?.bmz ?? {};
  return {
    resolveRefValue: (ref) => {
      const { facts } = readingOf() ?? {};
      return (
        resolveBeatorajaOptionRef(
          ref,
          facts !== undefined ? { chart: facts.playChart, playOptions: facts.playOptions } : {},
        ) ??
        resolveBMZIndex(ref, bmzOf()) ??
        0
      );
    },
    resolveTextContent: (ref) => {
      const { facts, hostInputs } = readingOf() ?? {};
      return (
        resolveBMZText(ref, bmzOf()) ??
        resolveBeatorajaChartText(ref, {
          ...(facts !== undefined
            ? {
                chart: facts.chart,
                course: facts.course,
                playerName: facts.playerName,
                hostFacts: facts.chartFacts,
                host: hostInputs?.host,
                playOptions: facts.playOptions,
              }
            : {}),
          skin: skinOf(),
        })
      );
    },
    resolveNumberValue: (ref) =>
      read((input) => resolveBeatorajaDecideNumber(ref, input)) ?? resolveBMZNumber(ref, bmzOf()),
    resolveFloatValue: (id) => read((input) => resolveBeatorajaDecideFloat(id, input)),
    // beatoraja's graphs and sliders share their types.
    resolveGraphValue: (type) => read((input) => resolveBeatorajaDecideGraphValue(type, input)),
    resolveSliderValue: (type) => read((input) => resolveBeatorajaDecideGraphValue(type, input)),
  };
}

/**
 * What `main_state` reads of the play about to start while a decide skin's Lua `main()` runs, for the `state` of
 * `createBeatorajaSkinLoadContext`. beatoraja loads the skin with the chart chosen, so a skin can make a text of its
 * level and its table then (mz-select's decide skin does). The play reads as still loading. It reads values only: no
 * timer runs yet, and there is no event to start.
 */
export function createBeatorajaDecideLoadState(load: BeatorajaDecideLoadInput): BeatorajaLuaRuntimeContext {
  const reading = readBeatorajaDecide({ ...load, progress: 0 }, new FrameRate());
  const lua = new BeatorajaSkinLuaContext(
    decideSkinResolvers(
      () => reading,
      () => ({}),
    ),
  );
  const {
    setTimer: _setTimer,
    eventExec: _eventExec,
    screenSize: _screenSize,
    ...state
  } = lua.buildLuaRuntimeContext({
    activeOps: new Set([...reading.ops, ...reading.bmzOps]),
    getTimerStart: () => undefined,
    nowMs: 0,
  });
  return state;
}

export interface BeatorajaDecideViewOptions {
  /** The chart about to be played, whose images the view loads before its first frame. */
  readonly chart?: Pick<LibraryChart, 'chart' | 'chartPath'>;
  /** Where the chart's files are, for its `#STAGEFILE`, `#BACKBMP` and `#BANNER`; none load without one. */
  readonly source?: BrowserAssetSource;
  /** Where the skin's Lua sounds play (`main_state.audio_*`); they are silent without it. */
  readonly skinSounds?: BeatorajaSkinAudio;
}

/** The beatoraja decide view. See the module comment. */
export class BeatorajaDecideView implements DecideView {
  public readonly family = 'beatoraja' as const;
  public readonly timing: SceneViewTiming;
  private kit: BeatorajaKit;
  /** The player's custom offsets of the skin. */
  private offsets: ReturnType<typeof resolveSkinCustomOffsets>;
  private readonly options: BeatorajaDecideViewOptions;
  private readonly stage: BeatorajaSkinStage;
  /** What the skin reads of the frame being drawn; the skin view's resolvers read it. */
  private reading: BeatorajaDecideReading | undefined;
  private graphs: ShownGraphs | undefined;
  private readonly frameRate = new FrameRate();
  private baseOps: ReadonlySet<number> | undefined;
  private readonly propertyOps: ReadonlySet<number>;
  private readonly chartImages: BeatorajaViewChartImages;
  private host: PixiSceneHost | undefined;
  private emit: IntentSink<DecideIntent> | undefined;
  private disposed = false;

  public constructor(kit: BeatorajaKit, options: BeatorajaDecideViewOptions = {}) {
    this.kit = kit;
    this.offsets = resolveSkinCustomOffsets(kit.kit);
    this.options = options;
    this.chartImages = new BeatorajaViewChartImages(options.chart, options.source);
    const { skin, textures, fonts } = kit.kit;
    this.propertyOps = skinPropertyOps(skin);
    this.timing = resolveBeatorajaDecideTiming(skin);
    this.stage = new BeatorajaSkinStage(
      new BeatorajaPlaySkinView({
        skin,
        textures,
        ...decideSkinResolvers(
          () => this.reading,
          () => this.kit.kit.skin,
        ),
        resolveFontFamily: fonts !== undefined ? (id) => fonts.family(id) : undefined,
        resolveFontKind: fonts !== undefined ? (id) => fonts.kind(id) : undefined,
        resolveBPMGraphData: () => this.graphs?.of.bpmGraph,
        resolveNoteDistribution: () => this.graphs?.of.distribution,
        resolveJudgeStateBuckets: (type) => this.graphs?.of.judgeStates?.graph(type),
        chartImageProvider: (id) => this.chartImages.resolve(id),
        onSetRate: (id, value) => {
          const intent = beatorajaVolumeIntent(id, value);
          if (intent !== undefined) this.emit?.(intent);
        },
      }),
    );
  }

  public get root(): Container {
    return this.stage.root;
  }

  /**
   * Takes the player's settings for the skin; the next frame draws with them. A beatoraja skin is loaded with its
   * options, so another skin needs another view.
   */
  public updateKit(kit: BeatorajaKit): void {
    if (kit.kit.skin !== this.kit.kit.skin) {
      log.warn('a decide view keeps its skin; ignoring a kit of another skin');
      return;
    }
    this.kit = kit;
    this.offsets = resolveSkinCustomOffsets(kit.kit);
    this.baseOps = undefined;
  }

  /**
   * Gets ready to draw on `host`, once the chart's images have loaded (on the first attach), so the first frame shows
   * them. Of the clicks a beatoraja decide screen takes only those on the skin's sliders.
   */
  public async attach(host: PixiSceneHost, emit: IntentSink<DecideIntent>): Promise<void> {
    if (this.disposed) return;
    await this.chartImages.load();
    if (this.disposed) return;
    this.host = host;
    this.emit = emit;
  }

  public detach(): void {
    this.host = undefined;
    this.emit = undefined;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.detach();
    this.disposed = true;
    this.stage.dispose();
    this.chartImages.dispose();
  }

  public getStageInfo(): { container: Container; width: number; height: number } {
    return this.stage.getStageInfo();
  }

  public draw(frame: DecideFrame): void {
    const host = this.host;
    if (host === undefined || this.disposed) return;
    this.stage.fitTo(host);
    const { playChart } = frame;
    const { chartPath } = frame.chart;
    if (this.graphs?.playChart !== playChart) {
      this.graphs = { playChart, of: new BeatorajaChartGraphs(() => resolveShownChart(playChart, chartPath)) };
    }
    this.frameRate.tick(frame.clock.nowMs);
    const reading = readBeatorajaDecide(frame, this.frameRate);
    this.reading = reading;
    const timers = resolveBeatorajaSceneTimers(frame, 'input');
    const skinSounds = this.options.skinSounds;
    this.stage.view.update({
      activeOps: new Set([
        ...this.skinOptionOps(),
        ...reading.ops,
        ...reading.bmzOps.filter((op) => !this.propertyOps.has(op)),
      ]),
      // A timer that has not started reads `undefined`, which hides what is gated on it (the fade-out's black overlay).
      getTimerStart: (timerId) => timers.get(timerId),
      nowMs: beatorajaSceneNowMs(frame.clock),
      mousePosition: this.stage.pointer,
      input: this.stage.input,
      resolveOffset: (id) => this.offsets.get(id),
      audioPlay: skinSounds === undefined ? undefined : (path, volume) => skinSounds.play(path, volume),
      audioLoop: skinSounds === undefined ? undefined : (path, volume) => skinSounds.loop(path, volume),
      audioStop: skinSounds === undefined ? undefined : (path) => skinSounds.stop(path),
    });
  }

  /** The ops of the player's picks for the skin's options. */
  private skinOptionOps(): ReadonlySet<number> {
    this.baseOps ??= buildBaseOpSet(this.kit.kit.skinConfig?.option);
    return this.baseOps;
  }
}
