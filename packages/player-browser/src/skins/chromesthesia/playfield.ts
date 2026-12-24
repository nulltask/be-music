import {
  audioDrive,
  backSpinChevron,
  comboTier,
  effectProfile,
  hash01,
  hellChargeZigzag,
  longNoteCentreLineAlpha,
  resolveHellChargeLook,
  resolveLaneRuns,
  resolveLongNoteMarks,
  resolveNoteHeight,
  type BeMusicLaneFrame,
} from '@be-music/player-skin-sdk';
import { Texture, type Graphics } from 'pixi.js';
import {
  wheelArrowPoints,
  type PixiLanesContext,
  type PixiLongNoteContext,
  type PixiNoteContext,
} from '../pixi-kit/index.ts';
import { mixLight, spectrumHex } from './color.ts';
import { playSpaceFor, waveOf } from './play-space.ts';
import { STAR, INK, LANE_LIGHTS, VOID, type LaneLight } from './style.ts';
import type { LineWave } from './wave.ts';
import { NOTE_PAD, lightTexture, noteTexture, poolTexture, quad, ribbonTexture, shaftTexture } from './textures.ts';

/** How far a key beam reaches up its lane, px. */
const BEAM_HEIGHT = 250;
/** Beds of the lanes: a white key's a little lighter, so the lanes read apart with nothing in them. */
const WHITE_BED = 0x0c1a2b;
const DARK_BED = 0x040a13;

export function renderChromesthesiaLanes(context: PixiLanesContext): void {
  const { graphics, lanes, beatPhase, nowMs, combo, effects, audio } = context;
  if (lanes.length === 0) return;
  let top = Number.POSITIVE_INFINITY;
  let bottom = 0;
  for (const lane of lanes) {
    top = Math.min(top, lane.top);
    bottom = Math.max(bottom, lane.bottom);
    drawLane(graphics, lane);
  }
  const runs = resolveLaneRuns(lanes);
  // Each lane draws its left edge; the last one of a bank needs its right one too.
  for (const run of runs) graphics.rect(run.right - 1, top, 1, bottom - top).fill({ color: STAR, alpha: 0.12 });

  const drive = audioDrive(audio, effects);
  const profile = effectProfile(effects);
  const tier = profile.enabled ? comboTier(combo ?? 0) : 0;
  const pulse = (1 - beatPhase) ** 2;
  const space = playSpaceFor(graphics);
  // The line warms as the run builds: blue at rest, violet, then rose and coral in the zone.
  const color = spectrumHex(0.74 - 0.13 * tier + 0.04 * Math.sin(nowMs / 1400), 0.35);
  runs.forEach((run, index) => {
    // One bank's lanes share a judgement line; a side's LIFT raises its own.
    const y = lanes.reduce(
      (foot, lane) => (lane.x >= run.left && lane.x < run.right ? Math.max(foot, lane.bottom) : foot),
      top,
    );
    const width = run.right - run.left;
    const swell = Math.min(y - top, 34 + 84 * pulse * (0.7 + 0.3 * drive.bass + 0.08 * tier));
    const light = Math.min(0.75, (0.09 + 0.34 * pulse) * (1 + 0.22 * tier + 0.7 * drive.bass));
    quad(graphics, poolTexture(), color, light, run.left, y - 3 - swell, width, swell);
    const wave = waveOf(space, index);
    wave.step(profile.enabled ? space.dt : 0);
    if (!wave.still) drawWave(graphics, wave, run.left, width, y - 2, color);
    // What the player reads never moves: the line's lower edge is where a note is due.
    graphics.rect(run.left, y - 3, width, 3).fill({ color: mixLight(color, STAR, 0.45), alpha: 0.85 });
    graphics.rect(run.left, y - 2, width, 1).fill(0xffffff);
  });
}

function drawLane(graphics: Graphics, lane: BeMusicLaneFrame): void {
  const { x, w, top, bottom, kind, beam } = lane;
  const { glow } = LANE_LIGHTS[kind];
  const height = Math.max(1, bottom - top);
  graphics.rect(x, top, w, height).fill({ color: kind === 'white' ? WHITE_BED : DARK_BED, alpha: 0.86 });
  if (beam > 0) {
    // Light standing in the lane: it thins out from the top as the key comes up.
    const light = beam * beam * (3 - 2 * beam);
    const reach = Math.min(height, BEAM_HEIGHT * (0.5 + 0.5 * light));
    quad(graphics, shaftTexture(), glow, light * 0.85, x, bottom - reach, w, reach);
    const foot = Math.min(height, 34);
    quad(graphics, poolTexture(), 0xffffff, light * 0.42, x, bottom - foot, w, foot);
  }
  quad(graphics, shaftTexture(), glow, 0.55, x, top, 1, height);
  drawKeySliver(graphics, lane, glow);
}

/** The sliver of glass under a lane that stands for its key where the keys themselves are not drawn. */
function drawKeySliver(graphics: Graphics, { x, w, bottom, kind, beam }: BeMusicLaneFrame, glow: number): void {
  const width = Math.max(2, w - 2);
  const y = bottom + 4 + beam;
  graphics.rect(x + 1, y, width, 10).fill({ color: INK, alpha: 0.9 });
  if (beam > 0) graphics.rect(x + 1, y, width, 10).fill({ color: glow, alpha: 0.85 * beam });
  graphics.rect(x + 2, y + 9, Math.max(1, width - 2), 1).fill({ color: glow, alpha: 0.45 + 0.55 * beam });
  const arrow = wheelArrowPoints(kind, x + w / 2, y + 4.5, Math.min(3.5, (w - 2) / 3));
  if (arrow) graphics.poly(arrow).fill({ color: beam > 0.6 ? VOID : glow, alpha: 0.95 });
}

/** The line in motion: a bright thread over a soft one. */
function drawWave(graphics: Graphics, wave: LineWave, left: number, width: number, y: number, color: number): void {
  const steps = Math.max(12, Math.min(64, Math.round(width / 5)));
  for (const [stroke, alpha, tint] of [
    [5, 0.2, color],
    [1.3, 0.9, STAR],
  ] as const) {
    graphics.moveTo(left, y - wave.heightAt(0));
    for (let step = 1; step <= steps; step += 1) {
      const at = step / steps;
      graphics.lineTo(left + width * at, y - wave.heightAt(at));
    }
    graphics.stroke({ color: tint, width: stroke, alpha, join: 'round' });
  }
}

/** A note standing on `y`, its bottom edge. Without a canvas to paint on, a plain bar. */
function drawNote(
  graphics: Graphics,
  light: LaneLight,
  x: number,
  y: number,
  w: number,
  h: number,
  look: 'note' | 'tail' | 'mine' = 'note',
  alpha = 1,
): void {
  const texture = noteTexture(light, w, h, look);
  if (texture === Texture.WHITE) {
    graphics.rect(x, y - h, w, h).fill({ color: look === 'mine' ? 0xc4142c : light.body, alpha });
    return;
  }
  quad(graphics, texture, 0xffffff, alpha, x - NOTE_PAD, y - h - NOTE_PAD, w + NOTE_PAD * 2, h + NOTE_PAD * 2);
}

export function renderChromesthesiaNote({ graphics, kind, x, w, y, whiteLaneWidth }: PixiNoteContext): void {
  const width = Math.max(4, w);
  drawNote(graphics, LANE_LIGHTS[kind], x, y, width, resolveNoteHeight(width, whiteLaneWidth));
}

/** Width (px) of one link of a mine's filament, gap included, and how often (per second) it re-rolls which are lit. */
const LINK_WIDTH = 6;
const LINK_HZ = 13;

/** Whether link `link` of the broken filament of a mine in the lane at `laneX` is lit at `nowMs`: about two in three. */
export function mineLinkLit(laneX: number, link: number, nowMs: number): boolean {
  const roll = Math.floor((nowMs / 1000) * LINK_HZ);
  return hash01(Math.round(laneX) * 97 + link * 23 + roll * 6151) > 0.36;
}

/**
 * A mine is a note turned inside out: the same shape in the same rhythm, dark where a note is bright, in a red halo that
 * throbs, with a filament that stutters. It must read as one thing at a glance: leave it alone.
 */
export function renderChromesthesiaMine({ graphics, kind, x, w, y, nowMs, whiteLaneWidth }: PixiNoteContext): void {
  const width = Math.max(4, w);
  const height = resolveNoteHeight(width, whiteLaneWidth);
  const alarm = 0.5 + 0.5 * Math.sin((nowMs / 1000) * Math.PI * 4);
  const halo = height * 5;
  quad(graphics, lightTexture(), 0xff2440, 0.4 + 0.5 * alarm, x - 10, y - (height + halo) / 2, width + 20, halo);
  drawNote(graphics, LANE_LIGHTS[kind], x, y, width, height, 'mine');
  for (let link = 0; link * LINK_WIDTH < width - 2; link += 1) {
    if (!mineLinkLit(x, link, nowMs)) continue;
    const left = link * LINK_WIDTH + 1;
    graphics.rect(x + left, y - height / 2 - 0.75, Math.min(LINK_WIDTH - 2, width - 1 - left), 1.5).fill(0xffdce0);
  }
}

/** How opaque an LN's tail is: the end of the note, but not a thing to hit. */
const LN_TAIL_ALPHA = 0.45;
/** Glints running down a held note: the space between them (px) and their speed (px/s). */
const GLINT_SPACING = 58;
const GLINT_SPEED = 120;

export function renderChromesthesiaLongNote({
  graphics,
  kind,
  x,
  w,
  top,
  bottom,
  nowMs,
  mode,
  backSpinScratch,
  state,
  releasedElapsedMs,
  whiteLaneWidth,
}: PixiLongNoteContext): void {
  const light = LANE_LIGHTS[kind];
  const marks = resolveLongNoteMarks({ mode, backSpinScratch });
  const width = Math.max(4, w);
  const height = resolveNoteHeight(width, whiteLaneWidth);
  const bodyTop = top - height;
  const bodyH = Math.max(1, bottom - top);
  const held = state === 'held';
  // The line down the middle dies out when the player lets go early.
  const line = longNoteCentreLineAlpha(releasedElapsedMs);
  if (marks.hellCharge) {
    // How it stands shows in its colour, its glow and the way its filament runs, all at once.
    const look = resolveHellChargeLook(state, nowMs);
    if (look.glow > 0) {
      graphics.rect(x - 3, bodyTop, width + 6, bodyH).fill({ color: look.color, alpha: 0.26 * look.glow });
    }
    quad(graphics, ribbonTexture(look.color), 0xffffff, 0.5 + 0.5 * look.glow, x, bodyTop, width, bodyH);
    const zigzag = hellChargeZigzag(x, width, bodyTop, bodyTop + bodyH, { nowMs, flow: look.flow });
    if (line > 0 && zigzag.length >= 4) {
      graphics.moveTo(zigzag[0]!, zigzag[1]!);
      for (let index = 2; index < zigzag.length; index += 2) graphics.lineTo(zigzag[index]!, zigzag[index + 1]!);
      graphics.stroke({ color: look.lineColor, width: 2, alpha: (0.55 + 0.45 * look.glow) * line });
    }
    if (look.glow > 0) {
      const halo = height * 5;
      quad(graphics, lightTexture(), look.color, look.glow, x - 10, bottom - (height + halo) / 2, width + 20, halo);
    }
  } else {
    quad(graphics, ribbonTexture(light.body), 0xffffff, held ? 1 : 0.72, x, bodyTop, width, bodyH);
    if (line > 0) {
      const centre = x + width / 2;
      const color = mixLight(light.body, 0xffffff, 0.7);
      graphics.rect(centre - 1, bodyTop, 2, bodyH).fill({ color, alpha: (held ? 0.85 : 0.5) * line });
      if (held) drawGlints(graphics, centre, bodyTop, bodyTop + bodyH, nowMs);
    }
  }
  drawNote(graphics, light, x, bottom, width, height);
  // A CN's or HCN's end is judged and drawn like a note; an LN's only shows where to let go.
  if (marks.judgedTail) drawNote(graphics, light, x, top, width, height);
  else drawNote(graphics, light, x, top, width, height, 'tail', LN_TAIL_ALPHA);
  if (marks.backSpin) {
    // Spin it back here: a chevron pointing back up the lane.
    const chevron = backSpinChevron(x, width, top, height);
    graphics.poly(chevron).stroke({ color: VOID, width: 2, alpha: 0.9 });
    graphics.poly(chevron).fill(0xffffff);
  }
}

/** Light running down a held note's filament into the line, so holding reads as something flowing. */
function drawGlints(graphics: Graphics, centre: number, top: number, bottom: number, nowMs: number): void {
  const travel = ((nowMs / 1000) * GLINT_SPEED) % GLINT_SPACING;
  for (let y = bottom - GLINT_SPACING + travel; y > top - 14; y -= GLINT_SPACING) {
    const from = Math.max(top, y);
    const to = Math.min(bottom, y + 26);
    if (to > from) quad(graphics, lightTexture(), 0xffffff, 0.9, centre - 4, from, 8, to - from);
  }
}
