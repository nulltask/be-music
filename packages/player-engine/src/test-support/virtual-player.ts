import type { BeMusicJSON } from '@be-music/chart-source';
import { createVirtualClock, type VirtualClockOptions } from '../core/characterization/virtual-clock.ts';
import {
  autoPlay as runAutoPlay,
  manualPlay as runManualPlay,
  type PlayerOptions,
  type PlayerSummary,
} from '../index.ts';

/**
 * Test support: the engine's plays on a virtual clock of their own (`core/characterization/virtual-clock.ts`), so their
 * results depend on the chart, the options and the input alone, however busy the machine is. One play runs at a time:
 * the clock is the engine's scheduler while it does. A play whose audio is the Node adapter's own takes the host's clock
 * instead (`node-audio-player.ts`), since that adapter writes to its sink in real time.
 */

/** A host that wakes the engine late, as browsers do when they round a timer up. */
export const LATE_TIMERS: VirtualClockOptions = { timerQuantumMs: 4 };

type EnginePlay = (json: BeMusicJSON, options: PlayerOptions) => Promise<PlayerSummary>;

const onVirtualClock =
  (play: EnginePlay) =>
  (json: BeMusicJSON, options: PlayerOptions = {}, clock: VirtualClockOptions = {}): Promise<PlayerSummary> => {
    if (options.audio === true && options.createAudioSession === undefined)
      throw new Error('A play with sound needs an audio session here; node-audio-player.ts brings the Node adapter.');
    // The play's log goes to stdout unless a test reads it.
    return createVirtualClock(clock).run(() => play(json, { writeOutput: () => undefined, ...options }));
  };

export const autoPlay = onVirtualClock(runAutoPlay);
export const manualPlay = onVirtualClock(runManualPlay);
