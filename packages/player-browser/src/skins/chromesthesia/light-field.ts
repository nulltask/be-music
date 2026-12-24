import {
  Buffer,
  BufferImageSource,
  BufferUsage,
  Container,
  Geometry,
  Mesh,
  RenderTexture,
  RendererType,
  Shader,
  Texture,
  TextureStyle,
  UniformGroup,
  type GlProgram,
  type GpuProgram,
  type Renderer,
  type TextureSource,
  type WebGLRenderer,
} from 'pixi.js';
import { bandLevel, type AudioDrive } from '@be-music/player-skin-sdk';
import { queueGPUPass, textResolution } from '../pixi-kit/index.ts';
import { FLUID_CHANNELS, FluidField, packHalfFloats } from './fluid.ts';
import { MAX_PANELS, lightFieldGLPrograms } from './light-field-glsl.ts';
import { lightFieldGPUPrograms } from './light-field-wgsl.ts';
import { createKickTrain, stepKickTrain, KICK_COUNT, type KickTrain } from './pulse.ts';
import { createQualityState, stepQuality } from './quality.ts';

/** A rectangle, in stage px. */
export interface FieldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A slab of dark glass over the field, square-cornered, with one hairline round it. */
export interface GlassPanel extends FieldRect {
  /** How solid it is, 0..1: 1 for a panel that holds figures. */
  frost: number;
  /** Brightness of its edge, 0..1. */
  rim: number;
  /** Light inside the glass, 0..1, in the field's hue: a focused or pressed pane. */
  lit?: number;
}

/** The body of light, in stage px. */
export interface FieldBody {
  x: number;
  y: number;
  /** Radius of its bell, px. */
  scale: number;
  /** Brightness, 0..1 and above. */
  light: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  /** How far it has let go of its points, 0 whole to 1 flown apart. */
  gone?: number;
}

/** How far a field has flown, so another one can fly on from there. */
export interface FieldTravel {
  readonly dust: number;
  readonly streams: number;
  readonly drift: number;
}

/** One frame of the light field. Everything has a resting value, so a screen names only what it uses. */
export interface LightFieldFrame {
  width: number;
  height: number;
  /** The clock the motion runs on, s. */
  seconds: number;
  /** Seconds since the last frame. */
  dt: number;
  drive: AudioDrive;
  /** Particles shown, 0..1 of all. */
  amount: number;
  /** No motion at all: the field is drawn once and held. */
  still?: boolean;
  /** Flight speed; 1 cruises. */
  speed?: number;
  /** The point the flight heads for, stage px; the middle by default. */
  vanish?: { x: number; y: number };
  /** How far the camera leans, radians. */
  lean?: number;
  /** The field's hue on the spectrum, and how far the dust strays from it. */
  hue?: number;
  hueSpread?: number;
  /** Brightness of the dust, of the streams, and of the light ahead. */
  dust?: number;
  streams?: number;
  ahead?: number;
  body?: FieldBody;
  /** Where particles may show; the whole stage by default. */
  clip?: FieldRect;
  /** Left clear for the BGA behind the skin. */
  hole?: FieldRect;
  panels?: readonly GlassPanel[];
  exposure?: number;
  /** How long (s) light lingers. */
  linger?: number;
  alpha?: number;
}

/** Particles of the current, and of the body, at full amount. */
const CURRENT_POINTS = 18000;
const BODY_POINTS = 17000;
/** Most texels the particles are drawn at, whatever the display: a 2560 by 1440 one gets its own pixels. */
const MAX_TEXELS = 3_700_000;
/** What the picture is made of: the particles themselves, a little of the trail they leave, and a breath of glow. */
const POINT_SHARE = 1.7;
const TRAIL_SHARE = 0.28;
const GLOW_SHARE = 0.08;
/** The dust's journey from the far end to the camera, per second at cruising speed. */
const DUST_RATE = 0.05;
const STREAM_RATE = 0.085;
/** World units from the far end to the camera, and how long the shutter stays open (s). */
const JOURNEY = 1474;
const SHUTTER = 0.03;
/** Largest time step (s) one frame may advance the field by. */
const MAX_STEP = 0.1;
const FAR_AWAY = 1e6;

type FloatUniforms = Record<string, Float32Array>;

const vec4 = () => ({ value: new Float32Array(4), type: 'vec4<f32>' as const });
const vec4s = (size: number) => ({ value: new Float32Array(4 * size), type: 'vec4<f32>' as const, size });

/**
 * A ±1 quad. Its attribute is always `aPosition`: Pixi's WebGPU backend caches vertex buffer bindings by attribute
 * location alone, so same-shaped geometries naming their attribute differently would bind each other's buffers.
 */
const CORNERS = new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]);
const CORNER_INDICES = new Uint16Array([0, 1, 2, 0, 2, 3]);

function screenQuad(): Geometry {
  return new Geometry({
    attributes: { aPosition: { buffer: CORNERS.slice(), format: 'float32x2' } },
    indexBuffer: CORNER_INDICES.slice(),
  });
}

/** The growth rate whose powers fill four dimensions evenly, however many points are taken. */
const EVEN = 1.1673039782614187;

/**
 * `count` seeds of four numbers in [0, 1) each, spread evenly over all four and in any leading part of the list, so
 * showing fewer particles thins the field out without leaving holes.
 */
export function fieldSeeds(count: number, offset = 0): Float32Array {
  const seeds = new Float32Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    for (let axis = 0; axis < 4; axis += 1) {
      seeds[index * 4 + axis] = (offset + 0.5 + (index + 1) / EVEN ** (axis + 1)) % 1;
    }
  }
  return seeds;
}

function pointCloud(count: number, offset: number): Geometry {
  return new Geometry({
    attributes: {
      aPosition: { buffer: CORNERS.slice(), format: 'float32x2' },
      aSeed: {
        buffer: new Buffer({ data: fieldSeeds(count, offset), usage: BufferUsage.VERTEX }),
        format: 'float32x4',
        stride: 16,
        offset: 0,
        instance: true,
      },
    },
    indexBuffer: CORNER_INDICES.slice(),
  });
}

/** The size, in texels, of the light a stage is drawn at: its own pixels, or as many as the budget allows. */
export function resolveLightSize(
  width: number,
  height: number,
  pixelRatio: number,
  share: number,
): { width: number; height: number } {
  const wanted = width * height * pixelRatio * pixelRatio;
  const scale = pixelRatio * Math.min(1, Math.sqrt((MAX_TEXELS * share) / Math.max(1, wanted)));
  return { width: Math.max(16, Math.round(width * scale)), height: Math.max(16, Math.round(height * scale)) };
}

/** How much of the lingering light is left after `dt` seconds when it lingers for `seconds`. */
export function trailKeep(dt: number, seconds: number): number {
  return seconds > 0 ? Math.exp(-Math.max(0, dt) / seconds) : 0;
}

interface Targets {
  light: RenderTexture;
  trails: [RenderTexture, RenderTexture];
  glow: [RenderTexture, RenderTexture];
  deep: RenderTexture;
}

/**
 * The space a screen floats in, drawn by the GPU: its sky, the particles that stream and swim through it, the light they
 * leave, and the panels over it. Add {@link view} behind the screen's chrome, call {@link update} once per frame,
 * and stir {@link fluid} with whatever the player does. The passes that prepare it run right before the frame is drawn.
 *
 * It works in linear light with more range than a screen has: overlapping particles add up without clipping, and the
 * last step brings the sum into range by its brightest channel, so a dense spot glows in its colour instead of white.
 */
export class LightField {
  public readonly view: Mesh<Geometry, Shader>;
  public readonly kicks: KickTrain = createKickTrain();
  /** The power (0..1) of the kick this frame's {@link update} heard, 0 without one. */
  public kick = 0;
  private flow = new FluidField();
  private halves = new Uint16Array(this.flow.cells.length);
  private fluidSource: BufferImageSource;
  private readonly field: UniformGroup;
  private readonly trail: UniformGroup;
  private readonly blurs: UniformGroup[];
  private readonly composite: UniformGroup;
  private readonly current: Mesh<Geometry, Shader>;
  private readonly body: Mesh<Geometry, Shader>;
  private readonly deep: Mesh<Geometry, Shader>;
  private readonly trailStep: Mesh<Geometry, Shader>;
  private readonly blurSteps: Mesh<Geometry, Shader>[];
  private readonly host = new Container();
  private readonly scaled = new Container();
  private readonly style = new TextureStyle({ scaleMode: 'linear', addressMode: 'clamp-to-edge' });
  private readonly quad = screenQuad();
  private readonly quality = createQualityState();
  private targets: Targets | undefined;
  private latest = 0;
  private dustTravel = 0;
  private streamTravel = 0;
  private drift = 0;
  /** What the held picture of a still field was drawn for. */
  private heldFor = '';
  private fluidDirty = true;

  public constructor(label = 'light-field') {
    this.fluidSource = this.createFluidSource();
    this.field = new UniformGroup({
      uStage: vec4(),
      uFlow: vec4(),
      uVanish: vec4(),
      uTone: vec4(),
      uDrive: vec4(),
      uBands0: vec4(),
      uBands1: vec4(),
      uBands2: vec4(),
      uBands3: vec4(),
      uKickAges: vec4(),
      uKickPowers: vec4(),
      uBody: vec4(),
      uPose: vec4(),
      uClip: vec4(),
    });
    this.trail = new UniformGroup({ uStage: vec4(), uVanish: vec4(), uTrail: vec4() });
    this.blurs = Array.from({ length: 4 }, () => new UniformGroup({ uStage: vec4(), uBlur: vec4() }));
    this.composite = new UniformGroup({
      uStage: vec4(),
      uTone: vec4(),
      uHole: vec4(),
      uGrade: vec4(),
      uPanelCount: vec4(),
      uPanels: vec4s(MAX_PANELS),
      uPanelLooks: vec4s(MAX_PANELS),
    });
    const gl = lightFieldGLPrograms();
    const gpu = lightFieldGPUPrograms();
    const blank = Texture.WHITE.source;
    const mesh = (
      geometry: Geometry,
      name: keyof typeof gl,
      resources: Record<string, UniformGroup | TextureSource | TextureStyle>,
    ): Mesh<Geometry, Shader> => createMesh(geometry, gl[name], gpu[name], resources);
    const fluid = { uFluid: this.fluidSource, uFluidSampler: this.style };
    this.current = mesh(pointCloud(CURRENT_POINTS, 0), 'current', { field: this.field, ...fluid });
    this.body = mesh(pointCloud(BODY_POINTS, 0.37), 'medusa', { field: this.field, ...fluid });
    for (const points of [this.current, this.body]) points.blendMode = 'add';
    this.deep = mesh(this.quad, 'deep', { field: this.field });
    this.trailStep = mesh(this.quad, 'trail', {
      trail: this.trail,
      uLight: blank,
      uLightSampler: this.style,
      uBefore: blank,
      uBeforeSampler: this.style,
      ...fluid,
    });
    this.blurSteps = this.blurs.map((blur) =>
      mesh(this.quad, 'blur', { blur, uSource: blank, uSourceSampler: this.style }),
    );
    // These passes replace what the target holds.
    for (const step of [this.deep, this.trailStep, ...this.blurSteps]) step.state.blend = false;
    this.view = mesh(this.quad, 'scene', {
      scene: this.composite,
      uLight: blank,
      uLightSampler: this.style,
      uTrails: blank,
      uTrailsSampler: this.style,
      uGlow: blank,
      uGlowSampler: this.style,
      uDeep: blank,
      uDeepSampler: this.style,
      ...fluid,
    });
    this.view.label = `chromesthesia/${label}`;
    this.host.addChild(this.scaled);
    this.view.once('destroyed', () => this.dispose());
  }

  /** The current that carries everything, to stir. */
  public get fluid(): FluidField {
    return this.flow;
  }

  /** How far this field has flown; set it to fly on from another one. */
  public get travel(): FieldTravel {
    return { dust: this.dustTravel, streams: this.streamTravel, drift: this.drift };
  }

  public set travel({ dust, streams, drift }: FieldTravel) {
    this.dustTravel = dust;
    this.streamTravel = streams;
    this.drift = drift;
  }

  public update(frame: LightFieldFrame): void {
    const dt = frame.still ? 0 : Math.max(0, Math.min(MAX_STEP, frame.dt));
    const { width, height, drive, speed = 1 } = frame;
    this.fitFlow(width, height);
    this.kick = frame.still ? 0 : stepKickTrain(this.kicks, drive, dt);
    if (this.flow.stirred) {
      this.flow.step(dt);
      this.fluidDirty = true;
    }
    // Every stream travels at a multiple of 0.01, so a hundred journeys on they are all where they started.
    this.dustTravel = (this.dustTravel + dt * speed * DUST_RATE) % 1;
    this.streamTravel = (this.streamTravel + dt * speed * STREAM_RATE) % 100;
    this.drift += dt * speed * 0.03;
    const share = stepQuality(this.quality, frame.still ? 0 : frame.dt);
    this.writeField(frame, speed);
    this.writeComposite(frame);
    this.view.alpha = frame.alpha ?? 1;
    const pixelRatio = textResolution();
    const size = resolveLightSize(width, height, pixelRatio, share);
    if (frame.still) {
      const { body } = frame;
      const key = [size.width, size.height, frame.amount, frame.hue, body?.x, body?.y, body?.scale, body?.light].join();
      if (key === this.heldFor && !this.fluidDirty) return;
      this.heldFor = key;
    } else {
      this.heldFor = '';
    }
    const keep = trailKeep(dt, frame.linger ?? 0.16);
    queueGPUPass((renderer) => this.draw(renderer, frame, size, keep));
  }

  private createFluidSource(): BufferImageSource {
    return new BufferImageSource({
      resource: this.halves,
      width: this.flow.columns,
      height: this.flow.rows,
      format: 'rgba16float',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'linear',
      addressMode: 'clamp-to-edge',
      autoGarbageCollect: false,
    });
  }

  /** Lays the current's grid out for the stage: the long side always gets the finer division. */
  private fitFlow(width: number, height: number): void {
    const upright = height > width;
    if (upright !== this.flow.rows > this.flow.columns) {
      this.flow = upright ? new FluidField(36, 64) : new FluidField(64, 36);
      this.halves = new Uint16Array(this.flow.columns * this.flow.rows * FLUID_CHANNELS);
      const previous = this.fluidSource;
      this.fluidSource = this.createFluidSource();
      for (const mesh of [this.current, this.body, this.trailStep, this.view]) {
        mesh.shader!.resources.uFluid = this.fluidSource;
      }
      previous.destroy();
      this.fluidDirty = true;
    }
    this.flow.resize(width, height);
  }

  private writeField(frame: LightFieldFrame, speed: number): void {
    const { width, height, drive, body, clip } = frame;
    const u = this.field.uniforms as FloatUniforms;
    const vanish = frame.vanish ?? { x: width / 2, y: height / 2 };
    u.uFlow!.set([
      this.dustTravel,
      frame.still ? 0 : speed * DUST_RATE * JOURNEY * SHUTTER,
      this.streamTravel,
      this.drift,
    ]);
    u.uVanish!.set([vanish.x, vanish.y, frame.lean ?? 0, frame.ahead ?? 1]);
    u.uTone!.set([frame.hue ?? 0.66, frame.hueSpread ?? 0.3, frame.dust ?? 1, frame.streams ?? 1]);
    u.uDrive!.set([drive.bass, drive.mid, drive.high, drive.level]);
    for (let band = 0; band < 16; band += 1) u[`uBands${band >> 2}`]![band & 3] = bandLevel(drive.bands, band, 16);
    for (let index = 0; index < KICK_COUNT; index += 1) {
      u.uKickAges![index] = this.kicks.ages[index]!;
      u.uKickPowers![index] = frame.still ? 0 : this.kicks.powers[index]!;
    }
    u.uBody!.set(body ? [body.x, body.y, body.scale, body.light] : [0, 0, 1, 0]);
    u.uPose!.set([body?.yaw ?? 0, body?.pitch ?? 0, body?.roll ?? 0, body?.gone ?? 0]);
    u.uClip!.set(
      clip ? [clip.x, clip.y, clip.x + clip.w, clip.y + clip.h] : [-FAR_AWAY, -FAR_AWAY, FAR_AWAY, FAR_AWAY],
    );
    (this.trail.uniforms as FloatUniforms).uVanish!.set([vanish.x, vanish.y, 0, 0]);
    this.current.geometry.instanceCount = Math.round(CURRENT_POINTS * frame.amount);
    this.body.geometry.instanceCount = Math.round(BODY_POINTS * frame.amount);
    this.body.visible = body !== undefined && body.light > 0.002 && body.scale > 0.5;
  }

  private writeComposite(frame: LightFieldFrame): void {
    const { width, height, hole, panels = [] } = frame;
    const u = this.composite.uniforms as FloatUniforms;
    u.uStage!.set([width, height, frame.seconds % 4096, 1 / textResolution()]);
    u.uTone!.set([frame.hue ?? 0.66, 0, 0, 0]);
    u.uHole!.set(hole ? [hole.x, hole.y, hole.x + hole.w, hole.y + hole.h] : [0, 0, 0, 0]);
    u.uGrade!.set([frame.exposure ?? 1.15, POINT_SHARE, TRAIL_SHARE, GLOW_SHARE]);
    const count = Math.min(MAX_PANELS, panels.length);
    u.uPanelCount![0] = count;
    for (let index = 0; index < count; index += 1) {
      const { x, y, w, h, frost, rim, lit = 0 } = panels[index]!;
      u.uPanels!.set([x, y, w, h], index * 4);
      u.uPanelLooks!.set([frost, rim, lit, 0], index * 4);
    }
    this.composite.update();
  }

  private draw(
    renderer: Renderer,
    frame: LightFieldFrame,
    size: { width: number; height: number },
    keep: number,
  ): void {
    if (this.view.destroyed) return;
    const { width, height } = frame;
    const targets = this.targetsFor(renderer, size);
    if (this.fluidDirty) {
      packHalfFloats(this.flow.cells, this.halves);
      this.fluidSource.update();
      this.fluidDirty = false;
    }
    const seconds = frame.seconds % 4096;
    const field = this.field.uniforms as FloatUniforms;
    field.uStage!.set([width, height, seconds, width / size.width]);
    this.field.update();
    this.render(renderer, [this.deep], targets.deep, width, height);
    this.render(renderer, [this.current, this.body], targets.light, width, height);

    const from = this.latest;
    const to = 1 - from;
    const trail = this.trail.uniforms as FloatUniforms;
    trail.uStage!.set([width, height, seconds, 1]);
    // What a steady light adds up to is the light itself, however long it lingers and however long a frame takes.
    trail.uTrail!.set([keep, 1 - keep, frame.still ? 0 : (frame.speed ?? 1) * frame.dt * 0.24, frame.dt * 2.2]);
    this.trail.update();
    const trailResources = this.trailStep.shader!.resources;
    trailResources.uLight = targets.light.source;
    trailResources.uBefore = targets.trails[from]!.source;
    this.render(renderer, [this.trailStep], targets.trails[to]!, width, height);
    this.latest = to;

    const [soft, spread] = targets.glow;
    const passes = [
      { source: targets.trails[to]!, target: spread, x: 1, y: 0 },
      { source: spread, target: soft, x: 0, y: 1 },
      { source: soft, target: spread, x: 2.6, y: 0 },
      { source: spread, target: soft, x: 0, y: 2.6 },
    ];
    passes.forEach(({ source, target, x, y }, index) => {
      const step = this.blurSteps[index]!;
      const blur = this.blurs[index]!;
      const u = blur.uniforms as FloatUniforms;
      u.uStage!.set([width, height, seconds, 1]);
      u.uBlur!.set([x / target.width, y / target.height, 0, 0]);
      blur.update();
      step.shader!.resources.uSource = source.source;
      this.render(renderer, [step], target, width, height);
    });

    const shown = this.view.shader!.resources;
    shown.uLight = targets.light.source;
    shown.uTrails = targets.trails[to]!.source;
    shown.uGlow = soft.source;
    shown.uDeep = targets.deep.source;
  }

  private render(
    renderer: Renderer,
    meshes: readonly Mesh<Geometry, Shader>[],
    target: RenderTexture,
    width: number,
    height: number,
  ): void {
    this.scaled.scale.set(target.width / width, target.height / height);
    for (const mesh of meshes) this.scaled.addChild(mesh);
    renderer.render({ container: this.host, target, clear: true, clearColor: [0, 0, 0, 1] });
    this.scaled.removeChildren();
  }

  private targetsFor(renderer: Renderer, { width, height }: { width: number; height: number }): Targets {
    const { targets } = this;
    if (targets && targets.light.width === width && targets.light.height === height) return targets;
    this.destroyTargets();
    // Without float targets (a few old GPUs under WebGL) the light clips a little earlier.
    const float =
      renderer.type === RendererType.WEBGPU || (renderer as WebGLRenderer).context.extensions.colorBufferFloat != null;
    const create = (w: number, h: number): RenderTexture =>
      RenderTexture.create({
        width: Math.max(8, Math.round(w)),
        height: Math.max(8, Math.round(h)),
        format: float ? 'rgba16float' : 'rgba8unorm',
        scaleMode: 'linear',
        resolution: 1,
        antialias: false,
      });
    const created: Targets = {
      light: create(width, height),
      trails: [create(width / 2, height / 2), create(width / 2, height / 2)],
      glow: [create(width / 4, height / 4), create(width / 4, height / 4)],
      deep: create(Math.min(512, width / 2), Math.min(512, width / 2) * (height / width)),
    };
    this.targets = created;
    for (const texture of [...created.trails, ...created.glow]) {
      renderer.render({ container: this.host, target: texture, clear: true, clearColor: [0, 0, 0, 1] });
    }
    return created;
  }

  private destroyTargets(): void {
    if (!this.targets) return;
    const { light, trails, glow, deep } = this.targets;
    // Nothing may still point at a texture that goes away.
    const blank = Texture.WHITE.source;
    Object.assign(this.trailStep.shader?.resources ?? {}, { uLight: blank, uBefore: blank });
    for (const step of this.blurSteps) Object.assign(step.shader?.resources ?? {}, { uSource: blank });
    Object.assign(this.view.shader?.resources ?? {}, { uLight: blank, uTrails: blank, uGlow: blank, uDeep: blank });
    for (const texture of [light, ...trails, ...glow, deep]) texture.destroy(true);
    this.targets = undefined;
  }

  /** Runs when the screen that owns {@link view} is destroyed. */
  private dispose(): void {
    this.destroyTargets();
    const clouds = [this.current.geometry, this.body.geometry];
    for (const mesh of [this.current, this.body, this.deep, this.trailStep, ...this.blurSteps]) {
      const { shader } = mesh;
      mesh.destroy();
      shader?.destroy();
    }
    this.view.shader?.destroy();
    for (const cloud of clouds) cloud.destroy(true);
    this.quad.destroy(true);
    this.fluidSource.destroy();
    this.host.destroy({ children: true });
  }
}

function createMesh(
  geometry: Geometry,
  glProgram: GlProgram,
  gpuProgram: GpuProgram,
  resources: Record<string, UniformGroup | TextureSource | TextureStyle>,
): Mesh<Geometry, Shader> {
  return new Mesh({ geometry, shader: new Shader({ glProgram, gpuProgram, resources }) });
}
