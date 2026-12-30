import { resolveConstantDurationMs } from '../../../chart/chart-constant.ts';
import { chartDeclaredOptions } from '../../../chart/chart-declared-options.ts';
import type { PlayfieldContext } from './context.ts';

/**
 * The CONSTANT visible time the shared playfield draws with at `seconds`: the player's duration when the player's
 * CONSTANT is on; for the chart's `#OPTION CONSTANT`, the white number below the first side's cover latched as the
 * chart starts (`ChartConstantLatch`).
 */
export function resolvePlayfieldConstantDurationMs(ctx: PlayfieldContext, seconds: number): number | undefined {
  const playerConstant = ctx.playFrame?.playOptions.visualConstant === true;
  const play = ctx.play;
  const latchedMs =
    !playerConstant && chartDeclaredOptions(play.resolvedChart).constant
      ? play.chartConstant.latch(play.engineFrame !== undefined && !play.isIntroPlaying(), () =>
          play.resolveVisibleMs(
            play.resolveLaneCovers()[0],
            play.nowBPM(seconds) ?? play.chart?.bpm,
            play.scrollMapper?.rateAt?.(play.currentBeat(seconds)) ?? 1,
          ),
        )
      : undefined;
  return resolveConstantDurationMs({
    playerConstant,
    playerDurationMs: ctx.playFrame?.playOptions.noteDurationMs,
    latchedMs,
  });
}
