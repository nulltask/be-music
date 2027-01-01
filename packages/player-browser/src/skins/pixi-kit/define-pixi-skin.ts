import { ColorMatrixFilter, Container, WebGLRenderer, type Renderer, type Texture } from 'pixi.js';
import { runGPUPasses } from './gpu-pass.ts';
import { PIXI_HOST_RENDER, pixiHostTarget } from './host-render.ts';
import {
  defineBeMusicSkin,
  findWhiteLaneWidth,
  type BeMusicDecideFrame,
  type BeMusicGameplayFrame,
  type BeMusicResultFrame,
  type BeMusicSelectFrame,
  type BeMusicSkin,
  type BeMusicSurface,
} from '@be-music/player-skin-sdk';
import { CAUTION_MINE_HEIGHT, drawCautionMine } from './mine.ts';
import { fontGeneration } from './font-arrival.ts';
import { drawFreeZoneBand } from './free-zone-band.ts';
import { noteGraphicsAt } from './note-fade.ts';
import { ChildPool, clearGraphics, LaggedDisposer } from './pools.ts';
import { setTextResolution, textResolution } from './resolution.ts';
import { SkinGraphics } from './skin-graphics.ts';
import { collectHitAreas, type PixiHitArea } from './skin-text.ts';
import type { PixiDecideSkin, PixiSelectFrame, PixiSelectRenderer, PixiSkinDefinition } from './types.ts';

/** LR2's opacity for a dropped long note (`0x80` of `0xff`). */
const DROPPED_LONG_NOTE_ALPHA = 0x80 / 0xff;

const skinGraphics = (): SkinGraphics => new SkinGraphics();

/**
 * Turns a {@link PixiSkinDefinition} into a Be-Music Skin. Each frame replays the player's plain frame data into the
 * skin's Pixi renderer functions and renders the result. A player that renders with Pixi draws it with its own renderer
 * into a texture it shows (see {@link PIXI_HOST_RENDER}); anywhere else every surface gets its own Pixi `WebGLRenderer`
 * on the surface's WebGL 2 context and the frame is rendered into the canvas.
 */
export function definePixiSkin(definition: PixiSkinDefinition): BeMusicSkin<'webgl2'> {
  const { gameplay, select, result: _result, decide, ...meta } = definition;
  const surfaces = new WeakMap<HTMLCanvasElement, PixiSurface>();
  const surfaceFor = (surface: BeMusicSurface<'webgl2'>): PixiSurface | undefined => surfaces.get(surface.canvas);

  const skin = defineBeMusicSkin<BeMusicSkin<'webgl2'>>({
    ...meta,
    context: 'webgl2',
    // Pixi needs a stencil buffer for masks; the canvas is composited over the BGA, so it keeps (premultiplied) alpha.
    // The player uploads the canvas in the same frame it is drawn, so the drawing buffer needn't be preserved (keeping
    // it would cost a full-surface copy every frame).
    contextAttributes: {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      stencil: true,
      preserveDrawingBuffer: false,
    },
    async setup(surface) {
      const host = pixiHostTarget(surface);
      if (host) {
        surfaces.set(surface.canvas, new PixiSurface(host.renderer, host.texture));
        return;
      }
      const renderer = new WebGLRenderer();
      await renderer.init({
        canvas: surface.canvas,
        context: surface.context,
        width: surface.width,
        height: surface.height,
        resolution: surface.pixelRatio,
        backgroundAlpha: 0,
        useBackBuffer: true,
        antialias: true,
        autoDensity: false,
      });
      surfaces.set(surface.canvas, new PixiSurface(renderer, undefined));
    },
    teardown(surface) {
      surfaceFor(surface)?.destroy();
      surfaces.delete(surface.canvas);
    },
    gameplay: {
      bombDurationMs: gameplay.bombDurationMs,
      ...(gameplay.guideLabel ? { guideLabel: gameplay.guideLabel } : {}),
      ...(gameplay.laneCover ? { laneCover: gameplay.laneCover } : {}),
      // Pixi skins always draw mines: their own `renderMine`, or the player's caution-striped bar.
      drawsMines: true,
      draw(surface, frame) {
        const target = surfaceFor(surface);
        if (!target) return;
        target.screen ??= new GameplayScreen(definition);
        if (!(target.screen instanceof GameplayScreen)) return;
        const screen = target.screen;
        target.render(surface, () => screen.build(frame));
      },
    },
    select: {
      layout: select.layout,
      searchTextSize: select.searchTextSize,
      portraitSearchTextSize: select.portraitSearchTextSize,
      portraitLayout: select.portraitLayout,
      outroMs: select.outroMs,
      draw(surface, frame) {
        const target = surfaceFor(surface);
        if (!target) return;
        target.screen ??= new SelectScreen(definition.select.createRenderer());
        if (!(target.screen instanceof SelectScreen)) return;
        const screen = target.screen;
        target.render(surface, () => screen.build(frame));
      },
    },
    result: {
      ...(definition.result.entranceMs !== undefined ? { entranceMs: definition.result.entranceMs } : {}),
      draw(surface, frame) {
        const target = surfaceFor(surface);
        if (!target) return;
        target.screen ??= new ResultScreen(definition);
        if (!(target.screen instanceof ResultScreen)) return;
        const screen = target.screen;
        target.render(surface, () => screen.build(frame));
      },
    },
    ...(decide !== undefined
      ? {
          decide: {
            durationMs: decide.durationMs,
            draw(surface: BeMusicSurface<'webgl2'>, frame: BeMusicDecideFrame) {
              const target = surfaceFor(surface);
              if (!target) return;
              target.screen ??= new DecideScreen(decide);
              if (!(target.screen instanceof DecideScreen)) return;
              const screen = target.screen;
              target.render(surface, () => screen.build(frame));
            },
          },
        }
      : {}),
  });
  Object.defineProperty(skin, PIXI_HOST_RENDER, { value: true });
  return skin;
}

/**
 * One surface's renderer and the screen it shows: the surface's own `WebGLRenderer`, or — with a `target` — the
 * player's renderer, drawing into the player's texture.
 */
class PixiSurface {
  screen: GameplayScreen | SelectScreen | ResultScreen | DecideScreen | undefined;
  private readonly renderer: Renderer;
  private readonly target: Texture | undefined;

  constructor(renderer: Renderer, target: Texture | undefined) {
    this.renderer = renderer;
    this.target = target;
  }

  /** Matches the renderer to the surface's size and density, builds the frame, and renders it into the canvas. */
  render(surface: BeMusicSurface, build: () => Container): void {
    const renderer = this.renderer;
    setTextResolution(surface.pixelRatio);
    const root = build();
    // The canvas never sees the pointer (the player handles input), so skip Pixi's hit-testing tree entirely.
    root.eventMode = 'none';
    root.interactiveChildren = false;
    // GPU work the frame asked for while it was built (simulation steps into render textures) runs first.
    runGPUPasses(renderer);
    if (this.target) {
      // The player rounds its own sprites to device pixels; the skin's vector shapes were drawn unrounded on their own
      // renderer, and keep that.
      const roundPixels = renderer._roundPixels;
      renderer._roundPixels = 0;
      // Backdrop filters capture this offscreen texture, without enabling a back buffer on the host's transparent canvas.
      const backBuffer = renderer instanceof WebGLRenderer ? renderer.backBuffer : undefined;
      const previousBackBuffer = backBuffer?.useBackBuffer;
      if (backBuffer) backBuffer.useBackBuffer = true;
      try {
        renderer.render({ container: root, target: this.target, clear: true, clearColor: [0, 0, 0, 0] });
      } finally {
        renderer._roundPixels = roundPixels;
        if (backBuffer) backBuffer.useBackBuffer = previousBackBuffer!;
      }
      return;
    }
    if (
      renderer.resolution !== surface.pixelRatio ||
      renderer.screen.width !== surface.width ||
      renderer.screen.height !== surface.height
    ) {
      renderer.resize(surface.width, surface.height, surface.pixelRatio);
    }
    renderer.render({ container: root, clear: true });
  }

  destroy(): void {
    this.screen?.destroy();
    this.screen = undefined;
    // The player owns its renderer.
    if (!this.target) this.renderer.destroy();
  }
}

/** Gameplay: chrome behind, then lanes, notes, hit effects, and the chrome overlay — the player's old layer order. */
class GameplayScreen {
  private readonly definition: PixiSkinDefinition;
  private readonly root = new Container();
  private readonly layer = new Container();
  private readonly lanes = new SkinGraphics();
  /** Every opaque note and long note this frame, drawn into one Graphics (they only add geometry, in draw order). */
  private readonly notes = new SkinGraphics();
  /** The notes the player fades (`BeMusicNote.alpha`: CONSTANT, HIDDEN, a dummy), under the opaque ones. */
  private readonly fadedNotes = new Container();
  /**
   * Long notes missed at the head or let go early (`state: 'dropped'`), drawn under the rest at LR2's half alpha
   * (`0x80` of `0xff`) until they go.
   */
  private readonly droppedLongNotes = new SkinGraphics({ alpha: DROPPED_LONG_NOTE_ALPHA });
  /**
   * KaleidBeat potions, drawn as mines and shown in inverted colours (alpha kept), as KaleidBeat draws a potion with no
   * image of its own. One filter over the layer inverts whatever look the skin gives its mines.
   */
  private readonly potionLayer = new Container();
  private readonly fadedPotions = new Container();
  private readonly potions = new SkinGraphics();
  private readonly bombs = new Container();
  private readonly overlayLayer = new Container();
  private readonly layerPool = new ChildPool(this.layer, skinGraphics);
  private readonly overlayLayerPool = new ChildPool(this.overlayLayer, skinGraphics);
  private readonly bombPool = new ChildPool(this.bombs, skinGraphics);
  private readonly fadedNotePool = new ChildPool(this.fadedNotes, skinGraphics);
  private readonly fadedPotionPool = new ChildPool(this.fadedPotions, skinGraphics);

  constructor(definition: PixiSkinDefinition) {
    this.definition = definition;
    this.root.addChild(
      this.layer,
      this.lanes,
      this.droppedLongNotes,
      this.fadedNotes,
      this.notes,
      this.potionLayer,
      this.overlayLayer,
      this.bombs,
    );
    const invert = new ColorMatrixFilter();
    invert.negative(false);
    this.potionLayer.addChild(this.fadedPotions, this.potions);
    this.potionLayer.filters = [invert];
    // Each rebuilt-every-frame layer is its own render group: a pooled child shown or hidden, or a graphics whose
    // batches change, then re-collects only that layer's instructions instead of the whole screen's.
    this.layer.isRenderGroup = true;
    this.overlayLayer.isRenderGroup = true;
    this.bombs.isRenderGroup = true;
  }

  build(frame: BeMusicGameplayFrame): Container {
    const skin = this.definition.gameplay;
    const { runtime, nowMs, effects, audio } = frame;
    const combo = runtime.combo;

    // Chrome renderers may shake or scale their layers; every frame starts from rest.
    this.layer.position.set(0, 0);
    this.layer.scale.set(1);
    this.overlayLayer.position.set(0, 0);
    this.overlayLayer.scale.set(1);
    this.layerPool.begin();
    this.overlayLayerPool.begin();
    try {
      skin.renderChrome({
        layer: this.layer,
        overlayLayer: this.overlayLayer,
        layerPool: this.layerPool,
        overlayLayerPool: this.overlayLayerPool,
        runtime,
        layout: frame.layout,
        settings: frame.settings,
      });
    } finally {
      this.layerPool.end();
      this.overlayLayerPool.end();
    }

    clearGraphics(this.lanes);
    skin.renderLanes({
      graphics: this.lanes,
      lanes: frame.lanes,
      layout: frame.layout,
      beatPhase: frame.beatPhase,
      nowMs,
      combo,
      effects,
      audio,
    });

    const notes = this.notes;
    clearGraphics(notes);
    const whiteLaneWidth = findWhiteLaneWidth(frame.lanes);
    clearGraphics(this.droppedLongNotes);
    this.fadedNotePool.begin();
    this.fadedPotionPool.begin();
    // FREE ZONEs first, so the notes draw over them: a band, not a long note.
    for (const zone of frame.freeZones ?? []) {
      drawFreeZoneBand(notes, zone.x, zone.w, zone.top, zone.bottom, zone.alpha ?? 1);
    }
    for (const note of frame.longNotes) {
      const dropped = note.state === 'dropped';
      const graphics = noteGraphicsAt(dropped ? this.droppedLongNotes : notes, this.fadedNotePool, note.alpha);
      if (dropped && graphics !== this.droppedLongNotes) graphics.alpha *= DROPPED_LONG_NOTE_ALPHA;
      skin.renderLongNote({
        graphics,
        kind: note.kind,
        button: note.button,
        x: note.x,
        w: note.w,
        top: note.top,
        bottom: note.bottom,
        nowMs,
        whiteLaneWidth,
        mode: note.mode,
        judgedTail: note.judgedTail,
        backSpinScratch: note.backSpinScratch,
        releaseTail: note.releaseTail,
        state: note.state,
        releasedElapsedMs: note.releasedElapsedMs,
      });
    }
    for (const note of frame.notes) {
      const graphics = noteGraphicsAt(notes, this.fadedNotePool, note.alpha);
      skin.renderNote({
        graphics,
        kind: note.kind,
        button: note.button,
        x: note.x,
        w: note.w,
        y: note.y,
        nowMs,
        whiteLaneWidth,
      });
    }
    // Mines after the notes, so a mine sharing a beat with a note paints on top. Potions go to their inverted layer.
    const potions = this.potions;
    clearGraphics(potions);
    for (const mine of frame.mines) {
      const graphics = mine.potion
        ? noteGraphicsAt(potions, this.fadedPotionPool, mine.alpha)
        : noteGraphicsAt(notes, this.fadedNotePool, mine.alpha);
      if (skin.renderMine)
        skin.renderMine({
          graphics,
          kind: mine.kind,
          button: mine.button,
          x: mine.x,
          w: mine.w,
          y: mine.y,
          nowMs,
          whiteLaneWidth,
        });
      else drawCautionMine(graphics, mine.x, mine.w, mine.button ? mine.y + CAUTION_MINE_HEIGHT / 2 : mine.y);
    }
    this.fadedNotePool.end();
    this.fadedPotionPool.end();
    // An empty layer skips the filter pass.
    this.potionLayer.visible = frame.mines.some((mine) => mine.potion === true);

    this.bombPool.begin();
    try {
      skin.renderBombs({
        layer: this.bombs,
        pool: this.bombPool,
        bombs: frame.bombs,
        nowMs,
        combo,
        effects,
        audio,
        settings: frame.settings,
        lanes: frame.lanes,
      });
    } finally {
      this.bombPool.end();
    }
    return this.root;
  }

  destroy(): void {
    for (const pool of [this.layerPool, this.overlayLayerPool, this.bombPool, this.fadedNotePool, this.fadedPotionPool])
      pool.destroy();
    for (const filter of [this.potionLayer.filters].flat()) filter?.destroy();
    this.root.destroy({ children: true });
  }
}

/**
 * Select: the renderer's persistent back / front layers around a layer rebuilt whenever the select state changes, the
 * list is pulled (`frame.listScroll`), web fonts arrive, the display density changes, or while the renderer asks for it. Hit areas declared during the
 * rebuild are handed to the player on every frame.
 */
class SelectScreen {
  private readonly renderer: PixiSelectRenderer;
  private readonly root = new Container();
  private readonly layer = new Container();
  /** Retires the previous rebuild a frame late, so unchanged labels keep their text textures. */
  private readonly disposer = new LaggedDisposer();
  private revision = -1;
  /** `frame.listScroll` the layer was last built with: a drag moves it every frame without moving the revision. */
  private listScroll = 0;
  private needsFrame = false;
  /** `fontGeneration()` the layer was last built in: a face that arrived since is drawn in by a rebuild. */
  private fonts = 0;
  /** The density the layer was last built at, which its text and hairlines are made for. */
  private density = 0;
  private hits: PixiHitArea[] = [];

  constructor(renderer: PixiSelectRenderer) {
    this.renderer = renderer;
    this.root.addChild(renderer.backLayer, this.layer, renderer.frontLayer);
  }

  build(frame: BeMusicSelectFrame): Container {
    const fonts = fontGeneration();
    const density = textResolution();
    if (
      frame.revision !== this.revision ||
      frame.listScroll !== this.listScroll ||
      this.needsFrame ||
      fonts !== this.fonts ||
      density !== this.density ||
      frame.launchAt !== undefined
    ) {
      this.revision = frame.revision;
      this.listScroll = frame.listScroll;
      this.fonts = fonts;
      this.density = density;
      this.disposer.cycle(this.layer);
      // The Pixi renderer declares its click targets through `addHitArea`; they are replayed into `frame.hit` below.
      const pixiFrame: PixiSelectFrame = { ...frame, layer: this.layer };
      this.hits = collectHitAreas(() => {
        this.needsFrame = this.renderer.render(pixiFrame);
      });
    }
    for (const area of this.hits) frame.hit(area.x, area.y, area.w, area.h, area.action, area.cursor);
    this.renderer.tick(frame.nowMs, frame.focusedChart, frame.launchAt, frame.audio);
    return this.root;
  }

  destroy(): void {
    this.disposer.flush();
    this.renderer.dispose();
    this.root.destroy({ children: true });
  }
}

/** Result: one layer rebuilt every frame, its nodes retired a frame late so unchanged labels keep their textures. */
class ResultScreen {
  private readonly definition: PixiSkinDefinition;
  private readonly root = new Container();
  private readonly backdrop = new Container();
  private readonly layer = new Container();
  private readonly disposer = new LaggedDisposer();

  constructor(definition: PixiSkinDefinition) {
    this.definition = definition;
    this.root.addChild(this.backdrop, this.layer);
  }

  build(frame: BeMusicResultFrame): Container {
    this.disposer.cycle(this.layer);
    this.definition.result.render({ ...frame, layer: this.layer, backdrop: this.backdrop });
    return this.root;
  }

  destroy(): void {
    this.disposer.flush();
    this.root.destroy({ children: true });
  }
}

/** Decide: like the result, one layer rebuilt every frame over a persistent backdrop. */
class DecideScreen {
  private readonly skin: PixiDecideSkin;
  private readonly root = new Container();
  private readonly backdrop = new Container();
  private readonly layer = new Container();
  private readonly disposer = new LaggedDisposer();

  constructor(skin: PixiDecideSkin) {
    this.skin = skin;
    this.root.addChild(this.backdrop, this.layer);
  }

  build(frame: BeMusicDecideFrame): Container {
    this.disposer.cycle(this.layer);
    this.skin.render({ ...frame, layer: this.layer, backdrop: this.backdrop });
    return this.root;
  }

  destroy(): void {
    this.disposer.flush();
    this.root.destroy({ children: true });
  }
}
