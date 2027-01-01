import { Container, type Graphics } from 'pixi.js';
import {
  CLEAR_LAMP_COLORS,
  describeChartScoreboard,
  resolveClearLampLight,
  type BeMusicClearLamp,
  type BeMusicSelectFrame,
  type ChartScoreboardSummary,
  type LibraryEntry,
  type BestRecordSummary,
} from '@be-music/player-skin-sdk';
import { type SkinTextOptions, SkinGraphics } from '../pixi-kit/index.ts';
import { drawReticle } from './draw.ts';
import { SYN_AMBER, SYN_DIM, SYN_DISPLAY_FONT, SYN_MIST, SYN_TEXT_FONT, SYN_VOID, SYN_WHITE } from './style.ts';

type AddText = (text: string, x: number, y: number, options?: SkinTextOptions) => Container;

/** How much wider a lamp's glow swells on each flash. */
const LAMP_GLOW_SWELL = 1.3;
/** The glow's alpha between flashes, against 1 on a flash: it is drawn brighter by as much, so it rests as it was. */
const LAMP_GLOW_REST_ALPHA = 0.6;

/**
 * The lit clear lamps of one select rebuild: white shapes and text whose tint and alpha `tick` moves every frame, so a
 * lit lamp flickers and a FULL COMBO lamp cycles its hues without rebuilding the chrome. Each lamp keeps the alpha the
 * rebuild left it at (a row fading past the list's edge, the launch outro).
 */
export class LampLights {
  private lamps: { node: Container; lamp: BeMusicClearLamp; phase: number; base: number; glow?: Container }[] = [];

  /** Forgets the last rebuild's lamps: their nodes are destroyed with its layer. */
  public reset(): void {
    this.lamps = [];
  }

  /**
   * Lights `node` (drawn white) as `lamp`, its hue cycle offset by `phase` (0..1). A `glow` inside it, drawn round
   * x = 0, swells wider and brighter on each flash.
   */
  public add(
    node: Container,
    lamp: BeMusicClearLamp,
    phase: number,
    nowMs: number,
    still: boolean,
    glow?: Container,
  ): void {
    this.lamps.push({ node, lamp, phase, base: 1, ...(glow !== undefined ? { glow } : {}) });
    const light = lampLight(lamp, nowMs, phase, still);
    node.tint = light.color;
    if (glow !== undefined) swellGlow(glow, light.flash);
  }

  /** Takes each lamp's alpha as the rebuild left it, which `tick` keeps. */
  public settle(): void {
    for (const entry of this.lamps) entry.base = entry.node.alpha;
  }

  public tick(nowMs: number, still: boolean): void {
    for (const entry of this.lamps) {
      if (entry.node.destroyed) continue;
      const light = lampLight(entry.lamp, nowMs, entry.phase, still);
      entry.node.tint = light.color;
      entry.node.alpha = entry.base * light.alpha;
      if (entry.glow !== undefined) swellGlow(entry.glow, light.flash);
    }
  }
}

function swellGlow(glow: Container, flash: boolean): void {
  glow.scale.x = flash ? LAMP_GLOW_SWELL : 1;
  glow.alpha = flash ? 1 : LAMP_GLOW_REST_ALPHA;
}

/** A lamp's light, held still (its plain colour, never flickering) with effects off. */
function lampLight(lamp: BeMusicClearLamp, nowMs: number, phase: number, still: boolean) {
  return still ? { color: CLEAR_LAMP_COLORS[lamp], alpha: 1, flash: false } : resolveClearLampLight(lamp, nowMs, phase);
}

/**
 * How a lamp's light falls off with distance from its bar's edge: a bright, tight exponential that climbs steeply
 * towards the bar, over a faint, wide one that carries the glow out. Each is [alpha at the edge, decay length].
 */
type GlowFalloff = readonly [tight: readonly [number, number], wide: readonly [number, number]];
/** The halo either side of the bar. */
const LAMP_HALO: GlowFalloff = [
  [0.22, 0.9],
  [0.08, 2.5],
];
/** The light the lamp spills right into its bar. */
const LAMP_SPILL: GlowFalloff = [
  [0.12, 2],
  [0.06, 8],
];
/**
 * How far the glow reaches either side of the bar's centre, as far as the stepped glow it replaced (a 15-wide halo and
 * a 38-long spill), and the width of the slices it is drawn in.
 */
const LAMP_HALO_REACH = 10;
const LAMP_SPILL_REACH = 40;
const LAMP_GLOW_SLICE = 0.5;

function falloff([[tightAlpha, tightDecay], [wideAlpha, wideDecay]]: GlowFalloff, distance: number): number {
  return tightAlpha * Math.exp(-distance / tightDecay) + wideAlpha * Math.exp(-distance / wideDecay);
}

/**
 * A lamp's glow at `dx` from its bar's centre: a halo either side and a wash spilling right into the bar. Both rise
 * exponentially towards the bar, so the light gathers hard at the crisp bar and thins smoothly away from it, with no
 * visible steps. Alphas, before the rest dim.
 */
export function lampGlowAt(dx: number, barHalfWidth = 1.5): { halo: number; spill: number } {
  const distance = Math.max(0, Math.abs(dx) - barHalfWidth);
  const halo = falloff(LAMP_HALO, distance);
  const spill = dx < barHalfWidth ? 0 : falloff(LAMP_SPILL, distance);
  return { halo, spill };
}

/**
 * A select bar's clear lamp: a slim upright bar of light at (`x`, `y`), added to `layer` and lit by `lights`. It glows:
 * a soft halo round the bar and a wash of its light spilling into the bar, all added to what is under it, swelling on
 * each flash. Nothing for `NO_PLAY` or no record.
 */
export function drawBarLamp(
  layer: Container,
  lights: LampLights,
  lamp: BeMusicClearLamp | undefined,
  x: number,
  y: number,
  h: number,
  phase: number,
  nowMs: number,
  still: boolean,
): void {
  if (lamp === undefined || lamp === 'NO_PLAY') return;
  const node = new Container();
  node.label = `synesthesia-select/lamp[${lamp}]`;
  const centre = x + 1.5;
  // The glow is drawn round x = 0 at the bar's centre, so it swells from there.
  const glow = new SkinGraphics();
  glow.blendMode = 'add';
  glow.x = centre;
  // Thin slices sample the smooth falloff, so the glow carries no visible edges, even swollen.
  for (let dx = -LAMP_HALO_REACH; dx < LAMP_SPILL_REACH; dx += LAMP_GLOW_SLICE) {
    const { halo, spill } = lampGlowAt(dx + LAMP_GLOW_SLICE / 2);
    if (dx < LAMP_HALO_REACH) {
      glow.rect(dx, y - 1, LAMP_GLOW_SLICE, h + 2).fill({ color: SYN_WHITE, alpha: halo / LAMP_GLOW_REST_ALPHA });
    }
    if (spill > 0) glow.rect(dx, y, LAMP_GLOW_SLICE, h).fill({ color: SYN_WHITE, alpha: spill / LAMP_GLOW_REST_ALPHA });
  }
  const core = new SkinGraphics();
  core.blendMode = 'add';
  core.rect(x, y, 3, h).fill({ color: SYN_WHITE, alpha: 1 });
  node.addChild(glow, core);
  layer.addChild(node);
  lights.add(node, lamp, phase, nowMs, still, glow);
}

/**
 * The opponent's clear lamp on the Scoreboard, at `x` beside the player's own in a bar `h` tall at `y`: slimmer and
 * shorter, and steady, so the two are told apart. Nothing until the Scoreboard's summary of the chart is known.
 */
export function drawRivalLamp(
  row: Graphics,
  frame: Pick<BeMusicSelectFrame, 'chartScoreboard'>,
  entry: LibraryEntry,
  x: number,
  y: number,
  h: number,
): void {
  const lamp = entry.kind === 'chart' ? frame.chartScoreboard?.(entry.chart)?.rival?.lamp : undefined;
  if (lamp === undefined || lamp === 'NO_PLAY') return;
  row.rect(x, y + 6, 2, h - 12).fill({ color: CLEAR_LAMP_COLORS[lamp] });
}

/** What the Scoreboard knows of the chart under the cursor, in words for the card. */
export function focusedScoreboard(
  frame: Pick<BeMusicSelectFrame, 'chartScoreboard' | 'chartBestRecord' | 'focusedChart' | 'lang'>,
): ChartScoreboardSummary | undefined {
  const chart = frame.focusedChart;
  if (chart === undefined) return undefined;
  return describeChartScoreboard(frame.chartScoreboard?.(chart), frame.chartBestRecord(chart), frame.lang);
}

/** The best-record strip's height on the focused-song card: the player's best on two lines, the Scoreboard's on one. */
export const BEST_RECORD_PANEL_H = 54;

/**
 * The focused chart's (or course's) best record as a strip on the info card, at (`x`, `y`) and `w` wide: the lamp as a
 * lit edge, its name, the play count and the DJ Rank on the first line, then the best EX score, its rate, BP and max
 * combo, then what the Scoreboard knows of the chart (`scoreboard`): the opponent and the difference on the left, the
 * player's place and the clear rate on the right, blank until it is known. `NO PLAY` and dashes without a record. `size` is the facts' text size; the lamp's name and rank run larger.
 */
export function drawBestRecordPanel(
  chrome: Graphics,
  layer: Container,
  addText: AddText,
  lights: LampLights,
  summary: BestRecordSummary | undefined,
  options: {
    x: number;
    y: number;
    w: number;
    accent: number;
    nowMs: number;
    still: boolean;
    size?: number;
    scoreboard?: ChartScoreboardSummary | undefined;
  },
): void {
  const { x, y, w, accent, nowMs, still } = options;
  const h = BEST_RECORD_PANEL_H;
  const size = options.size ?? 9;
  chrome.rect(x, y, w, h).fill({ color: SYN_VOID, alpha: 0.5 });
  chrome.rect(x, y, w, h).stroke({ color: accent, width: 1, alpha: 0.25 });
  drawReticle(chrome, x, y, w, h, SYN_MIST, 0.6, { arm: 5, width: 1 });
  const lamp = summary?.lamp ?? 'NO_PLAY';
  const played = lamp !== 'NO_PLAY';
  drawBarLamp(layer, lights, lamp, x + 1, y + 1, h - 2, 0, nowMs, still);

  const left = x + 12;
  const right = x + w - 10;
  const topY = y + 13;
  // A name and its figure share one size, so their capitals line up; colour and tracking tell them apart.
  const label = { size, fill: SYN_DIM, fontFamily: SYN_DISPLAY_FONT, letterSpacing: 1, anchorY: 0.5 } as const;
  const value = { size, fill: SYN_WHITE, fontFamily: SYN_DISPLAY_FONT, anchorY: 0.5 } as const;

  // The DJ Rank on the right of the first line, then the play count before it.
  const rank = addText(summary?.rank ?? '-', right, topY, {
    size: size + 6,
    fill: summary?.rank !== undefined ? SYN_AMBER : SYN_DIM,
    fontFamily: SYN_DISPLAY_FONT,
    anchorX: 1,
    anchorY: 0.5,
    ...(summary?.rank !== undefined ? { dropShadow: { color: SYN_AMBER, distance: 0, blur: 10, alpha: 0.7 } } : {}),
  });
  const playsRight = right - rank.width - 12;
  const plays = addText(String(summary?.playCount ?? 0), playsRight, topY, { ...value, fill: SYN_MIST, anchorX: 1 });
  const playsLabel = addText('PLAYS', playsRight - plays.width - 5, topY, { ...label, anchorX: 1 });
  const lampText = addText(summary?.lampLabel ?? 'NO PLAY', left, topY, {
    size: size + 2,
    fill: played ? SYN_WHITE : SYN_DIM,
    fontFamily: SYN_DISPLAY_FONT,
    letterSpacing: 2,
    anchorY: 0.5,
    maxWidth: Math.max(24, playsRight - plays.width - 5 - playsLabel.width - 10 - left),
    ...(played ? { dropShadow: { color: CLEAR_LAMP_COLORS[lamp], distance: 0, blur: 8, alpha: 0.7 } } : {}),
  });
  if (played) lights.add(lampText, lamp, 0, nowMs, still);

  // The second line: the best EX score and its rate, BP and max combo, each a dim name and its figure.
  const factsY = y + 29;
  let factX = left;
  const facts: ReadonlyArray<readonly [name: string, figure: string | undefined]> = [
    ['EX', summary?.exScore !== undefined ? String(summary.exScore) : undefined],
    ['', summary?.rateLabel],
    ['BP', summary?.missCount !== undefined ? String(summary.missCount) : undefined],
    ['COMBO', summary?.maxCombo !== undefined ? String(summary.maxCombo) : undefined],
  ];
  for (const [name, figure] of facts) {
    if (name === '' && figure === undefined) continue;
    const nameW = name === '' ? 0 : addText(name, factX, factsY, label).width + 5;
    const figureNode = addText(figure ?? '-', factX + nameW, factsY, {
      ...value,
      fill: name === '' ? SYN_MIST : SYN_WHITE,
      maxWidth: Math.max(8, right - factX - nameW),
    });
    factX += nameW + figureNode.width + (name === 'EX' ? 8 : 14);
  }

  const { scoreboard } = options;
  if (scoreboard === undefined) return;
  const scoreboardY = y + 43;
  const words = { size, fill: SYN_MIST, fontFamily: SYN_TEXT_FONT, anchorY: 0.5 } as const;
  const standing = [scoreboard.standing, scoreboard.clearRate].filter((part) => part !== undefined).join(' · ');
  const standingNode = addText(standing, right, scoreboardY, { ...words, anchorX: 1 });
  if (scoreboard.rivalName === undefined) return;
  const score = addText(scoreboard.rivalScore!, left, scoreboardY, { ...words, fill: SYN_WHITE, weight: '500' });
  // The name gives way, never the score, which follows it.
  const nameRoom = right - standingNode.width - 12 - left - score.width - 5;
  const name = addText(scoreboard.rivalName, left, scoreboardY, { ...words, maxWidth: Math.max(16, nameRoom) });
  score.x = left + Math.min(name.width, Math.max(16, nameRoom)) + 5;
}
