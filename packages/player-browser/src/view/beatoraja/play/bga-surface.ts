import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { BGAOverflow } from '@be-music/chart-model';
import type { BeatorajaDestinationGroup } from '@be-music/skin-beatoraja';
import {
  BMS_BGA_CANVAS_SIZE,
  resolveBGAImageRect,
  resolveOverflowBGAImageRect,
  type BGARect,
} from '../../../chart/bga-timeline.ts';
import type { BGAFeed } from '../../../media/bga-camera.ts';
import { fitBGACameraRect } from '../../../media/bga-camera-fit.ts';
import {
  applyBeatorajaStretchRect,
  BEATORAJA_STRETCH,
  destinationToSpriteProps,
  type BeatorajaRenderContext,
} from '../../../skin/beatoraja/render.ts';
import { BeatorajaClipMask, hasBeatorajaClip } from '../skin-view/clip.ts';

/**
 * The sprites of a stack an image can go to: the chart's `#VIDEOFILE` at the bottom, the base (or the POOR image in its
 * place), the overlays over it.
 */
export type BGAImageSlot = 'videoFile' | 'sprite' | 'layer' | 'layer2' | 'poor';

/** One image of a frame, resolved to its texture. */
export interface BGASurfaceImage {
  readonly slot: BGAImageSlot;
  readonly texture: Texture | undefined;
  readonly alpha: number;
  readonly tint?: number;
  /** A chart's BGAMODE (nanasigroove), which places the image itself. */
  readonly bgaMode?: 0 | 1 | 2;
  /** The authored origin of a `#BGA` sub-region on the 256x256 canvas. */
  readonly origin?: { x: number; y: number };
  readonly video: boolean;
}

/** What one frame shows in every BGA destination of the skin. */
export interface BGASurfacePicture {
  /** One list of images per stack, earlier stacks behind. */
  readonly stacks: readonly (readonly BGASurfaceImage[])[];
  readonly keyBound?: BGASurfaceImage;
  /** Whether a stack places its images by a chart's BGAMODE, clipped to the destination. */
  readonly clipped: boolean;
}

/** One stack's sprites, from the back: a black canvas behind the lowest image, then a sprite for each slot. */
interface BGASpritePair extends Record<BGAImageSlot, Sprite> {
  readonly canvas: Sprite;
}

type BGADestinationProps = ReturnType<typeof destinationToSpriteProps>;

/** The stretch types whose picture beatoraja crops to the destination. */
const TRIMMED_STRETCHES: ReadonlySet<number> = new Set([
  BEATORAJA_STRETCH.FIT_OUTER_TRIMMED,
  BEATORAJA_STRETCH.FIT_WIDTH_TRIMMED,
  BEATORAJA_STRETCH.FIT_HEIGHT_TRIMMED,
  BEATORAJA_STRETCH.NO_RESIZE_TRIMMED,
]);

/**
 * The rect the picture of a BGA image takes in the destination `rect` under the destination's `stretch`
 * (`BGAProcessor.drawBGAFixRatio`). beatoraja paints a still image that fits the 256x256 BMS canvas onto that canvas
 * when it loads (`BGImageProcessor`), so such an image counts as 256x256, and any other image and a video as its size.
 */
export function resolveBGAStretchRect(
  imageWidth: number,
  imageHeight: number,
  rect: BGARect,
  stretch: number,
  ownSize: boolean,
): BGARect {
  const onCanvas = !ownSize && Math.max(imageWidth, imageHeight) <= BMS_BGA_CANVAS_SIZE;
  const source = onCanvas
    ? { width: BMS_BGA_CANVAS_SIZE, height: BMS_BGA_CANVAS_SIZE }
    : { width: imageWidth, height: imageHeight };
  const stretched = applyBeatorajaStretchRect({ x: rect.x, y: rect.y, width: rect.w, height: rect.h }, source, stretch);
  return { x: stretched.x, y: stretched.y, w: stretched.width, h: stretched.height };
}

/**
 * How a BGA fills a destination without a `stretch` (`SkinBGA`), by the player's BGA size: EXTEND fits the picture into
 * it whole, as beatoraja's default "keep aspect ratio" does, and NORMAL does not enlarge it, as its "off". beatoraja's
 * "full", which ignores the aspect ratio, has no BGA size of its own.
 */
export function resolveBGASizeStretch(size: 'NORMAL' | 'EXTEND' | undefined): number {
  return size === 'NORMAL' ? BEATORAJA_STRETCH.NO_EXPANDING : BEATORAJA_STRETCH.FIT_INNER;
}

/** The BGA in one `bga` destination of the skin. A skin may place several, each drawn where and while it says. */
export class BeatorajaBGASurface {
  readonly container: Container = new Container();
  private background: Sprite | undefined;
  private clip?: Graphics;
  /** The destination's own clip, over whatever its picture is cut to. */
  private readonly destinationClip: BeatorajaClipMask | undefined;
  private readonly keyBoundSprite = new Sprite({ visible: false, label: 'bga/key-bound' });
  /** The camera's picture, made the first time a camera shows. */
  private cameraSprite: Sprite | undefined;
  /**
   * One sprite set per stack drawn (one, or a NONSTOP chart's stages at a seam), earlier stacks behind. Each set is a
   * black fill behind the base image, which shows around one smaller than the BGA canvas and through a transparent one,
   * the base image (or the POOR image in its place) and the layer images over it. The first set is mounted at
   * construction.
   */
  private readonly pairs: BGASpritePair[] = [];
  private readonly group: BeatorajaDestinationGroup | undefined;
  private readonly canvasHeight: number;
  private readonly overflow: BGAOverflow | undefined;
  private readonly stretch: number;

  /** `defaultStretch` is for a destination without a `stretch`; an overflowing BGA always takes the whole of one. */
  constructor(
    group: BeatorajaDestinationGroup | undefined,
    canvasHeight: number,
    overflow: BGAOverflow | undefined,
    defaultStretch: number,
  ) {
    this.group = group;
    this.canvasHeight = canvasHeight;
    this.overflow = overflow;
    this.stretch =
      group?.hasStretch === true ? group.stretch : overflow === undefined ? defaultStretch : BEATORAJA_STRETCH.STRETCH;
    // Mounted with no texture: `draw` puts the active BGA texture in per frame, so a chart with no BGA stays clean.
    this.pairAt(0);
    if (group !== undefined && hasBeatorajaClip(group)) this.destinationClip = new BeatorajaClipMask(this.container);
  }

  /** Draws `picture`, or the camera in its place, where the destination stands this frame. */
  draw(context: BeatorajaRenderContext, picture: BGASurfacePicture | BGAFeed): void {
    this.hide();
    if (this.group === undefined) return;
    const props = destinationToSpriteProps(this.group, context, this.canvasHeight);
    this.destinationClip?.set(props.clip);
    if ('stacks' in picture) this.drawPicture(props, picture);
    else this.drawCamera(props, picture);
  }

  dispose(): void {
    // The camera's texture belongs to its feed, which the scene disposes.
    if (this.cameraSprite !== undefined) this.cameraSprite.texture = Texture.EMPTY;
    if (!this.keyBoundSprite.destroyed) this.keyBoundSprite.destroy();
    if (!this.container.destroyed) this.container.destroy({ children: true });
  }

  private hide(): void {
    this.keyBoundSprite.visible = false;
    if (this.background) this.background.visible = false;
    for (const pair of this.pairs) {
      for (const sprite of [pair.canvas, pair.videoFile, pair.sprite, pair.layer, pair.layer2, pair.poor]) {
        sprite.visible = false;
      }
    }
    if (this.cameraSprite !== undefined) this.cameraSprite.visible = false;
  }

  private drawPicture(props: BGADestinationProps, picture: BGASurfacePicture): void {
    const { stretch } = this;
    if (picture.clipped || TRIMMED_STRETCHES.has(stretch)) this.placeClip(props);
    if (props.visible && !this.coversItself(picture, stretch)) this.drawBackground(props);
    picture.stacks.forEach((images, index) => {
      const pair = this.pairAt(index);
      const lowest = lowestImage(images);
      for (const image of images) {
        this.drawImage(pair[image.slot], image === lowest ? pair.canvas : undefined, image, props, stretch);
      }
    });
    if (picture.keyBound !== undefined) {
      if (this.keyBoundSprite.parent !== this.container) this.container.addChild(this.keyBoundSprite);
      else this.container.setChildIndex(this.keyBoundSprite, this.container.children.length - 1);
      this.drawImage(this.keyBoundSprite, undefined, picture.keyBound, props, stretch);
    }
    if (this.clip) this.clip.includeInBuild = false;
  }

  /**
   * Whether the picture stands without black over the whole destination: beatoraja fills that only while no base image
   * shows, and leaves the bands beside a fitted one to the skin (`BGAProcessor.drawBGA`). A NONSTOP seam fades from
   * black, and a chart's BGAMODE leaves black around its image. The image keeps black behind itself (`drawImage`).
   */
  private coversItself(picture: BGASurfacePicture, stretch: number): boolean {
    if (stretch === BEATORAJA_STRETCH.STRETCH || picture.clipped || picture.stacks.length !== 1) return false;
    const base = lowestImage(picture.stacks[0]!);
    return base?.texture !== undefined && base.texture !== Texture.EMPTY && base.alpha >= 1;
  }

  private placeClip(props: BGADestinationProps): void {
    if (this.clip === undefined) {
      this.clip = new Graphics({ label: 'bga/clip' });
      this.container.addChild(this.clip);
    }
    this.clip.clear().rect(0, 0, props.width, props.height).fill(0xffffff);
    this.clip.position.set(props.x, props.y);
    this.clip.angle = props.angle;
  }

  private drawBackground(props: BGADestinationProps): void {
    if (this.background === undefined) {
      this.background = new Sprite({ texture: Texture.WHITE, tint: 0x000000, visible: false, label: 'bga/background' });
      this.container.addChildAt(this.background, 0);
    }
    Object.assign(this.background, {
      visible: true,
      x: props.x,
      y: props.y,
      width: props.width,
      height: props.height,
      alpha: props.alpha,
      angle: props.angle,
      blendMode: props.blendMode,
    });
  }

  /** Draws the camera on a black canvas in the destination, fitted whole. */
  private drawCamera(props: BGADestinationProps, camera: BGAFeed): void {
    if (!props.visible) return;
    this.drawBackground(props);
    const texture = camera.texture();
    if (texture === undefined) return;
    if (this.cameraSprite === undefined) {
      this.cameraSprite = new Sprite({ visible: false, label: 'bga/camera' });
      this.container.addChild(this.cameraSprite);
    }
    const placed = fitBGACameraRect(texture.width, texture.height, {
      x: props.x,
      y: props.y,
      w: props.width,
      h: props.height,
    });
    if (this.cameraSprite.texture !== texture) this.cameraSprite.texture = texture;
    Object.assign(this.cameraSprite, {
      visible: true,
      x: placed.x,
      y: placed.y,
      width: placed.w,
      height: placed.h,
      tint: props.tint,
      alpha: props.alpha,
      angle: props.angle,
      blendMode: props.blendMode,
    });
  }

  /** The sprite set of the stack at `index`, mounted on first use. */
  private pairAt(index: number): BGASpritePair {
    while (this.pairs.length <= index) {
      const pair: BGASpritePair = {
        canvas: new Sprite({ texture: Texture.WHITE, tint: 0x000000, visible: false, label: 'bga/canvas' }),
        videoFile: new Sprite({ visible: false, label: 'bga/video-file' }),
        sprite: new Sprite({ visible: false, label: 'bga/base' }),
        layer: new Sprite({ visible: false, label: 'bga/layer' }),
        layer2: new Sprite({ visible: false, label: 'bga/layer2' }),
        poor: new Sprite({ visible: false, label: 'bga/poor' }),
      };
      this.pairs.push(pair);
      this.container.addChild(pair.canvas, pair.videoFile, pair.sprite, pair.layer, pair.layer2, pair.poor);
    }
    return this.pairs[index]!;
  }

  /**
   * Draws `image` on `sprite` into the destination `props`, at the image's alpha (a NONSTOP stage's crossfade) on top
   * of its own. `canvas`, given for the lowest image, fills the image's rect black behind it, so that an image smaller than
   * the rect has black around it and the transparent parts of one (an alpha channel, an EXBMP colour key) show black and
   * not the skin. A destination that is itself see-through or blends gets no black behind an image that fills its rect,
   * since the black would change how the image looks there. The layer track's canvas stays transparent.
   */
  private drawImage(
    sprite: Sprite,
    canvas: Sprite | undefined,
    image: BGASurfaceImage,
    props: BGADestinationProps,
    stretch: number,
  ): void {
    const { texture, bgaMode, alpha } = image;
    // No decoded texture (or Pixi's source-less EMPTY singleton) must not enter the renderer's batch. Other beatoraja
    // skin paths already skip EMPTY because WebGPU can crash while creating the bind group for that source; BGA cues
    // can hit the same path when a chart references a missing/corrupt BMP slot mid-play.
    if (!props.visible || texture === undefined || texture === Texture.EMPTY) return;
    if (sprite.texture !== texture) sprite.texture = texture;
    // The destination stands for the 256x256 BMS canvas: a still image that fits it is centered horizontally and
    // top-aligned at its pixel size on a black canvas (beatoraja's `BGImageProcessor`), anything larger and videos
    // fill the rect.
    const frame = { x: props.x, y: props.y, w: props.width, h: props.height };
    const { width, height } = texture.frame;
    const ownSize = image.video && image.origin === undefined;
    const rect = bgaMode === undefined ? resolveBGAStretchRect(width, height, frame, stretch, ownSize) : frame;
    const placed =
      bgaMode !== undefined
        ? resolveBGAImageRect(width, height, rect, undefined, bgaMode)
        : ownSize
          ? rect
          : ((this.overflow !== undefined && image.origin === undefined
              ? resolveOverflowBGAImageRect(width, height, rect, this.overflow)
              : undefined) ?? resolveBGAImageRect(width, height, rect, image.origin));
    const outside = (box: BGARect): boolean =>
      box.x < frame.x || box.x + box.w > frame.x + frame.w || box.y < frame.y || box.y + box.h > frame.y + frame.h;
    const clips = bgaMode !== undefined || TRIMMED_STRETCHES.has(stretch);
    const smaller = placed.w < rect.w || placed.h < rect.h;
    const covers = props.alpha >= 1 && props.blendMode === 'normal';
    if (canvas !== undefined && (smaller || (covers && this.background?.visible !== true))) {
      Object.assign(canvas, {
        visible: true,
        x: rect.x,
        y: rect.y,
        width: rect.w,
        height: rect.h,
        alpha: props.alpha * alpha,
        angle: props.angle,
        blendMode: props.blendMode,
      });
      canvas.mask = clips && outside(rect) ? (this.clip ?? null) : null;
    }
    sprite.mask = clips && outside(placed) ? (this.clip ?? null) : null;
    sprite.visible = true;
    sprite.x = placed.x;
    sprite.y = placed.y;
    sprite.width = placed.w;
    sprite.height = placed.h;
    sprite.alpha = props.alpha * alpha;
    sprite.tint = multiplyTints(props.tint, image.tint ?? 0xffffff);
    sprite.angle = props.angle;
    sprite.blendMode = props.blendMode;
  }
}

/** The image black goes behind: the chart's `#VIDEOFILE`, else the base (or POOR) image; a layer alone has none. */
function lowestImage(images: readonly BGASurfaceImage[]): BGASurfaceImage | undefined {
  return images.find(({ slot }) => slot === 'videoFile' || slot === 'sprite');
}

function multiplyTints(a: number, b: number): number {
  return [16, 8, 0].reduce(
    (value, shift) => value | (Math.round((((a >>> shift) & 255) * ((b >>> shift) & 255)) / 255) << shift),
    0,
  );
}
