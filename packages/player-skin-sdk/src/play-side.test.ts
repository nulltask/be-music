import { describe, expect, it } from 'vite-plus/test';
import { cabinetStage, narrowCabinetStage, resolveCabinetLayout } from './cabinet.ts';
import { resolveGameplayLayout } from './layout.ts';
import { mirrorRect, placeLanesOn2PSide, resolvePlaySideBGARect, supportsPlaySide } from './play-side.ts';
import { resolveGameplayLaneGeometry } from './touch-layout.ts';
import type { BeMusicRect } from './types.ts';

const SP7 = ['16', '11', '12', '13', '14', '15', '18', '19'];
const SP5 = ['16', '11', '12', '13', '14', '15'];
const DP14 = [...SP7, '21', '22', '23', '24', '25', '28', '29', '26'];

describe('supportsPlaySide', () => {
  it('covers 5 / 7 KEY in the standard layout with one player', () => {
    expect(supportsPlaySide('7')).toBe(true);
    expect(supportsPlaySide('5')).toBe(true);
    expect(supportsPlaySide('14')).toBe(false);
    expect(supportsPlaySide('9')).toBe(false);
    expect(supportsPlaySide('24')).toBe(false);
    expect(supportsPlaySide('7', 'touch')).toBe(false);
    expect(supportsPlaySide('7', 'standard', true)).toBe(false);
  });
});

describe('mirrorRect', () => {
  it('reflects a rect across the stage centre', () => {
    expect(mirrorRect({ x: 10, y: 5, w: 30, h: 4 }, 100)).toEqual({ x: 60, y: 5, w: 30, h: 4 });
  });
});

describe('placeLanesOn2PSide', () => {
  it('reflects the bank, keeps the key order and moves the scratch to the right', () => {
    const lanes = [
      { x: 10, w: 20, isScratch: true },
      { x: 32, w: 10, isScratch: false },
      { x: 42, w: 8, isScratch: false },
    ];
    expect(placeLanesOn2PSide(lanes, 10, 50, 100)).toEqual({
      lanes: [
        { x: 70, w: 20, isScratch: true },
        { x: 50, w: 10, isScratch: false },
        { x: 60, w: 8, isScratch: false },
      ],
      left: 50,
      right: 90,
    });
  });
});

describe('a foot pedal chart on the 2P side', () => {
  it('puts the pedal on the left of the keys and leaves the rest as 7 KEY has it', () => {
    const channels = ['11', '12', '13', '14', '15', '18', '19', '26', '16'];
    const seven = resolveGameplayLaneGeometry(SP7, 8, '7', 'standard', cabinetStage, false, '2P');
    const pedal = resolveGameplayLaneGeometry(channels, 9, '14', 'standard', cabinetStage, false, '2P', '26');
    const byX = [...pedal.lanes].sort((a, b) => a.x - b.x);
    expect(byX.map((lane) => lane.channel)).toEqual(['26', '11', '12', '13', '14', '15', '18', '19', '16']);
    for (let index = 1; index < byX.length; index += 1) {
      expect(byX[index]!.x).toBeCloseTo(byX[index - 1]!.x + byX[index - 1]!.w);
    }
    expect(pedal.playSide).toBe('2P');
    expect(pedal.right).toBeCloseTo(seven.right);
    for (const lane of seven.lanes) {
      expect(pedal.lanes.find((entry) => entry.channel === lane.channel)!.x).toBeCloseTo(lane.x);
    }
  });
});

describe('resolveGameplayLaneGeometry on the 2P side', () => {
  for (const [label, channels, variant] of [
    ['7 KEY', SP7, '7'],
    ['5 KEY', SP5, '5'],
  ] as const) {
    it(`puts a ${label} bank at the stage's right edge, the scratch outermost`, () => {
      const onePSide = resolveGameplayLaneGeometry(channels, channels.length, variant, 'standard', cabinetStage);
      const twoPSide = resolveGameplayLaneGeometry(
        channels,
        channels.length,
        variant,
        'standard',
        cabinetStage,
        false,
        '2P',
      );
      expect(twoPSide.playSide).toBe('2P');
      expect(twoPSide.left).toBe(cabinetStage.width - onePSide.right);
      expect(twoPSide.right).toBe(cabinetStage.width - onePSide.left);
      const ordered = [...twoPSide.lanes].sort((a, b) => a.x - b.x);
      expect(ordered.at(-1)?.channel).toBe('16');
      expect(ordered.at(-1)!.x + ordered.at(-1)!.w).toBe(twoPSide.right);
      expect(ordered.slice(0, -1).map((lane) => lane.channel)).toEqual(channels.slice(1));
      // The lanes keep their widths, their channels and their 1P side.
      for (const lane of twoPSide.lanes) {
        const before = onePSide.lanes.find((entry) => entry.channel === lane.channel)!;
        expect(lane.w).toBe(before.w);
        expect(lane.side).toBe('1P');
      }
    });
  }

  it('leaves double play, two players and the touch layout on their own arrangement', () => {
    const dp = resolveGameplayLaneGeometry(DP14, DP14.length, '14', 'standard', cabinetStage, false, '2P');
    expect(dp).toEqual(resolveGameplayLaneGeometry(DP14, DP14.length, '14', 'standard', cabinetStage));
    const twoPlayer = resolveGameplayLaneGeometry(SP7, 8, '7', 'standard', cabinetStage, true, '2P');
    expect(twoPlayer.playSide).toBeUndefined();
    const touch = resolveGameplayLaneGeometry(SP7, 8, '7', 'touch', cabinetStage, false, '2P');
    expect(touch).toEqual(resolveGameplayLaneGeometry(SP7, 8, '7', 'touch', cabinetStage));
  });
});

describe('resolveGameplayLayout and resolveCabinetLayout on the 2P side', () => {
  for (const stage of [cabinetStage, narrowCabinetStage]) {
    it(`reflects the BGA and every panel on a ${stage.width} px stage`, () => {
      const onePSide = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, stage);
      const twoPSide = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7', playSide: '2P' }, stage);
      expect(twoPSide.playSide).toBe('2P');
      expect(onePSide.playSide).toBeUndefined();
      expect(twoPSide.playfield.sides['1P']).toEqual({
        left: stage.width - onePSide.playfield.right,
        right: stage.width - onePSide.playfield.left,
      });
      expect(twoPSide.bga).toEqual(onePSide.bga && mirrorRect(onePSide.bga, stage.width));

      const one = resolveCabinetLayout(onePSide);
      const two = resolveCabinetLayout(twoPSide);
      const reflect = (rect: BeMusicRect): BeMusicRect => mirrorRect(rect, stage.width);
      expect(two.play).toEqual(reflect(one.play));
      expect(two.keys).toEqual(reflect(one.keys));
      expect(two.gauge).toEqual(reflect(one.gauge));
      expect(two.score).toEqual(reflect(one.score));
      expect(two.bga).toEqual(reflect(one.bga));
      expect(two.judge).toEqual(reflect(one.judge));
      expect(two.graph?.bars).toEqual(one.graph && reflect(one.graph.bars));
      expect(two.gaugeLabelY).toBe(one.gaugeLabelY);
      expect(two.doublePlay).toBe(false);
      // The play area stands on the right, around the lanes.
      expect(two.keys.x).toBe(twoPSide.playfield.left);
      expect(two.play.x + two.play.w).toBe(stage.width - 16);
    });
  }

  it('gives the BGA rect of the 1P side reflected', () => {
    const stage = { width: 100, resolveBGARect: (right: number) => ({ x: right + 5, y: 0, w: 20, h: 20 }) };
    expect(resolvePlaySideBGARect(stage, 10, 40, false, '1P')).toEqual({ x: 45, y: 0, w: 20, h: 20 });
    expect(resolvePlaySideBGARect(stage, 60, 90, false, '2P')).toEqual({ x: 35, y: 0, w: 20, h: 20 });
  });
});
