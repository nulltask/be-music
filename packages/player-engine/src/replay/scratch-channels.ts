import { PLAY_MODE_LAYOUTS } from '@be-music/chart-model';

/** The lanes of each layout that the play-mode table marks `scratch`, by the label a replay names the layout with. */
const SCRATCH_CHANNELS_BY_LANE_MODE: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.values(PLAY_MODE_LAYOUTS).map(({ label, lanes }) => [
    label,
    new Set(lanes.filter((lane) => lane.kind === 'scratch').map((lane) => lane.channel)),
  ]),
);

/**
 * The scratch lanes of a recorded lane mode (`ReplayChart.laneMode`), the same set the engine binds as scratch: those
 * of the layout it names, and of 7 KEY for FOOTPEDAL, which is no layout of the table.
 */
export function resolveScratchChannels(laneMode: string): ReadonlySet<string> {
  return (
    SCRATCH_CHANNELS_BY_LANE_MODE.get(laneMode) ?? SCRATCH_CHANNELS_BY_LANE_MODE.get(PLAY_MODE_LAYOUTS['7'].label)!
  );
}
