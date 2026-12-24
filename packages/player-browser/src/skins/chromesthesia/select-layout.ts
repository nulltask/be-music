import { STAGE_MARGIN, type BeMusicRect, type BeMusicSelectLayout } from '@be-music/player-skin-sdk';

/** Where everything on the select screen sits, on the 16:9 stage and on a phone held upright. */

/** Where the lines of the info card sit: y is always the middle of a line's capitals. */
export interface CardLayout {
  readonly card: { readonly x: number; readonly y: number; readonly w: number };
  /** Space between the card's edge and what it holds. */
  readonly pad: number;
  readonly labelSize: number;
  readonly textSize: number;
  readonly genreY: number;
  readonly titleY: number;
  readonly artistY: number;
  readonly ruleY: number;
  readonly factsY: number;
  readonly factsH: number;
  readonly difficultyY: number;
  readonly fileY: number;
  /** The list position on a folder, whose lamps take the room of the facts. */
  readonly folderPositionY: number;
  readonly recordY: number;
  readonly buttonsY: number;
  readonly buttonsH: number;
  /** Widths of PLAY and PRACTICE; AUTO takes the rest. */
  readonly buttonW: readonly [play: number, practice: number];
  readonly bannerY: number;
  /** The lowest the card may reach. */
  readonly bottom: number;
}

/** Everything the select screen places. */
export interface SelectPlan {
  readonly portrait: boolean;
  readonly list: BeMusicSelectLayout;
  readonly listW: number;
  /** Height of a bar; the rest of a row is the gap under it. */
  readonly barH: number;
  readonly headerH: number;
  readonly card: CardLayout;
  readonly search: BeMusicRect;
  /** Where the search box's text starts, from its left edge. */
  readonly searchTextX: number;
  readonly options: BeMusicRect;
  readonly optionColumns: number;
}

/** Gap between two bars of the list. */
const BAR_GAP = 3;
/** Height of one row of play options, and the gap between two. */
export const OPTION_H = 29;
export const OPTION_GAP = 4;
/** What the options along the foot take from the list, on the 16:9 stage. */
const OPTIONS_INSET = 39;

const LIST_X = 320;
export const SELECT_LAYOUT: BeMusicSelectLayout = {
  listX: LIST_X,
  listTop: 92,
  listBottomInset: OPTIONS_INSET + 5,
  rowHeight: 29,
};
/** Taller rows for a thumb, two lines each. */
export const PORTRAIT_SELECT_LAYOUT: BeMusicSelectLayout = {
  listX: 12,
  listTop: 454,
  listBottomInset: 101,
  rowHeight: 37,
};

/** Bottom of the portrait stage's library line, and its height. */
export const PORTRAIT_FOOTER_H = 30;

export function resolveSelectPlan(width: number, height: number): SelectPlan {
  if (height > width) {
    const w = width - 24;
    return {
      portrait: true,
      list: PORTRAIT_SELECT_LAYOUT,
      listW: w,
      barH: PORTRAIT_SELECT_LAYOUT.rowHeight - BAR_GAP,
      headerH: 40,
      card: {
        card: { x: 12, y: 50, w },
        pad: 16,
        labelSize: 10,
        textSize: 11,
        genreY: 68,
        titleY: 93,
        artistY: 119,
        ruleY: 134,
        factsY: 142,
        factsH: 44,
        difficultyY: 204,
        fileY: 226,
        folderPositionY: 294,
        recordY: 240,
        buttonsY: 306,
        buttonsH: 38,
        buttonW: [178, 138],
        bannerY: 354,
        bottom: 406,
      },
      search: { x: 12, y: 413, w, h: 32 },
      searchTextX: 92,
      options: {
        x: 12,
        y: height - PORTRAIT_FOOTER_H - OPTION_H * 2 - OPTION_GAP,
        w,
        h: OPTION_H * 2 + OPTION_GAP,
      },
      optionColumns: 4,
    };
  }
  const right = width - STAGE_MARGIN;
  return {
    portrait: false,
    list: SELECT_LAYOUT,
    listW: right - LIST_X,
    barH: SELECT_LAYOUT.rowHeight - BAR_GAP,
    headerH: 38,
    card: {
      card: { x: STAGE_MARGIN, y: 53, w: 290 },
      pad: 14,
      labelSize: 9,
      textSize: 10,
      genreY: 69,
      titleY: 91,
      artistY: 113,
      ruleY: 126,
      factsY: 133,
      factsH: 40,
      difficultyY: 189,
      fileY: 209,
      folderPositionY: 281,
      recordY: 221,
      buttonsY: 291,
      buttonsH: 34,
      buttonW: [110, 88],
      bannerY: 337,
      bottom: height - OPTIONS_INSET - 6,
    },
    search: { x: LIST_X, y: 53, w: right - LIST_X, h: 30 },
    searchTextX: 88,
    options: { x: STAGE_MARGIN, y: height - OPTIONS_INSET, w: right - STAGE_MARGIN, h: OPTION_H },
    optionColumns: 0,
  };
}

/** Columns of a bar's facts, from its right edge leftward: their widths, so they line up down the list. */
export const FACT_COLUMNS = { bpm: 76, length: 30, notes: 84, rank: 24 } as const;

/** Where a banner goes in the card, and how tall the card is with it. */
export function resolveBanner(
  layout: CardLayout,
  image: { readonly width: number; readonly height: number } | undefined,
): { readonly box: BeMusicRect | undefined; readonly cardH: number } {
  const { card, pad, bannerY, bottom } = layout;
  const w = card.w - pad * 2;
  const room = bottom - pad - bannerY;
  if (image === undefined || !(image.width > 0 && image.height > 0) || room <= 0) {
    return { box: undefined, cardH: bannerY - card.y + (pad - 12) };
  }
  const h = Math.min(room, (w * image.height) / image.width);
  return { box: { x: card.x + pad, y: bannerY, w, h }, cardH: bannerY + h + pad - card.y };
}
