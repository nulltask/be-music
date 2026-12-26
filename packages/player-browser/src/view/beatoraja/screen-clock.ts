import type { PlayOptions } from '@be-music/player-scene-model';
import { beatorajaWallClockOf, type BeatorajaScreenNumberInput } from '@be-music/skin-beatoraja/scene';

/** How many frames the frame rate averages over. */
const FRAME_RING = 120;

/** Recent frame times (host clock), averaged into a frame rate, so a throttled ticker reads as throttled. */
export class FrameRate {
  private readonly ring = new Float64Array(FRAME_RING);
  private head = 0;
  private filled = 0;

  public tick(hostNowMs: number): void {
    this.ring[this.head] = hostNowMs;
    this.head = (this.head + 1) % FRAME_RING;
    if (this.filled < FRAME_RING) this.filled += 1;
  }

  /** Frames per second over the frames in the ring (N stamps bracket N - 1 intervals); 0 with fewer than two. */
  public get fps(): number {
    if (this.filled < 2) return 0;
    const newest = this.ring[(this.head - 1 + FRAME_RING) % FRAME_RING]!;
    const oldest = this.ring[(this.head - this.filled + FRAME_RING) % FRAME_RING]!;
    const seconds = (newest - oldest) / 1000;
    return seconds > 0 ? Math.round((this.filled - 1) / seconds) : 0;
  }
}

/** What the clock numbers of any screen read now: the wall clock, the time the page has run and the frame rate. */
export function readScreenClock(
  frameRate: FrameRate,
): Required<Pick<BeatorajaScreenNumberInput, 'wallClock' | 'operatingMs' | 'fps'>> {
  const now = new Date();
  return {
    wallClock: beatorajaWallClockOf(now),
    operatingMs: Math.max(0, now.getTime() - performance.timeOrigin),
    fps: frameRate.fps,
  };
}

/** Whether a play shows the chart's BGA under the player's BGA option (`AUTOPLAY_ONLY` shows it in AUTO PLAY alone). */
export function showsChartBGA(bga: PlayOptions['bga'] | undefined, autoPlay: boolean): boolean {
  return bga !== 'OFF' && (bga !== 'AUTOPLAY_ONLY' || autoPlay);
}
