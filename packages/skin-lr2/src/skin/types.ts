import type { LR2SkinFileEntry } from '../file-lookup.ts';
import type { LR2SkinConfig } from './config.ts';
import type { LR2DialectElements, LR2NumberRange } from './dialect-types.ts';

export type * from './dialect-types.ts';

export interface LR2ImageRect {
  imagePath: string;
  x: number;
  y: number;
  w: number;
  h: number;
  divx: number;
  divy: number;
  /** Animation cycle length (ms). 0 = static. */
  cycle: number;
  /**
   * Source-side timer reference. The cycle counter is anchored at the moment this timer started so animations are
   * deterministic per skin convention. 0 = scene start.
   */
  timer: number;
}

export interface LR2DestinationRect {
  /**
   * Keyframe time in milliseconds since the source `timer` started counting. The renderer interpolates between
   * consecutive keyframes by `time`.
   */
  time: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * How the segment **from** this keyframe to the next moves: 0 evenly, 1 speeding up, 2 slowing down, 3 not at all
   * until the next keyframe.
   */
  acc: number;
  /** 0..1 normalized from LR2's 0..255 alpha. */
  alpha: number;
  /** 0..255 color tint. 255 means no tint (LR2 only allows reducing channels). */
  r: number;
  g: number;
  b: number;
  /**
   * Blend mode: 0 = none (the alpha is ignored), 1 = alpha, 2 = add, 3 = subtract, 4 = multiply, 5 = subtract the
   * destination, 9 = inverted destination, 10 = inverted source, 11 = multiply by alpha.
   */
  blend: number;
  /** How the image is sampled when it is scaled: 0 by the nearest pixel, 1 (and any other value) bilinearly. */
  filter: number;
  /** Rotation in degrees (LR2 spec, 360 = full revolution). */
  angle: number;
  /** Numpad-layout rotation pivot (1..9 = corners and edges, anything else = center). */
  center: number;
  /** Time the element loops back to after its last keyframe; negative hides it there. */
  loop: number;
  /** Time-base timer index (see timer.txt). */
  timer: number;
  /** Display conditions (op1/op2/op3). Negative values mean negation; 0 entries are dropped. */
  ops: number[];
  /**
   * Optional fourth column past the standard op slots. The LR2 default 7-keys skin uses `op4=1` on the scratch
   * turntable's `#DST_IMAGE` to mean "spin this sprite at the scratch rate". Most other elements leave it 0.
   */
  op4: number;
  /**
   * The ids of the offsets the element follows, on a skin of beatoraja's dialect: the LIFT, the covers and what the
   * player set (`LR2Skin.customOffsets`). Absent when it follows none.
   */
  offsets?: readonly number[];
}

export interface LR2ImageElement {
  source: LR2ImageRect;
  /**
   * Final keyframe of the destination animation. Convenient for static elements; for animation, prefer `keyframes`
   * which exposes the full sequence including intermediate `time` markers.
   */
  destination: LR2DestinationRect;
  /**
   * Full set of `#DST_*` keyframes in time-order. Use these together with `LR2DestinationRect.loop` and `time` to
   * animate the rectangle / color / alpha across a play session.
   */
  keyframes: LR2DestinationRect[];
  /**
   * Where the element's first `#DST_*` row stands among all of the skin's. LR2 sorts everything it draws in a frame by
   * that line, whatever kind of element it is, so a renderer that follows this order draws the elements over each other
   * the way LR2 does.
   */
  declarationOrder: number;
}

/** `#SRC_NOWJUDGE_*` + `#DST_NOWJUDGE_*`: the plate of one judgment. */
export interface LR2JudgeElement extends LR2ImageElement {
  /**
   * `noshift` (column 11). When it is false, the plate moves left by half the combo's width while a combo is shown, so
   * that the plate and the digits stay centered together.
   */
  noShift: boolean;
}

export interface LR2CustomOption {
  name: string;
  defaultOp: number;
  numChoices: number;
  /** The choices' labels: choice `n` is op `defaultOp + n`. */
  labels: string[];
  /** The op of the choice the skin was read with. */
  op: number;
}

export interface LR2CustomFile {
  name: string;
  path: string;
  /** What the pattern's `*` can stand for, in name order. Empty for a `#CUSTOMFOLDER`, which LR2 offers no choice of. */
  choices: string[];
  /** What the `*` stands for as the skin was read. */
  value: string;
  /** `RANDOM` is picked, by the player or as the skin's default: another file each time a screen starts. */
  random: boolean;
}

/** One `#CUSTOMOFFSET` of a skin of beatoraja's dialect, and the values the skin lets the player set. */
export interface LR2CustomOffset {
  id: number;
  name: string;
  axes: readonly ('x' | 'y' | 'w' | 'h' | 'r' | 'a')[];
}

export type LR2NumberAlignment = 'right' | 'left' | 'center';

export interface LR2NumberSourceRect extends LR2ImageRect {
  num: number;
  alignment: LR2NumberAlignment;
  padding: number;
  /** Set on a skin of beatoraja's dialect, whose numbers follow beatoraja's layout. */
  beatorajaDigits?: LR2BeatorajaDigits;
}

/** How beatoraja lays out a number of its LR2 CSV dialect (`SkinNumber`). */
export interface LR2BeatorajaDigits {
  /** The cells of one set. A sheet with more cells plays through its sets. */
  setSize: number;
  /** The set holds a sign (cell 11), and the same twelve cells again for negative numbers. */
  signed: boolean;
  /** The places the number fills, with the sign's. */
  places: number;
  /** What a place without a digit shows: nothing (0), a zero (1) or the blank cell (2). */
  zeroPadding: number;
  /** The pixels added between two places. */
  space: number;
}

export interface LR2NumberElement {
  source: LR2NumberSourceRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

export interface LR2GrooveGaugeElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** 0 = 1P side, 1 = 2P side. */
  index: number;
  /** Per-cell horizontal advance (pixels) for the next gauge unit. */
  addX: number;
  /** Per-cell vertical advance (pixels). */
  addY: number;
  /** Set on a skin of beatoraja's dialect, whose gauge follows beatoraja's cells, parts and animation. */
  beatoraja?: LR2BeatorajaGauge;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/** The columns beatoraja adds to `#SRC_GROOVEGAUGE`, and how the sheet of its `_EX` form is cut (`SkinGauge`). */
export interface LR2BeatorajaGauge {
  /** The cells of one frame. A sheet with more cells plays through its frames. */
  frameCells: number;
  /** The cell of a frame each of beatoraja's 36 gauge nodes shows: six per gauge kind. */
  nodes: readonly number[];
  /** How many parts the gauge is drawn in. */
  parts: number;
  /** The animation: 0 random, 1 increase, 2 decrease, 3 flickering. */
  type: number;
  /** How many parts the animation covers. */
  range: number;
  /** The time between two steps of the animation, in ms. */
  cycleMs: number;
  /** When a result screen's gauge starts filling up from its minimum, and when it reaches the final value, in ms. */
  riseStartMs: number;
  riseEndMs: number;
}

/** `maxPerfect` is the PERFECT of a full gauge, which beatoraja's dialect declares at index 6. */
export type LR2NowComboKind = 'good' | 'great' | 'perfect' | 'maxPerfect';

/** One of the places a skin shows judgments in. LR2 has one per player; beatoraja's 9-key skins split one player's. */
export type LR2JudgeRegion = '1P' | '2P' | '3P';

export interface LR2NowComboElement {
  source: LR2ImageRect & {
    alignment: LR2NumberAlignment;
    padding: number;
    /** See {@link LR2NumberSourceRect.beatorajaDigits}. */
    beatorajaDigits?: LR2BeatorajaDigits;
  };
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** Which judgment shows this combo. */
  kind: LR2NowComboKind;
  /**
   * Player side this combo definition belongs to. `#SRC_NOWCOMBO_1P` → `'1P'`, `#SRC_NOWCOMBO_2P` → `'2P'`. DP charts
   * need the 2P entry to render at the correct screen-x; SP charts only have 1P, so the renderer falls back to 1P on
   * the 2P side when no 2P element was authored.
   */
  side: LR2JudgeRegion;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_JUDGELINE` + `#DST_JUDGELINE` element. LR2 draws a horizontal bar at the judgement line per side (index 0=1P,
 * 1=2P). The skin texture frame itself decides the color/thickness; we just need to honor the destination rectangle
 * so it lands at the correct y-coordinate above the keys.
 */
export interface LR2JudgeLineElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** Side: 0 = 1P, 1 = 2P. */
  index: number;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_LINE` + `#DST_LINE` element — LR2's measure-line graphic that scrolls with the chart. The skin specifies the
 * per-side x/y/w/h at the judgement line; the renderer replicates this texture at every measure boundary, offset upward
 * by the same scroll amount as falling notes.
 */
export interface LR2MeasureLineElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** Side: 0 = 1P, 1 = 2P. */
  index: number;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_BGA` + `#DST_BGA` — defines the rectangle where the chart's BGA (background animation) is composited. The SRC
 * is mostly a placeholder in the LR2 spec; columns 11/12/13 carry the **nobase / nolayer / nopoor** flags (set to 1 to
 * suppress that layer for this DST entry). Multiple `#DST_BGA` entries can coexist when gated on different ops (e.g.
 * one for "normal" BGA size, another for "large" BGA size).
 */
export interface LR2BGAElement {
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** When true the base BGA layer (channel 04 / bmson `bga.events`) is hidden. */
  noBase: boolean;
  /** When true the layer BGAs (channels 07 / 0A / bmson `bga.layerEvents`) are hidden. */
  noLayer: boolean;
  /** When true the POOR BGA (channel 06 / bmson `bga.poorEvents`) is hidden. */
  noPoor: boolean;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_TEXT` text alignment. LR2 spec column 4 of #SRC_TEXT: 0 = left, 1 = center, 2 = right.
 */
export type LR2TextAlignment = 'left' | 'center' | 'right';

/**
 * `#SRC_TEXT` + `#DST_TEXT` element. LR2 renders strings (song title, artist, difficulty label, …) via a
 * separately-defined font (either an image-font `#LR2FONT` or a system `#FONT`). The `st` (source type) is a
 * one-of-many enum — see `text.txt` of the LR2 reference docs.
 */
export interface LR2TextElement {
  /** Font index — references the order of `#LR2FONT` / `#FONT` entries. */
  font: number;
  /** Source type — what string to render (10 = title, 14 = artist, …). */
  st: number;
  alignment: LR2TextAlignment;
  /** 1 lets a click on the text edit it: the select screen's search word asks for a search. */
  edit: number;
  /**
   * Panel gate (-1 = only when no panel open, 0 = always, 1..9 = matching panel only). LR2 default skins use this to
   * scope option labels to their respective option panel.
   */
  panel: number;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_BARGRAPH` bar fill direction. LR2 spec column 11 (`muki`): 0 = horizontal (default), 1 = vertical.
 */
export type LR2BarGraphMuki = 'horizontal' | 'vertical';

/**
 * `#SRC_BARGRAPH` + `#DST_BARGRAPH`: a sprite stretched by a runtime value (score, loading progress, …) along its
 * `muki`, from the destination's origin. A negative destination height or width makes the bar grow upward or leftward.
 * `type` (`bargraph.txt`) picks the value.
 */
export interface LR2BarGraphElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** Bargraph type code (see lr2skinhelp/bargraph.txt); -1 with a {@link numberRange}. */
  type: number;
  muki: LR2BarGraphMuki;
  /** `#SRC_BARGRAPH_REFNUMBER`, on a skin of beatoraja's dialect: the bar follows a number. */
  numberRange?: LR2NumberRange;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/** `#SRC_SLIDER` orientation (`muki`, column 11): the way the knob moves as its value grows. 0=up, 1=right, 2=down, 3=left. */
export type LR2SliderMuki = 'down' | 'up' | 'right' | 'left';

/**
 * `#SRC_SLIDER` + `#DST_SLIDER`. A slider is a draggable knob whose position represents a runtime value. During play
 * sliders are mostly read-only (e.g. the song-progress slider, the hi-speed knob).
 */
export interface LR2SliderElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** Slider type code (see lr2skinhelp/slider.txt); -1 with a {@link numberRange}. */
  type: number;
  muki: LR2SliderMuki;
  /** Travel range in design pixels; 0 only on a skin of beatoraja's dialect, as LR2 draws no slider without one. */
  range: number;
  /** The `disable` column: the knob shows its value and the pointer cannot drag it. */
  disabled: boolean;
  /** `#SRC_SLIDER_REFNUMBER`, on a skin of beatoraja's dialect: the knob follows a number. */
  numberRange?: LR2NumberRange;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_GAUGECHART_1P` / `#SRC_GAUGECHART_2P` source-rect plus the extra columns LR2 uses to size the chart area and
 * time the animated reveal. Used by the result scene to draw a polyline tracking gauge percentage over chart progress.
 *
 * Spec (`docs/LR2SkinHelp.md` lines 10238+): - `index` 0 = green (NORMAL gauge), 1 = red (HARD-style gauge). - `gr` /
 * `x` / `y` / `w` / `h` / `divx` / `divy` / `cycle` / `timer` follow the `#SRC_IMAGE` template — they pick the `#IMAGE`
 * cell whose **tint** colors the line. Most LR2 default skins set `gr = 0`, `w = h = 2` (a 2×2 sample of the skin
 * atlas) so the line carries the atlas pixel's color. - `fieldWidth` / `fieldHeight` are the polyline drawing area in
 * design pixels; the curve maps `progress 0..1 → 0..fieldW` and `value 0..100 → fieldH..0` (LR2 anchors the DST at the
 * bottom-left, so y grows upward in graph space). - `start` / `end` (ms relative to the controlling timer) gate the
 * **animated reveal**: until `start` ms elapsed nothing is drawn, between `start` and `end` the polyline reveals
 * left-to-right, after `end` it stays fully visible.
 */
export interface LR2GaugeChartSourceRect extends LR2ImageRect {
  /** 0 = 1P green / NORMAL gauge, 1 = 1P red / HARD-style gauge. */
  index: number;
  fieldWidth: number;
  fieldHeight: number;
  start: number;
  end: number;
}

/**
 * `#SRC_GAUGECHART_1P` / `#SRC_GAUGECHART_2P` plus its DST keyframe set. The DST `(x, y)` anchors the **bottom-left**
 * of the chart (LR2 spec, `docs/LR2SkinHelp.md` line 10244), and `(w, h)` is the line thickness — NOT the chart size,
 * which comes from the SRC's `fieldWidth` / `fieldHeight`.
 *
 * `side` distinguishes the 1P / 2P data source. The result scene always has 1P data, but DP / battle plays would also
 * populate 2P. Either side may have multiple `index` slots (green / red).
 */
export interface LR2GaugeChartElement {
  source: LR2GaugeChartSourceRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  side: '1P' | '2P';
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_SCORECHART` source-rect — same extra columns as gauge-chart but the `index` enum is different per spec
 * (`docs/LR2SkinHelp.md` lines 10392+): - 0 = this play - 1 = personal best - 2 = rival / target
 *
 * The `value` axis runs 0..1 (EX-score / theoretical max) so the polyline maps the same way GAUGECHART does.
 */
export interface LR2ScoreChartSourceRect extends LR2ImageRect {
  /** 0 = this play, 1 = personal best, 2 = rival / target. */
  index: number;
  fieldWidth: number;
  fieldHeight: number;
  start: number;
  end: number;
}

export interface LR2ScoreChartElement {
  source: LR2ScoreChartSourceRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/** Which of beatoraja's graphs a {@link LR2BeatorajaChartElement} is. */
export type LR2BeatorajaChartKind = 'note' | 'bpm' | 'timing' | 'timing-distribution' | 'gauge';

/**
 * A graph only beatoraja's reader of LR2 skins knows: `#SRC_NOTECHART(_1P)` (`note`), `#SRC_BPMCHART` (`bpm`),
 * `#SRC_TIMING_1P` (`timing`) and `#SRC_TIMINGCHART_1P` (`timing-distribution`), each with its `#DST_*` rows. The rows
 * place the graph's bottom left corner and the source gives its size, so the rects here are already the graph's box.
 *
 * beatoraja draws `#SRC_GAUGECHART_1P` / `_2P` as a graph of its own too (`gauge`), so a skin of its dialect has them
 * here and none in `LR2Skin.gaugeCharts`.
 */
export interface LR2BeatorajaChartElement {
  kind: LR2BeatorajaChartKind;
  /**
   * The source's columns under the names beatoraja's JSON skins give them (`judgegraph`, `bpmgraph`, `timingvisualizer`
   * and `timingdistributiongraph`). The colours are the skin's text. A gauge graph has `lineWidth`, `delay` (the ms its
   * line takes to show) and `player` (0 the 1P, 1 the 2P of a BATTLE).
   */
  style: Readonly<Record<string, number | string>>;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_BUTTON` + `#DST_BUTTON`. A button element shows a per-state cell from a sprite sheet: `divx*divy` cells
 * correspond to the possible states of the button's `type` (sort, difficulty filter, play-mode, panel toggle, etc.) —
 * see the `# button_type` list (`# button_type 一覧` in the original Japanese spec) in
 * `docs/LR2SkinHelp.md` (lines 5887+) for the full enum.
 */
export interface LR2ButtonElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** Button type code (see button_type list in `LR2SkinHelp.md`). */
  type: number;
  /** 0 = display only, 1 = clickable. */
  click: number;
  /** Panel gate: -1 = only when no panel open, 0 = always, 1..9 = only when that panel is open. */
  panel: number;
  /** -1 = `value -` only, 0 = both, 1 = `value +` only. Optional in spec. */
  plusOnly: number;
  /**
   * How many states the cells are split into, on a skin of beatoraja's dialect: each state plays its share of the cells
   * over the source's `cycle`. Absent, every cell is a state.
   */
  states?: number;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_ONMOUSE` + `#DST_ONMOUSE`. The element is only painted when the mouse cursor is inside its hit-test rectangle —
 * used for hover highlights on buttons and links. Hit-test coordinates `(x2, y2, w2, h2)` are **relative to the DST
 * `(x, y)`** per LR2 spec; the `panel` field gates the element to a specific option panel.
 */
export interface LR2OnMouseElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** Panel gate (-1 = only when no panel open, 0 = always, 1..9 = matching panel only). */
  panel: number;
  /** Hit-test rect, expressed as offset from DST top-left (`x2`, `y2`, `w2`, `h2`). */
  hitOffsetX: number;
  hitOffsetY: number;
  hitWidth: number;
  hitHeight: number;
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_BAR_FLASH` + `#DST_BAR_FLASH`. Animated overlay drawn on top of the focused (`BAR_BODY_ON`) bar — typically a
 * glow or pulse. DST coordinates are relative to the focused bar's top-left, like `#SRC_BAR_TITLE` / `#SRC_BAR_LEVEL`.
 */
export interface LR2BarFlashElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * One indexed part of a song-select bar, such as `#SRC_BAR_LAMP,3` with `#DST_BAR_LAMP,3`. LR2 keeps a destination for
 * every index, so each picture has its own place; its coordinates are relative to the bar's.
 */
export interface LR2BarPart<Kind extends string, Source extends LR2ImageRect = LR2ImageRect> {
  kind: Kind;
  source: Source;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/** `#SRC_BAR_RIVAL` index: how the player's best compares with the rival's. `noplay` is a chart without the player's. */
export type LR2BarRivalKind = 'win' | 'lose' | 'draw' | 'noplay';
export type LR2BarRivalPart = LR2BarPart<LR2BarRivalKind>;

/**
 * A part of a bar that beatoraja adds to the format, by its command's index. `#SRC_BAR_LABEL`: 0 LN, 1 `#RANDOM`, 2
 * mines, 3 CN, 4 HCN. `#SRC_BAR_TROPHY`: 0 bronze, 1 silver, 2 gold.
 */
export interface LR2BarIndexedPart {
  index: number;
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * beatoraja's `#SRC_BAR_GRAPH`: how a folder's charts share out over the clear lamps (type 0, 11 cells from NO PLAY to
 * MAX) or over the ranks (any other type, 28 cells). Cells past one set are further frames.
 */
export interface LR2BarGraphPart {
  distribution: 'lamp' | 'rank';
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_README` + `#DST_README`. Scrollable text viewer used by the `READTEXT` button on the select screen. The
 * renderer is gated on a "readme open" state we don't yet model, so the parser stores the entry but the select view
 * doesn't draw it.
 */
export interface LR2ReadmeElement {
  /** Font index (`#LR2FONT` order). */
  font: number;
  /** Pixel spacing between lines. */
  lineSpacing: number;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
}

/**
 * `#SRC_MOUSECURSOR` + `#DST_MOUSECURSOR`. Replaces the system cursor with a skin sprite that follows the pointer. DST
 * `(x, y)` is the offset from the actual mouse position (typically `(0, 0)`).
 */
export interface LR2MouseCursorElement {
  source: LR2ImageRect;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_BAR_BODY` index → which kind of song-select bar this sprite decorates. The renderer picks the appropriate
 * sprite per song / folder row when populating the on-screen bar list.
 *
 * 0 song / 1 folder / 2 custom folder / 3 new song folder / 4 rival folder / 5 song (rival mode) / 6 course folder / 7
 * course create / 8 course / 9 random course
 */
export type LR2BarBodyKind =
  | 'song'
  | 'folder'
  | 'customFolder'
  | 'newSongFolder'
  | 'rivalFolder'
  | 'rivalSong'
  | 'courseFolder'
  | 'courseCreate'
  | 'course'
  | 'randomCourse';

/**
 * Sprite definition for one kind of song-select bar (`#SRC_BAR_BODY`). The select-screen renderer cross-references the
 * bar slot's kind with this map to pick the right artwork.
 */
export interface LR2BarBodySource {
  kind: LR2BarBodyKind;
  source: LR2ImageRect;
}

/**
 * One song-select bar slot (`#DST_BAR_BODY_OFF` / `_ON` index 0..29). `off` is the inactive layout, `on` is the focused
 * layout. LR2 uses up to 30 slots — typically 10 above the focus, 1 at the center, 10 below.
 */
export interface LR2BarBodySlot {
  index: number;
  /** `#DST_BAR_BODY_OFF`: where the slot's bar stands. */
  off?: LR2BarBodyPlacement;
  /** `#DST_BAR_BODY_ON`: where it stands while it is the focused one. */
  on?: LR2BarBodyPlacement;
}

export interface LR2BarBodyPlacement {
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_BAR_TITLE` / `#DST_BAR_TITLE`: the per-bar song title overlay. DST coordinates are **relative** to the bar
 * slot's `BAR_BODY` rect (LR2 spec: "DST coordinates are relative to the bar's xy").
 */
export interface LR2BarTitleElement {
  /** Font index (references the skin's `#LR2FONT` order). */
  font: number;
  alignment: LR2TextAlignment;
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See {@link LR2ImageElement.declarationOrder}. */
  declarationOrder: number;
}

/**
 * `#SRC_BAR_LEVEL` index → difficulty kind. Renders the song's level number using a NUMBER-style cell sheet. DST
 * coordinates are **relative** to the bar's xy.
 *
 * 0 = undefined / 1 = BEGINNER / 2 = NORMAL / 3 = HYPER / 4 = ANOTHER / 5 = INSANE / 6 = IR RANKING.
 */
export type LR2BarLevelKind = 'undefined' | 'beginner' | 'normal' | 'hyper' | 'another' | 'insane' | 'irRanking';

export type LR2BarLevelPart = LR2BarPart<LR2BarLevelKind, LR2NumberSourceRect>;

/**
 * `#SRC_BAR_LAMP` index → clear-lamp kind. 0 = NO PLAY / 1 = FAILED / 2 = EASY / 3 = CLEAR / 4 = HARD / 5 = full combo.
 * `#SRC_BAR_MY_LAMP` / `#SRC_BAR_RIVAL_LAMP` use the same indices. The last five kinds come from beatoraja's reading of
 * the format, which counts 5 = EX HARD / 6 = full combo / 7 = PERFECT / 8 = MAX / 9 = ASSIST EASY / 10 = LIGHT ASSIST.
 */
export type LR2BarLampKind =
  | 'noplay'
  | 'failed'
  | 'easy'
  | 'clear'
  | 'hard'
  | 'fullcombo'
  | 'exhard'
  | 'perfect'
  | 'max'
  | 'assist'
  | 'lightassist';

export type LR2BarLampPart = LR2BarPart<LR2BarLampKind>;

/**
 * `#SRC_BAR_RANK` index → clear-rank kind. 0 = no play / 1 = F / 2 = E / 3 = D / 4 = C / 5 = B / 6 = A / 7 = AA / 8 =
 * AAA.
 */
export type LR2BarRankKind = 'noplay' | 'F' | 'E' | 'D' | 'C' | 'B' | 'A' | 'AA' | 'AAA';

export type LR2BarRankPart = LR2BarPart<LR2BarRankKind>;

/**
 * Aggregate of the song-select-bar definitions in an LR2 skin. When a skin has no bar definitions (e.g. play-only
 * skins) `slots` is empty and the renderer falls back to its built-in list layout.
 */
export interface LR2BarLayout {
  bodies: LR2BarBodySource[];
  slots: LR2BarBodySlot[];
  /** `#BAR_CENTER`: the slot index that should hold the focused song. */
  center: number;
  /**
   * `#BAR_AVAILABLE,from,to`: a click on a slot in this range moves the focus there, and a click on any other slot
   * scrolls the list. `undefined` when the skin declares none.
   */
  available?: { from: number; to: number };
  /** `#SRC_BAR_TITLE,0`: a bar's title. */
  title?: LR2BarTitleElement;
  /** `#SRC_BAR_TITLE,1`: the title of a chart added within the new-song period. */
  newTitle?: LR2BarTitleElement;
  /**
   * Every `#SRC_BAR_TITLE` by index, a hole where the skin has none. LR2 draws the two above; beatoraja goes by the kind
   * of the bar: 2 a chart, 3 a new one, 4 a folder, 5 a new one, 6 a table, 7 a course, 8 a missing chart or course, 9 a
   * command, 10 a search.
   */
  titles: readonly (LR2BarTitleElement | undefined)[];
  /** `#SRC_BAR_LEVEL` digits per difficulty. */
  levels: LR2BarLevelPart[];
  /** `#SRC_BAR_LAMP` pictures per clear lamp. */
  lamps: LR2BarLampPart[];
  /** `#SRC_BAR_RANK` pictures per clear rank. */
  ranks: LR2BarRankPart[];
  /**
   * `#SRC_BAR_FLASH` overlay on the focused bar. LR2 spec: only one SRC + DST pair allowed. Rendered relative to the
   * focused bar's `BAR_BODY_ON` rect.
   */
  flash?: LR2BarFlashElement;
  /** `#SRC_BAR_RIVAL` pictures (WIN / LOSE / DRAW), drawn on charts the rival has played. */
  rivalIndicators: LR2BarRivalPart[];
  /** `#SRC_BAR_MY_LAMP`: the player's lamp on a chart the rival has played. */
  myLamps: LR2BarLampPart[];
  /** `#SRC_BAR_RIVAL_LAMP`: the rival's lamp on a chart the rival has played. */
  rivalLamps: LR2BarLampPart[];
  /** beatoraja's `#SRC_BAR_LABEL`: what a chart holds. */
  labels: LR2BarIndexedPart[];
  /** beatoraja's `#SRC_BAR_TROPHY`: the best trophy of a course. */
  trophies: LR2BarIndexedPart[];
  /** beatoraja's `#SRC_BAR_GRAPH`, on folders. */
  graph?: LR2BarGraphPart;
}

/**
 * Scene-timing directives (`#STARTINPUT` / `#FADEOUT` / `#CLOSE` / `#LOADSTART` / `#LOADEND` / `#PLAYSTART`).
 * Each value is a millisecond offset from the scene's main timer (timer 0). The select-screen renderer uses
 * `startInput` to gate timer-1 anchored elements; `fadeOut` / `close` would drive scene-exit transitions.
 */
export interface LR2SkinTiming {
  /** `#SCENETIME`: ms from scene entry until automatic fade-out; zero skips the scene. */
  sceneTime?: number;
  /** ms after scene mount before timer 1 (input start) fires. */
  startInput?: number;
  /** `#STARTINPUT` column 2: ms after scene mount before timer 151 (the rank appears) fires. */
  startInputRank?: number;
  /** `#STARTINPUT` column 3: ms after scene mount before timer 152 (the record update appears) fires. */
  startInputUpdate?: number;
  /** ms duration of fade-out before scene exits (drives timer 2). */
  fadeOut?: number;
  /** `#CLOSE`, or `#SKIP` in a result skin: ms before the scene closes (drives timer 3). */
  close?: number;
  /** Play-skin only: load-start / load-end / play-start anchors. */
  loadStart?: number;
  loadEnd?: number;
  playStart?: number;
}

/**
 * Side and flip declarations of a play or result skin.
 *
 * `#FLIPSIDE` needs no field: like LR2, the parser swaps every 1P element with its 2P counterpart when it finishes
 * reading the skin.
 */
export interface LR2ScratchFlip {
  /**
   * `#SCRATCHSIDE,1P,2P`: 1 when the scratch lane of a side stands on the right. It places a 5KEY chart's five keys
   * next to the scratch lane when the chart is played on a 7KEY skin. Without the command the 1P scratch stands on the
   * left and the 2P one on the right.
   */
  scratchSide1P: number;
  scratchSide2P: number;
  /** `#FLIPSIDE` was read, so the elements are already swapped. */
  flipSide: boolean;
  /**
   * `#FLIPRESULT` (true) or `#DISABLEFLIP` (false), whichever came last: the result shows the play on the 2P side (ops
   * 350 / 351). Absent when the skin names neither: a result skin then keeps what the play skin asked for.
   */
  flipResult?: boolean;
  /** True when the skin declares `#RELOADBANNER` (banner reloads on cursor move). */
  reloadBanner: boolean;
}

/**
 * Which program's reading of the CSV format a skin was written for. beatoraja reads LR2 skins too, with commands and
 * columns of its own, and reads a few shared columns differently.
 */
export type LR2SkinDialect = 'lr2' | 'beatoraja';

/** Resource slots carried across LR2 scene changes by IMAGE/LR2FONT CONTINUE. */
export interface LR2SkinResources {
  readonly images: readonly string[];
  readonly fonts: readonly string[];
}

/**
 * A side's judgment plates by verdict. `emptyPoor` is the plate for a press without a note (index 0), which LR2 keeps
 * apart from the POOR of a missed note (index 1). A skin of beatoraja's dialect may add `maxPerfect` (index 6), the
 * PERFECT of a full gauge.
 */
export type LR2JudgeElements = Partial<
  Record<'perfect' | 'great' | 'good' | 'bad' | 'poor' | 'emptyPoor' | 'maxPerfect', LR2JudgeElement>
>;

/** `#FONT,size,thickness,type,name`: a system font. LR2 ignores the name and takes the font the player set up. */
export interface LR2SystemFont {
  size: number;
  /** The CSS weight of its thickness (1-9), or `undefined` for the system's own. */
  weight: number | undefined;
  /** Whether its characters have a black edge (types 1 and 3). */
  edged: boolean;
}

/** What a skin was read from, so that it can be read again for another state of its scene. */
export interface LR2SkinOrigin {
  /** The `.lr2skin` (or the lone `.csv`) read. */
  readonly entryPath: string;
  /** The resource slots of the previous scene, for `#IMAGE` / `#LR2FONT` CONTINUE. */
  readonly inherited?: LR2SkinResources;
  /** The ops the skin was read with. */
  readonly stateOps: readonly number[];
  /** The scene's ops the skin's `#IF` rows asked for, and whether each held. The skin's own ops are not among them. */
  readonly conditions: ReadonlyMap<number, boolean>;
  /** The skin as it was loaded, on one read again for a scene. */
  readonly loaded?: LR2Skin;
}

export interface LR2Skin {
  informationType?: number;
  /** What the skin was read from; absent on one made by hand. */
  origin?: LR2SkinOrigin;
  /** Effective resource slots, including those inherited from an earlier scene. */
  resources?: LR2SkinResources;
  name: string;
  width: number;
  height: number;
  dialect: LR2SkinDialect;
  images: LR2ImageElement[];
  laneRects: LR2DestinationRect[];
  /** Order of the first `#DST_NOTE` row, comparable with {@link LR2ImageElement.declarationOrder}. */
  noteDeclarationOrder: number | undefined;
  notes: Partial<
    Record<
      | 'note'
      | 'lnstart'
      | 'lnend'
      | 'lnbody'
      | 'mine'
      // KaleidBeat's extension: CN / HCN / HLN images, body images by state, and the potion.
      | 'cnstart'
      | 'cnbody'
      | 'cnend'
      | 'hcnstart'
      | 'hcnbody'
      | 'hcnend'
      | 'hlnstart'
      | 'hlnbody'
      | 'hlnend'
      | 'lnbodyactive'
      | 'lnbodyinactive'
      | 'cnbodyactive'
      | 'cnbodyinactive'
      | 'hcnbodyactive'
      | 'hcnbodyinactive'
      | 'hcnreactive'
      | 'hcndamage'
      | 'hlnbodyactive'
      | 'hlnbodyinactive'
      | 'hlnreactive'
      | 'hlndamage'
      | 'potion'
      | 'autonote'
      | 'autolnstart'
      | 'autolnend'
      | 'autolnbody'
      | 'automine',
      LR2ImageRect[]
    >
  >;
  /**
   * Per-side `#SRC_NOWJUDGE_*` rect collections. `1P` always populated when the skin authored any judge graphic; `2P`
   * is populated only for skins that supply DP-specific positions (LR2 default `play_14.lr2skin`, etc.). Renderers
   * falling back to 1P on the 2P side (because the skin omitted 2P) is acceptable — it parks the plate at the 1P-side
   * coordinates, which is wrong for DP but no worse than the SP-only implementation it replaces.
   */
  judges: LR2JudgeElements;
  judges2P: LR2JudgeElements;
  /** `#SRC_NOWJUDGE_3P`, the third place of a 9-key skin of beatoraja's dialect. */
  judges3P?: LR2JudgeElements;
  numbers: LR2NumberElement[];
  grooveGauges: LR2GrooveGaugeElement[];
  nowCombos: LR2NowComboElement[];
  judgeLines: LR2JudgeLineElement[];
  measureLines: LR2MeasureLineElement[];
  bgas: LR2BGAElement[];
  /** `#NOBGA`: the skin shows no BGA, so LR2 does not load the chart's. */
  noBGA: boolean;
  texts: LR2TextElement[];
  bargraphs: LR2BarGraphElement[];
  sliders: LR2SliderElement[];
  /**
   * `#SRC_GAUGECHART_1P` / `#SRC_GAUGECHART_2P` entries. Result-screen gauge polylines; populated by `result_sc_l.csv`
   * / `result_sc_r.csv` variants (the no-chart `result_normal.csv` leaves this empty).
   */
  gaugeCharts: LR2GaugeChartElement[];
  /**
   * `#SRC_SCORECHART` entries (1P only — the spec uses `index` to distinguish current / best / target instead of a 2P
   * sibling).
   */
  scoreCharts: LR2ScoreChartElement[];
  /** The graphs of a skin of beatoraja's dialect; absent on any other. */
  beatorajaCharts?: LR2BeatorajaChartElement[];
  /** The rest of what only beatoraja reads, on a skin of its dialect; absent on any other. */
  dialectElements?: LR2DialectElements;
  buttons: LR2ButtonElement[];
  onMouseElements: LR2OnMouseElement[];
  /** The paths of the `#HELPFILE` texts, which help buttons 200-209 show by their place (`readLR2HelpFile`). */
  helpFiles: readonly string[];
  /** `#SRC_README` viewer entries. Parsed; renderer integration is TBD. */
  readmes: LR2ReadmeElement[];
  /**
   * `#SRC_MOUSECURSOR`. Generally one entry per skin; we keep an array for parity with the other element collections
   * and so a skin that overrides via `#IF` branches works.
   */
  mouseCursors: LR2MouseCursorElement[];
  /** Scene-timing directives (`#STARTINPUT` / `#FADEOUT` / `#CLOSE` / …). */
  timing: LR2SkinTiming;
  /** Scratch-side / DP-flip behavior declared by the skin. */
  scratchFlip: LR2ScratchFlip;
  /** Song-select bar layout. Only populated when the skin defines `#SRC_BAR_BODY` etc. */
  barLayout: LR2BarLayout;
  customOptions: LR2CustomOption[];
  /**
   * The skin's own ops (900-999) that are on once the skin is read: the selected choice of every `#CUSTOMOPTION`, after
   * the skin's `#SETOPTION` lines.
   */
  customOps: number[];
  customFiles: LR2CustomFile[];
  /**
   * The offsets the player can set, on a skin of beatoraja's dialect: beatoraja's own on a play skin, then those of
   * `#CUSTOMOFFSET`. Empty on any other.
   */
  customOffsets: readonly LR2CustomOffset[];
  /** What the player picked for the skin; its `offsets` move the elements that name them. */
  config?: LR2SkinConfig;
  /**
   * `#LR2FONT,path` declarations in CSV-stream order. Each entry is the resolved relative path (post-CUSTOMFILE
   * substitution).
   *
   * Indexed independently from `systemFonts`: the `font` field in `#SRC_TEXT` first looks up `lr2FontPaths[font]`
   * (bitmap path) and only falls through to `systemFonts[font]` on miss. The two registries are
   * PAIRED by per-kind index — slot 0 means "the 1st bitmap font OR the 1st system font", not "global declaration #0".
   */
  lr2FontPaths: string[];
  /**
   * `#FONT` declarations in CSV-stream order. See {@link LR2Skin.lr2FontPaths} for the per-kind indexing model.
   */
  systemFonts: LR2SystemFont[];
  /**
   * `#TRANSCOLOR`, or LR2's green without one: the colour that is transparent in a picture without an alpha channel.
   * Absent on a skin of beatoraja's dialect, which has no transparent colour.
   */
  transparentColor?: { r: number; g: number; b: number };
  files: ReadonlyMap<string, LR2SkinFileEntry>;
}
