import { describe, expect, it } from 'vite-plus/test';
import {
  discoverBeatorajaTheme,
  loadBeatorajaPlaySkin,
  pickBeatorajaPlaySkin,
  pickBeatorajaPlaySkinVariant,
} from './play-skin.ts';
import type { BeatorajaSkinFileEntry } from './file-lookup.ts';
import type { BeatorajaPlaySkinMap, BeatorajaSkinEntry } from './play-skin.ts';
import { BEATORAJA_PLAY_VARIANTS, type BeatorajaPlayVariant } from './types.ts';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function jsonSkin(type: number, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type, name: `type-${type}`, w: 1280, h: 720, ...extra });
}

describe('discoverBeatorajaTheme', () => {
  it('classifies JSON skins by `type` and groups play variants', () => {
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['skin/default/play7.json', enc(jsonSkin(0))],
      ['skin/default/play5.json', enc(jsonSkin(1))],
      ['skin/default/play14.json', enc(jsonSkin(2))],
      ['skin/default/play10.json', enc(jsonSkin(3))],
      ['skin/default/play9.json', enc(jsonSkin(4))],
      ['skin/default/play24.json', enc(jsonSkin(16))],
      ['skin/default/play24double.json', enc(jsonSkin(17))],
      ['skin/default/select.json', enc(jsonSkin(5))],
      ['skin/default/courseresult.json', enc(jsonSkin(15))],
      ['skin/default/soundset.json', enc(jsonSkin(10))],
    ]);
    const { theme, warnings } = discoverBeatorajaTheme(files);
    expect(warnings).toEqual([]);
    expect(theme.playSkins['7']?.entryPath).toBe('skin/default/play7.json');
    expect(theme.playSkins['5']?.entryPath).toBe('skin/default/play5.json');
    expect(theme.playSkins['14']?.entryPath).toBe('skin/default/play14.json');
    expect(theme.playSkins['10']?.entryPath).toBe('skin/default/play10.json');
    expect(theme.playSkins['9']?.entryPath).toBe('skin/default/play9.json');
    expect(theme.playSkins['24']?.entryPath).toBe('skin/default/play24.json');
    expect(theme.playSkins['24d']?.entryPath).toBe('skin/default/play24double.json');
    expect(theme.selectSkin?.entryPath).toBe('skin/default/select.json');
    expect(theme.courseResultSkin?.entryPath).toBe('skin/default/courseresult.json');
    expect(theme.entries.map((entry) => entry.entryPath)).toContain('skin/default/soundset.json');
  });

  it('classifies Lua skins by their evaluated header', () => {
    const luaEntry = enc(
      ['local t = require("resmain")', 'if skin_config then return t.main() else return t.header end'].join('\n'),
    );
    const luaMain = enc(
      [
        'local M = {}',
        'M.header = { type = 7, name = "lua-result", w = 1280, h = 720 }',
        'function M.main() local s = {}; for k, v in pairs(M.header) do s[k] = v end; return s end',
        'return M',
      ].join('\n'),
    );
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['skin/default/result/result.luaskin', luaEntry],
      ['skin/default/result/resmain.lua', luaMain],
    ]);
    const { theme } = discoverBeatorajaTheme(files);
    expect(theme.resultSkin?.header.name).toBe('lua-result');
  });

  it('resolves the module local to each Lua skin directory on every discovery', () => {
    const entry = (type: number) => enc(`return { type = ${type}, name = require("parts"), w = 1280, h = 720 }`);
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['skin/default/play7.luaskin', entry(0)],
      ['skin/default/play5.luaskin', entry(1)],
      ['skin/default/result/result.luaskin', entry(7)],
      ['skin/default/parts.lua', enc('return "play"')],
      ['skin/default/result/parts.LUA', enc('return "result"')],
    ]);
    const { theme, warnings } = discoverBeatorajaTheme(files);
    expect(warnings).toEqual([]);
    expect(theme.playSkins['7']?.header.name).toBe('play');
    expect(theme.playSkins['5']?.header.name).toBe('play');
    expect(theme.resultSkin?.header.name).toBe('result');

    files.set('skin/default/parts.lua', enc('return "updated"'));
    expect(discoverBeatorajaTheme(files).theme.playSkins['7']?.header.name).toBe('updated');
  });

  it('gives a Lua skin its own files while it reads the header', () => {
    const skin = (type: number, name: string): string => `return { type = ${type}, name = ${name}, w = 1280, h = 720 }`;
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['skin/a/play7.luaskin', enc(`local name = dofile("skin/a/name.lua") ${skin(0, 'name')}`)],
      ['skin/a/name.lua', enc('return "dofile"')],
      [
        'skin/a/play5.luaskin',
        enc(`package.path = package.path .. ";skin/a/lib/?.lua" ${skin(1, 'require("shared")')}`),
      ],
      ['skin/a/lib/shared.lua', enc('return "package.path"')],
      [
        'skin/a/result.luaskin',
        enc(`local File = require("luajava").bindClass("java.io.File")
          ${skin(7, '#require("luajava").newInstance("java.io.File", "skin/a/lib"):listFiles() .. " file"')}`),
      ],
    ]);
    const { theme, warnings } = discoverBeatorajaTheme(files);
    expect(warnings).toEqual([]);
    expect(theme.playSkins['7']?.header.name).toBe('dofile');
    expect(theme.playSkins['5']?.header.name).toBe('package.path');
    expect(theme.resultSkin?.header.name).toBe('1 file');
  });

  it('skips unrelated JSON files outside skin/ without warnings', () => {
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['beatoraja/practice/abc.json', enc('not-a-skin-just-state-bytes')],
      ['beatoraja/player/player1/config_player.json', enc('{"foo": 1}')],
      ['beatoraja/skin/default/select.json', enc(jsonSkin(5))],
    ]);
    const { theme, warnings } = discoverBeatorajaTheme(files);
    expect(warnings).toEqual([]);
    expect(theme.selectSkin?.entryPath).toBe('beatoraja/skin/default/select.json');
  });

  it('discovers JSON skins when their theme folder is dropped without a skin/ ancestor', () => {
    const { theme, warnings } = discoverBeatorajaTheme(
      new Map([
        ['default/select.json', enc(jsonSkin(5))],
        ['default/play5.json', enc(jsonSkin(1))],
        ['default/play14.json', enc(jsonSkin(2))],
        ['default/play24double.json', enc(jsonSkin(17))],
        ['default/settings.json', enc('{"type":0,"name":"settings"}')],
        ['default/metadata.json', enc('{"type":0,"name":"metadata","w":0,"h":720}')],
        ['default/state.json', enc('{broken')],
      ]),
    );
    expect(warnings).toEqual([]);
    expect(theme.selectSkin?.entryPath).toBe('default/select.json');
    expect(Object.keys(theme.playSkins)).toEqual(['5', '14', '24d']);
    expect(theme.entries).toHaveLength(4);
  });

  it('records warnings for invalid skin entries without aborting', () => {
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['skin/default/play.json', enc('not json')],
      ['skin/default/select.json', enc(jsonSkin(5))],
    ]);
    const { theme, warnings } = discoverBeatorajaTheme(files);
    expect(theme.selectSkin?.entryPath).toBe('skin/default/select.json');
    expect(warnings.map((w) => w.entryPath)).toContain('skin/default/play.json');
  });

  it('prefers `skin/default/...` paths over other themes for the same variant', () => {
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['beatoraja/skin/GdbG_Skin/play/play7.json', enc(jsonSkin(0, { name: 'gdbg7' }))],
      ['beatoraja/skin/default/play7.json', enc(jsonSkin(0, { name: 'default7' }))],
    ]);
    const { theme } = discoverBeatorajaTheme(files);
    expect(theme.playSkins['7']?.entryPath).toBe('beatoraja/skin/default/play7.json');
    expect(theme.playSkins['7']?.header.name).toBe('default7');
  });

  it('prefers JSON over Lua when both target the same play variant', () => {
    const luaEntry = enc(
      ['local t = require("p")', 'if skin_config then return t.main() else return t.header end'].join('\n'),
    );
    const luaMain = enc(
      [
        'local M = {}',
        'M.header = { type = 0, name = "lua7", w = 1, h = 1 }',
        'function M.main() return { type = 0, name = "lua7", w = 1, h = 1 } end',
        'return M',
      ].join('\n'),
    );
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['skin/default/play7.luaskin', luaEntry],
      ['skin/default/p.lua', luaMain],
      ['skin/default/play7.json', enc(jsonSkin(0, { name: 'json7' }))],
    ]);
    const { theme } = discoverBeatorajaTheme(files);
    expect(theme.playSkins['7']?.entryPath).toBe('skin/default/play7.json');
  });
});

describe('pickBeatorajaPlaySkin', () => {
  function entry(name: string): BeatorajaSkinEntry {
    return { entryPath: `${name}.json`, header: { type: 0, w: 1, h: 1, name } };
  }

  it('returns the exact match when present', () => {
    const skins: BeatorajaPlaySkinMap = { '7': entry('p7'), '14': entry('p14') };
    expect(pickBeatorajaPlaySkin(skins, '7')?.entryPath).toBe('p7.json');
  });

  it('walks the fallback chain when the exact variant is missing', () => {
    const skins: BeatorajaPlaySkinMap = { '7': entry('p7') };
    expect(pickBeatorajaPlaySkin(skins, '14')?.entryPath).toBe('p7.json');
  });

  it('returns undefined when no play skins are available', () => {
    expect(pickBeatorajaPlaySkin({}, '7')).toBeUndefined();
  });
});

describe('pickBeatorajaPlaySkinVariant', () => {
  const present = {} as BeatorajaSkinEntry;
  function themeWith(...variants: BeatorajaPlayVariant[]): BeatorajaPlaySkinMap {
    return Object.fromEntries(variants.map((variant) => [variant, present]));
  }
  /** The whole fallback list for `desired`: what it picks as each pick is taken away in turn. */
  function fallbackList(desired: BeatorajaPlayVariant): BeatorajaPlayVariant[] {
    const remaining = new Set<BeatorajaPlayVariant>(BEATORAJA_PLAY_VARIANTS);
    const list: BeatorajaPlayVariant[] = [];
    for (;;) {
      const picked = pickBeatorajaPlaySkinVariant(themeWith(...remaining), desired);
      if (picked === undefined) return list;
      list.push(picked);
      remaining.delete(picked);
    }
  }

  it.each([
    ['7', ['7', '14', '5', '10', '9', '24', '24d']],
    ['5', ['5', '7', '14', '10', '9', '24', '24d']],
    ['14', ['14', '7', '10', '5', '9', '24d', '24']],
    ['10', ['10', '14', '7', '5', '9', '24d', '24']],
    ['9', ['9', '7', '14', '5', '10', '24', '24d']],
    ['24', ['24', '24d', '9', '7', '14', '5', '10']],
    ['fp', ['fp', '9', '14', '10']],
    ['24d', ['24d', '24', '9', '14', '7', '10', '5']],
  ] as const)('falls back for %s through %j', (desired, list) => {
    expect(fallbackList(desired)).toEqual(list);
  });

  it('keeps all ordinary fallbacks available without borrowing pedal skins', () => {
    const ordinary = BEATORAJA_PLAY_VARIANTS.filter((key) => key !== 'fp');
    for (const desired of ordinary) {
      expect([...fallbackList(desired)].sort()).toEqual([...ordinary].sort());
    }
  });

  it('plays 5 KEY on a 7 KEY skin and 10 KEY on a 14 KEY skin first, as beatoraja offers LR2 ones', () => {
    expect(pickBeatorajaPlaySkinVariant(themeWith('7', '14', '9'), '5')).toBe('7');
    expect(pickBeatorajaPlaySkinVariant(themeWith('7', '14', '9'), '10')).toBe('14');
  });

  it('keeps a 14 KEY chart on a That-Which-Must-Not-Be-Named skin before the keyboard ones', () => {
    expect(pickBeatorajaPlaySkinVariant(themeWith('24d', '7'), '14')).toBe('7');
  });

  it('returns the variant pickBeatorajaPlaySkin returns the entry of', () => {
    const skins: BeatorajaPlaySkinMap = { '9': entry('p9'), '24d': entry('p24d') };
    for (const desired of BEATORAJA_PLAY_VARIANTS) {
      const variant = pickBeatorajaPlaySkinVariant(skins, desired);
      expect(pickBeatorajaPlaySkin(skins, desired)).toBe(variant === undefined ? undefined : skins[variant]);
    }
  });

  it('returns undefined for a theme without play skins', () => {
    expect(pickBeatorajaPlaySkinVariant({}, '24')).toBeUndefined();
  });

  function entry(name: string): BeatorajaSkinEntry {
    return { entryPath: `${name}.json`, header: { type: 0, w: 1, h: 1, name } };
  }
});

describe('loadBeatorajaPlaySkin', () => {
  it('runs the entry script with the supplied skin config', () => {
    const entry: BeatorajaSkinEntry = {
      entryPath: 'skin/default/play.json',
      header: { type: 0, w: 1, h: 1, name: 'demo' },
    };
    const files: Map<string, BeatorajaSkinFileEntry> = new Map([
      ['skin/default/play.json', enc(jsonSkin(0, { destination: [{ id: 1, dst: [{ time: 0, x: 0, y: 0 }] }] }))],
    ]);
    const result = loadBeatorajaPlaySkin(files, entry, { offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.skin?.destination).toBeDefined();
  });
});
