import { easeOutCubic, type BeMusicEffectLevel } from '@be-music/player-skin-sdk';
import type { FieldBody, FieldTravel } from './light-field.ts';

/**
 * The dive into a chart, shared by the select and decide screens. Picking a chart sends the camera diving down the
 * current, past the body of light, while a dark band opens across the stage and the title gathers on it. The select
 * screen flies the first moments and the decide screen flies on from there: both pose everything from the time since the
 * launch, so nothing jumps between them.
 */

/** How long the dive takes to reach full speed, ms. */
export const DIVE_MS = 700;
/** How long the select screen stays after a chart is picked: long enough for its panels to be gone. */
export const SELECT_OUTRO_MS = 230;
/** How long the decide screen shows. */
export const DECIDE_MS = 1800;
/** Its closing fall to black. */
export const DECIDE_FADE_MS = 320;

/** One moment of the dive; every value runs 0..1 unless noted. */
export interface LaunchPose {
  /** How far the throttle is open. */
  readonly dive: number;
  /** How far the select screen's panels are gone. */
  readonly away: number;
  /** How far the band behind the title has opened. */
  readonly band: number;
  readonly title: number;
  /** The title's letter spacing, px: scattered light gathering into words. */
  readonly tracking: number;
  readonly artist: number;
  readonly genre: number;
  /** The mode, difficulty, level and images, and how far (px) they still have to rise. */
  readonly detail: number;
  readonly detailRise: number;
  /** The fall to black. */
  readonly dark: number;
}

const ramp = (elapsed: number, from: number, length: number): number =>
  Math.max(0, Math.min(1, (elapsed - from) / length));

/**
 * The dive's pose `sinceLaunchMs` after the chart was picked. With effects off everything is in place at once; reduced
 * keeps the fades and drops the moves. `decide` adds the decide screen's closing fall to black (none with effects off).
 */
export function resolveLaunchPose(
  sinceLaunchMs: number,
  effects: BeMusicEffectLevel,
  decide?: { readonly elapsedMs: number; readonly durationMs: number },
): LaunchPose {
  const elapsed = effects === 'off' ? Number.POSITIVE_INFINITY : Math.max(0, sinceLaunchMs);
  const moves = effects === 'full';
  const gather = easeOutCubic(ramp(elapsed, 0, 320));
  const detail = easeOutCubic(ramp(elapsed, 300, 320));
  return {
    dive: ramp(elapsed, 0, DIVE_MS),
    away: easeOutCubic(ramp(elapsed, 0, 180)),
    band: moves ? easeOutCubic(ramp(elapsed, 40, 260)) : ramp(elapsed, 40, 160),
    title: ramp(elapsed, 60, 180),
    tracking: moves ? 1 + 15 * (1 - gather) : 1,
    artist: ramp(elapsed, 170, 160),
    genre: ramp(elapsed, 230, 200),
    detail,
    detailRise: moves ? 10 * (1 - detail) : 0,
    dark:
      decide === undefined || effects === 'off'
        ? 0
        : ramp(decide.elapsedMs, decide.durationMs - DECIDE_FADE_MS, DECIDE_FADE_MS),
  };
}

/** The flight's speed at `dive`, over the `cruise` it left from. */
export function diveSpeed(cruise: number, dive: number, effects: BeMusicEffectLevel): number {
  return cruise + (effects === 'full' ? 7.5 : 1.5) * dive * dive;
}

/** `body` as the camera dives past it: swelling, sliding out of the way of `vanish` and letting go of its light. */
export function passBody(body: FieldBody, vanish: { x: number; y: number }, dive: number): FieldBody {
  if (dive <= 0) return body;
  const near = 1 + 4 * dive * dive;
  return {
    ...body,
    x: vanish.x + (body.x - vanish.x) * near,
    y: vanish.y + (body.y - vanish.y) * near,
    scale: body.scale * near,
    light: body.light * (1 - dive) ** 2,
    gone: Math.min(1, dive * 1.1),
  };
}

/** Where the decide screen sets each line, all centred on `x`. */
export interface DecideLayout {
  readonly x: number;
  /** The band behind the title, and its height once open. */
  readonly bandY: number;
  readonly bandH: number;
  readonly titleY: number;
  readonly artistY: number;
  readonly genreY: number;
  readonly detailY: number;
  /** The box the banner is fitted into. */
  readonly bannerY: number;
  readonly bannerW: number;
  readonly bannerH: number;
  /** The widest a line may run. */
  readonly lineW: number;
}

export function resolveDecideLayout(width: number, height: number): DecideLayout {
  const middle = height / 2;
  const bandH = 84;
  const detailY = middle + bandH / 2 + 24;
  const bannerY = detailY + 24;
  return {
    x: width / 2,
    bandY: middle - bandH / 2,
    bandH,
    titleY: middle - 9,
    artistY: middle + 21,
    genreY: middle - bandH / 2 - 16,
    detailY,
    bannerY,
    bannerW: Math.min(300, width - 80),
    bannerH: Math.max(0, Math.min(80, height - bannerY - 24)),
    lineW: width - 80,
  };
}

/** `width` by `height` scaled down to fit into `maxWidth` by `maxHeight`; never enlarged. */
export function fitInside(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  if (!(width > 0 && height > 0 && maxWidth > 0 && maxHeight > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: width * scale, height: height * scale };
}

/** What the select screen leaves behind for the decide screen to fly on from. */
export interface LaunchHandoff {
  readonly chartId: string;
  readonly launchedAtMs: number;
  /** The clock of the select screen's last frame. */
  readonly leftAtMs: number;
  readonly travel: FieldTravel;
  /** The space's hue, and its cruising speed. */
  readonly hue: number;
  readonly cruise: number;
}

/** How long after the select screen's last frame the decide screen may still take over. */
export const HANDOFF_WINDOW_MS = 1500;

/** Whether `handoff` is this chart's, and fresh. A course's next stage, for one, starts a dive of its own. */
export function acceptsHandoff(handoff: LaunchHandoff | undefined, chartId: string, nowMs: number): boolean {
  if (handoff === undefined || handoff.chartId !== chartId) return false;
  const since = nowMs - handoff.leftAtMs;
  return since >= 0 && since <= HANDOFF_WINDOW_MS;
}

let pending: LaunchHandoff | undefined;

export function leaveHandoff(handoff: LaunchHandoff): void {
  pending = handoff;
}

/** The handoff for `chartId`, if {@link acceptsHandoff}; it is used once. */
export function takeHandoff(chartId: string, nowMs: number): LaunchHandoff | undefined {
  const handoff = pending;
  pending = undefined;
  return acceptsHandoff(handoff, chartId, nowMs) ? handoff : undefined;
}
