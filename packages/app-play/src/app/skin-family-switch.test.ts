import type { PlayScene, SelectScene } from '@be-music/player-browser/host';
import { expect, test, vi } from 'vite-plus/test';
import type { PlayerNavigation, SkinFamilyOverride } from '../types.ts';
import { SkinFamilySwitch } from './skin-family-switch.ts';
import { stagelessRouter } from './test-support.ts';

const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

/** The switch over the real scene router, with a beatoraja theme that loads once `loadTheme` is called. */
function harness(options: { onInterrupt?: () => void } = {}) {
  const router = stagelessRouter(options.onInterrupt);
  const guiState: { skinFamilyOverride: SkinFamilyOverride } = { skinFamilyOverride: 'auto' };
  let loadTheme!: () => void;
  const theme = new Promise<void>((resolve) => (loadTheme = resolve));
  const deps = {
    router,
    guiState,
    selectRoute: {
      dropSelect: vi.fn(async () => {}),
      showSelect: vi.fn<(navigation: PlayerNavigation) => Promise<void>>(async () => {}),
    },
    activatePendingTheme: { lr2: vi.fn(), beatoraja: vi.fn(() => theme) },
    showSkinSystem: vi.fn(),
    switchPlayFamily: vi.fn<(play: PlayScene) => Promise<void>>(async () => {}),
  };
  return { ...deps, loadTheme, family: new SkinFamilySwitch(deps) };
}

function scene<T>(kind: 'play' | 'select'): T {
  return { identity: { kind, family: 'built-in' }, dispose: vi.fn() } as T;
}

test('a pick with no play on the stage makes the select screen again', async () => {
  const h = harness();
  await h.family.pick('lr2');
  expect(h.activatePendingTheme.lr2).toHaveBeenCalledOnce();
  expect(h.guiState.skinFamilyOverride).toBe('lr2');
  expect(h.showSkinSystem).toHaveBeenCalledWith('lr2');
  expect(h.selectRoute.dropSelect).toHaveBeenCalledOnce();
  expect(h.selectRoute.showSelect).toHaveBeenCalledExactlyOnceWith(CURRENT);
});

test('a pick during a play draws that play with the family, and leaves its run alone', async () => {
  const onInterrupt = vi.fn();
  const h = harness({ onInterrupt });
  const play = scene<PlayScene>('play');
  await h.router.begin().show(play, { role: 'play' });
  onInterrupt.mockClear();
  await h.family.pick('lr2');
  expect(h.switchPlayFamily).toHaveBeenCalledExactlyOnceWith(play);
  expect(h.selectRoute.showSelect).not.toHaveBeenCalled();
  expect(onInterrupt).not.toHaveBeenCalled();
});

test('beatoraja picked, then LR2 while the beatoraja theme loads: LR2 stays', async () => {
  const h = harness();
  const first = h.family.pick('beatoraja');
  await h.family.pick('lr2');
  h.loadTheme();
  await first;
  expect(h.guiState.skinFamilyOverride).toBe('lr2');
  expect(h.showSkinSystem.mock.calls).toEqual([['lr2']]);
  expect(h.selectRoute.showSelect).toHaveBeenCalledOnce();
});

test('a chart started while the theme loads keeps the stage, and the family is in force for the return', async () => {
  const h = harness();
  const pick = h.family.pick('beatoraja');
  const started = h.router.begin();
  h.loadTheme();
  await pick;
  expect(started.current).toBe(true);
  expect(h.guiState.skinFamilyOverride).toBe('beatoraja');
  expect(h.selectRoute.showSelect.mock.calls.every(([navigation]) => !navigation.current)).toBe(true);
});

test('a play that ended while the theme loaded: a select screen already back is made again, a result stays up', async () => {
  const back = harness();
  await back.router.begin().show(scene<PlayScene>('play'), { role: 'play' });
  const pick = back.family.pick('beatoraja');
  await back.router.begin().show(scene<SelectScene>('select'), { role: 'select' });
  back.loadTheme();
  await pick;
  expect(back.switchPlayFamily).not.toHaveBeenCalled();
  expect(back.selectRoute.showSelect).toHaveBeenCalledExactlyOnceWith(CURRENT);

  const over = harness();
  await over.router.begin().show(scene<PlayScene>('play'), { role: 'play' });
  const pickOver = over.family.pick('beatoraja');
  const result = over.router.begin({ continuesRun: true });
  await result.leave();
  over.loadTheme();
  await pickOver;
  expect(over.selectRoute.showSelect).not.toHaveBeenCalled();
  expect(result.current).toBe(true);
});

test('a drop draws the play on the stage with its family, or releases the select screen for the next one', async () => {
  const h = harness();
  await h.family.drop('lr2');
  expect(h.selectRoute.dropSelect).toHaveBeenCalledOnce();
  expect(h.selectRoute.showSelect).not.toHaveBeenCalled();

  const play = scene<PlayScene>('play');
  await h.router.begin().show(play, { role: 'play' });
  const drop = h.family.drop('beatoraja');
  h.loadTheme();
  await drop;
  expect(h.switchPlayFamily).toHaveBeenCalledExactlyOnceWith(play);
  expect(h.selectRoute.dropSelect).toHaveBeenCalledOnce();

  await h.family.drop('default');
  expect(h.guiState.skinFamilyOverride).toBe('beatoraja');
});

test.each(['lr2', 'beatoraja'] as const)('restores %s over the initial select screen', async (family) => {
  const h = harness();
  h.guiState.skinFamilyOverride = family;
  await h.router.begin().show(scene<SelectScene>('select'), { role: 'select' });
  h.loadTheme();
  await h.family.restore(new Set(['lr2', 'beatoraja']));
  expect(h.activatePendingTheme[family]).toHaveBeenCalledOnce();
  expect(h.selectRoute.showSelect).toHaveBeenCalledExactlyOnceWith(CURRENT);
  expect(h.guiState.skinFamilyOverride).toBe(family);
});

test.each(['default', 'auto', 'beatoraja'] as const)('a remembered LR2 folder leaves %s alone', async (family) => {
  const h = harness();
  h.guiState.skinFamilyOverride = family;
  await h.family.restore(new Set(['lr2']));
  expect(h.activatePendingTheme.lr2).not.toHaveBeenCalled();
  expect(h.selectRoute.dropSelect).not.toHaveBeenCalled();
  expect(h.guiState.skinFamilyOverride).toBe(family);
});

test('folders whose skins finish together restore in turn, so the select screen is never dropped for good', async () => {
  const h = harness();
  h.guiState.skinFamilyOverride = 'lr2';
  const select = scene<SelectScene>('select');
  await h.router.begin().show(select, { role: 'select' });
  const steps: string[] = [];
  h.selectRoute.dropSelect.mockImplementation(async () => {
    steps.push('drop');
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  h.selectRoute.showSelect.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    steps.push('show');
  });
  await Promise.all([h.family.restore(new Set(['lr2'])), h.family.restore(new Set(['lr2']))]);
  expect(steps).toEqual(['drop', 'show', 'drop', 'show']);
});
