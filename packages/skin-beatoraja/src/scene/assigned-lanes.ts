import { optionValueName } from '@be-music/player-engine/ruleset';
import type { PlayOptions } from '@be-music/player-scene-model';

// `IntegerPropertyFactory.IndexType`: `assigned_lane_1p_key1` (450) … `key9` (458) and `_scratch` (459), and for 2P 460
// … 466 and 469.
const ASSIGNED_1P = 450;
const ASSIGNED_2P = 460;
const ASSIGNED_KEYS: Readonly<Record<1 | 2, number>> = { 1: 9, 2: 7 };
const ASSIGNED_SCRATCH = 9;

/** The keys on each side of a play variant, and whether the side has a scratch lane. */
const SIDE_LANES: Readonly<
  Record<string, { readonly keys: number; readonly scratch: boolean; readonly sides: 1 | 2 }>
> = {
  '5': { keys: 5, scratch: true, sides: 1 },
  '7': { keys: 7, scratch: true, sides: 1 },
  '10': { keys: 5, scratch: true, sides: 2 },
  '14': { keys: 7, scratch: true, sides: 2 },
  '9': { keys: 9, scratch: false, sides: 1 },
};

/** The lane options that move whole lanes, whose arrangement beatoraja shows; RANDOM-EX moves the scratch as well. */
const SHOWN_LANE_OPTIONS: ReadonlySet<string> = new Set(['RANDOM', 'R-RANDOM', 'RANDOM-EX']);

/** Where a note went: its side, the lane it is played on and the one the chart has it on (0 the scratch, 1 up the keys). */
export interface BeatorajaLaneMove {
  readonly side: 1 | 2;
  readonly from: number;
  readonly to: number;
}

/** What the assigned lanes read. */
export interface BeatorajaAssignedLaneInput {
  readonly playVariant: string;
  readonly playOptions?: Partial<Pick<PlayOptions, 'random1P' | 'random2P'>>;
  /** The play's notes as moves. Read only while a lane option moves whole lanes. */
  readonly moves: () => Iterable<BeatorajaLaneMove>;
}

/** The lane each lane of a side got its notes from. The one lane left without notes gets the one lane left over. */
function sourceLanes(side: 1 | 2, lanes: readonly number[], moves: Iterable<BeatorajaLaneMove>): Map<number, number> {
  const sources = new Map<number, number>();
  for (const move of moves) {
    if (move.side === side && !sources.has(move.to)) sources.set(move.to, move.from);
  }
  const open = lanes.filter((lane) => !sources.has(lane));
  if (open.length === 1) {
    const taken = new Set(sources.values());
    const left = lanes.find((lane) => !taken.has(lane));
    if (left !== undefined) sources.set(open[0]!, left);
  }
  return sources;
}

/**
 * The images of a key's assigned lane (450-459, 460-466 and 469): while RANDOM, R-RANDOM or RANDOM-EX is on, the number
 * of the chart's lane whose notes the key plays, the scratch counting after the keys; 0 without one of them, for a key
 * the mode lacks, and for a lane no note tells of. The scratch shows one only under RANDOM-EX. `undefined` for another
 * id.
 */
export function resolveBeatorajaAssignedLane(id: number, input: BeatorajaAssignedLaneInput): number | undefined {
  const side = id >= ASSIGNED_2P ? 2 : 1;
  const slot = id - (side === 2 ? ASSIGNED_2P : ASSIGNED_1P);
  if (slot < 0 || slot > ASSIGNED_SCRATCH || (slot !== ASSIGNED_SCRATCH && slot >= ASSIGNED_KEYS[side]))
    return undefined;
  const layout = SIDE_LANES[input.playVariant];
  const option = optionValueName(input.playOptions?.[side === 2 ? 'random2P' : 'random1P'] ?? 'OFF');
  if (layout === undefined || side > layout.sides || !SHOWN_LANE_OPTIONS.has(option)) return 0;
  const scratch = slot === ASSIGNED_SCRATCH;
  const withScratch = option === 'RANDOM-EX' && layout.scratch;
  if (scratch ? !withScratch : slot >= layout.keys) return 0;
  const lanes = Array.from(
    { length: layout.keys + (withScratch ? 1 : 0) },
    (_, index) => index + (withScratch ? 0 : 1),
  );
  const source = sourceLanes(side, lanes, input.moves()).get(scratch ? 0 : slot + 1);
  return source === undefined ? 0 : source === 0 ? layout.keys + 1 : source;
}
