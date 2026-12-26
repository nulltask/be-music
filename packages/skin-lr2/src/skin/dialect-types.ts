/** The elements and header entries only a skin of beatoraja's dialect has (`LR2Skin.dialect`). */

import type { LR2DestinationRect, LR2ImageRect } from './types.ts';

/** Where a dialect element stands; see `LR2ImageElement`. */
interface DialectPlacement {
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  /** See `LR2ImageElement.declarationOrder`. */
  declarationOrder: number;
}

/** One `#CUSTOMOFFSET`: an offset the player can set, and which of its values the skin offers. */
export interface LR2CustomOffset {
  name: string;
  /** The id destinations name it by, 1-199. */
  id: number;
  x: boolean;
  y: boolean;
  w: boolean;
  h: boolean;
  r: boolean;
  a: boolean;
}

/** An option beatoraja adds to a play skin of its dialect: BGA Size, Ghost, Score Graph and Judge Detail. */
export type LR2BuiltInPlayOption = 'bgaSize' | 'ghost' | 'scoreGraph' | 'judgeDetail';

/** `#SRC_IMAGESET`: one picture of several, picked by the value of a button or number id. */
export interface LR2ImageSetElement extends DialectPlacement {
  /** The pictures by value, each with the set's cycle and timer; `undefined` for one the skin does not have. */
  sources: (LR2ImageRect | undefined)[];
  /** The id whose value picks the picture. */
  ref: number;
}

/** Which number a `#SRC_SLIDER_REFNUMBER` or `#SRC_BARGRAPH_REFNUMBER` follows, and the values of its two ends. */
export interface LR2NumberRange {
  num: number;
  min: number;
  max: number;
}

/** `#SRC_HIDDEN` or `#SRC_LIFT`: the picture of the HIDDEN+ or LIFT cover. */
export interface LR2LaneCoverElement extends DialectPlacement {
  kind: 'hidden' | 'lift';
  source: LR2ImageRect;
  /** The y the cover is cut off below; absent when it shows whole. */
  disappearLine?: number;
  /** The line rises with LIFT. */
  lineFollowsLift: boolean;
}

/** How a PMS character is shown: playing its motions, one motion alone, or one of its still pictures. */
export type LR2CharacterKind = 'play' | 'motion' | 'still';

/**
 * A PMS character: `#DST_PM_CHARA_1P` / `_2P` (`play`), `#DST_PM_CHARA_ANIMATION` (`motion`) and `#SRC_PM_CHARA_IMAGE`
 * (`still`).
 */
export interface LR2CharacterElement extends DialectPlacement {
  kind: LR2CharacterKind;
  /** The `.chp`, or the folder that holds it. */
  path: string;
  /** Which of the character's two palettes it wears. */
  color: 1 | 2;
  /** `play`: the side whose judgments it plays to. */
  side: '1P' | '2P';
  /** `motion`: the motion, 0-9. `still`: the picture, 0-4. */
  type: number;
}

/** `#SRC_LINE` 2-7: the lines beatoraja draws at tempo changes, stops and seconds, by side. */
export interface LR2GuideLineElement extends DialectPlacement {
  kind: 'bpm' | 'stop' | 'time';
  /** Side: 0 = 1P, 1 = 2P. */
  index: number;
  source: LR2ImageRect;
}

/** What only beatoraja's reader of LR2 skins knows of a skin, on one of its dialect. */
export interface LR2DialectElements {
  imageSets: LR2ImageSetElement[];
  covers: LR2LaneCoverElement[];
  characters: LR2CharacterElement[];
  guideLines: LR2GuideLineElement[];
  /** `#DST_NOTE2`: the y a missed note falls to, below the judgement line; it stays there. Absent, none falls. */
  missedNoteY?: number;
  /** `#DST_NOTE_EXPANSION_RATE`: how large a note grows on each beat, in percent. */
  noteExpansion?: { w: number; h: number };
  /** `#FINISHMARGIN`: ms between the end of the chart and the fade-out. */
  finishMargin?: number;
  /** `#JUDGETIMER`: the worst judgment that still sets a bomb off (0 PERFECT, 1 GREAT, 2 GOOD, 3 BAD). */
  judgeTimer?: number;
  /** beatoraja's own options, less those `#CUSTOMOPTION_ADDITION_SETTING` takes away; none outside a play skin. */
  builtInOptions: LR2BuiltInPlayOption[];
}
