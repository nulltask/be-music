/**
 * The PMS characters of a play skin written for beatoraja (`#DST_PM_CHARA_1P` / `_2P`, `#DST_PM_CHARA_ANIMATION`,
 * `#SRC_PM_CHARA_IMAGE`): the skin names a character file (`.chp`) among its own files, and beatoraja's character
 * renderer draws it.
 */

import { compilePomyuChara, POMYU_CHARA_TYPE, type BeatorajaPmCharaElement } from '@be-music/skin-beatoraja';
import type { LR2CharacterElement, LR2DestinationRect, LR2Skin } from '@be-music/skin-lr2';
import type { Texture } from 'pixi.js';
import { drawLabel } from '../../stage/draw-label.ts';
import {
  destroyBeatorajaPomyuChara,
  findPomyuCharaFile,
  readPomyuChara,
  type BeatorajaPomyuChara,
} from '../../skin/beatoraja/pomyu-chara.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import type { LR2DrawSlice } from '../../skin/lr2/draw-slice.ts';
import {
  createPmCharaDrawing,
  destroyPmCharaDrawing,
  updatePmCharaDrawing,
  type PmCharaDrawing,
} from '../beatoraja/skin-view/pm-chara.ts';
import { resolveLR2ChartProps } from './dialect-charts.ts';

/** The first `pmchara` type of a single motion; the stills begin right after the play type. */
const FIRST_MOTION_TYPE = 6;
/** The play timers (900-907) by the side whose character they move: how many of the eight are 1P's. */
const MOTIONS_1P = 5;

/** What a character element shows, as a beatoraja skin's `pmchara` says it. */
export function resolveLR2CharacterType(
  element: Pick<LR2CharacterElement, 'kind' | 'type' | 'side' | 'color'>,
): Pick<BeatorajaPmCharaElement, 'type' | 'side' | 'color'> {
  const side = element.side === '2P' ? 2 : 1;
  switch (element.kind) {
    case 'play':
      return { type: POMYU_CHARA_TYPE.PLAY, side, color: element.color };
    case 'still':
      return { type: element.type + 1, side, color: element.color };
    case 'motion':
      return { type: element.type + FIRST_MOTION_TYPE, side, color: element.color };
  }
}

/**
 * The lengths of the eight play motions (timers 900-907) of a screen's play characters: a 1P character gives those of
 * its side, a 2P one the rest, and a later character's win.
 */
export function mergePomyuMotionDurations(
  characters: readonly { readonly side: '1P' | '2P'; readonly durationsMs: readonly (number | undefined)[] }[],
): number[] {
  const merged = Array.from({ length: 8 }, () => 1);
  for (const { side, durationsMs } of characters) {
    durationsMs.forEach((ms, index) => {
      if (ms !== undefined && ms >= 1 && index < MOTIONS_1P === (side === '1P')) merged[index] = ms;
    });
  }
  return merged;
}

/** See the module comment. */
export class LR2DialectCharacters {
  private readonly elements: readonly LR2CharacterElement[];
  /** By the path a skin names. */
  private readonly loaded = new Map<string, BeatorajaPomyuChara>();
  private readonly drawings = new Map<LR2CharacterElement, PmCharaDrawing>();

  public constructor(elements: readonly LR2CharacterElement[]) {
    this.elements = elements;
  }

  /** Reads the characters from the skin's files. A missing one draws nothing. */
  public async load(skin: Pick<LR2Skin, 'files'>, isGone: () => boolean): Promise<void> {
    await Promise.all(
      [...new Set(this.elements.map((element) => element.path))].map(async (path) => {
        const chpPath = findPomyuCharaFile(skin.files.keys(), path);
        const chara = chpPath === undefined ? undefined : await readPomyuChara(skin.files, chpPath);
        if (chara === undefined) return;
        if (isGone()) destroyBeatorajaPomyuChara(chara);
        else this.loaded.set(path, chara);
      }),
    );
  }

  /** The characters' images, to upload ahead of the first frame. */
  public textures(): Texture[] {
    return [...this.loaded.values()].flatMap((chara) => [...chara.textures.values()]);
  }

  /** How long each play motion runs, or `undefined` for a screen without a play character. */
  public motionDurationsMs(): number[] | undefined {
    const characters = this.elements.flatMap((element) => {
      const chara = element.kind === 'play' ? this.loaded.get(element.path) : undefined;
      const motions =
        chara && compilePomyuChara(chara.file, { color: element.color, available: new Set(chara.textures.keys()) });
      return motions === undefined ? [] : [{ side: element.side, durationsMs: motions.motionDurationsMs }];
    });
    return characters.length === 0 ? undefined : mergePomyuMotionDurations(characters);
  }

  /** Draws a character inside `dst`, on the play's `context`. */
  public draw(
    slice: LR2DrawSlice,
    element: LR2CharacterElement,
    dst: LR2DestinationRect,
    context: Pick<BeatorajaRenderContext, 'nowMs' | 'getTimerStart' | 'activeOps'>,
  ): void {
    const source = this.loaded.get(element.path);
    if (source === undefined) return;
    let drawing = this.drawings.get(element);
    if (drawing === undefined) {
      drawing = createPmCharaDrawing(source, resolveLR2CharacterType(element));
      drawing.layers.label = drawLabel(element, 'character', element.kind);
      this.drawings.set(element, drawing);
    }
    updatePmCharaDrawing(drawing, element.destination.timer, resolveLR2ChartProps(dst), context);
    slice.addNode(drawing.layers);
  }

  public destroy(): void {
    for (const drawing of this.drawings.values()) destroyPmCharaDrawing(drawing);
    this.drawings.clear();
    for (const chara of this.loaded.values()) destroyBeatorajaPomyuChara(chara);
    this.loaded.clear();
  }
}
