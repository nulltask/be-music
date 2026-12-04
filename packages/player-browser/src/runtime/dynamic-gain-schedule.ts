/**
 * The `#xxx97` / `#xxx98` volumes of a Web Audio session. A volume change applies to the voices that start from its time
 * on; voices already playing keep the level they started with (docs/bms-spec.md「#xxx97 / #xxx98」). A change due ahead
 * of the audio clock waits in a queue, by time, until the clock reaches it.
 */
export interface DynamicGainSchedule {
  /** Applies the queued changes that are due by `now`. */
  settle(now: number): void;
  /** The gain of a BGM (`bgm`) or key voice starting at `at`: the volume in force then, queued changes included. */
  gainAt(bgm: boolean, at: number): number;
  /** Sets the BGM or key volume now. */
  set(bgm: boolean, gain: number): void;
  /** Queues a change of the BGM or key volume at `at`, after any change already queued at the same time. */
  queue(bgm: boolean, at: number, gain: number): void;
  /** Returns both volumes to 1 and drops the queued changes, as at the chart's start. */
  reset(): void;
}

/** Times this close count as the same moment. */
const EPSILON_SECONDS = 1e-6;

export function createDynamicGainSchedule(): DynamicGainSchedule {
  let bgmGain = 1;
  let keyGain = 1;
  let pending: Array<{ at: number; bgm: boolean; gain: number }> = [];
  const set = (bgm: boolean, gain: number): void => {
    if (bgm) bgmGain = gain;
    else keyGain = gain;
  };
  return {
    settle(now) {
      while (pending.length > 0 && pending[0]!.at <= now + EPSILON_SECONDS) {
        const change = pending.shift()!;
        set(change.bgm, change.gain);
      }
    },
    gainAt(bgm, at) {
      let gain = bgm ? bgmGain : keyGain;
      for (const change of pending) {
        if (change.at > at + EPSILON_SECONDS) break;
        if (change.bgm === bgm) gain = change.gain;
      }
      return gain;
    },
    set,
    queue(bgm, at, gain) {
      const index = pending.findIndex((change) => change.at > at);
      pending.splice(index < 0 ? pending.length : index, 0, { at, bgm, gain });
    },
    reset() {
      bgmGain = 1;
      keyGain = 1;
      pending = [];
    },
  };
}
