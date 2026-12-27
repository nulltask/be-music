import type { BeatorajaPlayClock } from './play-numbers.ts';

/** How long a play goes on after its last note (`BMSPlayer.TIME_MARGIN`, 5 s), which its length and progress count. */
const PLAY_END_MARGIN_SECONDS = 5;

/** The seconds played: 0 until the chart starts, through the intro. */
export function playedSeconds(clock: BeatorajaPlayClock | undefined): number {
  return clock !== undefined && Number.isFinite(clock.time.playedSeconds) ? Math.max(0, clock.time.playedSeconds) : 0;
}

/** The seconds left, with the extra one beatoraja counts (`playtime - now + 1000`). */
export function secondsLeft(clock: BeatorajaPlayClock | undefined): number {
  if (clock === undefined || !Number.isFinite(clock.time.lengthSeconds)) return 0;
  return Math.max(0, clock.time.lengthSeconds + PLAY_END_MARGIN_SECONDS - playedSeconds(clock) + 1);
}

/** The song's progress (`FloatPropertyFactory.createMusicProgress`), 0..1; 0 before the first frame. */
export function playProgress(clock: BeatorajaPlayClock | undefined): number {
  if (clock === undefined || !Number.isFinite(clock.time.lengthSeconds) || clock.time.lengthSeconds <= 0) return 0;
  return Math.min(1, playedSeconds(clock) / (clock.time.lengthSeconds + PLAY_END_MARGIN_SECONDS));
}
