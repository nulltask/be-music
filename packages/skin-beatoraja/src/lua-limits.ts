// How long a skin's Lua may run in one go. beatoraja sets no limit, so a script that never ends stops the game there;
// here it would stop the page. The count goes on inside coroutines and in what `load` returns, which run on the same
// interpreter.

import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';

const { lauxlib, lua, to_luastring } = fengariWeb;
const {
  LUA_MASKCOUNT,
  lua_getglobal,
  lua_gethookcount,
  lua_pop,
  lua_pushjsfunction,
  lua_sethook,
  lua_setglobal,
  lua_tocfunction,
} = lua;
const { luaL_error } = lauxlib;

/** How many instructions pass between two looks at what is left. */
const STEP = 1000;

/** Counts the instructions of a Lua state and raises an error in the script that uses up its share. */
export class LuaInstructionLimit {
  private readonly L: lua_State;
  private left = 0;
  private isRunning = false;
  private isExceeded = false;

  /** Call it after the libraries are open. */
  constructor(L: lua_State) {
    this.L = L;
    // A coroutine takes the hook over from the state that makes it.
    lua_sethook(L, this.count, LUA_MASKCOUNT, STEP);
    keepHooks(L, 'pcall');
    keepHooks(L, 'xpcall');
  }

  /** Whether the last {@link run} used up its instructions. */
  get exceeded(): boolean {
    return this.isExceeded;
  }

  /** Runs `body` with this many instructions for all the Lua in it; one inside another shares the outer one's. */
  run<T>(instructions: number, body: () => T): T {
    const isOutermost = this.start(instructions);
    try {
      return body();
    } finally {
      if (isOutermost) this.stop();
    }
  }

  /**
   * Opens a {@link run} without a function around its body, for the skin's functions of every frame. False inside
   * another run, which the caller must not {@link stop}.
   */
  start(instructions: number): boolean {
    if (this.isRunning) return false;
    this.isRunning = true;
    this.isExceeded = false;
    this.left = instructions;
    lua_sethook(this.L, this.count, LUA_MASKCOUNT, STEP);
    return true;
  }

  stop(): void {
    this.isRunning = false;
  }

  private readonly count = (state: lua_State): void => {
    if (!this.isExceeded) {
      // A coroutine that outlived a run over the limit still looks at every instruction.
      if (lua_gethookcount(state) !== STEP) lua_sethook(state, this.count, LUA_MASKCOUNT, STEP);
      this.left -= STEP;
      if (this.left > 0) return;
      this.isExceeded = true;
    }
    // A `pcall` around the endless part catches the error, so every instruction from here on raises it again.
    lua_sethook(state, this.count, LUA_MASKCOUNT, 1);
    lua_sethook(this.L, this.count, LUA_MASKCOUNT, 1);
    luaL_error(state, to_luastring('the script runs too long'));
  };
}

/** What Fengari keeps of a running function: bit 0 of the status says whether hooks run after an error in it. */
interface FengariState {
  allowhook: number;
  readonly ci: { callstatus: number };
}

/**
 * Lets the hooks of a coroutine go on after the global `name` caught an error there. Fengari forgets to note that they
 * were on (`lua_pcallk`), so they stay off for the rest of the coroutine.
 */
function keepHooks(L: lua_State, name: string): void {
  lua_getglobal(L, to_luastring(name));
  const protectedCall = lua_tocfunction(L, -1);
  lua_pop(L, 1);
  if (protectedCall === null) return;
  const call: LuaCFunction = (state) => {
    const { ci, allowhook } = state as unknown as FengariState;
    ci.callstatus |= allowhook;
    return protectedCall(state);
  };
  lua_pushjsfunction(L, call);
  lua_setglobal(L, to_luastring(name));
}
