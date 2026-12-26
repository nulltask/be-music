// `customEvents[]` and `customTimers[]`: what a skin runs by itself each frame.
//
// beatoraja's `CustomEvent` runs its action on every frame whose condition holds, at most once per `minInterval`
// milliseconds (`CustomEvent.java`). It does not look for the condition turning true; a skin that wants the edge uses
// `event_util.event_observe_turn_true`. An event is also run by id, from `main_state.event_exec` or an image's `act`,
// whatever its condition says. `CustomTimer` either computes its start each frame or, without a function, only holds
// what `main_state.set_timer` gave it. Both run in id order, timers first, and a repeated id replaces the earlier one.

import {
  evaluateBeatorajaLuaBoolean,
  BEATORAJA_LUA_TIMER_OFF_VALUE,
  evaluateBeatorajaLuaNumber,
  isBeatorajaLuaFunctionValue,
  type BeatorajaLuaFunctionValue,
  type BeatorajaLuaRuntimeContext,
} from '../lua.ts';

/** Normalized custom-event entry. When it last ran is the host's to keep ({@link BeatorajaCustomEventState}). */
export interface BeatorajaCustomEvent {
  id: number;
  /** An op id or a Lua function. Without one the event only runs by id. */
  condition?: number | BeatorajaLuaFunctionValue;
  /** A Lua function, or the id of another event (a button, or a custom event). */
  action?: number | BeatorajaLuaFunctionValue;
  /** Milliseconds between two runs that the condition starts; 0 runs every frame. */
  minInterval: number;
}

/** Normalized custom-timer entry. */
export interface BeatorajaCustomTimer {
  id: number;
  /**
   * What the timer reads each frame: a Lua function returning microseconds (or `timer_off_value`), or another timer's
   * id. Without one the timer is passive.
   */
  timer?: number | BeatorajaLuaFunctionValue;
}

/** Runs an event id that is not one of the skin's own: a built-in button. */
export type BeatorajaRunEvent = (id: number, args: ReadonlyArray<number>) => void;

/** Converts a raw `customEvents[]` array into entries in id order, dropping the ones that could never do anything. */
export function normalizeBeatorajaCustomEvents(input: unknown): BeatorajaCustomEvent[] {
  return entriesById(input, (obj, id): BeatorajaCustomEvent | undefined => {
    const condition = propertyField(obj.condition);
    const action = propertyField(obj.action);
    if (condition === undefined && action === undefined) return undefined;
    const minInterval = typeof obj.minInterval === 'number' && Number.isFinite(obj.minInterval) ? obj.minInterval : 0;
    return {
      id,
      ...(condition !== undefined ? { condition } : {}),
      ...(action !== undefined ? { action } : {}),
      minInterval,
    };
  });
}

/** Converts a raw `customTimers[]` array into entries in id order. A passive timer keeps its place. */
export function normalizeBeatorajaCustomTimers(input: unknown): BeatorajaCustomTimer[] {
  return entriesById(input, (obj, id) => {
    const timer = propertyField(obj.timer);
    return { id, ...(timer !== undefined ? { timer } : {}) };
  });
}

function entriesById<T>(
  input: unknown,
  normalize: (obj: Readonly<Record<string, unknown>>, id: number) => T | undefined,
): T[] {
  if (!Array.isArray(input)) return [];
  const byId = new Map<number, T>();
  for (const entry of input) {
    if (entry === null || typeof entry !== 'object') continue;
    const obj = entry as Readonly<Record<string, unknown>>;
    const id = typeof obj.id === 'number' && Number.isFinite(obj.id) ? Math.trunc(obj.id) : 0;
    const normalized = normalize(obj, id);
    if (normalized !== undefined) byId.set(id, normalized);
  }
  return [...byId].sort(([a], [b]) => a - b).map(([, value]) => value);
}

function propertyField(value: unknown): number | BeatorajaLuaFunctionValue | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return isBeatorajaLuaFunctionValue(value) ? value : undefined;
}

/** When an event last ran. The host keeps one array per scene, indexed like the events. */
export interface BeatorajaCustomEventState {
  /** The scene time of the last run, or `undefined` before the first. */
  lastRunMs: number | undefined;
}

/**
 * Runs the events whose condition holds and whose `minInterval` has passed, and returns how many ran. `nowMs` is the
 * scene's clock; `state` is updated in place and grows to the events' length.
 */
export function evaluateBeatorajaCustomEvents(
  events: ReadonlyArray<BeatorajaCustomEvent>,
  state: BeatorajaCustomEventState[],
  context: BeatorajaLuaRuntimeContext | undefined,
  nowMs: number,
  runEvent?: BeatorajaRunEvent,
): number {
  let count = 0;
  for (const [index, event] of events.entries()) {
    const { condition } = event;
    if (condition === undefined) continue;
    const holds =
      typeof condition === 'number'
        ? opHolds(context, condition)
        : evaluateBeatorajaLuaBoolean(condition, context) === true;
    if (!holds) continue;
    const last = state[index]?.lastRunMs;
    if (last !== undefined && nowMs - last < event.minInterval) continue;
    runAction(event, state, index, [], context, nowMs, runEvent);
    count += 1;
  }
  return count;
}

/**
 * Runs the event with this id at once, whatever its condition and interval, and returns whether there is one. The
 * arguments reach its action.
 */
export function runBeatorajaCustomEvent(
  events: ReadonlyArray<BeatorajaCustomEvent>,
  state: BeatorajaCustomEventState[],
  id: number,
  args: ReadonlyArray<number>,
  context: BeatorajaLuaRuntimeContext | undefined,
  nowMs: number,
  runEvent?: BeatorajaRunEvent,
): boolean {
  const index = events.findIndex((event) => event.id === id);
  if (index === -1) return false;
  runAction(events[index]!, state, index, args, context, nowMs, runEvent);
  return true;
}

function runAction(
  event: BeatorajaCustomEvent,
  state: BeatorajaCustomEventState[],
  index: number,
  args: ReadonlyArray<number>,
  context: BeatorajaLuaRuntimeContext | undefined,
  nowMs: number,
  runEvent: BeatorajaRunEvent | undefined,
): void {
  // Marked before the action, so an event that runs itself by id is not started again by its condition this frame.
  state[index] = { lastRunMs: nowMs };
  if (typeof event.action === 'number') runEvent?.(event.action, args);
  else event.action?.evaluate(context, args);
}

function opHolds(context: BeatorajaLuaRuntimeContext | undefined, op: number): boolean {
  if (context?.option === undefined) return false;
  return op < 0 ? !context.option(-op) : context.option(op);
}

/**
 * Reads each computed timer and calls `setTimer(id, value)` when its value moved. `state` keeps the previous values,
 * indexed like the timers.
 */
export function evaluateBeatorajaCustomTimers(
  timers: ReadonlyArray<BeatorajaCustomTimer>,
  state: number[],
  context: BeatorajaLuaRuntimeContext | undefined,
  setTimer: (id: number, value: number) => void,
): void {
  for (const [index, { id, timer }] of timers.entries()) {
    if (timer === undefined) continue;
    // A function that fails turns its timer off (`SkinLuaAccessor.loadTimerProperty`).
    const value =
      typeof timer === 'number'
        ? context?.timer?.(timer)
        : (evaluateBeatorajaLuaNumber(timer, context) ?? BEATORAJA_LUA_TIMER_OFF_VALUE);
    if (value === undefined || state[index] === value) continue;
    state[index] = value;
    setTimer(id, value);
  }
}
