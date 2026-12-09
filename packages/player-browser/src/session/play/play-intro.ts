import { FALLBACK_INTRO_DELAY_MS } from '../../stage/design.ts';
import type { PlayViewTiming } from '../../view/types.ts';

/**
 * The milliseconds from the scene's start to the chart's: the theme's intro (the LR2 family's `#PLAYSTART`, or a
 * beatoraja skin's READY interval after its load end), the fallback wait for a theme that authors none, or none at all
 * for a play that skips its intro. The chart still waits for its BGA to be ready.
 */
export function playIntroMs(
  timing: Pick<PlayViewTiming, 'loadEndOffsetMs' | 'playStartOffsetMs' | 'playStartAfterLoadEndMs'>,
  skipIntro: boolean,
): number {
  if (skipIntro) return 0;
  if (timing.playStartAfterLoadEndMs !== undefined) return timing.loadEndOffsetMs + timing.playStartAfterLoadEndMs;
  return timing.playStartOffsetMs > 0 ? timing.playStartOffsetMs : FALLBACK_INTRO_DELAY_MS;
}
