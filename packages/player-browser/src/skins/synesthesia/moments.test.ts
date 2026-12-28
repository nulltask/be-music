import { describe, expect, it, vi } from 'vite-plus/test';
import { Container, Graphics } from 'pixi.js';
import { cabinetStage, resolveGameplayLayout, tallStage } from '@be-music/player-skin-sdk';
import type { ChildPool } from '../pixi-kit/index.ts';
import { addHUDNumber, addHUDText } from '../pixi-kit/index.ts';
import { resolveGrooveRect } from './layout.ts';
import { COMBO_MILESTONE_SETTING, drawSynesthesiaMoments, resolveMomentLanes } from './moments.ts';

vi.mock('../pixi-kit/index.ts', () => ({
  addHUDText: vi.fn(() => ({ alpha: 1 })),
  addHUDNumber: vi.fn(() => []),
}));

const SP7 = ['16', '11', '12', '13', '14', '15', '18', '19'];
const DP14 = [...SP7, '21', '22', '23', '24', '25', '28', '29', '26'];

describe('100-combo milestones', () => {
  it.each(['SP', 'DP', 'two-player', 'portrait'])('centres the outlined count on the %s BGA', (mode) => {
    const layout = resolveGameplayLayout(
      {
        laneChannels: mode === 'DP' ? DP14 : SP7,
        playVariant: mode === 'DP' ? '14' : '7',
        twoPlayer: mode === 'two-player',
      },
      mode === 'portrait' ? tallStage : cabinetStage,
    );
    expect(layout.bga).toBeDefined();
    const bga = layout.bga!;
    vi.mocked(addHUDNumber).mockClear();
    vi.mocked(addHUDText).mockClear();
    const chrome = new Container();
    const layer = new Container();
    const graphics = new Graphics();
    const pool = { acquireGraphics: () => graphics } as unknown as ChildPool;
    const runtime = { nowMs: 100, combo: 100, effects: 'reduced' } as const;
    const settings = { [COMBO_MILESTONE_SETTING.id]: true };
    drawSynesthesiaMoments(chrome, layer, runtime, 0, pool, layout, 236, settings);
    drawSynesthesiaMoments(chrome, layer, { ...runtime, nowMs: 300 }, 0, pool, layout, 236, settings);
    const count = vi.mocked(addHUDNumber).mock.lastCall!;
    const caption = vi.mocked(addHUDText).mock.lastCall!;
    expect(count.slice(1, 4)).toEqual(['100', bga.x + bga.w / 2, bga.y + bga.h / 2]);
    expect(count[4]?.stroke).toMatchObject({ color: 0x000000 });
    expect(caption[1]).toBe('COMBO');
    expect(caption[4]?.stroke).toMatchObject({ color: 0x000000 });
    graphics.destroy();
    chrome.destroy();
    layer.destroy();
  });

  it.each([undefined, false])('does not display when the setting is %s', (enabled) => {
    vi.mocked(addHUDNumber).mockClear();
    const layout = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, cabinetStage);
    const chrome = new Container();
    const layer = new Container();
    const graphics = new Graphics();
    const pool = { acquireGraphics: () => graphics } as unknown as ChildPool;
    const settings = enabled === undefined ? undefined : { [COMBO_MILESTONE_SETTING.id]: enabled };
    drawSynesthesiaMoments(chrome, layer, { nowMs: 100, combo: 100 }, 0, pool, layout, 236, settings);
    expect(COMBO_MILESTONE_SETTING.default).toBe(false);
    expect(addHUDNumber).not.toHaveBeenCalled();
    graphics.destroy();
    chrome.destroy();
    layer.destroy();
  });
});

describe('CLEAR LINE placement', () => {
  it.each(['SP', 'DP', 'two-player', 'portrait', 'touch'])('centres the effect on the %s gauge', (mode) => {
    vi.mocked(addHUDText).mockClear();
    const layout = resolveGameplayLayout(
      {
        laneChannels: mode === 'DP' ? DP14 : SP7,
        playVariant: mode === 'DP' ? '14' : '7',
        twoPlayer: mode === 'two-player',
        layoutMode: mode === 'touch' ? 'touch' : 'standard',
      },
      mode === 'portrait' ? tallStage : cabinetStage,
    );
    const chrome = new Container();
    const layer = new Container();
    const graphics = new Graphics();
    const pool = { acquireGraphics: () => graphics } as unknown as ChildPool;
    for (const [nowMs, gauge] of [
      [0, 0],
      [100, 80],
      [300, 80],
    ]) {
      drawSynesthesiaMoments(chrome, layer, { nowMs, gauge, effects: 'reduced' }, 0, pool, layout, 236);
    }
    const call = vi
      .mocked(addHUDText)
      .mock.calls.filter((args) => args[1] === 'CLEAR LINE')
      .at(-1)!;
    const groove = resolveGrooveRect(layout);
    expect(call[2]).toBe(groove.x + groove.w / 2);
    expect(call[3]).toBe(groove.y + groove.h / 2);
    expect(call[4]).toMatchObject({ anchorX: 0.5, anchorY: 0.5, maxWidth: groove.w - 8 });
    graphics.destroy();
    chrome.destroy();
    layer.destroy();
  });
});

function layoutFor(mode: string) {
  return resolveGameplayLayout(
    {
      // A battle is two 7-key banks of a 14-key layout.
      laneChannels: mode === 'DP' || mode === 'two-player' ? DP14 : SP7,
      playVariant: mode === 'DP' || mode === 'two-player' ? '14' : '7',
      twoPlayer: mode === 'two-player',
    },
    mode === 'portrait' ? tallStage : cabinetStage,
  );
}

/** Draws the moments for each runtime in turn and returns the HUD texts drawn last, with their x and y. */
function drawTexts(mode: string, runtimes: readonly Parameters<typeof drawSynesthesiaMoments>[2][]) {
  const layout = layoutFor(mode);
  const chrome = new Container();
  const layer = new Container();
  const graphics = new Graphics();
  const pool = { acquireGraphics: () => graphics } as unknown as ChildPool;
  for (const runtime of runtimes) {
    vi.mocked(addHUDText).mockClear();
    drawSynesthesiaMoments(chrome, layer, runtime, 0, pool, layout, 236);
  }
  const texts = vi.mocked(addHUDText).mock.calls.map((args) => ({
    text: args[1],
    x: args[2],
    y: args[3],
    maxWidth: args[4]?.maxWidth,
  }));
  graphics.destroy();
  chrome.destroy();
  layer.destroy();
  return { layout, texts };
}

describe('resolveMomentLanes', () => {
  it('takes each play side present, with the judgement word where the skin puts it', () => {
    const sp = layoutFor('SP');
    const side = sp.playfield.sides['1P']!;
    expect(resolveMomentLanes(sp, 236)).toEqual([
      {
        side: '1P',
        cx: (side.left + side.right) / 2,
        half: (side.right - side.left) / 2,
        top: sp.playfield.top,
        bottom: sp.playfield.judgementY,
        wordY: 236,
      },
    ]);
    expect(resolveMomentLanes(layoutFor('DP'), 236).map((bank) => bank.side)).toEqual(['1P', '2P']);
    expect(resolveMomentLanes(layoutFor('two-player'), 236).map((bank) => bank.side)).toEqual(['1P', '2P']);
  });

  it("moves a side's judge line and judgement word with its LIFT", () => {
    const layout = layoutFor('DP');
    const lifted = {
      ...layout,
      playfield: {
        ...layout.playfield,
        sides: {
          ...layout.playfield.sides,
          '2P': { ...layout.playfield.sides['2P']!, judgementY: layout.playfield.judgementY - 40 },
        },
      },
    };
    const [one, two] = resolveMomentLanes(lifted, 236);
    expect(one).toMatchObject({ bottom: layout.playfield.judgementY, wordY: 236 });
    expect(two).toMatchObject({ bottom: layout.playfield.judgementY - 40, wordY: 196 });
  });

  it('falls back on the whole playfield when the layout names no side', () => {
    const layout = layoutFor('SP');
    const bare = { ...layout, playfield: { ...layout.playfield, sides: {} } };
    const { left, right } = layout.playfield;
    expect(resolveMomentLanes(bare, 236)).toEqual([
      expect.objectContaining({ side: '1P', cx: (left + right) / 2, wordY: 236 }),
    ]);
  });
});

describe('count-in and full combo in the lanes', () => {
  it.each(['SP', 'DP', 'two-player', 'portrait'])(
    'shows READY on each %s side where the judgement word sits',
    (mode) => {
      const { layout, texts } = drawTexts(mode, [{ nowMs: 0, chartMs: -1000 }]);
      const ready = texts.filter((call) => call.text === 'READY');
      expect(ready.map(({ x, y }) => ({ x, y }))).toEqual(
        resolveMomentLanes(layout, 236).map((bank) => ({ x: bank.cx, y: bank.wordY })),
      );
    },
  );

  it.each([
    ['SP', ['1P']],
    ['DP', ['1P', '2P']],
    ['two-player', ['1P']],
    ['portrait', ['1P']],
  ] as const)('shows FULL COMBO inside the %s lanes of %j', (mode, sides) => {
    const notes = { totalNotes: 10, bad: 0, poor: 0 };
    const { layout, texts } = drawTexts(mode, [
      { nowMs: 0, ...notes },
      { nowMs: 100, ...notes, perfect: 10, combo: 10 },
      { nowMs: 600, ...notes, perfect: 10, combo: 10 },
    ]);
    const banks = resolveMomentLanes(layout, 236).filter((bank) => (sides as readonly string[]).includes(bank.side));
    const fullCombo = texts.filter((call) => call.text === 'FULL COMBO');
    expect(fullCombo.map((call) => call.x)).toEqual(banks.map((bank) => bank.cx));
    for (const [index, bank] of banks.entries()) {
      const call = fullCombo[index]!;
      expect(call.y).toBeGreaterThan(bank.top);
      expect(call.y).toBeLessThan(bank.bottom);
      expect(call.maxWidth).toBeLessThanOrEqual(bank.half * 2);
    }
  });

  it('shows FULL COMBO on the last note of a play whose POOR counts empty POORs and mine hits', () => {
    // 2 empty POORs and a mine hit under LR2: no note missed, and none judged by them either.
    const at = (nowMs: number, perfect: number) => ({
      nowMs,
      totalNotes: 10,
      perfect,
      combo: perfect,
      poor: 3,
      judgmentTotals: { notePoor: 0, emptyPoor: 2, judgedNotes: perfect, comboBreaks: 0, missCount: 3 },
    });
    const shows = (...runtimes: ReturnType<typeof at>[]) =>
      drawTexts('SP', runtimes).texts.some((call) => call.text === 'FULL COMBO');
    expect(shows(at(0, 8), at(100, 9), at(600, 9))).toBe(false);
    expect(shows(at(0, 9), at(100, 10), at(600, 10))).toBe(true);
  });
});
