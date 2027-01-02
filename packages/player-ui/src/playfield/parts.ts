import {
  findWhiteLaneWidth,
  resolveNoteHeight,
  resolveButtonNoteHeight,
  flashingGreatColor,
  isFlashingGreat,
  judgeDisplayWord,
  resolveJudgeWordY,
  resolveLanePlayLabel,
  resolveLaneRuns,
  type BeMusicGameplayFrame,
  type BeMusicRect,
  type BeMusicSide,
} from '@be-music/player-skin-sdk';
import type { BeMusicJudgmentWord, BeMusicLaneCoverArea, BeMusicPlayfieldParts } from '../models.ts';

/** Room a bomb's ring needs around the judge line: its largest radius plus half its stroke. */
const BOMB_REACH = 26;
/** How far above the judge line the judgment word's baseline sits, and the band the word and its combo take. */
const JUDGMENT_OFFSET = 90;
const JUDGMENT_ASCENT = 22;
/** Room above the word for the play label and, above that, the judge detail. */
const JUDGMENT_HEADROOM = 44;
/** The judge detail's colours, and the names the keys' and the scratch's lead with when they are shown apart. */
const JUDGE_DETAIL_COLORS = { fast: '#5b8cff', slow: '#ff6b7a', just: '#e5efff' } as const;
const JUDGE_DETAIL_LANES = { keys: 'KEY', scratch: 'SCR' } as const;
/** Baseline of the combo under the word, then the room its glyphs need below that. */
const COMBO_OFFSET = 24;
const COMBO_DESCENT = 6;
/** Colours a PGREAT's GREAT steps through. A steady GREAT keeps {@link JUDGMENT_COLOR}. */
const FLASHING_GREAT = [0xffffff, 0x5b8cff, 0xffd84d] as const;
const JUDGMENT_COLOR = '#e5efff';
const GOOD_COLOR = '#88b9ff';
const MISS_COLOR = '#ff5c6c';
const JUDGE_LINE_HEIGHT = 2;

/**
 * Splits a gameplay frame into the playfield's canvas components and the stage rect each one covers, so each can own a
 * canvas no larger than its part of the stage. Coordinates stay in stage design pixels.
 */
export function resolvePlayfieldParts(
  frame: Pick<
    BeMusicGameplayFrame,
    | 'layout'
    | 'lanes'
    | 'notes'
    | 'longNotes'
    | 'mines'
    | 'invisibleNotes'
    | 'freeZones'
    | 'measureLines'
    | 'bombs'
    | 'bga'
    | 'runtime'
    | 'nowMs'
  >,
  preview = false,
): BeMusicPlayfieldParts {
  const { layout, lanes } = frame;
  const { playfield, stage } = layout;
  const whiteLaneWidth = findWhiteLaneWidth(lanes);
  const first = lanes[0];
  const lineHeight = preview
    ? (first?.button ? resolveButtonNoteHeight : resolveNoteHeight)(first?.w ?? 0, whiteLaneWidth)
    : JUDGE_LINE_HEIGHT;
  // The 9 KEY stripe crosses the middle of the line. Flat notes meet its bottom edge.
  const lineOffset = preview ? (first?.button ? lineHeight / 2 : lineHeight) : 0;
  const previewStyle = preview ? { previewHeight: lineHeight } : {};
  const runs = resolveLaneRuns(lanes);
  const left = runs.length > 0 ? runs[0]!.left : playfield.left;
  const right = runs.length > 0 ? runs[runs.length - 1]!.right : playfield.right;
  const width = Math.max(0, right - left);
  let top = Infinity;
  let bottom = -Infinity;
  for (const lane of lanes) {
    top = Math.min(top, lane.top);
    bottom = Math.max(bottom, lane.bottom);
  }
  const laneRect = lanes.length > 0 ? rect(left, top, width, bottom - top) : rect(left, playfield.top, 0, 0);
  const lineYs = Object.values(playfield.sides).map((side) => side?.judgementY ?? playfield.judgementY);
  const minLineY = Math.min(playfield.judgementY, ...lineYs);
  const maxLineY = Math.max(playfield.judgementY, ...lineYs);
  const lineRuns = runs.map((run) => {
    const side = Object.values(playfield.sides).find(
      (side) => side && run.left >= side.left && run.right <= side.right,
    );
    const y = side?.judgementY ?? playfield.judgementY;
    return y === playfield.judgementY ? run : { ...run, y: y - lineOffset };
  });
  // The word's baseline under a judge line at `lineY`, moved by the player's judgment position and kept in the lanes.
  const wordY = (lineY: number): number =>
    resolveJudgeWordY(lineY - JUDGMENT_OFFSET, { ...playfield, judgementY: lineY });
  const judgmentY = wordY(playfield.judgementY);
  const judgeOffsetY = judgmentY - (playfield.judgementY - JUDGMENT_OFFSET);
  const words: BeMusicJudgmentWord[] = [];
  for (const side of frame.runtime.judgeSides ?? []) {
    if (!side.judge) continue;
    const bounds = playfield.sides[side.side];
    const combo = side.combo ?? 0;
    words.push({
      x: bounds ? (bounds.left + bounds.right) / 2 : playfield.centerX,
      text: judgeDisplayWord(side.judge),
      ...(bounds?.judgementY !== undefined && bounds.judgementY !== playfield.judgementY
        ? { y: wordY(bounds.judgementY) }
        : {}),
      color: judgmentColor(side.judge, frame.nowMs),
      ...(keepsCombo(side.judge) && combo > 0 ? { combo } : {}),
      ...(side.details?.length
        ? {
            details: side.details.map((detail) => ({
              text: detail.lane === undefined ? detail.text : `${JUDGE_DETAIL_LANES[detail.lane]} ${detail.text}`,
              color: JUDGE_DETAIL_COLORS[detail.tone],
            })),
          }
        : {}),
    });
  }
  for (const side of ['1P', '2P'] as const) {
    const bounds = playfield.sides[side];
    const mode = resolveLanePlayLabel(frame.runtime, side);
    if (!bounds || !mode) continue;
    const x = (bounds.left + bounds.right) / 2;
    const word = words.find((word) => word.x === x);
    if (word) words[words.indexOf(word)] = { ...word, mode };
    else
      words.push({
        x,
        y: wordY(bounds.judgementY ?? playfield.judgementY),
        text: '',
        color: JUDGMENT_COLOR,
        mode,
      });
  }
  return {
    stage: { width: stage.width, height: stage.height },
    bga: {
      rect: layout.bga ? rect(layout.bga.x, layout.bga.y, layout.bga.w, layout.bga.h) : rect(0, 0, 0, 0),
      data: { frame: frame.bga, shown: frame.runtime.hasBGA === true },
    },
    lanes: { rect: laneRect, data: preview ? { lanes, dividers: true } : { lanes } },
    // Notes may scroll below the judge line under a negative `#SCROLL`, down to the stage's bottom edge.
    notes: {
      rect: rect(left, playfield.top, width, stage.height - playfield.top),
      data: {
        notes: frame.notes,
        longNotes: frame.longNotes,
        ...(frame.freeZones !== undefined ? { freeZones: frame.freeZones } : {}),
        mines: frame.mines,
        ...(frame.invisibleNotes !== undefined ? { invisibleNotes: frame.invisibleNotes } : {}),
        measureLines: frame.measureLines,
        nowMs: frame.nowMs,
        whiteLaneWidth,
        ...previewStyle,
      },
    },
    laneCovers: {
      rect: rect(left, laneRect.y, width, Math.max(bottom, playfield.judgementY) - laneRect.y),
      data: { areas: resolveLaneCoverAreas(frame) },
    },
    judgeLine: {
      rect: rect(left, minLineY - lineOffset, width, maxLineY - minLineY + lineHeight),
      data: { runs: lineRuns, y: playfield.judgementY - lineOffset, ...previewStyle },
    },
    bombs: {
      rect: rect(left, minLineY - BOMB_REACH, width, maxLineY - minLineY + BOMB_REACH * 2),
      data: { bombs: frame.bombs },
    },
    judgmentDisplay: {
      rect: rect(
        left,
        minLineY - JUDGMENT_OFFSET - JUDGMENT_ASCENT - JUDGMENT_HEADROOM + judgeOffsetY,
        width,
        maxLineY - minLineY + JUDGMENT_ASCENT + COMBO_OFFSET + COMBO_DESCENT + JUDGMENT_HEADROOM,
      ),
      data: { words, y: judgmentY },
    },
  };
}

/** Each covered side's lane area: its horizontal extent from the layout, its height from that side's lanes. */
function resolveLaneCoverAreas(
  frame: Pick<BeMusicGameplayFrame, 'layout' | 'lanes' | 'runtime'>,
): BeMusicLaneCoverArea[] {
  const covers = frame.runtime.laneCovers ?? [];
  if (covers.length === 0) return [];
  const sideOf = new Map<string, BeMusicSide>();
  for (const lane of frame.layout.lanes) if (lane.channel) sideOf.set(lane.channel, lane.side);
  const areas: BeMusicLaneCoverArea[] = [];
  for (const cover of covers) {
    if (!(cover.sudden > 0) && !(cover.hidden > 0) && !(cover.lift > 0)) continue;
    const bounds = frame.layout.playfield.sides[cover.side];
    if (!bounds) continue;
    let top = Infinity;
    let bottom = -Infinity;
    for (const lane of frame.lanes) {
      if (sideOf.get(lane.channel) !== cover.side) continue;
      top = Math.min(top, lane.top);
      bottom = Math.max(bottom, frame.layout.playfield.judgementY);
    }
    if (!(bottom > top)) continue;
    areas.push({
      left: bounds.left,
      right: bounds.right,
      top,
      bottom,
      sudden: cover.sudden,
      hidden: cover.hidden,
      ...(cover.lift > 0 ? { lift: cover.lift } : {}),
    });
  }
  return areas;
}

/** PERFECT, GREAT and GOOD keep the combo; BAD and POOR break it. */
function keepsCombo(judge: string): boolean {
  return judge === 'PERFECT' || judge === 'GREAT' || judge === 'GOOD';
}

/** A PGREAT prints as a GREAT whose colour steps with the play clock. The other words stay one colour. */
function judgmentColor(judge: string, nowMs: number): string {
  if (isFlashingGreat(judge)) return cssColor(flashingGreatColor(nowMs, FLASHING_GREAT));
  if (judge === 'GOOD') return GOOD_COLOR;
  if (judge === 'BAD' || judge === 'POOR') return MISS_COLOR;
  return JUDGMENT_COLOR;
}

function cssColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

function rect(x: number, y: number, w: number, h: number): BeMusicRect {
  return { x, y, w: Math.max(0, w), h: Math.max(0, h) };
}
