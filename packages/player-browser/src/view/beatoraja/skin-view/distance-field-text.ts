import {
  CanvasTextMetrics,
  Container,
  getBitmapTextLayout,
  Mesh,
  MeshGeometry,
  ObservablePoint,
  Sprite,
  TextStyle,
  type AbstractBitmapFont,
  type BitmapTextLayoutData,
  type CharData,
  type Shader,
  type TextStyleOptions,
  type Texture,
  type TextureSource,
} from 'pixi.js';
import type { BeatorajaTextElement } from '@be-music/skin-beatoraja';
import type { BeatorajaBitmapFont } from '../../../skin/beatoraja/bitmap-font.ts';
import {
  createDistanceFieldShader,
  createDistanceFieldUniforms,
  type DistanceFieldUniforms,
} from './distance-field-shader.ts';

/** The outline and shadow of a text, as its element gives them. */
export type DistanceFieldTextLook = Pick<
  BeatorajaTextElement,
  'outlineColor' | 'outlineWidth' | 'shadowColor' | 'shadowOffsetX' | 'shadowOffsetY' | 'shadowSmoothness'
>;

/** A letter with its picture and the place of the picture's top left, in the font's own pixels. */
export interface PlacedLetter {
  readonly letter: string;
  readonly glyph: CharData & { readonly texture: Texture };
  readonly x: number;
  readonly y: number;
}

/** Places the letters of a text as Pixi's `BitmapText` does. */
export function placeLetters(
  layout: Pick<BitmapTextLayoutData, 'lines'>,
  font: Pick<AbstractBitmapFont<unknown>, 'chars' | 'lineHeight' | 'baseLineOffset' | 'fontMetrics'>,
): PlacedLetter[] {
  const centring = (font.lineHeight - font.fontMetrics.fontSize) / 2;
  const top = font.baseLineOffset + (centring - font.baseLineOffset < 0 ? 0 : centring);
  return layout.lines.flatMap(({ chars, charPositions }, line) =>
    charPositions.flatMap((position, index) => {
      const letter = chars[index];
      const glyph = letter === undefined ? undefined : font.chars[letter];
      if (letter === undefined || glyph?.texture === undefined) return [];
      const x = Math.round(position + glyph.xOffset);
      const y = Math.round(top + line * font.lineHeight + glyph.yOffset);
      return [{ letter, glyph: glyph as PlacedLetter['glyph'], x, y }];
    }),
  );
}

/** The numbers beatoraja hands its shader for a text: `uField` of `distance-field-shader.ts`. */
export function distanceFieldParameters(
  look: Omit<DistanceFieldTextLook, 'outlineColor' | 'shadowColor'>,
  font: Pick<BeatorajaBitmapFont, 'pageWidth' | 'pageHeight'>,
): readonly [outlineDistance: number, shadowEdge: number, shadowU: number, shadowV: number] {
  return [
    Math.max(0.1, 0.5 - look.outlineWidth / 2),
    look.shadowSmoothness / 2,
    look.shadowOffsetX / Math.max(1, font.pageWidth),
    look.shadowOffsetY / Math.max(1, font.pageHeight),
  ];
}

/**
 * A text in a `.fnt` font of distances (`font[].type` 1 or 2), with the outline and shadow that beatoraja's shader draws.
 * Letters of a fallback that holds plain pictures stand between the others as they are; one drawn with a vector font gets
 * its outline from the canvas.
 *
 * Set {@link text}, {@link style} and the color, then call {@link refresh}.
 */
export class DistanceFieldText extends Container {
  readonly style: TextStyle;
  readonly anchor: ObservablePoint;
  private readonly font: BeatorajaBitmapFont;
  private readonly look: DistanceFieldTextLook;
  private readonly uniforms: DistanceFieldUniforms = createDistanceFieldUniforms();
  private readonly shaders = new Map<TextureSource, Shader>();
  private meshes: Mesh<MeshGeometry, Shader>[] = [];
  private plain: Sprite[] = [];
  private shades: Sprite[] = [];
  private content = '';
  private rgb = 0xffffff;
  private opacity = 0;
  private textWidth = 0;
  private stale = false;
  private readonly invalidate = (): void => {
    this.stale = true;
  };
  private drawnRevision = -1;

  constructor(font: BeatorajaBitmapFont, look: DistanceFieldTextLook, style: TextStyleOptions) {
    super();
    this.font = font;
    this.look = look;
    this.style = new TextStyle(style);
    this.style.on('update', this.invalidate);
    this.anchor = new ObservablePoint({ _onUpdate: this.invalidate }, 0, 0);
    const { uOutlineColor, uShadowColor, uField } = this.uniforms.uniforms;
    uOutlineColor.set(unitColor(look.outlineColor.rgb, look.outlineColor.alpha));
    uShadowColor.set(unitColor(look.shadowColor.rgb, look.shadowColor.alpha));
    uField.set(distanceFieldParameters(look, font));
    this.setColor(this.rgb, this.opacity);
  }

  get text(): string {
    return this.content;
  }

  set text(value: string) {
    if (value === this.content) return;
    this.content = value;
    this.invalidate();
  }

  /** The width of the text itself, without the room its letters keep around them. */
  override get width(): number {
    return this.textWidth * Math.abs(this.scale.x);
  }

  override set width(value: number) {
    this.scale.x = this.textWidth === 0 ? 1 : value / this.textWidth;
  }

  /** The letters' own color. The alpha leaves the shadow as it is, which beatoraja's shader draws under the letters. */
  setColor(rgb: number, alpha: number): void {
    this.rgb = rgb;
    this.opacity = alpha;
    this.uniforms.uniforms.uTextColor.set(unitColor(rgb, alpha));
    this.uniforms.update();
    for (const sprite of this.plain) {
      sprite.tint = rgb;
      sprite.alpha = alpha;
    }
    for (const shade of this.shades) shade.alpha = alpha * this.look.shadowColor.alpha;
  }

  /** Lays the text out again if it changed, or if a page of its font has arrived. */
  refresh(): void {
    if (this.stale || (this.content !== '' && this.drawnRevision !== this.font.revision)) this.rebuild();
  }

  override destroy(): void {
    this.clear();
    for (const shader of this.shaders.values()) shader.destroy();
    this.shaders.clear();
    this.style.off('update', this.invalidate);
    super.destroy();
  }

  private rebuild(): void {
    this.clear();
    this.stale = false;
    this.font.ensureCharacters(this.content);
    this.drawnRevision = this.font.revision;
    const letters = CanvasTextMetrics.graphemeSegmenter(this.content);
    const layout = getBitmapTextLayout(letters, this.style, this.font, true);
    this.textWidth = layout.width * layout.scale;
    const left = -this.anchor.x * this.textWidth;
    const pages = new Map<TextureSource, PlacedLetter[]>();
    for (const placed of placeLetters(layout, this.font)) {
      if (!this.font.holdsDistances(placed.letter)) {
        this.addPlain(placed, left, layout.scale);
        continue;
      }
      const { source } = placed.glyph.texture;
      const page = pages.get(source);
      if (page === undefined) pages.set(source, [placed]);
      else page.push(placed);
    }
    for (const [source, placed] of pages) {
      const geometry = lettersGeometry(placed, left, layout.scale);
      const mesh = new Mesh({ geometry, shader: this.shaderOf(source) });
      this.meshes.push(mesh);
    }
    for (const node of [...this.shades, ...this.meshes, ...this.plain]) this.addChild(node);
    this.setColor(this.rgb, this.opacity);
  }

  private addPlain({ letter, glyph, x, y }: PlacedLetter, left: number, scale: number): void {
    const { outlineWidth, outlineColor, shadowColor, shadowOffsetX, shadowOffsetY } = this.look;
    const { baseMeasurementFontSize: size, chars } = this.font;
    // beatoraja outlines these in any case, to set them off as the shader does the others.
    const width = outlineWidth > 0 ? Math.max(1, outlineWidth) : Math.max(1, Math.round(size * 0.05));
    const outlined = this.font.outlinedGlyph(letter, { width, color: cssColor(outlineColor.rgb, outlineColor.alpha) });
    const drawn = outlined?.texture === undefined ? glyph : (outlined as PlacedLetter['glyph']);
    const own = chars[letter]!;
    const sprite = new Sprite(drawn.texture);
    sprite.scale.set(scale);
    sprite.position.set(left + (x + drawn.xOffset - own.xOffset) * scale, (y + drawn.yOffset - own.yOffset) * scale);
    this.plain.push(sprite);
    if (outlined === undefined || !hasShadow(this.look)) return;
    const shade = new Sprite(drawn.texture);
    shade.tint = shadowColor.rgb;
    shade.scale.set(scale);
    shade.position.set(sprite.x + shadowOffsetX * scale, sprite.y + shadowOffsetY * scale);
    this.shades.push(shade);
  }

  private shaderOf(page: TextureSource): Shader {
    let shader = this.shaders.get(page);
    if (shader === undefined) {
      shader = createDistanceFieldShader(page, this.uniforms);
      this.shaders.set(page, shader);
    }
    return shader;
  }

  private clear(): void {
    for (const mesh of this.meshes) {
      const { geometry } = mesh;
      mesh.destroy();
      geometry.destroy(true);
    }
    for (const sprite of [...this.plain, ...this.shades]) sprite.destroy();
    this.meshes = [];
    this.plain = [];
    this.shades = [];
  }
}

function hasShadow({ shadowOffsetX, shadowOffsetY }: DistanceFieldTextLook): boolean {
  return shadowOffsetX !== 0 || shadowOffsetY !== 0;
}

function lettersGeometry(letters: readonly PlacedLetter[], left: number, scale: number): MeshGeometry {
  const positions = new Float32Array(letters.length * 8);
  const uvs = new Float32Array(letters.length * 8);
  const indices = new Uint32Array(letters.length * 6);
  for (const [index, { glyph, x, y }] of letters.entries()) {
    const { orig, uvs: frame } = glyph.texture;
    const x0 = left + x * scale;
    const y0 = y * scale;
    const x1 = x0 + orig.width * scale;
    const y1 = y0 + orig.height * scale;
    positions.set([x0, y0, x1, y0, x1, y1, x0, y1], index * 8);
    uvs.set([frame.x0, frame.y0, frame.x1, frame.y1, frame.x2, frame.y2, frame.x3, frame.y3], index * 8);
    const first = index * 4;
    indices.set([first, first + 1, first + 2, first, first + 2, first + 3], index * 6);
  }
  return new MeshGeometry({ positions, uvs, indices });
}

function unitColor(rgb: number, alpha: number): readonly [number, number, number, number] {
  return [((rgb >> 16) & 0xff) / 255, ((rgb >> 8) & 0xff) / 255, (rgb & 0xff) / 255, alpha];
}

function cssColor(rgb: number, alpha: number): string {
  return `rgba(${(rgb >> 16) & 0xff}, ${(rgb >> 8) & 0xff}, ${rgb & 0xff}, ${alpha})`;
}
