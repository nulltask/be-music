import { describe, expect, it } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin } from './lua.ts';

const PATHS = [
  'Theme/play.luaskin',
  'Theme/Parts/a.png',
  'Theme/Parts/b.png',
  'Theme/Parts/inner/c.png',
  'Other/x.png',
];

function run(source: string): unknown {
  const result = evaluateBeatorajaLuaSkin({
    entry: new TextEncoder().encode(`local File = luajava.bindClass("java.io.File")\n${source}`),
    modules: [],
    skinConfig: {},
    skinBaseDir: 'Theme',
    bundlePaths: () => PATHS,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('luajava java.io.File', () => {
  it("lists a folder of the skin's, files and folders, as skins that pick a random part read it", () => {
    expect(
      run(`local found = {}
        local list = luajava.new(File, "Theme/Parts/"):listFiles()
        for i = 1, #list do found[i] = tostring(list[i]) end
        return found`),
    ).toEqual(['Theme/Parts/a.png', 'Theme/Parts/b.png', 'Theme/Parts/inner']);
  });

  it('tells files, folders and missing paths apart', () => {
    expect(
      run(`local function kind(path)
          local file = luajava.newInstance("java.io.File", path)
          return { file:exists(), file:isFile(), file:isDirectory(), file:getName(), file:listFiles() == nil }
        end
        return { kind("Theme/Parts/a.png"), kind("Theme/Parts"), kind("Theme/none") }`),
    ).toEqual([
      [true, true, false, 'a.png', true],
      [true, false, true, 'Parts', false],
      [false, false, false, 'none', true],
    ]);
  });

  it('takes `mkdir`, and sees what the skin wrote but nothing outside its files', () => {
    expect(
      run(`local folder = luajava.new(File, "Theme/History")
        local made = folder:mkdir()
        io.open("Theme/History/log.txt", "w"):close()
        return { made, folder:mkdir(), #folder:listFiles(), luajava.new(File, "/etc"):exists() }`),
    ).toEqual([true, false, 1, false]);
  });

  it('gives any other class an empty stand-in', () => {
    expect(run(`return type(luajava.new(luajava.bindClass("java.net.URL"), "x"))`)).toBe('table');
  });
});
