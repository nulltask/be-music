import type { BeMusicReplay } from '../replay/format.ts';
import { resolveReplayViewAt } from '../replay/view.ts';
import { compareClearLamps, type ClearLamp } from '../ruleset/clear-lamp.ts';
import { gaugePickType } from '../ruleset/gauge-type.ts';
import { splitOptionSource } from '../ruleset/option-source.ts';

/** LR2's gauge options in its own order, another source's gauge beside the one of LR2's it is nearest to. */
const LR2_GAUGE_BITS: Readonly<Record<string, number>> = {
  GROOVE: 0,
  HARD: 1,
  'EX-HARD': 1,
  DEATH: 2,
  'DEATH-CORRECTED': 2,
  'EX-DEATH': 2,
  EASY: 3,
  'ASSIST-EASY': 3,
  'P-ATTACK': 4,
  'G-ATTACK': 5,
};

/** LR2's lane arrangements in its own order. An arrangement LR2 does not have sets no bit. */
const LR2_RANDOM_NAMES: readonly string[] = ['OFF', 'MIRROR', 'RANDOM', 'S-RANDOM', 'SCATTER', 'CONVERGE'];

const EASY_BIT = 1 << 3;
const RANDOM_SHIFT = 8;
const LANE_COVER_SHIFT = 16;
const AUTO_SCRATCH_BIT = 1 << 24;

/** What a replay records of the options {@link resolveLR2ClearOptions} reads. */
export type LR2ClearOptionsReplay = {
  readonly play: Pick<
    BeMusicReplay['play'],
    'gauge' | 'randomLane' | 'autoScratch' | 'autoScratch1P' | 'autoScratch2P' | 'view' | 'viewChanges'
  >;
};

/**
 * The options a play cleared its chart with, as LR2 keeps them on the chart's record (OpenLR2 `ConvertOptionHistory`),
 * bit n lighting op 118 + n: with AUTO SCRATCH a clear sets only its bit (24); an EASY clear sets only the EASY gauge's
 * (3), and only when the play ran on it; a better one sets the 1P side's gauge (0-5), lane arrangement (8-13) and lane
 * cover (16-19: none, HIDDEN, SUDDEN, both, as the play ended). A failed play sets none. The separate lamps (D-BATTLE,
 * SP TO DP, EXTRA MODE) are records of their own, so their bits (25-27) are not set here.
 */
export function resolveLR2ClearOptions(replay: LR2ClearOptionsReplay, lamp: ClearLamp): number {
  const { play } = replay;
  if ((play.autoScratch1P ?? play.autoScratch) || (play.autoScratch2P ?? play.autoScratch))
    return compareClearLamps(lamp, 'FAILED') > 0 ? AUTO_SCRATCH_BIT : 0;
  const gauge = LR2_GAUGE_BITS[gaugePickType(play.gauge)];
  const overEasy = compareClearLamps(lamp, 'EASY');
  if (overEasy < 0) return 0;
  if (overEasy === 0) return gauge === 3 ? EASY_BIT : 0;
  const random = LR2_RANDOM_NAMES.indexOf(splitOptionSource(play.randomLane?.p1 ?? 'OFF').name);
  const cover = resolveReplayViewAt(play.view, play.viewChanges, Number.POSITIVE_INFINITY).covers?.find(
    ({ side }) => side === '1P',
  );
  const hiddenSudden = ((cover?.hidden ?? 0) > 0 ? 1 : 0) + ((cover?.sudden ?? 0) > 0 ? 2 : 0);
  return (
    (gauge !== undefined ? 1 << gauge : 0) |
    (random >= 0 ? 1 << (RANDOM_SHIFT + random) : 0) |
    (1 << (LANE_COVER_SHIFT + hiddenSudden))
  );
}
