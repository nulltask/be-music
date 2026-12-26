import {
  resolveResultCourseCard,
  resolveResultCourseScroll,
  resolveResultLamp,
  resolveResultTrackRows,
  type BeMusicResultData,
  type ResultCourseCard,
  type ResultTrackRow,
} from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import type { PixiResultFrame } from '../pixi-kit/index.ts';
import type { ScreenText } from './copy.ts';
import type { ResultLayout } from './result-layout.ts';
import { AQUA, DIM, GOLD, MIST, RED, STAR } from './style.ts';
import { addText, caption, display } from './text.ts';

/** The right-hand card of the result: the chart played, or a course's stages, and the clear lamp at its foot. */

const COLUMN_GAP = 24;

/** The light of a result's clear lamp. */
export function resultLampLight(lamp: ReturnType<typeof resolveResultLamp>): number {
  if (lamp === 'PERFECT') return STAR;
  if (lamp === 'FULL COMBO') return AQUA;
  return lamp === 'CLEAR' ? GOLD : RED;
}

/** The 2P player's rows of a two-player play: its EX score and gauge. */
export function secondPlayerRows({ secondPlayer }: Pick<BeMusicResultData, 'secondPlayer'>): ResultTrackRow[] {
  if (secondPlayer === undefined) return [];
  return [
    { label: '2P EX', value: `${secondPlayer.score.exScore}/${secondPlayer.score.total * 2}` },
    { label: '2P GAUGE', value: `${Math.round(secondPlayer.gauge)}%` },
  ];
}

interface TrackDraw {
  readonly frame: PixiResultFrame;
  readonly layout: ResultLayout;
  readonly shapes: Graphics;
  readonly root: Container;
  readonly accent: number;
  readonly copy: ScreenText;
  readonly left: number;
  readonly width: number;
}

export function drawResultTrack(
  { frame, layout, accent, copy }: Pick<TrackDraw, 'frame' | 'layout' | 'accent' | 'copy'>,
  root: Container,
  shapes: Graphics,
  /** 0..1 as the lamp lights. */
  lit: number,
): void {
  const { track, pad, lamp: box } = layout;
  const draw: TrackDraw = {
    frame,
    layout,
    accent,
    copy,
    root,
    shapes,
    left: track.x + pad,
    width: track.w - pad * 2,
  };
  const course = resolveResultCourseCard(frame.result);
  if (course) drawCourse(draw, course);
  else drawFacts(draw);
  const lamp = resolveResultLamp(frame.result);
  const light = resultLampLight(lamp);
  shapes.rect(box.x, box.y, box.w, box.h).fill({ color: light, alpha: 0.1 + 0.12 * lit });
  shapes.rect(box.x, box.y, 3, box.h).fill({ color: light, alpha: 0.3 + 0.7 * lit });
  addText(root, lamp, box.x + box.w / 2 + 3, box.y + box.h / 2, {
    ...display(14),
    letterSpacing: 4,
    anchorX: 0.5,
    maxWidth: box.w - 24,
    alpha: 0.4 + 0.6 * lit,
  });
}

/** One chart: its genre, title and artist, then its facts. */
function drawFacts({ frame, layout, shapes, root, accent, copy, left, width }: TrackDraw): void {
  const { result } = frame;
  const { track, labelSize, trackColumns: columns, lamp } = layout;
  const { genre, title, artist } = result.chart;
  addText(root, genre?.trim() ? genre.toUpperCase() : 'TRACK', left, track.y + 17, {
    size: labelSize,
    weight: '500',
    fill: accent,
    letterSpacing: 2,
    maxWidth: width,
  });
  addText(root, title || copy.untitledChart, left, track.y + 40, { size: 15, weight: '500', maxWidth: width });
  if (artist) {
    addText(root, artist, left, track.y + 62, { size: 10, weight: '300', fill: MIST, maxWidth: width });
  }
  const ruleY = track.y + 78;
  shapes.rect(left, ruleY, width, 1).fill({ color: accent, alpha: 0.4 });
  const rows = [...resolveResultTrackRows(result), ...secondPlayerRows(result)];
  const columnW = (width - COLUMN_GAP * (columns - 1)) / columns;
  // The rows share what is left over the lamp, no further apart than reads as one list.
  const lines = Math.max(1, Math.ceil(rows.length / columns));
  const top = ruleY + 5;
  const pitch = Math.min(32, (lamp.y - 8 - top) / lines);
  rows.forEach((row, index) => {
    const x = left + (index % columns) * (columnW + COLUMN_GAP);
    const y = top + Math.floor(index / columns) * pitch;
    const middle = y + pitch / 2;
    const value = addText(root, row.value, x + columnW, middle, {
      ...display(columns > 1 ? 12 : 13),
      anchorX: 1,
      maxWidth: columnW * 0.55,
    });
    addText(root, row.label, x, middle, { ...caption(DIM, labelSize), maxWidth: columnW - value.width - 10 });
    shapes.rect(x, y + pitch - 1, columnW, 1).fill({ color: DIM, alpha: 0.22 });
  });
}

const STAGE_NUMBER_W = 24;
const STAGE_LEVEL_W = 34;

/**
 * A course run: its name and how far it went, then every stage. Stages past the card's foot are masked off, and the list
 * scrolls through them (`resolveResultCourseScroll`); one the run never reached is dim.
 */
function drawCourse(draw: TrackDraw, course: ResultCourseCard): void {
  const { frame, layout, shapes, root, accent, copy, left, width } = draw;
  const { track, labelSize, trackColumns: columns, lamp } = layout;
  addText(root, course.kind, left, track.y + 17, { ...caption(accent, labelSize) });
  addText(root, course.title || copy.untitledCourse, left, track.y + 40, { size: 15, weight: '500', maxWidth: width });
  addText(root, course.detail, left, track.y + 62, { ...caption(MIST, labelSize), maxWidth: width });
  const ruleY = track.y + 78;
  shapes.rect(left, ruleY, width, 1).fill({ color: accent, alpha: 0.4 });
  const top = ruleY + 5;
  const viewH = Math.max(0, lamp.y - 8 - top);
  const columnW = (width - COLUMN_GAP * (columns - 1)) / columns;
  const perColumn = Math.max(1, Math.ceil(course.stages.length / columns));
  const pitch = columns > 1 ? 34 : 40;
  const scroll = resolveResultCourseScroll(perColumn * pitch - viewH, frame.shownMs);
  const list = new Container();
  list.label = 'chromesthesia-result/course-stages';
  list.y = -scroll.offsetPx;
  list.alpha = scroll.alpha;
  const lines = new Graphics();
  list.addChild(lines);
  const mask = new Graphics().rect(left - 2, top, width + 4, viewH).fill(0xffffff);
  root.addChild(list, mask);
  list.mask = mask;
  course.stages.forEach((stage, index) => {
    const x = left + Math.floor(index / perColumn) * (columnW + COLUMN_GAP);
    const y = top + (index % perColumn) * pitch;
    const upper = stage.artist === undefined ? y + pitch / 2 : y + pitch / 2 - 7;
    const row = new Container();
    row.label = `chromesthesia-result/course-stage-${stage.stage}`;
    row.alpha = stage.played ? 1 : 0.35;
    list.addChild(row);
    addText(row, String(stage.stage).padStart(2, '0'), x, upper, display(11, accent));
    addText(row, stage.title || copy.untitledChart, x + STAGE_NUMBER_W, upper, {
      size: 12,
      weight: '500',
      maxWidth: columnW - STAGE_NUMBER_W - STAGE_LEVEL_W,
    });
    addText(row, stage.level, x + columnW, upper, { ...display(12), anchorX: 1, maxWidth: STAGE_LEVEL_W - 4 });
    if (stage.artist !== undefined) {
      addText(row, stage.artist, x + STAGE_NUMBER_W, upper + 14, {
        size: 9,
        weight: '300',
        fill: MIST,
        maxWidth: columnW - STAGE_NUMBER_W,
      });
    }
    lines.rect(x, y + pitch - 1, columnW, 1).fill({ color: DIM, alpha: 0.22 });
  });
}
