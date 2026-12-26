/**
 * The beatoraja select view's song list (`BeatorajaSelectView`): the bars the skin's `songlist` lays out
 * ({@link BeatorajaSongListBars}), or, for a skin without one, a plain grid of titles on the right half of the canvas,
 * which beatoraja does not have, so that such a skin can still be used. Either is drawn into the view's list layer
 * inside the skin's container.
 *
 * The rows read the view's state and call back into it through {@link BeatorajaSelectRowsContext}; the select view
 * passes it.
 */

import { parseBeatorajaSongList } from '@be-music/skin-beatoraja';
import type { LibraryEntry, LibraryFolder } from '@be-music/player-scene-model';
import { type Container, Sprite, Text, Texture } from 'pixi.js';
import type { BeatorajaFontCache } from '../../../skin/beatoraja/fonts.ts';
import type { BeatorajaRenderContext } from '../../../skin/beatoraja/render.ts';
import type { BeatorajaSceneKit } from '../../../skin/beatoraja/scene-kit.ts';
import type { BeatorajaPlaySkinView } from '../skin-view.ts';
import { beatorajaBarTitle } from './bar-facts.ts';
import type { BeatorajaBarPointer } from './bar-pointer.ts';
import { BeatorajaSongListBars, type BeatorajaSongListBarsContext } from './bars.ts';
import type { FolderStatus } from './folder-status.ts';
import { resolveListPosition, wrapListIndex } from './list-position.ts';

/** The rows of the grid; odd, so the cursor is in the middle. */
const GRID_ROW_COUNT = 13;
const GRID_CENTRE = (GRID_ROW_COUNT - 1) / 2;

/** What the song list reads and calls on the select view: its fields and methods of these names. */
export interface BeatorajaSelectRowsContext {
  /** The skin's view: the rows are laid out on its canvas. */
  readonly view: Pick<BeatorajaPlaySkinView, 'width' | 'height'>;
  /** The skin and its textures. */
  readonly options: Pick<BeatorajaSceneKit, 'skin' | 'textures'>;
  /** The layer the rows are drawn into, inside the skin's container at its `songlist` anchor. */
  readonly listLayer: Container;
  readonly entries: ReadonlyArray<LibraryEntry>;
  readonly currentIndex: number;
  /** The animated cursor the rows follow. */
  readonly scrollPosition: number;
  /** The player's LN mode: 0 LN, 1 CN, 2 HCN. */
  readonly lnMode: 0 | 1 | 2;
  readonly barRecordOf: BeatorajaSongListBarsContext['recordOf'];
  readonly rivalLampOf: BeatorajaSongListBarsContext['rivalLampOf'];
  /** The counts of a folder on the list, once they are made. */
  listedFolderStatusOf(folder: LibraryFolder): FolderStatus | undefined;
  handleRowPointerTap(rowOffset: number, pointer: BeatorajaBarPointer): void;
}

/** The song list. See the module comment. */
export class BeatorajaSelectRows {
  private readonly ctx: BeatorajaSelectRowsContext;
  private bars: BeatorajaSongListBars | undefined;
  /** The row of the bar under the cursor. */
  public centreRowIndex: number = GRID_CENTRE;
  /** The grid's titles and click areas; none with a `songlist`. */
  public readonly rowLabels: Text[] = [];
  public readonly rowHitAreas: Sprite[] = [];

  public constructor(ctx: BeatorajaSelectRowsContext) {
    this.ctx = ctx;
  }

  /** Builds the rows for the skin in the context; `skinOps` are its options' ops. */
  public build(fonts: BeatorajaFontCache | undefined, skinOps: ReadonlySet<number>): void {
    this.destroy();
    const { ctx } = this;
    const layout = parseBeatorajaSongList(ctx.options.skin, skinOps);
    if (layout === undefined) {
      this.centreRowIndex = GRID_CENTRE;
      this.buildGrid(fonts);
      return;
    }
    this.centreRowIndex = layout.center;
    this.bars = new BeatorajaSongListBars(
      layout,
      {
        get height() {
          return ctx.view.height;
        },
        kit: ctx.options,
        fonts,
        get entries() {
          return ctx.entries;
        },
        get lnMode() {
          return ctx.lnMode;
        },
        recordOf: (entry) => ctx.barRecordOf(entry),
        rivalLampOf: (chart) => ctx.rivalLampOf(chart),
        listedFolderStatusOf: (folder) => ctx.listedFolderStatusOf(folder),
        get wallClockMs() {
          return Date.now();
        },
        onBarPointerTap: (slot, pointer) => ctx.handleRowPointerTap(slot, pointer),
      },
      ctx.listLayer,
    );
  }

  public destroy(): void {
    this.bars?.destroy();
    this.bars = undefined;
    for (const node of [...this.rowLabels, ...this.rowHitAreas]) node.destroy();
    this.rowLabels.length = 0;
    this.rowHitAreas.length = 0;
  }

  /** Draws the bars around the glide; `context` is what the skin's view drew this frame with. */
  public draw(context: BeatorajaRenderContext): void {
    if (this.bars !== undefined) {
      this.bars.draw(context, resolveListPosition(this.ctx.scrollPosition, this.ctx.currentIndex));
    } else {
      this.drawGrid();
    }
  }

  private buildGrid(fonts: BeatorajaFontCache | undefined): void {
    const family = fonts?.values()[0]?.family;
    const fontFamily = family !== undefined ? `'${family}', sans-serif` : 'sans-serif';
    const fontSize = Math.max(12, Math.floor(this.gridRowHeight() * 0.45));
    for (let row = 0; row < GRID_ROW_COUNT; row += 1) {
      const hit = new Sprite({ texture: Texture.WHITE, alpha: 0, visible: false });
      hit.eventMode = 'static';
      hit.cursor = 'pointer';
      hit.on('pointertap', (event) => this.ctx.handleRowPointerTap(row, event));
      const label = new Text({ text: '', style: { fontFamily, fontSize, fill: 0xffffff, fontWeight: '600' } });
      label.anchor.set(0, 0.5);
      label.visible = false;
      this.rowHitAreas.push(this.ctx.listLayer.addChild(hit));
      this.rowLabels.push(this.ctx.listLayer.addChild(label));
    }
  }

  private gridRowHeight(): number {
    return 56 * (this.ctx.view.height / 720);
  }

  private drawGrid(): void {
    const { entries, scrollPosition, currentIndex, view } = this.ctx;
    const position = resolveListPosition(scrollPosition, currentIndex);
    const height = this.gridRowHeight();
    const width = view.width * 0.4;
    const x = view.width * 0.74 - width / 2;
    const pad = Math.max(8, Math.floor(height * 0.2));
    this.rowLabels.forEach((label, row) => {
      const hit = this.rowHitAreas[row]!;
      const isShown = entries.length > 0;
      label.visible = isShown;
      hit.visible = isShown;
      if (!isShown) return;
      const entry = entries[wrapListIndex(position.base + row - GRID_CENTRE, entries.length)]!;
      const isFocused = row === GRID_CENTRE;
      const middle = view.height * 0.42 + (row - GRID_CENTRE + position.direction * position.shift) * height;
      hit.position.set(x, middle - height / 2);
      hit.setSize(width, height);
      label.text = beatorajaBarTitle(entry);
      label.position.set(x + pad, middle);
      label.tint = isFocused ? 0xffe066 : 0xffffff;
      label.alpha = (entry.kind === 'folder' && entry.folder.disabled ? 0.45 : 1) * (isFocused ? 1 : 0.75);
    });
  }
}
