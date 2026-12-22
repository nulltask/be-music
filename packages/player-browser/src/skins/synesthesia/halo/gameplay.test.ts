import {
  cabinetStage,
  narrowCabinetStage,
  resolveCabinetLayout,
  resolveGameplayLayout,
  resolveNoteHeight,
  tallStage,
  type BeMusicBomb,
  type BeMusicGameplayRuntime,
} from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { addHUDNumber, addHUDText, ChildPool, type PixiChromeContext } from '../../pixi-kit/index.ts';
import { COMBO_MILESTONE_SETTING } from '../moments.ts';
import { maskHitEffects } from '../playfield.ts';
import { HaloField } from './field.ts';
import { burstProfile } from './game-bursts.ts';
import { count, ruleset, speed } from './game-hud.ts';
import { haloGameplay } from './gameplay.ts';
import { haloPalette } from './palette.ts';

// Exercise the real Pixi display tree without a GPU or canvas font measurements.
vi.mock('../../pixi-kit/index.ts', async (original) => ({
  ...(await original<typeof import('../../pixi-kit/index.ts')>()),
  addHUDText: vi.fn(() => ({ alpha: 1 })),
  addHUDNumber: vi.fn(() => []),
  keyBeamGradient: (color: number) => color,
}));

const SP = ['16', '11', '12', '13', '14', '15', '18', '19'];
const DP = [...SP, '21', '22', '23', '24', '25', '28', '29', '26'];
const labels = () => vi.mocked(addHUDText).mock.calls.map(([, text]) => text);

function scene(
  layout = resolveGameplayLayout({ laneChannels: SP, playVariant: '7' }, cabinetStage),
): PixiChromeContext {
  const layer = new Container();
  const overlayLayer = new Container();
  return {
    layer,
    overlayLayer,
    layerPool: new ChildPool(layer),
    overlayLayerPool: new ChildPool(overlayLayer),
    layout,
    runtime: {},
    settings: { frostedGlass: false },
  };
}

function draw(context: PixiChromeContext, runtime: BeMusicGameplayRuntime): void {
  vi.mocked(addHUDNumber).mockClear();
  vi.mocked(addHUDText).mockClear();
  context.layerPool.begin();
  context.overlayLayerPool.begin();
  haloGameplay.renderChrome({ ...context, runtime });
  context.layerPool.end();
  context.overlayLayerPool.end();
}

describe('Halo gameplay', () => {
  beforeEach(() => {
    vi.spyOn(HaloField.prototype, 'update').mockImplementation(() => {});
  });

  it('switches the field, HUD, key lights and hit particles together without changing the effects level', () => {
    const context = scene();
    const graphics = new Graphics();
    const fill = vi.spyOn(graphics, 'fill');
    for (const colorScheme of ['ember', 'glacier', 'mint']) {
      context.settings = { colorScheme, frostedGlass: false };
      const colors = haloPalette(context.settings);
      draw(context, { effects: 'off' });
      expect(vi.mocked(HaloField.prototype.update).mock.lastCall?.[8]).toBe(colors);
      expect(vi.mocked(addHUDText).mock.calls.find(([, label]) => label === 'PG')?.[4]?.fill).toBe(colors.primary);
      fill.mockClear();
      haloGameplay.renderLanes({
        graphics,
        settings: context.settings,
        beatPhase: 0,
        nowMs: 0,
        effects: 'off',
        lanes: [{ channel: '11', x: 10, top: 0, bottom: 300, kind: 'white', w: 24, beam: 1 }],
      });
      expect(fill).toHaveBeenCalledWith(expect.objectContaining({ fill: colors.primary }));
      expect(burstProfile({ settings: context.settings, effects: 'off', bombs: [] })).toMatchObject({
        colors,
        grains: 0,
      });
    }
    graphics.destroy();
  });

  it('skips the field update behind live BGA and reuses the field afterwards', () => {
    const context = scene();
    const update = vi.mocked(HaloField.prototype.update).mockClear();
    draw(context, { hasBGA: false, effects: 'off' });
    const field = context.layer.children[0]!;
    expect(field.label).toBe('halo/field');
    expect(update.mock.lastCall?.[4]).toBe('off');
    draw(context, { hasBGA: true });
    expect(field.visible).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    expect(labels()).not.toContain('SOUND ONLY');
    draw(context, { hasBGA: false });
    expect(field.visible).toBe(true);
    expect(update).toHaveBeenCalledTimes(2);
    expect(context.layer.children[0]).toBe(field);
    context.layer.destroy({ children: true });
    expect(field.destroyed).toBe(true);
  });

  it.each([
    [undefined, 'full', false],
    [false, 'full', false],
    [true, 'off', false],
    [true, 'reduced', true],
    [true, 'full', true],
  ] as const)('gates the 100-combo pulse on setting %s and effects %s', (enabled, effects, shown) => {
    const context = scene();
    if (enabled !== undefined) context.settings = { [COMBO_MILESTONE_SETTING.id]: enabled };
    draw(context, { combo: 99, nowMs: 50, effects });
    draw(context, { combo: 100, nowMs: 100, effects });
    draw(context, { combo: 101, nowMs: 260, effects });
    const pulse = vi.mocked(addHUDNumber).mock.calls.find(([, value]) => value === '100');
    expect(!!pulse).toBe(shown);
    const bga = context.layout.bga!;
    if (shown) expect(pulse?.slice(2, 4)).toEqual([bga.x + bga.w / 2, bga.y + bga.h / 2]);
    draw(context, { combo: 112, nowMs: 1500, effects });
    expect(labels()).not.toContain('COMBO');
  });

  it.each(['1P', '2P'] as const)(
    'keeps judgments and combo over the %s lanes and the graph at full height',
    (playSide) => {
      const layout = resolveGameplayLayout({ laneChannels: SP, playVariant: '7', playSide }, cabinetStage);
      const context = scene(layout);
      const { bars } = resolveCabinetLayout(layout).graph!;
      const { left, right } = layout.playfield.sides['1P']!;
      const cx = (left + right) / 2;
      layout.playfield.judgeOffsetY = -12;
      draw(context, { autoplay: true, lastJudge: 'PERFECT', combo: 42 });
      const position = (word: string) =>
        vi
          .mocked(addHUDText)
          .mock.calls.find(([, label]) => label === word)
          ?.slice(2, 4);
      expect(position('AUTO PLAY')).toEqual([cx, 196]);
      expect(position('GREAT')).toEqual([cx, 224]);
      expect(
        vi
          .mocked(addHUDNumber)
          .mock.calls.find(([, value]) => value === '42')
          ?.slice(2, 4),
      ).toEqual([cx, 252]);
      expect(position('MY BEST')).toEqual([bars.x + 9, bars.y + bars.h - 12]);
    },
  );

  it('keeps lifted, split judgments and timing details separate from the count panel', () => {
    const layout = resolveGameplayLayout({ laneChannels: DP, playVariant: '14' }, narrowCabinetStage);
    const side = layout.playfield.sides['2P']!;
    side.judgementY = layout.playfield.judgementY - 40;
    const context = scene(layout);
    draw(context, {
      hidesJudgeCounts: true,
      ghostSide: '2P',
      judgeSides: [
        { side: '1P', judge: 'BAD', combo: 987 },
        {
          side: '2P',
          judge: 'PERFECT',
          combo: 82,
          details: [{ text: 'FAST', lane: 'keys', tone: 'fast' }],
          targetDiff: { diff: 5, text: '+5', tone: 'ahead' },
        },
      ],
    });
    expect(labels()).toContain('GHOST PLAY');
    expect(labels()).not.toContain('PG');
    expect(labels()).not.toContain('LATE');
    const cx = (side.left + side.right) / 2;
    expect(
      vi
        .mocked(addHUDText)
        .mock.calls.find(([, word]) => word === 'GREAT')
        ?.slice(2, 4),
    ).toEqual([cx, 196]);
    const figures = vi.mocked(addHUDNumber).mock.calls.map(([, value]) => value);
    expect(figures).toEqual(expect.arrayContaining(['82', 'KEY FAST', '+5']));
    expect(
      vi
        .mocked(addHUDNumber)
        .mock.calls.find(([, value]) => value === '82')
        ?.slice(2, 4),
    ).toEqual([cx, 224]);
    expect(figures).not.toContain('987');
  });

  it.each([cabinetStage, narrowCabinetStage, tallStage])(
    'shows loading, count-in, gauge and finish events on $width px stages',
    (stage) => {
      const context = scene(resolveGameplayLayout({ laneChannels: SP, playVariant: '7' }, stage));
      draw(context, { loading: true, loadingProgress: 0.3, chartMs: -500 });
      expect(labels()).not.toContain('READY');
      draw(context, { chartMs: -500, nowMs: 1 });
      expect(labels()).toContain('READY');
      draw(context, { chartMs: 200, nowMs: 701 });
      expect(labels()).toContain('START');
      draw(context, { nowMs: 1600, totalNotes: 1, perfect: 1, gauge: 80 });
      expect(labels()).toEqual(expect.arrayContaining(['CLEAR LINE', 'FULL COMBO']));
    },
  );

  it('uses bounded, tiered particle budgets and scales them down with reduced effects', () => {
    const bomb: BeMusicBomb = { x: 0, w: 20, y: 320, channel: '11', kind: 'white', seed: 7, elapsedMs: 60 };
    const bombs = [bomb];
    const normal = burstProfile({ bombs }).grains;
    const more = burstProfile({ bombs, settings: { judgmentParticles: 'more' } }).grains;
    const most = burstProfile({ bombs, settings: { judgmentParticles: 'most' } }).grains;
    expect(normal).toBeLessThan(more);
    expect(more).toBeLessThan(most);
    expect(burstProfile({ bombs, effects: 'off' }).grains).toBe(0);
    expect(burstProfile({ bombs, effects: 'reduced' }).grains).toBe(normal / 2);
    expect(burstProfile({ bombs, combo: 200 }).grains).toBeGreaterThan(normal);
    const chord = burstProfile({ bombs: Array.from({ length: 32 }, () => bomb) });
    expect(chord.grains * 32).toBeLessThanOrEqual(840);
    expect(chord.intensity).toBeLessThan(1);
  });

  it('keeps the clear-line pulse aligned with the full touch gauge', () => {
    const context = scene(
      resolveGameplayLayout({ laneChannels: SP, playVariant: '7', layoutMode: 'touch' }, cabinetStage),
    );
    draw(context, { gauge: 70, nowMs: 0 });
    draw(context, { gauge: 85, nowMs: 600 });
    const calls = vi.mocked(addHUDText).mock.calls;
    const clear = calls.find(([, word]) => word === 'CLEAR LINE')!;
    const gauge = calls.find(([, word]) => word === 'GROOVE GAUGE')!;
    const value = vi.mocked(addHUDNumber).mock.calls.find(([, word]) => word === '85%')!;
    expect(clear[2]).toBe((gauge[2] + value[2]) / 2);
    expect(labels()).toContain('EX RATE');
  });

  it('keeps separate judgment lines and reuses the hit mask for both lane banks', () => {
    const graphics = new Graphics();
    const rect = vi.spyOn(graphics, 'rect');
    const lanes = [
      { channel: '11', x: 10, top: 0, bottom: 300, kind: 'white', w: 24, beam: 1 },
      { channel: '21', x: 150, top: 0, bottom: 240, kind: 'black', w: 18, beam: 0 },
    ] as const;
    haloGameplay.renderLanes({
      graphics,
      beatPhase: 0,
      nowMs: 0,
      lanes,
    });
    expect(rect).toHaveBeenCalledWith(10, 297, 24, 3);
    expect(rect).toHaveBeenCalledWith(150, 237, 18, 3);
    const layer = new Container();
    maskHitEffects(layer, lanes);
    const mask = layer.mask as Graphics;
    expect(mask.containsPoint({ x: 22, y: 300 })).toBe(true);
    expect(mask.containsPoint({ x: 80, y: 240 })).toBe(false);
    expect(mask.containsPoint({ x: 160, y: 240 })).toBe(true);
    maskHitEffects(layer, lanes);
    expect(layer.mask).toBe(mask);
    layer.destroy({ children: true });
    graphics.destroy();
  });

  it('sizes scratch notes like white keys and distinguishes release and back-spin caps', () => {
    const graphics = new Graphics();
    const rounded = vi.spyOn(graphics, 'roundRect');
    haloGameplay.renderNote({ graphics, kind: 'scratch', x: 0, y: 90, w: 40, nowMs: 0, whiteLaneWidth: 24 });
    const h = resolveNoteHeight(40, 24);
    expect(rounded.mock.calls[1]?.slice(1, 4)).toEqual([90 - h, 38.8, h]);
    const fill = vi.spyOn(graphics, 'fill');
    const poly = vi.spyOn(graphics, 'poly');
    const context = {
      graphics,
      kind: 'scratch',
      x: 0,
      top: 90,
      bottom: 180,
      w: 40,
      nowMs: 0,
      whiteLaneWidth: 24,
    } as const;
    haloGameplay.renderLongNote({ ...context, mode: 'ln' });
    expect(fill).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.4 }));
    expect(poly).not.toHaveBeenCalled();
    fill.mockClear();
    haloGameplay.renderLongNote({ ...context, mode: 'hcn', backSpinScratch: true, state: 'held' });
    expect(fill).not.toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.4 }));
    expect(poly).toHaveBeenCalledTimes(2);
    graphics.destroy();
  });

  it('formats the host’s speed mode, counts and ruleset labels', () => {
    expect(speed({ hiSpeed: 2.54, floatingHiSpeed: true })).toBe('2.54');
    expect(speed({ hiSpeed: 2.54 })).toBe('2.5');
    expect(ruleset({ rulesetLabel: '____' })).toBe('????');
    expect(ruleset({ rulesetLabel: 'beatoraja' })).toBe('BEATORAJA');
    expect([NaN, undefined, -3, 3.8].map(count)).toEqual(['0', '0', '0', '3']);
  });
});
