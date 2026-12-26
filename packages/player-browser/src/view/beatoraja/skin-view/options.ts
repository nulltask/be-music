import type { Texture } from 'pixi.js';
import type { BeatorajaDistributionKind, BeatorajaSkin, BeatorajaSkinFontId } from '@be-music/skin-beatoraja';
import type { BeatorajaGaugeGraph, BeatorajaNoteGraph } from '@be-music/skin-beatoraja/scene';
import type { GaugeBorder } from '@be-music/player-engine/ruleset';
import type { BeMusicJudgeWindowSet } from '@be-music/player-skin-sdk';
import type { BeatorajaPomyuChara } from '../../../skin/beatoraja/pomyu-chara.ts';
import type { BeatorajaTextureCache } from '../../../skin/beatoraja/textures.ts';
import type { BeatorajaBPMGraph } from '../../../chart/beatoraja/bpm-graph.ts';
import type { TimingDistribution, TimingWindows } from './timing-layout.ts';

export interface BeatorajaPlaySkinViewOptions {
  skin: BeatorajaSkin;
  textures: BeatorajaTextureCache;
  /**
   * Lookup of an `image[].ref` / `imageset[].ref` → which of its images to show (`IntegerPropertyFactory`'s image-index
   * properties). Past the last image shows the first, below 0 hides the destination, and 0 answers an id the screen
   * does not have. Lua's `event_index` reads it too.
   */
  resolveRefValue?: (refOp: number) => number;
  /**
   * Optional callback that resolves a `text[].ref` op-code into the string to display. Returning `undefined`
   * leaves the text empty (the placeholder behavior used while the engine integration is still in progress).
   * This is also where the host should substitute placeholder strings (`'<title>'`, `'<artist>'`, …) during
   * preview if it wants to make text destinations visible without an engine running.
   */
  resolveTextContent?: (refOp: number) => string | undefined;
  /**
   * Optional callback that resolves a `value[].ref` op-code (a prop.lua `num` table key) into the
   * current numeric value to display — score / combo / BPM / etc. Returning `undefined` hides the number, as
   * beatoraja's `Integer.MIN_VALUE` does.
   */
  resolveNumberValue?: (refOp: number) => number | undefined;
  /**
   * Lookup `text[].font` slot id → registered CSS `font-family` name. Without this every label collapses
   * to the platform sans-serif, which on Japanese themes produces visibly garbled metrics — even when
   * the chart's title / artist resolve to correct UTF-8 strings, the wrong-typeface fallback re-flows
   * each glyph and looks "broken" to authors who tested on the skin's bundled TTF. Returning `undefined`
   * for an unknown id keeps the platform sans-serif fallback (matches the legacy behavior).
   */
  resolveFontFamily?: (fontId: BeatorajaSkinFontId) => string | undefined;
  /**
   * Lookup `text[].font` slot id → which Pixi text pipe to instantiate. `'bitmap'` picks
   * `BitmapText` (consumes a registered `BitmapFont` keyed by `family`); anything else picks the
   * default `Text` (CSS-font pipe). Skins that ship AngelCode `.fnt` fonts (e.g. GroundbreakinG)
   * MUST go through the bitmap pipe — `Text` can't render glyphs the browser's `FontFace` registry
   * couldn't accept. Returning `undefined` is treated as `'css'`.
   */
  resolveFontKind?: (fontId: BeatorajaSkinFontId) => 'css' | 'bitmap' | undefined;
  /**
   * Lookup `graph[].type` → fill ratio in `[0, 1]` (`FloatPropertyFactory.RateType`; the types are listed in
   * `elements/graph.ts` of `@be-music/skin-beatoraja`). The renderer scales the graph's source-rect along its `angle`
   * axis by the returned value. Returning `undefined` hides the graph.
   */
  resolveGraphValue?: (type: number) => number | undefined;
  /**
   * The focused folder's charts per clear lamp (11 counts) or per 27th of the maximum score (28 counts), the worst
   * first, which a `graph[]` with a negative `type` spreads across its box. `undefined` off a folder bar hides it.
   */
  resolveFolderDistribution?: (kind: BeatorajaDistributionKind) => readonly number[] | undefined;
  /**
   * Lookup `slider[].type` → translation ratio in `[0, 1]`, of the same types as {@link resolveGraphValue}: 1 the place
   * in the select list, 4 / 5 the lane covers, 6 the song's progress, 17-19 the volumes. The renderer translates the
   * slider sprite by `value * range` skin-pixels along its `angle` axis. Returning `undefined` hides the slider.
   */
  resolveSliderValue?: (type: number) => number | undefined;
  /**
   * Fired as the player drags a slider that sets a rate of its own, with the rate's id ({@link resolveSliderValue}) and
   * the value from 0 to 1: the place in the select list (1) and the volumes (17-19), which a skin's Lua sets the same
   * way (`main_state.set_volume_sys` and its siblings). Without it the sliders only show their values.
   */
  onSetRate?: (id: number, value: number) => void;
  /**
   * Lookup of a Lua `main_state.float_number(id)` and of a graph's or slider's numeric `value`
   * (`FloatPropertyFactory`'s FloatType). Ids it does not answer fall to the slider and graph lookups.
   */
  resolveFloatValue?: (id: number) => number | undefined;
  /** The best record a play runs against, for Lua's `clear_best`, `minbp_best`, `maxcombo_best` and `playcount`. */
  resolveBestRecord?: () =>
    | {
        /** The clear lamp's number (0 NO PLAY … 10 MAX). */
        readonly clear?: number;
        readonly missCount?: number;
        readonly maxCombo?: number;
        readonly playCount?: number;
      }
    | undefined;
  /** Whether the player holds START and SELECT now, for Lua's `start_pressed` and `select_pressed`. */
  resolveHeldButtons?: () => { readonly start: boolean; readonly select: boolean };
  /** Whether the player holds the play mode's input `index` (`LaneProperty`), for Lua's `input_pressed`. */
  resolveInputHeld?: (index: number) => boolean;
  /** The window's size, for Lua's `screen_width` and `screen_height`; the skin's canvas without it. */
  screenSize?: () => { readonly width: number; readonly height: number } | undefined;
  /**
   * Resolve the live gauge percent in `[0, 100]` for the `gauge` element. Result determines how
   * many cells of the gauge bar light up. Returning `undefined` defaults to 0 (gauge empty —
   * matches what the result scene should display before any judge has occurred).
   */
  resolveGaugePercent?: () => number | undefined;
  /**
   * Every gauge of the play's mode, when a chart option (7 TO 9, BATTLE) changed the mode from the chart's: the gauge is
   * then dealt into cells that meet their borders ({@link resolveBeatorajaGaugeParts}). Asked for once, with the first
   * gauge drawn.
   */
  resolveChangedModeGauges?: () => readonly GaugeBorder[] | undefined;
  /**
   * The chart's notes per second, for `judgegraph` type 0: a count per kind (`NOTE_DISTRIBUTION_CATEGORIES`) in each
   * bucket. `undefined` hides the graph.
   */
  resolveNoteDistribution?: () => BeatorajaNoteGraph | undefined;
  /** The chart's notes per second by judgment, for `judgegraph` types 1 and 2; `undefined` hides the graph. */
  resolveJudgeStateBuckets?: (type: number) => BeatorajaNoteGraph | undefined;
  /**
   * The chart's BPM × SCROLL for `bpmgraph` destinations, the same object for one chart; `undefined` hides the graph.
   */
  resolveBPMGraphData?: () => BeatorajaBPMGraph | undefined;
  /**
   * The gauge over the play for `gaugegraph` destinations, the same object for one play; `undefined` hides the graph.
   */
  resolveGaugeGraph?: () => BeatorajaGaugeGraph | undefined;
  /**
   * The play's latest judgments with their offset (above 0 late), the oldest first, for the `timingvisualizer[]` and
   * `hiterrorvisualizer[]` elements. Keep the array until another judgment: a new one is another judgment to the
   * meter's moving average. `undefined` hides both.
   */
  resolveTimingSamples?: () => ReadonlyArray<{ deltaMs: number }> | undefined;
  /**
   * The judge windows the play is judged by: its ruleset's key-lane windows, each judgment's early and late reach in
   * ms. The `timingvisualizer[]` paints them as bands; `undefined` (the engine has not reported them yet) paints none.
   */
  resolveTimingJudgeWindows?: () => BeMusicJudgeWindowSet | undefined;
  /**
   * The finished play's judgments by their offset and the windows it was judged by, for the `timingdistributiongraph[]`
   * element; the same `distribution` object for one play. `undefined` hides the graph.
   */
  resolveTimingDistribution?: () =>
    | { readonly distribution: TimingDistribution; readonly windows: TimingWindows | undefined }
    | undefined;
  /**
   * Where the play is, in ms since the chart's start: the playhead of the judge graphs, which shows while
   * `TIMER_PLAY` runs. Only a play has one.
   */
  resolveCurrentTimeMs?: () => number | undefined;
  /**
   * Fired when the user clicks (or taps) a skin-authored button — an `image[]` or `imageset[]` with a positive `act`
   * (beatoraja's event id: 15 play, 16 autoplay, 315 practice, 19 / 316-318 replay slots, etc.) — and when a custom
   * event runs one. The skin's own events (1000 and up) and Lua functions run in the view and are not reported.
   *
   * Hosts route the code to whatever scene-specific action it implies. Shift steps a setting back (decrement instead of
   * increment, previous instead of next), as beatoraja's right button does; an entry whose `click` says so swaps that.
   */
  onButtonAction?: (act: number, modifiers?: { shift: boolean; ctrl: boolean; alt: boolean }) => void;
  /**
   * Resolve a synthetic chart-image id (`-100` STAGEFILE / `-101` BACKBMP / `-102` BANNER) to
   * a Pixi `Texture`. Beatoraja's renderer treats these ids as virtual sources keyed to the
   * chart's `#STAGEFILE` / `#BACKBMP` / `#BANNER` bitmaps; skins reference them in
   * `destination[]` without bundling their own copy.
   *
   * Hosts that have the chart's image bytes pre-decoded (= the decide / select scenes once
   * the song is focused) return the matching texture; everything else returns `undefined` so
   * the destination stays hidden. The view itself doesn't know how to load chart bitmaps.
   */
  chartImageProvider?: (syntheticId: number) => Texture | undefined;
  /**
   * The chart's POMYU character (`#CHARFILE`), once it has loaded. The `pmchara[]` destinations draw it in place of the
   * skin's own pack; without one they keep the pack's image.
   */
  pomyuCharaProvider?: () => BeatorajaPomyuChara | undefined;
  /**
   * Skin-config-level op set (selected layout / option ops). Used to resolve INNER if-gated
   * keyframe alternatives at parse time — beatoraja's `JSONSkinLoader.setDestination` walks each
   * keyframe's array of `{if, value}` alternatives and picks the first whose codes match the
   * user's selected skin options. Without this set the resolver falls back to the catch-all
   * (empty `if`) alternative, which is correct for the default layout but wrong when the user
   * has a non-default layout option active. Pass `buildBaseOpSet(skinConfig?.option)` from the
   * gameplay host so per-layout BGA / lane / panel rects resolve to the user's chosen variant.
   */
  skinConfigOps?: ReadonlySet<number>;
}
