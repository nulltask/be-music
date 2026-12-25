import {
  audioDrive,
  easeOutCubic,
  effectProfile,
  resolveResultPlayTag,
  resolveResultVerdict,
  rollUpValue,
  stageProgress,
  type BeMusicRect,
} from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import { type PixiResultFrame, type PixiResultSkin } from '../pixi-kit/index.ts';
import { resolveGraphLine } from './graph-line.ts';
import { spectrumHex, textHue } from './color.ts';
import { screenText } from './copy.ts';
import { LightField, type FieldBody, type GlassPanel } from './light-field.ts';
import { resolveResultLayout, type ResultLayout } from './result-layout.ts';
import { drawResultTrack } from './result-track.ts';
import { popScale } from './spring.ts';
import { AQUA, AZURE, DIM, GOLD, JUDGE_COLORS, MIST, RED, ROSE, STAR, VOID } from './style.ts';
import { addText, caption, display, rightOf } from './text.ts';

const ROLL_DELAY_MS = 420;
const ROLL_MS = 900;
/** The figures come to rest, the body of light gathers, and the DJ level lands on it. */
const RANK_DELAY_MS = 1200;
const RANK_SETTLE_MS = 420;
const GRAPH_DELAY_MS = 500;
const GRAPH_MS = 1000;

export const chromesthesiaResultSkin: PixiResultSkin = {
  entranceMs: RANK_DELAY_MS + RANK_SETTLE_MS + 400,
  render: renderChromesthesiaResult,
};

/** What one result screen keeps between frames. */
interface ResultState {
  readonly field: LightField;
  lastMs: number | undefined;
  /** Whether the DJ level has landed: it sends one wave through the field. */
  landed: boolean;
}

const STATES = new WeakMap<Container, ResultState>();

function stateOf(backdrop: Container): ResultState {
  let state = STATES.get(backdrop);
  if (!state) {
    state = { field: new LightField('result'), lastMs: undefined, landed: false };
    backdrop.addChild(state.field.view);
    STATES.set(backdrop, state);
  }
  return state;
}

/** One panel on its way in. */
interface Panel {
  readonly root: Container;
  readonly shapes: Graphics;
}

interface ResultDraw {
  readonly frame: PixiResultFrame;
  readonly layout: ResultLayout;
  readonly accent: number;
  /** Time into the entrance; `Infinity` once it is over or skipped, and with effects off. */
  readonly elapsed: number;
  /** 0..1 as the figures count up. */
  readonly roll: number;
  /** The slabs behind the panels, for the field. */
  readonly slabs: GlassPanel[];
}

/**
 * Chromesthesia's result screen. The space the chart was played in comes to rest: the figures count up on solid panels,
 * and behind the DJ level the body of light gathers itself, whole after a clear and scattered after a failure.
 */
export function renderChromesthesiaResult(frame: PixiResultFrame): void {
  const { result, designWidth: width, designHeight: height, effects } = frame;
  const layout = resolveResultLayout(width, height);
  const elapsed = effects === 'off' ? Number.POSITIVE_INFINITY : frame.elapsedMs;
  const hue = textHue(`${result.chart.genre ?? ''}/${result.chart.title}`);
  const draw: ResultDraw = {
    frame,
    layout,
    accent: spectrumHex(hue, 0.42),
    elapsed,
    roll: stageProgress(elapsed, ROLL_DELAY_MS, ROLL_MS),
    slabs: [],
  };
  drawVerdict(draw);
  drawRank(draw);
  drawScore(draw);
  drawJudgements(draw);
  drawGraphs(draw);
  const track = addPanel(draw, 'track', layout.track, 360);
  drawResultTrack(
    { frame, layout, accent: draw.accent, copy: screenText(frame.lang) },
    track.root,
    track.shapes,
    stageProgress(elapsed, RANK_DELAY_MS, 260),
  );
  drawSpace(draw, hue);
}

/** Adds a panel on a slab of `rect`, coming in `delayMs` into the entrance. `frost` 0 leaves a window in the field. */
function addPanel(draw: ResultDraw, label: string, rect: BeMusicRect, delayMs: number, frost = 1): Panel {
  const { frame, elapsed, slabs } = draw;
  const root = new Container();
  root.label = `chromesthesia-result/${label}`;
  const shapes = new Graphics();
  root.addChild(shapes);
  frame.layer.addChild(root);
  const come = easeOutCubic(stageProgress(elapsed, delayMs, 460));
  const rise = frame.effects === 'full' ? 16 * (1 - come) : 0;
  root.y = rise;
  root.alpha = come;
  slabs.push({ ...rect, y: rect.y + rise, frost: frost * come, rim: 0.6 * come });
  return { root, shapes };
}

/** The space behind it all: slow, with the body of light in the DJ level's window. */
function drawSpace({ frame, layout, elapsed, slabs }: ResultDraw, hue: number): void {
  const { designWidth: width, designHeight: height, result, nowMs, effects, backdrop } = frame;
  const { enabled, amount } = effectProfile(effects);
  const state = stateOf(backdrop);
  const since = state.lastMs === undefined ? 0 : (nowMs - state.lastMs) / 1000;
  state.lastMs = nowMs;
  const seconds = nowMs / 1000;
  const { rank } = layout;
  const centre = { x: rank.x + rank.w / 2, y: rank.y + rank.h * 0.44 };
  if (elapsed >= RANK_DELAY_MS && !state.landed) {
    state.landed = true;
    // Only when it is seen to land: a skipped entrance, or none, stays calm.
    if (Number.isFinite(elapsed)) {
      state.field.fluid.splash({ ...centre, radius: 90, push: 900 * amount, glow: 1.2 * amount, hue });
    }
  }
  const gather = easeOutCubic(stageProgress(elapsed, RANK_DELAY_MS - 700, 1000));
  const body: FieldBody = {
    ...centre,
    scale: Math.min(rank.w * 0.34, rank.h * 0.4) * (0.8 + 0.2 * gather),
    // A failed run's light has let go of itself.
    light: (result.cleared ? 0.85 : 0.4) * (0.3 + 0.7 * gather),
    gone: result.cleared ? 1 - gather : 1 - 0.62 * gather,
    yaw: seconds * 0.16 * amount,
    pitch: 0.4 + 0.14 * Math.sin(seconds * 0.21) * amount,
    roll: 0.24 * Math.sin(seconds * 0.13) * amount,
  };
  state.field.update({
    width,
    height,
    seconds,
    dt: since > 0 ? Math.min(0.1, since) : 0,
    drive: audioDrive(undefined, effects),
    amount: enabled ? 0.45 + 0.55 * amount : 0.45,
    still: !enabled,
    speed: result.cleared ? 0.5 : 0.22,
    vanish: { x: width * 0.5, y: height * 0.45 },
    hue: result.cleared ? hue : 0.02,
    hueSpread: result.cleared ? 0.3 : 0.12,
    dust: 0.8,
    streams: 0.7,
    ahead: 0.6,
    body,
    panels: [{ x: -4, y: -4, w: width + 8, h: layout.headerH + 4, frost: 1, rim: 0 }, ...slabs],
  });
}

/** Cleared or not across the head, and the AUTO PLAY or ASSIST tag at its right end. */
function drawVerdict({ frame, layout, elapsed }: ResultDraw): void {
  const { result, designWidth: width, layer } = frame;
  const { headerH: h, margin } = layout;
  const come = easeOutCubic(stageProgress(elapsed, 60, 520));
  const color = result.cleared ? GOLD : RED;
  const root = new Container();
  root.label = 'chromesthesia-result/verdict';
  const shapes = new Graphics();
  root.addChild(shapes);
  layer.addChild(root);
  shapes.rect(0, h, width * come, 1).fill({ color, alpha: 0.7 });
  shapes.rect(margin, h / 2 - 7, 3, 14).fill({ color, alpha: come });
  addText(root, resolveResultVerdict(result), margin + 13, h / 2, {
    ...display(15),
    letterSpacing: 6 + (frame.effects === 'full' ? 16 * (1 - come) : 0),
    alpha: come,
  });
  const tag = resolveResultPlayTag(result);
  if (tag === undefined) return;
  const right = width - margin;
  const text = addText(root, tag, right - 9, h / 2, { ...caption(VOID, 10), anchorX: 1, alpha: come });
  shapes
    .rect(right - text.width - 20, h / 2 - 9, text.width + 20, 18)
    .fill({ color: tag === 'AUTO PLAY' ? AZURE : ROSE, alpha: 0.95 * come });
}

/** The DJ level landing on the body of light. */
function drawRank(draw: ResultDraw): void {
  const { frame, layout, elapsed } = draw;
  const { rank: box, pad, labelSize } = layout;
  const { root } = addPanel(draw, 'rank', box, 120, 0.12);
  addText(root, 'DJ LEVEL', box.x + pad, box.y + 17, caption(MIST, labelSize));
  const since = elapsed - RANK_DELAY_MS;
  if (!(since >= 0)) return;
  const letter = new Container();
  letter.position.set(box.x + box.w / 2, box.y + box.h * 0.44 + 4);
  letter.scale.set(frame.effects === 'full' ? popScale(since, 0.55) : 1);
  letter.alpha = Math.min(1, since / 90);
  root.addChild(letter);
  addText(letter, frame.rankLabel, 0, 0, {
    ...display(frame.rankLabel.length >= 3 ? 40 : 52),
    letterSpacing: 2,
    anchorX: 0.5,
    maxWidth: box.w - pad * 2,
    // The dark round it keeps the letter apart from the light it stands in.
    dropShadow: { color: VOID, distance: 0, blur: 10, alpha: 1 },
  });
}

/** The rates an A, an AA and an AAA start at. */
const RANK_BORDERS = [
  ['A', 6 / 9],
  ['AA', 7 / 9],
  ['AAA', 8 / 9],
] as const;

/** The EX score over its rate, and the other figures in cells. */
function drawScore(draw: ResultDraw): void {
  const { frame, layout, accent, roll } = draw;
  const { result } = frame;
  const { score: box, cells, pad, labelSize } = layout;
  const { root, shapes } = addPanel(draw, 'score', box, 180);
  const left = box.x + pad;
  const width = box.w - pad * 2;
  const most = Math.max(0, result.score.total * 2);
  const eased = easeOutCubic(roll);
  addText(root, 'EX SCORE', left, box.y + 17, caption(DIM, labelSize));
  const ex = addText(root, String(rollUpValue(result.score.exScore, roll)), left, box.y + 41, display(26));
  addText(root, `/ ${most}`, rightOf(ex) + 9, box.y + 44, display(11, DIM));
  // The rate as light along a rail, the DJ levels it passes marked on it.
  const railY = box.y + 62;
  const rate = Math.max(0, Math.min(1, frame.ratePercent / 100)) * eased;
  shapes.rect(left, railY, width, 4).fill({ color: DIM, alpha: 0.2 });
  if (rate > 0) {
    shapes.rect(left, railY, width * rate, 4).fill({ color: accent });
    shapes.rect(left + width * rate - 1, railY - 2, 2, 8).fill({ color: STAR });
  }
  for (const [name, border] of RANK_BORDERS) {
    const reached = rate >= border;
    const x = left + width * border;
    shapes.rect(x, railY, 1, 4).fill({ color: reached ? VOID : MIST, alpha: 0.8 });
    addText(root, name, x + 0.5, railY + 11, { ...display(7, reached ? accent : DIM), anchorX: 0.5 });
  }
  const { score } = result;
  const figures = [
    ['RATE', `${(frame.ratePercent * eased).toFixed(2)}%`, accent],
    ['SCORE', String(rollUpValue(score.score, roll)), STAR],
    ['MAX COMBO', String(rollUpValue(result.maxCombo, roll)), GOLD],
    ['GAUGE', `${rollUpValue(Math.round(result.gauge), roll)}%`, result.cleared ? AQUA : RED],
    ['NOTES', String(rollUpValue(score.total, roll)), STAR],
    ['PLAY TIME', `${(result.playSeconds * eased).toFixed(1)}s`, STAR],
  ] as const;
  figures.forEach(([name, value, fill], index) => {
    const { x, y, w, h } = cells[index]!;
    shapes.rect(x, y + 5, 2, h - 10).fill({ color: accent, alpha: 0.6 });
    addText(root, name, x + 11, y + h / 2 - 8, { ...caption(DIM, labelSize), maxWidth: w - 16 });
    addText(root, value, x + 11, y + h / 2 + 9, { ...display(14, fill), maxWidth: w - 16 });
  });
}

/** The judgements, each with its share of the notes as a bar. */
function drawJudgements(draw: ResultDraw): void {
  const { frame, layout, elapsed, roll } = draw;
  const { score } = frame.result;
  const { judges: box, pad, labelSize, rowsTop, rowPitch, barX, barW } = layout;
  const { root, shapes } = addPanel(draw, 'judgements', box, 240);
  addText(root, 'JUDGEMENT', box.x + pad, box.y + 17, caption(DIM, labelSize));
  const rows = [
    ['PGREAT', score.perfect, JUDGE_COLORS.PERFECT],
    ['GREAT', score.great, JUDGE_COLORS.GREAT],
    ['GOOD', score.good, JUDGE_COLORS.GOOD],
    ['BAD', score.bad, JUDGE_COLORS.BAD],
    ['POOR', score.poor, JUDGE_COLORS.POOR],
  ] as const;
  const total = Math.max(1, score.total);
  rows.forEach(([name, count, light], index) => {
    const color = light ?? STAR;
    const y = rowsTop + index * rowPitch;
    const grow = easeOutCubic(stageProgress(elapsed, ROLL_DELAY_MS + index * 60, ROLL_MS));
    addText(root, name, box.x + pad, y, { ...caption(color, labelSize), maxWidth: barX - box.x - pad - 8 });
    shapes.rect(barX, y - 3, barW, 6).fill({ color: DIM, alpha: 0.14 });
    const w = (barW * Math.min(count, total) * grow) / total;
    if (w > 0) shapes.rect(barX, y - 3, Math.max(1, w), 6).fill({ color });
    addText(root, String(rollUpValue(count, roll)), box.x + box.w - pad, y, { ...display(11), anchorX: 1 });
  });
}

/** The gauge and the EX score over the chart, drawing themselves in. */
function drawGraphs(draw: ResultDraw): void {
  const { frame, layout, accent, elapsed } = draw;
  const { result } = frame;
  const { graphs, gaugeGraph, scoreGraph, labelSize } = layout;
  const { root, shapes } = addPanel(draw, 'graphs', graphs, 300);
  const progress = easeOutCubic(stageProgress(elapsed, GRAPH_DELAY_MS, GRAPH_MS));
  const most = Math.max(0, result.score.total * 2);
  const gauge = (result.gaugeGraphType ?? result.gaugeType ?? 'GROOVE').toUpperCase();
  addText(root, `${gauge} GAUGE`, gaugeGraph.x, gaugeGraph.y - 10, {
    ...caption(DIM, labelSize),
    maxWidth: gaugeGraph.w,
  });
  drawGraph(
    shapes,
    gaugeGraph,
    result.gaugeHistory.map(({ progress: x, value }) => ({ x, y: value / 100 })),
    result.cleared ? AQUA : RED,
    progress,
  );
  addText(root, 'EX SCORE', scoreGraph.x, scoreGraph.y - 10, caption(DIM, labelSize));
  drawGraph(
    shapes,
    scoreGraph,
    result.scoreHistory.map(({ progress: x, exScore }) => ({ x, y: most > 0 ? exScore / most : 0 })),
    accent,
    progress,
  );
}

/** One graph: a solid area under a line of light, with a square head where it is being drawn. */
function drawGraph(
  shapes: Graphics,
  rect: BeMusicRect,
  points: ReadonlyArray<{ x: number; y: number }>,
  color: number,
  progress: number,
): void {
  const foot = rect.y + rect.h;
  shapes.rect(rect.x, rect.y, rect.w, rect.h).fill({ color: VOID, alpha: 0.5 });
  for (const share of [0.25, 0.5, 0.75]) {
    shapes.rect(rect.x, Math.round(rect.y + rect.h * share), rect.w, 1).fill({ color: DIM, alpha: 0.1 });
  }
  shapes.rect(rect.x, foot, rect.w, 1).fill({ color: DIM, alpha: 0.4 });
  const line = resolveGraphLine(rect, points, progress);
  if (line.length === 0) return;
  const headX = line.at(-2)!;
  const headY = line.at(-1)!;
  shapes.poly([line[0]!, foot, ...line, headX, foot]).fill({ color, alpha: 0.16 });
  // Round joins: where a gauge drops and climbs back within a few pixels, a miter would jut far past the curve.
  shapes.poly(line, false).stroke({ color, width: 1.5, join: 'round' });
  shapes.rect(headX - 2, headY - 2, 4, 4).fill({ color: STAR });
}
