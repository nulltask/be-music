import { STAGE_MARGIN, type BeMusicRect } from '@be-music/player-skin-sdk';

/** Where everything on the result screen sits, in design px. */
export interface ResultLayout {
  readonly portrait: boolean;
  readonly margin: number;
  readonly headerH: number;
  /** Space between a panel's edge and what it holds. */
  readonly pad: number;
  readonly labelSize: number;
  /** The window onto the body of light, with the DJ level in it. */
  readonly rank: BeMusicRect;
  /** The EX score, its rate, and the other figures in cells under it. */
  readonly score: BeMusicRect;
  readonly cells: readonly BeMusicRect[];
  readonly judges: BeMusicRect;
  /** The first judgement's line, the distance between two, and where their bars run. */
  readonly rowsTop: number;
  readonly rowPitch: number;
  readonly barX: number;
  readonly barW: number;
  readonly graphs: BeMusicRect;
  readonly gaugeGraph: BeMusicRect;
  readonly scoreGraph: BeMusicRect;
  readonly track: BeMusicRect;
  /** The track card's facts run in this many columns. */
  readonly trackColumns: number;
  /** The clear lamp at the track card's foot. */
  readonly lamp: BeMusicRect;
}

const GUTTER = 12;
/** How many figures stand in the cells, and how tall the EX score over them is. */
export const RESULT_CELLS = 6;
const SCORE_HEAD_H = 82;

/**
 * The result's layout on a `width` x `height` stage. Landscape: the DJ level and the scores over the judgements and the
 * graphs, the track card down the right, and the foot left free for the player's own controls. Portrait: the same
 * panels stacked.
 */
export function resolveResultLayout(width: number, height: number): ResultLayout {
  if (height > width) {
    const margin = 12;
    const inner = width - margin * 2;
    const rank = { x: margin, y: 50, w: 170, h: 204 };
    const scoreX = margin + rank.w + GUTTER;
    const score = { x: scoreX, y: rank.y, w: width - margin - scoreX, h: rank.h };
    const judges = { x: margin, y: rank.y + rank.h + GUTTER, w: inner, h: 150 };
    const graphs = { x: margin, y: judges.y + judges.h + GUTTER, w: inner, h: 130 };
    const trackY = graphs.y + graphs.h + GUTTER;
    // The foot is the player's: its controls stand there on a phone.
    const track = { x: margin, y: trackY, w: inner, h: height - 54 - trackY };
    return {
      ...assemble({ rank, score, judges, graphs, track }, { columns: 2, cellHead: 78, labelSize: 10, pad: 16 }),
      portrait: true,
      margin,
      headerH: 40,
      trackColumns: 2,
    };
  }
  const margin = STAGE_MARGIN;
  const top = 53;
  const upperH = 188;
  const lowerY = top + upperH + GUTTER;
  const bottom = 436;
  const rank = { x: margin, y: top, w: 230, h: upperH };
  const scoreX = rank.x + rank.w + GUTTER;
  const trackX = width - margin - 214;
  const right = trackX - GUTTER;
  const score = { x: scoreX, y: top, w: right - scoreX, h: upperH };
  const judges = { x: margin, y: lowerY, w: 292, h: bottom - lowerY };
  const graphsX = judges.x + judges.w + GUTTER;
  const graphs = { x: graphsX, y: lowerY, w: right - graphsX, h: bottom - lowerY };
  const track = { x: trackX, y: top, w: width - margin - trackX, h: bottom - top };
  return {
    ...assemble({ rank, score, judges, graphs, track }, { columns: 3, cellHead: SCORE_HEAD_H, labelSize: 9, pad: 14 }),
    portrait: false,
    margin,
    headerH: 38,
    trackColumns: 1,
  };
}

/** What stands inside each panel, which follows from the panels alone. */
function assemble(
  panels: Pick<ResultLayout, 'rank' | 'score' | 'judges' | 'graphs' | 'track'>,
  { columns, cellHead, labelSize, pad }: { columns: number; cellHead: number; labelSize: number; pad: number },
): Omit<ResultLayout, 'portrait' | 'margin' | 'headerH' | 'trackColumns'> {
  const { score, judges, graphs, track } = panels;
  const cellRows = Math.ceil(RESULT_CELLS / columns);
  const cellsW = score.w - pad * 2;
  const cellW = cellsW / columns;
  const cellH = (score.h - cellHead - 10) / cellRows;
  const cells = Array.from({ length: RESULT_CELLS }, (_, index) => ({
    x: score.x + pad + (index % columns) * cellW,
    y: score.y + cellHead + Math.floor(index / columns) * cellH,
    w: cellW,
    h: cellH,
  }));
  const titleH = 34;
  const rowPitch = (judges.h - titleH - 8) / 5;
  const barX = judges.x + pad + 84;
  const graphW = graphs.w - pad * 2;
  const graphH = (graphs.h - 14 - 27 - 22) / 2;
  return {
    ...panels,
    pad,
    labelSize,
    cells,
    rowsTop: judges.y + titleH + rowPitch / 2,
    rowPitch,
    barX,
    barW: judges.x + judges.w - pad - 54 - barX,
    gaugeGraph: { x: graphs.x + pad, y: graphs.y + 27, w: graphW, h: graphH },
    scoreGraph: { x: graphs.x + pad, y: graphs.y + 27 + graphH + 22, w: graphW, h: graphH },
    lamp: { x: track.x + pad, y: track.y + track.h - pad - 34, w: track.w - pad * 2, h: 34 },
  };
}
