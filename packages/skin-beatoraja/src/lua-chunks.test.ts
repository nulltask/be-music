import fengariWeb from 'fengari-web';
import type { lua_State } from 'fengari-web';
import { describe, expect, it } from 'vite-plus/test';
import { loadLuaFile } from './lua-chunks.ts';

const { lauxlib, lua, lualib, to_luastring } = fengariWeb;

function newState(): lua_State {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  return L;
}

/** Loads and runs a file in `L`, and gives its one result, or its error, as text. */
function run(L: lua_State, source: Uint8Array, name = 'a.lua'): string {
  if (loadLuaFile(L, source, name) === lua.LUA_OK) lua.lua_pcall(L, 0, 1, 0);
  const text = lua.lua_tojsstring(L, -1);
  lua.lua_settop(L, 0);
  return text;
}

function file(source: string): Uint8Array {
  return new TextEncoder().encode(source);
}

describe('loadLuaFile', () => {
  it('compiles a file once and runs it in every state', () => {
    const source = file('return "ran"');
    expect(run(newState(), source)).toBe('ran');
    // What no longer compiles still runs, so nothing reads it again.
    source.fill(')'.charCodeAt(0));
    expect([run(newState(), source), run(newState(), source)]).toEqual(['ran', 'ran']);
  });

  it('lets go of the files that ran longest ago', () => {
    const filler = (index: number) => file(`return "${String(index).padEnd(400_000, '.')}"`);
    const [old, recent] = [file('return "old"'), file('return "recent"')];
    const L = newState();
    run(L, old);
    run(L, recent);
    run(L, filler(1));
    run(L, filler(2));
    run(L, recent);
    run(L, filler(3));
    for (const source of [old, recent]) source.fill(')'.charCodeAt(0));
    expect(run(L, old)).toContain('a.lua:1:');
    expect(run(L, recent)).toBe('recent');
  });

  it('gives each state globals and upvalues of its own', () => {
    const source = file(`
      count = (count or 0) + 1
      local kept = 0
      local function add() kept = kept + 1 return kept end
      add()
      return count .. ":" .. add()
    `);
    const [left, right] = [newState(), newState()];
    expect([run(left, source), run(left, source), run(right, source)]).toEqual(['1:2', '2:2', '1:2']);
  });

  it('makes a function without upvalues anew in another state', () => {
    const source = file('local function f() return x end return tostring(f == g) .. tostring(rawequal(f, f))');
    expect([run(newState(), source), run(newState(), source)]).toEqual(['falsetrue', 'falsetrue']);
  });

  it('names the file in an error, under each name it is loaded by', () => {
    const source = file('\nerror("no")');
    const L = newState();
    expect([run(L, source), run(L, source), run(L, source, 'b.lua')]).toEqual([
      'a.lua:2: no',
      'a.lua:2: no',
      'b.lua:2: no',
    ]);
  });

  it('fails each time for a file that does not compile, and for compiled code', () => {
    const L = newState();
    const broken = file('return return');
    expect(run(L, broken)).toContain('a.lua:1:');
    expect(run(L, broken)).toContain('a.lua:1:');
    expect(run(L, Uint8Array.from([...to_luastring('\x1bLua'), 0]))).toContain('attempt to load a binary chunk');
  });
});
