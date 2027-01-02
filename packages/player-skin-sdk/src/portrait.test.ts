import { describe, expect, it } from 'vite-plus/test';
import { DX_DP_SIDE_GAP } from './lane-geometry.ts';
import { resolveGameplayLayout } from './layout.ts';
import { cabinetStage, narrowCabinetStage } from './cabinet.ts';
import {
  NARROW_STAGE_MAX_ASPECT,
  PORTRAIT_PLAYFIELD,
  TALL_STAGE_BGA,
  TALL_STAGE_HEIGHT,
  TALL_STAGE_WIDTH,
  resolveBeMusicSelectLayout,
  resolveBeMusicStage,
  resolveFluidStage,
  resolveFluidStageSize,
  resolvePortraitLaneLayout,
  resolveStageOrientation,
  supportsNarrowLayout,
  supportsPortraitLayout,
  tallStage,
} from './portrait.ts';
import { wideStage } from './stage.ts';
import type { BeMusicStage } from './types.ts';
import { resolveGameplayLaneGeometry } from './touch-layout.ts';

const SP5 = ['16', '11', '12', '13', '14', '15'];
const SP7 = [...SP5, '18', '19'];
const DP14 = [...SP7, '21', '22', '23', '24', '25', '28', '29', '26'];
const PMS9 = ['11', '12', '13', '14', '15', '22', '23', '24', '25'];
const PHONE = { width: 390, height: 844 };
const LANDSCAPE_PHONE = { width: 844, height: 390 };

const round = (value: number) => Math.round(value * 100) / 100;

describe('resolveStageOrientation', () => {
  it('reads taller than wide as portrait, anything else as landscape', () => {
    expect(resolveStageOrientation(PHONE)).toBe('portrait');
    expect(resolveStageOrientation(LANDSCAPE_PHONE)).toBe('landscape');
    expect(resolveStageOrientation({ width: 600, height: 600 })).toBe('landscape');
    expect(resolveStageOrientation(tallStage)).toBe('portrait');
  });
});

describe('supportsPortraitLayout', () => {
  it('takes single play up to 9 lanes and leaves double play and the keyboard modes landscape', () => {
    for (const variant of ['5', '7', '9'] as const) expect(supportsPortraitLayout(undefined, variant)).toBe(true);
    for (const variant of ['10', '14', '24', '48'] as const)
      expect(supportsPortraitLayout(undefined, variant)).toBe(false);
  });

  it('takes the generic keyboards few enough keys to press with two thumbs', () => {
    for (const variant of ['generic-4', 'generic-6', 'generic-8'] as const)
      expect(supportsPortraitLayout(undefined, variant)).toBe(true);
    expect(supportsPortraitLayout(undefined, 'generic-36')).toBe(false);
  });

  it('decides by lane count without a play variant', () => {
    expect(supportsPortraitLayout(SP7)).toBe(true);
    expect(supportsPortraitLayout(PMS9)).toBe(true);
    expect(supportsPortraitLayout(DP14)).toBe(false);
    expect(supportsPortraitLayout(undefined)).toBe(true);
  });
});

describe('resolveBeMusicStage', () => {
  const skin = { stage: wideStage, portraitStage: tallStage };

  it('picks the portrait stage on a portrait screen', () => {
    expect(resolveBeMusicStage(skin, PHONE)).toBe(tallStage);
    expect(resolveBeMusicStage(skin, { width: 820, height: 1180 })).toBe(tallStage);
  });

  it('keeps the landscape stage on a landscape screen', () => {
    expect(resolveBeMusicStage(skin, LANDSCAPE_PHONE)).toBe(wideStage);
  });

  it('keeps the landscape stage for a skin without a portrait one', () => {
    expect(resolveBeMusicStage({ stage: wideStage }, PHONE)).toBe(wideStage);
    expect(resolveBeMusicStage({}, PHONE)).toBe(wideStage);
  });

  it('keeps charts too wide for a portrait playfield on the landscape stage', () => {
    expect(resolveBeMusicStage(skin, PHONE, { laneChannels: SP7, playVariant: '7' })).toBe(tallStage);
    expect(resolveBeMusicStage(skin, PHONE, { laneChannels: DP14, playVariant: '14' })).toBe(wideStage);
    expect(resolveBeMusicStage(skin, PHONE, { playVariant: '48' })).toBe(wideStage);
  });
});

describe('resolveBeMusicStage with a narrow stage', () => {
  const skin = { stage: cabinetStage, narrowStage: narrowCabinetStage, portraitStage: tallStage };
  const SP7_CHART = { laneChannels: SP7, playVariant: '7' as const };
  const IPAD = { width: 1180, height: 820 };

  it('plays single play on the narrow stage, sized to a screen nearer 4:3 than 16:9', () => {
    expect(resolveBeMusicStage(skin, { width: 1024, height: 768 }, SP7_CHART)).toMatchObject({ width: 640 });
    expect(resolveBeMusicStage(skin, IPAD, SP7_CHART)).toMatchObject({ width: 691, height: 480 });
    expect(resolveBeMusicStage(skin, { width: 1180, height: 745 }, SP7_CHART)).toMatchObject({ width: 760 });
    expect(resolveBeMusicStage(skin, IPAD, { laneChannels: PMS9, playVariant: '9' })).toMatchObject({ width: 691 });
  });

  it('keeps the 16:9 stage from 16:10 on, and for screens other than gameplay', () => {
    expect(resolveBeMusicStage(skin, { width: 1600, height: 1000 }, SP7_CHART)).toBe(cabinetStage);
    expect(resolveBeMusicStage(skin, { width: 1920, height: 1080 }, SP7_CHART)).toBe(cabinetStage);
    expect(resolveBeMusicStage(skin, IPAD)).toBe(cabinetStage);
    expect(1600 / 1000).toBe(NARROW_STAGE_MAX_ASPECT);
  });

  it('keeps the 16:9 stage for the touch layout and the keyboard modes', () => {
    expect(resolveBeMusicStage(skin, IPAD, { ...SP7_CHART, layoutMode: 'touch' })).toBe(cabinetStage);
    expect(resolveBeMusicStage(skin, IPAD, { ...SP7_CHART, layoutMode: 'standard' })).toMatchObject({ width: 691 });
    expect(resolveBeMusicStage(skin, IPAD, { playVariant: '24' })).toBe(cabinetStage);
    expect(resolveBeMusicStage(skin, IPAD, { playVariant: '48' })).toBe(cabinetStage);
  });

  it('plays two players on it, and keeps double play on the 16:9 stage', () => {
    const dp = { laneChannels: DP14, playVariant: '14' } as const;
    for (const screen of [{ width: 1024, height: 768 }, IPAD, { width: 1180, height: 745 }]) {
      expect(resolveBeMusicStage(skin, screen, dp)).toBe(cabinetStage);
      expect(resolveBeMusicStage(skin, screen, { ...dp, playVariant: '10' })).toBe(cabinetStage);
      expect(resolveBeMusicStage(skin, screen, { ...dp, twoPlayer: false })).toBe(cabinetStage);
    }
    expect(resolveBeMusicStage(skin, IPAD, { ...dp, twoPlayer: true })).toMatchObject({ width: 691 });
  });

  it.each([
    [1024, 768],
    [1180, 820],
    [1180, 745],
    [1472, 1054],
    [1600, 1000],
    [1920, 1080],
  ])('stands double play’s two banks side by side at the centre of a %ix%i screen', (width, height) => {
    const chart = { laneChannels: DP14, playVariant: '14' } as const;
    const stage = resolveBeMusicStage(skin, { width, height }, chart);
    const { playfield } = resolveGameplayLayout(chart, stage);
    expect(playfield.centerX).toBeCloseTo(stage.width / 2, 0);
    expect(playfield.sides['2P']!.left - playfield.sides['1P']!.right).toBe(DX_DP_SIDE_GAP);
  });

  it('leaves a portrait screen to the portrait stage and a skin without one on its stage', () => {
    expect(resolveBeMusicStage(skin, { width: 820, height: 1180 }, SP7_CHART)).toBe(tallStage);
    expect(resolveBeMusicStage({ stage: cabinetStage }, IPAD, SP7_CHART)).toBe(cabinetStage);
  });

  it('fits single play and two players, not double play or the keyboard modes', () => {
    expect(supportsNarrowLayout(SP7, '7')).toBe(true);
    expect(supportsNarrowLayout(PMS9, '9')).toBe(true);
    expect(supportsNarrowLayout(DP14, '14')).toBe(false);
    expect(supportsNarrowLayout(DP14, '10')).toBe(false);
    expect(supportsNarrowLayout(DP14, '14', true)).toBe(true);
    expect(supportsNarrowLayout(undefined, '24')).toBe(false);
    expect(supportsNarrowLayout(undefined, '48')).toBe(false);
    expect(supportsNarrowLayout(SP7)).toBe(true);
    expect(supportsNarrowLayout(DP14)).toBe(false);
    expect(supportsNarrowLayout(DP14, undefined, true)).toBe(true);
    expect(supportsNarrowLayout(Array.from({ length: 24 }, (_, index) => String(index)))).toBe(false);
  });
});

describe('resolveFluidStageSize', () => {
  it('keeps the short side and follows the screen with the long side', () => {
    expect(resolveFluidStageSize(wideStage, { width: 1024, height: 768 })).toEqual({ width: 640, height: 480 });
    expect(resolveFluidStageSize(wideStage, { width: 2560, height: 1080 })).toEqual({ width: 1138, height: 480 });
    expect(resolveFluidStageSize(tallStage, { width: 375, height: 812 })).toEqual({ width: 480, height: 1039 });
  });

  it('gives a square screen a square landscape stage', () => {
    expect(resolveFluidStageSize(wideStage, { width: 600, height: 600 })).toEqual({ width: 480, height: 480 });
  });

  it('leaves a stage turned the other way from the screen, or a screen without area, alone', () => {
    expect(resolveFluidStageSize(wideStage, { width: 375, height: 812 })).toBeUndefined();
    expect(resolveFluidStageSize(tallStage, { width: 812, height: 375 })).toBeUndefined();
    expect(resolveFluidStageSize(wideStage, { width: 0, height: 0 })).toBeUndefined();
  });
});

describe('resolveFluidStage', () => {
  const fluid = (size: { width: number; height: number }): BeMusicStage => ({
    ...size,
    resolveBGARect: () => ({ x: 0, y: 0, w: 0, h: 0 }),
    resize: fluid,
  });

  it('keeps a fixed stage', () => {
    expect(resolveFluidStage(wideStage, { width: 1024, height: 768 })).toBe(wideStage);
  });

  it('resizes a fluid stage to the screen and hands back the same object while the size holds', () => {
    const base = fluid({ width: 854, height: 480 });
    const first = resolveFluidStage(base, { width: 1024, height: 768 });
    expect(first).toMatchObject({ width: 640, height: 480 });
    expect(resolveFluidStage(base, { width: 800, height: 600 })).toBe(first);
    expect(resolveFluidStage(base, { width: 2560, height: 1080 })).toMatchObject({ width: 1138, height: 480 });
  });

  it('refreshes viewport-aware stages at a fixed aspect ratio when the screen or variant changes', () => {
    const stage = { ...fluid(wideStage), viewportAware: true };
    const screen = { width: 960, height: 540 };
    const first = resolveFluidStage(stage, screen, '7');
    expect(resolveFluidStage(stage, screen, '7')).toBe(first);
    const dp = resolveFluidStage(stage, screen, '14');
    expect(dp).not.toBe(first);
    expect(resolveFluidStage(stage, { width: 320, height: 180 }, '14')).not.toBe(dp);
  });

  it('resolves the fluid stage for the screen through resolveBeMusicStage', () => {
    const skin = { stage: fluid({ width: 854, height: 480 }), portraitStage: fluid({ width: 480, height: 854 }) };
    expect(resolveBeMusicStage(skin, { width: 1024, height: 768 })).toMatchObject({ width: 640, height: 480 });
    expect(
      resolveBeMusicStage(skin, { width: 375, height: 812 }, { laneChannels: SP7, playVariant: '7' }),
    ).toMatchObject({ width: 480, height: 1039 });
    // Double play stays on the landscape stage of an upright screen, letterboxed at its own size.
    expect(resolveBeMusicStage(skin, { width: 375, height: 812 }, { laneChannels: DP14, playVariant: '14' })).toBe(
      skin.stage,
    );
  });
});

describe('resolveBeMusicSelectLayout', () => {
  const layout = { listX: 322, listTop: 56, listBottomInset: 28, rowHeight: 28 };
  const portraitLayout = { listX: 12, listTop: 360, listBottomInset: 60, rowHeight: 40 };

  it('uses the portrait layout on a portrait stage', () => {
    expect(resolveBeMusicSelectLayout({ layout, portraitLayout }, tallStage)).toBe(portraitLayout);
    expect(resolveBeMusicSelectLayout({ layout, portraitLayout }, wideStage)).toBe(layout);
  });

  it('falls back to the landscape layout', () => {
    expect(resolveBeMusicSelectLayout({ layout }, tallStage)).toBe(layout);
  });
});

describe('resolvePortraitLaneLayout', () => {
  it('fills the stage between its margins with equal touch keys and a wider scratch', () => {
    const { lanes, left, right, top, judgementY } = resolvePortraitLaneLayout(SP7, 8, '7', 'touch', tallStage);
    const key = (TALL_STAGE_WIDTH - 2 * PORTRAIT_PLAYFIELD.margin) / (7 + PORTRAIT_PLAYFIELD.scratchWeight);
    expect(lanes.map((lane) => round(lane.w))).toEqual([
      round(key * PORTRAIT_PLAYFIELD.scratchWeight),
      ...Array.from({ length: 7 }, () => round(key)),
    ]);
    expect(left).toBeCloseTo(PORTRAIT_PLAYFIELD.margin);
    expect(right).toBeCloseTo(TALL_STAGE_WIDTH - PORTRAIT_PLAYFIELD.margin);
    expect(top).toBe(PORTRAIT_PLAYFIELD.top);
    expect(judgementY).toBe(PORTRAIT_PLAYFIELD.judgementY.touch);
  });

  it('gives 5K wider keys than 7K across the same span', () => {
    const five = resolvePortraitLaneLayout(SP5, 6, '5', 'touch', tallStage);
    const seven = resolvePortraitLaneLayout(SP7, 8, '7', 'touch', tallStage);
    expect(five.lanes[1]!.w).toBeGreaterThan(seven.lanes[1]!.w);
    expect(five.right - five.left).toBeCloseTo(seven.right - seven.left);
  });

  it('caps the keys of a short lane set and centres the narrower field', () => {
    const { lanes, left, right } = resolvePortraitLaneLayout(['11', '12', '13'], 3, undefined, 'touch', tallStage);
    expect(lanes.map((lane) => lane.w)).toEqual([96, 96, 96]);
    expect((left + right) / 2).toBeCloseTo(TALL_STAGE_WIDTH / 2);
  });

  it('gives 9K nine equal touch lanes in display order', () => {
    const { lanes } = resolvePortraitLaneLayout(PMS9, 9, '9', 'touch', tallStage);
    expect(new Set(lanes.map((lane) => round(lane.w))).size).toBe(1);
    for (let index = 1; index < lanes.length; index += 1) {
      expect(lanes[index]!.x).toBeCloseTo(lanes[index - 1]!.x + lanes[index - 1]!.w);
    }
  });

  it('keeps the cabinet key widths in the standard layout, centred, with a lower judgement line', () => {
    const { lanes, left, right, judgementY } = resolvePortraitLaneLayout(SP7, 8, '7', 'standard', tallStage);
    expect(right - left).toBeCloseTo(PORTRAIT_PLAYFIELD.standardWidth);
    expect((left + right) / 2).toBeCloseTo(TALL_STAGE_WIDTH / 2);
    // Scratch, then white / black keys as on the cabinet (41 : 24 : 19).
    expect(lanes[0]!.w / lanes[1]!.w).toBeCloseTo(41 / 24);
    expect(lanes[2]!.w / lanes[1]!.w).toBeCloseTo(19 / 24);
    expect(judgementY).toBe(PORTRAIT_PLAYFIELD.judgementY.standard);
  });

  it('keeps a compact generic keyboard’s key widths in the standard layout', () => {
    const channels = ['11', '12', '13', '14'];
    const { lanes, left, right } = resolvePortraitLaneLayout(channels, 4, 'generic-4', 'standard', tallStage);
    expect((left + right) / 2).toBeCloseTo(TALL_STAGE_WIDTH / 2);
    expect(lanes[1]!.w / lanes[0]!.w).toBeCloseTo(33 / 42);
    expect(lanes[2]!.w).toBeCloseTo(lanes[1]!.w);
    expect(lanes[3]!.w).toBeCloseTo(lanes[0]!.w);
    expect(right - left).toBeLessThan(PORTRAIT_PLAYFIELD.standardWidth);
  });

  it('scales with the portrait stage it is given', () => {
    const big = resolvePortraitLaneLayout(SP7, 8, '7', 'touch', { width: 960, height: 1708 });
    const base = resolvePortraitLaneLayout(SP7, 8, '7', 'touch', tallStage);
    expect(big.right).toBeCloseTo(base.right * 2);
    expect(big.judgementY).toBeCloseTo(base.judgementY * 2);
  });
});

describe('resolveGameplayLaneGeometry on a portrait stage', () => {
  it('lays the portrait playfield out in either mode', () => {
    const geometry = resolveGameplayLaneGeometry(SP7, 8, '7', 'touch', tallStage);
    expect(geometry.orientation).toBe('portrait');
    expect(geometry.mode).toBe('touch');
    expect(geometry.lanes).toEqual(resolvePortraitLaneLayout(SP7, 8, '7', 'touch', tallStage).lanes);
    expect(resolveGameplayLaneGeometry(SP7, 8, '7', 'standard', tallStage).judgementY).toBe(
      PORTRAIT_PLAYFIELD.judgementY.standard,
    );
  });

  it('keeps the landscape geometry on a landscape stage', () => {
    expect(resolveGameplayLaneGeometry(SP7, 8, '7', 'touch', wideStage)).toEqual(
      resolveGameplayLaneGeometry(SP7, 8, '7', 'touch'),
    );
  });
});

describe('resolveGameplayLayout on the tall stage', () => {
  it('reports the orientation and keeps the BGA above the lanes in both modes', () => {
    for (const layoutMode of ['standard', 'touch'] as const) {
      const layout = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7', layoutMode }, tallStage);
      expect(layout.orientation).toBe('portrait');
      expect(layout.stage).toEqual({ width: TALL_STAGE_WIDTH, height: TALL_STAGE_HEIGHT });
      expect(layout.bga).toEqual(TALL_STAGE_BGA);
      expect(layout.bga!.y + layout.bga!.h).toBeLessThan(layout.playfield.top);
    }
  });

  it('reports landscape on the wide stage', () => {
    expect(resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, wideStage).orientation).toBe('landscape');
  });
});

describe('a foot pedal chart on a portrait stage', () => {
  const chart = { laneChannels: [...SP7, '26'], playVariant: '14', footPedalChannel: '26' } as const;

  it('gets the stage a 7 KEY chart does, not the one 14 KEY falls back to', () => {
    const skin = { stage: wideStage, portraitStage: tallStage };
    expect(resolveBeMusicStage(skin, PHONE, chart)).toBe(tallStage);
    expect(resolveBeMusicStage(skin, PHONE, { ...chart, footPedalChannel: undefined })).toBe(wideStage);
  });

  const layoutOf = (channels: readonly string[], variant: '7' | '14', mode: 'standard' | 'touch', pedal?: string) =>
    resolvePortraitLaneLayout(channels, undefined, variant, mode, tallStage, pedal);

  it('keeps the 7 KEY key width in the standard field, the pedal inside the touch margins', () => {
    const seven = layoutOf(SP7, '7', 'standard');
    const { lanes, left, right } = layoutOf(chart.laneChannels, '14', 'standard', '26');
    for (const lane of seven.lanes) {
      expect(lanes.find((entry) => entry.channel === lane.channel)!.w).toBeCloseTo(lane.w);
    }
    const pedal = lanes.find((lane) => lane.channel === '26')!;
    expect(pedal.x + pedal.w).toBeCloseTo(right);
    expect(left).toBeGreaterThanOrEqual(PORTRAIT_PLAYFIELD.margin);
    expect(left).toBeCloseTo(TALL_STAGE_WIDTH - right);
  });

  it('shares the touch field out, the pedal a little wider than a key', () => {
    const { lanes, left, right } = layoutOf(chart.laneChannels, '14', 'touch', '26');
    expect(left).toBeCloseTo(PORTRAIT_PLAYFIELD.margin);
    expect(right).toBeCloseTo(TALL_STAGE_WIDTH - PORTRAIT_PLAYFIELD.margin);
    const pedal = lanes.find((lane) => lane.channel === '26')!;
    expect(pedal.x + pedal.w).toBeCloseTo(right);
    expect(pedal.w).toBeCloseTo(lanes.find((lane) => lane.channel === '11')!.w * PORTRAIT_PLAYFIELD.pedalWeight);
  });
});
