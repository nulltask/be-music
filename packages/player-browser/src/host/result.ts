/**
 * The host API for the result screen: `createResultScene(kit, options)` pairs the result session with the view of the
 * kit's family and returns the scene to show with `PixiSceneHost.setScene`.
 */

import type { SceneChartFacts } from '../collection/chart-facts.ts';
import { DOMResultView } from '../view/built-in/dom-view.ts';
import type { BeMusicJSON } from '@be-music/chart-source';
import type {
  ChartRanking,
  PlayResult,
  PlayRunKind,
  ReplaySlotState,
  SystemSoundSet,
} from '@be-music/player-scene-model';
import type { BeMusicChartBestRecord } from '@be-music/player-skin-sdk';
import type { BrowserAssetSource } from '../collection/types.ts';
import type { AudioService } from '../runtime/audio-service.ts';
import { ResultSession, type ResultGaugeGraph, type ResultSessionEvents } from '../session/result/result-session.ts';
import { resolveFamilyControlActions } from '../session/controls/control-actions.ts';
import type { SceneVolumeSettings } from '../session/scene-volumes.ts';
import { SessionScene, type SessionSceneOptions } from '../session/session-scene.ts';
import { logger } from '../logger.ts';
import { BeatorajaResultView, resolveBeatorajaResultTiming } from '../view/beatoraja/result-view.ts';
import { BUILT_IN_RESULT_TIMING, BuiltInResultView } from '../view/built-in/result-view.ts';
import { lr2ResultComparison, LR2ResultView, resolveLR2ResultTiming } from '../view/lr2/result-view.ts';
import { readLR2ResultSkin } from '../view/lr2/scene-skin.ts';
import type { ResultFrame, ResultIntent, ResultView, ResultViewTiming } from '../view/types.ts';
import type { ResultKit } from './family-kit.ts';
import { chartSoundsOf, loadChartSystemSounds, RESULT_CHART_SOUNDS } from '../chart/chart-system-sounds.ts';

const log = logger('result');

/**
 * The kits the result scene takes: a Be-Music Skin, an LR2 result skin (the course-result skin for a course run), or a
 * beatoraja theme's result entry (its course-result entry for a course run), loaded with `loadBeatorajaSceneKit`.
 */
export type ResultSceneKit = ResultKit;

export interface ResultSceneOptions extends SessionSceneOptions {
  /**
   * The play (or the course run) the screen shows. An LR2 or beatoraja skin shows the course of `result.course` (its
   * ops, numbers and texts): the course a stage belongs to, with the stage, or the course run.
   */
  readonly result: PlayResult;
  /**
   * Which play the result is of, when `result.run` does not say (a course stage's result): a course run plays the course
   * jingles, and only a single play or a NONSTOP run offers a quick retry.
   */
  readonly run?: PlayRunKind;
  /** Where the result's chart files are, for the images a skin shows and the chart's own result sounds. */
  readonly source?: BrowserAssetSource;
  /** Whether this is the chart's first play (no record before it), for the chart's first-play result sound. */
  readonly firstPlay?: boolean;
  /**
   * The chart as the play played it (its `#RANDOM` branches drawn), when the host has it: a beatoraja skin's BPM graph,
   * note kinds and TOTAL readout read it, and show nothing of the chart without it. A course run's result takes the
   * chart of the stage last played, as beatoraja's course result still holds that stage's song data.
   */
  readonly playChart?: BeMusicJSON;
  /**
   * What the player and the library had on the chart before this play (`resolveSceneChartFacts`): an LR2 or beatoraja
   * skin shows the best record, the folder's other charts and the text file's and replays' buttons from it.
   */
  readonly chartFacts?: SceneChartFacts;
  /**
   * The internet ranking the play was sent to, read every frame (the host sends it in the background): an LR2 or a
   * beatoraja skin shows the sending, the place and the players from it. `undefined` for a play not sent.
   */
  readonly ranking?: () => ChartRanking | undefined;
  /** The signed-in player's name, as a skin shows it. */
  readonly playerName?: string;
  /**
   * The player's volume settings, which a classic skin shows and its volume sliders change: `read` is asked every
   * frame, `set` when the player moves one. Without them a skin's volume sliders do nothing.
   */
  readonly volumes?: SceneVolumeSettings;
  /**
   * The player's best record on the chart (or the course) as it was before this play was counted, when there was one: a
   * beatoraja skin compares the run with it (numbers 150, 152 and 170-178, and the clear lamp image 371); the
   * record of `chartFacts` stands in without it. Read it before the play updates the record.
   */
  readonly previousBest?: BeMusicChartBestRecord;
  /** The theme's sounds: the screen plays its clear, fail or result jingle and stops it as it leaves. */
  readonly sounds: SystemSoundSet;
  /**
   * The host's audio service: the jingle plays through it, and so do a beatoraja skin's Lua sounds (`skinSounds`,
   * resolved against the theme's files set with `setTheme`), which stop as the screen leaves.
   */
  readonly audio: AudioService;
  /**
   * The replay slots of the chart (or the course), read every frame: a beatoraja skin shows them (ops 196-198 and
   * 1196-1204). Pair it with `on.saveReplay`.
   */
  readonly replaySlots?: () => readonly ReplaySlotState[];
  /**
   * The gauge graphs the screen steps through with the gauge graph key (beatoraja's CHANGE_GRAPH): the play's gauge
   * history under each gauge of its ruleset. Asked once, at the first step; without it the graph stays the play's own.
   */
  readonly gaugeGraphs?: () => readonly ResultGaugeGraph[];
  /**
   * Where the screen leads: `continue` when the player is done, `retry` to play the chart again (R). Without `retry`
   * the screen offers no quick retry. Each fires once per entry. `saveReplay` saves the play into a replay slot (keys
   * 1-4, a beatoraja skin's replay buttons).
   */
  readonly on: ResultSessionEvents;
}

/** The result screen as a scene. */
export interface ResultScene extends SessionScene<ResultFrame, ResultIntent> {
  readonly recordingEntranceMs: number;
  setRecordingHeld(held: boolean): void;
  /**
   * Takes the player's new settings for the kit's skin; the next frame draws with them. The scene keeps its family and
   * its skin: a kit of another family or skin is ignored.
   */
  updateKit(kit: ResultSceneKit): void;
}

/** A family's result view, and how it takes a new kit. */
interface FamilyResultView {
  readonly view: ResultView;
  updateKit(kit: ResultSceneKit): void;
}

/** The kit the scene draws with: an LR2 skin is read for the result shown. */
function sceneKitOf(kit: ResultSceneKit, options: ResultSceneOptions): ResultSceneKit {
  if (kit.family !== 'lr2') return kit;
  const { result, chartFacts } = options;
  const skin = readLR2ResultSkin(kit.skin, {
    ...chartFacts,
    result,
    ...(result.playOptions !== undefined ? { options: result.playOptions } : {}),
    ...lr2ResultComparison(kit.skin, options),
    ...(result.course !== undefined ? { course: result.course } : {}),
    ...(result.flipResult === true ? { flipResult: true } : {}),
  });
  return { ...kit, skin };
}

/** The skin timing of `kit`'s result view, which the session times the screen from. */
function resultTimingOf(kit: ResultSceneKit): ResultViewTiming {
  switch (kit.family) {
    case 'lr2':
      return resolveLR2ResultTiming(kit.skin);
    case 'beatoraja':
      return resolveBeatorajaResultTiming(kit.kit.skin);
    case 'built-in':
      return BUILT_IN_RESULT_TIMING;
  }
}

/**
 * The result view of `kit`'s family, reading the chart's files from `options.source`. A beatoraja skin's Lua sounds
 * play through the audio service as the session's, so they stop as the screen leaves.
 */
function createResultView(
  kit: ResultSceneKit,
  session: ResultSession,
  options: Pick<ResultSceneOptions, 'result' | 'source' | 'audio'>,
): FamilyResultView {
  const source = options.source !== undefined ? { source: options.source } : {};
  switch (kit.family) {
    case 'lr2': {
      const view = new LR2ResultView(kit, source);
      return {
        view,
        updateKit: (next) => (next.family === 'lr2' ? view.updateKit(next) : ignoreKit(next, 'lr2')),
      };
    }
    case 'beatoraja': {
      const view = new BeatorajaResultView(kit, {
        chart: options.result.chart,
        ...source,
        skinSounds: options.audio.skinSounds.owned(session),
      });
      return {
        view,
        updateKit: (next) => (next.family === 'beatoraja' ? view.updateKit(next) : ignoreKit(next, 'beatoraja')),
      };
    }
    case 'built-in': {
      const view = kit.skin.dom?.result ? new DOMResultView(kit) : new BuiltInResultView(kit, source);
      return {
        view,
        updateKit: (next) => (next.family === 'built-in' ? view.updateKit(next) : ignoreKit(next, 'built-in')),
      };
    }
  }
}

function ignoreKit(kit: ResultSceneKit, family: ResultSceneKit['family']): void {
  log.warn(`a ${family} result scene keeps its family; ignoring a ${kit.family} kit`);
}

class FamilyResultScene extends SessionScene<ResultFrame, ResultIntent> implements ResultScene {
  private readonly familyView: FamilyResultView;
  private readonly resultSession: ResultSession;
  public readonly recordingEntranceMs: number;

  public constructor(
    resultSession: ResultSession,
    familyView: FamilyResultView,
    options: SessionSceneOptions,
    recordingEntranceMs: number,
  ) {
    super(resultSession, familyView.view, options);
    this.familyView = familyView;
    this.resultSession = resultSession;
    this.recordingEntranceMs = recordingEntranceMs;
  }

  public updateKit(kit: ResultSceneKit): void {
    this.familyView.updateKit(kit);
  }

  public setRecordingHeld(held: boolean): void {
    this.resultSession.setRecordingHeld(held);
  }
}

/**
 * The result screen for `kit`: the session plays the result's jingle, steps the screen as the player presses and says
 * where it leads; the kit's family view draws it. Show it with `PixiSceneHost.setScene`, and dispose it once it is gone.
 */
export function createResultScene(loadedKit: ResultSceneKit, options: ResultSceneOptions): ResultScene {
  const kit = sceneKitOf(loadedKit, options);
  const timing = resultTimingOf(kit);
  const session = new ResultSession({
    result: options.result,
    actions: resolveFamilyControlActions(kit.family, options.controls),
    ...(options.run !== undefined ? { run: options.run } : {}),
    ...(options.playChart !== undefined ? { playChart: options.playChart } : {}),
    ...(options.chartFacts !== undefined ? { chartFacts: options.chartFacts } : {}),
    ...(options.ranking !== undefined ? { ranking: options.ranking } : {}),
    ...(options.playerName !== undefined ? { playerName: options.playerName } : {}),
    ...(options.volumes !== undefined ? { volumes: options.volumes } : {}),
    ...(options.previousBest !== undefined ? { previousBest: options.previousBest } : {}),
    sounds: options.sounds,
    ...chartSoundsOf(loadChartSystemSounds(options.result.chart, options.source, RESULT_CHART_SOUNDS)),
    ...(options.firstPlay !== undefined ? { firstPlay: options.firstPlay } : {}),
    audio: options.audio,
    timing,
    ...(options.replaySlots !== undefined ? { replaySlots: options.replaySlots } : {}),
    ...(options.gaugeGraphs !== undefined ? { gaugeGraphs: options.gaugeGraphs } : {}),
    on: options.on,
  });
  const entranceMs =
    kit.family === 'built-in'
      ? kit.effects === 'off'
        ? 0
        : Math.max(0, kit.skin.result.entranceMs ?? 0)
      : Math.max(timing.inputDelayMs, timing.graphs?.endMs ?? 0);
  return new FamilyResultScene(
    session,
    createResultView(kit, session, options),
    {
      ...(options.keyTarget !== undefined ? { keyTarget: options.keyTarget } : {}),
      ...(options.controls !== undefined ? { controls: options.controls } : {}),
      ...(options.now !== undefined ? { now: options.now } : {}),
    },
    entranceMs,
  );
}
