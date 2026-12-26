import { GlProgram, GpuProgram, Shader, UniformGroup, type TextureSource } from 'pixi.js';

/**
 * What beatoraja's `distance_field` shader draws: the letters where the page's alpha reaches one half, an outline around
 * them from `x` of `uField` on, and under both the same letters moved by `zw`, `y` wide at their edges.
 */
const FRAGMENT_GLSL = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uTextColor;
uniform vec4 uOutlineColor;
uniform vec4 uShadowColor;
uniform vec4 uField;
uniform vec4 uColor;
uniform vec4 uWorldColorAlpha;
const float SMOOTHING = 1.0 / 16.0;

void main() {
  float distance = texture(uTexture, vUV).a;
  vec4 color = mix(uOutlineColor, uTextColor, smoothstep(0.5 - SMOOTHING, 0.5 + SMOOTHING, distance));
  color.a *= smoothstep(uField.x - SMOOTHING, uField.x + SMOOTHING, distance);
  float shade = texture(uTexture, vUV - uField.zw).a;
  shade = uField.y > 0.0 ? smoothstep(0.5 - uField.y, 0.5 + uField.y, shade) : step(0.5, shade);
  color = mix(vec4(uShadowColor.rgb, uShadowColor.a * shade), color, color.a);
  finalColor = vec4(color.rgb * color.a, color.a) * uColor.a * uWorldColorAlpha.a;
}
`;

const VERTEX_GLSL = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  vUV = aUV;
  mat3 matrix = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((matrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

const WGSL = /* wgsl */ `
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

struct FieldUniforms {
  uTextColor: vec4<f32>,
  uOutlineColor: vec4<f32>,
  uShadowColor: vec4<f32>,
  uField: vec4<f32>,
}

@group(0) @binding(0) var<uniform> globalUniforms: GlobalUniforms;
@group(1) @binding(0) var<uniform> localUniforms: LocalUniforms;
@group(2) @binding(0) var uTexture: texture_2d<f32>;
@group(2) @binding(1) var uSampler: sampler;
@group(2) @binding(2) var<uniform> fieldUniforms: FieldUniforms;

const SMOOTHING: f32 = 1.0 / 16.0;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>, @location(1) aUV: vec2<f32>) -> VertexOutput {
  let matrix = globalUniforms.uProjectionMatrix * globalUniforms.uWorldTransformMatrix * localUniforms.uTransformMatrix;
  var out: VertexOutput;
  out.position = vec4<f32>((matrix * vec3<f32>(aPosition, 1.0)).xy, 0.0, 1.0);
  out.uv = aUV;
  return out;
}

@fragment
fn mainFragment(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let field = fieldUniforms.uField;
  let distance = textureSample(uTexture, uSampler, uv).a;
  let shadeDistance = textureSample(uTexture, uSampler, uv - field.zw).a;
  var color = mix(
    fieldUniforms.uOutlineColor,
    fieldUniforms.uTextColor,
    smoothstep(0.5 - SMOOTHING, 0.5 + SMOOTHING, distance),
  );
  color.a *= smoothstep(field.x - SMOOTHING, field.x + SMOOTHING, distance);
  var shade = step(0.5, shadeDistance);
  if (field.y > 0.0) {
    shade = smoothstep(0.5 - field.y, 0.5 + field.y, shadeDistance);
  }
  let shadow = vec4<f32>(fieldUniforms.uShadowColor.rgb, fieldUniforms.uShadowColor.a * shade);
  color = mix(shadow, color, color.a);
  return vec4<f32>(color.rgb * color.a, color.a) * localUniforms.uColor.a * globalUniforms.uWorldColorAlpha.a;
}
`;

let programs: { gl: GlProgram; gpu: GpuProgram } | undefined;

/** The uniforms of a text, shared by the meshes of its pages. */
export type DistanceFieldUniforms = UniformGroup<{
  uTextColor: { value: Float32Array; type: 'vec4<f32>' };
  uOutlineColor: { value: Float32Array; type: 'vec4<f32>' };
  uShadowColor: { value: Float32Array; type: 'vec4<f32>' };
  /** The distance the outline starts at, half the width of the shadow's edge, and the shadow's offset in UV. */
  uField: { value: Float32Array; type: 'vec4<f32>' };
}>;

export function createDistanceFieldUniforms(): DistanceFieldUniforms {
  return new UniformGroup({
    uTextColor: { value: new Float32Array([1, 1, 1, 1]), type: 'vec4<f32>' },
    uOutlineColor: { value: new Float32Array(4), type: 'vec4<f32>' },
    uShadowColor: { value: new Float32Array(4), type: 'vec4<f32>' },
    uField: { value: new Float32Array([0.5, 0, 0, 0]), type: 'vec4<f32>' },
  });
}

/** The shader that draws the letters of one page. */
export function createDistanceFieldShader(page: TextureSource, fieldUniforms: DistanceFieldUniforms): Shader {
  programs ??= {
    gl: GlProgram.from({ vertex: VERTEX_GLSL, fragment: FRAGMENT_GLSL, name: 'beatoraja-distance-field' }),
    gpu: GpuProgram.from({
      name: 'beatoraja-distance-field',
      vertex: { source: WGSL, entryPoint: 'mainVertex' },
      fragment: { source: WGSL, entryPoint: 'mainFragment' },
    }),
  };
  return new Shader({
    glProgram: programs.gl,
    gpuProgram: programs.gpu,
    resources: { uTexture: page, uSampler: page.style, fieldUniforms },
  });
}
