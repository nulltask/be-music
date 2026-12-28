import {
  BEATORAJA_OP,
  type BeatorajaSkinConfig,
  type BeatorajaSkinFileEntry,
  type BeatorajaSkinHeader,
} from '@be-music/skin-beatoraja';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  createBeatorajaSceneKitCaches,
  createBeatorajaSkinLoadContext,
  defaultBeatorajaSkinConfig,
  loadBeatorajaSceneKit,
  releaseBeatorajaSceneKitAssets,
  resolveBeatorajaSkinConfig,
} from './scene-kit.ts';
import type { BeatorajaFontCache } from './fonts.ts';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const HEADER: BeatorajaSkinHeader = {
  type: 5,
  name: 'Bench',
  w: 1280,
  h: 720,
  property: [
    {
      name: 'Lane Cover',
      def: 'On',
      item: [
        { name: 'Off', op: 900 },
        { name: 'On', op: 901 },
      ],
    },
  ],
  filepath: [{ name: 'Parts', path: 'parts/*.png', def: 'b' }],
};

const JSON_SKIN = JSON.stringify({
  ...HEADER,
  source: [{ id: 0, path: 'parts/*.png' }],
  image: [{ id: 'part', src: 0, x: 0, y: 0, w: 8, h: 8 }],
});

/** A Lua skin that returns only its header without options, and its sources with them. */
const LUA_SKIN = [
  'local main_state = require("main_state")',
  'local header = { type = 6, name = "Lua", w = 1280, h = 720,',
  '  property = { { name = "Mode", def = "B", item = { { name = "A", op = 910 }, { name = "B", op = 911 } } } } }',
  'if not skin_config then return header end',
  'local s = {}; for k, v in pairs(header) do s[k] = v end',
  'local loaded = main_state.option(911) and "loaded" or "default"',
  's.source = { { id = 0, path = loaded .. ".png" } }',
  'return s',
].join('\n');

function themeFiles(entries: ReadonlyArray<readonly [string, string]>): Map<string, BeatorajaSkinFileEntry> {
  return new Map(entries.map(([path, text]) => [path, enc(text)]));
}

const FILES = themeFiles([
  ['skin/select.json', JSON_SKIN],
  ['skin/parts/a.png', 'a'],
  ['skin/parts/b.png', 'b'],
  ['skin/decide.luaskin', LUA_SKIN],
]);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('defaultBeatorajaSkinConfig', () => {
  it('starts from the header defaults, matching the default file against the theme files', () => {
    expect(defaultBeatorajaSkinConfig(HEADER, FILES, 'skin/select.json')).toEqual({
      offset: 0,
      option: { 'Lane Cover': 901 },
      file: { Parts: 'skin/parts/b.png' },
      customOffset: {},
      customNumber: {},
    });
  });

  it('picks no file a wildcard does not match', () => {
    expect(defaultBeatorajaSkinConfig(HEADER, new Map(), 'skin/select.json').file).toEqual({});
  });
});

describe('resolveBeatorajaSkinConfig', () => {
  it('seeds an entry once and keeps it by entry path', () => {
    const caches = createBeatorajaSceneKitCaches();
    const first = resolveBeatorajaSkinConfig(caches, 'skin/select.json', HEADER, FILES);
    expect(caches.skinConfigs.get('skin/select.json')).toBe(first);
    expect(resolveBeatorajaSkinConfig(caches, 'skin/select.json', HEADER, FILES)).toBe(first);
    expect(resolveBeatorajaSkinConfig(caches, 'skin/other.json', HEADER, FILES)).not.toBe(first);
  });

  it('returns the options the host kept', () => {
    const caches = createBeatorajaSceneKitCaches();
    const picked = { offset: 3, option: { 'Lane Cover': 900 } };
    caches.skinConfigs.set('skin/select.json', picked);
    expect(resolveBeatorajaSkinConfig(caches, 'skin/select.json', HEADER, FILES)).toBe(picked);
  });
});

describe('createBeatorajaSkinLoadContext', () => {
  it("lights the chart's difficulty ops and the options' ops", () => {
    const context = createBeatorajaSkinLoadContext({ difficulty: 4, skinConfig: { option: { Mode: 911, Off: 0 } } });
    expect(context.option?.(BEATORAJA_OP.LEVEL_ANOTHER)).toBe(true);
    expect(context.option?.(BEATORAJA_OP.DIFFICULTY_ANOTHER)).toBe(true);
    expect(context.option?.(BEATORAJA_OP.DIFFICULTY_UNDEFINED)).toBe(false);
    expect(context.option?.(911)).toBe(true);
    expect(context.option?.(0)).toBe(false);
  });

  it('lights DIFFICULTY_UNDEFINED for a chart without a difficulty', () => {
    const context = createBeatorajaSkinLoadContext({ skinConfig: {} });
    expect(context.option?.(BEATORAJA_OP.DIFFICULTY_UNDEFINED)).toBe(true);
  });

  it("reads the numbers, the texts and the other ops off the screen's state", () => {
    const state = {
      number: (id: number) => (id === 71 ? 1234 : undefined),
      text: () => 'Title',
      option: (id: number) => id === 300,
    };
    const context = createBeatorajaSkinLoadContext({ difficulty: 1, skinConfig: { option: { Mode: 911 } }, state });
    expect(context.number?.(71)).toBe(1234);
    expect(context.text?.(12)).toBe('Title');
    expect([300, 911, BEATORAJA_OP.DIFFICULTY_BEGINNER, 301].map((id) => context.option?.(id))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('routes the Lua sounds to the skin audio, and leaves them out without one', () => {
    const skinAudio = { play: vi.fn(() => true), loop: vi.fn(() => false), stop: vi.fn(() => true) };
    const context = createBeatorajaSkinLoadContext({ skinConfig: {}, skinAudio });
    expect(context.audioPlay?.('a.wav', 0.5)).toBe(true);
    expect(context.audioLoop?.('b.wav', 1)).toBe(false);
    expect(context.audioStop?.('b.wav')).toBe(true);
    expect(skinAudio.play).toHaveBeenCalledWith('a.wav', 0.5);
    expect(skinAudio.loop).toHaveBeenCalledWith('b.wav', 1);
    expect(skinAudio.stop).toHaveBeenCalledWith('b.wav');

    const silent = createBeatorajaSkinLoadContext({ skinConfig: {} });
    expect(silent.audioPlay).toBeUndefined();
    expect(silent.audioLoop).toBeUndefined();
    expect(silent.audioStop).toBeUndefined();
  });
});

describe('loadBeatorajaSceneKit', () => {
  // The Node test environment has no `createImageBitmap`, so each resolved source fails to decode and is logged.
  const quietDecodes = (): void => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  };

  it('loads the skin with the seeded options and keeps them, its textures and its fonts by entry path', async () => {
    quietDecodes();
    const caches = createBeatorajaSceneKitCaches();
    const result = await loadBeatorajaSceneKit({ files: FILES, entryPath: 'skin/select.json', caches });
    if (!result.ok) throw new Error(result.message);
    expect(result.header.name).toBe('Bench');
    expect(result.kit.skin.name).toBe('Bench');
    expect(result.kit.files).toBe(FILES);
    expect(result.kit.skinConfig).toBe(caches.skinConfigs.get('skin/select.json'));
    expect(caches.textures.get('skin/select.json')).toBe(result.kit.textures);
    expect(caches.fonts.get('skin/select.json')).toBe(result.kit.fonts);
  });

  it('reuses the kept textures and fonts on the next load of the entry', async () => {
    quietDecodes();
    const caches = createBeatorajaSceneKitCaches();
    const first = await loadBeatorajaSceneKit({ files: FILES, entryPath: 'skin/select.json', caches });
    const onSources = vi.fn();
    const onFonts = vi.fn();
    const second = await loadBeatorajaSceneKit({
      files: FILES,
      entryPath: 'skin/select.json',
      caches,
      onSources,
      onFonts,
    });
    if (!first.ok || !second.ok) throw new Error('expected both loads to succeed');
    expect(second.kit.textures).toBe(first.kit.textures);
    expect(second.kit.fonts).toBe(first.kit.fonts);
    expect(onSources).not.toHaveBeenCalled();
    expect(onFonts).not.toHaveBeenCalled();
  });

  it('reads a static JSON skin once and keeps its header independent of the skin', async () => {
    quietDecodes();
    const files = new Map(FILES);
    const read = vi.spyOn(files, 'get');
    const runtimeContext = vi.fn(createBeatorajaSkinLoadContext);
    const entryPath = 'skin/select.json';
    const result = await loadBeatorajaSceneKit({
      files,
      entryPath,
      caches: createBeatorajaSceneKitCaches(),
      runtimeContext: (skinConfig) => runtimeContext({ skinConfig }),
    });
    if (!result.ok) throw new Error(result.message);
    expect(read.mock.calls.filter(([path]) => path === entryPath)).toHaveLength(1);
    expect(result.header.property).toEqual(result.kit.skin.property);
    expect(result.header.property).not.toBe(result.kit.skin.property);
    expect(runtimeContext).toHaveBeenCalledExactlyOnceWith({ skinConfig: result.kit.skinConfig });
  });

  it('decodes the textures again on a reload and keeps the fonts', async () => {
    quietDecodes();
    const caches = createBeatorajaSceneKitCaches();
    const first = await loadBeatorajaSceneKit({ files: FILES, entryPath: 'skin/select.json', caches });
    if (!first.ok) throw new Error(first.message);
    const onSources = vi.fn();
    const reloaded = await loadBeatorajaSceneKit({
      files: FILES,
      entryPath: 'skin/select.json',
      caches,
      skinConfig: first.kit.skinConfig,
      reloadTextures: true,
      onSources,
    });
    if (!reloaded.ok) throw new Error(reloaded.message);
    expect(reloaded.kit.textures).not.toBe(first.kit.textures);
    expect(caches.textures.get('skin/select.json')).toBe(reloaded.kit.textures);
    expect(reloaded.kit.fonts).toBe(first.kit.fonts);
    expect(onSources).toHaveBeenCalledOnce();
  });

  it('reports the resolved sources and the declared fonts when it loads them', async () => {
    quietDecodes();
    const onSources = vi.fn();
    const onFonts = vi.fn<(fonts: BeatorajaFontCache, declared: number) => void>();
    await loadBeatorajaSceneKit({
      files: FILES,
      entryPath: 'skin/select.json',
      caches: createBeatorajaSceneKitCaches(),
      onSources,
      onFonts,
    });
    expect(onSources).toHaveBeenCalledOnce();
    expect(onSources.mock.calls[0]?.[0].assets.map((asset: { path: string }) => asset.path)).toEqual([
      'skin/parts/b.png',
    ]);
    expect(onFonts).toHaveBeenCalledOnce();
    expect(onFonts.mock.calls[0]?.[1]).toBe(0);
  });

  it("takes the header's default file for a wildcard on the first load, and the player's pick after", async () => {
    quietDecodes();
    const caches = createBeatorajaSceneKitCaches();
    const onSources = vi.fn();
    // The first load of a select entry: `parts/*.png` matches `a.png` first, but the header's default is `b`.
    const first = await loadBeatorajaSceneKit({ files: FILES, entryPath: 'skin/select.json', caches, onSources });
    if (!first.ok) throw new Error(first.message);
    expect(first.kit.skinConfig.file).toEqual({ Parts: 'skin/parts/b.png' });
    expect(onSources.mock.calls[0]?.[0].assets.map((asset: { path: string }) => asset.path)).toEqual([
      'skin/parts/b.png',
    ]);
    await loadBeatorajaSceneKit({
      files: FILES,
      entryPath: 'skin/select.json',
      caches,
      skinConfig: { ...first.kit.skinConfig, file: { Parts: 'skin/parts/a.png' } },
      reloadTextures: true,
      onSources,
    });
    expect(onSources.mock.calls[1]?.[0].assets.map((asset: { path: string }) => asset.path)).toEqual([
      'skin/parts/a.png',
    ]);
  });

  it('loads a Lua skin twice: the header pass seeds the options the skin is then built with', async () => {
    const caches = createBeatorajaSceneKitCaches();
    const runtimeContext = vi.fn((skinConfig: BeatorajaSkinConfig) => createBeatorajaSkinLoadContext({ skinConfig }));
    const result = await loadBeatorajaSceneKit({
      files: FILES,
      entryPath: 'skin/decide.luaskin',
      caches,
      runtimeContext,
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.header.name).toBe('Lua');
    expect(result.kit.skinConfig.option).toEqual({ Mode: 911 });
    expect(runtimeContext).toHaveBeenCalledExactlyOnceWith(result.kit.skinConfig);
    // The skin read the seeded option through the load-time `main_state`.
    expect(result.kit.skin.source?.[0]?.path).toBe('loaded.png');
  });

  it('loads the skin once with the options it is given, leaving the kept ones alone', async () => {
    const caches = createBeatorajaSceneKitCaches();
    const skinConfig = { option: { Mode: 910 } };
    const result = await loadBeatorajaSceneKit({ files: FILES, entryPath: 'skin/decide.luaskin', caches, skinConfig });
    if (!result.ok) throw new Error(result.message);
    expect(result.kit.skinConfig).toBe(skinConfig);
    expect(result.kit.skin.source?.[0]?.path).toBe('default.png');
    expect(caches.skinConfigs.size).toBe(0);
  });

  it('says which pass failed', async () => {
    const caches = createBeatorajaSceneKitCaches();
    const missing = await loadBeatorajaSceneKit({ files: FILES, entryPath: 'skin/missing.json', caches });
    expect(missing).toEqual({ ok: false, stage: 'header', message: 'entry file not found: skin/missing.json' });

    const broken = themeFiles([['skin/broken.json', '{ not json']]);
    const skin = await loadBeatorajaSceneKit({
      files: broken,
      entryPath: 'skin/broken.json',
      caches,
      skinConfig: {},
    });
    expect(skin.ok).toBe(false);
    if (skin.ok) throw new Error('expected the skin pass to fail');
    expect(skin.stage).toBe('skin');
    expect(caches.textures.size).toBe(0);
    expect(caches.fonts.size).toBe(0);
  });
});

describe('a skin that names other files on a later load', () => {
  class FakeFontFace {
    readonly family: string;
    constructor(family: string) {
      this.family = family;
    }
    async load(): Promise<this> {
      return this;
    }
  }
  class FakeBitmap {
    readonly width = 8;
    readonly height = 8;
    close(): void {}
  }
  const decode = vi.fn(async () => new FakeBitmap());
  const faces = new Set<FakeFontFace>();

  beforeEach(() => {
    decode.mockClear();
    faces.clear();
    vi.stubGlobal('ImageBitmap', FakeBitmap);
    vi.stubGlobal('createImageBitmap', decode);
    vi.stubGlobal('FontFace', FakeFontFace);
    vi.stubGlobal('document', {
      fonts: { add: (face: FakeFontFace) => faces.add(face), delete: (face: FakeFontFace) => faces.delete(face) },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A result skin that picks its background by the CLEAR op, as ModernChic does, over a frame that stays. */
  const RESULT_SKIN = [
    'local main_state = require("main_state")',
    'if not skin_config then return { type = 7, name = "Result", w = 1280, h = 720 } end',
    'local background = main_state.option(90) and "clear.png" or "failed.png"',
    'return { type = 7, name = "Result", w = 1280, h = 720,',
    '  source = { { id = "bg", path = background }, { id = "frame", path = "frame.png" } } }',
  ].join('\n');

  it("draws a result skin's pictures for the result it is loaded for, decoding each once", async () => {
    const entryPath = 'skin/result.luaskin';
    const files = themeFiles([
      [entryPath, RESULT_SKIN],
      ['skin/clear.png', 'c'],
      ['skin/failed.png', 'f'],
      ['skin/frame.png', 'r'],
    ]);
    const caches = createBeatorajaSceneKitCaches();
    const onSources = vi.fn();
    const texturesFor = async (cleared: boolean) => {
      const load = await loadBeatorajaSceneKit({
        files,
        entryPath,
        caches,
        onSources,
        runtimeContext: (skinConfig) =>
          createBeatorajaSkinLoadContext({ skinConfig, state: { option: (id) => cleared && id === 90 } }),
      });
      if (!load.ok) throw new Error(load.message);
      expect(caches.textures.get(entryPath)).toBe(load.kit.textures);
      return load.kit.textures;
    };

    const clear = await texturesFor(true);
    expect(clear.pathOf('bg')).toBe('skin/clear.png');
    const failed = await texturesFor(false);
    expect(failed.pathOf('bg')).toBe('skin/failed.png');
    expect(failed.get('bg')).not.toBe(clear.get('bg'));
    expect(failed.get('frame')).toBe(clear.get('frame'));
    expect([...failed.values()]).toHaveLength(2);
    // A screen that still draws the first result keeps its picture.
    expect(clear.get('bg')?.destroyed).toBe(false);
    expect(decode).toHaveBeenCalledTimes(3);

    // The same files again: the kept textures as they are.
    expect(await texturesFor(false)).toBe(failed);
    expect(onSources).toHaveBeenCalledTimes(2);
    // Back to the first ones: nothing is decoded a second time, however often the result changes.
    const again = await texturesFor(true);
    expect(again.get('bg')).toBe(clear.get('bg'));
    expect(decode).toHaveBeenCalledTimes(3);
  });

  it('tries a picture that could not be decoded again when the textures are reloaded', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const caches = createBeatorajaSceneKitCaches();
    const load = async (reloadTextures: boolean) => {
      const result = await loadBeatorajaSceneKit({
        files: FILES,
        entryPath: 'skin/select.json',
        caches,
        reloadTextures,
      });
      if (!result.ok) throw new Error(result.message);
      return result.kit.textures;
    };
    decode.mockRejectedValueOnce(new Error('not now'));
    const broken = await load(false);
    expect(broken.get(0)).toBeUndefined();
    expect(await load(false)).toBe(broken);
    const reloaded = await load(true);
    expect(reloaded.pathOf(0)).toBe('skin/parts/b.png');
    expect((await load(true)).get(0)).toBe(reloaded.get(0));
    expect(decode).toHaveBeenCalledTimes(2);
  });

  /** A select skin with a font option, as ModernChic and SSSkin have one, beside a font that stays. */
  const FONT_SKIN = [
    'local header = { type = 5, name = "Select", w = 1280, h = 720, property = { { name = "UI Font", def = "A",',
    '  item = { { name = "A", op = 910 }, { name = "B", op = 911 } } } } }',
    'if not skin_config then return header end',
    'local picked = skin_config.option["UI Font"] == 911 and "b.ttf" or "a.ttf"',
    'header.font = { { id = 0, path = picked }, { id = 1, path = "digits.ttf" } }',
    'return header',
  ].join('\n');

  it('uses the font an option picks, registering each once until a new theme comes', async () => {
    const entryPath = 'skin/select.luaskin';
    const files = themeFiles([
      [entryPath, FONT_SKIN],
      ['skin/a.ttf', 'a'],
      ['skin/b.ttf', 'b'],
      ['skin/digits.ttf', 'd'],
    ]);
    const caches = createBeatorajaSceneKitCaches();
    const onFonts = vi.fn();
    const fontsFor = async (op: number) => {
      const load = await loadBeatorajaSceneKit({
        files,
        entryPath,
        caches,
        skinConfig: { option: { 'UI Font': op } },
        reloadTextures: true,
        onFonts,
      });
      if (!load.ok) throw new Error(load.message);
      expect(caches.fonts.get(entryPath)).toBe(load.kit.fonts);
      return load.kit.fonts;
    };

    const first = await fontsFor(910);
    expect(first.values().map((font) => font.path)).toEqual(['skin/a.ttf', 'skin/digits.ttf']);
    const second = await fontsFor(911);
    expect(second.values().map((font) => font.path)).toEqual(['skin/b.ttf', 'skin/digits.ttf']);
    expect(second.kind(0)).toBe('css');
    // The new font has a family of its own, so neither the page nor Pixi takes one for the other, and the text of a
    // screen that still draws with the first keeps it.
    expect(second.family(0)).not.toBe(first.family(0));
    expect(second.family(1)).toBe(first.family(1));
    expect(first.family(0)).toBeDefined();
    expect(faces.size).toBe(3);

    expect(await fontsFor(911)).toBe(second);
    expect(onFonts).toHaveBeenCalledTimes(2);
    expect((await fontsFor(910)).family(0)).toBe(first.family(0));
    expect(faces.size).toBe(3);

    releaseBeatorajaSceneKitAssets(caches);
    expect(faces.size).toBe(0);
    expect(caches.entryAssets.size).toBe(0);
  });
});

describe('the files a skin writes', () => {
  /** Counts its loads with options in a file, and names a source after the count. */
  const COUNTING = [
    'if not skin_config then return { type = 5, name = "Counting", w = 1280, h = 720 } end',
    'local f = io.open("state.txt", "r")',
    'local count = (f and tonumber(f:read("a")) or 0) + 1',
    'if f then f:close() end',
    'f = io.open("state.txt", "w") f:write(tostring(count)) f:close()',
    'return { type = 5, name = "Counting", w = 1280, h = 720, source = { { id = count, path = "a.png" } } }',
  ].join('\n');
  const files = themeFiles([
    ['skin/select.luaskin', COUNTING],
    ['skin/result.luaskin', COUNTING],
  ]);
  const count = async (entryPath: string, caches: ReturnType<typeof createBeatorajaSceneKitCaches>) => {
    const load = await loadBeatorajaSceneKit({ files, entryPath, caches });
    return load.ok ? load.kit.skin.source?.[0]?.id : load.message;
  };

  it('are there on its next load and for the theme’s other entries, until a new theme comes', async () => {
    const caches = createBeatorajaSceneKitCaches();
    expect(await count('skin/select.luaskin', caches)).toBe(1);
    expect(await count('skin/select.luaskin', caches)).toBe(2);
    expect(await count('skin/result.luaskin', caches)).toBe(3);
    releaseBeatorajaSceneKitAssets(caches);
    expect(await count('skin/select.luaskin', caches)).toBe(1);
  });
});

describe('releaseBeatorajaSceneKitAssets', () => {
  it('forgets the textures, disposes the fonts and keeps the options', () => {
    const caches = createBeatorajaSceneKitCaches();
    const dispose = vi.fn();
    caches.textures.set('skin/select.json', {
      get: () => undefined,
      values: () => [].values(),
      pathOf: () => undefined,
    });
    caches.fonts.set('skin/select.json', {
      family: () => undefined,
      kind: () => undefined,
      values: () => [],
      dispose,
    });
    caches.skinConfigs.set('skin/select.json', {});
    releaseBeatorajaSceneKitAssets(caches);
    expect(caches.textures.size).toBe(0);
    expect(caches.fonts.size).toBe(0);
    expect(dispose).toHaveBeenCalledOnce();
    expect(caches.skinConfigs.size).toBe(1);
  });
});
