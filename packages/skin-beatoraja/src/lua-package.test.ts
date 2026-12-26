import { describe, expect, it } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin, type EvaluateBeatorajaLuaSkinOptions } from './lua.ts';
import { loadBeatorajaSkin } from './skin.ts';
import type { BeatorajaSkinFileEntry } from './file-lookup.ts';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Runs a script against a bundle of Lua files, its entry in `Theme/system`. */
function run(
  body: string,
  files: Readonly<Record<string, string>> = {},
  options: Partial<EvaluateBeatorajaLuaSkinOptions> = {},
): unknown {
  const result = evaluateBeatorajaLuaSkin({
    entry: enc(body),
    modules: [],
    skinBaseDir: 'Theme/system',
    dofileResolver: (path) => (files[path] === undefined ? undefined : enc(files[path])),
    ...options,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('package', () => {
  it('has the fields skins read, and nothing that reaches outside the bundle', () => {
    expect(
      run(`return {
        path = package.path, config = package.config, cpath = package.cpath,
        windows = package.config:sub(1, 1) == "\\\\",
        loadlib = package.loadlib == nil, searchers = package.searchers == nil,
        own = package.loaded.package == package, string = package.loaded.string == string,
      }`),
    ).toEqual({
      path: '?.lua;skin/Theme/system/?.lua',
      config: '/\n;\n?\n!\n-\n',
      cpath: '',
      windows: false,
      loadlib: true,
      searchers: true,
      own: true,
      string: true,
    });
  });

  it('gives a skin its own folder name in package.path', () => {
    // O2Jam-Beatoraja cuts it out by position: 11 characters before it, "/system/?.lua" after it.
    const folder = 'return { string.sub(package.path, 12, string.len(package.path) - 13) }';
    expect(run(folder)).toEqual(['Theme']);
    expect(run('return { package.path }', {}, { skinBaseDir: '' })).toEqual(['?.lua;skin/?.lua']);
    expect(run('return { package.path }', {}, { skinBaseDir: 'skin/Theme' })).toEqual(['?.lua;skin/Theme/?.lua']);
  });
});

describe('require', () => {
  const files = {
    'Theme/system/util.lua': 'return { from = "system", name = ..., file = select(2, ...) }',
    'Theme/lib/util.lua': 'return { from = "lib" }',
    'Theme/lib/sub/deep.lua': 'return "deep"',
    'Hub/const.lua': 'return "hub"',
    'util.lua': 'return { from = "root" }',
  };

  it('looks in the entry folder first, not in the root of the bundle', () => {
    expect(run('return require("util")', files)).toEqual({
      from: 'system',
      name: 'util',
      file: 'skin/Theme/system/util.lua',
    });
  });

  it('follows the package.path of the moment, template by template', () => {
    expect(
      run(
        `local own = package.path
        package.path = "?.lua;skin/Hub/?.lua"
        local const = require("const")
        package.path = "Theme/lib/?.lua;" .. own
        local lib, deep = require("util"), require("sub.deep")
        package.path = own
        return { const, lib.from, deep, (pcall(require, "sub/deep")) }`,
        files,
      ),
    ).toEqual(['hub', 'lib', 'deep', false]);
  });

  it('reads package.loaded and package.preload', () => {
    expect(
      run(
        `package.preload.made = function(name, file) return { name = name, file = file == nil } end
        package.loaded.given = { 5 }
        local made = require("made")
        local first = require("util")
        package.loaded.util = nil
        return { made.name, made.file, require("given")[1], first == require("util"), package.loaded.made == made }`,
        files,
      ),
    ).toEqual(['made', true, 5, false, true]);
  });

  it('exports what a module without a return value put into package.loaded', () => {
    expect(
      run('return { require("self"), require("none"), package.loaded.none }', {
        'Theme/system/self.lua': 'package.loaded[...] = "itself"',
        'Theme/system/none.lua': 'local x = 1',
      }),
    ).toEqual(['itself', true, true]);
  });

  it("keeps the host's modules before a skin's own file of that name", () => {
    expect(
      run('return { require("timer_util").from == nil, package.loaded.timer_util == require("timer_util") }', {
        'Theme/system/timer_util.lua': 'return { from = "skin" }',
      }),
    ).toEqual([true, true]);
  });

  it('package.searchpath tells where a file would be found', () => {
    expect(
      run(
        `local found = package.searchpath("util", package.path)
        local none, tried = package.searchpath("a.b", "x/?.lua;y/?.lua")
        return { found, none == nil, tried }`,
        files,
      ),
    ).toEqual(['skin/Theme/system/util.lua', true, '\n\tx/a/b.lua\n\ty/a/b.lua']);
  });
});

describe('files by the path beatoraja has them at', () => {
  it('dofile reads skin/<theme>/ paths from the bundle', () => {
    const files = { 'Theme/system/default.lua': 'return "read"' };
    expect(run('return { dofile("skin/Theme/system/default.lua") }', files)).toEqual(['read']);
  });
});

describe("skin_config's picks", () => {
  const header = [
    'local header = { type = 0, name = "x", w = 1, h = 1, filepath = {',
    '  { name = "Judge", path = "../custom/judge/*", def = "two" },',
    '  { name = "Bomb", path = "../custom/bomb/*.png", def = "b" },',
    '} }',
    'if not skin_config then return header end',
  ];
  const load = (file: Readonly<Record<string, string>>, body: readonly string[]): unknown => {
    const files = new Map<string, BeatorajaSkinFileEntry>(
      [
        ['Theme/play/play.luaskin', [...header, ...body].join('\n')],
        ['Theme/custom/judge/one/judge.lua', 'return "one"'],
        ['Theme/custom/judge/two/judge.lua', 'return "two"'],
        ['Theme/custom/bomb/a.png', ''],
        ['Theme/custom/bomb/b.png', ''],
        ['Theme/custom/bomb/b.lua', 'return "bomb b"'],
      ].map(([path, text]) => [path!, enc(text!)]),
    );
    const result = loadBeatorajaSkin({ entryPath: 'Theme/play/play.luaskin', files, skinConfig: { offset: 0, file } });
    if (!result.ok) throw new Error(result.error.message);
    return (result.skin as { out?: unknown }).out;
  };

  it('get_path turns a wildcard into the picked file or folder, and what follows it stays', () => {
    const body = [
      'local path = skin_config.get_path("../custom/judge/*")',
      'return { out = { path, dofile(path .. "/judge.lua"), skin_config.get_path("../custom/bomb/*.png") } }',
    ];
    expect(load({ Judge: 'Theme/custom/judge/two', Bomb: 'Theme/custom/bomb/b.png' }, body)).toEqual([
      'Theme/play/../custom/judge/two',
      'two',
      'Theme/play/../custom/bomb/b.png',
    ]);
    // Without a pick, the first match.
    expect(load({}, body)).toEqual(['Theme/play/../custom/judge/one', 'one', 'Theme/play/../custom/bomb/a.png']);
  });

  it('file_path holds the name alone, which skins put after its folder', () => {
    const body = [
      'local image = skin_config.get_path("../custom/bomb/" .. skin_config.file_path["Bomb"])',
      'return { out = { skin_config.file_path["Judge"], dofile(string.match(image, "(.+)%.png$") .. ".lua") } }',
    ];
    expect(load({ Judge: 'Theme/custom/judge/two', Bomb: 'Theme/custom/bomb/b.png' }, body)).toEqual(['two', 'bomb b']);
  });
});
