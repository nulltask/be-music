import { GlProgram } from 'pixi.js';
import { SPECTRUM_STOPS, type LinearColor } from './color.ts';

/**
 * The light field's programs in GLSL, for a player rendering with WebGL. `light-field-wgsl.ts` holds the same programs
 * line for line in WGSL. What each one does:
 *
 * - `current` places the particles in flight: the dust the camera flies through, the stars behind it, the currents that
 *   run past, and the schools that swim between.
 * - `medusa` places the body of light: a bell with spiral arms, a disc of stars round it, and tentacles.
 * - `spark` is both programs' fragment stage: one soft point, sharp or out of focus.
 * - `deep` paints the sky behind the particles: a galaxy's band, and nebulae that heave like a slow sea.
 * - `trail` keeps the light the particles leave, carried along by the current while it fades.
 * - `blur` spreads the trail for the glow, one axis at a time.
 * - `scene` puts the layers together with the panels over them, and brings the light into the screen's range.
 *
 * All light is linear RGB until `scene` encodes it.
 */

/** Most panels one screen lays over the field. */
export const MAX_PANELS = 20;

const float = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value));
const vector = ([r, g, b]: LinearColor): string => `vec3(${float(r)}, ${float(g)}, ${float(b)})`;

/** The spectrum ({@link SPECTRUM_STOPS}) as a chain of eased mixes. */
const SPECTRUM_GLSL = `vec3 spectrum(float at) {
  float t = clamp(at, 0.0, 1.0);
  vec3 color = ${vector(SPECTRUM_STOPS[0]![1])};
${SPECTRUM_STOPS.slice(1)
  .map(
    ([at, color], index) =>
      `  color = mix(color, ${vector(color)}, smoothstep(${float(SPECTRUM_STOPS[index]![0])}, ${float(at)}, t));`,
  )
  .join('\n')}
  return color;
}`;

const FIELD_UNIFORMS_GLSL = `
uniform vec4 uStage;
uniform vec4 uFlow;
uniform vec4 uVanish;
uniform vec4 uTone;
uniform vec4 uDrive;
uniform vec4 uBands0;
uniform vec4 uBands1;
uniform vec4 uBands2;
uniform vec4 uBands3;
uniform vec4 uKickAges;
uniform vec4 uKickPowers;
uniform vec4 uBody;
uniform vec4 uPose;
uniform vec4 uClip;
`;

const POINT_VERTEX_GLSL = `#version 300 es
precision highp float;
const float TAU = 6.2831853;
in vec2 aPosition;
in vec4 aSeed;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform sampler2D uFluid;
${FIELD_UNIFORMS_GLSL}
out vec2 vLocal;
out vec2 vAt;
flat out float vHalf;
flat out float vBokeh;
flat out vec3 vLight;

${SPECTRUM_GLSL}

float hash(float n) {
  return fract(sin(n * 12.9898 + 4.1414) * 43758.5453);
}

float bandLevel(float index) {
  int band = int(clamp(index, 0.0, 15.0));
  vec4 four = band < 4 ? uBands0 : band < 8 ? uBands1 : band < 12 ? uBands2 : uBands3;
  return four[band % 4];
}

float throb(float age) {
  return age <= 0.0 ? 0.0 : (1.0 - exp(-age * 15.0)) * exp(-age * 3.1) * 1.6;
}

// The kicks as they reach a part of the body the wave takes \`delay\` seconds to get to.
float kicked(float delay) {
  return uKickPowers.x * throb(uKickAges.x - delay) + uKickPowers.y * throb(uKickAges.y - delay)
    + uKickPowers.z * throb(uKickAges.z - delay) + uKickPowers.w * throb(uKickAges.w - delay);
}

vec2 bell(vec2 seed) {
  return sqrt(-2.0 * log(max(seed.x, 1e-4))) * vec2(cos(TAU * seed.y), sin(TAU * seed.y));
}

// Lays the quad of one point: \`at\` its centre, \`streak\` the way it travels while the shutter is open, \`radius\` how
// far its light reaches, \`light\` how much it gives off, \`bokeh\` 0 for a point in focus and 1 for a disc.
void place(vec2 at, vec2 streak, float radius, vec3 light, float bokeh) {
  vec4 moved = textureLod(uFluid, at / uStage.xy, 0.0);
  at += moved.xy;
  light *= 1.0 + 2.4 * moved.z;
  light = mix(light, spectrum(moved.w) * max(light.r, max(light.g, light.b)), clamp(moved.z * 0.55, 0.0, 0.7));
  float grown = max(radius, uStage.w * 0.8);
  float half_ = length(streak) * 0.5;
  vec2 along = half_ > 0.01 ? streak / (half_ * 2.0) : vec2(1.0, 0.0);
  vec2 across = vec2(-along.y, along.x);
  // A point under a texel wide grows to one, and a streak spreads its light over its length: both give off what a round
  // point would.
  float share = (radius * radius) / (grown * grown) * grown / (grown + half_);
  vec2 world = at + along * aPosition.x * (grown + half_) + across * aPosition.y * grown;
  mat3 matrix = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((matrix * vec3(world, 1.0)).xy, 0.0, 1.0);
  vLocal = vec2(aPosition.x * (grown + half_), aPosition.y * grown) / grown;
  vHalf = half_ / grown;
  vAt = world;
  vBokeh = bokeh;
  vLight = light * share;
  if (max(vLight.r, max(vLight.g, vLight.b)) < 0.0012) gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
}
`;

const CURRENT_VERTEX_GLSL = `${POINT_VERTEX_GLSL}
const float NEAR = 26.0;
const float FAR = 1500.0;
const float FOCAL = 330.0;
const float FOCUS = 420.0;
const float FISH = 340.0;

// The way a school swims: a wide loop round the camera's path that never quite repeats.
vec3 loopAt(float school, float bearing) {
  return vec3(cos(bearing) * (470.0 + 150.0 * school), 150.0 * sin(bearing * 1.7 + school * 2.4) - 40.0 + 90.0 * school,
    650.0 + 80.0 * school + 290.0 * sin(bearing));
}

void main() {
  vec4 s = aSeed;
  float t = uStage.z;
  vec3 world;
  float light;
  float hue;
  float size;
  float depth;
  // How much of the flight shows as a streak, and how near white the point is.
  float flown = 1.0;
  float pale = 0.0;
  if (s.w < 0.34) {
    // Dust, spread through all of space and lifted by one long swell after another; a few grains are big and warm.
    float w = s.w / 0.34;
    depth = 1.0 - fract(s.z + uFlow.x);
    float z = mix(NEAR, FAR, depth);
    vec2 home = (s.xy - 0.5) * vec2(1900.0, 1240.0);
    vec2 swell = vec2(sin(home.y * 0.0036 + z * 0.0031 - t * 0.55), cos(home.x * 0.0031 + z * 0.0037 - t * 0.47)) * 46.0
      + vec2(sin(home.y * 0.011 + t * 0.71), cos(home.x * 0.012 - t * 0.63)) * 9.0;
    world = vec3(home + swell, z);
    float big = pow(w, 11.0);
    float twinkle = 0.62 + 0.38 * sin(t * (0.8 + 2.6 * hash(w)) + w * 50.0);
    light = uTone.z * (0.12 + 0.55 * pow(hash(w * 13.0), 3.0) + 2.4 * big) * twinkle * (1.0 + 0.8 * uDrive.z);
    float warm = step(0.93, hash(w * 17.0));
    hue = mix(uTone.x + (hash(w * 5.0) - 0.5) * uTone.y, 0.06 + 0.1 * hash(w * 3.0), warm);
    size = 0.55 + 1.7 * big + 0.45 * hash(w * 29.0);
  } else if (s.w < 0.47) {
    // The stars, too far away to move: most at the edge of sight, a few bright.
    float w = (s.w - 0.34) / 0.13;
    float z = 1200.0;
    vec2 spot = (s.xy * 1.16 - 0.08) * uStage.xy + (uVanish.xy - uStage.xy * 0.5) * 0.04;
    world = vec3((spot - uVanish.xy) * z / FOCAL, z);
    float magnitude = pow(s.z, 9.0);
    light = uTone.z * (0.16 + 0.5 * w * w + 3.4 * magnitude) * (0.8 + 0.2 * sin(t * (1.0 + 3.0 * w) + s.x * 90.0));
    hue = w < 0.3 ? 0.1 : 0.72;
    size = 0.75 + 1.1 * magnitude;
    depth = 0.5;
    flown = 0.0;
    pale = 0.78;
  } else if (s.w < 0.7) {
    // Two currents, each three strands wound round a path that wanders past the camera.
    float w = (s.w - 0.47) / 0.23;
    float index = floor(s.x * 2.0);
    float inside = fract(s.x * 2.0);
    depth = 1.0 - fract(s.y + uFlow.z * (1.0 + 0.13 * index));
    float z = mix(NEAR, FAR, depth);
    float side = index * 2.0 - 1.0;
    float level = bandLevel(2.0 + index * 7.0) * 0.6 + bandLevel(5.0 + index * 7.0) * 0.4;
    float phase = z * 0.0044 + index * 1.9;
    vec2 path = vec2(side * 270.0 + 130.0 * sin(phase - t * 0.33) + 46.0 * sin(phase * 2.4 + t * 0.23),
      40.0 + 104.0 * cos(phase * 0.83 + t * 0.27));
    float turn = floor(inside * 3.0) * TAU / 3.0 + z * 0.011 - t * 0.9 + index;
    vec2 loose = bell(vec2(s.z, w));
    float width = 20.0 + 40.0 * level;
    world = vec3(path + vec2(cos(turn), sin(turn)) * width + loose * (2.4 + 9.0 * level + 0.01 * z), z);
    light = uTone.w * (0.2 + 1.9 * level) * (0.25 + 0.75 * exp(-dot(loose, loose) * 0.7)) * (0.35 + 1.5 * pow(hash(s.y * 57.0), 5.0));
    hue = (2.0 + index * 7.0 + 3.0 * inside) / 15.0;
    size = 0.5 + 0.75 * pow(hash(s.y * 91.0), 3.0);
  } else {
    // Two schools. A fish is a dart of points; it swims where the ones before it swam, so a turn runs down the school.
    float w = (s.w - 0.7) / 0.3;
    float fish = floor(s.x * FISH);
    float school = mod(fish, 2.0);
    float bearing = school * 2.6 + t * (0.21 - 0.05 * school) - hash(fish * 3.1) * 0.95;
    vec3 on = loopAt(school, bearing);
    vec3 ahead = normalize(loopAt(school, bearing + 0.02) - on);
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), ahead));
    vec3 up = cross(ahead, side);
    // They close up and spread again as they go, and the bass makes them start.
    vec2 berth = bell(vec2(hash(fish * 7.3), hash(fish * 11.9))) * vec2(58.0, 36.0)
      * (0.8 + 0.25 * sin(t * 0.43 + school * 2.0) + 0.35 * uDrive.x);
    float reach = 12.0 + 9.0 * hash(fish * 5.7);
    float along = s.y * 2.0 - 1.0;
    float tail = 0.5 - 0.5 * along;
    float girth = along > -0.72 ? 0.24 * sqrt(max(0.0, 1.0 - along * along)) * (0.75 + 0.25 * along) : 0.3 * (-0.62 - along) * 2.6;
    float flick = 0.24 * tail * tail * sin(t * 8.0 + fish * 1.7 - tail * 2.6);
    world = on + side * berth.x + up * berth.y + ahead * (along * reach)
      + side * ((flick + girth * 0.4 * (w * 2.0 - 1.0)) * reach) + up * (girth * (s.z * 2.0 - 1.0) * reach);
    depth = (world.z - NEAR) / (FAR - NEAR);
    // Side on, its flank throws the light back: a turning school flashes.
    float flank = pow(abs(side.z), 5.0) * (0.6 + 0.4 * sin(fish * 2.3 + t * 1.1));
    float band = mod(fish, 16.0);
    light = uTone.w * (0.22 + 0.75 * flank + 1.1 * bandLevel(band)) * (0.6 + 0.8 * hash(s.y * 77.0 + fish));
    hue = mix(uTone.x + 0.12 * (hash(fish * 2.9) - 0.5), band / 15.0, clamp(0.25 + bandLevel(band), 0.0, 0.8));
    size = 0.62;
    flown = 0.0;
    pale = 0.42 * flank;
  }
  // The camera leans into its turns.
  float lean = uVanish.z * depth;
  world.xy = vec2(cos(lean) * world.x - sin(lean) * world.y, sin(lean) * world.x + cos(lean) * world.y);
  float scale = FOCAL / world.z;
  vec2 at = uVanish.xy + world.xy * scale;
  vec2 streak = (at - uVanish.xy) * uFlow.y / world.z * flown;
  float longest = length(streak);
  if (longest > 90.0) streak *= 90.0 / longest;
  float blur = min(9.0, abs(1.0 / world.z - 1.0 / FOCUS) * 620.0) * flown;
  float sharp = size * (0.55 + 0.5 * min(scale, 3.0));
  float radius = sharp + blur * step(world.z, FOCUS) + blur * 0.25;
  float bokeh = smoothstep(2.2, 5.5, radius);
  light *= pow(sharp / radius, 1.55);
  bokeh *= 1.0 / (1.0 + 0.08 * longest);
  light *= (1.0 - smoothstep(0.84, 1.0, depth)) * smoothstep(0.0, 0.045, depth);
  vec3 color = mix(spectrum(hue), vec3(0.72, 0.82, 1.0), pale);
  place(at, streak, radius * mix(1.7, 1.0, bokeh), color * light, bokeh);
}
`;

const MEDUSA_VERTEX_GLSL = `${POINT_VERTEX_GLSL}
const float ARMS = 5.0;
const float STRANDS = 34.0;
const float EYE = 3.9;

void main() {
  vec4 s = aSeed;
  float t = uStage.z;
  float spin = t * 0.16;
  vec3 p;
  float light;
  float hue;
  float size = 1.0;
  if (s.w < 0.47) {
    // The bell: points gathered on spiral arms that run from its crown to its rim, lit by the band they lie on.
    float u = pow(s.x, 0.6);
    float arm = floor(s.y * ARMS);
    float across = fract(s.y * ARMS) * 2.0 - 1.0;
    float tight = sign(across) * pow(abs(across), 1.9);
    float theta = (arm + tight * 0.5) * TAU / ARMS + u * 2.5 + spin;
    float c = kicked(u * 0.1);
    float squeeze = c * 0.3 + 0.09 * (0.5 + 0.5 * sin(t * 1.15 - u * 1.4));
    float rise = u * 1.72;
    float ring = sin(rise) * (1.0 - squeeze * u * u) + (s.z - 0.5) * 0.05;
    ring *= 1.0 + 0.04 * u * u * u * cos(theta * 16.0 - spin * 16.0);
    p = vec3(cos(theta) * ring, -cos(rise) * (0.74 + 0.24 * squeeze), sin(theta) * ring);
    float place16 = fract((theta - spin) / TAU) * 16.0;
    float level = bandLevel(floor(place16));
    float rib = exp(-pow((fract(place16) - 0.5) * 3.0, 2.0));
    float rim = smoothstep(0.86, 1.0, u);
    light = 0.16 + 0.62 * exp(-abs(across) * 3.6) + 1.9 * level * rib * u + 0.9 * c * (0.35 + u) + 0.7 * rim;
    light *= 0.45 + 1.5 * pow(hash(s.z * 37.0 + s.x), 3.0);
    hue = mix(0.66 - 0.26 * u, floor(place16) / 15.0, clamp(0.25 + 0.6 * level * rib, 0.0, 0.85));
    size = 0.55 + 0.6 * s.z * s.z;
  } else if (s.w < 0.61) {
    // The disc of stars the bell floats in, wound the same way.
    float arm = floor(s.y * ARMS);
    vec2 loose = bell(vec2(fract(s.y * ARMS), s.z));
    float r = 1.12 + 1.75 * s.x * s.x;
    float theta = (arm + loose.x * 0.17) * TAU / ARMS + 2.5 + log(r) * 2.7 + spin / r;
    p = vec3(cos(theta) * r, 0.16 + 0.05 * loose.y * r + 0.07 * sin(theta * 2.0 + t * 0.7), sin(theta) * r);
    light = (0.42 * (1.0 - s.x) + 0.1) * (0.7 + 0.3 * sin(t * 2.0 + s.z * 60.0)) * (1.0 + 1.2 * uDrive.z);
    hue = 0.42 + 0.34 * s.x + 0.06 * loose.y;
    size = 0.7 + 0.9 * pow(hash(s.x * 71.0), 4.0);
  } else if (s.w < 0.93) {
    // Tentacles: each kick runs down them after the bell has made it.
    float strand = floor(s.x * STRANDS);
    float v = s.y;
    float kind = hash(strand * 1.7);
    float theta = strand / STRANDS * TAU + spin;
    float c = kicked(0.1 + v * 0.8);
    float reach = 1.0 + 1.9 * kind;
    float ring = (0.95 - 0.3 * kicked(0.1) * (1.0 - v)) * (1.0 - 0.46 * v) + 0.07 * c;
    p = vec3(cos(theta) * ring, 0.1 + v * reach * (1.0 - 0.1 * c), sin(theta) * ring);
    p.x += sin(v * 5.2 - t * 1.6 + strand * 1.3) * 0.17 * v + sin(t * 0.31) * 0.42 * v * v;
    p.z += cos(v * 4.4 - t * 1.4 + strand * 2.1) * 0.17 * v + cos(t * 0.27) * 0.3 * v * v;
    vec2 loose = bell(vec2(s.z, fract(s.x * STRANDS)));
    float frill = kind > 0.78 ? 0.05 : 0.011;
    p.xz += loose * frill * (1.0 + 1.6 * c) * (1.0 - 0.5 * v);
    float level = bandLevel(mod(strand, 16.0));
    light = pow(1.0 - v, 1.3) * (0.36 + 0.85 * level) + 1.15 * c * (1.0 - v * 0.7);
    light *= 0.5 + 1.2 * pow(hash(s.z * 71.0 + v), 3.0);
    light *= kind > 0.78 ? 0.6 : 1.0;
    hue = mix(0.42 + 0.2 * kind, 0.86, v) - 0.36 * clamp(c, 0.0, 1.0) * (1.0 - v);
    size = 0.5 + 0.45 * s.z * s.z;
  } else {
    // The heart: four warm petals under the crown that open with the bass.
    float petal = floor(s.x * 4.0);
    vec2 loose = bell(vec2(fract(s.x * 4.0), s.y));
    float c = kicked(0.02);
    float facing = petal * TAU / 4.0 + spin * 1.4;
    float out_ = 0.17 + 0.07 * c + 0.05 * uDrive.x;
    vec2 along = vec2(cos(facing), sin(facing));
    vec2 flat_ = along * (out_ + loose.x * 0.07) + vec2(-along.y, along.x) * loose.y * 0.045;
    p = vec3(flat_.x, -0.24 - 0.5 * dot(flat_, flat_) - 0.05 * c + (s.z - 0.5) * 0.05, flat_.y);
    light = (0.3 + 1.3 * uDrive.x + 1.1 * c) * exp(-dot(loose, loose) * 0.35) * (0.4 + 1.2 * s.z * s.z);
    hue = 0.02 + 0.14 * s.z;
    size = 0.6;
  }
  float yaw = uPose.x;
  float pitch = uPose.y;
  vec3 q = vec3(cos(yaw) * p.x + sin(yaw) * p.z, p.y, -sin(yaw) * p.x + cos(yaw) * p.z);
  q = vec3(q.x, cos(pitch) * q.y - sin(pitch) * q.z, sin(pitch) * q.y + cos(pitch) * q.z);
  q.xy = vec2(cos(uPose.z) * q.x - sin(uPose.z) * q.y, sin(uPose.z) * q.x + cos(uPose.z) * q.y);
  // Leaving, the body lets go of its points: they fly outward past the camera.
  float gone = uPose.w;
  float burst = gone * gone;
  q += normalize(q + vec3(0.0, 0.0, 0.001)) * burst * (1.2 + 5.0 * s.z);
  q.z -= burst * (1.0 + 4.0 * hash(s.x * 33.0));
  float away = EYE + q.z;
  float near = EYE / max(away, 0.2);
  vec2 at = uBody.xy + q.xy * uBody.z * near;
  vec2 streak = (at - uBody.xy) * gone * 0.16;
  float unit = uBody.z / 100.0;
  float sharp = size * unit * 0.62 * near;
  float radius = sharp + abs(q.z) * unit * 0.85 * near;
  float bokeh = smoothstep(2.4, 6.0, radius);
  light *= uBody.w * pow(sharp / radius, 1.45) * step(0.2, away) * (0.55 + 0.45 * clamp(near, 0.0, 1.6));
  place(at, streak, radius * mix(1.8, 1.0, bokeh), spectrum(hue) * light, bokeh);
}
`;

const SPARK_FRAGMENT_GLSL = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec2 vAt;
flat in float vHalf;
flat in float vBokeh;
flat in vec3 vLight;
uniform vec4 uClip;
out vec4 finalColor;

void main() {
  float d = length(vec2(max(abs(vLocal.x) - vHalf, 0.0), vLocal.y));
  if (d >= 1.0) discard;
  float glow = max(0.0, exp(-d * d * 4.6) - 0.01);
  // Out of focus, a point is a soft spot with no edge to it.
  float disc = 0.72 * (1.0 - smoothstep(0.1, 1.0, d));
  vec2 inside = smoothstep(vec2(0.0), vec2(10.0), min(vAt - uClip.xy, uClip.zw - vAt));
  // A streak is a comet: brightest at its head, which flies outward.
  float along = vLocal.x / (vHalf + 1.0);
  float comet = mix(1.0, 0.08 + 1.5 * pow(clamp(along * 0.5 + 0.5, 0.0, 1.0), 2.2), clamp(vHalf * 0.5, 0.0, 1.0));
  finalColor = vec4(vLight * mix(glow, disc, vBokeh) * comet * inside.x * inside.y, 1.0);
}
`;

const SCREEN_VERTEX_GLSL = `#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uStage;
out vec2 vUV;

void main() {
  mat3 matrix = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  vec2 corner = aPosition * 0.5 + 0.5;
  gl_Position = vec4((matrix * vec3(corner * uStage.xy, 1.0)).xy, 0.0, 1.0);
  vUV = corner;
}
`;

const NOISE_GLSL = `
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash2(cell), hash2(cell + vec2(1.0, 0.0)), u.x),
    mix(hash2(cell + vec2(0.0, 1.0)), hash2(cell + vec2(1.0, 1.0)), u.x), u.y);
}

float clouds(vec2 p) {
  float sum = 0.0;
  float share = 0.5;
  for (int octave = 0; octave < 4; octave += 1) {
    sum += share * noise(p);
    p = vec2(1.62 * p.x + 1.18 * p.y, -1.18 * p.x + 1.62 * p.y) + 3.7;
    share *= 0.5;
  }
  return sum;
}
`;

const DEEP_FRAGMENT_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
${FIELD_UNIFORMS_GLSL}
out vec4 finalColor;
${SPECTRUM_GLSL}
${NOISE_GLSL}

void main() {
  float t = uStage.z;
  float aspect = uStage.x / uStage.y;
  vec2 p = (vUV - 0.5) * vec2(aspect, 1.0);
  vec2 centre = (uVanish.xy / uStage.xy - 0.5) * vec2(aspect, 1.0);
  vec2 q = p - centre;
  // The whole sky heaves in slow swells.
  q += 0.045 * vec2(sin(q.y * 3.1 - t * 0.36), cos(q.x * 2.7 - t * 0.31));
  float slow = t * 0.021;
  vec2 warp = vec2(clouds(q * 1.5 + vec2(0.0, slow)), clouds(q * 1.5 + vec2(5.2, -slow * 0.8)));
  vec3 color = vec3(0.0004, 0.0007, 0.002);
  // A galaxy seen from inside: a band of stars too many to tell apart, split by its own dust.
  vec2 band = vec2(0.89 * p.x + 0.45 * p.y, 0.89 * p.y - 0.45 * p.x) + (warp - 0.5) * 0.22;
  float lane = clouds(band * vec2(2.1, 5.2) + 9.0);
  float haze = exp(-band.y * band.y * 11.0) * (1.0 - 0.86 * smoothstep(0.44, 0.66, lane));
  color += mix(spectrum(uTone.x), vec3(0.5, 0.52, 0.66), 0.45) * haze * (0.011 + 0.01 * uDrive.w);
  // Nebulae, drifting out of the distance.
  float cloud = clouds(q * 1.9 + warp * 2.3 + vec2(-slow * 0.9, slow * 0.5) - uFlow.w);
  float body = smoothstep(0.44, 0.88, cloud);
  color += spectrum(uTone.x + (warp.x - 0.5) * 0.9) * body * (0.012 + 0.038 * uDrive.w + 0.024 * uDrive.x);
  color += spectrum(0.02 + 0.3 * warp.y) * smoothstep(0.56, 0.95, warp.y * 0.6 + cloud * 0.55)
    * (0.007 + 0.05 * uDrive.x);
  // Light at the end of the way.
  float ahead = length(q * vec2(0.8, 1.1));
  color += spectrum(uTone.x + 0.12) * exp(-ahead * ahead * 9.0) * (0.01 + 0.042 * uDrive.w) * uVanish.w;
  finalColor = vec4(color, 1.0);
}
`;

const TRAIL_FRAGMENT_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uLight;
uniform sampler2D uBefore;
uniform sampler2D uFluid;
uniform vec4 uStage;
uniform vec4 uVanish;
uniform vec4 uTrail;
out vec4 finalColor;

void main() {
  vec2 stage = uStage.xy;
  vec2 texel = 1.0 / vec2(textureSize(uBefore, 0));
  // Light left behind drifts outward with the flight, and along with whatever stirs the current.
  vec4 moved = texture(uFluid, vUV);
  vec2 from = uVanish.xy / stage;
  from += (vUV - from) * (1.0 - uTrail.z) - moved.xy / stage * uTrail.w;
  vec3 before = texture(uBefore, from).rgb * 0.6;
  before += (texture(uBefore, from + vec2(texel.x, 0.0)).rgb + texture(uBefore, from - vec2(texel.x, 0.0)).rgb
    + texture(uBefore, from + vec2(0.0, texel.y)).rgb + texture(uBefore, from - vec2(0.0, texel.y)).rgb) * 0.1;
  vec2 quarter = texel * 0.25;
  vec3 now = (texture(uLight, vUV + quarter).rgb + texture(uLight, vUV - quarter).rgb
    + texture(uLight, vUV + vec2(quarter.x, -quarter.y)).rgb + texture(uLight, vUV + vec2(-quarter.x, quarter.y)).rgb)
    * 0.25;
  finalColor = vec4(min(before * uTrail.x + now * uTrail.y, vec3(24.0)), 1.0);
}
`;

const BLUR_FRAGMENT_GLSL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSource;
uniform vec4 uBlur;
out vec4 finalColor;

void main() {
  vec2 a = uBlur.xy * 1.3846;
  vec2 b = uBlur.xy * 3.2308;
  vec2 c = uBlur.xy * 5.0769;
  vec3 sum = texture(uSource, vUV).rgb * 0.1964;
  sum += (texture(uSource, vUV + a).rgb + texture(uSource, vUV - a).rgb) * 0.2969;
  sum += (texture(uSource, vUV + b).rgb + texture(uSource, vUV - b).rgb) * 0.0945;
  sum += (texture(uSource, vUV + c).rgb + texture(uSource, vUV - c).rgb) * 0.0104;
  finalColor = vec4(sum, 1.0);
}
`;

const SCENE_FRAGMENT_GLSL = `#version 300 es
precision highp float;
const int MAX_PANELS = ${MAX_PANELS};
in vec2 vUV;
uniform sampler2D uLight;
uniform sampler2D uTrails;
uniform sampler2D uGlow;
uniform sampler2D uDeep;
uniform sampler2D uFluid;
uniform vec4 uStage;
uniform vec4 uTone;
uniform vec4 uHole;
uniform vec4 uGrade;
uniform vec4 uPanelCount;
uniform vec4 uPanels[MAX_PANELS];
uniform vec4 uPanelLooks[MAX_PANELS];
uniform vec4 uColor;
uniform vec4 uWorldColorAlpha;
out vec4 finalColor;
${SPECTRUM_GLSL}
${NOISE_GLSL}

void main() {
  vec2 at = vUV * uStage.xy;
  if (at.x >= uHole.x && at.y >= uHole.y && at.x < uHole.z && at.y < uHole.w) {
    // The BGA shows here.
    finalColor = vec4(0.0);
    return;
  }
  float texel = uStage.w;
  float glass = 0.0;
  float rim = 0.0;
  float lit = 0.0;
  int count = int(uPanelCount.x);
  for (int index = 0; index < MAX_PANELS; index += 1) {
    if (index >= count) break;
    vec4 panel = uPanels[index];
    vec4 look = uPanelLooks[index];
    vec2 away = abs(at - (panel.xy + panel.zw * 0.5)) - panel.zw * 0.5;
    float d = max(away.x, away.y);
    float inside = clamp(0.5 - d / texel, 0.0, 1.0);
    if (inside <= 0.0) continue;
    glass = max(glass, inside * look.x);
    // One hairline round the slab, just inside its edge.
    rim = max(rim, clamp(1.0 - abs(d + texel * 0.75) / texel, 0.0, 1.0) * look.y);
    lit = max(lit, look.z * inside);
  }
  vec4 stirred = texture(uFluid, vUV);
  vec3 soft = texture(uGlow, vUV).rgb;
  vec3 color = texture(uDeep, vUV).rgb;
  color += texture(uTrails, vUV).rgb * uGrade.z * (1.0 - 0.6 * glass);
  color += soft * uGrade.w;
  color += texture(uLight, vUV).rgb * uGrade.y * (1.0 - glass);
  color += spectrum(stirred.w) * stirred.z * 0.085;
  // A slab is solid: figures stand on a dark that hardly changes, with only a breath of the light behind it.
  color = mix(color, color * vec3(0.12, 0.14, 0.18) + vec3(0.0030, 0.0046, 0.0086), glass);
  color += spectrum(uTone.x) * (lit * 0.1 + rim * 0.2) + vec3(0.075, 0.09, 0.11) * rim;
  // The corners fall off into the dark.
  vec2 corner = (vUV - 0.5) * 2.0;
  color *= uGrade.x * (1.0 - 0.42 * smoothstep(0.45, 2.0, dot(corner, corner)));
  // Bright light rolls off by its strongest channel, so it keeps its colour; only a very hot core goes white.
  float peak = max(color.r, max(color.g, max(color.b, 1e-5)));
  float rolled = 1.0 - exp(-peak);
  vec3 kept = color / peak * rolled;
  color = mix(kept, vec3(rolled), smoothstep(1.1, 6.0, peak) * 0.72);
  vec3 encoded = mix(color * 12.92, 1.055 * pow(max(color, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, color));
  // Half a step of noise hides the 8-bit steps of the slow gradients.
  float grain = hash2(gl_FragCoord.xy + fract(uStage.z) * 61.0) + hash2(gl_FragCoord.yx + 17.0) - 1.0;
  float alpha = uColor.a * uWorldColorAlpha.a;
  finalColor = vec4(clamp(encoded + grain / 255.0, 0.0, 1.0), 1.0) * alpha;
}
`;

/** The light field's programs, by what they draw. */
export type LightFieldPrograms<Program> = Readonly<
  Record<'current' | 'medusa' | 'deep' | 'trail' | 'blur' | 'scene', Program>
>;

let programs: LightFieldPrograms<GlProgram> | undefined;

/** The light field's WebGL programs, compiled once. */
export function lightFieldGLPrograms(): LightFieldPrograms<GlProgram> {
  const program = (vertex: string, fragment: string, name: string): GlProgram =>
    GlProgram.from({ vertex, fragment, name: `chromesthesia-${name}`, preferredFragmentPrecision: 'highp' });
  programs ??= {
    current: program(CURRENT_VERTEX_GLSL, SPARK_FRAGMENT_GLSL, 'current'),
    medusa: program(MEDUSA_VERTEX_GLSL, SPARK_FRAGMENT_GLSL, 'medusa'),
    deep: program(SCREEN_VERTEX_GLSL, DEEP_FRAGMENT_GLSL, 'deep'),
    trail: program(SCREEN_VERTEX_GLSL, TRAIL_FRAGMENT_GLSL, 'trail'),
    blur: program(SCREEN_VERTEX_GLSL, BLUR_FRAGMENT_GLSL, 'blur'),
    scene: program(SCREEN_VERTEX_GLSL, SCENE_FRAGMENT_GLSL, 'scene'),
  };
  return programs;
}
