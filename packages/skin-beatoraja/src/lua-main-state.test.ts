import { describe, expect, it } from 'vite-plus/test';
import {
  BEATORAJA_LUA_TIMER_OFF_VALUE,
  evaluateBeatorajaLuaSkin,
  type BeatorajaLuaRuntimeContext,
  type EvaluateBeatorajaLuaSkinOptions,
} from './lua.ts';

const NUMBER_UNSET = -2147483648;

/** Runs `body` with `m` as `main_state` and returns its table. */
function run(
  body: string,
  runtimeContext: BeatorajaLuaRuntimeContext = {},
  options: Partial<EvaluateBeatorajaLuaSkinOptions> = {},
): unknown {
  const result = evaluateBeatorajaLuaSkin({
    entry: new TextEncoder().encode(`local m = require("main_state")\n${body}`),
    modules: [],
    skinConfig: {},
    runtimeContext,
    ...options,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('main_state properties', () => {
  it('negates an op with a negative id', () => {
    const context = { option: (id: number) => id === 32 };
    expect(run('return { m.option(32), m.option(-32), m.option(33), m.option(-33) }', context)).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });

  it('reads properties by name, and a numeric string as an id', () => {
    const context: BeatorajaLuaRuntimeContext = {
      option: (id) => id === 33,
      number: (id) => id * 10,
      floatNumber: (id) => id / 8,
      text: (id) => `text ${id}`,
    };
    expect(
      run(
        'return { m.option("autoplay_on"), m.option("!autoplay_on"), m.option("!unknown"), m.number("score"), m.number("71"), m.number("unknown"), m.float_number("scorerate"), m.text("fulltitle") }',
        context,
      ),
    ).toEqual([true, false, false, 710, 710, 0, 13.75, 'text 12']);
  });

  it('gives Integer.MIN_VALUE for a number without a value, and 0 for one beatoraja does not define', () => {
    const context = { number: (id: number) => (id === 74 ? 1000 : undefined) };
    expect(run('return { m.number(74), m.number(150), m.number(9999) }', context)).toEqual([1000, NUMBER_UNSET, 0]);
    expect(run('return { m.numbers(74, 150) }', context)).toEqual([1000, NUMBER_UNSET]);
  });

  it('prints whole numbers without a fraction, as LuaJ does', () => {
    const context = { number: () => 12, judge: () => 3, time: () => 5_000_000_000 };
    expect(run('return { "★" .. m.number(96), "x" .. m.judge(0), tostring(10 / 2), tostring(1.5) }', context)).toEqual([
      '★12',
      'x3',
      '5',
      '1.5',
    ]);
    // Microseconds outgrow Fengari's 32-bit integers.
    expect(run('return { m.time() * 2 }', context)).toEqual([10_000_000_000]);
  });
});

describe('main_state score functions', () => {
  it('gives nil for a rival or a record that is not there', () => {
    const names = `
      rate_rival
      exscore_rival
      clear_best
      minbp_best
      maxcombo_best
      playcount
      clearcount
    `
      .trim()
      .split(/\s+/);
    const probe = `return { ${names.map((name) => `${name} = m.${name}() == nil`).join(', ')} }`;
    expect(run(probe)).toEqual(Object.fromEntries(names.map((name) => [name, true])));
    expect(
      run('return { m.rate_rival(), m.exscore_rival(), m.maxcombo_best(), m.rate_best() }', {
        rateRival: () => 0.5,
        exscoreRival: () => 900,
        maxComboBest: () => 0,
      }),
    ).toEqual([0.5, 900, 0, 0]);
  });
});

describe('main_state timers', () => {
  it('reports whether a timer runs and for how long', () => {
    const context: BeatorajaLuaRuntimeContext = {
      timer: (id) => (id === 41 ? 1_000_000 : undefined),
      time: () => 3_500_400,
    };
    expect(
      run(
        'return { m.timer_is_on(41), m.timer_is_off(41), m.timer_elapsed(41), m.timer_elapsed_ms(41), m.timer_elapsed_seconds(41) }',
        context,
      ),
    ).toEqual([true, false, 2_500_400, 2500, 2.5004]);
    expect(
      run(
        'return { m.timer_is_on(2), m.timer_elapsed(2), m.timer_elapsed_ms(2), m.timer_elapsed_seconds(2) }',
        context,
      ),
    ).toEqual([false, -1, -1, -1]);
  });
});

describe('main_state functions with nothing behind them', () => {
  it('defines every function of beatoraja 0.9', () => {
    const names = `
      key_pressed key_just_pressed input_pressed start_pressed select_pressed
      mouse_pressed mouse_just_pressed mouse_x mouse_y screen_width screen_height
      equalizer_supported equalizer_enabled equalizer_bands equalizer_frequency equalizer_gain
      set_equalizer_enabled set_equalizer_gain reset_equalizer effect_supported effect_slots
      effect_enabled effect_type effect_target effect_param set_effect_enabled set_effect_type
      set_effect_target set_effect_param audio_preload audio_dispose open_url http_get_async
      http_poll http_cancel http_get http_get_lines file_delete file_exists file_mkdir
      file_list file_read_lines file_write file_append file_clear file_count_lines
      key_log_timer key_log_release_timer key_log_judge key_log_count key_log_rate key_log_hits
      key_log_interval key_log_total key_log_chatter_timer key_log_density key_log_density_peak
      key_log_density_after_press key_log_trend key_log_trend_sample key_log_trend_avg
      key_log_trend_max key_log_trend_max_updated key_log_trend_size key_log_renda key_log_renda_bin
      key_log_renda_rate key_log_renda_peak key_log_renda_size key_log_float key_log_int
      key_log_value_timer
    `
      .trim()
      .split(/\s+/);
    const list = names.map((name) => `"${name}"`).join(', ');
    expect(
      run(`local missing = {}
        for _, name in ipairs({ ${list} }) do
          if type(m[name]) ~= "function" then missing[#missing + 1] = name end
        end
        return missing`),
    ).toEqual([]);
  });

  it('refuses the network and the browser', () => {
    expect(
      run(`local text, reason = m.http_get("https://example.test/")
        return { text == nil, reason, m.open_url("https://example.test/"), m.http_poll(1).status }`),
    ).toEqual([true, 'HTTP disabled', false, 'failed']);
  });

  it('answers the key press log as beatoraja does without a log', () => {
    expect(
      run(
        `local density = m.key_log_density{ kind = "smooth" }
        return {
          m.key_log_timer(0, 1, 1)() == m.timer_off_value,
          m.key_log_count(0, 1, "press")(),
          m.key_log_float(density, 2, 3)(),
          m.key_log_int(function() return 4.25 end, "frac")(),
          m.key_log_value_timer(density, 1000)(),
        }`,
        { time: () => 7000 },
      ),
    ).toEqual([true, 0, 6, 25, 7000]);
  });
});

describe('main_state.file_*', () => {
  const bundle = new Map([
    ['Theme/skin.luaskin', ''],
    ['Theme/data/list.txt', 'one\r\ntwo\n'],
    ['Theme/data/sub/a.png', ''],
  ]);
  const options: Partial<EvaluateBeatorajaLuaSkinOptions> = {
    skinBaseDir: 'Theme',
    bundlePaths: () => bundle.keys(),
    dofileResolver: (path) => {
      const text = bundle.get(path);
      return text === undefined ? undefined : new TextEncoder().encode(text);
    },
  };

  it("reads the skin's own files", () => {
    expect(
      run(
        `local list, count = m.file_list("data")
        local names, matched = m.file_list(skin_config.get_path("data"), "%a+%.txt")
        return { m.file_exists("data/list.txt"), m.file_exists("data"), m.file_exists("none.txt"),
          m.file_count_lines("data/list.txt"), m.file_read_lines("data/list.txt")[2], list, count, matched }`,
        {},
        options,
      ),
    ).toEqual([true, true, false, 2, 'two', 'Theme/data/list.txt\nTheme/data/sub\n', 2, 0]);
  });

  it('keeps writes in memory, where io sees them, and never touches the bundle', () => {
    expect(
      run(
        `m.file_append("data/list.txt", "three")
        m.file_write("log.txt", "a\\nb")
        local handle = io.open(skin_config.get_path("log.txt"), "r")
        local text = handle:read("a")
        return { m.file_count_lines("data/list.txt"), text, m.file_delete("log.txt"), m.file_exists("log.txt"), m.file_delete("skin.luaskin") }`,
        {},
        options,
      ),
    ).toEqual([3, 'a\nb', true, false, false]);
    expect(bundle.get('Theme/data/list.txt')).toBe('one\r\ntwo\n');
  });

  it('reads back text cut inside a letter as it was written', () => {
    expect(
      run(
        `local cut = string.sub("あい", 1, 5)
        m.file_write("title.txt", cut)
        m.file_append("title.txt", cut .. "\\nう")
        local lines = m.file_read_lines("title.txt")
        return { lines[1] == cut .. cut, lines[2] }`,
        {},
        options,
      ),
    ).toEqual([true, 'う']);
  });
});

describe('timer_util', () => {
  it('measures a timer value, wraps a timer id, and hands out a passive timer', () => {
    let now = 0;
    const context: BeatorajaLuaRuntimeContext = {
      time: () => now,
      timer: (id) => (id === 41 ? 1000 : BEATORAJA_LUA_TIMER_OFF_VALUE),
      option: (frame) => {
        now = frame * 1000;
        return true;
      },
    };
    expect(
      run(
        `local t = require("timer_util")
        local off = m.timer_off_value
        local passive = t.new_passive_timer()
        local seen = { passive.timer() == off }
        m.option(3)
        passive.turn_on()
        m.option(5)
        passive.turn_on()
        seen[2] = passive.timer()
        passive.turn_on_reset()
        seen[3] = passive.timer()
        passive.turn_off()
        seen[4] = passive.timer() == off
        seen[5] = t.now_timer(1000)
        seen[6] = t.now_timer(off)
        seen[7] = t.timer_function(41)()
        return seen`,
        context,
      ),
    ).toEqual([true, 3000, 5000, true, 4000, 0, 1000]);
  });
});

describe('event_util', () => {
  it('observes each start of a timer, a restart included', () => {
    const starts = [undefined, 100, 100, 250, undefined, 250, 400];
    let frame = 0;
    expect(
      run(
        `local events = require("event_util")
        local fired, frame = {}, 0
        local event = events.event_observe_timer(function() return m.timer(1) end, function() fired[#fired + 1] = frame end)
        for n = 1, 7 do
          frame = n
          m.option(n)
          event()
        end
        return fired`,
        {
          option: (id) => {
            frame = id;
            return false;
          },
          timer: () => starts[frame - 1],
        },
      ),
    ).toEqual([2, 4, 7]);
  });
});

describe('skin_config', () => {
  it('lists the picked files and ops under the names beatoraja uses', () => {
    expect(
      run(
        'return { skin_config.file_path.Bomb, skin_config.enabled_options[1], skin_config.option.Mode }',
        {},
        {
          skinConfig: { option: { Mode: 911 }, file: { Bomb: 'bomb/a.png' } },
        },
      ),
    ).toEqual(['a.png', 911, 911]);
  });
});
