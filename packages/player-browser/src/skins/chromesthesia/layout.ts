import {
  STAGE_BGA_BAND,
  STAGE_SIDE_COLUMN,
  buttonKeyCircle,
  isSplitPlayfield,
  resolveButtonNoteHeight,
  resolveCabinetLayout,
  resolveJudgeWordY,
  type BeMusicGameplayLayout,
  type BeMusicRect,
  type ButtonKeyCircle,
} from '@be-music/player-skin-sdk';

/** Where the play HUD's parts sit on the 16:9 stage, and on the 9:16 portrait stage. */

/** The landscape touch gauge's slot. */
export const GROOVE = { x: 44, y: 387, w: 200, h: 14 } as const;
/** Side margin of the portrait HUD, and the gutter between its monitor and its column. */
export const PORTRAIT_MARGIN = 12;
export const PORTRAIT_HEADER_H = 40;
/** Room the header leaves in its top corners for the player's own touch controls, px. */
export const TOUCH_CORNER = 52;
/** Bottom of the well under the lanes on the landscape touch stage. */
const TOUCH_WELL_BOTTOM = 344;
/** Height of the judgement tally in the landscape side column (it starts 6 px above the BGA band). */
export const TALLY_HEIGHT = 186;

/** The bar of the gauge itself, whichever arrangement the stage has. */
export function resolveGaugeRect(
  layout: Pick<BeMusicGameplayLayout, 'orientation' | 'mode' | 'twoPlayer' | 'stage' | 'playfield'>,
): BeMusicRect {
  if (layout.orientation !== 'portrait') {
    if (layout.mode === 'standard') return resolveCabinetLayout(layout).gauge;
    return { ...GROOVE, y: GROOVE.y + 2, h: GROOVE.h - 4 };
  }
  const x = PORTRAIT_MARGIN + 4;
  return { x, y: layout.playfield.top - 18, w: layout.stage.width - 2 * x, h: 10 };
}

/** The portrait column right of the monitor, or of a stand-in where the layout has none, split into its three panels. */
export function resolvePortraitColumn(
  stage: { width: number },
  bga: BeMusicRect | undefined,
): { plate: BeMusicRect; score: BeMusicRect; tally: BeMusicRect } {
  const monitor = bga && bga.w > 0 ? bga : { x: PORTRAIT_MARGIN, y: 46, w: 206, h: 206 };
  const x = monitor.x + monitor.w + PORTRAIT_MARGIN;
  const w = stage.width - PORTRAIT_MARGIN - x;
  const gap = 8;
  const plate = { x, y: monitor.y, w, h: 58 };
  const tally = { x, y: monitor.y + monitor.h - 64, w, h: 64 };
  const scoreY = plate.y + plate.h + gap;
  return { plate, score: { x, y: scoreY, w, h: tally.y - gap - scoreY }, tally };
}

/** The shaft a bank of lanes stands in. */
export interface Well extends BeMusicRect {
  /** The level of the water at its foot, clear of the judgement line. */
  surface: number;
}

/** Room (px) between the outer lanes and the walls of their well. */
export const WELL_MARGIN = 4;
/** How far the surface lies over the floor of a well: its troughs stay clear of the gauge's name under it. */
const SURFACE_LIFT = 2;
/** How far under the judgement line the surface lies in a well with no floor on the stage, px. */
const SURFACE_DEPTH = 38;

/** How far the surface lies under the round keys of a 9 KEY well on a portrait stage, px. */
const SURFACE_UNDER_KEYS = 6;

/**
 * The round key under a portrait 9 KEY lane whose judgement line is at `line`: as large as the lane is wide, clear of the
 * notes on the line and inside a stage `stageHeight` tall.
 */
export function portraitKeyCircle(x: number, w: number, line: number, stageHeight: number): ButtonKeyCircle {
  const top = line + resolveButtonNoteHeight(w) / 2;
  return buttonKeyCircle(x, w, top, Math.min(w, stageHeight - top));
}

/** The level of the surface in a portrait well: a little under its keys. */
function portraitSurface({ lanes, playfield: { judgementY }, stage }: BeMusicGameplayLayout): number {
  const lane = lanes.find(({ button }) => button);
  if (!lane) return judgementY + SURFACE_DEPTH;
  const { y, radius } = portraitKeyCircle(lane.x, lane.w, judgementY, stage.height);
  return y + radius + SURFACE_UNDER_KEYS;
}

/** The wells under the lanes: one for the playfield, or one per bank where the monitor stands between them. */
export function resolveWells(layout: BeMusicGameplayLayout): Well[] {
  const { playfield, stage } = layout;
  const portrait = layout.orientation === 'portrait';
  const cabinet = !portrait && layout.mode === 'standard';
  const top = portrait ? playfield.top - 2 : 0;
  let bottom: number = TOUCH_WELL_BOTTOM;
  if (portrait) bottom = stage.height;
  else if (cabinet) {
    const { keys } = resolveCabinetLayout(layout);
    bottom = keys.y + keys.h + 4;
  }
  const well = ({ left, right }: { left: number; right: number }): Well => ({
    x: left - WELL_MARGIN,
    y: top,
    w: right - left + 2 * WELL_MARGIN,
    h: bottom - top,
    surface: portrait ? portraitSurface(layout) : bottom - SURFACE_LIFT,
  });
  if (cabinet && isSplitPlayfield(playfield)) {
    return Object.values(playfield.sides).flatMap((side) => (side ? [well(side)] : []));
  }
  return [well(playfield)];
}

/** The judgement word's height: fixed on the landscape stage, a little over halfway down the lanes on a portrait one. */
export function resolveWordY(layout: BeMusicGameplayLayout): number {
  const { top, judgementY } = layout.playfield;
  const y = layout.orientation !== 'portrait' ? 236 : Math.round(top + (judgementY - top) * 0.58);
  return resolveJudgeWordY(y, layout.playfield);
}

/**
 * Where a combo milestone plays without a monitor to play it on: the side column under the judgement tally. `undefined`
 * where there is a monitor, or where the lanes reach into the column.
 */
export function resolveMilestoneSpot(
  layout: Pick<BeMusicGameplayLayout, 'orientation' | 'bga' | 'playfield'>,
): { x: number; y: number; w: number } | undefined {
  if (layout.orientation === 'portrait' || (layout.bga && layout.bga.w > 0)) return undefined;
  if (layout.playfield.right > STAGE_SIDE_COLUMN.x) return undefined;
  const top = STAGE_BGA_BAND.top - 6 + TALLY_HEIGHT;
  return {
    x: STAGE_SIDE_COLUMN.x + STAGE_SIDE_COLUMN.w / 2,
    y: Math.round((top + STAGE_BGA_BAND.bottom) / 2) - 10,
    w: STAGE_SIDE_COLUMN.w,
  };
}
