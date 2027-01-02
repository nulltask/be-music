import type { BeMusicBGAFrame, BeMusicImage } from '@be-music/player-skin-sdk';
import type {
  BeMusicBGAData,
  BeMusicBombsData,
  BeMusicJudgeLineData,
  BeMusicLaneCoversData,
  BeMusicLanesData,
  BeMusicNotesData,
} from '../models.ts';

/*
 * Whether two frames of a playfield part paint the same pixels. The player hands each part a fresh object every frame;
 * a part whose data has not changed keeps its canvas instead of clearing and repainting it.
 */

/** Lanes compare by what `paintLanes` draws: each lane's place, kind, key beam and held marker. */
export function sameLanes(a: BeMusicLanesData | undefined, b: BeMusicLanesData | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.dividers !== b.dividers || a.lanes.length !== b.lanes.length)
    return false;
  return a.lanes.every((lane, index) => {
    const other = b.lanes[index]!;
    return (
      lane.x === other.x &&
      lane.w === other.w &&
      lane.top === other.top &&
      lane.bottom === other.bottom &&
      lane.kind === other.kind &&
      lane.beam === other.beam &&
      (lane.holding === true) === (other.holding === true)
    );
  });
}

export function sameJudgeLine(a: BeMusicJudgeLineData | undefined, b: BeMusicJudgeLineData | undefined): boolean {
  if (a === b) return true;
  if (
    a === undefined ||
    b === undefined ||
    a.previewHeight !== b.previewHeight ||
    a.y !== b.y ||
    a.runs.length !== b.runs.length
  )
    return false;
  return a.runs.every((run, index) => {
    const other = b.runs[index]!;
    return run.left === other.left && run.right === other.right && run.y === other.y;
  });
}

export function sameLaneCovers(a: BeMusicLaneCoversData | undefined, b: BeMusicLaneCoversData | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.areas.length !== b.areas.length) return false;
  return a.areas.every((area, index) => {
    const other = b.areas[index]!;
    return (
      area.left === other.left &&
      area.right === other.right &&
      area.top === other.top &&
      area.bottom === other.bottom &&
      area.sudden === other.sudden &&
      area.hidden === other.hidden &&
      (area.lift ?? 0) === (other.lift ?? 0)
    );
  });
}

/** Nothing scrolls down the lanes: no note (invisible ones included), long note, FREE ZONE, mine or measure line. */
export function blankNotes(data: BeMusicNotesData): boolean {
  return (
    data.notes.length === 0 &&
    data.longNotes.length === 0 &&
    (data.freeZones?.length ?? 0) === 0 &&
    data.mines.length === 0 &&
    data.measureLines.length === 0 &&
    (data.invisibleNotes?.length ?? 0) === 0
  );
}

/** Notes move every frame while any shows; only two frames without any are the same. */
export function sameNotes(a: BeMusicNotesData | undefined, b: BeMusicNotesData | undefined): boolean {
  if (a === b) return true;
  return a !== undefined && b !== undefined && blankNotes(a) && blankNotes(b);
}

/** Bombs fade every frame while any shows; only two frames without any are the same. */
export function sameBombs(a: BeMusicBombsData | undefined, b: BeMusicBombsData | undefined): boolean {
  if (a === b) return true;
  return a !== undefined && b !== undefined && a.bombs.length === 0 && b.bombs.length === 0;
}

/**
 * Two BGA frames are the same when they composite the same still images the same way. A video, or a canvas (a keyed
 * or cropped video, a tinted image), changes its pixels under the same object, so a frame showing one is never the same.
 */
export function sameBGA(a: BeMusicBGAData | undefined, b: BeMusicBGAData | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.shown !== b.shown) return false;
  if (!a.shown) return true;
  return sameBGAFrame(a.frame, b.frame);
}

type BGAStack = Omit<BeMusicBGAFrame, 'stacks'> & { alpha?: number };

function sameBGAFrame(a: BeMusicBGAFrame | undefined, b: BeMusicBGAFrame | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (!sameStack(a, b)) return false;
  if (a.stacks === undefined || b.stacks === undefined) return a.stacks === b.stacks;
  return a.stacks.length === b.stacks.length && a.stacks.every((stack, index) => sameStack(stack, b.stacks![index]!));
}

const TRACKS = ['base', 'layer', 'layer2', 'poor'] as const;

function sameStack(a: BGAStack, b: BGAStack): boolean {
  if (
    a.alpha !== b.alpha ||
    a.bgaMode !== b.bgaMode ||
    a.poorActive !== b.poorActive ||
    a.poorOverlays !== b.poorOverlays ||
    !sameRecord(a.opacity, b.opacity) ||
    !sameOrigins(a.origins, b.origins)
  )
    return false;
  return ([...TRACKS, 'videoFile'] as const).every((track) => {
    const image = a[track];
    return image === b[track] && (image === undefined || isStillImage(image));
  });
}

function sameOrigins(a: BGAStack['origins'], b: BGAStack['origins']): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return TRACKS.every((track) => sameRecord(a[track], b[track]));
}

function sameRecord<T extends object>(a: T | undefined, b: T | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** An image whose pixels never change: a decoded bitmap or an `<img>`. */
function isStillImage(image: BeMusicImage): boolean {
  if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) return true;
  return 'naturalWidth' in image && !('videoWidth' in image);
}
