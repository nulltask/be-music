import type { ChartPlayVariant } from '@be-music/chart-model';
import type { FallbackLaneLayoutRect } from './lane-geometry.ts';
import type { BeMusicRect, BeMusicSide, BeMusicStage, GameplayLayoutMode } from './types.ts';

/**
 * Whether a single-play chart can be played on the 2P side: the 5 / 7 KEY modes in the standard landscape layout. The
 * 2P side moves the lanes to the right of the stage with the scratch on their right, and the panels to the left. Double
 * play, two players, 9 KEY, the keyboard modes, the touch layout and portrait stages keep their own arrangement.
 */
export function supportsPlaySide(
  playVariant: ChartPlayVariant | undefined,
  mode: GameplayLayoutMode = 'standard',
  twoPlayer = false,
): boolean {
  return (playVariant === '5' || playVariant === '7') && mode === 'standard' && !twoPlayer;
}

/** `rect` reflected across the vertical centre line of a stage `stageWidth` wide. */
export function mirrorRect<T extends Pick<BeMusicRect, 'x' | 'w'>>(rect: T, stageWidth: number): T {
  return { ...rect, x: stageWidth - rect.x - rect.w };
}

/**
 * The single-play lanes of `lanes` (laid out for the 1P side, from `left` to `right`) moved to the 2P side of a stage
 * `stageWidth` wide: the bank is reflected across the stage's centre and the scratch goes to its right edge, while the
 * keys keep their left-to-right order, as the 2P side of a cabinet has them. A foot pedal's lane goes to the left edge.
 */
export function placeLanesOn2PSide<T extends Pick<FallbackLaneLayoutRect, 'x' | 'w' | 'isScratch' | 'isPedal'>>(
  lanes: readonly T[],
  left: number,
  right: number,
  stageWidth: number,
): { lanes: T[]; left: number; right: number } {
  const keys = lanes.filter((lane) => !lane.isScratch && !lane.isPedal);
  const keysLeft = keys.length > 0 ? Math.min(...keys.map((lane) => lane.x)) : left;
  const keysRight = keys.length > 0 ? Math.max(...keys.map((lane) => lane.x + lane.w)) : right;
  const shift = stageWidth - keysRight - keysLeft;
  return {
    lanes: lanes.map((lane) =>
      lane.isScratch || lane.isPedal ? mirrorRect(lane, stageWidth) : { ...lane, x: lane.x + shift },
    ),
    left: stageWidth - right,
    right: stageWidth - left,
  };
}

/**
 * The BGA rect `stage` gives lanes from `left` to `right` on `playSide`. On the 2P side it is the rect the stage gives
 * the 1P side's lanes, reflected, so it sits left of the lanes.
 */
export function resolvePlaySideBGARect(
  stage: Pick<BeMusicStage, 'width' | 'resolveBGARect'>,
  left: number,
  right: number,
  twoPlayer: boolean | undefined,
  playSide: BeMusicSide | undefined,
): BeMusicRect {
  if (playSide !== '2P') return stage.resolveBGARect(right, left, twoPlayer);
  return mirrorRect(stage.resolveBGARect(stage.width - left, stage.width - right, twoPlayer), stage.width);
}
