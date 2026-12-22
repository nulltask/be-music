import { haloPalette, PEARL } from './palette.ts';
import { easeOutCubic, formatPlayVariantLabel, resolveDifficultyName, stageProgress } from '@be-music/player-skin-sdk';
import { type Container, Graphics, Sprite, Texture } from 'pixi.js';
import { addSkinText, type PixiDecideSkin } from '../../pixi-kit/index.ts';
import { SYN_DISPLAY_FONT, SYN_TEXT_FONT } from '../style.ts';
import { HaloField } from './field.ts';
import { haloOrbit } from './select.ts';

const DURATION = 1500;
const fields = new WeakMap<Container, { field: HaloField; image: Sprite }>();

export const haloDecideSkin: PixiDecideSkin = {
  durationMs: DURATION,
  render(frame) {
    const colors = haloPalette(frame.settings);
    const { layer, backdrop, chart, elapsedMs, effects, designWidth: width, designHeight: height } = frame;
    let state = fields.get(backdrop);
    if (!state) {
      state = { field: new HaloField(), image: new Sprite() };
      state.image.anchor.set(0.5);
      backdrop.addChild(state.field.view, state.image);
      fields.set(backdrop, state);
    }
    const { field, image } = state;
    const { cx, cy, radius } = haloOrbit(width, height, 1);
    const reveal = effects === 'off' ? 1 : easeOutCubic(stageProgress(elapsedMs, 0, 340));
    const dark = effects === 'off' ? 0 : stageProgress(elapsedMs, DURATION - 240, 240);
    field.update(width, height, frame.nowMs / 1000, 1 - reveal, effects, cx, cy, radius, colors);
    const art = frame.chartImage(chart, 'stageFile');
    if (art && image.texture === Texture.EMPTY) {
      const texture = Texture.from(art);
      image.texture = texture;
      backdrop.once('destroyed', () => texture.destroy(true));
      image.position.set(cx, cy);
      image.scale.set(Math.max(width / art.width, height / art.height));
    }
    image.alpha = art ? 0.13 * reveal : 0;
    const style = {
      anchorX: 0.5,
      anchorY: 0.5,
      alpha: reveal,
      fontFamily: SYN_TEXT_FONT,
      weight: '500',
      maxWidth: width - 60,
      dropShadow: { color: colors.base, distance: 0, blur: 6 },
    } as const;
    addSkinText(layer, chart.genre ?? '', cx, cy - 57, { ...style, size: 12, fill: colors.primary, letterSpacing: 2 });
    addSkinText(layer, chart.title, cx, cy - 17 + (1 - reveal) * 12, { ...style, size: 28, fill: PEARL });
    addSkinText(layer, chart.artist ?? '', cx, cy + 21, { ...style, size: 15, fill: 0xdae9fa });
    const facts = [formatPlayVariantLabel(chart), resolveDifficultyName(chart), `LV ${chart.playLevel ?? '—'}`];
    addSkinText(layer, facts.filter(Boolean).join('   /   '), cx, cy + 64, {
      ...style,
      fontFamily: SYN_DISPLAY_FONT,
      size: 11,
      fill: colors.secondary,
      letterSpacing: 1,
    });
    if (dark) layer.addChild(new Graphics().rect(0, 0, width, height).fill({ color: 0, alpha: dark }));
  },
};
