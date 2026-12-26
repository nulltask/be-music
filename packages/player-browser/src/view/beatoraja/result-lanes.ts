/**
 * The assigned lanes of a beatoraja result skin (images 450-469): which of the chart's lanes each key played, as the
 * play's replay recorded it.
 */

import { getPlayModeLayouts } from '@be-music/chart-model';
import { resolveReplayArrangedNotes, type BeMusicReplay } from '@be-music/player-engine/replay';
import { playResultRun, type PlayResult } from '@be-music/player-scene-model';
import { resolveBeatorajaAssignedLane, type BeatorajaLaneMove } from '@be-music/skin-beatoraja/scene';
import { resolveLaneMoves } from './play/lane-moves.ts';

const PLAY_VARIANTS = ['5', '7', '9', '10', '14'] as const;

const REPLAY_MOVES = new WeakMap<BeMusicReplay, readonly BeatorajaLaneMove[]>();

/** The key mode a replay was played in, a BATTLE's sides included, by the label it recorded. */
function replayPlayVariant({ laneMode }: BeMusicReplay['chart']): (typeof PLAY_VARIANTS)[number] | undefined {
  return PLAY_VARIANTS.find((variant) => getPlayModeLayouts(variant).some(({ label }) => label === laneMode));
}

/**
 * Where the lane options of a recorded play took the chart's lanes. None after 7 TO 9, whose keys are not the chart's,
 * and none for an older replay played back, which did not record the lanes the notes came from.
 */
function replayLaneMoves(
  replay: BeMusicReplay,
  playVariant: (typeof PLAY_VARIANTS)[number],
  playedBack: boolean,
): readonly BeatorajaLaneMove[] {
  const kept = REPLAY_MOVES.get(replay);
  if (kept !== undefined) return kept;
  const notes = resolveReplayArrangedNotes(replay.chart);
  const recorded = !playedBack || notes.some(({ sourceChannel }) => sourceChannel !== undefined);
  const moves =
    replay.play.sevenToNineApplied === true || !recorded
      ? []
      : resolveLaneMoves(
          notes.map(({ channel, sourceChannel }) => ({ channel, event: { channel: sourceChannel ?? channel } })),
          playVariant,
          replay.play.dpFlip === true,
        );
  REPLAY_MOVES.set(replay, moves);
  return moves;
}

/**
 * The image of an assigned lane on a result, 0 on a course's and without a replay (`MusicResult` alone reads them);
 * `undefined` for another id.
 */
export function resolveResultAssignedLane(id: number, result: PlayResult): number | undefined {
  const { replay } = result;
  const playVariant = replay !== undefined ? replayPlayVariant(replay.chart) : undefined;
  if (replay === undefined || playVariant === undefined || playResultRun(result) === 'course') {
    return resolveBeatorajaAssignedLane(id, { playVariant: '', moves: () => [] });
  }
  const { p1, p2 } = replay.play.randomLane ?? {};
  return resolveBeatorajaAssignedLane(id, {
    playVariant,
    playOptions: {
      ...(p1 !== undefined ? { random1P: p1 as NonNullable<PlayResult['playOptions']>['random1P'] } : {}),
      ...(p2 !== undefined ? { random2P: p2 as NonNullable<PlayResult['playOptions']>['random2P'] } : {}),
    },
    moves: () => replayLaneMoves(replay, playVariant, result.fromReplay === true),
  });
}
