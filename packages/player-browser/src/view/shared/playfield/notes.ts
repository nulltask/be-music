import { chartDeclaredOptions } from '../../../chart/chart-declared-options.ts';
import { resolveConstantCutBeat } from '../../../chart/constant-cut.ts';
import { resolvePlayfieldConstantDurationMs } from './constant-duration.ts';
import { isFreeZoneNote, resolveFreeZoneEndBeat, resolveNoteDrawChannel } from '../../../chart/free-zone-lane.ts';
import { resolveConstantVisibility, resolveConstantAlpha } from '@be-music/player-scene-model';
import { resolveNoteDisplaySeconds } from '@be-music/player-scene-model';
import { resolveShownGuideKinds, showsAnyGuide } from '../../../chart/bpm-guide.ts';
import { renderBPMGuide } from '../bpm-guide.ts';
import { resolveSideLaneRuns } from './measure-line-runs.ts';
import { drawLabel } from '../../../stage/draw-label.ts';
/**
 * The notes of the shared playfield: walks the chart's notes, mines and invisible notes from the playhead under LR2's
 * or beatoraja's drawing rules (`note-draw-window.ts`) and draws each tap note, long note, mine and invisible-note
 * overlay with the theme's cell, the Be-Music Skin, or the default playfield's shape.
 */

import { findFirstIndexAtOrAfter } from '@be-music/shared-utils/core';
import type { TimedLandmineNote } from '@be-music/player-engine/display';
import {
  advanceDrawCursor,
  isDrawnAtTime,
  isLongNoteDrawnAtTime,
  isPastDrawWindow,
  resolveDrawBottom,
  resolveDrawY,
  resolveNoteDrawRules,
  resolveNoteDrawWindow,
  resolveReversedDrawClock,
  type NoteDrawWindow,
} from '../../../chart/note-draw-window.ts';
import { PIXELS_PER_BEAT } from '../../../stage/design.ts';
import { resolveLR2LaneIndex } from '@be-music/player-engine/lanes';
import { renderJudgeArea } from '../judge-area.ts';
import { resolveButtonColor } from '@be-music/player-skin-sdk';
import { resolvePlayLaneKind, resolvePlayLaneSide } from '../../../skin/be-music/play-lane.ts';
import { renderDefaultNote } from './default-playfield.ts';
import type { PlayfieldLaneRect } from '../../types.ts';
import type { PlayfieldContext, RuntimeNote } from './context.ts';
import { resolveHiddenNoteChannels } from './hidden-note-channels.ts';
import { resolveLaneDim } from './lane-brightness.ts';
import { resolveProcessedNoteAlpha } from './processed-note.ts';
import {
  LR2_SCREEN_HEIGHT,
  placeLR2ManiaNote,
  resolveLR2ManiaNoteIndexes,
  resolveLR2ManiaVisual,
  resolveLR2Nabeatsu,
  type LR2ManiaNotePlacement,
} from './lr2-mania-visual.ts';
import { drawFreeZoneBand } from '../../../skins/pixi-kit/free-zone-band.ts';
import { resolveDummyNoteAlpha } from './dummy-note.ts';
import { renderLongNote } from './long-notes.ts';
import { renderMeasureLines } from './measure-lines.ts';
import { renderMineNote } from './mines.ts';
import { isHitNoteGone, renderMissedNotes } from './missed-notes.ts';
import { hasChartNoteVisual, placeChartNoteVisual, type ChartNoteScreenVisual } from './chart-note-visual.ts';

/** A note's constant-mode opacity at its time. */
type AlphaAt = (eventSeconds: number) => number;
/** The scrolled distance in beats from the playhead to `toBeat`. */
type BeatDistance = (toBeat: number) => number;
/** Where a chart-authored HIDDEN / CHANGE-HS / CRAZY option puts a note, when the chart has one. */
type ChartVisualAt =
  | ((y: number, lane: PlayfieldLaneRect, channel: string, beat: number) => ChartNoteScreenVisual)
  | undefined;
/** Whether a note or mine is gone from the playfield this frame. */
type IsGone = (object: RuntimeNote | TimedLandmineNote) => boolean;
/** Where LR2's mania drawing options put a note, when any is on. */
type PlaceMania =
  | ((object: object, lane: PlayfieldLaneRect, laneIndex: number, y: number, yEnd?: number) => LR2ManiaNotePlacement)
  | undefined;

export function renderNotes(ctx: PlayfieldContext, seconds: number, height: number): void {
  const overscan = ctx.noteOverscan;
  ctx.noteLayerPool.begin();
  // AC 34's lane brightness: a black layer over each lane, under everything that scrolls on it.
  const laneDim = resolveLaneDim(ctx.playOptions?.laneBrightness);
  if (laneDim > 0) {
    for (const lane of ctx.play.laneX.values()) {
      ctx.noteLayerPool
        .acquireGraphics()
        .rect(lane.x, lane.top, lane.w, lane.bottom - lane.top)
        .fill({ color: 0x000000, alpha: laneDim });
    }
  }
  if (ctx.play.isIntroPlaying()) {
    // Intro period — the theme is sliding its frame chrome in. Notes and measure lines stay off-screen until the
    // playhead is live. The `noteLayerPool.end()` below hides every pooled child that the (skipped) draw passes
    // would have re-acquired.
    ctx.noteLayerPool.end();
    return;
  }
  const displaySeconds = resolveNoteDisplaySeconds(seconds, ctx.options.judgeTimingMs ?? 0);
  const currentBeat = ctx.play.currentBeat(displaySeconds);
  const constant = resolveConstantVisibility({
    enabled: ctx.options.visualConstant === true || chartDeclaredOptions(ctx.play.resolvedChart).constant,
    durationMs: resolvePlayfieldConstantDurationMs(ctx, seconds),
    fadeMs: ctx.options.constantFadeMs,
    noSpeed: ctx.play.playState.view.hiSpeed.locked,
  });
  const opacity = (eventSeconds: number) => resolveConstantAlpha(eventSeconds, displaySeconds, constant);
  // Chart-authored HIDDEN / CHANGE-HS / CRAZY (#843): each note's place, opacity, size and sway, from the engine frame.
  const chartOptions = ctx.play.engineFrame?.chartOptions;
  const chartVisual = hasChartNoteVisual(chartOptions)
    ? (y: number, lane: PlayfieldLaneRect, channel: string, beat: number): ChartNoteScreenVisual =>
        placeChartNoteVisual(chartOptions, {
          y,
          judgementY: lane.bottom,
          laneTopY: lane.top,
          laneWidth: lane.w,
          channel,
          beat,
          seconds: displaySeconds,
          combo: ctx.play.engineFrame?.summary?.combo,
        })
    : undefined;
  // The eased scroll factor, so a hi-speed change glides instead of making the notes jump.
  const pixelsPerBeat =
    (ctx.playfieldSkin.pixelsPerBeat ?? PIXELS_PER_BEAT) * ctx.play.scrollHiSpeed.valueAt(performance.now());
  let laneHeight = 1;
  for (const lane of ctx.play.laneX.values()) {
    laneHeight = Math.max(laneHeight, (lane.baseBottom ?? lane.bottom) - lane.top);
  }
  // Past an LR2 negative-BPM reversal the scroll runs back: object times are compared with the mirrored judge clock,
  // and what the playhead passed before the reversal stays passed.
  const reversal = ctx.play.engineFrame ? ctx.play.engineFrame.reversalActivation : ctx.play.timingResolver?.reversal;
  const drawClock = resolveReversedDrawClock(reversal, displaySeconds, currentBeat);
  const drawWindow = resolveNoteDrawWindow({
    rules: resolveNoteDrawRules(ctx.play.scrollMapper !== undefined && ctx.play.playState.view.hsFix !== 'CONSTANT'),
    currentBeat,
    nowSeconds: drawClock.nowSeconds,
    reachedBeat: drawClock.reachedBeat,
    mapper: ctx.play.scrollMapper,
    laneBeats: laneHeight / Math.max(Number.EPSILON, pixelsPerBeat),
    timelineBeats: ctx.play.laneTimelineBeats,
    overscanBeats: overscan / Math.max(Number.EPSILON, pixelsPerBeat),
    stageBottomY: height,
  });
  renderMeasureLines(ctx, drawWindow, pixelsPerBeat);
  // Note: the lane-bottom beat-pulse glow is drawn by the LR2 skin itself — the "rhythm timer" `#DST_IMAGE` at SRC y=2007
  // in the default 7-keys skin, anchored to timer 140. `elapsedSinceTimer(140)` remaps the chart's current fractional
  // beat to the 0..1000 ms keyframe window the LR2 skin's keyframe chain authored, so the glow flashes on every beat
  // regardless of BPM. The custom `renderBeatAura` we used to call here was duplicate visual noise and has been
  // removed. Distance integrator. With `#SCROLL` / `#SPEED` events present we let the mapper compute the integrated
  // distance; otherwise we fall back to a flat `(beat - currentBeat)` to skip the segment-walking overhead.
  const beatDistance = ctx.play.scrollMapper
    ? (toBeat: number): number => ctx.play.scrollMapper!.distanceBetween(currentBeat, toBeat)
    : (toBeat: number): number => toBeat - currentBeat;
  renderJudgeAreaAndGuides(ctx, drawWindow, beatDistance, pixelsPerBeat, displaySeconds, opacity);
  // Debug visualization — paint invisible / keysound notes FIRST so playable notes + mines paint over them. Skipped
  // entirely when the option is off; keeping the array lets the option toggle during play.
  renderInvisibleNotes(ctx, drawWindow, currentBeat, beatDistance, pixelsPerBeat, opacity);
  // Under LR2's rules a note stays until it is judged and its beat has passed, so the walk starts from LR2's
  // `draw_count` (the first note not gone yet); beatoraja's rules start from the notes whose time can still be ahead.
  const isGone = (object: RuntimeNote | TimedLandmineNote): boolean => {
    // A FREE ZONE column is never judged itself, so it goes once its end has passed, as a note of an auto lane does.
    const autoplayed = ctx.play.isAutoplayedChannel(object.channel) || isFreeZoneNote(object as RuntimeNote);
    return ctx.goneDrawObjects.isGone(drawWindow, object, autoplayed);
  };
  ctx.goneDrawObjects.sync(seconds);
  const cursor = drawWindow.rules === 'lr2' ? advanceNoteDrawCursor(ctx, seconds, isGone) : undefined;
  const firstNoteIndex =
    cursor?.note ??
    findFirstIndexAtOrAfter(ctx.play.drawNotes, currentBeat - ctx.play.maxLongNoteBeatSpan, (note) => note.beat);
  // AC 34's オートスクラッチ表示: the scratch notes AUTO SCRATCH plays are not drawn; they still play and count (#1137).
  const hiddenChannels = resolveHiddenNoteChannels(ctx.playOptions?.autoScratchNotes, ctx.play.autoScratchChannels);
  // LR2's mania drawing options: each note's and mine's place, shift and size, after the chart's own options.
  const mania = resolveLR2ManiaVisual(ctx.playOptions);
  const maniaIndexes = mania !== undefined ? resolveLR2ManiaNoteIndexes(ctx.play.notes, ctx.play.mineNotes) : undefined;
  const maniaUnit = ctx.playfieldSkin.stage.height / LR2_SCREEN_HEIGHT;
  const maniaNowMs = ctx.play.playClock();
  // NABEATSU sways the notes and the bar lines together: the layer moves, and each note is told so.
  const sway = resolveLR2Nabeatsu(mania, maniaNowMs, maniaUnit);
  ctx.noteLayer.position.set(sway.x, sway.y);
  const placeMania =
    mania === undefined
      ? undefined
      : (object: object, lane: PlayfieldLaneRect, laneIndex: number, y: number, yEnd?: number): LR2ManiaNotePlacement =>
          placeLR2ManiaNote(mania, {
            distance: lane.bottom - y,
            ...(yEnd !== undefined ? { tailDistance: lane.bottom - yEnd } : {}),
            lineY: lane.bottom,
            lane: Math.max(0, laneIndex),
            index: maniaIndexes?.get(object) ?? 0,
            nowMs: maniaNowMs,
            unit: maniaUnit,
            sway,
          });
  renderPlayableNotes(
    ctx,
    drawWindow,
    firstNoteIndex,
    pixelsPerBeat,
    opacity,
    isGone,
    hiddenChannels,
    chartVisual,
    beatDistance,
    placeMania,
    resolveConstantCutBeat(constant, displaySeconds, (at) => ctx.play.currentBeat(at)),
  );
  // Landmine notes — same scroll math, separate sprite. Drawn after regular notes so a mine sitting at the same beat
  // as a playable note paints on top (LR2 default skin's mine sprites carry their own outline so the visual hierarchy
  // reads correctly).
  // A mine is judged once it has passed or exploded: LR2's rules hold it on the line until then (one set off early
  // keeps scrolling to the line); beatoraja's rules drop it at its time, or once judged.
  const firstMineIndex = cursor?.mine ?? findFirstIndexAtOrAfter(ctx.play.mineNotes, currentBeat, (note) => note.beat);
  renderMines(ctx, drawWindow, firstMineIndex, pixelsPerBeat, opacity, isGone, chartVisual, beatDistance, placeMania);
  const missed = ctx.playfieldSkin.missedNotes;
  if (missed !== undefined) {
    renderMissedNotes(ctx, missed, drawWindow.nowSeconds, {
      // LR2's rules already hold a note no judgment has come for on the line.
      keepsUnjudged: drawWindow.rules === 'beatoraja',
      laneOf: (channel) => {
        const drawChannel = resolveNoteDrawChannel(channel, ctx.play.chartPlayVariant, ctx.play.footPedalChannel);
        return hiddenChannels?.has(drawChannel) ? undefined : ctx.play.laneX.get(drawChannel);
      },
    });
  }
  ctx.noteLayerPool.end();
}

/** beatoraja's judge area and the BPM guide, under the notes. */
function renderJudgeAreaAndGuides(
  ctx: PlayfieldContext,
  drawWindow: NoteDrawWindow,
  beatDistance: BeatDistance,
  pixelsPerBeat: number,
  displaySeconds: number,
  opacity: AlphaAt,
): void {
  // beatoraja's judge area: under the notes, so they stay readable.
  if (ctx.playOptions?.showJudgeArea === true && ctx.play.judgeWindows !== undefined) {
    const scrollScales = new Map<object, number>();
    renderJudgeArea({
      lanes: Array.from(ctx.play.laneX, ([channel, lane]) => {
        // Only the lanes judged as scratches: not a foot pedal on 26, nor a key on 16 of a keyboard without a scratch.
        const scratch = resolvePlayLaneKind(ctx.play, channel) === 'scratch';
        const area = { x: lane.x, w: lane.w, top: lane.top, bottom: lane.bottom, scratch };
        scrollScales.set(area, lane.scrollScale ?? 1);
        return area;
      }),
      note: ctx.play.judgeWindows.note,
      scratch: ctx.play.judgeWindows.scratch,
      distanceAt: (ms, lane) =>
        beatDistance(ctx.play.currentBeat(displaySeconds + ms / 1000)) * pixelsPerBeat * (scrollScales.get(lane) ?? 1),
      pool: ctx.noteLayerPool,
    });
  }
  const guideKinds = resolveShownGuideKinds(ctx.options.bpmGuide, ctx.options.bpmGuideKinds);
  if (showsAnyGuide(guideKinds) && ctx.play.bpmGuideEvents.length > 0) {
    const first = ctx.play.laneX.values().next().value;
    if (first)
      renderBPMGuide({
        enabled: true,
        events: ctx.play.bpmGuideEvents,
        kinds: guideKinds,
        ...(ctx.skinBinding?.guideLabelStyle !== undefined ? { style: ctx.skinBinding.guideLabelStyle } : {}),
        window: drawWindow,
        distance: beatDistance,
        pixelsPerBeat,
        pool: ctx.noteLayerPool,
        alphaAt: opacity,
        skinLines: (kind) => ctx.playfieldSkin.guideLines?.(kind),
        lanes: resolveSideLaneRuns(ctx.play.laneX, (channel) => resolvePlayLaneSide(ctx.play, channel)).map((run) => {
          const lane = [...ctx.play.laneX.values()].find((lane) => lane.x === run.x) ?? first;
          return { ...run, top: lane.top, bottom: lane.bottom, scrollScale: lane.scrollScale };
        }),
      });
  }
}

/** The debug overlay of invisible / keysound notes, drawn first so playable notes and mines paint over them. */
function renderInvisibleNotes(
  ctx: PlayfieldContext,
  drawWindow: NoteDrawWindow,
  currentBeat: number,
  beatDistance: BeatDistance,
  pixelsPerBeat: number,
  opacity: AlphaAt,
): void {
  const overscan = ctx.noteOverscan;
  const showInvisibleNotes =
    ctx.options.showInvisibleNotes === true || chartDeclaredOptions(ctx.play.resolvedChart).displayInvisible;
  if (showInvisibleNotes && ctx.play.invisibleNotes.length > 0) {
    // Themes can supply a sprite for the overlay (the LR2 family uses the Pop'n green wide note of its 9-keys play
    // skin). When unavailable we fall through to a flat green rectangle so the overlay still reads.
    const firstInvisibleIndex = findFirstIndexAtOrAfter(ctx.play.invisibleNotes, currentBeat, (note) => note.beat);
    for (let invIndex = firstInvisibleIndex; invIndex < ctx.play.invisibleNotes.length; invIndex += 1) {
      const invisible = ctx.play.invisibleNotes[invIndex]!;
      if (isPastDrawWindow(drawWindow, invisible.beat)) {
        break;
      }
      if (invisible.conditionalHidden === true) continue;
      if (!isDrawnAtTime(drawWindow, invisible.seconds)) continue;
      const alpha = opacity(invisible.seconds);
      if (alpha <= 0) continue;
      const lane = ctx.play.laneX.get(invisible.channel);
      if (!lane) continue;
      const y = lane.bottom - beatDistance(invisible.beat) * pixelsPerBeat * (lane.scrollScale ?? 1);
      if (y < lane.top - overscan || y > resolveDrawBottom(drawWindow, lane.bottom)) continue;
      const cell = ctx.playfieldSkin.noteCell('invisible', invisible.channel);
      if (cell?.texture) {
        const sprite = ctx.noteLayerPool.acquireSprite();
        sprite.texture = cell.texture;
        sprite.label = drawLabel(ctx, 'invisible-note', invisible.channel);
        sprite.alpha = alpha;
        sprite.x = lane.x + (lane.w - cell.width) / 2;
        sprite.y = y - cell.height;
        sprite.width = cell.width;
        sprite.height = cell.height;
        continue;
      }
      const laneIndex = resolveLR2LaneIndex(invisible.channel, ctx.play.chartPlayVariant);
      const button = resolveButtonColor(laneIndex, ctx.play.chartPlayVariant);
      if (ctx.skinBinding?.drawsInvisibleNotes) {
        ctx.skinBinding.addInvisibleNote({
          ...(alpha !== 1 ? { alpha } : {}),
          ...(button !== undefined ? { button } : {}),
          kind: resolvePlayLaneKind(ctx.play, invisible.channel, laneIndex),
          x: lane.x,
          w: lane.w,
          y,
        });
        continue;
      }
      const graphic = ctx.noteLayerPool.acquireGraphics();
      graphic.label = drawLabel(ctx, 'invisible-note-fallback', invisible.channel);
      // A Be-Music Skin centres its 9 KEY notes on the judgement position, so a mark beside them is centred too.
      const markY = ctx.skinBinding && button !== undefined ? y + 2 : y;
      graphic.rect(lane.x + 2, markY - 4, Math.max(4, lane.w - 4), 4).fill({ color: 0x33dd66, alpha: 0.7 * alpha });
    }
  }
}

/** Walks the playable notes from `firstNoteIndex` and draws each tap note and long note in the draw window. */
function renderPlayableNotes(
  ctx: PlayfieldContext,
  drawWindow: NoteDrawWindow,
  firstNoteIndex: number,
  pixelsPerBeat: number,
  opacity: AlphaAt,
  isGone: IsGone,
  hiddenChannels: ReturnType<typeof resolveHiddenNoteChannels>,
  chartVisual: ChartVisualAt,
  beatDistance: BeatDistance,
  placeMania: PlaceMania,
  /** Where Visual CONSTANT cuts long-note bodies. */
  cutBeat: number,
): void {
  const overscan = ctx.noteOverscan;
  const missed = ctx.playfieldSkin.missedNotes;
  for (let noteIndex = firstNoteIndex; noteIndex < ctx.play.drawNotes.length; noteIndex += 1) {
    const note = ctx.play.drawNotes[noteIndex]!;
    if (isPastDrawWindow(drawWindow, note.beat)) {
      break;
    }
    // A note of a `#CONDITIONAL` branch the play is not taking.
    if (note.conditionalHidden === true) continue;
    if (missed !== undefined && isHitNoteGone(note, missed)) continue;
    const alpha = opacity(note.seconds);
    if (alpha <= 0) continue;
    // LR2's rules: a note stays until it is judged and its beat (a long note's end) has passed — on the judgement line
    // once its beat has. beatoraja's rules go by time below.
    if (drawWindow.rules === 'lr2' && isGone(note)) {
      continue;
    }
    // A FREE ZONE column draws on its side's scratch lane.
    const drawChannel = resolveNoteDrawChannel(note.channel, ctx.play.chartPlayVariant, ctx.play.footPedalChannel);
    const lane = ctx.play.laneX.get(drawChannel);
    if (!lane || hiddenChannels?.has(drawChannel)) {
      continue;
    }
    const headVisual = chartVisual?.(
      lane.bottom - beatDistance(note.beat) * pixelsPerBeat * (lane.scrollScale ?? 1),
      lane,
      drawChannel,
      note.beat,
    );
    // The LR2-spec lane index (LR2 `#SRC_NOTE,...,index`), for the lane kind a Be-Music Skin draws and the labels.
    const laneIndex = resolveLR2LaneIndex(drawChannel, ctx.play.chartPlayVariant);
    const scrolledY = headVisual?.y ?? lane.bottom - beatDistance(note.beat) * pixelsPerBeat * (lane.scrollScale ?? 1);
    // A long note's end before the mania options, which move it with the head.
    const endBeat = resolveFreeZoneEndBeat(ctx.play.drawNotes, noteIndex);
    if (endBeat !== undefined && note.beat >= cutBeat) continue;
    const drawnEndBeat = endBeat !== undefined ? Math.min(endBeat, cutBeat) : undefined;
    const scrolledEndY =
      drawnEndBeat !== undefined
        ? scrolledLongNoteEndY(drawnEndBeat, lane, drawChannel, note.beat, beatDistance, pixelsPerBeat, chartVisual)
        : undefined;
    const maniaPlacement = placeMania?.(note, lane, laneIndex, scrolledY, scrolledEndY);
    const y = resolveDrawY(
      drawWindow,
      maniaPlacement !== undefined ? lane.bottom - maniaPlacement.distance : scrolledY,
      lane.bottom,
    );
    const noteAlpha = alpha * (headVisual?.alpha ?? 1) * resolveDummyNoteAlpha(note);
    if (noteAlpha <= 0) continue;
    // Long-note render: draw LN_BODY between start and end beats, capped with LN_START / LN_END sprites. Falls
    // through to single-note render if the chart has no long-note end-beat for this entry.
    if (note.endBeat !== undefined) {
      if (!isLongNoteDrawnAtTime(drawWindow, note.endSeconds ?? note.seconds)) {
        continue;
      }
      // A long note keeps its lane geometry: only CHANGE-HS moves its tail, and its head's HIDDEN opacity applies.
      const yEnd = resolveDrawY(
        drawWindow,
        maniaPlacement?.tailDistance !== undefined ? lane.bottom - maniaPlacement.tailDistance : scrolledEndY!,
        lane.bottom,
      );
      // yEnd is *above* y (smaller value, since beats grow upward visually). Under beatoraja's rules a tail below the
      // stage bottom has nothing left to draw (LR2's rules hold it on the line until the note goes). Also clip when the
      // head is still off-screen above the playfield.
      const drawBottom = resolveDrawBottom(drawWindow, lane.bottom);
      if (yEnd > drawBottom || y < lane.top - overscan) {
        continue;
      }
      // beatoraja draws a long note whose head has passed with the head on the judgement line (the walk does not
      // advance past the playhead), and skips one whose tail does not sit above its head.
      const headY = drawWindow.rules === 'beatoraja' && note.seconds < drawWindow.nowSeconds ? lane.bottom : y;
      if (drawWindow.rules === 'beatoraja' && yEnd >= headY) {
        continue;
      }
      const longLane = applyManiaLane(lane, maniaPlacement);
      if (isFreeZoneNote(note)) {
        renderFreeZone(ctx, laneIndex, drawChannel, longLane, headY, yEnd, drawBottom, noteAlpha);
        continue;
      }
      const cut = endBeat !== undefined && endBeat > cutBeat;
      if (noteAlpha === 1) renderLongNote(ctx, laneIndex, note, longLane, headY, yEnd, drawBottom, 1, cut);
      else
        ctx.noteLayerPool.withAlpha(noteAlpha, () =>
          renderLongNote(ctx, laneIndex, note, longLane, headY, yEnd, drawBottom, noteAlpha, cut),
        );
      continue;
    }
    // A tap note draws while it is above the stage's bottom edge and (beatoraja's rules) its time is still ahead; LR2's
    // rules hold it on the line until it goes.
    if (
      y < lane.top - overscan ||
      y > resolveDrawBottom(drawWindow, lane.bottom) ||
      !isDrawnAtTime(drawWindow, note.seconds)
    ) {
      continue;
    }
    // A judged note stays until its time, as in LR2 and beatoraja. Its `judged` flag is the engine's, read off the shared
    // `TimedPlayableNote` (the renderer and the engine hold the same array), for mark processed notes below.
    const noteLane = applyManiaLane(applyChartLaneVisual(lane, headVisual), maniaPlacement);
    const size = maniaSize(maniaPlacement);
    // beatoraja's mark processed note: a note judged before its time is drawn dimmed until it goes (#1130).
    const tapAlpha = noteAlpha * resolveProcessedNoteAlpha(ctx.playOptions?.markProcessedNotes, note.judged);
    const style = chartNoteStyle(headVisual);
    // CLONE afterimages go first, so the note draws over them.
    if (headVisual !== undefined && headVisual.clones.length > 0) {
      for (const clone of headVisual.clones) {
        if (clone.y < lane.top - overscan || clone.y > lane.bottom) continue;
        const cloneAlpha = noteAlpha * clone.alpha;
        const cloneLane = applyChartLaneVisual(lane, { scale: headVisual.scale, xOffset: clone.xOffset });
        ctx.noteLayerPool.withAlpha(cloneAlpha, () =>
          renderSingleNote(ctx, laneIndex, note.channel, cloneLane, clone.y, cloneAlpha, headVisual.scale, style),
        );
      }
    }
    if (tapAlpha === 1) renderSingleNote(ctx, laneIndex, note.channel, noteLane, y, 1, headVisual?.scale, style, size);
    else
      ctx.noteLayerPool.withAlpha(tapAlpha, () =>
        renderSingleNote(ctx, laneIndex, note.channel, noteLane, y, tapAlpha, headVisual?.scale, style, size),
      );
  }
}

/** Walks the landmine notes from `firstMineIndex` and draws each in the draw window. */
function renderMines(
  ctx: PlayfieldContext,
  drawWindow: NoteDrawWindow,
  firstMineIndex: number,
  pixelsPerBeat: number,
  opacity: AlphaAt,
  isGone: IsGone,
  chartVisual: ChartVisualAt,
  beatDistance: BeatDistance,
  placeMania: PlaceMania,
): void {
  const overscan = ctx.noteOverscan;
  for (let mineIndex = firstMineIndex; mineIndex < ctx.play.mineNotes.length; mineIndex += 1) {
    const mine = ctx.play.mineNotes[mineIndex]!;
    if (isPastDrawWindow(drawWindow, mine.beat)) {
      break;
    }
    if (mine.conditionalHidden === true) continue;
    const alpha = opacity(mine.seconds);
    if (alpha <= 0) continue;
    if (drawWindow.rules === 'lr2') {
      if (isGone(mine)) continue;
    } else if (mine.judged || !isDrawnAtTime(drawWindow, mine.seconds)) continue;
    const lane = ctx.play.laneX.get(mine.channel);
    if (!lane) continue;
    const rawMineY = lane.bottom - beatDistance(mine.beat) * pixelsPerBeat * (lane.scrollScale ?? 1);
    const mineVisual = chartVisual?.(rawMineY, lane, mine.channel, mine.beat);
    const laneIndex = resolveLR2LaneIndex(mine.channel, ctx.play.chartPlayVariant);
    const minePlacement = placeMania?.(mine, lane, laneIndex, mineVisual?.y ?? rawMineY);
    const y = resolveDrawY(
      drawWindow,
      minePlacement !== undefined ? lane.bottom - minePlacement.distance : (mineVisual?.y ?? rawMineY),
      lane.bottom,
    );
    if (y < lane.top - overscan || y > resolveDrawBottom(drawWindow, lane.bottom)) continue;
    const mineAlpha = alpha * (mineVisual?.alpha ?? 1) * resolveDummyNoteAlpha(mine);
    if (mineAlpha <= 0) continue;
    const mineLane = applyManiaLane(applyChartLaneVisual(lane, mineVisual), minePlacement);
    const potion = mine.potion === true;
    if (mineAlpha === 1) renderMineNote(ctx, laneIndex, mine.channel, mineLane, y, 1, potion);
    else
      ctx.noteLayerPool.withAlpha(mineAlpha, () =>
        renderMineNote(ctx, laneIndex, mine.channel, mineLane, y, mineAlpha, potion),
      );
  }
}

/**
 * Moves LR2's `draw_count` ({@link drawCursor}) past the notes and mines gone by this frame and returns it. Starts
 * over when the chart's arrays change or the playhead's chart time `seconds` moves back.
 */
function advanceNoteDrawCursor(
  ctx: PlayfieldContext,
  seconds: number,
  isGone: (object: RuntimeNote | TimedLandmineNote) => boolean,
): { note: number; mine: number } {
  let cursor = ctx.drawCursor;
  if (
    !cursor ||
    cursor.notes !== ctx.play.drawNotes ||
    cursor.mines !== ctx.play.mineNotes ||
    seconds < cursor.seconds
  ) {
    cursor = { notes: ctx.play.drawNotes, mines: ctx.play.mineNotes, seconds, note: 0, mine: 0 };
    ctx.drawCursor = cursor;
  }
  cursor.seconds = seconds;
  cursor.note = advanceDrawCursor(ctx.play.drawNotes, cursor.note, isGone);
  cursor.mine = advanceDrawCursor(ctx.play.mineNotes, cursor.mine, isGone);
  return cursor;
}

/**
 * The lane rect a note draws in under CRAZY size and wave: scaled about the lane centre and shifted by the sway. The
 * lane itself when neither applies.
 */
function applyChartLaneVisual(
  lane: PlayfieldLaneRect,
  visual: Pick<ChartNoteScreenVisual, 'scale' | 'xOffset'> | undefined,
): PlayfieldLaneRect {
  if (visual === undefined || (visual.scale === 1 && visual.xOffset === 0)) return lane;
  const w = lane.w * visual.scale;
  return { ...lane, x: lane.x + (lane.w - w) / 2 + visual.xOffset, w };
}

/**
 * A FREE ZONE on its side's scratch lane: a band from its end (`yEnd`) down to its start (`yStart`), not a long note. A
 * Be-Music Skin draws it itself (`BeMusicFreeZone`).
 */
function renderFreeZone(
  ctx: PlayfieldContext,
  laneIndex: number,
  channel: string,
  lane: PlayfieldLaneRect,
  yStart: number,
  yEnd: number,
  drawBottom: number,
  alpha: number,
): void {
  const top = Math.max(lane.top - ctx.noteOverscan, Math.min(yStart, yEnd));
  const bottom = Math.min(drawBottom, Math.max(yStart, yEnd));
  if (bottom <= top) return;
  const binding = ctx.skinBinding;
  if (binding) {
    binding.addFreeZone({
      ...(alpha !== 1 ? { alpha } : {}),
      kind: resolvePlayLaneKind(ctx.play, channel, laneIndex),
      x: lane.x,
      w: lane.w,
      top,
      bottom,
    });
    return;
  }
  const graphic = ctx.noteLayerPool.acquireGraphics();
  graphic.label = drawLabel(ctx, 'free-zone', laneIndex, channel);
  drawFreeZoneBand(graphic, lane.x, lane.w, top, bottom, alpha);
}

/** A long note's end as scrolled and placed by the chart's own options, before the mania options. */
function scrolledLongNoteEndY(
  endBeat: number,
  lane: PlayfieldLaneRect,
  channel: string,
  beat: number,
  beatDistance: (toBeat: number) => number,
  pixelsPerBeat: number,
  chartVisual:
    | ((y: number, lane: PlayfieldLaneRect, channel: string, beat: number) => ChartNoteScreenVisual)
    | undefined,
): number {
  const rawEndY = lane.bottom - beatDistance(endBeat) * pixelsPerBeat * (lane.scrollScale ?? 1);
  return chartVisual?.(rawEndY, lane, channel, beat).y ?? rawEndY;
}

/** The lane rect a note draws in under the mania options' sideways shift; the lane itself when there is none. */
function applyManiaLane(lane: PlayfieldLaneRect, placement: LR2ManiaNotePlacement | undefined): PlayfieldLaneRect {
  if (placement === undefined || placement.xOffset === 0) return lane;
  return { ...lane, x: lane.x + placement.xOffset };
}

/** The mania options' change of a tap note's size, or `undefined` when there is none. */
function maniaSize(
  placement: LR2ManiaNotePlacement | undefined,
): { readonly w: number; readonly h: number } | undefined {
  if (placement === undefined || (placement.widthDelta === 0 && placement.heightDelta === 0)) return undefined;
  return { w: placement.widthDelta, h: placement.heightDelta };
}

/** STAR's colour and SPIN's rotation for a tap note, or `undefined` when neither applies. */
interface ChartNoteStyle {
  readonly tint?: number;
  readonly rotation: number;
}

function chartNoteStyle(visual: ChartNoteScreenVisual | undefined): ChartNoteStyle | undefined {
  if (visual === undefined || (visual.tint === undefined && visual.rotation === 0)) return undefined;
  return visual.tint !== undefined ? { tint: visual.tint, rotation: visual.rotation } : { rotation: visual.rotation };
}

function renderSingleNote(
  ctx: PlayfieldContext,
  laneIndex: number,
  channel: string,
  lane: PlayfieldLaneRect,
  y: number,
  alpha = 1,
  /** CRAZY size: the cell's height follows the lane rect's width scale. */
  scale = 1,
  /**
   * STAR / SPIN. A theme cell takes both, rotating about its centre; the default playfield's shape takes the colour; a
   * Be-Music Skin's note takes neither (its binding draws the note itself).
   */
  style?: ChartNoteStyle,
  /** Added to the note's width and height about its centre (LR2's HEARTBEAT). A Be-Music Skin's note takes the width. */
  size?: { readonly w: number; readonly h: number },
): void {
  // `y` is where the chart timing intersects the judgement line for this note. We anchor the sprite by its **bottom
  // edge** so the just-timing moment lines up with the bottom edge of the visual note (LR2 / BMS convention) instead
  // of the center.
  const cell = ctx.playfieldSkin.noteCell('note', channel);
  if (cell?.texture) {
    const sprite = ctx.noteLayerPool.acquireSprite();
    sprite.texture = cell.texture;
    sprite.label = drawLabel(ctx, 'note', laneIndex, channel);
    const width = Math.max(0, cell.width * scale + (size?.w ?? 0));
    const height = Math.max(0, cell.height * scale + (size?.h ?? 0));
    sprite.x = lane.x + (lane.w - width) / 2 + (cell.dx ?? 0);
    sprite.y = y - cell.height * scale - (size?.h ?? 0) / 2 + (cell.dy ?? 0);
    sprite.width = width;
    sprite.height = height;
    if (style !== undefined) {
      if (style.tint !== undefined) sprite.tint = style.tint;
      if (style.rotation !== 0) {
        sprite.anchor.set(0.5);
        sprite.x += width / 2;
        sprite.y += height / 2;
        sprite.rotation = style.rotation;
      }
    }
    return;
  }
  const kind = resolvePlayLaneKind(ctx.play, channel, laneIndex);
  const binding = ctx.skinBinding;
  if (binding) {
    const button = resolveButtonColor(laneIndex, ctx.play.chartPlayVariant);
    binding.addNote({
      kind,
      ...(button !== undefined ? { button } : {}),
      x: lane.x - (size?.w ?? 0) / 2,
      w: Math.max(0, lane.w + (size?.w ?? 0)),
      y,
      ...(alpha !== 1 ? { alpha } : {}),
      autoplay: ctx.play.isAutoplayedChannel(channel),
    });
    return;
  }
  const graphic = ctx.noteLayerPool.acquireGraphics();
  graphic.label = drawLabel(ctx, 'note-fallback', laneIndex, channel);
  renderDefaultNote({
    graphics: graphic,
    kind,
    x: lane.x - (size?.w ?? 0) / 2,
    w: Math.max(0, lane.w + (size?.w ?? 0)),
    y,
    nowMs: ctx.play.playClock(),
  });
  if (style?.tint !== undefined) graphic.tint = style.tint;
}
