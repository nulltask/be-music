import {
  audioDrive,
  backSpinChevron,
  BUTTON_NOTE_LOOKS,
  buttonLaneColor,
  buttonNoteBody,
  comboTier,
  effectProfile,
  hash01,
  hellChargeZigzag,
  longNoteCentreLineAlpha,
  releaseTriangle,
  resolveButtonNoteHeight,
  resolveHellChargeLook,
  resolveLaneRuns,
  resolveLongNoteMarks,
  resolveNoteHeight,
  TAIL_MARK_COLOR,
  TAIL_MARK_RIM,
  type BeMusicButtonColor,
  type BeMusicGameplayLayout,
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
import { portraitKeyCircle, WELL_MARGIN } from './layout.ts';
import { drawRoundKey } from './keys.ts';
import { STAR, INK, LANE_LIGHTS, laneGlow, VOID, type LaneLight } from './style.ts';
import { buttonNoteTexture, NOTE_PAD, noteTexture, quad, riseTexture } from './textures.ts';

/** Beds of the lanes: a white key's a little lighter, so the lanes read apart with nothing in them. */
const WHITE_BED = 0x0c1a2b;
const DARK_BED = 0x040a13;
/** How strongly a pressed key tints its lane. The tint is flat, so a note reads the same anywhere in it. */
const BEAM_ALPHA = 0.17;
/** Thickness of the judgement line, and how far the beat's light rises from it, px. */
const LINE_H = 4;
const BEAT_H = 64;

/**
 * The lanes and the judgement line. Nothing in them glows, and the line never moves: its lower edge is where a note is
 * due. Only the beat shows, as a flat band of light along the line.
 */
export function renderChromesthesiaLanes(context: PixiLanesContext): void {
  const { graphics, lanes, layout, beatPhase, nowMs, combo, effects, audio } = context;
  if (lanes.length === 0) return;
  let top = Number.POSITIVE_INFINITY;
  let bottom = 0;
  for (const lane of lanes) {
    top = Math.min(top, lane.top);
    bottom = Math.max(bottom, lane.bottom);
    drawLane(graphics, lane, layout);
  }
  const runs = resolveLaneRuns(lanes);
  // Each lane draws its left edge; the last one of a bank needs its right one too.
  for (const run of runs) graphics.rect(run.right - 1, top, 1, bottom - top).fill({ color: STAR, alpha: 0.12 });

  const drive = audioDrive(audio, effects);
  const profile = effectProfile(effects);
  const tier = profile.enabled ? comboTier(combo ?? 0) : 0;
  const pulse = (1 - beatPhase) ** 2;
  const light = Math.min(0.5, (0.05 + 0.27 * pulse) * (1 + 0.12 * tier + 0.4 * drive.bass));
  // The line warms as the run builds: blue at rest, violet, then rose and coral in the zone.
  const color = spectrumHex(0.74 - 0.13 * tier + 0.04 * Math.sin(nowMs / 1400), 0.35);
  for (const run of runs) {
    // One bank's lanes share a judgement line; a side's LIFT raises its own.
    const y = lanes.reduce(
      (foot, lane) => (lane.x >= run.left && lane.x < run.right ? Math.max(foot, lane.bottom) : foot),
      top,
    );
    // From wall to wall, as bright at the outer lanes as in the middle.
    const left = run.left - WELL_MARGIN;
    const width = run.right - run.left + 2 * WELL_MARGIN;
    const rise = Math.min(y - LINE_H - top, BEAT_H);
    quad(graphics, riseTexture(), color, light, left, y - LINE_H - rise, width, rise);
    // A dark hairline keeps the line's upper edge sharp against the beat, the notes and the hits.
    graphics.rect(left, y - LINE_H - 1, width, 1).fill({ color: VOID, alpha: 0.9 });
    graphics.rect(left, y - LINE_H, width, LINE_H).fill(mixLight(color, STAR, 0.3));
    graphics.rect(left, y - LINE_H + 1, width, LINE_H - 2).fill(0xffffff);
  }
}

function drawLane(graphics: Graphics, lane: BeMusicLaneFrame, layout: BeMusicGameplayLayout | undefined): void {
  const { x, w, top, bottom, kind, button, beam } = lane;
  const glow = laneGlow(lane);
  const height = Math.max(1, bottom - top);
  const bed = button ? buttonLaneColor(button, DARK_BED) : kind === 'white' ? WHITE_BED : DARK_BED;
  graphics.rect(x, top, w, height).fill({ color: bed, alpha: 0.86 });
  if (beam > 0) graphics.rect(x, top, w, height).fill({ color: glow, alpha: BEAM_ALPHA * beam });
  graphics.rect(x, top, 1, height).fill({ color: glow, alpha: 0.2 });
  if (button) drawButtonKey(graphics, lane, glow, layout);
  else drawKeySliver(graphics, lane, glow);
}

/**
 * The key under a 9 KEY lane, round like the button it stands for. The cabinet draws its own further down. Under a
 * portrait lane there is room for the whole button, clear of the notes on the line; under a landscape touch lane only for
 * a low bar with round ends.
 */
function drawButtonKey(
  graphics: Graphics,
  { x, w, bottom, beam }: BeMusicLaneFrame,
  glow: number,
  layout: BeMusicGameplayLayout | undefined,
): void {
  if (layout?.orientation === 'portrait') {
    drawRoundKey(graphics, portraitKeyCircle(x, w, bottom, layout.stage.height), glow, beam);
    return;
  }
  if (layout?.mode === 'standard') return;
  const width = Math.max(2, w - 2);
  const y = bottom + 4 + beam;
  graphics.roundRect(x + 1, y, width, 10, 5).fill({ color: INK, alpha: 0.9 });
  graphics.roundRect(x + 1, y, width, 10, 5).fill({ color: glow, alpha: 0.3 + 0.7 * beam });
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

/** A 9 KEY note centred on `y`: a round bar in its button's colour. Without a canvas to paint on, a plain one. */
function drawButtonNote(
  graphics: Graphics,
  button: BeMusicButtonColor,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha = 1,
): void {
  const texture = buttonNoteTexture(button, w, h);
  if (texture === Texture.WHITE) {
    graphics.roundRect(x, y - h / 2, w, h, h / 2).fill({ color: BUTTON_NOTE_LOOKS[button].face, alpha });
    return;
  }
  quad(graphics, texture, 0xffffff, alpha, x - NOTE_PAD, y - h / 2 - NOTE_PAD, w + NOTE_PAD * 2, h + NOTE_PAD * 2);
}

export function renderChromesthesiaNote({ graphics, kind, button, x, w, y, whiteLaneWidth }: PixiNoteContext): void {
  const width = Math.max(4, w);
  if (button) {
    drawButtonNote(graphics, button, x, y, width, resolveButtonNoteHeight(width, whiteLaneWidth));
    return;
  }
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
 * A mine is a note turned inside out: the same shape in the same rhythm, dark where a note is bright, in a red frame that
 * throbs, with a filament that stutters. It must read as one thing at a glance: leave it alone. It stays flat in 9 KEY,
 * where the notes are round, but is centred on its judgement position like them.
 */
export function renderChromesthesiaMine(context: PixiNoteContext): void {
  const { graphics, kind, button, x, nowMs, whiteLaneWidth } = context;
  const width = Math.max(4, context.w);
  const height = resolveNoteHeight(width, whiteLaneWidth);
  const y = button ? context.y + Math.round(height / 2) : context.y;
  const alarm = 0.5 + 0.5 * Math.sin((nowMs / 1000) * Math.PI * 4);
  drawNote(graphics, LANE_LIGHTS[kind], x, y, width, height, 'mine');
  // The frame stays inside the note's own place, clear of a note beside it.
  graphics.rect(x, y - height, width, height);
  graphics.stroke({ color: 0xff2440, width: 1.5, alpha: 0.35 + 0.65 * alarm, alignment: 1 });
  for (let link = 0; link * LINK_WIDTH < width - 2; link += 1) {
    if (!mineLinkLit(x, link, nowMs)) continue;
    const left = link * LINK_WIDTH + 1;
    graphics.rect(x + left, y - height / 2 - 0.75, Math.min(LINK_WIDTH - 2, width - 1 - left), 1.5).fill(0xffdce0);
  }
}

/** How opaque a tail nothing is judged at (an LN's, an HLN's) is: the end of the note, but not a thing to hit. */
const LN_TAIL_ALPHA = 0.45;

export function renderChromesthesiaLongNote({
  graphics,
  kind,
  button,
  x,
  w,
  top,
  bottom,
  nowMs,
  mode,
  judgedTail,
  backSpinScratch,
  releaseTail,
  state,
  releasedElapsedMs,
  whiteLaneWidth,
}: PixiLongNoteContext): void {
  const light = LANE_LIGHTS[kind];
  const marks = resolveLongNoteMarks({ mode, judgedTail, backSpinScratch, releaseTail });
  const width = Math.max(4, w);
  const height = button ? resolveButtonNoteHeight(width, whiteLaneWidth) : resolveNoteHeight(width, whiteLaneWidth);
  // A flat cap stands on its judgement position and a round one is centred on it, so between round caps the body follows
  // their curves, and the line down the middle only runs from one to the other.
  const capBottom = button ? height / 2 : 0;
  const bodyTop = button ? top : top - height;
  const bodyH = Math.max(1, bottom - top);
  const lineTop = bodyTop + capBottom;
  const lineH = button ? Math.max(0, bodyH - height) : bodyH;
  const fillBody = (color: number, alpha: number): void => {
    const body = button
      ? graphics.poly(buttonNoteBody(x, width, top, bottom, height))
      : graphics.rect(x, bodyTop, width, bodyH);
    body.fill({ color, alpha });
  };
  // The line down the middle dies out when the player lets go early.
  const line = longNoteCentreLineAlpha(releasedElapsedMs);
  if (marks.hellCharge) {
    // How it stands shows in its colour, its strength and the way its filament runs, all at once.
    const look = resolveHellChargeLook(state, nowMs);
    fillBody(look.color, 0.2 + 0.3 * look.glow);
    const zigzag = hellChargeZigzag(x, width, lineTop, lineTop + lineH, { nowMs, flow: look.flow });
    if (line > 0 && zigzag.length >= 4) {
      graphics.moveTo(zigzag[0]!, zigzag[1]!);
      for (let index = 2; index < zigzag.length; index += 2) graphics.lineTo(zigzag[index]!, zigzag[index + 1]!);
      graphics.stroke({ color: look.lineColor, width: 2, alpha: (0.55 + 0.45 * look.glow) * line });
    }
  } else {
    // A flat sheet of its light with no outline, so the embers rising through it while it is held stand out.
    const body = button ? BUTTON_NOTE_LOOKS[button].face : light.body;
    fillBody(body, 0.25);
    if (line > 0) {
      const centre = x + width / 2;
      const color = mixLight(body, 0xffffff, 0.7);
      graphics.rect(centre - 1, lineTop, 2, lineH).fill({ color, alpha: 0.55 * line });
    }
  }
  // A CN's or HCN's end is judged and drawn like a note; an LN's or HLN's only shows where to let go.
  const tailAlpha = marks.judgedTail ? 1 : LN_TAIL_ALPHA;
  if (button) {
    drawButtonNote(graphics, button, x, bottom, width, height);
    drawButtonNote(graphics, button, x, top, width, height, tailAlpha);
  } else {
    drawNote(graphics, light, x, bottom, width, height);
    drawNote(graphics, light, x, top, width, height, marks.judgedTail ? 'note' : 'tail', tailAlpha);
  }
  if (marks.backSpin || marks.release) {
    // Both point down at the tail. Spin it back here: a hollow chevron. Let go here: a solid triangle.
    const mark = marks.backSpin
      ? backSpinChevron(x, width, top, height)
      : releaseTriangle(x, width, top + capBottom, height, whiteLaneWidth);
    graphics.poly(mark).stroke({ ...TAIL_MARK_RIM, join: 'round' });
    graphics.poly(mark).fill(TAIL_MARK_COLOR);
  }
}
