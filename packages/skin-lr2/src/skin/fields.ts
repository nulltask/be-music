import { LR2_BAR_BODY } from '../ids/bar.ts';
import { parseOffsetIds } from './offset-ids.ts';
import type { ParseContext, SourceRect } from './parse-context.ts';
import type {
  LR2BarBodyKind,
  LR2BarGraphMuki,
  LR2DestinationRect,
  LR2NumberAlignment,
  LR2SliderMuki,
  LR2TextAlignment,
} from './types.ts';

export function clampColorByte(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(255, Math.max(0, Math.trunc(value)));
}

export function parseSource(row: string[]): SourceRect {
  return {
    gr: toNumber(row[2], 0),
    // LR2 reads a corner before the image as its edge, and a negative size (`-1`) as the whole image's.
    x: Math.max(0, Math.trunc(toNumber(row[3], 0))),
    y: Math.max(0, Math.trunc(toNumber(row[4], 0))),
    w: Math.trunc(toNumber(row[5], 0)),
    h: Math.trunc(toNumber(row[6], 0)),
    // LR2 frequently sets divx/divy=0 to mean "treat as 1" (single cell).
    divx: Math.max(1, Math.trunc(toNumber(row[7], 1)) || 1),
    divy: Math.max(1, Math.trunc(toNumber(row[8], 1)) || 1),
    cycle: Math.max(0, Math.trunc(toNumber(row[9], 0))),
    timer: Math.max(0, Math.trunc(toNumber(row[10], 0))),
  };
}

export function parseDestination(row: string[]): LR2DestinationRect {
  // #DST_*,(NULL),time,x,y,w,h,acc,a,r,g,b,blend,filter,angle,center,loop,timer,op1,op2,op3 row index: 0 1 2 3 4 5 6 7
  // 8 9 10 11 12 13 14 15 16 17 18 19 20 (row[0] is the command itself when split by parseRow.)
  const ops = [toNumber(row[18], 0), toNumber(row[19], 0), toNumber(row[20], 0)].filter(
    (op) => Number.isFinite(op) && op !== 0,
  );
  // LR2 keyframes commonly leave the trailing fields blank past the first row (e.g. `#DST_IMAGE,0,1500,...,,,,,`). An
  // empty field for `timer` should be treated as "keep the first keyframe's control", not as `timer=0` -- this is what
  // kept things like the "STAGE FAILED" plate (timer=3 on the first keyframe) drawing during gameplay. Use -1 here as a
  // sentinel and let the DST-list builder normalize the element-wide controls.
  const timerRaw = row[17];
  const timerProvided = typeof timerRaw === 'string' && timerRaw.trim() !== '';
  const timer = timerProvided ? Math.max(0, Math.trunc(toNumber(timerRaw, 0))) : -1;
  return {
    // LR2 keeps every column but the angle as a whole number.
    time: Math.max(0, Math.trunc(toNumber(row[2], 0))),
    x: Math.trunc(toNumber(row[3], 0)),
    y: Math.trunc(toNumber(row[4], 0)),
    w: Math.trunc(toNumber(row[5], 0)),
    h: Math.trunc(toNumber(row[6], 0)),
    acc: Math.max(0, Math.min(3, Math.trunc(toNumber(row[7], 0)))),
    alpha: Math.max(0, Math.min(1, toNumber(row[8], 255) / 255)),
    r: clampColorByte(toNumber(row[9], 255)),
    g: clampColorByte(toNumber(row[10], 255)),
    b: clampColorByte(toNumber(row[11], 255)),
    blend: Math.max(0, Math.trunc(toNumber(row[12], 0))),
    filter: Math.max(0, Math.trunc(toNumber(row[13], 0))),
    angle: toNumber(row[14], 0),
    center: Math.max(0, Math.trunc(toNumber(row[15], 0))),
    loop: Math.trunc(toNumber(row[16], 0)),
    timer,
    ops,
    op4: Math.trunc(toNumber(row[21], 0)),
  };
}

/**
 * Append geometry keyframes while retaining the first row's element-wide controls (OpenLR2 ReadDST). The first row also
 * gives the element its place in the drawing order.
 */
export function appendDestinationKeyframe(group: LR2DestinationRect[], row: string[], context: ParseContext): void {
  const dst = parseDestination(row);
  const first = group[0];
  if (context.dialect === 'beatoraja') {
    // The offsets are the element's too, from the first row that names any.
    const offsets = first?.offsets ?? parseOffsetIds(row);
    if (offsets !== undefined) for (const keyframe of [...group, dst]) keyframe.offsets = offsets;
    // beatoraja turns the same angle the other way around.
    if (dst.angle !== 0) dst.angle = -dst.angle;
  }
  if (first) {
    dst.timer = first.timer;
    dst.loop = first.loop;
    dst.ops = first.ops;
    dst.op4 = first.op4;
  } else {
    if (dst.timer === -1) {
      dst.timer = 0;
    }
    context.destinationOrders.set(group, context.nextDeclarationOrder++);
  }
  if (context.dialect === 'beatoraja') {
    // The filter is the whole element's, from the first row that has one (`SkinObject.setDestination`).
    const filter = first?.filter === undefined || first.filter === 0 ? dst.filter : first.filter;
    for (const keyframe of [...group, dst]) keyframe.filter = filter;
  }
  group.push(dst);
  // Feed the right-bottom corner into the canvas auto-detector's sample set. We skip entries with negative `x` or
  // `y` (animation slide-in / slide-out start points authored off-screen) so the detector's percentile is dominated
  // by ON-screen authored geometry. Entries with zero width / height also drop out — they don't render anything
  // and add noise at the origin.
  if (dst.x >= 0 && dst.y >= 0 && dst.w > 0 && dst.h > 0) {
    context.observedDstCorners.push([dst.x + dst.w, dst.y + dst.h]);
    if (dst.x === 0 && dst.y === 0) context.observedOriginSizes.push([dst.w, dst.h]);
  }
}

export function parseNumberAlignment(value: string | undefined): LR2NumberAlignment {
  switch (toNumber(value, 0)) {
    case 1:
      return 'left';
    case 2:
      return 'center';
    default:
      return 'right';
  }
}

// LR2 NOWCOMBO_1P alignment. The spec says 0=left/1=center/2=right but matching the LR2 reference video visually
// requires NUMBER's encoding (0=right, 1=left, 2=center) — for the LR2 default 7-keys skin (`align=1`) the combo digits
// sit IMMEDIATELY to the right of the judgement plate (left-aligned at the relative x), not centered on it.
export function parseNowComboAlignment(value: string | undefined): LR2NumberAlignment {
  switch (toNumber(value, 0)) {
    case 1:
      return 'left';
    case 2:
      return 'center';
    default:
      return 'right';
  }
}

/** LR2 SRC_TEXT alignment: 0=left, 1=center, 2=right. */
export function parseTextAlignment(value: string | undefined): LR2TextAlignment {
  switch (toNumber(value, 0)) {
    case 1:
      return 'center';
    case 2:
      return 'right';
    default:
      return 'left';
  }
}

/** LR2 SRC_BARGRAPH `muki`: 0=horizontal, 1=vertical. */
export function parseBarGraphMuki(value: string | undefined): LR2BarGraphMuki {
  return toNumber(value, 0) === 1 ? 'vertical' : 'horizontal';
}

/** LR2 SRC_SLIDER `muki`, the way the knob moves as its value grows: 0=up, 1=right, 2=down, 3=left. */
export function parseSliderMuki(value: string | undefined): LR2SliderMuki {
  switch (toNumber(value, 0)) {
    case 1:
      return 'right';
    case 2:
      return 'down';
    case 3:
      return 'left';
    default:
      return 'up';
  }
}

export function parseBarBodyKind(value: string | undefined): LR2BarBodyKind | undefined {
  switch (Math.trunc(toNumber(value, -1))) {
    case LR2_BAR_BODY.SONG:
      return 'song';
    case LR2_BAR_BODY.FOLDER:
      return 'folder';
    case LR2_BAR_BODY.CUSTOM_FOLDER:
      return 'customFolder';
    case LR2_BAR_BODY.NEW_SONG_FOLDER:
      return 'newSongFolder';
    case LR2_BAR_BODY.RIVAL_FOLDER:
      return 'rivalFolder';
    case LR2_BAR_BODY.RIVAL_SONG:
      return 'rivalSong';
    case LR2_BAR_BODY.COURSE_FOLDER:
      return 'courseFolder';
    case LR2_BAR_BODY.COURSE_CREATE:
      return 'courseCreate';
    case LR2_BAR_BODY.COURSE:
      return 'course';
    case LR2_BAR_BODY.RANDOM_COURSE:
      return 'randomCourse';
    default:
      return undefined;
  }
}

export function toNumber(value: string | undefined, fallback: number): number {
  // LR2 reads `!160` as -160 in every column: a draw condition turned around.
  const negated = value?.startsWith('!') === true;
  const number = Number.parseFloat(negated ? value.slice(1) : (value ?? ''));
  if (!Number.isFinite(number)) return fallback;
  return negated && number !== 0 ? -number : number;
}
