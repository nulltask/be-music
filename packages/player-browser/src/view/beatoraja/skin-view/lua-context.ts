import {
  BEATORAJA_LUA_NUMBER_UNSET,
  BEATORAJA_LUA_TIMER_OFF_VALUE,
  BEATORAJA_NUM,
  evaluateBeatorajaLuaNumber,
  evaluateBeatorajaLuaString,
  isBMZIndexId,
  type BeatorajaFloatPropertyRef,
  type BeatorajaIntegerPropertyRef,
  type BeatorajaLuaRuntimeContext,
  type BeatorajaStringPropertyRef,
} from '@be-music/skin-beatoraja';
import type { BeatorajaRenderContext } from '../../../skin/beatoraja/render.ts';
import type { BeatorajaPlaySkinViewOptions } from './options.ts';

/** `main_state.judge(n)`'s number ids: PERFECT, GREAT, GOOD, BAD, POOR and the empty POOR (MISS). */
const LUA_JUDGE_NUMBERS = [
  BEATORAJA_NUM.PERFECT,
  BEATORAJA_NUM.GREAT,
  BEATORAJA_NUM.GOOD,
  BEATORAJA_NUM.BAD,
  BEATORAJA_NUM.POOR,
  BEATORAJA_NUM.MISS,
] as const;

/** Java's `Integer.MAX_VALUE`, which hides a number as {@link BEATORAJA_LUA_NUMBER_UNSET} does. */
const INTEGER_MAX = 2_147_483_647;

/** What the Lua side reads of the view's options: its resolvers, and the skin's canvas for want of a window size. */
export type BeatorajaSkinLuaContextOptions = Partial<BeatorajaPlaySkinViewOptions>;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The Lua side of a {@link BeatorajaPlaySkinView}: the `main_state` runtime context that a skin's Lua functions read
 * each frame, and the integer / string / float properties that are either a ref id or a Lua function.
 */
export class BeatorajaSkinLuaContext {
  private readonly resolveRefValue: (ref: number) => number;
  private readonly customTimerStarts = new Map<number, number | undefined>();
  private readonly resolveTextContent: (refOp: number) => string | undefined;
  private readonly resolveNumberValue: (refOp: number) => number | undefined;
  private readonly resolveGraphValue: (type: number) => number | undefined;
  private readonly resolveSliderValue: (type: number) => number | undefined;
  private readonly resolveFloatId: (id: number) => number | undefined;
  private readonly resolveGaugePercent: () => number | undefined;
  private readonly options: BeatorajaSkinLuaContextOptions;
  private readonly execEvent: (id: number, args: readonly number[]) => void;

  /** `execEvent` runs one of the skin's custom events, if it has it, for `main_state.event_exec`. */
  constructor(
    options: BeatorajaSkinLuaContextOptions,
    execEvent: (id: number, args: readonly number[]) => void = () => {},
  ) {
    this.options = options;
    this.execEvent = execEvent;
    this.resolveRefValue = options.resolveRefValue ?? (() => 0);
    this.resolveTextContent = options.resolveTextContent ?? (() => undefined);
    this.resolveNumberValue = options.resolveNumberValue ?? (() => undefined);
    this.resolveGraphValue = options.resolveGraphValue ?? (() => undefined);
    this.resolveSliderValue = options.resolveSliderValue ?? (() => undefined);
    this.resolveFloatId = options.resolveFloatValue ?? (() => undefined);
    this.resolveGaugePercent = options.resolveGaugePercent ?? (() => undefined);
  }

  /** A float property's value by id (`FloatPropertyFactory.getFloatProperty`): its own ids, then a graph's or slider's. */
  readonly resolveFloat = (id: number): number | undefined =>
    this.resolveFloatId(id) ?? this.resolveGraphValue(id) ?? this.resolveSliderValue(id);

  /**
   * The Lua runtime context for this frame. Built once and kept: its functions read the frame through
   * {@link luaFrame}, set here each frame, instead of a fresh set of closures being made every frame. The Lua bridge
   * only reads the context while it evaluates a call (`update` does that synchronously), never later.
   */
  buildLuaRuntimeContext(context: BeatorajaRenderContext): BeatorajaLuaRuntimeContext {
    this.luaFrame = context;
    const lua = (this.luaRuntimeContext ??= this.createLuaRuntimeContext());
    // Forward host audio hooks so BooleanProperty / customEvent callbacks evaluated at draw
    // time can fire SE. The hooks are the audio service's skin sounds, owned by the scene,
    // which the beatoraja view hands in (`skinSounds`); the skin-view never owns audio state.
    lua.audioPlay = context.audioPlay;
    lua.audioLoop = context.audioLoop;
    lua.audioStop = context.audioStop;
    return lua;
  }

  private luaFrame: BeatorajaRenderContext | undefined;
  private luaRuntimeContext: Mutable<BeatorajaLuaRuntimeContext> | undefined;

  private createLuaRuntimeContext(): Mutable<BeatorajaLuaRuntimeContext> {
    const frame = (): BeatorajaRenderContext => this.luaFrame!;
    return {
      option: (id) => frame().activeOps.has(id),
      number: (id) => this.resolveNumberValue(id),
      floatNumber: this.resolveFloat,
      text: (id) => this.resolveTextContent(id),
      offset: (id) => frame().resolveOffset?.(id),
      timer: (id) => {
        const start = id === 0 ? 0 : this.getTimerStart(id);
        return start === undefined ? BEATORAJA_LUA_TIMER_OFF_VALUE : start * 1000;
      },
      time: () => frame().nowMs * 1000,
      // Lua sees beatoraja's `Integer.MIN_VALUE` where an image set is hidden, and 0 for one of bmz-player's.
      eventIndex: (id) => {
        const index = this.resolveRefValue(id);
        if (index >= 0) return index;
        return isBMZIndexId(id) ? 0 : BEATORAJA_LUA_NUMBER_UNSET;
      },
      eventExec: (id, args) => {
        this.execEvent(id, args);
        return true;
      },
      setTimer: (id, value) => {
        // Only skin animation timers are writable; engine and scene-stage timers remain protected.
        if (
          !Number.isInteger(id) ||
          id < 10000 ||
          id > 19999 ||
          !Number.isFinite(value) ||
          value < BEATORAJA_LUA_TIMER_OFF_VALUE ||
          value > -BEATORAJA_LUA_TIMER_OFF_VALUE
        )
          return false;
        this.customTimerStarts.set(id, value === BEATORAJA_LUA_TIMER_OFF_VALUE ? undefined : Math.trunc(value) / 1000);
        return true;
      },
      // The score so far, its record's share by now and the target's over the whole chart, as rates 0..1.
      rate: () => this.resolveGraphValue(111),
      exscore: () => this.resolveNumberValue(BEATORAJA_NUM.BEST_SCORE),
      rateBest: () => this.resolveGraphValue(112),
      exscoreBest: () => this.resolveNumberValue(BEATORAJA_NUM.HIGHSCORE),
      rateRival: () =>
        this.resolveNumberValue(BEATORAJA_NUM.TARGET_SCORE) === undefined ? undefined : this.resolveGraphValue(115),
      exscoreRival: () => this.resolveNumberValue(BEATORAJA_NUM.TARGET_SCORE),
      clearBest: () => this.options.resolveBestRecord?.()?.clear,
      minBPBest: () => this.options.resolveBestRecord?.()?.missCount,
      maxComboBest: () => this.options.resolveBestRecord?.()?.maxCombo,
      playCount: () => this.options.resolveBestRecord?.()?.playCount,
      volumeSys: () => this.resolveSliderValue(17),
      volumeKey: () => this.resolveSliderValue(18),
      volumeBg: () => this.resolveSliderValue(19),
      setVolumeSys: (value) => this.setRate(17, value),
      setVolumeKey: (value) => this.setRate(18, value),
      setVolumeBg: (value) => this.setRate(19, value),
      input: () => frame().input,
      inputPressed: (index) => this.options.resolveInputHeld?.(index) === true,
      startPressed: () => this.options.resolveHeldButtons?.().start === true,
      selectPressed: () => this.options.resolveHeldButtons?.().select === true,
      screenSize: () => this.options.screenSize?.() ?? this.canvasSize,
      judge: (judge) => {
        const ref = LUA_JUDGE_NUMBERS[judge];
        return ref === undefined ? undefined : this.resolveNumberValue(ref);
      },
      // The gauge's own value, which passes 100 on a gauge with a higher maximum.
      gauge: () => frame().resolveGaugeState?.()?.value ?? this.resolveGaugePercent(),
      // `main_state.gauge_type()` — beatoraja's `BEATORAJA_GAUGE_MODE.*` int constant.
      // Sourced from the play bridge's `resolveGaugeState`. Returns `undefined` when no
      // frame has landed yet; the Lua bridge defaults to 0 in that case.
      gaugeType: () => frame().resolveGaugeState?.()?.mode,
    };
  }

  /** Asks the host to set a rate, as a drag on its slider does. */
  private setRate(id: number, value: number): boolean {
    this.options.onSetRate?.(id, value);
    return this.options.onSetRate !== undefined;
  }

  /** The same timer overlay is read by Lua and numeric destination timers, including same-frame writes. */
  readonly getTimerStart = (id: number): number | undefined =>
    this.customTimerStarts.has(id) ? this.customTimerStarts.get(id) : this.luaFrame?.getTimerStart(id);

  /**
   * An integer property's value: a number by its id, or what the Lua function returns. `undefined` hides it: an id the
   * screen has no number for, or beatoraja's `Integer.MIN_VALUE` / `MAX_VALUE`. A function that fails reads 0, as
   * there.
   */
  resolveIntegerProperty(
    property: BeatorajaIntegerPropertyRef,
    luaContext: BeatorajaLuaRuntimeContext,
  ): number | undefined {
    if (typeof property === 'number') return this.resolveNumberValue(property);
    // `| 0` is Java's cast to an `int`: it drops the fraction and reads NaN as 0.
    const value = (evaluateBeatorajaLuaNumber(property, luaContext) ?? 0) | 0;
    return value === BEATORAJA_LUA_NUMBER_UNSET || value === INTEGER_MAX ? undefined : value;
  }

  resolveStringProperty(property: BeatorajaStringPropertyRef, luaContext: BeatorajaLuaRuntimeContext): string {
    if (typeof property === 'number') return this.resolveTextContent(property) ?? '';
    return evaluateBeatorajaLuaString(property, luaContext) ?? '';
  }

  /**
   * A float property's value: one by its id ({@link resolveFloat}), or what the Lua function returns (0 when it fails).
   * That may be NaN, a rate without anything to count (`0 / 0`), which a number and a graph leave out.
   */
  resolveFloatProperty(
    property: BeatorajaFloatPropertyRef,
    luaContext: BeatorajaLuaRuntimeContext,
  ): number | undefined {
    if (typeof property === 'number') return this.resolveFloat(property);
    return evaluateBeatorajaLuaNumber(property, luaContext) ?? 0;
  }

  /** Calls the Lua function behind `property`, if it is one, for what it does rather than for its value. */
  runFunction(
    property: BeatorajaIntegerPropertyRef | BeatorajaStringPropertyRef | BeatorajaFloatPropertyRef | undefined,
    luaContext: BeatorajaLuaRuntimeContext,
  ): void {
    if (property !== undefined && typeof property !== 'number') property.evaluate(luaContext);
  }

  /** The skin's own canvas, for a host that gives no window size. */
  private get canvasSize(): { width: number; height: number } {
    const { w, h } = this.options.skin ?? {};
    return { width: w ?? 1280, height: h ?? 720 };
  }
}
