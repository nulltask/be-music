// The parts of beatoraja's Lua API that are easiest to state in Lua: the `timer_util` and `event_util` modules
// (`TimerUtility.java`, `EventUtility.java`), and the `main_state` functions that only combine others.
//
// beatoraja builds these in Java, so skins `require` them without shipping a fallback.

/**
 * `timer_util`. A timer's value is its start in microseconds, or `main_state.timer_off_value`; a timer function
 * returns one and is what a destination's `timer` takes.
 */
export const TIMER_UTIL_LUA_SOURCE = `
local main_state = require("main_state")
local off = main_state.timer_off_value
local M = {}

-- The time since a timer started. The argument is the timer's value, not its id.
function M.now_timer(value)
  if value == off then return 0 end
  return main_state.time() - value
end

function M.is_timer_on(value) return value ~= off end
function M.is_timer_off(value) return value == off end

-- The timer function that reads a timer by id.
function M.timer_function(id)
  return function() return main_state.timer(id) end
end

-- On from the moment condition() turns true until it turns false.
function M.timer_observe_boolean(condition)
  local start = off
  return function()
    if not condition() then
      start = off
    elseif start == off then
      start = main_state.time()
    end
    return start
  end
end

-- A timer that only moves when its functions are called.
function M.new_passive_timer()
  local start = off
  return {
    timer = function() return start end,
    turn_on = function()
      if start == off then start = main_state.time() end
      return true
    end,
    turn_on_reset = function()
      start = main_state.time()
      return true
    end,
    turn_off = function()
      start = off
      return true
    end,
  }
end

return M
`;

/**
 * `event_util`. Every function returns an event function without arguments, meant as the `action` of a custom event
 * that runs each frame.
 */
export const EVENT_UTIL_LUA_SOURCE = `
local main_state = require("main_state")
local off = main_state.timer_off_value
local M = {}

function M.event_observe_turn_true(condition, action)
  local was = false
  return function()
    local now = condition() and true or false
    if now ~= was then
      was = now
      if now then action() end
    end
    return true
  end
end

-- Runs action() each time the timer starts, a restart included.
function M.event_observe_timer(timer, action)
  local last = off
  return function()
    local value = timer()
    if value ~= last and value ~= off then
      last = value
      action()
    end
    return true
  end
end

function M.event_observe_timer_on(timer, action)
  return M.event_observe_turn_true(function() return timer() ~= off end, action)
end

function M.event_observe_timer_off(timer, action)
  return M.event_observe_turn_true(function() return timer() == off end, action)
end

-- Runs action() at most once per min_interval milliseconds.
function M.event_min_interval(min_interval, action)
  local last = nil
  return function()
    local now = main_state.time()
    if last == nil or (now - last) / 1000 >= min_interval then
      last = now
      action()
    end
    return true
  end
end

return M
`;

/**
 * Makes `tostring` print a whole float without a fraction, as LuaJ does (`tostring(10 / 2)` is "5"). Fengari follows
 * Lua 5.3 and prints "5.0". Concatenation cannot be reached from Lua and keeps Lua 5.3's form.
 */
export const NUMBER_FORMAT_LUA_SOURCE = `
local raw, kind, format, floor = tostring, math.type, string.format, math.floor
function tostring(value)
  if kind(value) == "float" and value == floor(value) and value > -1e15 and value < 1e15 then
    return format("%.0f", value)
  end
  return raw(value)
end
`;

/**
 * The `main_state` functions built from others, run with the `main_state` table as its argument.
 *
 * The `key_log_*` family reads beatoraja's key press log. Be-Music keeps none, so these answer as beatoraja does
 * where there is no log (outside play): timers are off, counts and densities are 0.
 */
export const MAIN_STATE_LUA_SOURCE = `
local M = ...
local off = M.timer_off_value

function M.timer_is_on(id) return M.timer(id) ~= off end
function M.timer_is_off(id) return M.timer(id) == off end
function M.timer_elapsed(id)
  local start = M.timer(id)
  return start == off and -1 or M.time() - start
end
function M.timer_elapsed_ms(id)
  local start = M.timer(id)
  return start == off and -1 or (M.time() - start) // 1000
end
function M.timer_elapsed_seconds(id)
  local start = M.timer(id)
  return start == off and -1 or (M.time() - start) / 1000000
end
function M.numbers(...)
  local values = { ... }
  for i = 1, select("#", ...) do values[i] = M.number(values[i]) end
  return table.unpack(values, 1, select("#", ...))
end

local function off_timer() return function() return off end end
local function zero() return 0 end
local function zero_source() return zero end
local function object() return {} end
local function zero_size() return 0 end
local function value_of(source) return type(source) == "function" and source() or 0 end

M.key_log_slots = 16
M.key_log_timer = off_timer
M.key_log_release_timer = off_timer
M.key_log_chatter_timer = off_timer
M.key_log_judge = zero_source
M.key_log_count = zero_source
M.key_log_rate = zero_source
M.key_log_hits = zero_source
M.key_log_interval = zero_source
M.key_log_total = zero_source
M.key_log_density = object
M.key_log_density_peak = zero_source
function M.key_log_density_after_press(density, back, default)
  local value = default or 0
  return function() return value end
end
M.key_log_trend = object
M.key_log_trend_sample = zero_source
M.key_log_trend_avg = zero_source
M.key_log_trend_max = zero_source
function M.key_log_trend_max_updated() return function() return false end end
M.key_log_trend_size = zero_size
M.key_log_renda = object
M.key_log_renda_bin = zero_source
M.key_log_renda_rate = zero_source
function M.key_log_renda_peak() return function() return 1 end end
M.key_log_renda_size = zero_size
function M.key_log_float(source, scale, bias, minimum)
  return function()
    local value = (value_of(source) + (bias or 0)) * (scale or 1)
    return minimum ~= nil and value < minimum and minimum or value
  end
end
function M.key_log_int(source, part, digits)
  return function()
    local value = value_of(source)
    local whole = math.floor(value)
    if part == "frac" then return math.floor((value - whole) * 10 ^ (digits or 2)) end
    return whole
  end
end
function M.key_log_value_timer(source, ms_per_unit, bias)
  return function() return M.time() - (value_of(source) + (bias or 0)) * ms_per_unit * 1000 end
end
`;
