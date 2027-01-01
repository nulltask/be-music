// Pieces of the Synesthesia select screen's focused-chart card: the labels, chips and frames both stages share, and the
// portrait card's sections.

import { type Graphics, type Container } from 'pixi.js';
import {
  easeOutCubic,
  formatPlayVariantLabel,
  resolveChartRowFacts,
  resolveChartStats,
  resolveDifficultyName,
  stageProgress,
  type BeMusicFolderLamps,
  type LibraryChart,
} from '@be-music/player-skin-sdk';
import { addHitArea, type PixiSelectFrame, type SkinTextOptions, SkinGraphics } from '../pixi-kit/index.ts';
import { drawGlassSurface } from './glass.ts';
import { drawReticle } from './draw.ts';
import { canStartFocusedEntry, drawPlayButton, drawSecondaryButton } from './select-buttons.ts';
import { drawFolderLampPanel } from './select-folder.ts';
import { listScope } from './select-scope.ts';
import { SYN_AMBER, SYN_DIM, SYN_DISPLAY_FONT, SYN_MIST, SYN_TEXT_FONT, SYN_VOID, SYN_WHITE } from './style.ts';
import type { SynesthesiaText } from './copy.ts';

/** Adds a text node to the select layer. */
export type AddText = (text: string, x: number, y: number, options?: SkinTextOptions) => Container;
/** A card's rectangle in design px. */
type CardRect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

export function labelStyle(fill: number = SYN_DIM): SkinTextOptions {
  return { size: 9, fill, fontFamily: SYN_DISPLAY_FONT, letterSpacing: 2 };
}

/** How many bars the list shows, and its order when it is not the library's. */
export function shownText(copy: SynesthesiaText, frame: PixiSelectFrame, shown: number): string {
  const { sort } = frame.playOptions;
  const count = copy.shown(shown, frame.totalCharts);
  return sort === 'OFF' ? count : `${count} · ${copy.sorted[sort]}`;
}

/**
 * `JUDGE <rank>` (the chart's #RANK / #DEFEXRANK), starting at `left` and centred on `centerY`. Label and value share one
 * size, so their capitals line up top and bottom; colour and tracking tell them apart.
 */
export function drawJudgeRank(
  addText: (text: string, x: number, y: number, options?: SkinTextOptions) => Container,
  chartEntry: LibraryChart | undefined,
  left: number,
  centerY: number,
): void {
  const label = addText('JUDGE', left, centerY, { ...labelStyle(), anchorY: 0.5 });
  addText(chartEntry ? resolveChartStats(chartEntry).judgeRank : '-', left + label.width + 8, centerY, {
    size: 9,
    fill: SYN_WHITE,
    fontFamily: SYN_DISPLAY_FONT,
    anchorY: 0.5,
    dropShadow: { color: SYN_WHITE, distance: 0, blur: 6, alpha: 0.4 },
  });
}

export function drawDifficulty(
  graphics: Graphics,
  addText: (text: string, x: number, y: number, options?: SkinTextOptions) => Container,
  chart: LibraryChart | undefined,
  x: number,
  y: number,
): void {
  const label = addText('DIFFICULTY', x, y, { ...labelStyle(), anchorY: 0.5 });
  const badgeX = x + label.width + 10;
  graphics.rect(badgeX, y - 8, 108, 16).stroke({ color: SYN_AMBER, width: 1, alpha: 0.7 });
  addText(resolveDifficultyName(chart) ?? '-', badgeX + 54, y, {
    ...labelStyle(),
    fill: SYN_AMBER,
    anchorY: 0.5,
    maxWidth: 98,
    anchorX: 0.5,
  });
}

/** The README chip's size: a small outline on the info card's genre line. */
export const README_CHIP_W = 56;
const README_CHIP_H = 18;

/**
 * README at (`x`, `y`): a small outlined chip that opens the chart's README, drawn faint and without a hit area on a
 * chart that has none.
 */
export function drawReadmeChip(
  chrome: Graphics,
  addText: (text: string, x: number, y: number, options?: SkinTextOptions) => Container,
  frame: PixiSelectFrame,
  x: number,
  y: number,
): void {
  const enabled = frame.hasReadme === true;
  drawSecondaryButton(chrome, addText, 'README', x, y, README_CHIP_W, README_CHIP_H, 8, enabled, 2);
  if (enabled) addHitArea(x - 2, y - 4, README_CHIP_W + 4, README_CHIP_H + 8, 'pointer', frame.actions.toggleReadme);
}

export function framePanel(graphics: Graphics, x: number, y: number, w: number, h: number, rim: number): void {
  drawGlassSurface(graphics, x, y, w, h, 0.94);
  graphics.rect(x, y, w, h).stroke({ color: rim, width: 1, alpha: 0.28 });
  drawReticle(graphics, x - 1, y - 1, w + 2, h + 2, SYN_WHITE, 0.85, { arm: 10, width: 1.25 });
}

/** A label on the portrait stage: the select label, set at 10 design px. */
function portraitLabelStyle(fill: number = SYN_DIM): SkinTextOptions {
  return { ...labelStyle(fill), size: 10 };
}

/** Portrait header: title as light, a hairline, and the folder on the right. Returns how far the title's intro is. */
export function drawPortraitHeader(
  frame: PixiSelectFrame,
  addText: AddText,
  accent: number,
  categoryName: string,
): number {
  const { layer, designWidth } = frame;
  const header = new SkinGraphics();
  header.label = 'synesthesia-select/header';
  layer.addChild(header);
  header.rect(0, 0, designWidth, 40).fill({ color: SYN_VOID, alpha: 0.5 });
  header.rect(0, 40, designWidth, 1).fill({ color: accent, alpha: 0.5 });
  const intro = easeOutCubic(stageProgress(frame.nowMs - frame.sceneStartedAt, 0, 900));
  addText('MUSIC SELECT', 16, 14, {
    size: 12,
    fill: SYN_WHITE,
    fontFamily: SYN_DISPLAY_FONT,
    letterSpacing: 4 + 8 * (1 - intro) + 2,
    alpha: intro,
    dropShadow: { color: accent, distance: 0, blur: 8, alpha: 0.9 },
  });
  addText(categoryName, designWidth - 16, 15, {
    size: 11,
    weight: '500',
    fill: SYN_MIST,
    fontFamily: SYN_TEXT_FONT,
    anchorX: 1,
    maxWidth: 200,
  });
  return intro;
}

/** The portrait card's genre, README chip, title and artist (or why the chart cannot be played), sliding in. */
export function drawPortraitCardTitle(
  chrome: Graphics,
  addText: AddText,
  frame: PixiSelectFrame,
  card: CardRect,
  slide: number,
  accent: number,
  title: string,
  chartArtist: string,
  obstacle: string | undefined,
): void {
  const chartEntry = frame.focusedChart;
  const left = card.x + 16;
  const innerW = card.w - 32;
  const genre = chartEntry?.genre?.trim() || (chartEntry ? '----' : undefined);
  if (genre) {
    addText(genre.toUpperCase(), left + slide * 16, card.y + 14, {
      size: 10,
      weight: '500',
      fill: accent,
      fontFamily: SYN_TEXT_FONT,
      letterSpacing: 2,
      // Clear of the README chip at the row's end.
      maxWidth: chartEntry ? innerW - README_CHIP_W - 8 : innerW,
      alpha: 1 - slide,
    });
  }
  // README at the card's top right, on the genre line; the title starts under it.
  if (chartEntry) drawReadmeChip(chrome, addText, frame, left + innerW - README_CHIP_W, card.y + 10);
  addText(title, left + slide * 24, card.y + 30, {
    size: 18,
    weight: '500',
    fill: SYN_WHITE,
    fontFamily: SYN_TEXT_FONT,
    maxWidth: innerW,
    alpha: 1 - slide,
    dropShadow: { color: accent, distance: 0, blur: 10, alpha: 0.8 },
  });
  if (chartArtist) {
    addText(chartArtist, left + slide * 40, card.y + 56, {
      size: 11,
      weight: obstacle === undefined ? '300' : '500',
      fill: obstacle === undefined ? SYN_MIST : 0xff9b9b,
      fontFamily: SYN_TEXT_FONT,
      maxWidth: innerW,
      alpha: 1 - slide,
    });
  }
  chrome.rect(left, card.y + 78, innerW, 1).fill({ color: accent, alpha: 0.35 });
}

/**
 * The portrait card's facts: the mode / tempo / level chips with the difficulty and judge rank under them (or a folder's
 * lamp panel), then the file name and the list position.
 */
export function drawPortraitCardFacts(
  chrome: Graphics,
  addText: AddText,
  chartEntry: LibraryChart | undefined,
  lamps: BeMusicFolderLamps | undefined,
  card: CardRect,
  accent: number,
  playLevel: string,
  position: string,
): void {
  const left = card.x + 16;
  const innerW = card.w - 32;
  const chipGap = 8;
  const chipW = (innerW - 2 * chipGap) / 3;
  const stats: ReadonlyArray<readonly [label: string, value: string, fill: number]> = [
    ['MODE', chartEntry ? formatPlayVariantLabel(chartEntry) : '- KEYS', SYN_WHITE],
    [
      'BPM',
      chartEntry?.catalogStats !== undefined
        ? resolveChartRowFacts(chartEntry).bpm
        : chartEntry?.bpm !== undefined
          ? String(Math.round(chartEntry.bpm))
          : '-',
      SYN_WHITE,
    ],
    ['LEVEL', playLevel, SYN_AMBER],
  ];
  if (lamps) {
    drawFolderLampPanel(chrome, addText, lamps, { x: left, y: card.y + 88, w: innerW, accent, size: 10 });
  }
  (lamps ? [] : stats).forEach(([name, value, fill], index) => {
    const x = left + index * (chipW + chipGap);
    const y = card.y + 90;
    chrome.rect(x, y, chipW, 46).fill({ color: SYN_VOID, alpha: 0.5 });
    chrome.rect(x, y, chipW, 46).stroke({ color: accent, width: 1, alpha: 0.25 });
    drawReticle(chrome, x, y, chipW, 46, SYN_MIST, 0.6, { arm: 5, width: 1 });
    addText(name, x + 10, y + 8, portraitLabelStyle());
    addText(value, x + 10, y + 23, {
      size: 14,
      fill,
      fontFamily: SYN_DISPLAY_FONT,
      maxWidth: chipW - 18,
      dropShadow: { color: fill, distance: 0, blur: 6, alpha: 0.6 },
    });
  });

  // The judge rank (#RANK / #DEFEXRANK) under the stat chips.
  if (!lamps) {
    drawDifficulty(chrome, addText, chartEntry, left, card.y + 154);
    drawJudgeRank(addText, chartEntry, left + 238, card.y + 154);
  }

  // The file name and the list position share the row under the judge rank.
  const fileRowY = card.y + (lamps ? 235 : 180);
  addText(position, left + innerW, fileRowY, { ...portraitLabelStyle(SYN_MIST), anchorX: 1, anchorY: 0.5 });
  if (chartEntry?.fileLabel) {
    addText(chartEntry.fileLabel, left, fileRowY, {
      size: 10,
      weight: '300',
      fill: SYN_DIM,
      fontFamily: SYN_TEXT_FONT,
      anchorY: 0.5,
      // Clear of the list position at the row's end.
      maxWidth: innerW - 64,
    });
  }
}

/** PLAY (primary glowing pill) / PRACTICE / AUTO PLAY (secondary outlines), thumb-sized, with their hit areas. */
export function drawPortraitButtons(
  chrome: Graphics,
  addText: AddText,
  frame: PixiSelectFrame,
  card: CardRect,
  accent: number,
): void {
  const chartEntry = frame.focusedChart;
  const left = card.x + 16;
  const innerW = card.w - 32;
  const buttonY = card.y + 256;
  const playW = Math.round(innerW * 0.42);
  const canStart = canStartFocusedEntry({ chart: chartEntry, course: frame.focusedCourse });
  drawPlayButton(chrome, addText, left - 4, buttonY - 4, playW + 8, 44, accent, canStart);
  const practice = chartEntry !== undefined ? frame.actions.practice : undefined;
  const practiceX = left + playW + 12;
  const practiceW = Math.round(innerW * 0.32);
  drawSecondaryButton(
    chrome,
    addText,
    'PRACTICE',
    practiceX,
    buttonY + 2,
    practiceW,
    32,
    10,
    practice !== undefined,
    2,
  );
  if (practice) addHitArea(practiceX, buttonY - 2, practiceW, 40, 'pointer', practice);
  const autoX = practiceX + practiceW + 8;
  const autoW = left + innerW - autoX;
  drawSecondaryButton(chrome, addText, 'AUTO', autoX, buttonY + 2, autoW, 32, 10, canStart);
  if (canStart) addHitArea(left - 4, buttonY - 4, playW + 8, 44, 'pointer', frame.actions.play);
  if (canStart) addHitArea(autoX - 2, buttonY - 2, autoW + 4, 40, 'pointer', frame.actions.autoPlay);
}

/** The portrait search bar under the card; the host lays its text field over the strip. */
export function drawPortraitSearch(
  chrome: Graphics,
  addText: AddText,
  frame: PixiSelectFrame,
  copy: SynesthesiaText,
  card: CardRect,
  accent: number,
): void {
  const left = card.x + 16;
  const innerW = card.w - 32;
  const searchY = card.y + card.h + 10;
  framePanel(chrome, card.x, searchY, card.w, 32, accent);
  addText('SEARCH', left, searchY + 16, { ...portraitLabelStyle(accent), anchorY: 0.5 });
  // While the player types in the host's field laid over the box, the field shows the text.
  if (!frame.searchEditing) {
    addText(frame.searchQuery || copy.searchPlaceholder, left + 84, searchY + 16, {
      size: 11,
      anchorY: 0.5,
      weight: '300',
      fill: frame.searchQuery ? SYN_WHITE : SYN_DIM,
      fontFamily: SYN_TEXT_FONT,
      maxWidth: innerW - 84,
    });
  }
  // The label and the text strip both start typing; the strip comes last, so the host lays its field over the text.
  addHitArea(card.x, searchY, left + 80 - card.x, 32, 'text', frame.actions.activateSearch);
  addHitArea(left + 80, searchY, card.x + card.w - (left + 80), 32, 'text', frame.actions.activateSearch);
}

/** The portrait library line at the foot: how many bars show and the list's scope. */
export function drawPortraitFooter(
  frame: PixiSelectFrame,
  addText: AddText,
  copy: SynesthesiaText,
  accent: number,
): void {
  const { layer, designWidth, designHeight, entries } = frame;
  const footY = designHeight - 17;
  const footer = new SkinGraphics();
  footer.label = 'synesthesia-select/footer';
  layer.addChild(footer);
  footer.rect(0, designHeight - 32, designWidth, 1).fill({ color: accent, alpha: 0.3 });
  addText(shownText(copy, frame, entries.length), 16, footY, {
    size: 11,
    fill: SYN_MIST,
    fontFamily: SYN_DISPLAY_FONT,
    anchorY: 0.5,
  });
  addText(copy.scope[listScope(frame.searchQuery, frame.folderLabel, entries)], designWidth - 16, footY, {
    ...portraitLabelStyle(),
    anchorX: 1,
    anchorY: 0.5,
  });
}
