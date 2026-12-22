import { DEFAULT_PLAY_OPTIONS, type BeMusicSelectActions, type LibraryChart } from '@be-music/player-skin-sdk';
import { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { addSkinText, collectHitAreas, type PixiSelectFrame } from '../../pixi-kit/index.ts';
import { quickPlayOptions } from '../select-play-options.ts';
import { haloDecideSkin } from './decide.ts';
import { fieldPose, HaloField } from './field.ts';
import { fitLabel } from './labels.ts';
import { COLOR_SCHEME_SETTING, haloPalette } from './palette.ts';
import { haloBreadcrumb, haloOrbit, haloSelectSkin } from './select.ts';

vi.mock('../../pixi-kit/index.ts', async (original) => ({
  ...(await original<typeof import('../../pixi-kit/index.ts')>()),
  addSkinText: vi.fn(() => new Container()),
}));

function controls(): BeMusicSelectActions {
  return {
    play: vi.fn(),
    autoPlay: vi.fn(),
    practice: vi.fn(),
    toggleReadme: vi.fn(),
    activateSearch: vi.fn(),
    setPlayOption: vi.fn(),
    cyclePlayOption: vi.fn(),
  };
}

const chart = {
  title: 'Afterglow',
  artist: 'Waves',
  bpm: 150,
  playLevel: 8,
  totalNotes: 21,
  chart: { events: [], bms: { player: 1 }, bmson: { info: {} }, metadata: {} },
} as unknown as LibraryChart;

describe('Halo', () => {
  it('uses the original mint and gold for old or invalid settings and resolves a distinct palette per choice', () => {
    const original = haloPalette({ colorScheme: COLOR_SCHEME_SETTING.default });
    expect(original).toMatchObject({ primary: 0x66f5d2, secondary: 0xffcf86 });
    expect(haloPalette({})).toBe(original);
    for (const colorScheme of ['unknown', 'constructor', true]) {
      expect(haloPalette({ colorScheme })).toBe(original);
    }
    const palettes = COLOR_SCHEME_SETTING.options.map(({ value }) => haloPalette({ colorScheme: value }));
    expect(new Set(palettes.map((palette) => palette.primary)).size).toBe(4);
    expect(new Set(palettes.map((palette) => palette.base)).size).toBe(4);
  });

  it('ends a long stationary title with an ellipsis without splitting a combining mark', () => {
    const measure = (value: string) => value.length;
    expect(fitLabel('Halo', 4, measure)).toBe('Halo');
    expect(fitLabel('Aか\u3099BCD', 3, measure)).toBe('A…');
    expect(fitLabel('Aか\u3099BCD', 4, measure)).toBe('Aか\u3099…');
  });

  it('keeps a static print with effects off and limits energy and density on reduced', () => {
    expect(fieldPose(30, 1, 'off')).toEqual(fieldPose(0, 0, 'off'));
    expect(fieldPose(2, 4, 'reduced')).toEqual({ time: 0.7, energy: 0.25, stride: 2 });
    expect(fieldPose(2, 4, 'full')).toEqual({ time: 2, energy: 1, stride: 1 });
    expect(fieldPose(2, -1, 'full').energy).toBe(0);
  });

  it('keeps the focused folder or search visible in a deep library', () => {
    const base = { searchQuery: '', folderLabel: undefined };
    expect(haloBreadcrumb(base)).toBe('Library');
    expect(haloBreadcrumb({ ...base, folderLabel: 'PMS' })).toBe('Library › PMS');
    expect(haloBreadcrumb({ ...base, folderPath: ['Folders', 'Local', 'Mix'] })).toBe('… › Local › Mix');
    expect(haloBreadcrumb({ ...base, lang: 'ja', searchQuery: 'Mix' })).toBe('検索: Mix');
  });

  it('shares the option steps and resets with Synesthesia', () => {
    const actions = controls();
    const items = quickPlayOptions({ playOptions: DEFAULT_PLAY_OPTIONS, actions, focusedChart: undefined });
    expect(items).toHaveLength(6);
    items[0]!.step!(-1);
    expect(actions.cyclePlayOption).toHaveBeenCalledWith('random1P', -1);
    items[0]!.reset!();
    expect(actions.setPlayOption).toHaveBeenCalledWith('random1P', DEFAULT_PLAY_OPTIONS.random1P);
  });

  it.each([
    [854, 480],
    [480, 854],
  ])('keeps controls clear of rows and hands off the ring at %i × %i', (width, height) => {
    const update = vi.spyOn(HaloField.prototype, 'update').mockImplementation(() => {});
    const renderer = haloSelectSkin.createRenderer();
    const actions = controls();
    const layout = height > width ? haloSelectSkin.portraitLayout! : haloSelectSkin.layout;
    const frame = {
      designWidth: width,
      designHeight: height,
      layer: new Container(),
      actions,
      effects: 'full',
      focusedChart: chart,
      entries: [{ kind: 'chart', chart }],
      firstVisibleIndex: 0,
      visibleRows: 7,
      selectedIndex: 0,
      chartBestRecord: () => ({ lamp: 'EASY' }),
      chartImage: () => undefined,
      hasReadme: true,
      playOptions: DEFAULT_PLAY_OPTIONS,
      searchQuery: '',
      totalCharts: 1,
      cursorChangedAt: 0,
    } as unknown as PixiSelectFrame;
    const hits = collectHitAreas(() => renderer.render(frame));
    for (const hit of hits) {
      expect(hit.x + hit.w).toBeLessThanOrEqual(width);
      expect(hit.y + hit.h).toBeLessThanOrEqual(height);
      expect(
        hit.x + hit.w <= layout.listX || hit.y + hit.h <= layout.listTop || hit.y >= height - layout.listBottomInset,
      ).toBe(true);
    }
    for (const action of [
      actions.play,
      actions.autoPlay,
      actions.practice,
      actions.activateSearch,
      actions.toggleReadme,
    ]) {
      expect(hits.some((hit) => hit.action === action)).toBe(true);
    }
    expect(vi.mocked(addSkinText).mock.calls.some(([, value]) => value.includes('undefined'))).toBe(false);
    const { cx, cy, radius } = haloOrbit(width, height, 1);
    expect([cx, cy]).toEqual([width / 2, height / 2]);
    renderer.tick(haloSelectSkin.outroMs!, chart, 0);
    expect(update.mock.lastCall?.slice(5)).toEqual([cx, cy, radius, haloPalette()]);
    const settings = { colorScheme: 'sakura' };
    collectHitAreas(() => renderer.render({ ...frame, settings, layer: new Container() }));
    renderer.tick(haloSelectSkin.outroMs!, chart, 0);
    expect(update.mock.lastCall?.slice(5)).toEqual([cx, cy, radius, haloPalette(settings)]);
    renderer.dispose();
    const backdrop = new Container();
    haloDecideSkin.render({
      designWidth: width,
      designHeight: height,
      layer: new Container(),
      backdrop,
      chart,
      chartImage: () => undefined,
      effects: 'full',
      nowMs: 500,
      elapsedMs: 0,
      playOptions: DEFAULT_PLAY_OPTIONS,
      audio: undefined,
      settings,
    });
    expect(update.mock.lastCall?.slice(5)).toEqual([cx, cy, radius, haloPalette(settings)]);
    backdrop.destroy({ children: true });
    update.mockRestore();
  });
});
