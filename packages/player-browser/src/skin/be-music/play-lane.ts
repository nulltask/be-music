import type { ChartPlayVariant } from '@be-music/chart-model';
import { resolveLR2LaneIndex } from '@be-music/player-engine/lanes';
import type { PlaySide } from '@be-music/player-scene-model';
import { resolveBeMusicLaneKind, resolveLaneSide, type BeMusicLaneKind } from '@be-music/player-skin-sdk';

/** What a play's lanes are told apart by: its play variant and, in a nanasi pedal chart, the pedal's channel. */
export interface PlayLaneModel {
  readonly chartPlayVariant: ChartPlayVariant;
  readonly footPedalChannel?: string;
}

/** The lane kind a Be-Music Skin draws `channel` as. `laneIndex` is its LR2 lane index, when the caller has it. */
export function resolvePlayLaneKind(
  play: PlayLaneModel,
  channel: string,
  laneIndex: number = resolveLR2LaneIndex(channel, play.chartPlayVariant),
): BeMusicLaneKind {
  return resolveBeMusicLaneKind(channel, laneIndex, play.chartPlayVariant, play.footPedalChannel);
}

/** The play side `channel` is judged and laid out on. */
export function resolvePlayLaneSide(play: PlayLaneModel, channel: string | undefined): PlaySide {
  return resolveLaneSide(channel, play.chartPlayVariant, play.footPedalChannel);
}
