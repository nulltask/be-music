import { Color, FillGradient, type Graphics, type Container } from 'pixi.js';
import { BurstFields, drawSkirt, drawSparks } from './burst.ts';
import { emberColor, hsvToHex } from './space.ts';
import {
  BURST_FRAME_BUDGET,
  BURST_SKIRT_FRAME_BUDGET,
  burstGrainCount,
  judgmentParticleMultiplier,
} from './burst-budget.ts';
import { buttonKeyAlpha, drawButtonKey, drawReticle } from './draw.ts';
import { SYN_GLOW_SIZE, SYN_LIME, SYN_VOID, synGlowTexture } from './style.ts';
import {
  audioDrive,
  type BeMusicBomb,
  type BeMusicButtonColor,
  BUTTON_NOTE_LOOKS,
  buttonKeyCircle,
  buttonLaneColor,
  buttonNoteBars,
  buttonNoteBody,
  type BeMusicGameplayLayout,
  type BeMusicLaneKind,
  comboTier,
  effectProfile,
  hash01,
  clampHoldSparkX,
  holdSeed,
  holdSparks,
  resolveLaneRuns,
  type BeMusicLaneFrame,
  backSpinChevron,
  hellChargeZigzag,
  longNoteCentreLineAlpha,
  releaseTriangle,
  resolveButtonNoteHeight,
  resolveNoteHeight,
  resolveHellChargeLook,
  resolveLongNoteMarks,
  TAIL_MARK_COLOR,
  TAIL_MARK_RIM,
} from '@be-music/player-skin-sdk';
import {
  type PixiBombsContext,
  type PixiLanesContext,
  type PixiLongNoteContext,
  type PixiNoteContext,
  type ChildPool,
  keyBeamGradient,
  RetainedShapes,
  retainedShapesFor,
  type ShapeBuilder,
  wheelArrowPoints,
  SkinGraphics,
} from '../pixi-kit/index.ts';

/** Per-lane-class light: note body, glow hue (0..1), and the colour the lane beam / key cap light up in. */
interface LaneLight {
  body: number;
  glow: number;
  hue: number;
}

// Readable first, in the skin's ember palette: white keys burn warm white-gold with an ember halo, black keys run
// electric blue, scratch hot magenta.
/**
 * Lane lights. `body` colours the notes: they differ in lightness as well as hue (white, deep blue, hot magenta) so the
 * three lane kinds stay apart at a glance, even on a lit beam; `glow` colours beams, halos, and bursts.
 */
const SCRATCH_LIGHT: LaneLight = { body: 0xff2b8a, glow: 0xff3d9e, hue: 0.92 };
// The 24 / 48 KEY wheel stands where the scratch would, and burns the same magenta.
const LIGHTS: Record<BeMusicLaneKind, LaneLight> = {
  white: { body: 0xffffff, glow: 0xff7a1e, hue: 0.07 },
  // Lighter than a pure blue: a dark body melts into the note's dark rim and reads thinner than a white note.
  black: { body: 0x4a86ff, glow: 0x3fb4ff, hue: 0.57 },
  scratch: SCRATCH_LIGHT,
  'wheel-up': SCRATCH_LIGHT,
  'wheel-down': SCRATCH_LIGHT,
  pedal: { body: 0xb6f03c, glow: SYN_LIME, hue: 0.22 },
};

/** The colour a lane's beam, rail, key and hold glow burn in: in 9 KEY its button's, as its notes. */
function laneGlow({ kind, button }: Pick<BeMusicLaneFrame, 'kind' | 'button'>): number {
  return button ? BUTTON_NOTE_LOOKS[button].face : LIGHTS[kind].glow;
}

export const SYNESTHESIA_BOMB_DURATION_MS = 620;

/** Share of the bomb's life (`t`) the lock-on's centre cross shows for. */
const BOMB_CROSS_SPAN = 0.3;

/** How long the bombs' centre cross takes to turn once, in ms. */
const BOMB_CROSS_TURN_MS = 3600;

/**
 * Angle in radians of the bombs' centre cross at `nowMs`, in screen space where y points down, so the negative result
 * turns it counter-clockwise on screen. The cross turns all the time, shown or not, once every
 * {@link BOMB_CROSS_TURN_MS}: a bomb shows it at the angle it has reached, and every bomb on screen shares it. Below
 * full effects (`amount < 1`) the cross holds still.
 */
export function synesthesiaBombCrossAngle(nowMs: number, amount: number): number {
  if (amount < 1 || !Number.isFinite(nowMs)) return 0;
  const turns = (((nowMs % BOMB_CROSS_TURN_MS) + BOMB_CROSS_TURN_MS) % BOMB_CROSS_TURN_MS) / BOMB_CROSS_TURN_MS;
  return -2 * Math.PI * turns;
}

/** Near-black bed of the lanes. */
const LANE_BED = 0x050201;

/**
 * The key under a 9 KEY lane, round like the controller's buttons. The cabinet layout has its own keys further down
 * (`cabinet.ts`), so nothing goes here. A portrait stage has room for a whole button under the notes on the line; the
 * landscape touch layout only for a low bar with round ends, which those notes cover.
 */
function drawButtonLaneKey(
  shapes: RetainedShapes,
  { x, w, bottom, beam }: BeMusicLaneFrame,
  color: number,
  layout: BeMusicGameplayLayout | undefined,
): void {
  if (layout?.orientation === 'portrait') {
    const y = bottom + resolveButtonNoteHeight(w) / 2;
    const key = buttonKeyCircle(x, w, y, Math.min(w, layout.stage.height - y));
    drawButtonKey(shapes, key, color, beam);
  } else if (layout?.mode !== 'standard') {
    const barW = Math.max(2, w - 2);
    shapes.draw(BUTTON_BAR, x + 1, bottom + 3, barW, 10, SYN_VOID, 0.85);
    shapes.draw(BUTTON_BAR, x + 1, bottom + 3, barW, 10, color, buttonKeyAlpha(beam));
  }
}

const BUTTON_BAR: ShapeBuilder = (graphics, x, y, w, h) => {
  graphics.roundRect(x, y, w, h, 5).fill(0xffffff);
};

const WHEEL_ARROWS = { 'wheel-up': wheelArrow('wheel-up'), 'wheel-down': wheelArrow('wheel-down') } as const;

/** The arrow of a `kind` lane ({@link wheelArrowPoints}), as large as its square. */
function wheelArrow(kind: 'wheel-up' | 'wheel-down'): ShapeBuilder {
  return (graphics, x, y, w) => {
    graphics.poly(wheelArrowPoints(kind, x + w / 2, y + w / 2, w / 2)!).fill(0xffffff);
  };
}

export function renderSynesthesiaLanes({
  graphics,
  lanes,
  layout,
  beatPhase,
  nowMs,
  combo,
  effects,
  audio,
}: PixiLanesContext): void {
  const shapes = retainedShapesFor(graphics);
  const pulse = (1 - beatPhase) ** 2;
  const drive = audioDrive(audio, effects);
  // The judgement line burns brighter as the run builds, and cycles the spectrum once it is in the zone.
  const tier = effectProfile(effects).enabled ? comboTier(combo ?? 0) : 0;
  // ...and swells on every bass hit of the mix.
  const heat = 1 + 0.3 * tier + 0.9 * drive.bass;
  // Stepped through 17 shades so the cached beat gradient (one per colour) stays bounded.
  const lineColor = tier >= 3 ? emberColor(0.55 + (0.35 * Math.round(8 * Math.sin(nowMs / 700))) / 8) : 0xff8a2a;
  let gridTop = Number.POSITIVE_INFINITY;
  let gridBottom = 0;
  let gridLeft = Number.POSITIVE_INFINITY;
  for (const lane of lanes) {
    const { x, w, top, bottom } = lane;
    const glow = laneGlow(lane);
    const laneHeight = Math.max(1, bottom - top);
    gridTop = Math.min(gridTop, top);
    gridBottom = Math.max(gridBottom, bottom);
    gridLeft = Math.min(gridLeft, x);

    // Near-black bed, so the particle world behind the playfield reads only as a faint depth cue; white-key lanes take
    // a warmer, lifted bed so they read apart from the black keys and the scratch. A 9 KEY lane is tinted its button's
    // colour instead.
    if (lane.button) shapes.rect(x, top, w, laneHeight, buttonLaneColor(lane.button, LANE_BED), 0.88);
    else if (lane.kind === 'white') shapes.rect(x, top, w, laneHeight, 0x180c06, 0.88);
    else shapes.rect(x, top, w, laneHeight, LANE_BED, 0.8);

    // Key beam: a column of the lane's light, near solid at the judgement line and easing out up the lane, so a press
    // reads clearly while the notes still on their way down keep their contrast.
    const beam = Math.max(0, lane.beam);
    const beamAlpha = beam * beam * (3 - 2 * beam);
    const beamHeight = Math.min(laneHeight, 250);
    shapes.stretch(
      gradientFill(keyBeamGradient(glow)),
      x,
      bottom - beamHeight,
      w,
      beamHeight,
      0xffffff,
      beamAlpha * 0.9,
    );
    const coreHeight = Math.min(laneHeight, 26);
    const core = gradientFill(resolveColumnGradient(0xffffff));
    shapes.stretch(core, x, bottom - coreHeight, w, coreHeight, 0xffffff, beamAlpha * 0.25);

    // Fill the beam edge to edge, then redraw the rail so it remains a crisp boundary.
    shapes.stretch(gradientFill(resolveColumnGradient(glow)), x, top, 1, laneHeight, 0xffffff, 0.5);

    if (lane.button) {
      drawButtonLaneKey(shapes, lane, glow, layout);
      continue;
    }

    // Key caps: a glass sliver that lights up in the lane's colour on press.
    const pressed = lane.beam > 0.6;
    shapes.rect(x + 1, bottom + 4, Math.max(2, w - 2), 10, pressed ? glow : 0x140804, 0.9);
    shapes.rect(x + 1, bottom + 13, Math.max(2, w - 2), 1, glow, pressed ? 1 : 0.45);
    // A wheel lane's cap carries the way it turns.
    if (lane.kind === 'wheel-up' || lane.kind === 'wheel-down') {
      const size = Math.min(3.5, (w - 2) / 3);
      const color = pressed ? 0x140804 : glow;
      shapes.draw(WHEEL_ARROWS[lane.kind], x + w / 2 - size, bottom + 8.5 - size, size * 2, size * 2, color, 0.95);
    }
  }
  if (lanes.length === 0) return;
  // Close each play side's grid on its right edge (each lane only draws its left hairline).
  const runs = resolveLaneRuns(lanes);
  for (const run of runs) {
    shapes.rect(run.right - 1, gridTop, 1, Math.max(1, gridBottom - gridTop), 0xff7a1e, 0.25);
  }

  // Judgement line: a crisp white filament with no bloom around it — one per play side, so it never crosses the gap
  // between the double-play banks, at that side's lanes' foot (a side's LIFT raises it). The beat rises above it
  // instead: an ember wash fading up the lanes that leaps tall and bright on each beat and settles back before the next.
  const beatAlpha = Math.min(1, (0.1 + 0.55 * pulse) * heat);
  for (const run of runs) {
    const lineW = run.right - run.left;
    const y = lanes.reduce(
      (foot, lane) => (lane.x >= run.left && lane.x < run.right ? Math.max(foot, lane.bottom) : foot),
      gridTop,
    );
    const beatHeight = Math.min(y - gridTop, 36 + 110 * pulse * (0.7 + 0.3 * heat));
    const wash = gradientFill(beatGradient(lineColor));
    shapes.stretch(wash, run.left, y - 3 - beatHeight, lineW, beatHeight, 0xffffff, beatAlpha);
    shapes.rect(run.left, y - 3, lineW, 3, 0xffd08a, 0.85);
    shapes.rect(run.left, y - 2, lineW, 1, 0xffffff, 1);
  }
}

export function renderSynesthesiaNote({ graphics, kind, button, x, w, y, whiteLaneWidth }: PixiNoteContext): void {
  const bodyW = Math.max(4, w);
  if (button) {
    drawButtonNote(graphics, x, y, bodyW, resolveButtonNoteHeight(bodyW, whiteLaneWidth), button);
    return;
  }
  drawNote(retainedShapesFor(graphics), x, y, bodyW, resolveNoteHeight(bodyW, whiteLaneWidth), LIGHTS[kind]);
}

/** Width (px) of one segment of a mine's broken filament, gap included. */
const MINE_SEGMENT = 6;
/** How often (per second) the mine's filament re-rolls which segments are lit. */
const MINE_FLICKER_HZ = 14;

/**
 * Whether segment `segment` of the broken filament of a mine in the lane at `laneX` is lit at play time `nowMs`: about
 * two in three are, re-rolled {@link MINE_FLICKER_HZ} times a second, so the filament stutters like a failing light.
 */
export function mineFilamentLit(laneX: number, segment: number, nowMs: number): boolean {
  const tick = Math.floor((nowMs / 1000) * MINE_FLICKER_HZ);
  return hash01(Math.round(laneX) * 131 + segment * 17 + tick * 7919) > 0.35;
}

/**
 * A mine: shaped like a note so it reads in the same rhythm, but bright crimson in a throbbing red halo, with a broken,
 * flickering filament where a note carries its clean white one — a note that has gone wrong, to be left alone.
 */
export function renderSynesthesiaMine({
  graphics,
  button,
  x,
  w,
  y: judgeY,
  nowMs,
  whiteLaneWidth,
}: PixiNoteContext): void {
  const bodyW = Math.max(4, w);
  const noteHeight = resolveNoteHeight(bodyW, whiteLaneWidth);
  // In 9 KEY a mine is centred on its judgement position, like the notes beside it.
  const y = button ? judgeY + Math.round(noteHeight / 2) : judgeY;
  // A red halo that throbs like a warning light (twice a second), so the mine stands out of the lane at a glance.
  const alarm = 0.5 + 0.5 * Math.sin((nowMs / 1000) * Math.PI * 4);
  const shapes = retainedShapesFor(graphics);
  const top = y - noteHeight;
  shapes.rect(x - 4, top - 4, bodyW + 8, noteHeight + 8, 0xff2030, 0.18 + 0.22 * alarm);
  shapes.rect(x - 1, top - 1, bodyW + 2, noteHeight + 2, 0x05010a, 0.9);
  shapes.rect(x, top, bodyW, noteHeight, 0xc4142c, 1);
  shapes.draw(MINE_RIM, x, top, bodyW, noteHeight, 0xff6070, 1);
  shapes.rect(x, top, bodyW, 2, 0xff8a94, 0.9);
  // The broken filament burns white-hot where a note's runs clean.
  for (let segment = 0; segment * MINE_SEGMENT < bodyW; segment += 1) {
    const left = segment * MINE_SEGMENT;
    const lit = mineFilamentLit(x, segment, nowMs) ? 1 : 0;
    const segmentW = Math.min(MINE_SEGMENT - 2, bodyW - left);
    shapes.rect(x + left, y - Math.round(noteHeight / 2) - 1, segmentW, 2, 0xffe0e0, lit);
  }
}

/** A hairline just inside the mine's edge. */
const MINE_RIM: ShapeBuilder = (graphics, x, y, w, h) => {
  graphics.rect(x, y, w, h).stroke({ color: 0xffffff, width: 1, alignment: 1 });
};

export function renderSynesthesiaLongNote({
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
  const light = LIGHTS[kind];
  const marks = resolveLongNoteMarks({ mode, judgedTail, backSpinScratch, releaseTail });
  const bodyX = x;
  const bodyW = Math.max(4, w);
  // A note is as tall as a share of its lane's width (every note as a white key's), standing on its bottom edge.
  const noteHeight = button ? resolveButtonNoteHeight(bodyW, whiteLaneWidth) : resolveNoteHeight(bodyW, whiteLaneWidth);
  // A round cap is centred on its judgement position, a flat one stands on it. The body runs between two round caps
  // along their curves, and the filament only between them.
  const capBottom = button ? noteHeight / 2 : 0;
  const bodyTop = button ? top : top - noteHeight;
  const bodyH = Math.max(1, bottom - top);
  const lineTop = bodyTop + capBottom;
  const lineH = button ? Math.max(0, bodyH - noteHeight) : bodyH;
  const traceBody = (): Graphics =>
    button
      ? graphics.poly(buttonNoteBody(bodyX, bodyW, top, bottom, noteHeight, 1))
      : graphics.rect(bodyX + 1, bodyTop, bodyW - 2, bodyH);
  // A hell charge note shows how it stands (`resolveHellChargeLook`): its colour, its glow and its zigzag filament's
  // motion change together — HELL violet with a still zigzag before it is reached, a bright orange glow with the zigzag
  // flowing into the line while it charges, a dim red with the zigzag flowing back up while it drains.
  const look = marks.hellCharge ? resolveHellChargeLook(state, nowMs) : undefined;
  // A plain hold is rectangles alone, which keep their geometry as it falls. One with anything else on it (a round cap, a
  // zigzag, a mark on its tail) is drawn afresh as a whole, so its parts stay in their order.
  const plain = !button && !look && !marks.backSpin && !marks.release;
  const fills = plain ? retainedShapesFor(graphics) : graphics;
  if (look) {
    if (look.glow > 0)
      graphics.rect(bodyX - 3, bodyTop, bodyW + 6, bodyH).fill({ color: look.color, alpha: 0.3 * look.glow });
    traceBody().fill({ color: look.color, alpha: 0.16 + 0.3 * look.glow });
  } else {
    // A beam of light between head and tail: a translucent core with a bright centre filament.
    if (plain) fillRect(fills, bodyX + 1, bodyTop, bodyW - 2, bodyH, light.body, 0.22);
    else traceBody().fill({ color: button ? BUTTON_NOTE_LOOKS[button].face : light.body, alpha: 0.22 });
  }
  // Let go early, the filament fades out with the hold.
  const line = longNoteCentreLineAlpha(releasedElapsedMs);
  if (!look && line > 0) {
    fillRect(fills, bodyX + bodyW / 2 - 1, lineTop, 2, lineH, 0xffffff, 0.55 * line);
  }
  if (look) {
    // A hell charge note's filament zigzags: white-hot while it charges, a light tint of its colour otherwise.
    const zigzag = hellChargeZigzag(bodyX, bodyW, lineTop, lineTop + lineH, { nowMs, flow: look.flow });
    if (line > 0 && zigzag.length >= 4) {
      graphics.moveTo(zigzag[0]!, zigzag[1]!);
      for (let index = 2; index < zigzag.length; index += 2) graphics.lineTo(zigzag[index]!, zigzag[index + 1]!);
      graphics.stroke({
        color: look.lineColor,
        width: 2,
        alpha: (0.55 + 0.45 * look.glow) * line,
      });
    }
    // The head on the judgement line glows with the note: brightest while charging, gone once it is over.
    if (look.glow > 0) {
      const glow = [bodyX - 4, bottom + capBottom - noteHeight - 4, bodyW + 8, noteHeight + 8] as const;
      (button ? graphics.roundRect(...glow, glow[3] / 2) : graphics.rect(...glow)).fill({
        color: look.color,
        alpha: 0.45 * look.glow,
      });
    }
  }
  if (button) drawButtonNote(graphics, bodyX, bottom, bodyW, noteHeight, button);
  else drawNote(fills, bodyX, bottom, bodyW, noteHeight, light);
  // An LN's or an HLN's tail is not judged, so it is drawn translucent: where to let go, not a note to hit. A CN / HCN
  // tail is judged on release and keeps the full cap.
  const tailAlpha = marks.judgedTail ? 1 : LN_TAIL_ALPHA;
  if (button) drawButtonNote(graphics, bodyX, top, bodyW, noteHeight, button, tailAlpha);
  else drawNote(fills, bodyX, top, bodyW, noteHeight, light, tailAlpha);
  if (marks.backSpin || marks.release) {
    // How the tail is taken, dark-rimmed over the tail cap and pointing down at it: a hollow chevron on a back-spin
    // scratch — spin it back there — and a solid triangle where the release is judged — let go there.
    const tailMark = marks.backSpin
      ? backSpinChevron(bodyX, bodyW, top, noteHeight)
      : releaseTriangle(bodyX, bodyW, top + capBottom, noteHeight, whiteLaneWidth);
    graphics.poly(tailMark).stroke({ ...TAIL_MARK_RIM, join: 'round' });
    graphics.poly(tailMark).fill(TAIL_MARK_COLOR);
  }
}

/** How opaque a tail cap nothing is judged at (an LN's, an HLN's) is: clearly the end of the note, but quieter than a cap to hit. */
const LN_TAIL_ALPHA = 0.4;

/** A flat bar with a white filament on top and a dark rim — a plain rectangle that reads at a glance. */
function drawNote(
  target: Graphics | RetainedShapes,
  x: number,
  y: number,
  w: number,
  noteHeight: number,
  light: LaneLight,
  alpha = 1,
): void {
  // A dark rim lifts the bar off the lit lane and the beam behind it. It sits outside the body: the body's bottom edge is
  // the judgement position.
  fillRect(target, x - 1, y - noteHeight - 1, w + 2, noteHeight + 2, 0x05010a, 0.9 * alpha);
  fillRect(target, x, y - noteHeight, w, noteHeight, light.body, alpha);
  // A bright filament on top and a fainter one along the bottom: both edges of a coloured note stay distinct from the
  // rim, so a blue or magenta note reads as tall as a white one (whose body is already as bright as its edges).
  fillRect(target, x, y - noteHeight, w, 2, 0xffffff, 0.6 * alpha);
  fillRect(target, x, y - 1, w, 1, 0xffffff, 0.35 * alpha);
}

/** Fills a rectangle on a `Graphics`, or as one of its retained shapes. */
function fillRect(
  target: Graphics | RetainedShapes,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  alpha: number,
): void {
  if (target instanceof RetainedShapes) target.rect(x, y, w, h, color, alpha);
  else target.rect(x, y, w, h).fill({ color, alpha });
}

/**
 * A 9 KEY note centred on `y`: the round, glossy bar in its button's colour, lifted off the lane by the same dark rim as
 * a flat one.
 */
function drawButtonNote(
  graphics: Graphics,
  x: number,
  y: number,
  w: number,
  noteHeight: number,
  button: BeMusicButtonColor,
  alpha = 1,
): void {
  // A note the player fades comes with a translucent `graphics` of its own.
  const translucent = alpha * graphics.alpha < 1;
  const rimHeight = noteHeight + 2;
  graphics
    .roundRect(x - 1, y - rimHeight / 2, w + 2, rimHeight, rimHeight / 2)
    .fill({ color: 0x05010a, alpha: 0.9 * alpha });
  for (const bar of buttonNoteBars(button, x, w, y, noteHeight, translucent)) {
    graphics.roundRect(bar.x, bar.y, bar.w, bar.h, bar.h / 2).fill({ color: bar.color, alpha: bar.alpha * alpha });
  }
}

/** Sparks per hit at combo tier 0; each tier adds {@link BURST_PARTICLES_PER_TIER}. */
const BURST_PARTICLES = 170;
const BURST_PARTICLES_PER_TIER = 24;
const BURST_PARTICLES_MAX = BURST_PARTICLES + BURST_PARTICLES_PER_TIER * 4;
/**
 * Skirt grains per hit at combo tier 0 (each tier adds {@link BURST_SKIRT_PER_TIER}): fine powder that spreads along
 * the judgement line and barely rises, so it thickens the burst without dusting the lanes the next notes fall down.
 */
const BURST_SKIRT = 140;
const BURST_SKIRT_PER_TIER = 16;
const BURST_SKIRT_MAX = BURST_SKIRT + BURST_SKIRT_PER_TIER * 4;
/** Seed offset so a hit's skirt flies in different directions from its sparks. */
const SKIRT_SEED = 0x5f3759df;
const SPARKS = new BurstFields();
const SKIRTS = new BurstFields();

const bombMasks = new WeakMap<Container, Graphics>();
/** The shape each bomb mask was last drawn for ({@link maskShape}). */
const bombMaskShapes = new WeakMap<Graphics, string>();

/** A key for the bomb mask over lane runs `runs` from `top` to `bottom`. */
function maskShape(top: number, bottom: number, runs: readonly { left: number; right: number }[]): string {
  let shape = `${top},${bottom}`;
  for (const run of runs) shape += `;${run.left},${run.right}`;
  return shape;
}

/**
 * The Synesthesia hit: a 3D particle burst in perspective. Layered back to front —
 *
 * 1. a light pillar rising up the lane,
 * 2. motion trails for every spark,
 * 3. depth-sorted glow sparks that launch white-hot and cool into the lane's hue,
 * 4. a core flash and an anamorphic streak across the line,
 * 5. a lock-on reticle that snaps shut on the hit and fades.
 *
 * The smaller sparks fly as square voxels rather than round glows, like shattering wireframes.
 * Everything is additive, so overlapping hits bloom into each other like light instead of stacking opaque shapes.
 */
export function renderSynesthesiaBombs({
  layer,
  pool,
  bombs,
  combo,
  effects,
  settings,
  lanes,
  nowMs,
}: PixiBombsContext): void {
  // Keep hit effects inside each playfield, clear of the score, gauge and central BGA.
  if (layer && lanes?.length) {
    let mask = bombMasks.get(layer);
    if (!mask) {
      mask = new SkinGraphics();
      layer.addChild(mask);
      layer.mask = mask;
      bombMasks.set(layer, mask);
    }
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const lane of lanes) {
      top = Math.min(top, lane.top);
      bottom = Math.max(bottom, lane.bottom);
    }
    bottom += 48;
    const runs = resolveLaneRuns(lanes);
    // The lanes rarely move, and a rebuilt mask re-triangulates and re-uploads: redraw it only when they do.
    const shape = maskShape(top, bottom, runs);
    if (bombMaskShapes.get(mask) !== shape) {
      bombMaskShapes.set(mask, shape);
      mask.clear();
      for (const run of runs) {
        mask.rect(run.left - 4, top, run.right - run.left + 8, bottom - top).fill(0xffffff);
      }
    }
  }
  const profile = effectProfile(effects);
  renderSynesthesiaHolds(pool, lanes ?? [], nowMs, profile.enabled ? profile.amount : 0);
  if (!profile.enabled) {
    // Effects off: a small, plain core flash per hit.
    renderPlainFlashes(pool, bombs);
    return;
  }
  const tier = Math.min(comboTier(combo ?? 0), profile.screenWide ? 4 : 2);
  // Keep colour the hero: when many hits overlap, dim the white parts (flash, pillar, streak) so additive stacking
  // doesn't burn the line to white, while sparks keep most of their colour.
  const crowd = 1 / Math.sqrt(Math.max(1, bombs.length / 2));
  const multiplier = judgmentParticleMultiplier(settings);
  const amount = profile.amount * multiplier;
  const grains = burstGrainCount(
    BURST_PARTICLES,
    BURST_PARTICLES_PER_TIER,
    tier,
    amount,
    bombs.length,
    BURST_FRAME_BUDGET * multiplier,
  );
  const skirt = burstGrainCount(
    BURST_SKIRT,
    BURST_SKIRT_PER_TIER,
    tier,
    amount,
    bombs.length,
    BURST_SKIRT_FRAME_BUDGET * multiplier,
  );
  for (const bomb of bombs) {
    renderBomb(pool, bomb, tier, crowd, profile.amount, grains, skirt, nowMs);
  }
}

/**
 * Width (px) of a hold ember's bright core: its glow sprite is drawn larger, but fades out well inside its square, so
 * this is the part kept inside the held note.
 */
const HOLD_EMBER_CORE = 8;

/** Sparks a held lane gives off at most, at full effects (`holdSparks`' default: one every 45 ms for 520 ms). */
const HOLD_SPARK_INTERVAL_MS = 45;

/**
 * While a long note is held, its lane burns on the judgement line: a glow that breathes in the lane's colour, and a
 * stream of embers rising from it for as long as the hold lasts. Additive, like the bursts, so a held lane reads as
 * lit. `amount` thins the embers (reduced effects) and drops them at 0 (effects off), leaving only the glow.
 */
function renderSynesthesiaHolds(
  pool: ChildPool,
  lanes: readonly BeMusicLaneFrame[],
  nowMs: number,
  amount: number,
): void {
  const glow = synGlowTexture();
  for (const lane of lanes) {
    if (lane.holding !== true || lane.holdStartedAtMs === undefined) continue;
    const ageMs = nowMs - lane.holdStartedAtMs;
    const color = laneGlow(lane);
    const centerX = lane.x + lane.w / 2;
    const halo = pool.acquireSprite();
    halo.texture = glow;
    halo.anchor.set(0.5);
    halo.blendMode = 'add';
    halo.width = Math.max(14, lane.w) * 1.8;
    halo.height = Math.max(10, lane.w) * 1.4;
    halo.position.set(centerX, lane.bottom - 2);
    halo.tint = color;
    halo.alpha = 0.65 + 0.25 * Math.sin(ageMs / 90);
    if (amount <= 0) continue;
    // The embers stay on the held note, under its end and inside its width, so the end stays easy to see.
    const sparks = holdSparks(ageMs, holdSeed(lane.channel, lane.holdStartedAtMs), lane.w, {
      intervalMs: HOLD_SPARK_INTERVAL_MS / amount,
      riseSpeed: 0.22,
      maxRise: lane.holdTop === undefined ? undefined : lane.bottom - lane.holdTop - HOLD_EMBER_CORE / 2,
    });
    for (const spark of sparks) {
      const ember = pool.acquireSprite();
      ember.texture = glow;
      ember.anchor.set(0.5);
      ember.blendMode = 'add';
      const size = spark.size * 5;
      ember.width = size;
      ember.height = size;
      ember.position.set(
        clampHoldSparkX(centerX + spark.offsetX, Math.min(size, HOLD_EMBER_CORE), lane.x, lane.w),
        lane.bottom - spark.rise,
      );
      // White-hot when born, cooling into the lane's colour as it rises.
      ember.tint = spark.alpha > 0.7 ? 0xffffff : color;
      ember.alpha = spark.alpha;
    }
  }
}

function renderPlainFlashes(pool: ChildPool, bombs: readonly BeMusicBomb[]): void {
  const glow = synGlowTexture();
  for (const bomb of bombs) {
    const t = Math.min(1, bomb.elapsedMs / 180);
    if (t >= 1) continue;
    const sprite = pool.acquireSprite();
    sprite.texture = glow;
    sprite.anchor.set(0.5);
    sprite.blendMode = 'add';
    const size = Math.max(10, bomb.w) * (1.2 + t);
    sprite.width = size;
    sprite.height = size;
    sprite.position.set(bomb.x + bomb.w / 2, bomb.y - 3);
    sprite.tint = LIGHTS[bomb.kind].glow;
    sprite.alpha = 0.7 * (1 - t);
  }
}

const BOMB_LABELS = new Map<string, string>();

/** The bomb graphics' debug label for `channel`, made once per channel. */
function bombLabel(channel: string): string {
  let label = BOMB_LABELS.get(channel);
  if (label === undefined) {
    label = `synesthesia-bomb[ch=${channel}]`;
    BOMB_LABELS.set(channel, label);
  }
  return label;
}

function renderBomb(
  pool: ChildPool,
  bomb: BeMusicBomb,
  tier: number,
  crowd: number,
  amount: number,
  grains: number,
  skirt: number,
  nowMs: number,
): void {
  const t = Math.max(0, Math.min(1, bomb.elapsedMs / SYNESTHESIA_BOMB_DURATION_MS));
  if (t >= 1) return;
  const light = LIGHTS[bomb.kind];
  const cx = bomb.x + bomb.w / 2;
  const cy = bomb.y - 3;
  const unit = Math.max(10, bomb.w);
  const fade = 1 - t;
  // Slow spin around the vertical axis gives the burst parallax as it expands.
  const spin = (bomb.seed % 2 === 0 ? 1 : -1) * t * 0.9;
  const effects = pool.acquireGraphics();
  effects.label = bombLabel(bomb.channel);
  effects.blendMode = 'add';

  // 1. Light pillar.
  const pillarH = unit * 5.5 * (0.6 + 0.4 * fade);
  effects
    .rect(bomb.x, cy - pillarH, bomb.w, pillarH)
    .fill({ fill: resolveColumnGradient(light.glow), alpha: 0.55 * fade * fade * crowd });

  // 2 + 3. Sparks, and the skirt of powder along the line.
  const pose = { cx, cy, unit, t, spin, radius: unit * 4.6 * (1 + 0.1 * tier), gravity: unit * 3.2, crowd };
  drawSparks(effects, SPARKS.get(bomb.seed, light.hue, Math.max(BURST_PARTICLES_MAX, grains)), grains, pose);
  drawSkirt(effects, SKIRTS.get(bomb.seed ^ SKIRT_SEED, light.hue, Math.max(BURST_SKIRT_MAX, skirt)), skirt, pose);
  const glow = synGlowTexture();

  // 4. Core flash + anamorphic streak.
  const flash = Math.max(0, 1 - t * 5);
  if (flash > 0) {
    const core = pool.acquireSprite();
    core.texture = glow;
    core.anchor.set(0.5);
    core.blendMode = 'add';
    const coreSize = (unit * 1.3 + unit * 2 * t) * (SYN_GLOW_SIZE / 64);
    core.width = coreSize;
    core.height = coreSize;
    core.position.set(cx, cy);
    core.tint = hsvToHex(light.hue, t * 2, 1);
    core.alpha = flash * 0.7 * crowd;
  }
  // 5. Lock-on: corner brackets snap in from wide to tight around the hit, then hold and fade.
  if (t < 0.55) {
    const snap = Math.min(1, t / 0.16);
    const size = unit * (1.15 + 1.4 * (1 - snap) ** 3);
    const lockAlpha = (t < 0.16 ? 0.95 : 0.95 * (1 - (t - 0.16) / 0.39)) * (0.6 + 0.4 * crowd);
    drawReticle(effects, cx - size / 2, cy - size / 2, size, size, 0xfff2dc, lockAlpha, {
      arm: size * 0.3,
      width: 1.25,
      cross: t < BOMB_CROSS_SPAN,
      crossAngle: synesthesiaBombCrossAngle(nowMs, amount),
    });
  }
  const streakAlpha = amount < 1 ? 0 : fade ** 2.5;
  if (streakAlpha > 0.02) {
    const streak = pool.acquireSprite();
    streak.texture = glow;
    streak.anchor.set(0.5);
    streak.blendMode = 'add';
    streak.width = unit * (6 + 5 * t);
    streak.height = Math.max(2, unit * 0.32 * fade);
    streak.position.set(cx, cy);
    streak.tint = hsvToHex(light.hue, 0.35, 1);
    streak.alpha = streakAlpha * 0.6 * crowd;
  }
}

const GRADIENT_FILLS = new WeakMap<FillGradient, ShapeBuilder>();

/** A rectangle filled with `gradient`, for {@link RetainedShapes.stretch}: the same builder for the same gradient. */
function gradientFill(gradient: FillGradient): ShapeBuilder {
  let fill = GRADIENT_FILLS.get(gradient);
  if (!fill) {
    fill = (graphics, x, y, w, h) => {
      graphics.rect(x, y, w, h).fill({ fill: gradient });
    };
    GRADIENT_FILLS.set(gradient, fill);
  }
  return fill;
}

const COLUMN_GRADIENTS = new Map<number, FillGradient>();

/** Vertical light column for `color`: transparent at the top, brightening toward the base. Local texture space. */
const BEAT_GRADIENTS = new Map<number, FillGradient>();

/** The beat wash above the judgement line in `color`: clear at the top, easing in to a soft glow at the line. */
function beatGradient(color: number): FillGradient {
  let gradient = BEAT_GRADIENTS.get(color);
  if (!gradient) {
    const rgb = new Color(color);
    gradient = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      textureSpace: 'local',
      colorStops: [
        { offset: 0, color: rgb.setAlpha(0).toRgbaString() },
        { offset: 0.45, color: rgb.setAlpha(0.06).toRgbaString() },
        { offset: 0.8, color: rgb.setAlpha(0.22).toRgbaString() },
        { offset: 1, color: rgb.setAlpha(0.45).toRgbaString() },
      ],
    });
    BEAT_GRADIENTS.set(color, gradient);
  }
  return gradient;
}

function resolveColumnGradient(color: number): FillGradient {
  let gradient = COLUMN_GRADIENTS.get(color);
  if (!gradient) {
    const rgb = new Color(color);
    gradient = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      textureSpace: 'local',
      colorStops: [
        { offset: 0, color: rgb.setAlpha(0).toRgbaString() },
        { offset: 0.5, color: rgb.setAlpha(0.1).toRgbaString() },
        { offset: 0.85, color: rgb.setAlpha(0.32).toRgbaString() },
        { offset: 1, color: rgb.setAlpha(0.6).toRgbaString() },
      ],
    });
    COLUMN_GRADIENTS.set(color, gradient);
  }
  return gradient;
}
