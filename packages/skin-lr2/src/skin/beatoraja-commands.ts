/**
 * The commands only beatoraja's reader of LR2 skins knows, but for its graphs (`beatoraja-charts.ts`) and song bars:
 * image sets, number-driven sliders and bars, the HIDDEN+ and LIFT covers, PMS characters, the tempo, stop and time
 * lines, and the settings of a play skin. Source: `LR2SkinCSVLoader`, `LR2PlaySkinLoader` and `LR2SkinHeaderLoader`.
 */

import {
  pickJudgeDetailOp,
  listBuiltInPlayOptions,
  parseCustomOffset,
  parseRemovedPlayOptions,
} from './beatoraja-offsets.ts';
import type {
  LR2BuiltInPlayOption,
  LR2CharacterElement,
  LR2DialectElements,
  LR2GuideLineElement,
  LR2ImageSetElement,
  LR2LaneCoverElement,
} from './dialect-types.ts';
import { LR2_GR } from '../ids/graphics.ts';
import { imageRectOf, placementOf, slotElements } from './elements.ts';
import { appendDestinationKeyframe, parseBarGraphMuki, parseSliderMuki, parseSource, toNumber } from './fields.ts';
import { indexedSlot } from './parse-context.ts';
import type { IndexedSlot, ParseContext, SourceRect } from './parse-context.ts';
import type { LR2CustomOffset, LR2DestinationRect } from './types.ts';

interface ImageSetEntry {
  cells: (SourceRect | undefined)[];
  ref: number;
  destinations: LR2DestinationRect[];
}

interface LaneCoverEntry {
  source: SourceRect;
  disappearLine: number | undefined;
  lineFollowsLift: boolean;
  kind?: LR2LaneCoverElement['kind'];
  destinations: LR2DestinationRect[];
}

type CharacterEntry = Omit<LR2CharacterElement, 'destination' | 'keyframes' | 'declarationOrder'> & {
  destinations: LR2DestinationRect[];
};

/** What the reader keeps of a skin of beatoraja's dialect, next to `ParseContext`. */
export interface BeatorajaParseState {
  /** The `#IMAGESET` cells read so far; `#SRC_IMAGESET` names them by their order. */
  cells: SourceRect[];
  imageSets: ImageSetEntry[];
  /** The set the next `#DST_IMAGE` places, while a `#SRC_IMAGESET` is the last picture read. */
  openImageSet: ImageSetEntry | undefined;
  covers: LaneCoverEntry[];
  characters: CharacterEntry[];
  /** The still picture the next `#DST_PM_CHARA_IMAGE` places. */
  openStill: CharacterEntry | undefined;
  /** `#SRC_LINE` 2-7, from 0. */
  guideLines: IndexedSlot<SourceRect>[];
  /** Each side's last `#DST_LINE`, which the lines a skin leaves out stand by. */
  lineRows: [string[] | undefined, string[] | undefined];
  customOffsets: LR2CustomOffset[];
  removedOptions: Set<LR2BuiltInPlayOption>;
  settings: Pick<LR2DialectElements, 'missedNoteY' | 'noteExpansion' | 'finishMargin' | 'judgeTimer'>;
}

export function createBeatorajaParseState(): BeatorajaParseState {
  return {
    cells: [],
    imageSets: [],
    openImageSet: undefined,
    covers: [],
    characters: [],
    openStill: undefined,
    guideLines: [],
    lineRows: [undefined, undefined],
    customOffsets: [],
    removedOptions: new Set(),
    settings: {},
  };
}

/** Puts the picks of the skin's `#CUSTOMFILE`s into a path. */
type ExpandPath = (path: string) => string;

/**
 * Reads one row of a skin of beatoraja's dialect, and tells whether it was one of these commands. A row that only shares
 * its command with LR2 (`#DST_IMAGE`, `#SRC_LINE`) is left to LR2's reader unless it belongs here.
 */
export function readBeatorajaCommand(
  context: ParseContext,
  command: string,
  row: string[],
  expandPath: ExpandPath,
): boolean {
  return (
    readSetting(context, command, row) ||
    readImageSetCommand(context, command, row) ||
    readNumberRangeCommand(context, command, row) ||
    readLaneCoverCommand(context, command, row) ||
    readCharacterCommand(context, command, row, expandPath) ||
    readGuideLineCommand(context, command, row)
  );
}

const integer = (value: string | undefined): number => Math.trunc(toNumber(value, 0));

function readSetting(context: ParseContext, command: string, row: string[]): boolean {
  const state = context.beatoraja;
  switch (command) {
    case '#CUSTOMOFFSET': {
      const offset = parseCustomOffset(row);
      if (offset !== undefined) state.customOffsets.push(offset);
      return true;
    }
    case '#CUSTOMOPTION_ADDITION_SETTING':
      state.removedOptions = new Set(parseRemovedPlayOptions(row));
      if (state.removedOptions.has('judgeDetail')) context.trueOps.delete(pickJudgeDetailOp(context.config));
      return true;
    case '#DST_NOTE2':
      state.settings.missedNoteY = integer(row[1]);
      return true;
    case '#DST_NOTE_EXPANSION_RATE':
      state.settings.noteExpansion = { w: integer(row[1]), h: integer(row[2]) };
      return true;
    case '#FINISHMARGIN':
      state.settings.finishMargin = Math.max(0, integer(row[1]));
      return true;
    case '#JUDGETIMER':
      state.settings.judgeTimer = integer(row[1]);
      return true;
    default:
      return false;
  }
}

function readImageSetCommand(context: ParseContext, command: string, row: string[]): boolean {
  const state = context.beatoraja;
  switch (command) {
    case '#IMAGESET': {
      // #IMAGESET,(NULL),gr,x,y,w,h,divx,divy. A row without its picture takes no number.
      const cells = parseSource(row);
      if (imageRectOf(context, cells) !== undefined) state.cells.push(cells);
      return true;
    }
    case '#SRC_IMAGESET': {
      // #SRC_IMAGESET,cycle,timer,ref,count,set,set,...
      const cycle = Math.max(0, integer(row[1]));
      const timer = Math.max(0, integer(row[2]));
      const count = Math.min(Math.max(0, integer(row[4])), Math.max(row.length - 5, IMAGE_SET_COLUMNS));
      const cells = Array.from({ length: count }, (_, index) => {
        const source = state.cells[integer(row[5 + index])];
        return source === undefined ? undefined : { ...source, cycle, timer };
      });
      state.openImageSet = { cells, ref: integer(row[3]), destinations: [] };
      state.imageSets.push(state.openImageSet);
      return true;
    }
    case '#SRC_IMAGE':
      state.openImageSet = undefined;
      return false;
    case '#DST_IMAGE':
      if (state.openImageSet === undefined) return false;
      appendDestinationKeyframe(state.openImageSet.destinations, normalizeSize(row), context);
      return true;
    default:
      return false;
  }
}

/** The set columns beatoraja reads of a `#SRC_IMAGESET`; one the row leaves out is set 0. */
const IMAGE_SET_COLUMNS = 17;

/** A slider or a bar of a number's own: the type column holds the number's id, and the next columns its range. */
function readNumberRangeCommand(context: ParseContext, command: string, row: string[]): boolean {
  if (command === '#SRC_SLIDER_REFNUMBER') {
    // #SRC_SLIDER_REFNUMBER,(NULL),gr,x,y,w,h,divx,divy,cycle,timer,muki,range,number,disable,min,max
    context.sliderSources.push({
      source: parseSource(row),
      muki: parseSliderMuki(row[11]),
      range: Math.max(0, integer(row[12])),
      type: NO_TYPE,
      disabled: true,
      numberRange: { num: integer(row[13]), min: integer(row[15]), max: integer(row[16]) },
    });
    context.sliderDstGroups.push([]);
    return true;
  }
  if (command === '#SRC_BARGRAPH_REFNUMBER') {
    // #SRC_BARGRAPH_REFNUMBER,(NULL),gr,x,y,w,h,divx,divy,cycle,timer,number,muki,min,max
    context.bargraphSources.push({
      source: parseSource(row),
      type: NO_TYPE,
      muki: parseBarGraphMuki(row[12]),
      numberRange: { num: integer(row[11]), min: integer(row[13]), max: integer(row[14]) },
    });
    context.bargraphDstGroups.push([]);
    return true;
  }
  return false;
}

/** The type of a slider or a bar that follows a number: none of LR2's. */
const NO_TYPE = -1;

function readLaneCoverCommand(context: ParseContext, command: string, row: string[]): boolean {
  const { covers } = context.beatoraja;
  if (command === '#SRC_HIDDEN' || command === '#SRC_LIFT') {
    // #SRC_HIDDEN,(NULL),gr,x,y,w,h,divx,divy,cycle,timer,disappear_line,line_follows_lift
    const line = integer(row[11]);
    const follows = row[12]?.trim() ?? '';
    covers.push({
      source: parseSource(row),
      disappearLine: line > 0 ? line : undefined,
      lineFollowsLift: follows === '' || integer(follows) !== 0,
      destinations: [],
    });
    return true;
  }
  if (command === '#DST_HIDDEN' || command === '#DST_LIFT') {
    // beatoraja keeps one cover at a time, whichever of the two its source was; the destination tells which offsets it
    // follows.
    const cover = covers.at(-1);
    if (cover !== undefined) {
      cover.kind ??= command === '#DST_HIDDEN' ? 'hidden' : 'lift';
      appendDestinationKeyframe(cover.destinations, normalizeSize(row), context);
    }
    return true;
  }
  return false;
}

const CHARACTER_MOTIONS = 10;
const CHARACTER_STILLS = 5;

function readCharacterCommand(context: ParseContext, command: string, row: string[], expandPath: ExpandPath): boolean {
  const state = context.beatoraja;
  switch (command) {
    case '#DST_PM_CHARA_1P':
    case '#DST_PM_CHARA_2P': {
      // #DST_PM_CHARA_1P,x,y,w,h,color,offset,path
      const destinations: LR2DestinationRect[] = [];
      appendDestinationKeyframe(destinations, characterRow(command, row, { offset: row[6] }), context);
      const side = command === '#DST_PM_CHARA_2P' ? '2P' : '1P';
      const path = expandPath(row[7] ?? '');
      state.characters.push({ kind: 'play', path, color: characterColor(row[5]), side, type: 0, destinations });
      return true;
    }
    case '#DST_PM_CHARA_ANIMATION': {
      // #DST_PM_CHARA_ANIMATION,x,y,w,h,color,motion,timer,op1,op2,op3,offset,path
      const type = integer(row[6]);
      if (type < 0 || type >= CHARACTER_MOTIONS) return true;
      const destinations: LR2DestinationRect[] = [];
      const placed = characterRow(command, row, { timer: row[7], ops: row.slice(8, 11), offset: row[11] });
      appendDestinationKeyframe(destinations, placed, context);
      const path = expandPath(row[12] ?? '');
      state.characters.push({ kind: 'motion', path, color: characterColor(row[5]), side: '1P', type, destinations });
      return true;
    }
    case '#SRC_PM_CHARA_IMAGE': {
      // #SRC_PM_CHARA_IMAGE,color,type,path
      const type = integer(row[2]);
      state.openStill = undefined;
      if (type < 0 || type >= CHARACTER_STILLS) return true;
      const path = expandPath(row[3] ?? '');
      state.openStill = { kind: 'still', path, color: characterColor(row[1]), side: '1P', type, destinations: [] };
      state.characters.push(state.openStill);
      return true;
    }
    case '#DST_PM_CHARA_IMAGE':
      if (state.openStill !== undefined) {
        appendDestinationKeyframe(state.openStill.destinations, normalizeSize(row), context);
      }
      return true;
    default:
      return false;
  }
}

function characterColor(value: string | undefined): 1 | 2 {
  return integer(value) === 2 ? 2 : 1;
}

/** A character's place written as the `#DST_*` row of a picture that never moves. */
function characterRow(
  command: string,
  row: readonly string[],
  { timer = '', ops = [], offset = '' }: { timer?: string; ops?: readonly string[]; offset?: string },
): string[] {
  const place = [row[1] ?? '', row[2] ?? '', row[3] ?? '', row[4] ?? ''];
  const look = ['0', '255', '255', '255', '255', '1', '0', '0', '0', '0'];
  return normalizeSize([command, '', '0', ...place, ...look, timer, ops[0] ?? '', ops[1] ?? '', ops[2] ?? '', offset]);
}

/** The first `#SRC_LINE` index past the measure lines', and how many follow: tempo, stop and time, by side. */
const FIRST_GUIDE_LINE = 2;
const GUIDE_LINE_COUNT = 6;

function readGuideLineCommand(context: ParseContext, command: string, row: string[]): boolean {
  if (command !== '#SRC_LINE' && command !== '#DST_LINE') return false;
  const state = context.beatoraja;
  const index = integer(row[1]);
  const slot = indexedSlot(state.guideLines, index - FIRST_GUIDE_LINE, GUIDE_LINE_COUNT);
  if (command === '#SRC_LINE') {
    if (slot !== undefined) slot.source = parseSource(row);
    return slot !== undefined;
  }
  const source = slot?.source ?? context.measureLines[index]?.source;
  if (source !== undefined) state.lineRows[index % 2 === 0 ? 0 : 1] = row;
  if (slot?.source !== undefined) appendDestinationKeyframe(slot.destinations, normalizeSize(row), context);
  return slot !== undefined;
}

/** How beatoraja draws the lines a skin leaves out: so many times the last line's height, in a colour of its own. */
const DEFAULT_GUIDE_LINES = [
  { height: 2, color: [0, 192, 0] },
  { height: 2, color: [192, 192, 0] },
  { height: 1, color: [64, 192, 192] },
] as const;

/** Adds the tempo, stop and time lines a side has a measure line for but no line of its own. */
export function addDefaultGuideLines(context: ParseContext): void {
  const { guideLines, lineRows } = context.beatoraja;
  DEFAULT_GUIDE_LINES.forEach(({ height, color }, kind) => {
    for (const side of [0, 1] as const) {
      const row = lineRows[side];
      const slot = indexedSlot(guideLines, kind * 2 + side, GUIDE_LINE_COUNT)!;
      if (slot.source !== undefined || row === undefined || context.measureLines[side]?.source === undefined) continue;
      const placed = normalizeSize(row);
      const bottom = integer(placed[4]) + integer(placed[6]);
      const tall = integer(placed[6]) * height;
      placed[4] = String(bottom - tall);
      placed[6] = String(tall);
      placed.splice(8, 4, '255', ...color.map(String));
      slot.source = { gr: LR2_GR.WHITE, x: 0, y: 0, w: 1, h: 1, divx: 1, divy: 1, cycle: 0, timer: 0 };
      appendDestinationKeyframe(slot.destinations, placed, context);
    }
  });
}

/** beatoraja turns a negative width or height into a positive one from the other edge, for these commands. */
function normalizeSize(row: readonly string[]): string[] {
  const normalized = Array.from(row, (column) => column ?? '');
  for (const [position, size] of [
    [3, 5],
    [4, 6],
  ] as const) {
    const length = integer(row[size]);
    if (length >= 0) continue;
    normalized[position] = String(integer(row[position]) + length);
    normalized[size] = String(-length);
  }
  return normalized;
}

/** The rows read above as the skin's elements. */
export function createDialectElements(context: ParseContext, playSkin: boolean): LR2DialectElements {
  const state = context.beatoraja;
  return {
    imageSets: createImageSetElements(context),
    covers: createLaneCoverElements(context),
    characters: state.characters.flatMap(({ destinations, ...character }) => {
      const placement = placementOf(context, destinations);
      return placement === undefined || character.path === '' ? [] : [{ ...character, ...placement }];
    }),
    guideLines: slotElements(
      context,
      state.guideLines,
      (source) => source,
      (_entry, source, placement, index): LR2GuideLineElement => ({
        kind: GUIDE_LINE_KINDS[index >> 1]!,
        index: index % 2,
        source,
        ...placement,
      }),
    ),
    ...state.settings,
    builtInOptions: listBuiltInPlayOptions(state.removedOptions, playSkin),
  };
}

const GUIDE_LINE_KINDS: readonly LR2GuideLineElement['kind'][] = ['bpm', 'stop', 'time'];

function createImageSetElements(context: ParseContext): LR2ImageSetElement[] {
  return context.beatoraja.imageSets.flatMap(({ cells, ref, destinations }) => {
    const placement = placementOf(context, destinations);
    if (placement === undefined || cells.length === 0) return [];
    const sources = cells.map((cell) => (cell === undefined ? undefined : imageRectOf(context, cell)));
    return [{ sources, ref, ...placement }];
  });
}

function createLaneCoverElements(context: ParseContext): LR2LaneCoverElement[] {
  return context.beatoraja.covers.flatMap(({ source: cell, disappearLine, lineFollowsLift, kind, destinations }) => {
    const placement = placementOf(context, destinations);
    const source = placement === undefined ? undefined : imageRectOf(context, cell);
    if (placement === undefined || source === undefined || kind === undefined) return [];
    return [{ kind, source, ...placement, ...(disappearLine !== undefined ? { disappearLine } : {}), lineFollowsLift }];
  });
}
