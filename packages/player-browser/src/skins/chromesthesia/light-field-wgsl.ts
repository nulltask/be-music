import { GpuProgram } from 'pixi.js';
import { SPECTRUM_STOPS, type LinearColor } from './color.ts';
import { MAX_PANELS, type LightFieldPrograms } from './light-field-glsl.ts';

/**
 * The light field's programs in WGSL, for a player rendering with WebGPU: line for line the GLSL programs in
 * `light-field-glsl.ts` (see the comments there for what each step does). Every texture is read at an explicit level,
 * which WGSL asks for in a vertex stage and inside a branch.
 */

const float = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value));
const vector = ([r, g, b]: LinearColor): string => `vec3<f32>(${float(r)}, ${float(g)}, ${float(b)})`;

const SPECTRUM_WGSL = `fn spectrum(at: f32) -> vec3<f32> {
  let t = clamp(at, 0.0, 1.0);
  var color = ${vector(SPECTRUM_STOPS[0]![1])};
${SPECTRUM_STOPS.slice(1)
  .map(
    ([at, color], index) =>
      `  color = mix(color, ${vector(color)}, smoothstep(${float(SPECTRUM_STOPS[index]![0])}, ${float(at)}, t));`,
  )
  .join('\n')}
  return color;
}`;

const PIXI_WGSL = /* wgsl */ `
struct GlobalUniforms {
  uProjectionMatrix: mat3x3<f32>,
  uWorldTransformMatrix: mat3x3<f32>,
  uWorldColorAlpha: vec4<f32>,
  uResolution: vec2<f32>,
}

struct LocalUniforms {
  uTransformMatrix: mat3x3<f32>,
  uColor: vec4<f32>,
  uRound: f32,
}

@group(0) @binding(0) var<uniform> globalUniforms: GlobalUniforms;
@group(1) @binding(0) var<uniform> localUniforms: LocalUniforms;
`;

const FIELD_WGSL = /* wgsl */ `
struct FieldUniforms {
  uStage: vec4<f32>,
  uFlow: vec4<f32>,
  uVanish: vec4<f32>,
  uTone: vec4<f32>,
  uDrive: vec4<f32>,
  uBands0: vec4<f32>,
  uBands1: vec4<f32>,
  uBands2: vec4<f32>,
  uBands3: vec4<f32>,
  uKickAges: vec4<f32>,
  uKickPowers: vec4<f32>,
  uBody: vec4<f32>,
  uPose: vec4<f32>,
  uClip: vec4<f32>,
}

@group(2) @binding(0) var<uniform> field: FieldUniforms;
`;

const POINT_WGSL = /* wgsl */ `
${PIXI_WGSL}
${FIELD_WGSL}
@group(2) @binding(1) var uFluid: texture_2d<f32>;
@group(2) @binding(2) var uFluidSampler: sampler;

const TAU: f32 = 6.2831853;

struct PointOut {
  @builtin(position) position: vec4<f32>,
  @location(0) local: vec2<f32>,
  @location(1) at: vec2<f32>,
  @location(2) @interpolate(flat) shape: vec2<f32>,
  @location(3) @interpolate(flat) light: vec3<f32>,
}

${SPECTRUM_WGSL}

fn wrap(value: f32, size: f32) -> f32 {
  return value - size * floor(value / size);
}

fn hash(n: f32) -> f32 {
  return fract(sin(n * 12.9898 + 4.1414) * 43758.5453);
}

fn bandLevel(index: f32) -> f32 {
  let band = i32(clamp(index, 0.0, 15.0));
  var bands = array<vec4<f32>, 4>(field.uBands0, field.uBands1, field.uBands2, field.uBands3);
  return bands[band / 4][band % 4];
}

fn throb(age: f32) -> f32 {
  return select((1.0 - exp(-age * 15.0)) * exp(-age * 3.1) * 1.6, 0.0, age <= 0.0);
}

fn kicked(delay: f32) -> f32 {
  return field.uKickPowers.x * throb(field.uKickAges.x - delay) + field.uKickPowers.y * throb(field.uKickAges.y - delay)
    + field.uKickPowers.z * throb(field.uKickAges.z - delay) + field.uKickPowers.w * throb(field.uKickAges.w - delay);
}

fn bell(seed: vec2<f32>) -> vec2<f32> {
  return sqrt(-2.0 * log(max(seed.x, 1e-4))) * vec2<f32>(cos(TAU * seed.y), sin(TAU * seed.y));
}

fn place(
  corner: vec2<f32>, home: vec2<f32>, streak: vec2<f32>, radius: f32, given: vec3<f32>, bokeh: f32,
) -> PointOut {
  let moved = textureSampleLevel(uFluid, uFluidSampler, home / field.uStage.xy, 0.0);
  let at = home + moved.xy;
  var light = given * (1.0 + 2.4 * moved.z);
  light = mix(light, spectrum(moved.w) * max(light.r, max(light.g, light.b)), clamp(moved.z * 0.55, 0.0, 0.7));
  let grown = max(radius, field.uStage.w * 0.8);
  let half_ = length(streak) * 0.5;
  var along = vec2<f32>(1.0, 0.0);
  if (half_ > 0.01) {
    along = streak / (half_ * 2.0);
  }
  let across = vec2<f32>(-along.y, along.x);
  let share = (radius * radius) / (grown * grown) * grown / (grown + half_);
  let world = at + along * corner.x * (grown + half_) + across * corner.y * grown;
  let matrix = globalUniforms.uProjectionMatrix * globalUniforms.uWorldTransformMatrix * localUniforms.uTransformMatrix;
  var out: PointOut;
  out.position = vec4<f32>((matrix * vec3<f32>(world, 1.0)).xy, 0.0, 1.0);
  out.local = vec2<f32>(corner.x * (grown + half_), corner.y * grown) / grown;
  out.at = world;
  out.shape = vec2<f32>(half_ / grown, bokeh);
  out.light = light * share;
  if (max(out.light.r, max(out.light.g, out.light.b)) < 0.0012) {
    out.position = vec4<f32>(2.0, 2.0, 0.0, 1.0);
  }
  return out;
}

@fragment
fn mainFragment(in: PointOut) -> @location(0) vec4<f32> {
  let d = length(vec2<f32>(max(abs(in.local.x) - in.shape.x, 0.0), in.local.y));
  if (d >= 1.0) {
    discard;
  }
  let glow = max(0.0, exp(-d * d * 4.6) - 0.01);
  let disc = 0.72 * (1.0 - smoothstep(0.1, 1.0, d));
  let inside = smoothstep(vec2<f32>(0.0), vec2<f32>(10.0), min(in.at - field.uClip.xy, field.uClip.zw - in.at));
  let along = in.local.x / (in.shape.x + 1.0);
  let comet = mix(1.0, 0.08 + 1.5 * pow(clamp(along * 0.5 + 0.5, 0.0, 1.0), 2.2), clamp(in.shape.x * 0.5, 0.0, 1.0));
  return vec4<f32>(in.light * mix(glow, disc, in.shape.y) * comet * inside.x * inside.y, 1.0);
}
`;

const CURRENT_WGSL = /* wgsl */ `
${POINT_WGSL}
const NEAR: f32 = 26.0;
const FAR: f32 = 1500.0;
const FOCAL: f32 = 330.0;
const FOCUS: f32 = 420.0;
const FISH: f32 = 340.0;

fn loopAt(school: f32, bearing: f32) -> vec3<f32> {
  return vec3<f32>(
    cos(bearing) * (470.0 + 150.0 * school),
    150.0 * sin(bearing * 1.7 + school * 2.4) - 40.0 + 90.0 * school,
    650.0 + 80.0 * school + 290.0 * sin(bearing),
  );
}

@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>, @location(1) aSeed: vec4<f32>) -> PointOut {
  let s = aSeed;
  let t = field.uStage.z;
  var world: vec3<f32>;
  var light: f32;
  var hue: f32;
  var size: f32;
  var depth: f32;
  var flown = 1.0;
  var pale = 0.0;
  if (s.w < 0.34) {
    let w = s.w / 0.34;
    depth = 1.0 - fract(s.z + field.uFlow.x);
    let z = mix(NEAR, FAR, depth);
    let home = (s.xy - 0.5) * vec2<f32>(1900.0, 1240.0);
    let swell = vec2<f32>(sin(home.y * 0.0036 + z * 0.0031 - t * 0.55), cos(home.x * 0.0031 + z * 0.0037 - t * 0.47)) * 46.0
      + vec2<f32>(sin(home.y * 0.011 + t * 0.71), cos(home.x * 0.012 - t * 0.63)) * 9.0;
    world = vec3<f32>(home + swell, z);
    let big = pow(w, 11.0);
    let twinkle = 0.62 + 0.38 * sin(t * (0.8 + 2.6 * hash(w)) + w * 50.0);
    light = field.uTone.z * (0.12 + 0.55 * pow(hash(w * 13.0), 3.0) + 2.4 * big) * twinkle * (1.0 + 0.8 * field.uDrive.z);
    let warm = step(0.93, hash(w * 17.0));
    hue = mix(field.uTone.x + (hash(w * 5.0) - 0.5) * field.uTone.y, 0.06 + 0.1 * hash(w * 3.0), warm);
    size = 0.55 + 1.7 * big + 0.45 * hash(w * 29.0);
  } else if (s.w < 0.47) {
    let w = (s.w - 0.34) / 0.13;
    let z = 1200.0;
    let spot = (s.xy * 1.16 - 0.08) * field.uStage.xy + (field.uVanish.xy - field.uStage.xy * 0.5) * 0.04;
    world = vec3<f32>((spot - field.uVanish.xy) * z / FOCAL, z);
    let magnitude = pow(s.z, 9.0);
    light = field.uTone.z * (0.16 + 0.5 * w * w + 3.4 * magnitude) * (0.8 + 0.2 * sin(t * (1.0 + 3.0 * w) + s.x * 90.0));
    hue = select(0.72, 0.1, w < 0.3);
    size = 0.75 + 1.1 * magnitude;
    depth = 0.5;
    flown = 0.0;
    pale = 0.78;
  } else if (s.w < 0.7) {
    let w = (s.w - 0.47) / 0.23;
    let index = floor(s.x * 2.0);
    let inside = fract(s.x * 2.0);
    depth = 1.0 - fract(s.y + field.uFlow.z * (1.0 + 0.13 * index));
    let z = mix(NEAR, FAR, depth);
    let side = index * 2.0 - 1.0;
    let level = bandLevel(2.0 + index * 7.0) * 0.6 + bandLevel(5.0 + index * 7.0) * 0.4;
    let phase = z * 0.0044 + index * 1.9;
    let path = vec2<f32>(side * 270.0 + 130.0 * sin(phase - t * 0.33) + 46.0 * sin(phase * 2.4 + t * 0.23),
      40.0 + 104.0 * cos(phase * 0.83 + t * 0.27));
    let turn = floor(inside * 3.0) * TAU / 3.0 + z * 0.011 - t * 0.9 + index;
    let loose = bell(vec2<f32>(s.z, w));
    let width = 20.0 + 40.0 * level;
    world = vec3<f32>(path + vec2<f32>(cos(turn), sin(turn)) * width + loose * (2.4 + 9.0 * level + 0.01 * z), z);
    light = field.uTone.w * (0.2 + 1.9 * level) * (0.25 + 0.75 * exp(-dot(loose, loose) * 0.7)) * (0.35 + 1.5 * pow(hash(s.y * 57.0), 5.0));
    hue = (2.0 + index * 7.0 + 3.0 * inside) / 15.0;
    size = 0.5 + 0.75 * pow(hash(s.y * 91.0), 3.0);
  } else {
    let w = (s.w - 0.7) / 0.3;
    let fish = floor(s.x * FISH);
    let school = wrap(fish, 2.0);
    let bearing = school * 2.6 + t * (0.21 - 0.05 * school) - hash(fish * 3.1) * 0.95;
    let on = loopAt(school, bearing);
    let ahead = normalize(loopAt(school, bearing + 0.02) - on);
    let side = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), ahead));
    let up = cross(ahead, side);
    let berth = bell(vec2<f32>(hash(fish * 7.3), hash(fish * 11.9))) * vec2<f32>(58.0, 36.0)
      * (0.8 + 0.25 * sin(t * 0.43 + school * 2.0) + 0.35 * field.uDrive.x);
    let reach = 12.0 + 9.0 * hash(fish * 5.7);
    let along = s.y * 2.0 - 1.0;
    let tail = 0.5 - 0.5 * along;
    let girth = select(
      0.3 * (-0.62 - along) * 2.6,
      0.24 * sqrt(max(0.0, 1.0 - along * along)) * (0.75 + 0.25 * along),
      along > -0.72,
    );
    let flick = 0.24 * tail * tail * sin(t * 8.0 + fish * 1.7 - tail * 2.6);
    world = on + side * berth.x + up * berth.y + ahead * (along * reach)
      + side * ((flick + girth * 0.4 * (w * 2.0 - 1.0)) * reach) + up * (girth * (s.z * 2.0 - 1.0) * reach);
    depth = (world.z - NEAR) / (FAR - NEAR);
    let flank = pow(abs(side.z), 5.0) * (0.6 + 0.4 * sin(fish * 2.3 + t * 1.1));
    let band = wrap(fish, 16.0);
    light = field.uTone.w * (0.22 + 0.75 * flank + 1.1 * bandLevel(band)) * (0.6 + 0.8 * hash(s.y * 77.0 + fish));
    hue = mix(field.uTone.x + 0.12 * (hash(fish * 2.9) - 0.5), band / 15.0, clamp(0.25 + bandLevel(band), 0.0, 0.8));
    size = 0.62;
    flown = 0.0;
    pale = 0.42 * flank;
  }
  let lean = field.uVanish.z * depth;
  let leant = vec2<f32>(cos(lean) * world.x - sin(lean) * world.y, sin(lean) * world.x + cos(lean) * world.y);
  let scale = FOCAL / world.z;
  let at = field.uVanish.xy + leant * scale;
  var streak = (at - field.uVanish.xy) * field.uFlow.y / world.z * flown;
  let longest = length(streak);
  if (longest > 90.0) {
    streak *= 90.0 / longest;
  }
  let blur = min(9.0, abs(1.0 / world.z - 1.0 / FOCUS) * 620.0) * flown;
  let sharp = size * (0.55 + 0.5 * min(scale, 3.0));
  let radius = sharp + blur * step(world.z, FOCUS) + blur * 0.25;
  var bokeh = smoothstep(2.2, 5.5, radius);
  light *= pow(sharp / radius, 1.55);
  bokeh *= 1.0 / (1.0 + 0.08 * longest);
  light *= (1.0 - smoothstep(0.84, 1.0, depth)) * smoothstep(0.0, 0.045, depth);
  let color = mix(spectrum(hue), vec3<f32>(0.72, 0.82, 1.0), pale);
  return place(aPosition, at, streak, radius * mix(1.7, 1.0, bokeh), color * light, bokeh);
}
`;

const MEDUSA_WGSL = /* wgsl */ `
${POINT_WGSL}
const ARMS: f32 = 5.0;
const STRANDS: f32 = 34.0;
const EYE: f32 = 3.9;

@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>, @location(1) aSeed: vec4<f32>) -> PointOut {
  let s = aSeed;
  let t = field.uStage.z;
  let spin = t * 0.16;
  var p: vec3<f32>;
  var light: f32;
  var hue: f32;
  var size = 1.0;
  if (s.w < 0.47) {
    let u = pow(s.x, 0.6);
    let arm = floor(s.y * ARMS);
    let across = fract(s.y * ARMS) * 2.0 - 1.0;
    let tight = sign(across) * pow(abs(across), 1.9);
    let theta = (arm + tight * 0.5) * TAU / ARMS + u * 2.5 + spin;
    let c = kicked(u * 0.1);
    let squeeze = c * 0.3 + 0.09 * (0.5 + 0.5 * sin(t * 1.15 - u * 1.4));
    let rise = u * 1.72;
    var ring = sin(rise) * (1.0 - squeeze * u * u) + (s.z - 0.5) * 0.05;
    ring *= 1.0 + 0.04 * u * u * u * cos(theta * 16.0 - spin * 16.0);
    p = vec3<f32>(cos(theta) * ring, -cos(rise) * (0.74 + 0.24 * squeeze), sin(theta) * ring);
    let place16 = fract((theta - spin) / TAU) * 16.0;
    let level = bandLevel(floor(place16));
    let offset = (fract(place16) - 0.5) * 3.0;
    let rib = exp(-offset * offset);
    let rim = smoothstep(0.86, 1.0, u);
    light = 0.16 + 0.62 * exp(-abs(across) * 3.6) + 1.9 * level * rib * u + 0.9 * c * (0.35 + u) + 0.7 * rim;
    light *= 0.45 + 1.5 * pow(hash(s.z * 37.0 + s.x), 3.0);
    hue = mix(0.66 - 0.26 * u, floor(place16) / 15.0, clamp(0.25 + 0.6 * level * rib, 0.0, 0.85));
    size = 0.55 + 0.6 * s.z * s.z;
  } else if (s.w < 0.61) {
    let arm = floor(s.y * ARMS);
    let loose = bell(vec2<f32>(fract(s.y * ARMS), s.z));
    let r = 1.12 + 1.75 * s.x * s.x;
    let theta = (arm + loose.x * 0.17) * TAU / ARMS + 2.5 + log(r) * 2.7 + spin / r;
    p = vec3<f32>(cos(theta) * r, 0.16 + 0.05 * loose.y * r + 0.07 * sin(theta * 2.0 + t * 0.7), sin(theta) * r);
    light = (0.42 * (1.0 - s.x) + 0.1) * (0.7 + 0.3 * sin(t * 2.0 + s.z * 60.0)) * (1.0 + 1.2 * field.uDrive.z);
    hue = 0.42 + 0.34 * s.x + 0.06 * loose.y;
    size = 0.7 + 0.9 * pow(hash(s.x * 71.0), 4.0);
  } else if (s.w < 0.93) {
    let strand = floor(s.x * STRANDS);
    let v = s.y;
    let kind = hash(strand * 1.7);
    let theta = strand / STRANDS * TAU + spin;
    let c = kicked(0.1 + v * 0.8);
    let reach = 1.0 + 1.9 * kind;
    let ring = (0.95 - 0.3 * kicked(0.1) * (1.0 - v)) * (1.0 - 0.46 * v) + 0.07 * c;
    p = vec3<f32>(cos(theta) * ring, 0.1 + v * reach * (1.0 - 0.1 * c), sin(theta) * ring);
    p.x += sin(v * 5.2 - t * 1.6 + strand * 1.3) * 0.17 * v + sin(t * 0.31) * 0.42 * v * v;
    p.z += cos(v * 4.4 - t * 1.4 + strand * 2.1) * 0.17 * v + cos(t * 0.27) * 0.3 * v * v;
    let loose = bell(vec2<f32>(s.z, fract(s.x * STRANDS)));
    let frill = select(0.011, 0.05, kind > 0.78);
    let drift = loose * frill * (1.0 + 1.6 * c) * (1.0 - 0.5 * v);
    p.x += drift.x;
    p.z += drift.y;
    let level = bandLevel(wrap(strand, 16.0));
    light = pow(1.0 - v, 1.3) * (0.36 + 0.85 * level) + 1.15 * c * (1.0 - v * 0.7);
    light *= 0.5 + 1.2 * pow(hash(s.z * 71.0 + v), 3.0);
    light *= select(1.0, 0.6, kind > 0.78);
    hue = mix(0.42 + 0.2 * kind, 0.86, v) - 0.36 * clamp(c, 0.0, 1.0) * (1.0 - v);
    size = 0.5 + 0.45 * s.z * s.z;
  } else {
    let petal = floor(s.x * 4.0);
    let loose = bell(vec2<f32>(fract(s.x * 4.0), s.y));
    let c = kicked(0.02);
    let facing = petal * TAU / 4.0 + spin * 1.4;
    let out_ = 0.17 + 0.07 * c + 0.05 * field.uDrive.x;
    let along = vec2<f32>(cos(facing), sin(facing));
    let flat_ = along * (out_ + loose.x * 0.07) + vec2<f32>(-along.y, along.x) * loose.y * 0.045;
    p = vec3<f32>(flat_.x, -0.24 - 0.5 * dot(flat_, flat_) - 0.05 * c + (s.z - 0.5) * 0.05, flat_.y);
    light = (0.3 + 1.3 * field.uDrive.x + 1.1 * c) * exp(-dot(loose, loose) * 0.35) * (0.4 + 1.2 * s.z * s.z);
    hue = 0.02 + 0.14 * s.z;
    size = 0.6;
  }
  let yaw = field.uPose.x;
  let pitch = field.uPose.y;
  let roll = field.uPose.z;
  var q = vec3<f32>(cos(yaw) * p.x + sin(yaw) * p.z, p.y, -sin(yaw) * p.x + cos(yaw) * p.z);
  q = vec3<f32>(q.x, cos(pitch) * q.y - sin(pitch) * q.z, sin(pitch) * q.y + cos(pitch) * q.z);
  q = vec3<f32>(cos(roll) * q.x - sin(roll) * q.y, sin(roll) * q.x + cos(roll) * q.y, q.z);
  let gone = field.uPose.w;
  let burst = gone * gone;
  q += normalize(q + vec3<f32>(0.0, 0.0, 0.001)) * burst * (1.2 + 5.0 * s.z);
  q.z -= burst * (1.0 + 4.0 * hash(s.x * 33.0));
  let away = EYE + q.z;
  let near = EYE / max(away, 0.2);
  let at = field.uBody.xy + q.xy * field.uBody.z * near;
  let streak = (at - field.uBody.xy) * gone * 0.16;
  let unit = field.uBody.z / 100.0;
  let sharp = size * unit * 0.62 * near;
  let radius = sharp + abs(q.z) * unit * 0.85 * near;
  let bokeh = smoothstep(2.4, 6.0, radius);
  light *= field.uBody.w * pow(sharp / radius, 1.45) * step(0.2, away) * (0.55 + 0.45 * clamp(near, 0.0, 1.6));
  return place(aPosition, at, streak, radius * mix(1.8, 1.0, bokeh), spectrum(hue) * light, bokeh);
}
`;

/** The full-stage quad's vertex stage; `stage` is the name of the uniform struct that holds `uStage`. */
const screenVertex = (stage: string): string => /* wgsl */ `
struct ScreenOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>) -> ScreenOut {
  let matrix = globalUniforms.uProjectionMatrix * globalUniforms.uWorldTransformMatrix * localUniforms.uTransformMatrix;
  let corner = aPosition * 0.5 + 0.5;
  var out: ScreenOut;
  out.position = vec4<f32>((matrix * vec3<f32>(corner * ${stage}.uStage.xy, 1.0)).xy, 0.0, 1.0);
  out.uv = corner;
  return out;
}
`;

const NOISE_WGSL = /* wgsl */ `
fn hash2(p: vec2<f32>) -> f32 {
  var q = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn noise(p: vec2<f32>) -> f32 {
  let cell = floor(p);
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash2(cell), hash2(cell + vec2<f32>(1.0, 0.0)), u.x),
    mix(hash2(cell + vec2<f32>(0.0, 1.0)), hash2(cell + vec2<f32>(1.0, 1.0)), u.x), u.y);
}

fn clouds(at: vec2<f32>) -> f32 {
  var p = at;
  var sum = 0.0;
  var share = 0.5;
  for (var octave = 0; octave < 4; octave += 1) {
    sum += share * noise(p);
    p = vec2<f32>(1.62 * p.x + 1.18 * p.y, -1.18 * p.x + 1.62 * p.y) + 3.7;
    share *= 0.5;
  }
  return sum;
}
`;

const DEEP_WGSL = /* wgsl */ `
${PIXI_WGSL}
${FIELD_WGSL}
${screenVertex('field')}
${SPECTRUM_WGSL}
${NOISE_WGSL}

@fragment
fn mainFragment(in: ScreenOut) -> @location(0) vec4<f32> {
  let t = field.uStage.z;
  let aspect = field.uStage.x / field.uStage.y;
  let p = (in.uv - 0.5) * vec2<f32>(aspect, 1.0);
  let centre = (field.uVanish.xy / field.uStage.xy - 0.5) * vec2<f32>(aspect, 1.0);
  var q = p - centre;
  q += 0.045 * vec2<f32>(sin(q.y * 3.1 - t * 0.36), cos(q.x * 2.7 - t * 0.31));
  let slow = t * 0.021;
  let warp = vec2<f32>(clouds(q * 1.5 + vec2<f32>(0.0, slow)), clouds(q * 1.5 + vec2<f32>(5.2, -slow * 0.8)));
  var color = vec3<f32>(0.0004, 0.0007, 0.002);
  let band = vec2<f32>(0.89 * p.x + 0.45 * p.y, 0.89 * p.y - 0.45 * p.x) + (warp - 0.5) * 0.22;
  let lane = clouds(band * vec2<f32>(2.1, 5.2) + 9.0);
  let haze = exp(-band.y * band.y * 11.0) * (1.0 - 0.86 * smoothstep(0.44, 0.66, lane));
  color += mix(spectrum(field.uTone.x), vec3<f32>(0.5, 0.52, 0.66), 0.45) * haze * (0.011 + 0.01 * field.uDrive.w);
  let cloud = clouds(q * 1.9 + warp * 2.3 + vec2<f32>(-slow * 0.9, slow * 0.5) - field.uFlow.w);
  let body = smoothstep(0.44, 0.88, cloud);
  color += spectrum(field.uTone.x + (warp.x - 0.5) * 0.9) * body * (0.012 + 0.038 * field.uDrive.w + 0.024 * field.uDrive.x);
  color += spectrum(0.02 + 0.3 * warp.y) * smoothstep(0.56, 0.95, warp.y * 0.6 + cloud * 0.55)
    * (0.007 + 0.05 * field.uDrive.x);
  let ahead = length(q * vec2<f32>(0.8, 1.1));
  color += spectrum(field.uTone.x + 0.12) * exp(-ahead * ahead * 9.0) * (0.01 + 0.042 * field.uDrive.w) * field.uVanish.w;
  return vec4<f32>(color, 1.0);
}
`;

const TRAIL_WGSL = /* wgsl */ `
${PIXI_WGSL}
struct TrailUniforms {
  uStage: vec4<f32>,
  uVanish: vec4<f32>,
  uTrail: vec4<f32>,
}

@group(2) @binding(0) var<uniform> trail: TrailUniforms;
@group(2) @binding(1) var uLight: texture_2d<f32>;
@group(2) @binding(2) var uLightSampler: sampler;
@group(2) @binding(3) var uBefore: texture_2d<f32>;
@group(2) @binding(4) var uBeforeSampler: sampler;
@group(2) @binding(5) var uFluid: texture_2d<f32>;
@group(2) @binding(6) var uFluidSampler: sampler;
${screenVertex('trail')}

fn beforeAt(uv: vec2<f32>) -> vec3<f32> {
  return textureSampleLevel(uBefore, uBeforeSampler, uv, 0.0).rgb;
}

fn lightAt(uv: vec2<f32>) -> vec3<f32> {
  return textureSampleLevel(uLight, uLightSampler, uv, 0.0).rgb;
}

@fragment
fn mainFragment(in: ScreenOut) -> @location(0) vec4<f32> {
  let stage = trail.uStage.xy;
  let texel = 1.0 / vec2<f32>(textureDimensions(uBefore));
  let moved = textureSampleLevel(uFluid, uFluidSampler, in.uv, 0.0);
  var origin = trail.uVanish.xy / stage;
  origin += (in.uv - origin) * (1.0 - trail.uTrail.z) - moved.xy / stage * trail.uTrail.w;
  var before = beforeAt(origin) * 0.6;
  before += (beforeAt(origin + vec2<f32>(texel.x, 0.0)) + beforeAt(origin - vec2<f32>(texel.x, 0.0))
    + beforeAt(origin + vec2<f32>(0.0, texel.y)) + beforeAt(origin - vec2<f32>(0.0, texel.y))) * 0.1;
  let quarter = texel * 0.25;
  let now = (lightAt(in.uv + quarter) + lightAt(in.uv - quarter)
    + lightAt(in.uv + vec2<f32>(quarter.x, -quarter.y)) + lightAt(in.uv + vec2<f32>(-quarter.x, quarter.y))) * 0.25;
  return vec4<f32>(min(before * trail.uTrail.x + now * trail.uTrail.y, vec3<f32>(24.0)), 1.0);
}
`;

const BLUR_WGSL = /* wgsl */ `
${PIXI_WGSL}
struct BlurUniforms {
  uStage: vec4<f32>,
  uBlur: vec4<f32>,
}

@group(2) @binding(0) var<uniform> blur: BlurUniforms;
@group(2) @binding(1) var uSource: texture_2d<f32>;
@group(2) @binding(2) var uSourceSampler: sampler;
${screenVertex('blur')}

fn sourceAt(uv: vec2<f32>) -> vec3<f32> {
  return textureSampleLevel(uSource, uSourceSampler, uv, 0.0).rgb;
}

@fragment
fn mainFragment(in: ScreenOut) -> @location(0) vec4<f32> {
  let a = blur.uBlur.xy * 1.3846;
  let b = blur.uBlur.xy * 3.2308;
  let c = blur.uBlur.xy * 5.0769;
  var sum = sourceAt(in.uv) * 0.1964;
  sum += (sourceAt(in.uv + a) + sourceAt(in.uv - a)) * 0.2969;
  sum += (sourceAt(in.uv + b) + sourceAt(in.uv - b)) * 0.0945;
  sum += (sourceAt(in.uv + c) + sourceAt(in.uv - c)) * 0.0104;
  return vec4<f32>(sum, 1.0);
}
`;

const SCENE_WGSL = /* wgsl */ `
${PIXI_WGSL}
const MAX_PANELS: i32 = ${MAX_PANELS};

struct SceneUniforms {
  uStage: vec4<f32>,
  uTone: vec4<f32>,
  uHole: vec4<f32>,
  uGrade: vec4<f32>,
  uPanelCount: vec4<f32>,
  uPanels: array<vec4<f32>, ${MAX_PANELS}>,
  uPanelLooks: array<vec4<f32>, ${MAX_PANELS}>,
}

@group(2) @binding(0) var<uniform> scene: SceneUniforms;
@group(2) @binding(1) var uLight: texture_2d<f32>;
@group(2) @binding(2) var uLightSampler: sampler;
@group(2) @binding(3) var uTrails: texture_2d<f32>;
@group(2) @binding(4) var uTrailsSampler: sampler;
@group(2) @binding(5) var uGlow: texture_2d<f32>;
@group(2) @binding(6) var uGlowSampler: sampler;
@group(2) @binding(7) var uDeep: texture_2d<f32>;
@group(2) @binding(8) var uDeepSampler: sampler;
@group(2) @binding(9) var uFluid: texture_2d<f32>;
@group(2) @binding(10) var uFluidSampler: sampler;
${screenVertex('scene')}
${SPECTRUM_WGSL}
${NOISE_WGSL}

@fragment
fn mainFragment(in: ScreenOut) -> @location(0) vec4<f32> {
  let at = in.uv * scene.uStage.xy;
  let hole = scene.uHole;
  if (at.x >= hole.x && at.y >= hole.y && at.x < hole.z && at.y < hole.w) {
    return vec4<f32>(0.0);
  }
  let texel = scene.uStage.w;
  var glass = 0.0;
  var rim = 0.0;
  var lit = 0.0;
  let count = min(i32(scene.uPanelCount.x), MAX_PANELS);
  for (var index = 0; index < count; index += 1) {
    let panel = scene.uPanels[index];
    let look = scene.uPanelLooks[index];
    let away = abs(at - (panel.xy + panel.zw * 0.5)) - panel.zw * 0.5;
    let d = max(away.x, away.y);
    let inside = clamp(0.5 - d / texel, 0.0, 1.0);
    if (inside <= 0.0) {
      continue;
    }
    glass = max(glass, inside * look.x);
    rim = max(rim, clamp(1.0 - abs(d + texel * 0.75) / texel, 0.0, 1.0) * look.y);
    lit = max(lit, look.z * inside);
  }
  let stirred = textureSampleLevel(uFluid, uFluidSampler, in.uv, 0.0);
  let soft = textureSampleLevel(uGlow, uGlowSampler, in.uv, 0.0).rgb;
  var color = textureSampleLevel(uDeep, uDeepSampler, in.uv, 0.0).rgb;
  color += textureSampleLevel(uTrails, uTrailsSampler, in.uv, 0.0).rgb * scene.uGrade.z * (1.0 - 0.6 * glass);
  color += soft * scene.uGrade.w;
  color += textureSampleLevel(uLight, uLightSampler, in.uv, 0.0).rgb * scene.uGrade.y * (1.0 - glass);
  color += spectrum(stirred.w) * stirred.z * 0.085;
  color = mix(color, color * vec3<f32>(0.12, 0.14, 0.18) + vec3<f32>(0.0030, 0.0046, 0.0086), glass);
  color += spectrum(scene.uTone.x) * (lit * 0.1 + rim * 0.2) + vec3<f32>(0.075, 0.09, 0.11) * rim;
  let toward = (in.uv - 0.5) * 2.0;
  color *= scene.uGrade.x * (1.0 - 0.42 * smoothstep(0.45, 2.0, dot(toward, toward)));
  let peak = max(color.r, max(color.g, max(color.b, 1e-5)));
  let rolled = 1.0 - exp(-peak);
  color = mix(color / peak * rolled, vec3<f32>(rolled), smoothstep(1.1, 6.0, peak) * 0.72);
  let encoded = mix(color * 12.92, 1.055 * pow(max(color, vec3<f32>(1e-6)), vec3<f32>(1.0 / 2.4)) - 0.055,
    step(vec3<f32>(0.0031308), color));
  let grain = hash2(in.position.xy + fract(scene.uStage.z) * 61.0) + hash2(in.position.yx + 17.0) - 1.0;
  let alpha = localUniforms.uColor.a * globalUniforms.uWorldColorAlpha.a;
  return vec4<f32>(clamp(encoded + grain / 255.0, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0) * alpha;
}
`;

let programs: LightFieldPrograms<GpuProgram> | undefined;

/** The light field's WebGPU programs, built once. */
export function lightFieldGPUPrograms(): LightFieldPrograms<GpuProgram> {
  const program = (source: string, name: string): GpuProgram =>
    GpuProgram.from({
      name: `chromesthesia-${name}`,
      vertex: { source, entryPoint: 'mainVertex' },
      fragment: { source, entryPoint: 'mainFragment' },
    });
  programs ??= {
    current: program(CURRENT_WGSL, 'current'),
    medusa: program(MEDUSA_WGSL, 'medusa'),
    deep: program(DEEP_WGSL, 'deep'),
    trail: program(TRAIL_WGSL, 'trail'),
    blur: program(BLUR_WGSL, 'blur'),
    scene: program(SCENE_WGSL, 'scene'),
  };
  return programs;
}
