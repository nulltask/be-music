import { createEmptyJSON } from '@be-music/chart-source';
import { BEATORAJA_SKIN_TYPE, type BeatorajaSkinConfig, type BeatorajaSkinEntry } from '@be-music/skin-beatoraja';
import { discoverBeatorajaSelectBGMPath, discoverBeatorajaSystemSoundPaths } from '@be-music/skin-beatoraja/scene';
import type { AudioOwner } from '@be-music/player-browser/audio';
import type { PlayScene, SelectScene } from '@be-music/player-browser/host';
import {
  findBeatorajaThemeBGM,
  loadBeatorajaSceneKit,
  loadBeatorajaThemeFromFiles,
  releaseBeatorajaSceneKitAssets,
  type BeatorajaThemeBundle,
  type LoadBeatorajaSceneKitResult,
} from '@be-music/player-browser/skin';
import { systemSoundSetFromBeatoraja, type LibraryChart } from '@be-music/player-scene-model';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { LoadingOverlayElements } from '../../loading-overlay.ts';
import { BeatorajaThemeService, type BeatorajaThemeServiceOptions } from './beatoraja.ts';

vi.mock('@be-music/player-browser/skin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@be-music/player-browser/skin')>();
  return {
    ...actual,
    loadBeatorajaThemeFromFiles: vi.fn(),
    loadBeatorajaSceneKit: vi.fn(),
    findBeatorajaThemeBGM: vi.fn(),
    releaseBeatorajaSceneKitAssets: vi.fn(actual.releaseBeatorajaSceneKitAssets),
  };
});

const loadTheme = vi.mocked(loadBeatorajaThemeFromFiles);
const loadKit = vi.mocked(loadBeatorajaSceneKit);
const findBGM = vi.mocked(findBeatorajaThemeBGM);
const release = vi.mocked(releaseBeatorajaSceneKitAssets);

function entry(type: number, entryPath: string): BeatorajaSkinEntry {
  return { entryPath, header: { type, name: entryPath } } as unknown as BeatorajaSkinEntry;
}

const SELECT = entry(BEATORAJA_SKIN_TYPE.MUSIC_SELECT, 'skin/select.luaskin');
const SELECT_JSON = entry(BEATORAJA_SKIN_TYPE.MUSIC_SELECT, 'skin/select.json');
const DECIDE = entry(BEATORAJA_SKIN_TYPE.DECIDE, 'skin/decide.luaskin');
const DECIDE_B = entry(BEATORAJA_SKIN_TYPE.DECIDE, 'skin/decide-b.luaskin');
const RESULT = entry(BEATORAJA_SKIN_TYPE.RESULT, 'skin/result.luaskin');
const COURSE_RESULT = entry(BEATORAJA_SKIN_TYPE.COURSE_RESULT, 'skin/course-result.luaskin');
const PLAY_7 = entry(BEATORAJA_SKIN_TYPE.PLAY_7KEYS, 'skin/play7.luaskin');
const PLAY_7_B = entry(BEATORAJA_SKIN_TYPE.PLAY_7KEYS, 'skin/play7-b.luaskin');

/** A theme bundle with `entries`, its discovery's picks in `picks`, and the files at `paths`. */
function bundle(
  entries: BeatorajaSkinEntry[],
  picks: { selectSkin?: BeatorajaSkinEntry; decideSkin?: BeatorajaSkinEntry; resultSkin?: BeatorajaSkinEntry } & {
    courseResultSkin?: BeatorajaSkinEntry;
    playSkins?: Record<string, BeatorajaSkinEntry>;
  } = {},
  paths: string[] = [],
): BeatorajaThemeBundle {
  return {
    files: new Map(paths.map((path) => [path, { path }])),
    theme: { entries, playSkins: {}, ...picks },
    warnings: [],
  } as unknown as BeatorajaThemeBundle;
}

const FULL = (): BeatorajaThemeBundle =>
  bundle([SELECT, DECIDE, DECIDE_B, RESULT, COURSE_RESULT, PLAY_7, PLAY_7_B], {
    selectSkin: SELECT,
    decideSkin: DECIDE,
    resultSkin: RESULT,
    courseResultSkin: COURSE_RESULT,
    playSkins: { '7': PLAY_7 },
  });

/** A 7 KEY chart: a note on key 1 and one on key 6. */
function chart(): LibraryChart {
  const json = createEmptyJSON('bms');
  json.events.push(
    { measure: 1, channel: '11', position: [0, 1], value: '01' },
    { measure: 1, channel: '18', position: [0, 1], value: '01' },
  );
  return {
    id: 'a',
    sourceId: 'src',
    sourceLabel: 'src',
    sourceKind: 'files',
    chartPath: 'a.bms',
    directoryLabel: 'src',
    fileLabel: 'a.bms',
    title: 'A',
    totalNotes: 2,
    chart: json,
  };
}

/** A load that worked: a kit named after the entry, with the options it was loaded with. */
function loaded(entryPath: string, skinConfig?: BeatorajaSkinConfig): LoadBeatorajaSceneKitResult {
  return {
    ok: true,
    kit: { entryPath, skinConfig } as never,
    header: { type: 0, name: entryPath } as never,
  };
}

interface Harness {
  service: BeatorajaThemeService;
  options: BeatorajaThemeServiceOptions;
  calls: string[];
  owners: AudioOwner[];
  select: { current: SelectScene | undefined };
  play: { current: PlayScene | undefined };
}

function harness(paths: Record<string, string> = {}): Harness {
  const calls: string[] = [];
  const owners: AudioOwner[] = [];
  const select: Harness['select'] = { current: undefined };
  const play: Harness['play'] = { current: undefined };
  const options: BeatorajaThemeServiceOptions = {
    skinPaths: () => paths,
    elements: {} as LoadingOverlayElements,
    audio: {
      setTheme: vi.fn(() => void calls.push('setTheme')),
      stopOwned: vi.fn((owner: AudioOwner) => {
        owners.push(owner);
        calls.push('stopOwned');
      }),
      skinSounds: {
        owned: vi.fn((owner: AudioOwner) => {
          owners.push(owner);
          return { play: vi.fn(), loop: vi.fn(), stop: vi.fn() };
        }),
      } as never,
    },
    setStatus: vi.fn(),
    selectView: () => select.current,
    gameplayView: () => play.current,
    rebuildBeatorajaSkinPickers: vi.fn(() => void calls.push('rebuildBeatorajaSkinPickers')),
    rebuildSkinFamilyPicker: vi.fn(() => void calls.push('rebuildSkinFamilyPicker')),
    refreshBeatorajaPlaySkinOptions: vi.fn(),
    refreshBeatorajaSelectSkinOptions: vi.fn(),
  };
  return { service: new BeatorajaThemeService(options), options, calls, owners, select, play };
}

/** Loads `theme` as the drop's beatoraja theme. */
async function drop(service: BeatorajaThemeService, theme: BeatorajaThemeBundle): Promise<void> {
  loadTheme.mockResolvedValueOnce(theme);
  await service.loadBeatorajaTheme([]);
}

/** The entry path of each kit load so far. */
function loadedEntries(): string[] {
  return loadKit.mock.calls.map(([options]) => options.entryPath);
}

beforeEach(() => {
  vi.clearAllMocks();
  loadKit.mockImplementation(async (options) => loaded(options.entryPath, options.skinConfig));
  findBGM.mockResolvedValue({});
});

describe('BeatorajaThemeService.loadBeatorajaTheme', () => {
  test('restores only skin paths matching the saved scene type', async () => {
    const { service } = harness({
      [BEATORAJA_SKIN_TYPE.DECIDE]: DECIDE_B.entryPath,
      [BEATORAJA_SKIN_TYPE.RESULT]: DECIDE_B.entryPath,
    });
    await drop(service, FULL());
    expect(service.beatorajaSkinOverridesByType).toEqual(new Map([[BEATORAJA_SKIN_TYPE.DECIDE, DECIDE_B.entryPath]]));
  });

  test('a new theme lets the previous one go, hands its files to the audio service and rebuilds the pickers', async () => {
    const { service, options, calls } = harness();
    service.beatorajaSkinOverridesByType.set(BEATORAJA_SKIN_TYPE.DECIDE, DECIDE_B.entryPath);
    const clear = new Uint8Array([1]);
    findBGM.mockImplementation(async () => {
      calls.push('findBeatorajaThemeBGM');
      return { clear };
    });
    const theme = FULL();
    await drop(service, theme);

    expect(service.beatorajaTheme).toBe(theme);
    expect(release).toHaveBeenCalledWith(service.beatorajaKitCaches);
    expect(options.audio.setTheme).toHaveBeenCalledWith({ files: theme.files });
    expect(service.beatorajaSkinOverridesByType.size).toBe(0);
    expect(service.beatorajaThemeBGM).toEqual({ clear });
    // The previous theme's skin sounds stop before the new one's files are set, and the pickers are rebuilt (overrides
    // gone) before the theme's BGM is scanned.
    expect(calls).toEqual([
      'stopOwned',
      'setTheme',
      'rebuildBeatorajaSkinPickers',
      'rebuildSkinFamilyPicker',
      'findBeatorajaThemeBGM',
    ]);
  });

  test('a new theme stops the skin sounds the previous theme started as its skins loaded', async () => {
    const { service, owners } = harness();
    await drop(service, FULL());
    await service.loadBeatorajaDecideKit(chart());
    const runtimeContext = loadKit.mock.calls[0]![0].runtimeContext!;
    runtimeContext({ offset: 0, option: {}, file: {}, customOffset: {} } as unknown as BeatorajaSkinConfig);
    await drop(service, FULL());
    // [stopOwned of the first drop, owned by the decide skin's load, stopOwned of the second drop]: one owner.
    expect(owners).toHaveLength(3);
    expect(new Set(owners).size).toBe(1);
  });

  test('a theme that fails to load leaves the one loaded before', async () => {
    const { service, options } = harness();
    const theme = FULL();
    await drop(service, theme);
    vi.clearAllMocks();
    loadTheme.mockRejectedValueOnce(new Error('broken'));
    await service.loadBeatorajaTheme([]);
    expect(service.beatorajaTheme).toBe(theme);
    expect(release).not.toHaveBeenCalled();
    expect(options.audio.setTheme).not.toHaveBeenCalled();
  });

  test('the select sounds are the theme cues and select BGM found in its files', async () => {
    const { service } = harness();
    const theme = bundle([SELECT], { selectSkin: SELECT }, ['bgm/select.wav', 'sound/folder_open.wav']);
    await drop(service, theme);
    expect(service.selectSoundSet()).toEqual(
      systemSoundSetFromBeatoraja({
        paths: discoverBeatorajaSystemSoundPaths(theme.files),
        selectBGMPath: discoverBeatorajaSelectBGMPath(theme.files)!,
      }),
    );
    expect(service.selectSoundSet().selectBGM).toEqual({ path: 'bgm/select.wav' });
  });
});

describe('BeatorajaThemeService kits', () => {
  test('every entry of every theme loads into the one set of kit caches', async () => {
    const { service, select, play } = harness();
    const caches = service.beatorajaKitCaches;
    await drop(service, FULL());
    await service.loadBeatorajaSelectKit();
    await service.loadBeatorajaDecideKit(chart());
    await service.loadBeatorajaResultKit(chart(), false);
    await service.loadBeatorajaPlayKit(chart());
    select.current = { identity: { family: 'beatoraja' }, updateKit: vi.fn() } as unknown as SelectScene;
    await service.applyBeatorajaSelectSkinConfig(SELECT.entryPath, {} as BeatorajaSkinConfig);
    play.current = { identity: { family: 'beatoraja' }, updateKit: vi.fn() } as unknown as PlayScene;
    service.activeBeatorajaPlay = { entryPath: PLAY_7.entryPath, header: PLAY_7.header, variant: '7' };
    await service.applyBeatorajaPlaySkinConfig(PLAY_7.entryPath, {} as BeatorajaSkinConfig);
    await drop(service, FULL());
    await service.loadBeatorajaSelectKit();

    expect(loadKit).toHaveBeenCalledTimes(7);
    for (const [options] of loadKit.mock.calls) expect(options.caches).toBe(caches);
    expect(service.beatorajaKitCaches).toBe(caches);
    expect(release).toHaveBeenCalledTimes(2);
    for (const [released] of release.mock.calls) expect(released).toBe(caches);
  });

  test("the Options dialog's pick wins over the discovery's, and a pick the theme no longer has is dropped", async () => {
    const { service } = harness();
    await drop(service, FULL());
    await service.loadBeatorajaDecideKit(chart());
    service.beatorajaSkinOverridesByType.set(BEATORAJA_SKIN_TYPE.DECIDE, DECIDE_B.entryPath);
    await service.loadBeatorajaDecideKit(chart());
    service.beatorajaSkinOverridesByType.set(BEATORAJA_SKIN_TYPE.DECIDE, 'skin/gone.luaskin');
    await service.loadBeatorajaDecideKit(chart());
    expect(loadedEntries()).toEqual([DECIDE.entryPath, DECIDE_B.entryPath, DECIDE.entryPath]);
    expect(service.beatorajaSkinOverridesByType.has(BEATORAJA_SKIN_TYPE.DECIDE)).toBe(false);
  });

  test('a decide skin loads with the chart and comes back as a beatoraja kit; none without one', async () => {
    const { service } = harness();
    expect(await service.loadBeatorajaDecideKit(chart())).toBeUndefined();
    await drop(service, bundle([SELECT], { selectSkin: SELECT }));
    expect(await service.loadBeatorajaDecideKit(chart())).toBeUndefined();
    await drop(service, FULL());
    const kit = await service.loadBeatorajaDecideKit(chart());
    expect(kit).toEqual({ family: 'beatoraja', kit: { entryPath: DECIDE.entryPath } });
    expect(loadKit.mock.calls[0]![0].runtimeContext).toBeTypeOf('function');
    loadKit.mockResolvedValueOnce({ ok: false, stage: 'skin', message: 'broken' });
    expect(await service.loadBeatorajaDecideKit(chart())).toBeUndefined();
  });

  test("a decide skin's script reads the play it is given as it loads", async () => {
    const { service } = harness();
    await drop(service, FULL());
    await service.loadBeatorajaDecideKit(chart(), { number: (id) => (id === 96 ? 5 : undefined) });
    const context = loadKit.mock.calls[0]![0].runtimeContext!({ option: {} } as unknown as BeatorajaSkinConfig);
    expect(context.number?.(96)).toBe(5);
  });

  test("a course run's result takes the COURSE_RESULT skin, falling back to the result skin", async () => {
    const { service } = harness();
    expect(await service.loadBeatorajaResultKit(chart(), true)).toBeUndefined();
    await drop(service, FULL());
    expect(await service.loadBeatorajaResultKit(chart(), true)).toEqual({
      family: 'beatoraja',
      kit: { entryPath: COURSE_RESULT.entryPath },
    });
    await service.loadBeatorajaResultKit(chart(), false);
    await drop(service, bundle([RESULT], { resultSkin: RESULT }));
    await service.loadBeatorajaResultKit(chart(), true);
    expect(loadedEntries()).toEqual([COURSE_RESULT.entryPath, RESULT.entryPath, RESULT.entryPath]);
    loadKit.mockResolvedValueOnce({ ok: false, stage: 'skin', message: 'broken' });
    expect(await service.loadBeatorajaResultKit(chart(), false)).toBeUndefined();
  });

  test("a result skin's main() reads the state it is loaded with besides the chart's difficulty", async () => {
    const { service } = harness();
    await drop(service, FULL());
    await service.loadBeatorajaResultKit(chart(), false, { number: () => 71, option: (id) => id === 300 });
    const state = loadKit.mock.calls[0]![0].runtimeContext!({ option: {} });
    expect(state.number?.(1)).toBe(71);
    expect([300, 301].map((id) => state.option?.(id))).toEqual([true, false]);
  });

  test('a Lua select entry is loaded again on each return, so its own timers start over', async () => {
    const { service } = harness();
    await drop(service, FULL());
    const first = await service.loadBeatorajaSelectKit();
    const second = await service.loadBeatorajaSelectKit();
    expect(second).not.toBe(first);
    expect(service.beatorajaSelectKit?.kit).toBe(second);
    expect(loadKit).toHaveBeenCalledTimes(2);
    // Its textures and options are the kept ones.
    expect(loadKit.mock.calls[1]![0].caches).toBe(service.beatorajaKitCaches);
    expect(loadKit.mock.calls[1]![0].reloadTextures).toBeUndefined();
  });

  test('a Lua select entry goes on while its screen is up, until the player picks another', async () => {
    const { service } = harness();
    await drop(service, FULL());
    const first = await service.loadBeatorajaSelectKit();
    expect(await service.loadBeatorajaSelectKit(true)).toBe(first);
    expect(loadKit).toHaveBeenCalledTimes(1);
    // A new theme's is another entry, whatever is up.
    await drop(service, FULL());
    expect(await service.loadBeatorajaSelectKit(true)).not.toBe(first);
    expect(loadKit).toHaveBeenCalledTimes(2);
  });

  test('a JSON select entry is loaded once per theme and entry, and taken again on each return', async () => {
    const { service, options } = harness();
    const theme = (): BeatorajaThemeBundle => bundle([SELECT_JSON, DECIDE], { selectSkin: SELECT_JSON });
    await drop(service, theme());
    const first = await service.loadBeatorajaSelectKit();
    expect(await service.loadBeatorajaSelectKit()).toBe(first);
    expect(service.beatorajaSelectKit?.entryPath).toBe(SELECT_JSON.entryPath);
    await drop(service, theme());
    expect(await service.loadBeatorajaSelectKit()).not.toBe(first);
    expect(loadKit).toHaveBeenCalledTimes(2);
    await drop(service, bundle([DECIDE], { decideSkin: DECIDE }));
    expect(await service.loadBeatorajaSelectKit()).toBeUndefined();
    expect(options.setStatus).toHaveBeenLastCalledWith('Beatoraja select unavailable: no select skin');
  });

  test("the play entry is the theme's skin for the chart's key mode, by the Options dialog's pick", async () => {
    const { service, options } = harness();
    await drop(service, FULL());
    expect(await service.loadBeatorajaPlayKit(chart())).toEqual({
      kit: { family: 'beatoraja', kit: { entryPath: PLAY_7.entryPath } },
      entryPath: PLAY_7.entryPath,
      header: { type: 0, name: PLAY_7.entryPath },
      variant: '7',
    });
    service.beatorajaSkinOverridesByType.set(BEATORAJA_SKIN_TYPE.PLAY_7KEYS, PLAY_7_B.entryPath);
    expect((await service.loadBeatorajaPlayKit(chart()))?.entryPath).toBe(PLAY_7_B.entryPath);
    await drop(service, bundle([SELECT], { selectSkin: SELECT }));
    expect(await service.loadBeatorajaPlayKit(chart())).toBeUndefined();
    expect(options.setStatus).toHaveBeenLastCalledWith('Beatoraja gameplay unavailable: no play skin for A');
  });
});

describe('BeatorajaThemeService skin options', () => {
  test('new options for the select entry go to a beatoraja select screen, which keeps its place', async () => {
    const { service, options, select } = harness();
    await drop(service, FULL());
    const config = { offset: 5 } as unknown as BeatorajaSkinConfig;
    // A built-in select screen takes no beatoraja kit.
    select.current = { identity: { family: 'built-in' }, updateKit: vi.fn() } as unknown as SelectScene;
    await service.applyBeatorajaSelectSkinConfig(SELECT.entryPath, config);
    expect(loadKit).not.toHaveBeenCalled();

    const updateKit = vi.fn();
    select.current = { identity: { family: 'beatoraja' }, updateKit } as unknown as SelectScene;
    await service.applyBeatorajaSelectSkinConfig(SELECT.entryPath, config);
    expect(loadKit).toHaveBeenCalledWith(
      expect.objectContaining({ entryPath: SELECT.entryPath, skinConfig: config, reloadTextures: true }),
    );
    const kit = { family: 'beatoraja', kit: { entryPath: SELECT.entryPath, skinConfig: config } };
    expect(updateKit).toHaveBeenCalledWith(kit);
    expect(service.beatorajaSelectKit).toMatchObject({ entryPath: SELECT.entryPath, kit });
    expect(options.refreshBeatorajaSelectSkinOptions).toHaveBeenCalledOnce();
  });

  test('new options for the play entry go to the play on the stage, and are dropped once it is gone', async () => {
    const { service, options, play } = harness();
    await drop(service, FULL());
    const config = { offset: 5 } as unknown as BeatorajaSkinConfig;
    const updateKit = vi.fn();
    play.current = { identity: { family: 'beatoraja' }, updateKit } as unknown as PlayScene;
    service.activeBeatorajaPlay = { entryPath: PLAY_7.entryPath, header: PLAY_7.header, variant: '7' };
    await service.applyBeatorajaPlaySkinConfig(PLAY_7_B.entryPath, config);
    expect(updateKit).toHaveBeenCalledWith({
      family: 'beatoraja',
      kit: { entryPath: PLAY_7_B.entryPath, skinConfig: config },
    });
    expect(service.activeBeatorajaPlay).toEqual({
      entryPath: PLAY_7_B.entryPath,
      header: { type: 0, name: PLAY_7_B.entryPath },
      variant: '7',
    });
    expect(options.refreshBeatorajaPlaySkinOptions).toHaveBeenCalledOnce();

    // The play leaves the stage while the entry loads: the kit is not handed to anything.
    loadKit.mockImplementationOnce(async (load) => {
      play.current = undefined;
      return loaded(load.entryPath, load.skinConfig);
    });
    await service.applyBeatorajaPlaySkinConfig(PLAY_7.entryPath, config);
    expect(updateKit).toHaveBeenCalledOnce();
    expect(options.refreshBeatorajaPlaySkinOptions).toHaveBeenCalledOnce();
  });

  test('options picked in quick succession: the ones picked last stay, whichever load finishes last', async () => {
    const { service, select, play } = harness();
    await drop(service, FULL());
    const early = { offset: 1 } as unknown as BeatorajaSkinConfig;
    const late = { offset: 2 } as unknown as BeatorajaSkinConfig;
    const updateSelect = vi.fn();
    select.current = { identity: { family: 'beatoraja' }, updateKit: updateSelect } as unknown as SelectScene;
    const updatePlay = vi.fn();
    play.current = { identity: { family: 'beatoraja' }, updateKit: updatePlay } as unknown as PlayScene;
    service.activeBeatorajaPlay = { entryPath: PLAY_7.entryPath, header: PLAY_7.header, variant: '7' };

    for (const [apply, updateKit, entryPath] of [
      [service.applyBeatorajaSelectSkinConfig.bind(service), updateSelect, SELECT.entryPath],
      [service.applyBeatorajaPlaySkinConfig.bind(service), updatePlay, PLAY_7.entryPath],
    ] as const) {
      let finish!: () => void;
      const slow = new Promise<void>((resolve) => (finish = resolve));
      loadKit.mockImplementationOnce(async (load) => {
        await slow;
        return loaded(load.entryPath, load.skinConfig);
      });
      const first = apply(entryPath, early);
      await apply(entryPath, late);
      finish();
      await first;
      expect(updateKit).toHaveBeenCalledExactlyOnceWith({ family: 'beatoraja', kit: { entryPath, skinConfig: late } });
    }
    expect(service.beatorajaSelectKit?.kit).toMatchObject({ kit: { skinConfig: late } });
  });

  test('options for a play that draws with another family by the time they load are dropped', async () => {
    const { service, play } = harness();
    await drop(service, FULL());
    const updateKit = vi.fn();
    const identity = { family: 'beatoraja' };
    play.current = { identity, updateKit } as unknown as PlayScene;
    service.activeBeatorajaPlay = { entryPath: PLAY_7.entryPath, header: PLAY_7.header, variant: '7' };
    loadKit.mockImplementationOnce(async (load) => {
      identity.family = 'lr2';
      return loaded(load.entryPath, load.skinConfig);
    });
    await service.applyBeatorajaPlaySkinConfig(PLAY_7.entryPath, {} as BeatorajaSkinConfig);
    expect(updateKit).not.toHaveBeenCalled();
  });

  test('the play entry belongs to the play it was set for: another play held, or none, has none', async () => {
    const { service, play } = harness();
    await drop(service, FULL());
    const updateKit = vi.fn();
    const started = { identity: { family: 'beatoraja' }, updateKit } as unknown as PlayScene;
    play.current = started;
    const entry = { entryPath: PLAY_7.entryPath, header: PLAY_7.header, variant: '7' as const };
    service.activeBeatorajaPlay = entry;
    expect(service.activeBeatorajaPlay).toEqual(entry);

    // The next play loads behind a decide screen: the entry of the play before is not its entry.
    const next = { identity: { family: 'beatoraja' }, updateKit: vi.fn() } as unknown as PlayScene;
    play.current = next;
    expect(service.activeBeatorajaPlay).toBeUndefined();
    await service.applyBeatorajaPlaySkinConfig(PLAY_7_B.entryPath, {} as BeatorajaSkinConfig);
    expect(loadKit).not.toHaveBeenCalled();
    play.current = undefined;
    expect(service.activeBeatorajaPlay).toBeUndefined();

    // Set as the next play takes the stage, it is that play's; a play on another family sets none.
    play.current = next;
    service.activeBeatorajaPlay = entry;
    expect(service.activeBeatorajaPlay).toEqual(entry);
    service.activeBeatorajaPlay = undefined;
    expect(service.activeBeatorajaPlay).toBeUndefined();
  });

  test("an entry's options are kept by entry path, seeded from its header", async () => {
    const { service } = harness();
    await drop(service, FULL());
    const header = { type: 5, name: 'select', property: [], filepath: [] } as never;
    const config = service.beatorajaSkinConfig(SELECT.entryPath, header);
    expect(service.beatorajaKitCaches.skinConfigs.get(SELECT.entryPath)).toBe(config);
    expect(service.beatorajaSkinConfig(SELECT.entryPath, header)).toBe(config);
  });
});

test('preloads without changing the active beatoraja theme or audio, then activates the cached bundle', async () => {
  const { service, options } = harness();
  const active = FULL();
  await drop(service, active);
  const replacement = bundle([SELECT], { selectSkin: SELECT });
  loadTheme.mockResolvedValueOnce(replacement);
  const audioCalls = vi.mocked(options.audio.setTheme).mock.calls.length;
  await service.loadBeatorajaTheme([], false);
  expect(service.beatorajaTheme).toBe(active);
  expect(options.audio.setTheme).toHaveBeenCalledTimes(audioCalls);
  expect(service.hasPendingTheme()).toBe(true);
  const loads = loadTheme.mock.calls.length;
  await service.activatePendingTheme();
  expect(service.beatorajaTheme).toBe(replacement);
  expect(service.hasPendingTheme()).toBe(false);
  expect(loadTheme).toHaveBeenCalledTimes(loads);
});

describe('BeatorajaThemeService with themes that load out of order', () => {
  test('the theme dropped last is the one that waits', async () => {
    const { service } = harness();
    const [heavy, light] = [FULL(), FULL()];
    const loads: ((theme: BeatorajaThemeBundle) => void)[] = [];
    loadTheme.mockImplementation(() => new Promise((resolve) => loads.push(resolve)));
    const drops = [service.loadBeatorajaTheme([], false), service.loadBeatorajaTheme([], false)];
    loads[1]!(light);
    await drops[1];
    loads[0]!(heavy);
    await drops[0];
    await service.activatePendingTheme();
    expect(service.beatorajaTheme).toBe(light);
  });

  test('a theme keeps its own BGM when the theme before it finds its BGM later', async () => {
    const { service } = harness();
    const [first, second] = [{ clear: new Uint8Array([1]) }, { clear: new Uint8Array([2]) }];
    let findFirst!: (bgm: typeof first) => void;
    findBGM.mockImplementationOnce(() => new Promise((resolve) => (findFirst = resolve))).mockResolvedValueOnce(second);
    const slow = drop(service, FULL());
    await vi.waitFor(() => expect(findBGM).toHaveBeenCalledOnce());
    await drop(service, FULL());
    findFirst(first);
    await slow;
    expect(service.beatorajaThemeBGM).toBe(second);
  });
});
