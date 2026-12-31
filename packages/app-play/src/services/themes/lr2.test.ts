import {
  loadLR2SkinFromSourceFiles,
  loadLR2ThemeSkinsFromFiles,
  type LR2Skin,
  type LR2ThemeSkins,
} from '@be-music/skin-lr2';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { LoadingOverlayElements } from '../../loading-overlay.ts';
import { nameJingle } from '../../test-hook.ts';
import { LR2ThemeService, type LR2ThemeServiceOptions } from './lr2.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

vi.mock('@be-music/skin-lr2', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@be-music/skin-lr2')>();
  return { ...actual, loadLR2ThemeSkinsFromFiles: vi.fn() };
});

const loadThemeSkins = vi.mocked(loadLR2ThemeSkinsFromFiles);

/** A dropped file at `path` inside the drop. */
function dropped(path: string): File {
  return { name: path.split('/').at(-1)!, webkitRelativePath: path } as File;
}

function skin(name: string): LR2Skin {
  return { name } as unknown as LR2Skin;
}

const bytes = (value: number): { path: string; bytes: Uint8Array } => ({
  path: `${value}.wav`,
  bytes: new Uint8Array([value]),
});

/** What the theme loader reads from a theme's files; `overrides` replace the full set. */
function themeSkins(overrides: Partial<LR2ThemeSkins> = {}): LR2ThemeSkins {
  return {
    playSkins: { '7': skin('play7'), '14': skin('play14') },
    selectSkin: skin('select'),
    resultSkin: skin('result'),
    decideSkin: skin('decide'),
    courseResultSkin: skin('courseResult'),
    loadSkin: vi.fn(() => undefined),
    selectBGM: bytes(1),
    decideBGM: bytes(2),
    clearBGM: bytes(3),
    failBGM: bytes(4),
    resultBGM: bytes(5),
    courseClearBGM: bytes(6),
    courseFailBGM: bytes(7),
    systemSounds: { playStop: bytes(12), cursorMove: bytes(8), folderOpen: bytes(9), optionChange: bytes(10) },
    ...overrides,
  } as LR2ThemeSkins;
}

function harness(): { service: LR2ThemeService; options: LR2ThemeServiceOptions } {
  const options: LR2ThemeServiceOptions = {
    elements: {} as LoadingOverlayElements,
    setStatus: vi.fn(),
    rebuildSkinFamilyPicker: vi.fn(),
    rebuildLR2ThemePicker: vi.fn(),
  };
  return { service: new LR2ThemeService(options), options };
}

/** The paths of the files the theme loader was handed on its `call`-th load. */
function mountedPaths(call = 0): string[] {
  return [...loadThemeSkins.mock.calls[call]![0]].map((file) => (file as File).webkitRelativePath);
}

const ALPHA = ['drop/LR2files/Theme/Alpha/play.lr2skin', 'drop/LR2files/Theme/Alpha/img/frame.png'];
const ZETA = ['drop/LR2files/Theme/Zeta/select.lr2skin'];
const BETA = ['drop/LR2files/Theme/Beta/play.lr2skin'];

beforeEach(() => {
  vi.clearAllMocks();
  loadThemeSkins.mockImplementation(async () => themeSkins());
});

describe('LR2ThemeService.loadTheme', () => {
  test('restores the selected theme before falling back to alphabetical order', async () => {
    const { service } = harness();
    await service.loadTheme([...ALPHA, ...ZETA].map(dropped), false, 'Zeta');
    service.activatePendingTheme();
    expect(service.activeLR2ThemeName).toBe('Zeta');
  });

  test("mounts the drop's first theme with the LR2files folders outside Theme/, and lists every theme", async () => {
    const { service, options } = harness();
    await service.loadTheme(
      [
        ...ZETA,
        ...ALPHA,
        'drop/LR2files/BGM/alpha/select.wav',
        'drop/LR2files/WallPaper/Select/a.bmp',
        'drop/a.bms',
      ].map(dropped),
    );
    expect(mountedPaths()).toEqual([
      ...ALPHA,
      'drop/LR2files/BGM/alpha/select.wav',
      'drop/LR2files/WallPaper/Select/a.bmp',
    ]);
    expect(service.activeLR2ThemeName).toBe('Alpha');
    expect(service.availableLR2Themes.map((theme) => theme.name)).toEqual(['Alpha', 'Zeta']);
    expect(options.setStatus).toHaveBeenCalledWith('Loading LR2 theme "Alpha"...');
  });

  test('a later drop adds its themes; re-dropping the mounted theme mounts it again, another drop its own first', async () => {
    const { service } = harness();
    await service.loadTheme([...ALPHA, ...ZETA].map(dropped));
    const zeta = service.availableLR2Themes.find((theme) => theme.name === 'Zeta')!;
    // The LR2 theme picker mounts another of the themes listed.
    await service.mountLR2Theme(zeta.files, zeta.name);
    expect(service.activeLR2ThemeName).toBe('Zeta');

    await service.loadTheme([...BETA, ...ZETA].map(dropped));
    expect(service.activeLR2ThemeName).toBe('Zeta');
    expect(mountedPaths(2)).toEqual(ZETA);
    expect(service.availableLR2Themes.map((theme) => theme.name)).toEqual(['Alpha', 'Beta', 'Zeta']);

    await service.loadTheme(BETA.map(dropped));
    expect(service.activeLR2ThemeName).toBe('Beta');
  });

  test('a drop without LR2files/Theme/<name>/ is mounted whole as one theme and lists none', async () => {
    const { service } = harness();
    await service.loadTheme([...ALPHA, ...ZETA].map(dropped));
    await service.loadTheme(['skin/play.lr2skin', 'skin/frame.png'].map(dropped));
    expect(mountedPaths(1)).toEqual(['skin/play.lr2skin', 'skin/frame.png']);
    expect(service.availableLR2Themes).toEqual([]);
    expect(service.activeLR2ThemeName).toBeUndefined();
  });
});

describe('LR2ThemeService.mountLR2Theme', () => {
  test("replaces the previous theme's skins and sounds, then rebuilds the pickers", async () => {
    const { service, options } = harness();
    await service.mountLR2Theme(ALPHA.map(dropped), 'Alpha');
    const playSkins = service.playSkins;
    const play7 = skin('other7');
    loadThemeSkins.mockImplementationOnce(async () =>
      themeSkins({
        playSkins: { '7': play7 },
        decideSkin: undefined,
        decideBGM: undefined,
        systemSounds: { cursorMove: bytes(11) },
      }),
    );
    vi.mocked(options.rebuildSkinFamilyPicker).mockImplementation(() => {
      // The pickers see the new theme.
      expect(service.activeLR2ThemeName).toBe('Zeta');
      expect(service.decideSkin).toBeUndefined();
    });
    await service.mountLR2Theme(ZETA.map(dropped), 'Zeta');

    // The same map, emptied and filled, so a holder of it sees the new skins.
    expect(service.playSkins).toBe(playSkins);
    expect(service.playSkins).toEqual({ '7': play7 });
    expect(Object.keys(service.selectSoundSet())).toEqual(['selectBGM', 'cursor']);
    expect(options.rebuildSkinFamilyPicker).toHaveBeenCalledTimes(2);
    expect(options.rebuildLR2ThemePicker).toHaveBeenCalledTimes(2);
  });

  test("the select sounds are the theme's select BGM, decide jingle and cues, by slot", async () => {
    const { service } = harness();
    expect(service.selectSoundSet()).toEqual({});
    await service.mountLR2Theme(ALPHA.map(dropped), 'Alpha');
    expect(service.selectSoundSet()).toEqual({
      selectBGM: { bytes: new Uint8Array([1]) },
      decideBGM: { bytes: new Uint8Array([2]) },
      playStop: { bytes: new Uint8Array([12]) },
      cursor: { bytes: new Uint8Array([8]) },
      folderOpen: { bytes: new Uint8Array([9]) },
      optionChange: { bytes: new Uint8Array([10]) },
    });
  });

  test('the result jingles keep the slot names the test hook reports', async () => {
    const { service } = harness();
    const theme = themeSkins();
    loadThemeSkins.mockImplementationOnce(async () => theme);
    await service.mountLR2Theme(ALPHA.map(dropped), 'Alpha');
    const jingles = service.resultJingles();
    expect(Object.keys(jingles)).toEqual(['clear', 'fail', 'result', 'courseClear', 'courseFail']);
    expect(nameJingle(theme.clearBGM!.bytes, { lr2: jingles })).toBe('lr2:clear');
    expect(nameJingle(theme.courseClearBGM!.bytes, { lr2: jingles })).toBe('lr2:courseClear');
    expect(nameJingle(theme.courseFailBGM!.bytes, { lr2: jingles })).toBe('lr2:courseFail');
  });
});

test('preloads without replacing the active LR2 theme, then activates without parsing again', async () => {
  const { service } = harness();
  await service.loadTheme(ALPHA.map(dropped));
  const active = service.selectSkin;
  const replacement = themeSkins({ selectSkin: skin('replacement') });
  loadThemeSkins.mockResolvedValueOnce(replacement);
  await service.loadTheme(BETA.map(dropped), false);
  expect(service.selectSkin).toBe(active);
  expect(service.hasPendingTheme()).toBe(true);
  const count = loadThemeSkins.mock.calls.length;
  service.activatePendingTheme();
  expect(service.selectSkin).toBe(replacement.selectSkin);
  expect(service.hasPendingTheme()).toBe(false);
  expect(loadThemeSkins).toHaveBeenCalledTimes(count);
});

describe('LR2ThemeService with themes that load out of order', () => {
  /** Each load waits until its theme is given: `finish(call)` ends the `call`-th. */
  function slowLoads() {
    const loads: ((theme: LR2ThemeSkins) => void)[] = [];
    loadThemeSkins.mockImplementation(() => new Promise((resolve) => loads.push(resolve)));
    return (call: number) => loads[call]!(themeSkins({ selectSkin: skin(`select ${call}`) }));
  }

  test('the theme picked last stays, whichever loads last', async () => {
    const finish = slowLoads();
    const { service } = harness();
    const heavy = service.mountLR2Theme(ALPHA.map(dropped), 'Alpha');
    const light = service.mountLR2Theme(BETA.map(dropped), 'Beta');
    finish(1);
    await light;
    finish(0);
    await heavy;
    expect([service.activeLR2ThemeName, service.selectSkin?.name]).toEqual(['Beta', 'select 1']);
  });

  test('a theme dropped and confirmed stays over one picked before it', async () => {
    const finish = slowLoads();
    const { service } = harness();
    const picked = service.mountLR2Theme(ALPHA.map(dropped), 'Alpha');
    const drop = service.loadTheme(BETA.map(dropped), false);
    finish(1);
    await drop;
    service.activatePendingTheme();
    finish(0);
    await picked;
    expect(service.activeLR2ThemeName).toBe('Beta');
  });

  test('a theme picked after a drop is not replaced by it', async () => {
    const finish = slowLoads();
    const { service } = harness();
    const drop = service.loadTheme(BETA.map(dropped), false);
    const picked = service.mountLR2Theme(ALPHA.map(dropped), 'Alpha');
    finish(1);
    await picked;
    finish(0);
    await drop;
    service.activatePendingTheme();
    expect(service.activeLR2ThemeName).toBe('Alpha');
    expect(service.hasPendingTheme()).toBe(false);
  });
});

describe('LR2ThemeService skin picks', () => {
  /** A play skin with a side option and a bomb file, whose default is `fallback`. */
  function pickable(fallback = 'a'): LR2Skin {
    const rows = [
      '#CUSTOMOPTION,SIDE,900,LEFT,RIGHT',
      `#CUSTOMFILE,BOMB,LR2files\\Theme\\Alpha\\bomb\\*.png,${fallback}`,
    ].join('\n');
    const files = { 'LR2files/Theme/Alpha/play.lr2skin': rows, 'Alpha/bomb/a.png': '', 'Alpha/bomb/b.png': '' };
    return loadLR2SkinFromSourceFiles(
      new Map(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)])),
    )!;
  }

  function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
    const values = new Map<string, string>();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) };
  }

  afterEach(() => vi.unstubAllGlobals());

  test('a pick reads its skin again, leaves the others, and holds for the theme loaded after a reload', async () => {
    vi.stubGlobal('window', { localStorage: memoryStorage() });
    const play = pickable();
    loadThemeSkins.mockImplementation(async () => themeSkins({ playSkins: { '7': play } }));
    const { service } = harness();
    await service.loadTheme(ALPHA.map(dropped));
    expect(service.playSkins['7']).toBe(play);
    const { selectSkin } = service;

    service.setSkinConfig('LR2files/Theme/Alpha/play.lr2skin', { options: { SIDE: 901 }, files: { BOMB: 'b' } });
    expect(service.playSkins['7']?.customOps).toEqual([901]);
    expect(service.playSkins['7']?.customFiles[0]?.path).toBe('Alpha/bomb/b.png');
    expect(service.selectSkin).toBe(selectSkin);

    const { service: reloaded } = harness();
    await reloaded.loadTheme(ALPHA.map(dropped));
    expect(reloaded.playSkins['7']?.customOps).toEqual([901]);
  });

  test('two open tabs keep what each picked for its skin', async () => {
    vi.stubGlobal('window', { localStorage: memoryStorage() });
    loadThemeSkins.mockImplementation(async () => themeSkins({ playSkins: { '7': pickable() } }));
    const { service: first } = harness();
    const { service: second } = harness();
    first.setSkinConfig('LR2files/Theme/Alpha/play.lr2skin', { options: { SIDE: 901 } });
    second.setSkinConfig('LR2files/Theme/Beta/play.lr2skin', { options: { SIDE: 900 } });

    const { service: reloaded } = harness();
    await reloaded.loadTheme(ALPHA.map(dropped));
    expect(reloaded.playSkins['7']?.customOps).toEqual([901]);
  });

  test('a screen that starts draws the RANDOM files of its skin again', async () => {
    vi.stubGlobal('window', { localStorage: memoryStorage() });
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    loadThemeSkins.mockImplementation(async () => themeSkins({ playSkins: { '7': pickable('RANDOM') } }));
    const { service } = harness();
    await service.loadTheme(ALPHA.map(dropped));
    const mounted = service.playSkins['7']!;
    expect(mounted.customFiles[0]?.value).toBe('a');
    random.mockReturnValue(0.9);
    const starting = service.startingSkin(mounted);
    expect(starting.customFiles[0]?.value).toBe('b');
    expect(service.playSkins['7']).toBe(starting);
    // A skin without one starts as it is.
    expect(service.startingSkin(service.selectSkin!)).toBe(service.selectSkin);
    random.mockRestore();
  });
});
