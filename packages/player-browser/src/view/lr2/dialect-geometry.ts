/**
 * Where a play skin of beatoraja's LR2 dialect puts its lanes, notes and covers, and how its scratch discs turn, as
 * beatoraja's `LR2PlaySkinLoader`, `LaneRenderer`, `SkinHidden` and `KeyInputProccessor` have it. Skin pixels, y down.
 */

import {
  OFFSET_HIDDEN_COVER,
  OFFSET_LANECOVER,
  OFFSET_LIFT,
  OFFSET_SCRATCHANGLE_1P,
  OFFSET_SCRATCHANGLE_2P,
} from '@be-music/skin-beatoraja';
import type { LR2JudgeRegion, LR2Skin } from '@be-music/skin-lr2';
import { lr2ConfigOffsets, ZERO_LR2_OFFSET, type LR2OffsetResolver } from '../../skin/lr2/offsets.ts';
import { normalizeRect } from '../../skin/lr2/render.ts';
import { placeBeatorajaNote, type BeatorajaNoteFit } from '../beatoraja/play/note-geometry.ts';

/** The slider that covers the lanes from above (`SLIDER_LANECOVER`). */
const LANE_COVER_SLIDER = 4;
/** `OFFSET_LANECOVER_2P`. */
const OFFSET_LANECOVER_2P = 6;

/**
 * The y the lanes begin at: the bottom edge of the lane cover's slider, which stands above the lanes while SUDDEN+ is
 * off; the top of the screen without one.
 */
export function resolveBeatorajaLaneTop(skin: Pick<LR2Skin, 'sliders' | 'height'>): number {
  const cover = skin.sliders.filter((slider) => slider.type === LANE_COVER_SLIDER).at(-1);
  const row = cover?.keyframes.at(-1) ?? cover?.destination;
  if (row === undefined) return 0;
  const bottom = Math.max(row.y, row.y + row.h);
  return bottom > 0 && bottom < skin.height ? bottom : 0;
}

/** How tall the lanes are, from {@link resolveBeatorajaLaneTop} down to the judgement line. */
export function resolveBeatorajaLaneHeight(skin: Pick<LR2Skin, 'sliders' | 'height' | 'laneRects'>): number {
  const lane = skin.laneRects.find(Boolean);
  return lane ? Math.max(0, lane.y + Math.abs(lane.h) - resolveBeatorajaLaneTop(skin)) : 0;
}

/** The part of a cover from `y` down that stands above its line: its height and that share of its picture. */
export interface LR2CoverClip {
  readonly h: number;
  readonly share: number;
}

/** Cuts a cover off at `line`, or `undefined` for one wholly below it. Without a line it shows whole. */
export function clipLR2Cover(
  { y, h }: { readonly y: number; readonly h: number },
  line: number | undefined,
): LR2CoverClip | undefined {
  if (!(h > 0)) return undefined;
  if (line === undefined || line >= y + h) return { h, share: 1 };
  if (line <= y) return undefined;
  return { h: line - y, share: (line - y) / h };
}

/** A note's size on its lane, and how far it stands from the lane's middle and from its place in time. */
export interface LR2NoteBox {
  readonly width: number;
  readonly height: number;
  readonly dx: number;
  readonly dy: number;
}

/** The box of a note on a lane whose `#DST_NOTE` is `w` wide and `h` tall. beatoraja stretches the picture over it. */
export function resolveLR2NoteBox(lane: { readonly w: number; readonly h: number }, fit: BeatorajaNoteFit): LR2NoteBox {
  const box = placeBeatorajaNote({ x: 0, w: lane.w }, 0, Math.abs(lane.h), fit);
  return { width: box.w, height: box.h, dx: box.x - (lane.w - box.w) / 2, dy: box.bottom };
}

/** Degrees a scratch disc turns by itself in a millisecond. */
const DISC_DEGREES_PER_MS = 1 / 6;

/** Which way each side's scratch is held, `undefined` for one let go. */
export type ScratchHold = Readonly<Record<'1P' | '2P', 'cw' | 'ccw' | undefined>>;

/**
 * The angles of the two scratch discs. By itself the 1P disc turns clockwise and the 2P one counter-clockwise; a
 * scratch held turns its disc its way by twice that speed more.
 */
export class BeatorajaScratchDiscs {
  private readonly angles = { '1P': 0, '2P': 0 };
  private lastMs: number | undefined;

  /** Turns the discs up to `nowMs`. */
  public follow(nowMs: number, held: ScratchHold): void {
    const elapsed = this.lastMs === undefined ? 0 : Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    const turn = elapsed * DISC_DEGREES_PER_MS;
    for (const side of ['1P', '2P'] as const) {
      const push = held[side] === undefined ? 0 : held[side] === 'cw' ? -2 : 2;
      this.angles[side] = (this.angles[side] + turn * ((side === '1P' ? -1 : 1) + push)) % 360;
    }
  }

  /** A disc's angle in degrees, counter-clockwise. */
  public angleOf(side: '1P' | '2P'): number {
    return this.angles[side];
  }
}

/**
 * The value of each offset during a play: the discs' angles, the covers (`live`), and what the player set on the skin
 * for any other id.
 */
export function createLR2PlayOffsets(
  skin: Pick<LR2Skin, 'customOffsets' | 'config'>,
  discs: Pick<BeatorajaScratchDiscs, 'angleOf'>,
  live: LR2OffsetResolver,
): LR2OffsetResolver {
  return (id) => {
    switch (id) {
      case OFFSET_SCRATCHANGLE_1P:
        return { ...ZERO_LR2_OFFSET, r: discs.angleOf('1P') };
      case OFFSET_SCRATCHANGLE_2P:
        return { ...ZERO_LR2_OFFSET, r: discs.angleOf('2P') };
      case OFFSET_LIFT:
      case OFFSET_LANECOVER:
      case OFFSET_LANECOVER_2P:
      case OFFSET_HIDDEN_COVER:
        return live(id);
      default:
        return lr2ConfigOffsets(skin)(id);
    }
  };
}

/** Where the Judge Detail of a place stands: its left edge, its bottom edge and its height. */
export interface JudgeDetailPlace {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** The Judge Detail's place: from the middle of the first judgment picture the skin declares there, just above it. */
export function resolveJudgeDetailPlace(
  skin: Pick<LR2Skin, 'judges' | 'judges2P' | 'judges3P' | 'height'>,
  region: LR2JudgeRegion,
): JudgeDetailPlace | undefined {
  const judges = { '1P': skin.judges, '2P': skin.judges2P, '3P': skin.judges3P ?? {} }[region];
  const [first] = Object.values(judges).sort((a, b) => a.declarationOrder - b.declarationOrder);
  if (first === undefined) return undefined;
  const { x, y, w } = normalizeRect(first.destination);
  return { x: x + w / 2, y: y - 5, size: (16 * skin.height) / 720 };
}

/** The Judge Detail options that show EARLY / LATE and the ms (`#CUSTOMOPTION` ops 1998 and 1999). */
const JUDGE_DETAIL_SIDE_OP = 1998;
const JUDGE_DETAIL_MS_OP = 1999;
/** How long the Judge Detail stays after a judgment, in ms. */
const JUDGE_DETAIL_MS = 500;
/** By place: the ops of an early and a late judgment and of a PERFECT, and the number of ms. */
const JUDGE_DETAIL_IDS: Readonly<Record<LR2JudgeRegion, { early: number; late: number; perfect: number; ms: number }>> =
  {
    '1P': { early: 1242, late: 1243, perfect: 241, ms: 525 },
    '2P': { early: 1262, late: 1263, perfect: 261, ms: 526 },
    '3P': { early: 1362, late: 1363, perfect: 361, ms: 527 },
  };

/**
 * What the Judge Detail shows under the option `pick`, `elapsedMs` after a judgment, or `undefined` for nothing. An
 * early judgment counts as positive ms, as beatoraja counts it.
 */
export function resolveJudgeDetail(
  pick: number,
  region: LR2JudgeRegion,
  elapsedMs: number,
  state: { readonly ops: ReadonlySet<number>; number(id: number): number | undefined },
): { readonly text: string; readonly color: number } | undefined {
  if (elapsedMs > JUDGE_DETAIL_MS) return undefined;
  const ids = JUDGE_DETAIL_IDS[region];
  if (pick === JUDGE_DETAIL_SIDE_OP) {
    if (state.ops.has(ids.early)) return { text: 'EARLY', color: 0x5ab4ff };
    return state.ops.has(ids.late) ? { text: 'LATE', color: 0xff8a5a } : undefined;
  }
  const ms = pick === JUDGE_DETAIL_MS_OP ? state.number(ids.ms) : undefined;
  if (ms === undefined) return undefined;
  return { text: ms > 0 ? `+${ms}` : String(ms), color: state.ops.has(ids.perfect) ? 0x5ab4ff : 0xff8a5a };
}

/** A container's place and scale. */
export interface LR2StagePlace {
  readonly x: number;
  readonly y: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

/**
 * Where a `width` x `height` skin placed at `place` goes under the player's All offset (`Skin.transform`): moved by, and
 * grown from its bottom left corner by, a share of its size in percent.
 */
export function moveByAllOffset(
  place: LR2StagePlace,
  { width, height }: { readonly width: number; readonly height: number },
  offset: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | undefined,
): LR2StagePlace {
  if (offset === undefined) return place;
  return {
    x: place.x + (width * place.scaleX * offset.x) / 100,
    y: place.y - (height * place.scaleY * (offset.y + offset.h)) / 100,
    scaleX: (place.scaleX * (100 + offset.w)) / 100,
    scaleY: (place.scaleY * (100 + offset.h)) / 100,
  };
}
