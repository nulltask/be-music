import type { BeMusicResultData } from '@be-music/player-skin-sdk';
import { Container } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { PixiResultFrame } from '../../pixi-kit/index.ts';
import { addSynesthesiaText } from '../figures.ts';
import { HaloField } from './field.ts';
import { haloPalette } from './palette.ts';
import { haloResultSkin } from './result.ts';

// Keep the real Pixi layout, but avoid canvas font measurement and the particle shader in Node.
vi.mock('../figures.ts', () => ({ addSynesthesiaText: vi.fn() }));
const text = vi.mocked(addSynesthesiaText);
const labels = () => text.mock.calls.map(([, label]) => label);

function frame(overrides: Partial<BeMusicResultData> = {}): PixiResultFrame {
  return {
    layer: new Container(),
    backdrop: new Container(),
    result: {
      score: { total: 10, perfect: 8, great: 2, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 18, score: 90000 },
      maxCombo: 10,
      gauge: 95.6,
      cleared: true,
      playSeconds: 30,
      chart: {
        chartPath: 'track/chart.bms',
        title: 'Track title',
        totalNotes: 10,
        chart: { events: [], bms: { player: 1 } },
      } as unknown as BeMusicResultData['chart'],
      gaugeHistory: [{ progress: 0.5, value: 45 }],
      scoreHistory: [{ progress: 0.5, exScore: 9 }],
      ...overrides,
    },
    designWidth: 854,
    designHeight: 480,
    rankLabel: 'AAA',
    ratePercent: 90,
    effects: 'full',
    elapsedMs: Infinity,
    shownMs: 2000,
    nowMs: 5000,
    chartImage: () => undefined,
    settings: {},
  };
}

describe('Halo result', () => {
  beforeEach(() => {
    text.mockClear();
    vi.spyOn(HaloField.prototype, 'update').mockImplementation(() => {});
  });

  it('tints the grade ring and result graphs with the selected scheme', () => {
    const settings = { colorScheme: 'glacier' };
    const colors = haloPalette(settings);
    haloResultSkin.render({ ...frame(), settings });
    expect(vi.mocked(HaloField.prototype.update).mock.lastCall?.[8]).toBe(colors);
    expect(text.mock.calls.find(([, label]) => label === '90.00%')?.[4]?.fill).toBe(colors.secondary);
    expect(text.mock.calls.find(([, label]) => label === '18 / 20')?.[4]?.fill).toBe(colors.accent);
  });

  it.each([
    [5, '0:05'],
    [60, '1:00'],
    [205, '3:25'],
    [3601, '60:01'],
  ] as const)('shows %i seconds of play as %s', (playSeconds, expected) => {
    haloResultSkin.render(frame({ playSeconds }));
    const values = labels();
    expect(values.indexOf('PLAY TIME')).toBeGreaterThanOrEqual(0);
    expect(values[values.indexOf('PLAY TIME') + 1]).toBe(expected);
  });

  it('keeps the grade centred on the same field when the stage turns portrait', () => {
    const scene = frame();
    for (const [designWidth, designHeight] of [
      [854, 480],
      [480, 854],
    ] as const) {
      text.mockClear();
      haloResultSkin.render({ ...scene, designWidth, designHeight });
      const [, , , drive, , cx, cy, radius] = vi.mocked(HaloField.prototype.update).mock.lastCall!;
      expect(drive).toBeGreaterThanOrEqual(0);
      expect(drive).toBeLessThanOrEqual(1);
      expect(text.mock.calls.find(([, label]) => label === 'AAA')?.slice(2, 4)).toEqual([cx, cy]);
      const title = text.mock.calls.find(([, label]) => label === 'Track title')!;
      if (designWidth > designHeight) expect(title[2]).toBeGreaterThan(cx + radius);
      else expect(title[3]).toBeGreaterThan(cy + radius);
      expect(scene.backdrop.children).toHaveLength(1);
      scene.layer.removeChildren();
    }
    const field = scene.backdrop.children[0]!;
    scene.backdrop.destroy({ children: true });
    expect(field.destroyed).toBe(true);
  });

  it('settles immediately with effects off, keeping the played gauge separate from a switched graph', () => {
    const scene = frame({
      autoPlay: true,
      gaugeType: 'GROOVE',
      gaugeGraphType: 'HARD',
      secondPlayer: { ...frame().result, gauge: 53 },
    });
    haloResultSkin.render({ ...scene, effects: 'off', elapsedMs: 0 });
    expect(scene.layer.alpha).toBe(1);
    expect(labels()).toEqual(
      expect.arrayContaining([
        'STAGE CLEAR',
        'FULL COMBO',
        'AUTO PLAY',
        '90.00%',
        '90000',
        '18 / 20',
        'GROOVE GAUGE',
        '96%',
        'HARD GRAPH',
        '2P EX',
        '18/20',
        '2P GAUGE',
        '53%',
      ]),
    );
  });

  it('scrolls past reached stages even after skipping the entrance, dimming unreached ones', () => {
    const scene = frame({
      run: 'course',
      cleared: false,
      course: {
        kind: 'grade',
        title: '',
        stages: Array.from({ length: 6 }, (_, i) => ({ title: `Stage ${i + 1}`, artist: `Artist ${i + 1}` })),
      },
      courseRun: { stagesPlayed: 3 },
    });
    scene.lang = 'ja';
    haloResultSkin.render(scene);
    expect(labels()).toEqual(
      expect.arrayContaining(['COURSE FAILED', 'DAN', '無題のコース', '3 / 6 STAGES', 'Stage 1']),
    );
    expect(labels()).not.toContain('Track title');
    expect(labels()).not.toContain('Stage 6');
    text.mockClear();
    haloResultSkin.render({ ...scene, layer: new Container(), shownMs: 4000 });
    expect(labels()).not.toContain('Stage 1');
    expect(labels()).toContain('Artist 6');
    const stageAlpha = (name: string) => text.mock.calls.find(([, label]) => label === name)![0].alpha;
    expect(stageAlpha('Stage 6')).toBeLessThan(stageAlpha('Stage 3'));
  });
});
