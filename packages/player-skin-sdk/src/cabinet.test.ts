import { describe, expect, it } from 'vite-plus/test';
import { resolveButtonNoteHeight } from './button-notes.ts';
import { findWhiteLaneWidth } from './lane-geometry.ts';
import { PLAY_MODE_LAYOUTS } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import {
  NARROW_STAGE_MAX_WIDTH,
  NARROW_STAGE_MIN_WIDTH,
  cabinetStage,
  formatScoreDiff,
  isSplitPlayfield,
  narrowCabinetStage,
  resolveNarrowCabinetStage,
  resolveCabinetBGARect,
  resolveCabinetLayout,
  resolveScratchAngle,
  resolveLanePlayLabel,
  resolveDifficulty,
  resolveDifficultyName,
  resolveScorePace,
  formatPacemakerLabel,
  formatRulesetLabel,
  resolveStageLabel,
} from './cabinet.ts';
import { resolveGameplayLayout } from './layout.ts';
import type { BeMusicRect, BeMusicStage } from './types.ts';

const SP7 = ['16', '11', '12', '13', '14', '15', '18', '19'];
const DP14 = [...SP7, '21', '22', '23', '24', '25', '28', '29', '26'];

function inside(inner: BeMusicRect, outer: { width: number; height: number }): boolean {
  return inner.x >= 0 && inner.y >= 0 && inner.x + inner.w <= outer.width && inner.y + inner.h <= outer.height;
}

function overlaps(a: BeMusicRect, b: BeMusicRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

describe('resolveCabinetLayout', () => {
  const layout = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, cabinetStage);
  const cabinet = resolveCabinetLayout(layout);

  it('puts the keys, gauge, score and hi-speed under the lanes', () => {
    expect(cabinet.keys.y).toBeGreaterThan(layout.playfield.judgementY);
    expect(cabinet.gauge.y).toBeGreaterThan(cabinet.keys.y + cabinet.keys.h);
    expect(cabinet.score.y).toBeGreaterThan(cabinet.gauge.y + cabinet.gauge.h);
    expect(cabinet.hiSpeed.x).toBeGreaterThan(cabinet.score.x + cabinet.score.w);
    // Inside the play area's frame, clear of its edge.
    expect(cabinet.score.x).toBeGreaterThan(cabinet.play.x);
    expect(cabinet.hiSpeed.x + cabinet.hiSpeed.w).toBeLessThan(cabinet.play.x + cabinet.play.w);
    expect(cabinet.score.y + cabinet.score.h).toBeLessThan(cabinet.play.y + cabinet.play.h);
    expect(cabinet.progress!.x + cabinet.progress!.w).toBeLessThanOrEqual(layout.playfield.left);
  });

  it('lays the graph and the right-hand column out clear of the play area and each other', () => {
    const panels = [
      cabinet.graph!.header,
      cabinet.graph!.bars,
      cabinet.graph!.footer,
      cabinet.stage,
      cabinet.players,
      cabinet.bga,
      cabinet.judge,
      cabinet.bpm,
      cabinet.tempo,
    ];
    for (const panel of panels) {
      expect(inside(panel, cabinetStage)).toBe(true);
      expect(overlaps(panel, cabinet.play)).toBe(false);
    }
    for (const [index, a] of panels.entries()) {
      for (const b of panels.slice(index + 1)) expect(overlaps(a, b)).toBe(false);
    }
  });

  it('aligns the stage band with the chart panel', () => {
    expect(cabinet.stage.x).toBe(cabinet.players.x);
    expect(cabinet.stage.x + cabinet.stage.w).toBe(cabinet.players.x + cabinet.players.w);
  });

  it('places the BGA square the stage hands the player', () => {
    expect(layout.bga).toEqual(cabinet.bga);
    expect(cabinet.bga).toEqual({ x: 484, y: 98, w: 254, h: 254 });
  });

  it('keeps eight-pixel gaps through the information and graph columns', () => {
    const graph = cabinet.graph!;
    for (const column of [
      [graph.header, graph.bars, graph.footer],
      [cabinet.stage, cabinet.players, cabinet.bga, cabinet.judge],
    ]) {
      for (let index = 1; index < column.length; index += 1) {
        const previous = column[index - 1]!;
        expect(column[index]!.y - previous.y - previous.h).toBe(8);
      }
    }
    expect(cabinet.tempo.y - cabinet.bpm.y - cabinet.bpm.h).toBe(8);
    expect(cabinet.players.h).toBeGreaterThanOrEqual(52);
  });

  // 24 keys and the wheel a side.
  const side = (prefix: string) => Array.from('123456789ABCDEFGHIJKLMNOPQ', (lane) => `${prefix}${lane}`);

  it('stacks the 48 KEY panels, whose column is too narrow for them side by side', () => {
    const keyboard = resolveGameplayLayout(
      { laneChannels: [...side('1'), ...side('2')], playVariant: '48' },
      cabinetStage,
    );
    const { graph, play, stage, players, bga, judge, bpm, tempo } = resolveCabinetLayout(keyboard);
    expect(graph).toBeUndefined();
    expect(players.w).toBeLessThan(240);
    // The judgement panel takes the column's width, the BPM and the tempo share the row under it.
    expect(judge).toMatchObject({ x: players.x, w: players.w });
    expect(judge.w).toBeGreaterThanOrEqual(190);
    expect(judge.h).toBeGreaterThanOrEqual(92);
    expect(bpm.x).toBe(players.x);
    expect(bpm.w).toBeGreaterThanOrEqual(112);
    expect(tempo).toMatchObject({ y: bpm.y, h: bpm.h });
    expect(tempo.x - bpm.x - bpm.w).toBeCloseTo(8);
    expect(tempo.x + tempo.w).toBeCloseTo(players.x + players.w);
    expect(tempo.w).toBeGreaterThanOrEqual(68);
    const column = [stage, players, bga, judge, bpm];
    for (const [index, panel] of column.entries()) {
      expect(inside(panel, cabinetStage)).toBe(true);
      expect(overlaps(panel, play)).toBe(false);
      if (index > 0) expect(panel.y - column[index - 1]!.y - column[index - 1]!.h).toBeCloseTo(8);
    }
    expect(bpm.y + bpm.h).toBe(464);
    expect(keyboard.bga).toEqual(bga);
    expect(bga.w).toBeCloseTo(players.w);
  });

  it('keeps the judgement panel beside the BPM and the tempo in a column of 240 px and up', () => {
    const layouts = [
      layout,
      resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, narrowCabinetStage),
      resolveGameplayLayout({ laneChannels: side('1'), playVariant: '24' }, cabinetStage),
      ...Object.values(PLAY_MODE_LAYOUTS)
        .filter(({ variant }) => variant.startsWith('generic-'))
        .map(({ variant, lanes }) =>
          resolveGameplayLayout(
            { laneChannels: lanes.map(({ channel }) => channel), playVariant: variant },
            cabinetStage,
          ),
        ),
    ];
    for (const each of layouts) {
      const { players, judge, bpm, tempo } = resolveCabinetLayout(each);
      expect(players.w).toBeGreaterThanOrEqual(240);
      expect(judge).toMatchObject({ x: players.x, y: 360, h: 104 });
      expect(bpm).toMatchObject({ x: judge.x + judge.w + 8, y: 360, h: 64 });
      expect(tempo).toMatchObject({ x: bpm.x, y: 432, w: bpm.w, h: 32 });
    }
  });

  it('hides a BGA that would be a postage stamp', () => {
    expect(resolveCabinetBGARect(720).w).toBe(0);
  });
});

/** A narrow stage of a skin's own that puts double play's banks at its edges, which no built-in stage does. */
function splitDoublePlayStage(width: number): BeMusicStage {
  const stage = resolveNarrowCabinetStage(width);
  return { ...stage, playfield: { standard: { ...stage.playfield!.standard!, doublePlaySideInset: 33 } } };
}

describe('resolveNarrowCabinetStage', () => {
  it('is the 4:3 canvas at its narrowest and keeps the cabinet height and lanes', () => {
    expect(narrowCabinetStage).toMatchObject({ width: 640, height: 480 });
    const { top, judgementY } = cabinetStage.playfield!.standard!;
    expect(narrowCabinetStage.playfield).toEqual({
      standard: { top, judgementY, doublePlayCenterX: 320, twoPlayerSideInset: 33 },
    });
    const narrow = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, narrowCabinetStage);
    const wide = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, cabinetStage);
    expect(narrow.lanes).toEqual(wide.lanes);
    expect(narrow.playfield).toEqual(wide.playfield);
  });

  it('follows the width between 640 and 854 and gives one object per width', () => {
    expect(resolveNarrowCabinetStage(700).width).toBe(700);
    expect(resolveNarrowCabinetStage(500).width).toBe(NARROW_STAGE_MIN_WIDTH);
    expect(resolveNarrowCabinetStage(1200).width).toBe(NARROW_STAGE_MAX_WIDTH);
    expect(resolveNarrowCabinetStage(Number.NaN).width).toBe(NARROW_STAGE_MIN_WIDTH);
    expect(resolveNarrowCabinetStage(700.4)).toBe(resolveNarrowCabinetStage(700));
    expect(resolveNarrowCabinetStage(640)).toBe(narrowCabinetStage);
    expect(narrowCabinetStage.resize!({ width: 758, height: 480 }).width).toBe(758);
  });
});

describe('resolveCabinetLayout on a narrow stage', () => {
  for (const width of [640, 700, 758, 853]) {
    it(`fits every panel on a ${width} px stage, clear of the play area and each other`, () => {
      const stage = resolveNarrowCabinetStage(width);
      const layout = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, stage);
      const cabinet = resolveCabinetLayout(layout);
      const panels = [
        ...(cabinet.graph ? [cabinet.graph.header, cabinet.graph.bars, cabinet.graph.footer] : []),
        cabinet.stage,
        cabinet.players,
        cabinet.bga,
        cabinet.judge,
        cabinet.bpm,
        cabinet.tempo,
      ];
      for (const panel of panels) {
        expect(inside(panel, stage)).toBe(true);
        expect(overlaps(panel, cabinet.play)).toBe(false);
      }
      for (const [index, a] of panels.entries()) {
        for (const b of panels.slice(index + 1)) expect(overlaps(a, b)).toBe(false);
      }
      expect(cabinet.stage.x + cabinet.stage.w).toBe(width - 16);
      expect(layout.bga).toEqual(cabinet.bga);
    });
  }

  const PMS9 = PLAY_MODE_LAYOUTS['9-pms'].lanes.map(({ channel }) => channel);
  const SP5 = ['16', '11', '12', '13', '14', '15'];
  for (const [name, channels, variant] of [
    ['5 KEY', SP5, '5'],
    ['7 KEY', SP7, '7'],
    ['9 KEY', PMS9, '9'],
  ] as const) {
    // 640 is 4:3; 670 is a 1472x1054 browser window.
    for (const width of [640, 670, 700, 760]) {
      it(`keeps the score graph of ${name} beside the play area on a ${width} px stage`, () => {
        const layout = resolveGameplayLayout(
          { laneChannels: [...channels], playVariant: variant },
          resolveNarrowCabinetStage(width),
        );
        const cabinet = resolveCabinetLayout(layout);
        const graph = cabinet.graph!;
        expect(graph.bars.x).toBe(cabinet.play.x + cabinet.play.w + 8);
        expect(cabinet.stage.x).toBe(graph.bars.x + graph.bars.w + 8);
        expect(cabinet.stage.w).toBeGreaterThanOrEqual(240);
        expect(cabinet.bga.w).toBeGreaterThanOrEqual(240);
      });
    }
  }

  it('gives up the score graph when the chart leaves the right-hand column under 240 px beside it', () => {
    // A 9-key generic keyboard's lanes take 126 px more than a 7 KEY play area.
    const channels = PLAY_MODE_LAYOUTS['generic-9'].lanes.map(({ channel }) => channel);
    const cabinetAt = (width: number) =>
      resolveCabinetLayout(
        resolveGameplayLayout({ laneChannels: channels, playVariant: 'generic-9' }, resolveNarrowCabinetStage(width)),
      );
    expect(cabinetAt(640).graph).toBeUndefined();
    expect(cabinetAt(640).bga.w).toBe(254);
    expect(cabinetAt(760).graph).toBeDefined();
  });

  const DP10 = ['16', '11', '12', '13', '14', '15', '21', '22', '23', '24', '25', '26'];
  for (const [name, channels, variant, twoPlayer] of [
    ['14 KEY double play', DP14, '14', false],
    ['10 KEY double play', DP10, '10', false],
    ['14 KEY two players', DP14, '14', true],
    ['10 KEY two players', DP10, '10', true],
  ] as const) {
    for (const width of [640, 691, 760]) {
      it(`splits ${name} to the edges of a ${width} px stage with every panel clear`, () => {
        const stage = twoPlayer ? resolveNarrowCabinetStage(width) : splitDoublePlayStage(width);
        const layout = resolveGameplayLayout({ laneChannels: [...channels], playVariant: variant, twoPlayer }, stage);
        const one = layout.playfield.sides['1P']!;
        const two = layout.playfield.sides['2P']!;
        expect(one.left).toBe(33);
        expect(two.right).toBe(width - 33);
        expect(isSplitPlayfield(layout.playfield)).toBe(true);
        expect(layout.twoPlayer === true).toBe(twoPlayer);
        const cabinet = resolveCabinetLayout(layout);
        expect(cabinet.doublePlay).toBe(true);
        expect(cabinet.graph).toBeUndefined();
        expect(cabinet.secondSide !== undefined).toBe(twoPlayer);
        expect(layout.bga).toEqual(cabinet.bga);
        expect(cabinet.bga.w).toBeGreaterThanOrEqual(120);
        const banks = [
          { x: one.left, y: 0, w: one.right - one.left, h: cabinet.keys.y + cabinet.keys.h },
          { x: two.left, y: 0, w: two.right - two.left, h: cabinet.keys.y + cabinet.keys.h },
        ];
        const panels = [
          cabinet.stage,
          cabinet.controls!,
          cabinet.players,
          cabinet.bga,
          cabinet.judge,
          cabinet.bpm,
          cabinet.tempo,
          cabinet.gauge,
          cabinet.score,
          cabinet.hiSpeed,
          ...(cabinet.secondSide
            ? [cabinet.secondSide.gauge, cabinet.secondSide.score, cabinet.secondSide.hiSpeed]
            : []),
        ];
        for (const panel of panels) {
          expect(inside(panel, stage)).toBe(true);
          for (const bank of banks) expect(overlaps(panel, bank)).toBe(false);
        }
        for (const [index, a] of panels.entries()) {
          for (const b of panels.slice(index + 1)) expect(overlaps(a, b)).toBe(false);
        }
      });
    }
  }

  it('puts the BPM and tempo under the 2P bank in split double play, and in the centre column for two players', () => {
    const stage = resolveNarrowCabinetStage(640);
    const dp = resolveCabinetLayout(
      resolveGameplayLayout({ laneChannels: DP14, playVariant: '14' }, splitDoublePlayStage(640)),
    );
    const battle = resolveCabinetLayout(
      resolveGameplayLayout({ laneChannels: DP14, playVariant: '14', twoPlayer: true }, stage),
    );
    expect(dp.bpm.x).toBeGreaterThan(dp.judge.x + dp.judge.w);
    expect(battle.bpm).toMatchObject({ x: battle.judge.x, w: battle.judge.w });
    expect(battle.tempo).toMatchObject({ x: battle.judge.x, w: battle.judge.w });
    expect(battle.bpm.y).toBeGreaterThan(battle.judge.y + battle.judge.h);
    expect(battle.tempo.y).toBeGreaterThan(battle.bpm.y + battle.bpm.h);
    expect(battle.judge.h).toBeGreaterThanOrEqual(92);
    expect(battle.bga).toEqual({ x: 248, y: 136, w: 144, h: 144 });
  });

  it('keeps a single-play field joint, and a double-play field joint and centred on every built-in stage', () => {
    expect(
      isSplitPlayfield(resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, narrowCabinetStage).playfield),
    ).toBe(false);
    for (const width of [640, 691, 760, 854]) {
      const { playfield } = resolveGameplayLayout(
        { laneChannels: DP14, playVariant: '14' },
        resolveNarrowCabinetStage(width),
      );
      expect(isSplitPlayfield(playfield)).toBe(false);
      // Lanes sit on whole pixels, so an odd width leaves the field half a pixel off.
      expect(Math.abs(playfield.centerX - width / 2)).toBeLessThanOrEqual(0.5);
    }
    expect(
      isSplitPlayfield(resolveGameplayLayout({ laneChannels: DP14, playVariant: '14' }, cabinetStage).playfield),
    ).toBe(false);
    expect(
      isSplitPlayfield(
        resolveGameplayLayout({ laneChannels: DP14, playVariant: '14', twoPlayer: true }, cabinetStage).playfield,
      ),
    ).toBe(true);
  });

  it('matches the 16:9 cabinet when the stage reaches 854 px', () => {
    const layout = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, cabinetStage);
    expect(resolveCabinetLayout({ ...layout, stage: { width: 854 } })).toEqual(resolveCabinetLayout(layout));
  });
});

describe('resolveCabinetLayout for double play', () => {
  const layout = resolveGameplayLayout({ laneChannels: DP14, playVariant: '14' }, cabinetStage);
  const cabinet = resolveCabinetLayout(layout);

  it('centres the lanes on the stage', () => {
    expect(cabinet.doublePlay).toBe(true);
    expect((layout.playfield.left + layout.playfield.right) / 2).toBeCloseTo(cabinetStage.width / 2, 0);
    expect(layout.lanes[0]!.x).toBe(layout.playfield.left);
  });

  it('puts the chart, the BGA and the judgement panel left of the lanes, and the graph right of them', () => {
    for (const panel of [cabinet.stage, cabinet.players, cabinet.bga, cabinet.judge]) {
      expect(panel.x + panel.w).toBeLessThan(layout.playfield.left);
    }
    for (const panel of [cabinet.graph!.header, cabinet.graph!.bars, cabinet.graph!.footer, cabinet.tempo]) {
      expect(panel.x).toBeGreaterThan(layout.playfield.right);
      expect(inside(panel, cabinetStage)).toBe(true);
    }
    expect(layout.bga).toEqual(cabinet.bga);
    expect(cabinet.bga.w).toBeGreaterThan(0);
  });

  it('aligns the controls with the graph column', () => {
    const controls = cabinet.controls!;
    expect(cabinet.graph!.header.y).toBeGreaterThanOrEqual(controls.y + controls.h);
    expect(controls.x).toBeGreaterThan(layout.playfield.right);
    expect(controls.x).toBe(cabinet.graph!.header.x);
    expect(controls.x + controls.w).toBe(cabinet.graph!.header.x + cabinet.graph!.header.w);
  });

  it('uses equal gaps between the panels in both side columns', () => {
    const left = [cabinet.stage, cabinet.players, cabinet.bga, cabinet.judge];
    const right = [cabinet.controls!, cabinet.graph!.header, cabinet.graph!.bars, cabinet.graph!.footer, cabinet.tempo];
    for (const column of [left, right]) {
      for (let index = 1; index < column.length; index += 1) {
        const previous = column[index - 1]!;
        expect(column[index]!.y - previous.y - previous.h).toBe(8);
      }
    }
  });

  it('lays the score, the shared gauge, the hi-speed and the BPM under the keys', () => {
    const under = cabinet.keys.y + cabinet.keys.h;
    for (const panel of [cabinet.score, cabinet.gauge, cabinet.hiSpeed, cabinet.bpm]) {
      expect(panel.y).toBeGreaterThan(under);
      expect(inside(panel, cabinetStage)).toBe(true);
    }
    expect(cabinet.score.x + cabinet.score.w).toBeLessThan(cabinet.gauge.x);
    expect(cabinet.gauge.x + cabinet.gauge.w).toBeLessThan(cabinet.hiSpeed.x);
    expect(cabinet.bpm.y).toBeGreaterThan(cabinet.gauge.y + cabinet.gauge.h);
  });

  it('puts the shared gauge’s box between the two banks of keys', () => {
    const { sides } = layout.playfield;
    expect(cabinet.center!.x).toBeGreaterThanOrEqual(sides['1P']!.right);
    expect(cabinet.center!.x + cabinet.center!.w).toBeLessThanOrEqual(sides['2P']!.left);
  });

  it.each([false, true])('leaves keyboard modes at the margin (twoPlayer=%s)', (twoPlayer) => {
    const keys = Array.from({ length: 50 }, (_, index) => `${index < 25 ? '1' : '2'}${index.toString(36)}`);
    const keyboard = resolveGameplayLayout({ laneChannels: keys, playVariant: '48', twoPlayer }, cabinetStage);
    expect(keyboard.playfield.left).toBeLessThan(40);
    expect(resolveCabinetLayout(keyboard).doublePlay).toBe(false);
  });
});

describe('two-player cabinet layout', () => {
  it.each([
    ['14', DP14],
    ['10', ['16', '11', '12', '13', '14', '15', '21', '22', '23', '24', '25', '26']],
  ] as const)('places %s banks on opposite edges with a central monitor', (playVariant, laneChannels) => {
    const layout = resolveGameplayLayout({ laneChannels, playVariant, twoPlayer: true }, cabinetStage);
    const cabinet = resolveCabinetLayout(layout);
    const one = layout.playfield.sides['1P']!;
    const two = layout.playfield.sides['2P']!;
    expect(layout.twoPlayer).toBe(true);
    expect(cabinet.doublePlay).toBe(false);
    expect(one.left).toBe(33);
    expect(two.right).toBe(cabinetStage.width - 33);
    expect(layout.bga).toEqual(cabinet.bga);
    expect(cabinet.bga.x).toBeGreaterThan(one.right);
    expect(cabinet.bga.x + cabinet.bga.w).toBeLessThan(two.left);
    expect(cabinet.bga.x).toBe(cabinet.judge.x);
    expect(cabinet.bga.w).toBe(cabinet.judge.w);
    expect(cabinet.bpm.x).toBe(cabinet.judge.x);
    expect(cabinet.gauge.x).toBe(one.left);
    expect(cabinet.gauge.w).toBe(Math.max(194, one.right - one.left));
    expect(cabinet.secondSide!.gauge.x + cabinet.secondSide!.gauge.w).toBe(two.right);
    expect(cabinet.secondSide!.gauge.w).toBe(Math.max(194, two.right - two.left));
    expect(cabinet.gauge.y).toBeGreaterThan(cabinet.keys.y + cabinet.keys.h);
    expect(cabinet.center).toBeUndefined();
    expect(cabinet.graph).toBeDefined();
    expect(cabinet.progress).toBeDefined();
    expect(cabinet).not.toHaveProperty('maxCombo');
    expect(cabinet).not.toHaveProperty('time');
    expect(cabinet.secondSide).not.toHaveProperty('maxCombo');
    expect(cabinet.players.h).toBeGreaterThanOrEqual(46);
    expect(cabinet.judge.h).toBeGreaterThanOrEqual(84);
    const panels = [
      cabinet.controls!,
      cabinet.graph!.header,
      cabinet.graph!.bars,
      cabinet.graph!.footer,
      cabinet.progress!,
      cabinet.stage,
      cabinet.score,
      cabinet.secondSide!.score,
      cabinet.bga,
      cabinet.gauge,
      cabinet.secondSide!.gauge,
      cabinet.hiSpeed,
      cabinet.secondSide!.hiSpeed,
      cabinet.players,
      cabinet.judge,
      cabinet.bpm,
      cabinet.tempo,
    ];
    for (const [index, panel] of panels.entries()) {
      expect(inside(panel, cabinetStage)).toBe(true);
      expect(panel.w).toBeGreaterThan(0);
      expect(panel.h).toBeGreaterThan(0);
      for (const other of panels.slice(index + 1)) expect(overlaps(panel, other)).toBe(false);
    }
    // The scratch stays outside each bank, and keys retain their single-play widths.
    const ordered = [...layout.lanes].sort((a, b) => a.x - b.x);
    expect(ordered[0]!.channel).toBe('16');
    expect(ordered.at(-1)!.channel).toBe('26');
    expect(layout.lanes.find((lane) => lane.channel === '11')!.w).toBe(24);
    const dp = resolveGameplayLayout({ laneChannels, playVariant }, cabinetStage);
    expect(resolveCabinetLayout(dp).doublePlay).toBe(true);
    expect(dp.playfield.right - dp.playfield.left).toBeLessThan(layout.playfield.right - layout.playfield.left);
  });

  it('keeps the 7-key gauge, score and hi-speed boxes for 5-key banks', () => {
    const DP10 = ['16', '11', '12', '13', '14', '15', '21', '22', '23', '24', '25', '26'];
    const seven = resolveCabinetLayout(
      resolveGameplayLayout({ laneChannels: DP14, playVariant: '14', twoPlayer: true }, cabinetStage),
    );
    const five = resolveCabinetLayout(
      resolveGameplayLayout({ laneChannels: DP10, playVariant: '10', twoPlayer: true }, cabinetStage),
    );
    expect(seven.score).toEqual({ x: 33, y: 407, w: 115, h: 57 });
    expect(seven.hiSpeed).toEqual({ x: 156, y: 407, w: 71, h: 57 });
    expect(seven.secondSide!.score).toEqual({ x: 627, y: 407, w: 115, h: 57 });
    expect(seven.secondSide!.hiSpeed).toEqual({ x: 750, y: 407, w: 71, h: 57 });
    expect(five.score).toEqual(seven.score);
    expect(five.hiSpeed).toEqual(seven.hiSpeed);
    expect(five.secondSide!.score).toEqual(seven.secondSide!.score);
    expect(five.secondSide!.hiSpeed).toEqual(seven.secondSide!.hiSpeed);
    expect(seven.gauge).toEqual({ x: 33, y: 387, w: 194, h: 12 });
    expect(seven.secondSide!.gauge).toEqual({ x: 627, y: 387, w: 194, h: 12 });
    expect(five.gauge).toEqual(seven.gauge);
    expect(five.secondSide!.gauge).toEqual(seven.secondSide!.gauge);
    expect(five.play).toEqual(seven.play);
  });
});

describe('resolveScorePace', () => {
  const half = { exScore: 400, exScoreMax: 1000, totalNotes: 500, perfect: 200, great: 50 };

  it('paces the AAA line by the notes judged when the host names no target', () => {
    expect(resolveScorePace(half)).toEqual({
      exScore: 400,
      max: 1000,
      progress: 0.5,
      target: { label: 'AAA', exScore: 889, pace: 445, diff: -45 },
    });
  });

  it('paces the host target and the best record', () => {
    const pace = resolveScorePace({ ...half, targetEXScore: 700, targetLabel: 'RIVAL', bestEXScore: 760 });
    expect(pace.target).toEqual({ label: 'RIVAL', exScore: 700, pace: 350, diff: 50 });
    expect(pace.best).toEqual({ label: 'MY BEST', exScore: 760, pace: 380, diff: 20 });
  });

  it('takes where the host target stands now in place of the share, when the host knows it', () => {
    const pace = resolveScorePace({ ...half, targetEXScore: 700, targetPaceEXScore: 420, targetLabel: 'GHOST' });
    expect(pace.target).toEqual({ label: 'GHOST', exScore: 700, pace: 420, diff: -20 });
    // Without a target the AAA line paces by share, whatever pace is given.
    expect(resolveScorePace({ ...half, targetPaceEXScore: 420 }).target.pace).toBe(445);
  });

  it('paces by the notes judged, whatever else the POOR shown counts in', () => {
    // Under LR2: 250 notes judged, and 40 empty POORs and mine hits in the POOR.
    const judgmentTotals = { notePoor: 0, emptyPoor: 30, judgedNotes: 250, comboBreaks: 0, missCount: 40 };
    const lr2 = { ...half, poor: 40, targetEXScore: 700, bestEXScore: 760 };
    const pace = resolveScorePace({ ...lr2, judgmentTotals });
    expect(pace).toMatchObject({ progress: 0.5, target: { pace: 350 }, best: { pace: 380 } });
    expect(resolveScorePace({ ...half, poor: 40, judgmentTotals }).target).toMatchObject({ label: 'AAA', pace: 445 });
  });

  it('holds everything at zero before the first judgement', () => {
    const pace = resolveScorePace({ exScoreMax: 1000, totalNotes: 500, bestEXScore: 0 });
    expect(pace.progress).toBe(0);
    expect(pace.target.pace).toBe(0);
    expect(pace.best).toBeUndefined();
  });
});

describe('formatScoreDiff', () => {
  it('signs four digits', () => {
    expect(formatScoreDiff(168)).toBe('+0168');
    expect(formatScoreDiff(-3)).toBe('-0003');
    expect(formatScoreDiff(0)).toBe('±0000');
  });
});

describe('resolveStageLabel', () => {
  const stages = [{ title: 'a' }, { title: 'b' }, { title: 'c' }];

  it('names a single chart, a course stage and its last', () => {
    expect(resolveStageLabel(undefined)).toBe('FREE PLAY');
    expect(resolveStageLabel(undefined, true)).toBe('PRACTICE PLAY');
    expect(resolveStageLabel({ kind: 'expert', title: 'Course', stages, stageIndex: 0 }, true)).toBe('1ST STAGE');
    expect(resolveStageLabel({ kind: 'expert', title: 'Course', stages, stageIndex: 0 })).toBe('1ST STAGE');
    expect(resolveStageLabel({ kind: 'grade', title: 'Dan', stages, stageIndex: 1 })).toBe('2ND STAGE');
    expect(resolveStageLabel({ kind: 'grade', title: 'Dan', stages, stageIndex: 2 })).toBe('FINAL STAGE');
  });

  it('names a NONSTOP run by its course', () => {
    expect(resolveStageLabel({ kind: 'nonstop', title: 'Marathon', stages, stageIndex: 0 })).toBe('Marathon');
  });
});

describe('resolveDifficultyName', () => {
  const chart = (difficulty?: number, fileLabel = 'song.bms', totalNotes?: number) => {
    const json = createEmptyJSON('bms');
    if (difficulty !== undefined) json.metadata.difficulty = difficulty;
    return { chart: json, fileLabel, ...(totalNotes !== undefined ? { totalNotes } : {}) };
  };

  it('names #DIFFICULTY 1 to 5', () => {
    expect(resolveDifficultyName(chart(4))).toBe('ANOTHER');
    expect(resolveDifficultyName(chart(1))).toBe('BEGINNER');
    expect(resolveDifficultyName(chart(6))).toBe('UNSPECIFIED');
    expect(resolveDifficultyName(chart())).toBe('UNSPECIFIED');
    expect(resolveDifficultyName(undefined)).toBeUndefined();
  });

  it('marks a difficulty estimated from the names with ?, and from the note count with ??', () => {
    expect(resolveDifficultyName(chart(undefined, 'song_7h.bms', 1500))).toBe('HYPER?');
    expect(resolveDifficulty(chart(undefined, 'song_7h.bms'))).toEqual({ name: 'HYPER', basis: 'names' });
    expect(resolveDifficultyName(chart(undefined, 'song.bms', 1500))).toBe('ANOTHER??');
    expect(resolveDifficulty(chart(undefined, 'song.bms', 1500))).toEqual({ name: 'ANOTHER', basis: 'notes' });
    expect(resolveDifficultyName(chart(2, 'song_7h.bms', 1500))).toBe('NORMAL');
    expect(resolveDifficulty(chart())).toEqual({ name: 'UNSPECIFIED' });
  });
});

it('rotates scratches once every four chart beats, wrapping count-in beats', () => {
  for (const [beat, angle] of [
    [0, 0],
    [1, Math.PI / 2],
    [2, Math.PI],
    [3, Math.PI * 1.5],
    [4, 0],
    [8, 0],
    [-1, Math.PI * 1.5],
  ] as const) {
    expect(resolveScratchAngle(beat)).toBeCloseTo(angle);
  }
  expect(resolveScratchAngle(NaN)).toBe(0);
});

it.each([
  { laneChannels: SP7, twoPlayer: false },
  { laneChannels: DP14, twoPlayer: false },
  { laneChannels: DP14, twoPlayer: true },
])('keeps extended lanes close to keys and vertically centers the caption: %j', ({ laneChannels, twoPlayer }) => {
  const layout = resolveGameplayLayout({ laneChannels, laneCount: laneChannels.length, twoPlayer }, cabinetStage);
  const cabinet = resolveCabinetLayout(layout);
  expect(layout.playfield.judgementY).toBe(333);
  expect(cabinet.keys.y - layout.playfield.judgementY).toBe(2);
  expect(cabinet.gaugeLabelY).toBe((cabinet.keys.y + cabinet.keys.h + cabinet.gauge.y) / 2);
  expect(cabinet.score.y - cabinet.keys.y - cabinet.keys.h).toBeGreaterThanOrEqual(10);
});

it('labels automated lane banks and distinguishes the ghost from live input', () => {
  expect(resolveLanePlayLabel({}, '1P')).toBeUndefined();
  expect(resolveLanePlayLabel({ autoplay: true }, '1P')).toBe('AUTO PLAY');
  expect(resolveLanePlayLabel({ autoplay: true }, '2P')).toBe('AUTO PLAY');
  expect(resolveLanePlayLabel({ ghostSide: '2P' }, '1P')).toBeUndefined();
  expect(resolveLanePlayLabel({ autoplay: true, ghostSide: '2P' }, '2P')).toBe('GHOST PLAY');
});

it('scratch input moves clockwise or counterclockwise and preserves its initial angle', () => {
  expect(resolveScratchAngle(0, { angle: 1, direction: 1, atMs: 100 }, 100)).toBeCloseTo(1);
  expect(resolveScratchAngle(0, { angle: 1, direction: 1, atMs: 100 }, 220)).toBeGreaterThan(1);
  expect(resolveScratchAngle(0, { angle: 1, direction: -1, atMs: 100 }, 160)).toBeLessThan(1);
});

it('formatRulesetLabel names each ruleset in capitals, DX Mode by its name', () => {
  expect(['lr2', 'beatoraja', 'dx', 'plugout'].map(formatRulesetLabel)).toEqual([
    'LR2',
    'BEATORAJA',
    'DX MODE',
    'PLUGOUT',
  ]);
});

describe('formatPacemakerLabel', () => {
  it('leads a short name with PACEMAKER and lets a long one stand alone', () => {
    expect(formatPacemakerLabel('RANK AAA+')).toBe('PACEMAKER RANK AAA+');
    expect(formatPacemakerLabel('MAX')).toBe('PACEMAKER MAX');
    expect(formatPacemakerLabel('SCORE RATE 90%')).toBe('SCORE RATE 90%');
    expect(formatPacemakerLabel('IR RANK TOP 50%')).toBe('IR RANK TOP 50%');
  });
});

it('keeps the 9 KEY keys clear of the notes centred on the judgement line, and the panels below in place', () => {
  const laneChannels = ['11', '12', '13', '14', '15', '22', '23', '24', '25'];
  const layout = resolveGameplayLayout({ laneChannels, playVariant: '9' }, cabinetStage);
  const { keys, gauge, score } = resolveCabinetLayout(layout);
  const overhang = resolveButtonNoteHeight(layout.lanes[0]!.w, findWhiteLaneWidth(layout.lanes)) / 2;
  expect(overhang).toBeGreaterThan(0);
  expect(keys.y - layout.playfield.judgementY).toBe(2 + overhang);
  const flat = resolveCabinetLayout({ ...layout, lanes: [] });
  expect(keys.y + keys.h).toBe(flat.keys.y + flat.keys.h);
  expect([gauge, score]).toEqual([flat.gauge, flat.score]);
});
