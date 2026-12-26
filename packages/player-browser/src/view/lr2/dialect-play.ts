/**
 * What only a play skin of beatoraja's LR2 dialect draws and moves (`LR2Skin.dialectElements`): the HIDDEN+ and LIFT
 * covers, the judge detail, the guide lines, the offsets of the play, notes that keep the beat, and missed notes that
 * fall below the judgement line. The LR2 play view keeps one for such a skin, and none for an LR2 skin.
 */

import { OFFSET_JUDGEDETAIL_1P, OFFSET_LIFT } from '@be-music/skin-beatoraja';
import {
  JUDGE_DETAIL_OFF_OP,
  type LR2CharacterElement,
  type LR2JudgeRegion,
  type LR2LaneCoverElement,
  type LR2Skin,
  type LR2SkinOffset,
} from '@be-music/skin-lr2';
import type { Texture } from 'pixi.js';
import type { BPMGuideKind } from '../../chart/bpm-guide.ts';
import { drawLabel } from '../../stage/draw-label.ts';
import { sumLR2Offsets, type LR2OffsetResolver } from '../../skin/lr2/offsets.ts';
import {
  applyDestinationToSprite,
  normalizeRect,
  pickAnimatedCell,
  filterLR2Texture,
  resolveLR2CellTexture,
} from '../../skin/lr2/render.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import {
  beatorajaNoteFall,
  beatorajaNoteFallDelayMs,
  beatorajaNotePulse,
  BeatorajaQuarterClock,
  PLAIN_NOTE_FIT,
  type BeatorajaNoteFit,
} from '../beatoraja/play/note-geometry.ts';
import { MissedNotes } from '../beatoraja/play/missed-notes.ts';
import type { PlayfieldRuntime } from '../shared/playfield/context.ts';
import type { PlayfieldCell, PlayfieldCoverKind, PlayfieldMeasureLine, PlayfieldMissedNotes } from '../types.ts';
import { LR2DialectCharacters } from './dialect-characters.ts';
import {
  BeatorajaScratchDiscs,
  clipLR2Cover,
  createLR2PlayOffsets,
  resolveJudgeDetail,
  resolveJudgeDetailPlace,
  resolveLR2NoteBox,
  type LR2NoteBox,
  type ScratchHold,
} from './dialect-geometry.ts';
import type { LR2DrawSlice } from './draw-slice.ts';
import { JUDGE_REGION_TIMERS } from './judge-regions.ts';
import {
  evaluateLR2ElementDst,
  hidesLR2Judge,
  resolveScrolledLine,
  type LR2PlayElementsContext,
} from './play-elements.ts';

/** The sliders that show SUDDEN+ (`SLIDER_LANECOVER`, `SLIDER_LANECOVER2`). */
const LANE_COVER_SLIDERS: ReadonlySet<number> = new Set([4, 5]);
/** The scratch lanes, by side. */
const SCRATCH_CHANNELS = { '1P': '16', '2P': '26' } as const;

/** What a play tells about its frame, as beatoraja reads it (`PlayIds`). */
export interface LR2DialectPlaySource {
  /** How far LIFT, SUDDEN+ and HIDDEN+ move what follows them. */
  coverOffset(id: number): LR2SkinOffset | undefined;
  /** The play's timers and conditions this frame; absent before the first. */
  readonly frame: Pick<BeatorajaRenderContext, 'nowMs' | 'getTimerStart' | 'activeOps'> | undefined;
}

/** Which covers `skin` draws itself. LIFT always counts: without a picture of its own the lanes just end higher. */
export function listLR2OwnCovers(skin: Pick<LR2Skin, 'sliders' | 'dialectElements'>): ReadonlySet<PlayfieldCoverKind> {
  const own = new Set<PlayfieldCoverKind>(['lift']);
  if (skin.sliders.some((slider) => LANE_COVER_SLIDERS.has(slider.type))) own.add('sudden');
  if (skin.dialectElements?.covers.some((cover) => cover.kind === 'hidden')) own.add('hidden');
  return own;
}

/** See the module comment. */
export class LR2DialectPlay {
  private readonly skin: LR2Skin;
  private readonly discs = new BeatorajaScratchDiscs();
  private readonly quarterClock = new BeatorajaQuarterClock();
  private readonly missed = { '1P': new MissedNotes(), '2P': new MissedNotes() };
  private play: PlayfieldRuntime;
  private fit: BeatorajaNoteFit = PLAIN_NOTE_FIT;
  private readonly characters: LR2DialectCharacters;
  private readonly source: LR2DialectPlaySource;
  /** The offsets' values now. */
  public readonly offsetOf: LR2OffsetResolver;
  /** {@link offsetOf} without LIFT, for what scrolls over the lanes: those have moved with it already. */
  public readonly laneOffsetOf: LR2OffsetResolver;

  public constructor(skin: LR2Skin, play: PlayfieldRuntime, source: LR2DialectPlaySource) {
    this.skin = skin;
    this.play = play;
    this.source = source;
    this.characters = new LR2DialectCharacters(skin.dialectElements?.characters ?? []);
    const offsetOf = createLR2PlayOffsets(skin, this.discs, (id) => source.coverOffset(id));
    this.offsetOf = offsetOf;
    this.laneOffsetOf = (id) => (id === OFFSET_LIFT ? undefined : offsetOf(id));
  }

  /** Reads the characters the skin names; `motions` takes how long their play motions run. */
  public async load(isGone: () => boolean, motions: (durationsMs: readonly number[]) => void): Promise<void> {
    await this.characters.load(this.skin, isGone);
    const durationsMs = isGone() ? undefined : this.characters.motionDurationsMs();
    if (durationsMs !== undefined) motions(durationsMs);
  }

  /** Images to upload ahead of the first frame, besides the skin's own. */
  public textures(): Texture[] {
    return this.characters.textures();
  }

  public destroy(): void {
    this.characters.destroy();
  }

  /** Moves on to the frame at chart time `seconds`, before anything draws. */
  public follow(play: PlayfieldRuntime, seconds: number): void {
    this.play = play;
    const now = play.playClock();
    this.discs.follow(now, { '1P': this.holdOf('1P'), '2P': this.holdOf('2P') });
    this.fit = {
      offset: sumLR2Offsets(this.skin.laneRects.find(Boolean)?.offsets, this.laneOffsetOf),
      pulse: this.resolvePulse(seconds, now),
    };
    if (this.skin.dialectElements?.missedNoteY === undefined) return;
    this.missed['1P'].follow(play.playState.judgments, play.notes);
    this.missed['2P'].follow(play.secondPlayer?.playState.judgments ?? [], play.notes);
  }

  /** Which way a side's scratch is held: clockwise unless its input told otherwise. */
  private holdOf(side: '1P' | '2P'): ScratchHold['1P'] {
    const channel = SCRATCH_CHANNELS[side];
    const { play } = this;
    if (channel === play.footPedalChannel || !play.pressedChannels.has(channel)) return undefined;
    return play.scratchInputs?.get(channel)?.direction === -1 ? 'ccw' : 'cw';
  }

  /** How large the beat has the notes grown (`#DST_NOTE_EXPANSION_RATE`). */
  private resolvePulse(seconds: number, nowMs: number): BeatorajaNoteFit['pulse'] {
    const rate = this.skin.dialectElements?.noteExpansion;
    const barLines = (this.play.activePlayChart ?? this.play.resolvedPlayChart)?.barLines;
    if (rate === undefined || barLines === undefined || (rate.w === 100 && rate.h === 100)) return PLAIN_NOTE_FIT.pulse;
    const elapsed = this.quarterClock.follow(barLines, this.play.currentBeat(seconds), nowMs);
    const grown = elapsed === undefined ? 0 : beatorajaNotePulse(elapsed);
    return { x: 1 + (rate.w / 100 - 1) * grown, y: 1 + (rate.h / 100 - 1) * grown };
  }

  /**
   * How large a note is on LR2 lane `laneIndex` and where it stands: over the whole of its `#DST_NOTE`, moved and grown
   * by the offsets and the beat. A missed note on its way down follows the beat alone.
   */
  public noteBox(laneIndex: number, isMissed = false): LR2NoteBox | undefined {
    const lane = this.skin.laneRects[laneIndex];
    if (!lane) return undefined;
    return resolveLR2NoteBox(lane, isMissed ? { ...PLAIN_NOTE_FIT, pulse: this.fit.pulse } : this.fit);
  }

  /**
   * The missed notes of a skin with `#DST_NOTE2`, or `undefined` for one that leaves them as LR2 does. `cellOf` gives a
   * channel's tap note.
   */
  public missedNotes(cellOf: (channel: string) => PlayfieldCell | undefined): PlayfieldMissedNotes | undefined {
    const lowest = this.skin.dialectElements?.missedNoteY;
    if (lowest === undefined) return undefined;
    // `#DST_NOTE2` gives the top edge of a note at rest there; notes are placed by their bottom edge.
    const restY = lowest + Math.abs(this.skin.laneRects.find(Boolean)?.h ?? 0);
    return {
      has: (note) => this.missed['1P'].has(note) || this.missed['2P'].has(note),
      fallOf: (seconds, nowSeconds, lane) => {
        const { play } = this;
        const delay = beatorajaNoteFallDelayMs(play.judgeWindows?.note) / 1000;
        const beats = play.currentBeat(nowSeconds) - play.currentBeat(seconds + delay);
        const fall = beatorajaNoteFall(lane.bottom - lane.top, beats);
        return fall > Math.max(0, restY - lane.bottom) ? undefined : fall;
      },
      cell: cellOf,
    };
  }

  /** The skin's lines at tempo changes or stops, or `undefined` for a kind it has none for. */
  public guideLines(ctx: LR2PlayElementsContext, kind: BPMGuideKind): readonly PlayfieldMeasureLine[] | undefined {
    const lines = this.skin.dialectElements?.guideLines.filter((line) => line.kind === kind) ?? [];
    if (lines.length === 0) return undefined;
    return lines.map((line) => resolveScrolledLine(ctx, line)).filter((line) => line !== undefined);
  }

  /** The picture of HIDDEN+ or LIFT, cut off at its line. */
  public drawCover(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, cover: LR2LaneCoverElement): void {
    const { source } = cover;
    const texture = ctx.textures.get(source.imagePath);
    const dst = evaluateLR2ElementDst(ctx, cover);
    if (!texture || !dst || dst.alpha <= 0) return;
    const rect = normalizeRect(dst);
    const lift = cover.lineFollowsLift ? (this.offsetOf(OFFSET_LIFT)?.y ?? 0) : 0;
    const clip = clipLR2Cover(rect, cover.disappearLine === undefined ? undefined : cover.disappearLine - lift);
    if (clip === undefined || rect.w === 0) return;
    const cell = pickAnimatedCell(source, ctx.timers.elapsed(source.timer), texture);
    const shown = clip.share === 1 ? cell : { ...cell, h: Math.max(1, Math.round(cell.h * clip.share)) };
    const cropped = resolveLR2CellTexture(source.imagePath, texture, shown);
    if (cropped === undefined) return;
    const sprite = slice.acquireSprite();
    sprite.texture = filterLR2Texture(cropped, dst);
    sprite.position.set(rect.x, rect.y);
    sprite.width = rect.w;
    sprite.height = clip.h;
    applyDestinationToSprite(sprite, dst);
    sprite.label = drawLabel(cover, 'cover', cover.kind);
  }

  /** A character of the skin. */
  public drawCharacter(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, element: LR2CharacterElement): void {
    const dst = evaluateLR2ElementDst(ctx, element);
    const { frame } = this.source;
    if (dst !== undefined && frame !== undefined) this.characters.draw(slice, element, dst, frame);
  }

  /**
   * beatoraja's Judge Detail over a side's judgment: EARLY or LATE, or how far off it was in ms. The player
   * picks it among the skin's options. beatoraja draws it with a picture of its own; this is a small text.
   */
  public drawJudgeDetail(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, region: LR2JudgeRegion): void {
    const option = this.skin.customOptions.find(({ defaultOp }) => defaultOp === JUDGE_DETAIL_OFF_OP);
    const pick = option?.op ?? JUDGE_DETAIL_OFF_OP;
    const place = pick === JUDGE_DETAIL_OFF_OP ? undefined : resolveJudgeDetailPlace(this.skin, region);
    const state = ctx.lr2State;
    if (place === undefined || state === undefined || hidesLR2Judge(ctx)) return;
    const timer = JUDGE_REGION_TIMERS[region];
    if (!ctx.timers.isActive(timer)) return;
    const detail = resolveJudgeDetail(pick, region, ctx.timers.elapsed(timer), state);
    if (detail === undefined) return;
    const { x, y } = sumLR2Offsets([OFFSET_JUDGEDETAIL_1P, OFFSET_LIFT], this.offsetOf);
    const text = slice.acquireText(detail.text);
    text.text = detail.text;
    text.style.fontFamily = 'sans-serif';
    text.style.fontWeight = '700';
    text.style.fontSize = place.size;
    text.style.fill = detail.color;
    text.anchor.set(0, 1);
    text.position.set(place.x + x, place.y - y);
    text.label = `judge-detail[${region}]`;
  }
}
