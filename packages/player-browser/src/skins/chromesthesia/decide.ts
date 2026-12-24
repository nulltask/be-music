import {
  audioDrive,
  effectProfile,
  formatPlayVariantLabel,
  resolveDifficultyName,
  type LibraryChart,
} from '@be-music/player-skin-sdk';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { PixiDecideFrame, PixiDecideSkin } from '../pixi-kit/index.ts';
import { spectrumHex, textHue } from './color.ts';
import { drawLaunchTitle, launchBand } from './launch-title.ts';
import {
  DECIDE_MS,
  diveSpeed,
  fitInside,
  resolveDecideLayout,
  resolveLaunchPose,
  takeHandoff,
  type DecideLayout,
  type LaunchPose,
} from './launch.ts';
import { LightField } from './light-field.ts';
import { GOLD, MIST, STAR, VOID } from './style.ts';
import { addText, caption, display } from './text.ts';

export const chromesthesiaDecideSkin: PixiDecideSkin = {
  durationMs: DECIDE_MS,
  render: renderChromesthesiaDecide,
};

/** How strongly the stage file shows through the space, and how far it comes closer while the screen is up. */
const STAGE_FILE_ALPHA = 0.22;
const STAGE_FILE_PUSH = 0.07;

/** What one decide screen keeps between frames. */
interface DecideState {
  readonly field: LightField;
  readonly stageFile: Sprite;
  readonly textures: Map<ImageBitmap, Texture>;
  /** Added to the time the screen has been up: the time since the chart was picked. */
  readonly headStartMs: number;
  readonly hue: number;
  readonly cruise: number;
  lastMs: number | undefined;
}

const STATES = new WeakMap<Container, DecideState>();

function stateOf(frame: PixiDecideFrame): DecideState {
  const known = STATES.get(frame.backdrop);
  if (known) return known;
  const { chart, backdrop, nowMs, elapsedMs } = frame;
  // Picked on the select screen: fly on from there. Reached any other way (a course's next stage), dive from here.
  const handoff = takeHandoff(chart.id, nowMs);
  const field = new LightField('decide');
  if (handoff) field.travel = handoff.travel;
  const stageFile = new Sprite();
  stageFile.anchor.set(0.5);
  stageFile.visible = false;
  stageFile.blendMode = 'add';
  stageFile.label = 'chromesthesia-decide/stage-file';
  backdrop.addChild(field.view, stageFile);
  const textures = new Map<ImageBitmap, Texture>();
  backdrop.once('destroyed', () => {
    for (const texture of textures.values()) texture.destroy(true);
    textures.clear();
  });
  const state: DecideState = {
    field,
    stageFile,
    textures,
    headStartMs: handoff ? nowMs - handoff.launchedAtMs - elapsedMs : 0,
    hue: handoff?.hue ?? textHue(`${chart.genre ?? ''}/${chart.title}`),
    cruise: handoff?.cruise ?? 1,
    lastMs: handoff?.leftAtMs,
  };
  STATES.set(backdrop, state);
  return state;
}

function textureOf(state: DecideState, image: ImageBitmap): Texture {
  let texture = state.textures.get(image);
  if (!texture) {
    texture = Texture.from(image);
    state.textures.set(image, texture);
  }
  return texture;
}

/**
 * Chromesthesia's decide screen: the dive the select screen began. The title stands on its band while the current
 * rushes past; the genre lights over it, the mode, difficulty, level and banner rise under it, and the screen falls to
 * black for the play.
 */
export function renderChromesthesiaDecide(frame: PixiDecideFrame): void {
  const { designWidth: width, designHeight: height, layer, chart, effects, nowMs, elapsedMs } = frame;
  const state = stateOf(frame);
  const { enabled, amount } = effectProfile(effects);
  const pose = resolveLaunchPose(elapsedMs + state.headStartMs, effects, { elapsedMs, durationMs: DECIDE_MS });
  const layout = resolveDecideLayout(width, height);
  const elapsed = state.lastMs === undefined ? 0 : (nowMs - state.lastMs) / 1000;
  state.lastMs = nowMs;
  const band = launchBand(layout, width, pose);
  state.field.update({
    width,
    height,
    seconds: nowMs / 1000,
    dt: elapsed > 0 ? Math.min(0.1, elapsed) : 0,
    drive: audioDrive(frame.audio, effects),
    amount: enabled ? 0.45 + 0.55 * amount : 0.45,
    still: !enabled,
    speed: diveSpeed(state.cruise, pose.dive, effects),
    vanish: { x: width / 2, y: height / 2 },
    hue: state.hue,
    hueSpread: 0.3,
    dust: 0.85,
    streams: 0.8 + 0.6 * pose.dive,
    ahead: 0.7 + 0.6 * pose.dive,
    panels: band ? [band] : [],
    linger: 0.24 - 0.1 * pose.dive,
  });
  poseStageFile(state, frame, pose);

  drawLaunchTitle(layer, chart, layout, pose);
  drawGenre(layer, chart, layout, pose, spectrumHex(state.hue, 0.42));
  drawDetails(layer, chart, layout, pose);
  drawBanner(layer, state, frame, layout, pose);
  if (pose.dark > 0) layer.addChild(new Graphics().rect(0, 0, width, height).fill({ color: VOID, alpha: pose.dark }));
}

/** The stage file over the whole stage, faint, coming closer; the band and the text stand in front of it. */
function poseStageFile(state: DecideState, frame: PixiDecideFrame, pose: LaunchPose): void {
  const image = frame.chartImage(frame.chart, 'stageFile');
  const { stageFile } = state;
  stageFile.visible = image !== undefined;
  if (image === undefined) return;
  const { designWidth: width, designHeight: height } = frame;
  stageFile.texture = textureOf(state, image);
  const push = frame.effects === 'full' ? STAGE_FILE_PUSH * Math.min(1, frame.elapsedMs / DECIDE_MS) : 0;
  stageFile.scale.set(Math.max(width / image.width, height / image.height) * (1 + push));
  stageFile.position.set(width / 2, height / 2);
  stageFile.alpha = STAGE_FILE_ALPHA * pose.detail;
}

function drawGenre(layer: Container, chart: LibraryChart, layout: DecideLayout, pose: LaunchPose, fill: number): void {
  const genre = chart.genre?.trim();
  if (!genre) return;
  addText(layer, genre.toUpperCase(), layout.x + 1.5, layout.genreY + pose.detailRise * 0.6, {
    size: 9,
    weight: '500',
    fill,
    letterSpacing: 3,
    anchorX: 0.5,
    maxWidth: layout.lineW,
    alpha: pose.genre,
  });
}

/** Mode, difficulty on its plate, and level, in one centred row. */
function drawDetails(layer: Container, chart: LibraryChart, layout: DecideLayout, pose: LaunchPose): void {
  const row = new Container();
  row.label = 'chromesthesia-decide/details';
  const plate = new Graphics();
  row.addChild(plate);
  const gap = 18;
  let x = addText(row, formatPlayVariantLabel(chart), 0, 0, caption(MIST)).width + gap;
  const difficulty = resolveDifficultyName(chart);
  if (difficulty !== undefined) {
    const name = addText(row, difficulty, x + 11, 0, caption(VOID));
    plate.rect(x, -8, name.width + 20, 16).fill({ color: GOLD, alpha: 0.92 });
    x += name.width + 20 + gap;
  }
  x += addText(row, 'LEVEL', x, 0, caption(MIST)).width + 8;
  const level = String(chart.playLevel ?? '').trim() || '-';
  x += addText(row, level, x, 0, display(14, STAR)).width;
  const squeeze = Math.min(1, layout.lineW / Math.max(1, x));
  row.scale.x = squeeze;
  row.position.set(layout.x - (x * squeeze) / 2, layout.detailY + pose.detailRise);
  row.alpha = pose.detail;
  layer.addChild(row);
}

function drawBanner(
  layer: Container,
  state: DecideState,
  frame: PixiDecideFrame,
  layout: DecideLayout,
  pose: LaunchPose,
): void {
  const image = frame.chartImage(frame.chart, 'banner');
  if (image === undefined) return;
  const size = fitInside(image.width, image.height, layout.bannerW, layout.bannerH);
  if (size.width <= 0) return;
  const group = new Container();
  group.label = 'chromesthesia-decide/banner';
  const x = layout.x - size.width / 2;
  const y = layout.bannerY + pose.detailRise * 1.4;
  const rim = new Graphics().rect(x - 1, y - 1, size.width + 2, size.height + 2).fill({ color: MIST, alpha: 0.45 });
  const sprite = new Sprite(textureOf(state, image));
  sprite.position.set(x, y);
  sprite.width = size.width;
  sprite.height = size.height;
  group.addChild(rim, sprite);
  group.alpha = pose.detail;
  layer.addChild(group);
}
