/**
 * Pixi kit — what the built-in Pixi skins (Synesthesia, Chromesthesia) and the default playfield share on top of the
 * framework-free skin SDK: {@link definePixiSkin}, which runs Pixi renderer functions through the player's renderer (or
 * on the canvas the player hands a skin), plus pooled HUD text, skin text and hit areas, cap-height alignment, GPU
 * point particles, key-beam gradients, the wheel-lane arrow, the embers of a held lane, GPU passes that run before a
 * frame is drawn, and the rules and icons of a select list. It belongs to the skins, not the SDK: a skin built with
 * another framework (three.js, raw WebGL, Canvas 2D) needs none of it.
 */
export * from './define-pixi-skin.ts';
export * from './types.ts';
export * from './pools.ts';
export * from './hud-text.ts';
export * from './skin-text.ts';
export * from './marquee.ts';
export * from './text-metrics.ts';
export * from './font-arrival.ts';
export * from './particle-layer.ts';
export * from './key-beam.ts';
export * from './gpu-pass.ts';
export * from './host-render.ts';
export * from './mine.ts';
export * from './wheel.ts';
export * from './select-model.ts';
export * from './select-entry-icons.ts';
export * from './graph-line.ts';
export * from './glow-texture.ts';
export * from './hold-embers.ts';
export { textResolution } from './resolution.ts';
