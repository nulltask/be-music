import { describe, expect, it } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin, type BeatorajaLuaInput, type BeatorajaLuaRuntimeContext } from './lua.ts';

const INPUT: BeatorajaLuaInput = {
  keys: new Set([19, 29]),
  pressedKeys: new Set([29]),
  buttons: new Set([0, 2]),
  pressedButtons: new Set([2]),
  mouseX: 320.5,
  mouseY: 100,
  screenX: 641,
  screenY: 880,
  deltaX: -3,
  deltaY: 4,
};

/** The values of a list of Lua expressions, `m` being `main_state`. */
function read(expressions: string, runtimeContext: BeatorajaLuaRuntimeContext | undefined): unknown {
  const result = evaluateBeatorajaLuaSkin({
    entry: new TextEncoder().encode(`local m = require("main_state")
      local Gdx = luajava.bindClass("com.badlogic.gdx.Gdx")
      local Input = luajava.bindClass("com.badlogic.gdx.Input")
      return { ${expressions} }`),
    modules: [],
    skinConfig: {},
    runtimeContext,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const context: BeatorajaLuaRuntimeContext = {
  input: () => INPUT,
  inputPressed: (index) => index === 7,
  screenSize: () => ({ width: 1920, height: 1080 }),
};

describe('the input functions of main_state', () => {
  it('reads keys by code and by name', () => {
    expect(
      read(
        'm.key_pressed(19), m.key_pressed("19"), m.key_pressed("Up"), m.key_pressed("a"), m.key_pressed(20)',
        context,
      ),
    ).toEqual([true, true, true, true, false]);
    expect(read('m.key_just_pressed("A"), m.key_just_pressed("Up")', context)).toEqual([true, false]);
    expect(read('m.key_pressed(-1), m.key_pressed(19.5), m.key_pressed("nothing"), m.key_pressed()', context)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('reads the buttons and the place of the pointer', () => {
    expect(
      read('m.mouse_pressed(0), m.mouse_pressed(1), m.mouse_pressed(5), m.mouse_x(), m.mouse_y()', context),
    ).toEqual([true, false, false, 320.5, 100]);
    expect(read('m.mouse_just_pressed(0), m.mouse_just_pressed(2)', context)).toEqual([false, true]);
  });

  it('reads the inputs of the play mode', () => {
    expect(read('m.input_pressed(7), m.input_pressed(0), m.input_pressed("x"), m.input_pressed(256)', context)).toEqual(
      [true, false, false, false],
    );
  });

  it('reads untouched without a host', () => {
    expect(
      read('m.key_pressed(19), m.mouse_pressed(0), m.input_pressed(0), m.mouse_x(), m.mouse_y()', undefined),
    ).toEqual([false, false, false, 0, 0]);
  });
});

describe('the classes of libGDX', () => {
  it('reads the same input through Gdx.input', () => {
    expect(
      read(
        `Gdx.input:isKeyPressed(Input.Keys.UP), Gdx.input.isKeyPressed(20), Gdx.input:isKeyPressed(-1),
         Gdx.input:isKeyJustPressed(Input.Keys.A), Gdx.input:isButtonPressed(Input.Buttons.MIDDLE)`,
        context,
      ),
    ).toEqual([true, false, true, true, true]);
    expect(read('Gdx.input:getX(), Gdx.input:getY(), Gdx.input:getDeltaX(), Gdx.input:getDeltaY()', context)).toEqual([
      641, 880, -3, 4,
    ]);
    expect(read('Gdx.graphics:getWidth(), Gdx.graphics:getHeight()', context)).toEqual([1920, 1080]);
  });

  it('has no controller to offer', () => {
    expect(
      read(
        `(function() local list = luajava.bindClass("com.badlogic.gdx.controllers.Controllers"):getControllers()
          return list.size + (list:first() == nil and 10 or 0) end)()`,
        context,
      ),
    ).toEqual([10]);
  });
});
