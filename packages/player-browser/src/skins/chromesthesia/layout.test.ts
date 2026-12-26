import { describe, expect, it } from 'vite-plus/test';
import {
  STAGE_SIDE_COLUMN,
  TALL_STAGE_BGA,
  cabinetStage,
  resolveCabinetLayout,
  resolveGameplayLayout,
  tallStage,
  wideStage,
} from '@be-music/player-skin-sdk';
import { gaugeName, readGauge } from './gauge.ts';
import {
  GROOVE,
  portraitKeyCircle,
  resolveGaugeRect,
  resolveMilestoneSpot,
  resolvePortraitColumn,
  resolveWells,
} from './layout.ts';
import { resolveMomentLanes } from './moments.ts';
import { mineLinkLit } from './playfield.ts';

const SP7 = ['16', '11', '12', '13', '14', '15', '18', '19'];
const DP14 = [...SP7, '21', '22', '23', '24', '25', '28', '29', '26'];
const touch = { laneChannels: SP7, playVariant: '7', layoutMode: 'touch' } as const;

describe('resolveGaugeRect', () => {
  it.each([
    ['SP', SP7, '7', false],
    ['DP', DP14, '14', false],
    ['two-player', SP7, '7', true],
  ] as const)('uses the cabinet’s own gauge for %s', (_name, laneChannels, playVariant, twoPlayer) => {
    const layout = resolveGameplayLayout({ laneChannels: [...laneChannels], playVariant, twoPlayer }, cabinetStage);
    expect(resolveGaugeRect(layout)).toEqual(resolveCabinetLayout(layout).gauge);
  });

  it('is inset in its slot on the landscape touch stage', () => {
    const layout = resolveGameplayLayout({ ...touch, laneChannels: [...SP7] }, wideStage);
    expect(resolveGaugeRect(layout)).toEqual({ ...GROOVE, y: GROOVE.y + 2, h: GROOVE.h - 4 });
  });

  it('runs across the portrait stage between the monitor and the lanes', () => {
    const layout = resolveGameplayLayout({ ...touch, laneChannels: [...SP7] }, tallStage);
    const gauge = resolveGaugeRect(layout);
    expect(gauge.x + gauge.w / 2).toBeCloseTo(tallStage.width / 2);
    expect(gauge.y).toBeGreaterThan(layout.bga!.y + layout.bga!.h);
    expect(gauge.y + gauge.h).toBeLessThan(layout.playfield.top);
  });
});

describe('resolvePortraitColumn', () => {
  it('stacks its three panels beside the monitor, from its top to its bottom', () => {
    const { plate, score, tally } = resolvePortraitColumn(tallStage, TALL_STAGE_BGA);
    expect(plate.x).toBeGreaterThan(TALL_STAGE_BGA.x + TALL_STAGE_BGA.w);
    expect(plate.x + plate.w).toBe(tallStage.width - 12);
    expect(plate.y).toBe(TALL_STAGE_BGA.y);
    expect(score.y).toBeGreaterThan(plate.y + plate.h);
    expect(tally.y).toBeGreaterThan(score.y + score.h);
    expect(tally.y + tally.h).toBe(TALL_STAGE_BGA.y + TALL_STAGE_BGA.h);
  });
});

describe('resolveWells', () => {
  it('holds the lanes and the keys under them on the cabinet', () => {
    const layout = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, cabinetStage);
    const { keys } = resolveCabinetLayout(layout);
    const [well, ...rest] = resolveWells(layout);
    expect(rest).toEqual([]);
    expect(well!.x).toBeLessThan(layout.playfield.left);
    expect(well!.x + well!.w).toBeGreaterThan(layout.playfield.right);
    expect(well!.y + well!.h).toBeGreaterThan(keys.y + keys.h);
    // The surface laps at the foot of the keys, over the floor.
    expect(well!.surface).toBeGreaterThan(keys.y + keys.h);
    expect(well!.surface).toBeLessThan(well!.y + well!.h);
  });

  it('runs to the foot of the portrait stage', () => {
    const layout = resolveGameplayLayout({ ...touch, laneChannels: [...SP7] }, tallStage);
    const [well] = resolveWells(layout);
    expect(well!.y + well!.h).toBe(tallStage.height);
    // Its surface lies between the judgement line and the foot.
    expect(well!.surface).toBeGreaterThan(layout.playfield.judgementY + 20);
    expect(well!.surface).toBeLessThan(tallStage.height - 20);
  });

  it('lies under the round keys of a portrait 9 KEY play', () => {
    const laneChannels = ['11', '12', '13', '14', '15', '22', '23', '24', '25'];
    const layout = resolveGameplayLayout({ laneChannels, playVariant: '9', layoutMode: 'touch' }, tallStage);
    const [well] = resolveWells(layout);
    expect(layout.lanes).toHaveLength(9);
    for (const { x, w } of layout.lanes) {
      const key = portraitKeyCircle(x, w, layout.playfield.judgementY, tallStage.height);
      expect(well!.surface).toBeGreaterThan(key.y + key.radius + 2);
    }
    expect(well!.surface).toBeLessThan(tallStage.height - 20);
  });
});

describe('resolveMilestoneSpot', () => {
  it('is only needed where there is no monitor', () => {
    expect(
      resolveMilestoneSpot(resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, wideStage)),
    ).toBeUndefined();
    const layout = resolveGameplayLayout({ ...touch, laneChannels: [...SP7] }, wideStage);
    const spot = resolveMilestoneSpot(layout)!;
    expect(spot.x - spot.w / 2).toBe(STAGE_SIDE_COLUMN.x);
    expect(spot.x - spot.w / 2).toBeGreaterThan(layout.playfield.right);
  });
});

describe('resolveMomentLanes', () => {
  it('has one bank for SP and two for DP, each over its own lanes', () => {
    const single = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, cabinetStage);
    expect(resolveMomentLanes(single, 236)).toHaveLength(1);
    const double = resolveGameplayLayout({ laneChannels: DP14, playVariant: '14' }, cabinetStage);
    const [first, second] = resolveMomentLanes(double, 236);
    expect([first!.side, second!.side]).toEqual(['1P', '2P']);
    expect(first!.cx + first!.half).toBeLessThanOrEqual(second!.cx - second!.half);
    expect(first!.wordY).toBe(236);
  });
});

describe('readGauge', () => {
  it('is cleared from its line on, 80% without one', () => {
    expect(readGauge({ gauge: 79 })).toMatchObject({ value: 79, line: 80, survival: false, cleared: false });
    expect(readGauge({ gauge: 80 }).cleared).toBe(true);
    expect(readGauge({ gauge: 60, clearThreshold: 60 }).cleared).toBe(true);
  });

  it('is cleared for as long as a survival gauge lasts', () => {
    expect(readGauge({ gauge: 2, gaugeSurvival: true })).toMatchObject({ survival: true, cleared: true });
    expect(readGauge({ gauge: 0, clearThreshold: 0 })).toMatchObject({ survival: true, cleared: false });
  });
});

describe('gaugeName', () => {
  it('names the gauge in use, GROOVE without a name', () => {
    expect(gaugeName({})).toBe('GROOVE GAUGE');
    expect(gaugeName({ gaugeLabel: 'ex-hard' }, '2P ')).toBe('2P EX-HARD GAUGE');
  });
});

describe('mineLinkLit', () => {
  it('lights about two links in three', () => {
    let lit = 0;
    for (let index = 0; index < 2000; index += 1) if (mineLinkLit(120, index % 8, index * 37)) lit += 1;
    expect(lit / 2000).toBeGreaterThan(0.55);
    expect(lit / 2000).toBeLessThan(0.75);
  });

  it('holds within a tick and changes across ticks', () => {
    const pattern = (nowMs: number) => Array.from({ length: 16 }, (_, link) => mineLinkLit(200, link, nowMs));
    expect(pattern(1000)).toEqual(pattern(1010));
    expect(new Set(Array.from({ length: 20 }, (_, tick) => pattern(1000 + tick * 100).join())).size).toBeGreaterThan(1);
  });
});
