import { Container, type Graphics } from 'pixi.js';
import { drawFrame, drawReticle } from './draw.ts';
import {
  burstParticlePosition,
  burstParticles,
  emberColor,
  hsvToHex,
  projectPoint,
  rotateY,
  starfieldPoint,
} from './space.ts';
import {
  SYN_AMBER,
  SYN_CYAN,
  SYN_DEEP,
  SYN_DIM,
  SYN_DISPLAY_FONT,
  SYN_EMBER,
  SYN_FLARE,
  SYN_MAGENTA,
  SYN_MIST,
  SYN_RED,
  SYN_TEXT_FONT,
  SYN_VOID,
  SYN_WHITE,
  sceneHue,
} from './style.ts';
import {
  easeOutBack,
  easeOutCubic,
  resolveResultCourseCard,
  resolveResultCourseScroll,
  resolveResultLamp,
  resolveResultPlayTag,
  resolveResultTrackRows,
  rollUpValue,
  stageProgress,
  resolveResultVerdict,
  type BeMusicResultData,
  type ResultCourseCard,
  type ResultTrackRow,
} from '@be-music/player-skin-sdk';
import { resolveResultGrid, type ResultGrid } from './result-grid.ts';
import { type PixiResultFrame, type PixiResultSkin, type SkinTextOptions, SkinGraphics } from '../pixi-kit/index.ts';
import { addSynesthesiaText } from './figures.ts';
import { synesthesiaText, type SynesthesiaText } from './copy.ts';

/** How fast the entrance timeline plays: the choreography below is authored at 1x and runs 1.3x, so the card settles
 * sooner without changing its order or easing. */
const ENTRANCE_PACE = 1.3;
const ROLL_DELAY_MS = 700;
const ROLL_MS = 1100;
const RANK_DELAY_MS = 1600;
const RANK_BURST_MS = 1100;
const GRAPH_DELAY_MS = ROLL_DELAY_MS + 150;
const GRAPH_DRAW_MS = ROLL_MS + 300;

const RANK_BURST = burstParticles(29, 260);

export const synesthesiaResultSkin: PixiResultSkin = {
  entranceMs: Math.max(RANK_DELAY_MS + RANK_BURST_MS, GRAPH_DELAY_MS + GRAPH_DRAW_MS) / ENTRANCE_PACE,
  render: (frame) => renderSynesthesiaResult(frame),
};

/**
 * Synesthesia result, in the light of a cosmic particle world: a black void with ember dust and a floor of light
 * points; the verdict condenses out of wide-tracked light, hairline frames fade up in sequence while counters roll,
 * graphs draw as glowing filaments, and the rank letter ignites in a burst of sparks the moment it lands — a lock-on
 * reticle snapping shut on it.
 */
export function renderSynesthesiaResult(frame: PixiResultFrame): void {
  const { result, designWidth, designHeight, nowMs } = frame;
  const copy = synesthesiaText(frame.lang);
  // Panels sit on the landscape grid, or stack on a portrait stage (see resolveResultGrid).
  const grid = resolveResultGrid(designWidth, designHeight);
  const portrait = designHeight > designWidth;
  // Effects off: skip the entrance and render the settled result.
  const elapsed = frame.effects === 'off' ? Number.POSITIVE_INFINITY : frame.elapsedMs * ENTRANCE_PACE;
  const seconds = nowMs / 1000;
  const hue = sceneHue(seconds);
  const accent = hsvToHex(hue, 0.6, 1);
  const exMax = Math.max(0, result.score.total * 2);
  const roll = stageProgress(elapsed, ROLL_DELAY_MS, ROLL_MS);
  // Labels read at 9 px on the landscape stage; the portrait stage is shown smaller on a phone, so they go up to 10.
  const labelSize = portrait ? 10 : 9;

  drawResultSpace(frame, seconds);
  drawResultVerdict(frame, grid.margin, elapsed);
  drawResultRank(frame, grid, accent, labelSize, elapsed, seconds, roll);
  drawResultMetrics(frame, grid, accent, labelSize, elapsed, roll, exMax);
  drawResultJudgements(frame, grid, labelSize, elapsed, roll);
  drawResultGraphs(frame, grid, accent, labelSize, elapsed, exMax);
  drawResultTrack(frame, grid, accent, labelSize, elapsed, copy);
}

/** Adds a labelled container with one `Graphics` to the result layer. */
function addResultGroup(layer: Container, label: string): { root: Container; g: Graphics } {
  const root = new Container();
  root.label = `synesthesia-result/${label}`;
  const g = new SkinGraphics();
  root.addChild(g);
  layer.addChild(root);
  return { root, g };
}

/** Fade + rise a group in. */
function riseIn(root: Container, elapsed: number, delayMs: number, distance = 18, durationMs = 520): void {
  const eased = easeOutCubic(stageProgress(elapsed, delayMs, durationMs));
  root.y = distance * (1 - eased);
  root.alpha = eased;
}

/** Text options in the display font. */
function display(size: number, fill: number, extra: SkinTextOptions = {}): SkinTextOptions {
  return {
    size,
    fill,
    fontFamily: SYN_DISPLAY_FONT,
    ...extra,
  };
}

/** Adds a wide-tracked label in the display font. */
function addResultLabel(
  target: Container,
  value: string,
  x: number,
  y: number,
  labelSize: number,
  fill: number = SYN_DIM,
  maxWidth?: number,
) {
  return addSynesthesiaText(target, value, x, y, display(labelSize, fill, { letterSpacing: 2, maxWidth }));
}

/** Space: warm black, dust pouring out of the vanishing point, and a floor of points. */
function drawResultSpace(frame: PixiResultFrame, seconds: number): void {
  const { designWidth, designHeight, layer } = frame;
  const space = addResultGroup(layer, 'space');
  const bands: ReadonlyArray<readonly [number, number]> = [
    [SYN_DEEP, 0.3],
    [0x070201, 0.55],
    [0x040100, 0.8],
    [SYN_VOID, 1],
  ];
  let top = 0;
  for (const [color, until] of bands) {
    const bottom = designHeight * until;
    space.g.rect(0, top, designWidth, bottom - top).fill(color);
    top = bottom;
  }
  const light = new SkinGraphics();
  light.blendMode = 'add';
  space.root.addChild(light);
  const horizon = designHeight * 0.74;
  const vanishX = designWidth / 2;
  const vanishY = designHeight * 0.45;
  for (let index = 0; index < 260; index += 1) {
    const point = starfieldPoint(index, seconds, { spread: 560, near: 20, far: 900, speed: 90 });
    const projected = projectPoint(point, vanishX, vanishY, 180);
    if (!projected.visible) continue;
    const nearness = Math.min(1, projected.scale);
    const color = index % 9 === 0 ? SYN_CYAN : index % 13 === 0 ? SYN_MAGENTA : emberColor(0.35 + 0.65 * nearness);
    const size = 0.5 + 1.3 * nearness;
    light
      .rect(projected.x - size / 2, projected.y - size / 2, size, size)
      .fill({ color, alpha: 0.25 + 0.6 * nearness });
  }
  const floor = (x: number, z: number) => projectPoint({ x, y: 130, z }, vanishX, horizon, 200);
  const offset = (seconds * 110) % 100;
  for (let z = 100 - offset; z < 2600; z += 100) {
    const nearness = 1 - z / 2600;
    const size = 0.6 + 1.4 * nearness * nearness;
    const color = emberColor(0.3 + 0.65 * nearness);
    const alpha = 0.12 + 0.7 * nearness * nearness;
    for (let x = -1400; x <= 1400; x += 50) {
      const point = floor(x, z);
      if (point.x < -4 || point.x > designWidth + 4) continue;
      light.rect(point.x - size / 2, point.y - size / 2, size, size);
    }
    // One fill per row: its points share a colour and alpha and never overlap.
    light.fill({ color, alpha });
  }
}

/** Verdict: tracking condenses from wide to settled while it fades in, with the play tag beside it. */
function drawResultVerdict(frame: PixiResultFrame, margin: number, elapsed: number): void {
  const { result, designWidth, layer } = frame;
  const verdictColor = result.cleared ? SYN_AMBER : SYN_RED;
  const verdict = addResultGroup(layer, 'verdict');
  const verdictT = easeOutCubic(stageProgress(elapsed, 100, 900));
  verdict.g.rect(0, 44, designWidth, 1).fill({ color: verdictColor, alpha: 0.5 * verdictT });
  addSynesthesiaText(verdict.root, resolveResultVerdict(result), margin, 14, {
    ...display(15, SYN_WHITE),
    letterSpacing: 6 + 22 * (1 - verdictT),
    alpha: verdictT,
    dropShadow: { color: verdictColor, distance: 0, blur: 12, alpha: 1 },
  });
  // AUTO PLAY / ASSIST: a framed tag at the right end of the verdict's line, fading in with it.
  const playTag = resolveResultPlayTag(result);
  if (playTag !== undefined) {
    const tag = addResultGroup(layer, 'play-tag');
    const tagColor = playTag === 'AUTO PLAY' ? SYN_CYAN : SYN_MAGENTA;
    const tagRight = designWidth - margin;
    const tagText = addSynesthesiaText(tag.root, playTag, tagRight - 12, 23, {
      ...display(11, tagColor),
      letterSpacing: 3,
      anchorX: 1,
      anchorY: 0.5,
      dropShadow: { color: tagColor, distance: 0, blur: 8, alpha: 0.8 },
    });
    const tagW = Math.ceil(tagText.width) + 24;
    drawFrame(tag.g, tagRight - tagW, 11, tagW, 24, tagColor, { fill: 0.6, arm: 6 });
    tag.root.alpha = verdictT;
  }
}

/** Rank: sparks burst outward as the letter ignites. */
function drawResultRank(
  frame: PixiResultFrame,
  grid: ResultGrid,
  accent: number,
  labelSize: number,
  elapsed: number,
  seconds: number,
  roll: number,
): void {
  const { rankLabel, layer } = frame;
  const rank = addResultGroup(layer, 'rank');
  const rankBox = grid.rank;
  const rankCx = rankBox.x + rankBox.w / 2;
  // The rank sits between the DJ LEVEL label and the rate, clear of both.
  const rankCy = rankBox.y + Math.round(rankBox.h / 2);
  const topRank = rankLabel === 'AAA' || rankLabel === 'AA';
  const rankColor = topRank ? SYN_AMBER : accent;
  drawFrame(rank.g, rankBox.x, rankBox.y, rankBox.w, rankBox.h, rankColor, { emphasis: true });
  addResultLabel(rank.root, 'DJ LEVEL', rankBox.x + 14, rankBox.y + 12, labelSize, rankColor);
  const burstT = stageProgress(elapsed, RANK_DELAY_MS, RANK_BURST_MS);
  if (burstT > 0 && burstT < 1) {
    for (const particle of RANK_BURST) {
      const life = burstT / particle.life;
      if (life >= 1) continue;
      const position = burstParticlePosition(particle, life, 120, 30);
      const point = projectPoint(rotateY(position, seconds * 0.4), rankCx, rankCy, 240);
      if (!point.visible) continue;
      const color = particle.hueShift > 0.06 ? SYN_CYAN : emberColor(1 - life * 0.7);
      rank.g
        .circle(point.x, point.y, (1 + 2.5 * particle.size) * point.scale)
        .fill({ color, alpha: 0.12 * (1 - life) });
      rank.g
        .circle(point.x, point.y, (0.5 + 0.8 * particle.size) * point.scale)
        .fill({ color: SYN_WHITE, alpha: 1 - life });
    }
  }
  const stamp = stageProgress(elapsed, RANK_DELAY_MS, 420);
  if (stamp > 0) {
    // Lock-on: brackets snap shut on the letter as it lands.
    const snap = easeOutCubic(Math.min(1, stamp * 1.6));
    const lock = 46 + 60 * (1 - snap);
    drawReticle(rank.g, rankCx - lock, rankCy - lock, lock * 2, lock * 2, SYN_FLARE, 0.4 + 0.5 * snap, {
      arm: 12,
      width: 1.75,
      cross: stamp < 1,
    });
  }
  const letter = new Container();
  rank.root.addChild(letter);
  const heartbeat = (1 - ((seconds * 1.4) % 1)) ** 4;
  addSynesthesiaText(letter, rankLabel, rankCx, rankCy, {
    ...display(rankLabel.length >= 3 ? 28 : 40, SYN_WHITE),
    anchorX: 0.5,
    anchorY: 0.5,
    maxWidth: 130,
    alpha: Math.min(1, stamp * 2),
    dropShadow: { color: rankColor, distance: 0, blur: 14 + 8 * heartbeat, alpha: 1 },
  });
  letter.pivot.set(rankCx, rankCy);
  letter.position.set(rankCx, rankCy);
  letter.scale.set(stamp >= 1 ? 1 + 0.03 * heartbeat : 1.8 - 0.8 * easeOutBack(stamp));
  const rate = frame.ratePercent * easeOutCubic(roll);
  addSynesthesiaText(rank.root, `${rate.toFixed(2)}%`, rankCx, rankBox.y + rankBox.h - 14, {
    ...display(10, SYN_MIST),
    anchorX: 0.5,
    anchorY: 0.5,
    letterSpacing: 1,
  });
  riseIn(rank.root, elapsed, 250);
}

/** Metric panels: score, EX score, max combo, gauge, play time and notes, rolling up. */
function drawResultMetrics(
  frame: PixiResultFrame,
  grid: ResultGrid,
  accent: number,
  labelSize: number,
  elapsed: number,
  roll: number,
  exMax: number,
): void {
  const { result, layer } = frame;
  const cleared = result.cleared;
  const metrics: ReadonlyArray<readonly [name: string, value: string, fill: number]> = [
    ['SCORE', String(rollUpValue(result.score.score, roll)), SYN_WHITE],
    ['EX SCORE', `${rollUpValue(result.score.exScore, roll)} / ${exMax}`, SYN_WHITE],
    ['MAX COMBO', String(rollUpValue(result.maxCombo, roll)), SYN_AMBER],
    ['GAUGE', `${rollUpValue(Math.round(result.gauge), roll)}%`, cleared ? SYN_AMBER : SYN_RED],
    ['PLAY TIME', `${(result.playSeconds * easeOutCubic(roll)).toFixed(1)}s`, SYN_WHITE],
    ['NOTES', String(rollUpValue(result.score.total, roll)), SYN_WHITE],
  ];
  metrics.forEach(([name, value, fill], index) => {
    const { x, y, w, h } = grid.metrics[index]!;
    const panel = addResultGroup(layer, `metric-${index}`);
    glass(panel.g, x, y, w, h, accent);
    addResultLabel(panel.root, name, x + 14, y + 10, labelSize);
    addSynesthesiaText(panel.root, value, x + w - 14, y + h - 15, {
      ...display(14, fill),
      anchorX: 1,
      anchorY: 0.5,
      maxWidth: Math.min(120, w - 28),
      dropShadow: { color: fill, distance: 0, blur: 6, alpha: 0.7 },
    });
    riseIn(panel.root, elapsed, 320 + index * 80);
  });
}

/** Judgement rows: a dot, the name, a bar growing to its share and the rolling count. */
function drawResultJudgements(
  frame: PixiResultFrame,
  grid: ResultGrid,
  labelSize: number,
  elapsed: number,
  roll: number,
): void {
  const { result, layer } = frame;
  const judges = addResultGroup(layer, 'judgement');
  const judgeBox = grid.judges;
  glass(judges.g, judgeBox.x, judgeBox.y, judgeBox.w, judgeBox.h, SYN_EMBER);
  addResultLabel(judges.root, 'JUDGEMENT', judgeBox.x + 14, judgeBox.y + 12, labelSize, SYN_EMBER);
  const rows: ReadonlyArray<readonly [name: string, count: number, color: number]> = [
    ['PGREAT', result.score.perfect, SYN_FLARE],
    ['GREAT', result.score.great, SYN_AMBER],
    ['GOOD', result.score.good, SYN_CYAN],
    ['BAD', result.score.bad, SYN_MAGENTA],
    ['POOR', result.score.poor, SYN_RED],
  ];
  const judgeTotal = Math.max(1, result.score.total);
  rows.forEach(([name, count, color], index) => {
    const y = grid.rowsTop + index * grid.rowPitch;
    const grow = easeOutCubic(stageProgress(elapsed, ROLL_DELAY_MS + index * 70, ROLL_MS));
    const x = judgeBox.x;
    const barX = x + grid.barOffset;
    judges.g.circle(x + 18, y + 6, 2.5).fill({ color, alpha: 1 });
    judges.g.circle(x + 18, y + 6, 6).fill({ color, alpha: 0.2 });
    addResultLabel(judges.root, name, x + 30, y + 2, labelSize, color);
    judges.g.rect(barX, y + 6, grid.barWidth, 1).fill({ color: SYN_DIM, alpha: 0.35 });
    const barW = (grid.barWidth * Math.min(count, judgeTotal) * grow) / judgeTotal;
    if (barW > 0) {
      judges.g.rect(barX, y + 4, barW, 5).fill({ color, alpha: 0.18 });
      judges.g.rect(barX, y + 6, barW, 1.5).fill({ color, alpha: 0.95 });
    }
    addSynesthesiaText(judges.root, String(rollUpValue(count, roll)), x + judgeBox.w - 14, y + 6, {
      ...display(11, SYN_WHITE),
      anchorX: 1,
      anchorY: 0.5,
    });
  });
  riseIn(judges.root, elapsed, 520);
}

/** Graphs as glowing filaments drawing in. */
function drawResultGraphs(
  frame: PixiResultFrame,
  grid: ResultGrid,
  accent: number,
  labelSize: number,
  elapsed: number,
  exMax: number,
): void {
  const { result, layer } = frame;
  const graphs = addResultGroup(layer, 'graphs');
  // The two filaments share the judgement rows' top and bottom lines.
  const graphBox = grid.graphs;
  const graphX = graphBox.x + 14;
  const graphW = graphBox.x + graphBox.w - 14 - graphX;
  const graphH = (grid.graphsBottom - grid.graphsTop - 24) / 2;
  glass(graphs.g, graphBox.x, graphBox.y, graphBox.w, graphBox.h, accent);
  addResultLabel(
    graphs.root,
    `${(result.gaugeGraphType ?? result.gaugeType ?? 'GROOVE').toUpperCase()} GAUGE`,
    graphX,
    graphBox.y + 12,
    labelSize,
  );
  addResultLabel(graphs.root, 'EX SCORE', graphX, grid.graphsTop + graphH + 12, labelSize);
  const draw = easeOutCubic(stageProgress(elapsed, GRAPH_DELAY_MS, GRAPH_DRAW_MS));
  filament(
    graphs.g,
    graphX,
    grid.graphsTop,
    graphW,
    graphH,
    result.gaugeHistory.map((s) => ({ x: s.progress, y: s.value / 100 })),
    result.cleared ? SYN_AMBER : SYN_RED,
    draw,
  );
  filament(
    graphs.g,
    graphX,
    grid.graphsBottom - graphH,
    graphW,
    graphH,
    result.scoreHistory.map((s) => ({ x: s.progress, y: exMax > 0 ? s.exScore / exMax : 0 })),
    SYN_CYAN,
    draw,
  );
  riseIn(graphs.root, elapsed, 600);
}

/** Track column: the chart's card, its facts, and the clear lamp glowing at the foot. */
function drawResultTrack(
  frame: PixiResultFrame,
  grid: ResultGrid,
  accent: number,
  labelSize: number,
  elapsed: number,
  copy: SynesthesiaText,
): void {
  const { result, layer } = frame;
  const label = (value: string, x: number, y: number, target: Container, fill: number = SYN_DIM, maxWidth?: number) =>
    addResultLabel(target, value, x, y, labelSize, fill, maxWidth);
  const track = addResultGroup(layer, 'track');
  const { x: trackX, y: trackTop, w: trackW, h: trackH } = grid.track;
  glass(track.g, trackX, trackTop, trackW, trackH, accent);
  const trackTextX = trackX + 14;
  const trackTextW = trackW - 28;
  const columns = grid.trackColumns;
  const course = resolveResultCourseCard(result);
  if (course !== undefined) {
    // A course run lists the charts it played in place of one chart's facts.
    label(course.kind, trackTextX, trackTop + 12, track.root, SYN_EMBER);
    drawCourseCard(course, {
      target: track.root,
      g: track.g,
      x: trackTextX,
      top: trackTop,
      w: trackTextW,
      bottom: trackTop + trackH - (columns > 1 ? 44 : 50) - 8,
      columns,
      accent,
      elapsedMs: frame.shownMs,
      copy,
      text: addSynesthesiaText,
      label,
    });
  } else {
    drawTrackFacts(frame, track, trackTextX, trackTop, trackTextW, columns, accent, labelSize, copy);
  }
  const lamp = resolveResultLamp(result);
  const lampColor =
    lamp === 'PERFECT' ? SYN_WHITE : lamp === 'FULL COMBO' ? SYN_CYAN : lamp === 'CLEAR' ? SYN_AMBER : SYN_RED;
  // The lamp sits 16 px off the card's foot (10 px under two fact columns, which take the room).
  const lampY = trackTop + trackH - (columns > 1 ? 44 : 50);
  drawFrame(track.g, trackTextX, lampY, trackTextW, 34, lampColor, { fill: 0.6, arm: 8 });
  addSynesthesiaText(track.root, lamp, trackTextX + trackTextW / 2, lampY + 17, {
    ...display(14, SYN_WHITE),
    anchorX: 0.5,
    anchorY: 0.5,
    letterSpacing: 4,
    maxWidth: trackTextW - 16,
    dropShadow: { color: lampColor, distance: 0, blur: 12, alpha: 1 },
  });
  riseIn(track.root, elapsed, 680);
}

/** One chart's card in the track column: its genre, title and artist, then its fact rows. */
function drawTrackFacts(
  frame: PixiResultFrame,
  track: { root: Container; g: Graphics },
  trackTextX: number,
  trackTop: number,
  trackTextW: number,
  columns: number,
  accent: number,
  labelSize: number,
  copy: SynesthesiaText,
): void {
  const { result } = frame;
  addResultLabel(track.root, 'TRACK', trackTextX, trackTop + 12, labelSize, SYN_EMBER);
  // Genre, title, artist — the order every built-in skin uses.
  const genreLift = result.chart.genre ? 14 : 0;
  if (result.chart.genre) {
    addResultLabel(
      track.root,
      result.chart.genre.toUpperCase(),
      trackTextX,
      trackTop + 30,
      labelSize,
      SYN_DIM,
      trackTextW,
    );
  }
  addSynesthesiaText(track.root, result.chart.title || copy.untitledChart, trackTextX, trackTop + 30 + genreLift, {
    size: 15,
    weight: '500',
    fill: SYN_WHITE,
    fontFamily: SYN_TEXT_FONT,
    maxWidth: trackTextW,
    dropShadow: { color: accent, alpha: 0.7, blur: 6, distance: 0 },
  });
  addSynesthesiaText(track.root, result.chart.artist ?? '', trackTextX, trackTop + 52 + genreLift, {
    size: 10,
    weight: '300',
    fill: SYN_MIST,
    fontFamily: SYN_TEXT_FONT,
    maxWidth: trackTextW,
  });
  track.g.rect(trackTextX, trackTop + 88, trackTextW, 1).fill({ color: accent, alpha: 0.3 });
  // The fact rows run down one column (landscape) or fill two side by side (portrait), 34 / 30 px apart; a two-player
  // play adds the 2P player's.
  const columnGap = 24;
  const columnW = (trackTextW - columnGap * (columns - 1)) / columns;
  const rowPitch = columns > 1 ? 30 : 34;
  [...resolveResultTrackRows(result), ...secondPlayerRows(result)].forEach((row, index) => {
    const columnX = trackTextX + (index % columns) * (columnW + columnGap);
    const rowY = trackTop + 100 + Math.floor(index / columns) * rowPitch;
    addResultLabel(track.root, row.label, columnX, rowY + 4, labelSize, SYN_DIM, columnW - 50);
    addSynesthesiaText(track.root, row.value, columnX + columnW, rowY + 9, {
      ...display(columns > 1 ? 13 : 15, SYN_WHITE),
      anchorX: 1,
      anchorY: 0.5,
      maxWidth: columns > 1 ? 56 : trackTextW - 90,
    });
    track.g.rect(columnX, rowY + 24, columnW, 1).fill({ color: SYN_DIM, alpha: 0.3 });
  });
}

/**
 * A course run's card in the track column: the course's name and how far the run went, then every stage chart in order
 * (its number, title, level and artist), between the divider and `bottom`, each at its usual height. Stages past
 * `bottom` are masked off, and the list scrolls up through them, fades out at the bottom and back in at the top to start
 * over (`resolveResultCourseScroll`), so every stage is shown in turn; a stage the run never reached is dimmed. A
 * portrait card closes up its header and lays the stages out in `columns` columns, which scroll together.
 */
function drawCourseCard(
  course: ResultCourseCard,
  area: {
    target: Container;
    g: Graphics;
    x: number;
    top: number;
    w: number;
    bottom: number;
    columns: number;
    accent: number;
    /** How long the result has shown: the stage list scrolls by it. */
    elapsedMs: number;
    copy: SynesthesiaText;
    text: (target: Container, value: string, x: number, y: number, options: SkinTextOptions) => unknown;
    label: (value: string, x: number, y: number, target: Container, fill?: number, maxWidth?: number) => unknown;
  },
): void {
  const { target, g, x, top, w, columns, accent, text, label } = area;
  text(target, course.title || area.copy.untitledCourse, x, top + 30, {
    size: 15,
    weight: '500',
    fill: SYN_WHITE,
    fontFamily: SYN_TEXT_FONT,
    maxWidth: w,
    dropShadow: { color: accent, alpha: 0.7, blur: 6, distance: 0 },
  });
  // A portrait card is short: its header closes up so the stages get the room.
  const compact = columns > 1;
  label(course.detail, x, top + (compact ? 53 : 56), target, SYN_MIST, w);
  const dividerY = top + (compact ? 68 : 88);
  g.rect(x, dividerY, w, 1).fill({ color: accent, alpha: 0.3 });
  const rowsTop = dividerY + 6;
  const columnGap = 24;
  const columnW = (w - columnGap * (columns - 1)) / columns;
  const perColumn = Math.max(1, Math.ceil(course.stages.length / columns));
  // Every stage keeps its usual height (a portrait card's a little shorter); the ones past `bottom` scroll into view.
  const pitch = compact ? 34 : 40;
  const viewH = Math.max(0, area.bottom - rowsTop);
  const scroll = resolveResultCourseScroll(perColumn * pitch - viewH, area.elapsedMs);
  const list = new Container();
  list.label = 'synesthesia-result/course-stages';
  list.y = -scroll.offsetPx;
  list.alpha = scroll.alpha;
  const lines = new SkinGraphics();
  list.addChild(lines);
  const mask = new SkinGraphics().rect(x - 2, rowsTop, w + 4, viewH).fill(0xffffff);
  target.addChild(list, mask);
  list.mask = mask;
  const numberW = 24;
  const levelW = 34;
  course.stages.forEach((stage, index) => {
    const column = Math.floor(index / perColumn);
    const rowX = x + column * (columnW + columnGap);
    const rowY = rowsTop + (index % perColumn) * pitch;
    const row = new Container();
    row.label = `synesthesia-result/course-stage-${stage.stage}`;
    row.alpha = stage.played ? 1 : 0.35;
    list.addChild(row);
    const middle = rowY + 9;
    text(row, String(stage.stage).padStart(2, '0'), rowX, middle, {
      size: 11,
      fill: SYN_EMBER,
      fontFamily: SYN_DISPLAY_FONT,
      anchorY: 0.5,
    });
    text(row, stage.title || area.copy.untitledChart, rowX + numberW, middle, {
      size: 12,
      weight: '500',
      fill: SYN_WHITE,
      fontFamily: SYN_TEXT_FONT,
      anchorY: 0.5,
      maxWidth: columnW - numberW - levelW,
    });
    text(row, stage.level, rowX + columnW, middle, {
      size: 12,
      fill: SYN_WHITE,
      fontFamily: SYN_DISPLAY_FONT,
      anchorX: 1,
      anchorY: 0.5,
      maxWidth: levelW - 4,
    });
    if (stage.artist !== undefined) {
      text(row, stage.artist, rowX + numberW, rowY + 23, {
        size: 9,
        weight: '300',
        fill: SYN_MIST,
        fontFamily: SYN_TEXT_FONT,
        anchorY: 0.5,
        maxWidth: columnW - numberW,
      });
    }
    lines.rect(rowX, rowY + pitch - 3, columnW, 1).fill({ color: SYN_DIM, alpha: 0.3 });
  });
}

/** The 2P player's rows of a two-player play (LR2 BATTLE): its EX score and gauge. */
function secondPlayerRows(result: BeMusicResultData): ResultTrackRow[] {
  const second = result.secondPlayer;
  if (second === undefined) return [];
  return [
    { label: '2P EX', value: `${second.score.exScore}/${second.score.total * 2}` },
    { label: '2P GAUGE', value: `${Math.round(second.gauge)}%` },
  ];
}

function glass(graphics: Graphics, x: number, y: number, w: number, h: number, rim: number): void {
  drawFrame(graphics, x, y, w, h, rim, { fill: 0.96, arm: 10 });
}

/**
 * Polyline drawn up to `progress` of its horizontal span, stroked twice (bloom + filament) with a glowing head. The
 * graphs sample on every judgment, so samples a few milliseconds apart (a judgment and an empty POOR) sit within a
 * fraction of a pixel: those are thinned out first, as a near-zero-length segment breaks the stroke's joins into stray
 * fans on the bloom. The joins are round: a gauge that drops and climbs back within a few pixels turns the line by
 * nearly 180°, and a miter join there juts far past the curve.
 */
export function filament(
  graphics: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  points: ReadonlyArray<{ x: number; y: number }>,
  color: number,
  progress: number,
): void {
  graphics.rect(x, y + h, w, 1).fill({ color: SYN_DIM, alpha: 0.3 });
  if (points.length === 0 || progress <= 0) return;
  const clamp = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);
  const path: number[] = [];
  let previous = points[0]!;
  path.push(x + clamp(previous.x) * w, y + (1 - clamp(previous.y)) * h);
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index]!;
    if (clamp(point.x) > progress) {
      const span = clamp(point.x) - clamp(previous.x);
      const t = span > 0 ? (progress - clamp(previous.x)) / span : 0;
      path.push(x + progress * w, y + (1 - (clamp(previous.y) + (clamp(point.y) - clamp(previous.y)) * t)) * h);
      break;
    }
    path.push(x + clamp(point.x) * w, y + (1 - clamp(point.y)) * h);
    previous = point;
  }
  const line = thinPolyline(path, 1);
  if (line.length < 4) line.push(line[0]! + 0.5, line[1]!);
  graphics.poly(line, false).stroke({ color, width: 5, alpha: 0.12, join: 'round' });
  graphics.poly(line, false).stroke({ color, width: 1.5, alpha: 0.95, join: 'round' });
  const headX = line[line.length - 2]!;
  const headY = line[line.length - 1]!;
  graphics.circle(headX, headY, 6).fill({ color, alpha: 0.2 });
  graphics.circle(headX, headY, 2).fill({ color: SYN_WHITE, alpha: 1 });
}

/**
 * The polyline `[x0, y0, x1, y1, …]` without the points closer than `minGap` to the last point kept. The first and last
 * points stay: the last replaces a kept point too close to it, so the line still ends where it did.
 */
export function thinPolyline(path: readonly number[], minGap: number): number[] {
  if (path.length <= 4) return [...path];
  const line = [path[0]!, path[1]!];
  const near = (x: number, y: number) => Math.hypot(x - line[line.length - 2]!, y - line[line.length - 1]!) < minGap;
  for (let index = 2; index < path.length - 2; index += 2) {
    if (!near(path[index]!, path[index + 1]!)) line.push(path[index]!, path[index + 1]!);
  }
  const lastX = path[path.length - 2]!;
  const lastY = path[path.length - 1]!;
  if (line.length > 2 && near(lastX, lastY)) line.length -= 2;
  line.push(lastX, lastY);
  return line;
}
