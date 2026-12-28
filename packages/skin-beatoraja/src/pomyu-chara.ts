// The POMYU character file (`.chp`): the pop'n-style dancing character Feeling Pomu introduced, which a chart names
// with `#CHARFILE` and a beatoraja skin shows through its `pmchara[]` destinations.
//
// The format has no specification of its own. This module follows beatoraja's `PomyuCharaLoader` (the reference for
// how a beatoraja skin draws a character): the same directives, the same defaults and the same expansion of a motion
// line into timed destinations. Where the Java loader throws on malformed input and so drops the whole character,
// this one skips the offending line.
//
// Everything here is pure: `parsePomyuChara` reads the text, `compilePomyuChara` expands it for a colour, and
// `samplePomyuCharaSegment` gives what a segment draws at a time since its timer started.

import {
  BEATORAJA_OP,
  TIMER_MUSIC_END,
  TIMER_PM_CHARA_1P_BAD,
  TIMER_PM_CHARA_1P_FEVER,
  TIMER_PM_CHARA_1P_GOOD,
  TIMER_PM_CHARA_1P_GREAT,
  TIMER_PM_CHARA_1P_NEUTRAL,
  TIMER_PM_CHARA_2P_BAD,
  TIMER_PM_CHARA_2P_GREAT,
  TIMER_PM_CHARA_2P_NEUTRAL,
} from './runtime-ids.ts';

/** The images a character file names. The `2P` ones are the second colour. */
export type PomyuCharaImageSlot =
  | 'charBMP'
  | 'charBMP2P'
  | 'charTex'
  | 'charTex2P'
  | 'charFace'
  | 'charFace2P'
  | 'selectCG'
  | 'selectCG2P';

export interface PomyuCharaRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** `#Patern` draws first, then `#Texture`, then `#Layer` on top. */
export type PomyuCharaLayer = 'pattern' | 'texture' | 'layer';

/** One motion line: the motion number and its frame, placement, alpha and angle columns. */
export interface PomyuCharaPatternLine {
  readonly layer: PomyuCharaLayer;
  readonly motion: number;
  /** Frame cells, placement cells, alpha and angle, each a string of two-character entries. */
  readonly columns: readonly [string, string, string, string];
}

export interface PomyuCharaFile {
  /** Image paths as written, with `\` turned into `/`; relative to the character file. */
  readonly images: Readonly<Partial<Record<PomyuCharaImageSlot, string>>>;
  /** The coordinate table (`#00`-`#ZZ`), by base-36 index. Cell 0 is the name logo, cell 1 the background. */
  readonly rects: ReadonlyMap<number, PomyuCharaRect>;
  /** `#Size`: the character's own canvas, which a destination is scaled from. */
  readonly size: { readonly w: number; readonly h: number };
  /** `#Anime`: the frame time of a motion without `#Flame`. */
  readonly animeMs: number;
  /** `#Flame` (also `#Frame`): frame time per motion. */
  readonly frameMs: ReadonlyMap<number, number>;
  /** `#Loop`: the frame a motion loops back after, per motion. */
  readonly loops: ReadonlyMap<number, number>;
  readonly charFaceUpper: PomyuCharaRect;
  readonly charFaceAll: PomyuCharaRect;
  readonly patterns: readonly PomyuCharaPatternLine[];
}

/** What a segment draws at one moment, in the character's own canvas (`PomyuCharaFile.size`), origin top left. */
export interface PomyuCharaKeyframe {
  readonly timeMs: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** 0-255. */
  readonly alpha: number;
  /** Degrees. */
  readonly angle: number;
}

/**
 * A run of a motion line: the part before the loop point, which plays once, or the part from it, which repeats.
 * `loopMs` is the time a looping segment returns to; a segment without it ends at its last keyframe.
 */
export interface PomyuCharaSegment {
  /** Source cell per frame; `undefined` draws nothing for that frame. */
  readonly frames: readonly (PomyuCharaRect | undefined)[];
  /** The time the frames take to run through once. */
  readonly frameCycleMs: number;
  readonly keyframes: readonly PomyuCharaKeyframe[];
  readonly loopMs?: number;
}

/** One motion line, expanded. */
export interface PomyuCharaPart {
  readonly layer: PomyuCharaLayer;
  readonly image: PomyuCharaImageSlot;
  readonly motion: number;
  readonly segments: readonly PomyuCharaSegment[];
}

export interface PomyuCharaMotions {
  /** The colour drawn: 2 only when the file has the second-colour images the motions need. */
  readonly color: 1 | 2;
  readonly size: { readonly w: number; readonly h: number };
  /** In drawing order. */
  readonly parts: readonly PomyuCharaPart[];
  /**
   * The length of the eight motions the play timers 900-907 run (1P neutral, fever, great, good, bad, then 2P neutral,
   * great, bad), for `resolveBeatorajaCharacterTimers`. A motion the file lacks is left out.
   */
  readonly motionDurationsMs: readonly (number | undefined)[];
}

/** A motion number, for `pmchara` types 6-15, which show one motion on the destination's own timer. */
export const POMYU_CHARA_MOTION = {
  NEUTRAL: 1,
  OJAMA: 3,
  FEVER: 6,
  GREAT: 7,
  GOOD: 8,
  BAD: 10,
  DANCE: 14,
  WIN: 15,
  LOSE: 16,
  FEVER_WIN: 17,
} as const;

/** `pmchara.type`: what a destination shows. */
export const POMYU_CHARA_TYPE = {
  PLAY: 0,
  BACKGROUND: 1,
  NAME: 2,
  FACE_UPPER: 3,
  FACE_ALL: 4,
  SELECT_CG: 5,
  NEUTRAL: 6,
  FEVER: 7,
  GREAT: 8,
  GOOD: 9,
  BAD: 10,
  FEVER_WIN: 11,
  WIN: 12,
  LOSE: 13,
  OJAMA: 14,
  DANCE: 15,
} as const;

const MOTION_COUNT = 20;
const RECT_COUNT = 36 * 36;
/** One frame at 60 fps: a slower motion with interpolated entries is subdivided down to this. */
const INTERPOLATION_FRAME_MS = 17;

const IMAGE_DIRECTIVES: Readonly<Record<string, PomyuCharaImageSlot>> = {
  '#CHARBMP': 'charBMP',
  '#CHARBMP2P': 'charBMP2P',
  '#CHARTEX': 'charTex',
  '#CHARTEX2P': 'charTex2P',
  '#CHARFACE': 'charFace',
  '#CHARFACE2P': 'charFace2P',
  '#SELECTCG': 'selectCG',
  '#SELECTCG2P': 'selectCG2P',
};

const PATTERN_DIRECTIVES: Readonly<Record<string, PomyuCharaLayer>> = {
  // Feeling Pomu spells it `#Patern`; beatoraja reads both.
  '#PATERN': 'pattern',
  '#PATTERN': 'pattern',
  '#TEXTURE': 'texture',
  '#LAYER': 'layer',
};

/**
 * Reads a character file. Directives are tab-separated and case-insensitive; `//` starts a comment. The caller decodes
 * the bytes (the files are Shift_JIS, which only matters for the image paths).
 */
export function parsePomyuChara(text: string): PomyuCharaFile {
  const images: Partial<Record<PomyuCharaImageSlot, string>> = {};
  const rects = new Map<number, PomyuCharaRect>();
  const frameMs = new Map<number, number>();
  const loops = new Map<number, number>();
  const patterns: PomyuCharaPatternLine[] = [];
  let size = { w: 0, h: 0 };
  let animeMs = 100;
  let charFaceUpper: PomyuCharaRect = { x: 0, y: 0, w: 256, h: 256 };
  let charFaceAll: PomyuCharaRect = { x: 320, y: 0, w: 320, h: 480 };

  for (const line of text.split(/\r\n|\r|\n/)) {
    if (!line.startsWith('#')) continue;
    const tokens = line.split('\t');
    if (tokens.length < 2) continue;
    const data = fields(tokens);
    const head = tokens[0];
    const directive = head.toUpperCase();

    const slot = IMAGE_DIRECTIVES[directive];
    if (slot !== undefined) {
      if (data.length > 1) images[slot] = data[1].trimEnd().replaceAll('\\', '/');
      continue;
    }
    const layer = PATTERN_DIRECTIVES[directive];
    if (layer !== undefined) {
      const motion = data.length > 1 ? decimal(data[1]) : undefined;
      if (motion === undefined) continue;
      const column = (index: number) => (data[index + 2] ?? '').replace(/[^0-9a-zA-Z-]/g, '');
      patterns.push({ layer, motion, columns: [column(0), column(1), column(2), column(3)] });
      continue;
    }
    if (directive === '#FLAME' || directive === '#FRAME') {
      const motion = decimal(data[1]);
      const value = decimal(data[2]);
      if (motion !== undefined && value !== undefined && isMotion(motion)) frameMs.set(motion, value);
      continue;
    }
    if (directive === '#LOOP') {
      const motion = decimal(data[1]);
      const value = decimal(data[2]);
      if (motion !== undefined && value !== undefined && isMotion(motion)) loops.set(motion, value);
      continue;
    }
    if (directive === '#ANIME') {
      animeMs = decimal(data[1]) ?? animeMs;
      continue;
    }
    if (directive === '#SIZE') {
      const w = decimal(data[1]);
      const h = decimal(data[2]);
      if (w !== undefined && h !== undefined) size = { w, h };
      continue;
    }
    if (directive === '#CHARFACEUPPERSIZE') {
      charFaceUpper = rectOf(data) ?? charFaceUpper;
      continue;
    }
    if (directive === '#CHARFACEALLSIZE') {
      charFaceAll = rectOf(data) ?? charFaceAll;
      continue;
    }
    if (head.length === 3) {
      const rect = rectOf(data);
      if (rect !== undefined) rects.set(base36(head, 1), rect);
    }
  }

  return { images, rects, size, animeMs, frameMs, loops, charFaceUpper, charFaceAll, patterns };
}

/**
 * Expands a character's motion lines for a colour. `available` holds the images that loaded. Returns `undefined` when
 * the character cannot be drawn: no `#CharBMP`, no `#Size`, or `#Texture` lines without a `#CharTex`.
 */
export function compilePomyuChara(
  file: PomyuCharaFile,
  options: { readonly color: number; readonly available: ReadonlySet<PomyuCharaImageSlot> },
): PomyuCharaMotions | undefined {
  const has = (slot: PomyuCharaImageSlot) => options.available.has(slot);
  if (!has('charBMP') || file.size.w <= 0 || file.size.h <= 0) return undefined;
  const hasTexture = file.patterns.some((line) => line.layer === 'texture');
  const color: 1 | 2 = options.color === 2 && has('charBMP2P') && (!hasTexture || has('charTex2P')) ? 2 : 1;
  if (color === 1 && hasTexture && !has('charTex')) return undefined;

  const frameMs = (motion: number) => {
    const value = file.frameMs.get(motion) ?? file.animeMs;
    return value < 1 ? 100 : value;
  };
  // `#Loop` is clamped against each line in turn, and a later line of the same motion sees the clamped value.
  const loops = new Map(file.loops);
  const motionDurationsMs: (number | undefined)[] = Array.from({ length: 8 }, () => undefined);
  const parts: PomyuCharaPart[] = [];

  for (const layer of ['pattern', 'texture', 'layer'] as const) {
    for (const line of file.patterns) {
      if (line.layer !== layer || !isMotion(line.motion)) continue;
      const [cells, ...rest] = line.columns;
      if (cells.length === 0 || cells.length % 2 !== 0) continue;
      if (rest.some((column) => column.length > 0 && column.length !== cells.length)) continue;
      const cellCount = cells.length / 2;
      let loop = loops.get(line.motion) ?? -1;
      if (loop >= cellCount - 1) loop = cellCount - 2;
      else if (loop < -1) loop = -1;
      loops.set(line.motion, loop);

      const frame = frameMs(line.motion);
      const cycleMs = frame * cellCount;
      const loopMs = frame * (loop + 1);
      const slot = playTimerSlot(line.motion);
      for (const index of slot) motionDurationsMs[index] = cycleMs;

      const rate = rest.some((column) => column.includes('-')) ? interpolationRate(frame) : 1;
      const [placement, alpha, angle] = rest.map((column) => repeatEntries(column, rate));
      const keyframeMs = Math.trunc(frame / rate);
      const loopFrame = loop * rate;
      const states = keyframeStates(file, placement.length > 0 ? placement.length / 2 : cellCount, placement, [
        alpha,
        angle,
      ]);
      const at = (index: number, timeMs: number): PomyuCharaKeyframe => ({ timeMs, ...states[index] });
      const frames = Array.from({ length: cellCount }, (_, index) => {
        const rect = file.rects.get(base36(cells, index * 2));
        return rect !== undefined && rect.w > 0 && rect.h > 0 ? rect : undefined;
      });
      const head = Math.min(loopFrame + rate, states.length);
      const segments: PomyuCharaSegment[] = [];
      if (loop >= 0 && head > 0) {
        segments.push({
          frames: frames.slice(0, loop + 1),
          frameCycleMs: loopMs,
          keyframes: [
            ...Array.from({ length: head }, (_, index) => at(index, keyframeMs * index)),
            at(head - 1, loopMs - 1),
          ],
        });
      }
      if (states.length > 0) {
        const keyframes: PomyuCharaKeyframe[] = [];
        for (let index = loopFrame + rate; index < states.length; index++)
          keyframes.push(at(index, keyframeMs * index));
        keyframes.push(at(states.length - 1, cycleMs));
        segments.push({ frames: frames.slice(loop + 1), frameCycleMs: cycleMs - loopMs, keyframes, loopMs });
      }
      const image = layer === 'texture' ? 'charTex' : 'charBMP';
      parts.push({ layer, image: color === 2 ? `${image}2P` : image, motion: line.motion, segments });
    }
  }
  return { color, size: file.size, parts, motionDurationsMs };
}

/** What a segment draws `elapsedMs` after its timer started; `undefined` before it starts and after it ends. */
export function samplePomyuCharaSegment(
  segment: PomyuCharaSegment,
  elapsedMs: number,
): (Omit<PomyuCharaKeyframe, 'timeMs'> & { readonly source: PomyuCharaRect | undefined }) | undefined {
  const { keyframes, frames } = segment;
  if (keyframes.length === 0 || frames.length === 0 || elapsedMs < 0) return undefined;
  const end = keyframes[keyframes.length - 1].timeMs;
  let time = elapsedMs;
  if (segment.loopMs === undefined) {
    if (time > end) return undefined;
  } else if (end > 0 && time > segment.loopMs) {
    time = end === segment.loopMs ? end : ((time - segment.loopMs) % (end - segment.loopMs)) + segment.loopMs;
  }
  if (time < keyframes[0].timeMs) return undefined;
  let index = keyframes.length - 1;
  while (index > 0 && keyframes[index].timeMs > time) index--;
  const { timeMs: _timeMs, ...state } = keyframes[index];
  // The frames run on the timer itself, not on the looped time, as a beatoraja image's cycle does.
  const frame =
    segment.frameCycleMs > 0 ? Math.floor((elapsedMs * frames.length) / segment.frameCycleMs) % frames.length : 0;
  return { ...state, source: frames[frame] };
}

/**
 * The timer and the draw conditions of a motion on a play destination (`pmchara.type` 0), for a side. The win and lose
 * motions wait for the end of the song and the gauge: a 2P character wins when the player fails. `undefined` when the
 * side does not show the motion.
 */
export function resolvePomyuCharaPlayBinding(
  motion: number,
  side: number,
): { readonly timer: number; readonly ops: readonly number[] } | undefined {
  const clear = BEATORAJA_OP.P1_BAND_BORDER_OR_MORE;
  const full = BEATORAJA_OP.P1_BAND_100;
  if (side !== 2) {
    switch (motion) {
      case POMYU_CHARA_MOTION.NEUTRAL:
        return { timer: TIMER_PM_CHARA_1P_NEUTRAL, ops: [] };
      case POMYU_CHARA_MOTION.FEVER:
        return { timer: TIMER_PM_CHARA_1P_FEVER, ops: [] };
      case POMYU_CHARA_MOTION.GREAT:
        return { timer: TIMER_PM_CHARA_1P_GREAT, ops: [] };
      case POMYU_CHARA_MOTION.GOOD:
        return { timer: TIMER_PM_CHARA_1P_GOOD, ops: [] };
      case POMYU_CHARA_MOTION.BAD:
        return { timer: TIMER_PM_CHARA_1P_BAD, ops: [] };
      case POMYU_CHARA_MOTION.WIN:
        return { timer: TIMER_MUSIC_END, ops: [clear, -full] };
      case POMYU_CHARA_MOTION.LOSE:
        return { timer: TIMER_MUSIC_END, ops: [-clear] };
      case POMYU_CHARA_MOTION.FEVER_WIN:
        return { timer: TIMER_MUSIC_END, ops: [full] };
      default:
        return undefined;
    }
  }
  switch (motion) {
    case POMYU_CHARA_MOTION.NEUTRAL:
      return { timer: TIMER_PM_CHARA_2P_NEUTRAL, ops: [] };
    case POMYU_CHARA_MOTION.GREAT:
      return { timer: TIMER_PM_CHARA_2P_GREAT, ops: [] };
    case POMYU_CHARA_MOTION.BAD:
      return { timer: TIMER_PM_CHARA_2P_BAD, ops: [] };
    case POMYU_CHARA_MOTION.WIN:
      return { timer: TIMER_MUSIC_END, ops: [-clear] };
    case POMYU_CHARA_MOTION.LOSE:
      return { timer: TIMER_MUSIC_END, ops: [clear] };
    default:
      return undefined;
  }
}

/** The motion a single-motion destination (`pmchara.type` 6-15) shows; `undefined` for the other types. */
export function resolvePomyuCharaTypeMotion(type: number): number | undefined {
  switch (type) {
    case POMYU_CHARA_TYPE.NEUTRAL:
      return POMYU_CHARA_MOTION.NEUTRAL;
    case POMYU_CHARA_TYPE.FEVER:
      return POMYU_CHARA_MOTION.FEVER;
    case POMYU_CHARA_TYPE.GREAT:
      return POMYU_CHARA_MOTION.GREAT;
    case POMYU_CHARA_TYPE.GOOD:
      return POMYU_CHARA_MOTION.GOOD;
    case POMYU_CHARA_TYPE.BAD:
      return POMYU_CHARA_MOTION.BAD;
    case POMYU_CHARA_TYPE.FEVER_WIN:
      return POMYU_CHARA_MOTION.FEVER_WIN;
    case POMYU_CHARA_TYPE.WIN:
      return POMYU_CHARA_MOTION.WIN;
    case POMYU_CHARA_TYPE.LOSE:
      return POMYU_CHARA_MOTION.LOSE;
    case POMYU_CHARA_TYPE.OJAMA:
      return POMYU_CHARA_MOTION.OJAMA;
    case POMYU_CHARA_TYPE.DANCE:
      return POMYU_CHARA_MOTION.DANCE;
    default:
      return undefined;
  }
}

/**
 * The still image of a destination that shows no motion (`pmchara.type` 1-5): the background, the name logo, a face or
 * the select icon. `rect` is left out for the select icon, which is the whole image. `undefined` when the file lacks
 * the image, and for the motion types.
 */
export function resolvePomyuCharaStill(
  file: PomyuCharaFile,
  type: number,
  options: { readonly color: 1 | 2; readonly available: ReadonlySet<PomyuCharaImageSlot> },
): { readonly image: PomyuCharaImageSlot; readonly rect?: PomyuCharaRect } | undefined {
  const pick = (base: 'charBMP' | 'charFace' | 'selectCG'): PomyuCharaImageSlot | undefined => {
    const second: PomyuCharaImageSlot = `${base}2P`;
    if (options.color === 2 && options.available.has(second)) return second;
    return options.available.has(base) ? base : undefined;
  };
  const still = (image: PomyuCharaImageSlot | undefined, rect?: PomyuCharaRect) =>
    image === undefined ? undefined : rect === undefined ? { image } : { image, rect };
  const cell = (index: number) => file.rects.get(index) ?? { x: 0, y: 0, w: 0, h: 0 };
  switch (type) {
    case POMYU_CHARA_TYPE.BACKGROUND:
      return still(pick('charBMP'), cell(1));
    case POMYU_CHARA_TYPE.NAME:
      return still(pick('charBMP'), cell(0));
    case POMYU_CHARA_TYPE.FACE_UPPER:
      return still(pick('charFace'), file.charFaceUpper);
    case POMYU_CHARA_TYPE.FACE_ALL:
      return still(pick('charFace'), file.charFaceAll);
    case POMYU_CHARA_TYPE.SELECT_CG:
      return still(pick('selectCG'));
    default:
      return undefined;
  }
}

/** The slots of `motionDurationsMs` a motion fills: its 1P timer and, where the 2P side has the motion, its 2P one. */
function playTimerSlot(motion: number): readonly number[] {
  const slots: number[] = [];
  for (const side of [1, 2]) {
    const timer = resolvePomyuCharaPlayBinding(motion, side)?.timer;
    if (timer !== undefined && timer !== TIMER_MUSIC_END) slots.push(timer - TIMER_PM_CHARA_1P_NEUTRAL);
  }
  return slots;
}

/** How many keyframes one frame becomes when a line interpolates: the smallest divisor that gets under a 60 fps frame. */
function interpolationRate(frameMs: number): number {
  if (frameMs < INTERPOLATION_FRAME_MS) return 1;
  for (let rate = 1; rate <= frameMs; rate++) {
    if (Math.trunc(frameMs / rate) < INTERPOLATION_FRAME_MS && frameMs % rate === 0) return rate;
  }
  return 1;
}

function repeatEntries(column: string, rate: number): string {
  if (rate === 1) return column;
  let out = '';
  for (let index = 0; index + 1 < column.length; index += 2) out += column.slice(index, index + 2).repeat(rate);
  return out;
}

/**
 * The placement, alpha and angle of each keyframe. An entry names a value; a run of `--` steps evenly from the entry
 * before it to the entry after it. Placement defaults to the whole canvas, alpha to opaque, angle to 0.
 */
function keyframeStates(
  file: PomyuCharaFile,
  count: number,
  placement: string,
  [alpha, angle]: readonly [string, string],
): Omit<PomyuCharaKeyframe, 'timeMs'>[] {
  const whole: PomyuCharaRect = { x: 0, y: 0, w: file.size.w, h: file.size.h };
  const rects = interpolate(count, placement, whole, whole, (entry) => file.rects.get(base36(entry, 0)) ?? ZERO_RECT);
  const alphas = interpolate(count, alpha, { v: 255 }, { v: 0 }, (entry) => {
    const value = hex(entry);
    return value === undefined ? undefined : { v: value };
  });
  const angles = interpolate(count, angle, { v: 0 }, { v: 0 }, (entry) => {
    const value = hex(entry);
    return value === undefined ? undefined : { v: Math.round((value * 360) / 256) };
  });
  return Array.from({ length: count }, (_, index) => ({
    ...rects[index],
    alpha: alphas[index].v,
    angle: angles[index].v,
  }));
}

const ZERO_RECT: PomyuCharaRect = { x: 0, y: 0, w: 0, h: 0 };

/**
 * Fills `count` slots from a column of two-character entries. `fallback` is the value of a slot no entry sets, and
 * `first` what a leading run of `--` steps from.
 */
function interpolate<T extends { readonly [K in keyof T]: number }>(
  count: number,
  column: string,
  fallback: T,
  first: T,
  read: (entry: string) => T | undefined,
): T[] {
  const out: T[] = Array.from({ length: count }, () => fallback);
  let start = first;
  for (let index = 0; index + 1 < column.length; index += 2) {
    const slot = index / 2;
    if (slot >= count) break;
    const entry = column.slice(index, index + 2);
    if (entry !== '--') {
      const value = read(entry);
      if (value !== undefined) {
        start = value;
        out[slot] = value;
      }
      continue;
    }
    let run = 0;
    while (column.slice(index + run * 2, index + run * 2 + 2) === '--') run++;
    const after = column.slice(index + run * 2, index + run * 2 + 2);
    const end = (after.length === 2 ? read(after) : undefined) ?? start;
    for (let step = 0; step < run && slot + step < count; step++) {
      const value = { ...start };
      for (const key of Object.keys(start) as (keyof T)[]) {
        const from: number = start[key];
        const to: number = end[key];
        (value as Record<keyof T, number>)[key] = from + Math.trunc(((to - from) * (step + 1)) / (run + 1));
      }
      out[slot + step] = value;
    }
    index += (run - 1) * 2;
  }
  return out;
}

function isMotion(motion: number): boolean {
  return motion >= 0 && motion < MOTION_COUNT;
}

/** The non-empty tab fields of a line, up to a comment. */
function fields(tokens: readonly string[]): string[] {
  const out: string[] = [];
  for (const token of tokens) {
    if (token.length === 0) continue;
    if (token.startsWith('/')) break;
    const comment = token.indexOf('//');
    if (comment !== -1) {
      out.push(token.slice(0, comment));
      break;
    }
    out.push(token);
  }
  return out;
}

function rectOf(data: readonly string[]): PomyuCharaRect | undefined {
  const [x, y, w, h] = [1, 2, 3, 4].map((index) => decimal(data[index]));
  return x === undefined || y === undefined || w === undefined || h === undefined ? undefined : { x, y, w, h };
}

/** A decimal field, ignoring anything but digits and `-`, as beatoraja does. */
function decimal(field: string | undefined): number | undefined {
  if (field === undefined) return undefined;
  const digits = field.replace(/[^0-9-]/g, '');
  return /^-?\d+$/.test(digits) ? Number.parseInt(digits, 10) : undefined;
}

function hex(entry: string): number | undefined {
  if (!/^[0-9a-fA-F]{2}$/.test(entry)) return undefined;
  return Number.parseInt(entry, 16);
}

/** Two base-36 characters at `offset`; a character outside 0-9 and A-Z counts as 0, as in beatoraja. */
function base36(text: string, offset: number): number {
  const digit = (char: string | undefined) => {
    const value = char === undefined ? Number.NaN : Number.parseInt(char, 36);
    return Number.isNaN(value) ? 0 : value;
  };
  const value = digit(text[offset]) * 36 + digit(text[offset + 1]);
  return value < RECT_COUNT ? value : 0;
}

/**
 * The `pmchara[]` sources a chart's own character (`#CHARFILE`) stands in for. pomu2 makes that character the one
 * assigned to the song, the opponent of the player's own, so it replaces the character of the 2P side: every entry
 * that shares a source with a 2P play entry. A skin with no 2P character shows it on all of them.
 */
export function resolvePomyuCharaChartSources<Source>(
  entries: readonly { readonly src: Source; readonly type: number; readonly side: number }[],
): Set<Source> {
  const rival = entries.filter((entry) => entry.type === POMYU_CHARA_TYPE.PLAY && entry.side === 2);
  return new Set((rival.length > 0 ? rival : entries).map((entry) => entry.src));
}
