import type { LaneCoverState } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import {
  BEATORAJA_NUM,
  SYNTHETIC_NUM_JUDGE_COMBO_1P,
  SYNTHETIC_NUM_JUDGE_COMBO_2P,
  SYNTHETIC_NUM_JUDGE_COMBO_3P,
} from '../runtime-ids.ts';
import {
  beatorajaBPMAt,
  resolveBeatorajaPlayNumber,
  type BeatorajaPlayClock,
  type BeatorajaPlayNumberInput,
} from './play-numbers.ts';

function cover(overrides: Partial<LaneCoverState> = {}): LaneCoverState {
  return { side: '1P', sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0, ...overrides };
}

/** A play at chart second `currentSeconds` of a chart `totalSeconds` long, at tempo 1: the time played is chart time. */
function clockAt(
  currentSeconds: number,
  totalSeconds: number,
  overrides: Partial<BeatorajaPlayClock> = {},
): BeatorajaPlayClock {
  const time = { playedSeconds: currentSeconds, lengthSeconds: totalSeconds };
  return { currentSeconds, totalSeconds, time, ...overrides };
}

function input(overrides: Partial<BeatorajaPlayNumberInput> = {}): BeatorajaPlayNumberInput {
  return {
    combo: 0,
    maxCombo: 0,
    hiSpeed: 1,
    chart: { bpm: 130, minBPM: 130, maxBPM: 130 },
    ...overrides,
  };
}

describe('resolveBeatorajaPlayNumber — hi-speed and covers', () => {
  it('splits the hi-speed as beatoraja casts it', () => {
    const numbers = input({ hiSpeed: 3.42 });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.HISPEED, numbers)).toBe(3);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.HISPEED_AFTERDOT, numbers)).toBe(42);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.HISPEED_LR2, numbers)).toBe(342);
    // (int)(1.555 * 100) truncates to 155.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.HISPEED_AFTERDOT, input({ hiSpeed: 1.555 }))).toBe(55);
  });

  it('casts the hi-speed on the float beatoraja keeps', () => {
    // `(int) (hispeed * 100)`: 1.05f is 1.04999995 and reads 104, 1.15f * 100 rounds up to 115 where a double gives 114.
    const read = (hiSpeed: number) =>
      [BEATORAJA_NUM.HISPEED_LR2, BEATORAJA_NUM.HISPEED, BEATORAJA_NUM.HISPEED_AFTERDOT].map((id) =>
        resolveBeatorajaPlayNumber(id, input({ hiSpeed })),
      );
    expect(read(1.05)).toEqual([104, 1, 4]);
    expect(read(1.15)).toEqual([115, 1, 15]);
    expect(read(2.25)).toEqual([225, 2, 25]);
    // Ten 0.1 steps from 2 add up to 3.000000000000001, and ten down from 3 to 1.9999999999999991: a float has neither.
    expect(read(3.000000000000001)).toEqual([300, 3, 0]);
    expect(read(1.9999999999999991)).toEqual([200, 2, 0]);
  });

  it('reads the lane cover and LIFT in per mille, the lane cover of the lane above the LIFT', () => {
    // IntegerPropertyFactory: (int) (lanecover * 1000) and (int) (lift * 1000).
    const numbers = input({ cover: cover({ sudden: 0.25, suddenOn: true, lift: 0.104 }) });
    // SUDDEN+ is kept as beatoraja keeps it, of the lane above the LIFT.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LANECOVER1, numbers)).toBe(250);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LIFT1, numbers)).toBe(104);
    // An absolute cover's (the floating hi-speed's) 0.25 of the whole lane is 0.25 / 0.896 = 0.2790... above the LIFT.
    const absolute = input({ cover: cover({ sudden: 0.25, suddenOn: true, lift: 0.104, absolute: true }) });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LANECOVER1, absolute)).toBe(279);
    // Ten 0.01 steps add up to 0.09999999999999999: on beatoraja's floats that reads 100, not the 99 a double gives.
    const noLift = input({ cover: cover({ sudden: 0.09999999999999999, suddenOn: true }) });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LANECOVER1, noLift)).toBe(100);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LIFT1, noLift)).toBe(0);
    // beatoraja reads the stored lane cover while it is off.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LANECOVER1, input({ cover: cover({ sudden: 0.25 }) }))).toBe(250);
    expect(
      resolveBeatorajaPlayNumber(
        BEATORAJA_NUM.LANECOVER1,
        input({ cover: cover({ sudden: 0.8, lift: 0.5, absolute: true }) }),
      ),
    ).toBe(1000);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LANECOVER1, input())).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.HIDDEN1, numbers)).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.JUDGETIMING, numbers)).toBe(0);
  });

  it('reads an absolute cover of the whole lane while the LIFT is off, and the LIFT it keeps', () => {
    // The floating hi-speed's cover with the default LIFT of 0.1: off, it raises nothing.
    const at = (liftOn: boolean) => {
      const numbers = input({
        chart: { bpm: 120, minBPM: 120, maxBPM: 120 },
        cover: cover({ sudden: 0.3, suddenOn: true, lift: 0.1, liftOn, absolute: true }),
      });
      return [BEATORAJA_NUM.LANECOVER1, BEATORAJA_NUM.LIFT1, BEATORAJA_NUM.DURATION, BEATORAJA_NUM.DURATION_GREEN].map(
        (id) => resolveBeatorajaPlayNumber(id, numbers),
      );
    };
    expect(at(false)).toEqual([300, 100, 1400, 840]);
    // 0.3 / 0.9 of the lane above the LIFT.
    expect(at(true)).toEqual([333, 100, 1333, 799]);
  });

  it('reads the setting a sliding cover moves to, as beatoraja has no slide', () => {
    // Both switched off and halfway down: `getLanecover()` and `getLiftRegion()` keep the setting throughout.
    const numbers = input({
      cover: cover({ sudden: 0.2, suddenOn: true, lift: 0.05, liftOn: true }),
      settledCover: cover({ sudden: 0.3, suddenOn: false, lift: 0.1, liftOn: false }),
    });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LANECOVER1, numbers)).toBe(300);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LIFT1, numbers)).toBe(100);
  });
});

describe('resolveBeatorajaPlayNumber — white and green numbers', () => {
  it('follows LaneRenderer: 240000 / BPM / hi-speed, less the lane cover, LIFT ignored', () => {
    // 240000 / 140 / 3.42 = 501.25.
    expect(
      resolveBeatorajaPlayNumber(
        BEATORAJA_NUM.DURATION,
        input({ hiSpeed: 3.42, chart: { bpm: 140, minBPM: 140, maxBPM: 140 } }),
      ),
    ).toBe(501);
    const covered = input({ cover: cover({ sudden: 0.5, suddenOn: true, lift: 0.3 }) });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION, covered)).toBe(923);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_LANECOVER_ON, covered)).toBe(923);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_LANECOVER_OFF, covered)).toBe(1846);
    // Green: `1846 * 3 / 5` on ints is 1107, where 1313 and 1315 round 1107.6.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_GREEN, input())).toBe(1107);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_GREEN_LANECOVER_ON, covered)).toBe(554);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_GREEN_LANECOVER_OFF, covered)).toBe(1108);
  });

  it('reads the main, lowest and highest BPM for their variants', () => {
    const numbers = input({ chart: { bpm: 150, mainBPM: 120, minBPM: 60, maxBPM: 240 } });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAINBPM_DURATION_LANECOVER_OFF, numbers)).toBe(2000);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAINBPM_DURATION_GREEN_LANECOVER_OFF, numbers)).toBe(1200);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MINBPM_DURATION_LANECOVER_OFF, numbers)).toBe(4000);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MINBPM_DURATION_GREEN_LANECOVER_OFF, numbers)).toBe(2400);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAXBPM_DURATION_LANECOVER_OFF, numbers)).toBe(1000);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAXBPM_DURATION_GREEN_LANECOVER_OFF, numbers)).toBe(600);
    const covered = { ...numbers, cover: cover({ sudden: 0.5, suddenOn: true }) };
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAINBPM_DURATION_LANECOVER_ON, covered)).toBe(1000);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAINBPM_DURATION_GREEN_LANECOVER_ON, covered)).toBe(600);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MINBPM_DURATION_LANECOVER_ON, covered)).toBe(2000);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MINBPM_DURATION_GREEN_LANECOVER_ON, covered)).toBe(1200);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAXBPM_DURATION_LANECOVER_ON, covered)).toBe(500);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAXBPM_DURATION_GREEN_LANECOVER_ON, covered)).toBe(300);
  });

  /** 1312-1327 in id order: white and green with the lane cover, then without, at each of the four BPMs. */
  const variants = (numbers: BeatorajaPlayNumberInput): (number | undefined)[] => {
    const ids = BEATORAJA_NUM.MAXBPM_DURATION_GREEN_LANECOVER_OFF - BEATORAJA_NUM.DURATION_LANECOVER_ON + 1;
    return Array.from({ length: ids }, (_, index) =>
      resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_LANECOVER_ON + index, numbers),
    );
  };
  const everyBPM = (bpm: number) => ({ bpm, mainBPM: bpm, minBPM: bpm, maxBPM: bpm });
  const fourTimes = (values: readonly number[]) => [...values, ...values, ...values, ...values];

  it('takes the kept lane cover off 1312-1327 while the cover is off, where 312 / 313 leave it out', () => {
    // `LaneRenderer.getLanecover()` is the stored cover, on or off; `currentduration` asks `isEnablelanecover()`.
    const chart = { bpm: 150, mainBPM: 120, minBPM: 60, maxBPM: 240 };
    const at = (suddenOn: boolean) => input({ chart, cover: cover({ sudden: 0.5, suddenOn, lift: 0.3 }) });
    const expected = [
      [800, 480, 1600, 960],
      [1000, 600, 2000, 1200],
      [2000, 1200, 4000, 2400],
      [500, 300, 1000, 600],
    ].flat();
    expect(variants(at(true))).toEqual(expected);
    expect(variants(at(false))).toEqual(expected);
    const current = (numbers: BeatorajaPlayNumberInput) =>
      [BEATORAJA_NUM.DURATION, BEATORAJA_NUM.DURATION_GREEN].map((id) => resolveBeatorajaPlayNumber(id, numbers));
    expect(current(at(true))).toEqual([800, 480]);
    expect(current(at(false))).toEqual([1600, 960]);
  });

  it('rounds the green numbers of 1312-1327 once, on the floats beatoraja keeps', () => {
    // 240000 / 140 = 1714.29 and × 0.6 = 1028.57: three fifths of the rounded 1714 would read 1028.
    // × 0.75 = 1285.71 and × 0.6 = 771.43: three fifths of the rounded 1286 would read 772.
    const covered = cover({ sudden: 0.25, suddenOn: true });
    expect(variants(input({ chart: everyBPM(140), cover: covered }))).toEqual(fourTimes([1286, 771, 1714, 1029]));
    // 1875 × (1 - 0.06f) is 1762.4999955, where 1875 × 0.94 is 1762.5.
    const tie = cover({ sudden: 0.06, suddenOn: true });
    expect(variants(input({ chart: everyBPM(128), cover: tie }))).toEqual(fourTimes([1762, 1057, 1875, 1125]));
  });

  it('computes 312 on the floats beatoraja keeps, and 313 from it', () => {
    const read = (bpm: number, hiSpeed: number, sudden: number) => {
      const numbers = input({ hiSpeed, chart: everyBPM(bpm), cover: cover({ sudden, suddenOn: true }) });
      return [BEATORAJA_NUM.DURATION, BEATORAJA_NUM.DURATION_GREEN].map((id) =>
        resolveBeatorajaPlayNumber(id, numbers),
      );
    };
    // The cover: 1875 × (1 - 0.06f) is 1762.4999955, where 1875 × 0.94 is 1762.5. 1762 * 3 / 5 is 1057.2.
    expect(read(128, 1, 0.06)).toEqual([1762, 1057]);
    // The hi-speed: 1000 / 1.6f is 624.99998..., where 1000 / 1.6 is 625, and half of it 312.5.
    expect(read(240, 1.6, 0.5)).toEqual([312, 187]);
  });

  it('takes an absolute cover off 1312-1327 as the part of the lane above the LIFT it covers', () => {
    // 0.3 of the whole lane is half of the 0.6 above a LIFT of 0.4, and 0.3 of the lane while that LIFT is off.
    const absolute = cover({ sudden: 0.3, lift: 0.4, absolute: true });
    const read = (overrides: Partial<LaneCoverState>) =>
      variants(input({ chart: everyBPM(120), cover: { ...absolute, ...overrides } }));
    expect(read({ liftOn: true })).toEqual(fourTimes([1000, 600, 2000, 1200]));
    expect(read({ liftOn: false })).toEqual(fourTimes([1400, 840, 2000, 1200]));
    expect(read({ liftOn: false, suddenOn: true })).toEqual(fourTimes([1400, 840, 2000, 1200]));
  });

  it('reads the setting a sliding cover moves to on 1312-1327', () => {
    // Halfway down after the player switched a cover of 0.5 off: beatoraja keeps 0.5 throughout.
    const numbers = input({
      chart: everyBPM(120),
      cover: cover({ sudden: 0.2, suddenOn: true }),
      settledCover: cover({ sudden: 0.5, suddenOn: false }),
    });
    expect(variants(numbers)).toEqual(fourTimes([1000, 600, 2000, 1200]));
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION, numbers)).toBe(1600);
  });

  it('divides 312 / 313 by the scroll rate at the playhead, judge timing included, and leaves 1312-1327 alone', () => {
    // 120 BPM: SCROLL 0.5 from 2 s, 0 from 4 s, -1 from 6 s, then 1 with SPEED ramping from 1 at 8 s to 2 at 10 s.
    const scrollRateAt = (timeMs: number): number => {
      if (timeMs < 2000) return 1;
      if (timeMs < 4000) return 0.5;
      if (timeMs < 6000) return 0;
      if (timeMs < 8000) return -1;
      return 1 + Math.min(1, (timeMs - 8000) / 2000);
    };
    const chart = { bpm: 120, minBPM: 120, maxBPM: 120, scrollRateAt };
    const at = (currentSeconds: number, overrides: Partial<BeatorajaPlayNumberInput> = {}) => {
      const numbers = input({ chart, clock: clockAt(currentSeconds, 60), ...overrides });
      const read = (id: number) => resolveBeatorajaPlayNumber(id, numbers);
      return [read(BEATORAJA_NUM.DURATION), read(BEATORAJA_NUM.DURATION_GREEN)];
    };
    expect(at(1)).toEqual([2000, 1200]);
    expect(at(3)).toEqual([4000, 2400]);
    // `nscroll > 0 ? … : 0`: a lane that stands still or runs backwards shows 0.
    expect(at(5)).toEqual([0, 0]);
    expect(at(7)).toEqual([0, 0]);
    // 2000 / 1.5 = 1333.3; 1333 * 3 / 5 = 799.8, truncated.
    expect(at(9)).toEqual([1333, 799]);
    expect(at(11)).toEqual([1000, 600]);
    expect(at(3, { cover: cover({ sudden: 0.25, suddenOn: true }) })).toEqual([3000, 1800]);
    expect(at(1.95, { judgeTimingMs: 100 })).toEqual([4000, 2400]);
    // Before the first frame the lane stands at the chart's start.
    expect(at(0, { clock: undefined })).toEqual([2000, 1200]);

    // The variants divide by the BPM and the hi-speed alone (`createDurationLanecoverProperty`).
    const still = input({ chart, clock: clockAt(5, 60) });
    for (let id = BEATORAJA_NUM.DURATION_LANECOVER_ON; id <= BEATORAJA_NUM.MAXBPM_DURATION_GREEN_LANECOVER_OFF; id += 1)
      expect(resolveBeatorajaPlayNumber(id, still)).toBe(id % 2 === 0 ? 2000 : 1200);
  });

  it('reads 0 for a BPM or hi-speed that is not positive', () => {
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION, input({ chart: { bpm: 0, minBPM: 0, maxBPM: 0 } }))).toBe(
      0,
    );
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION, input({ hiSpeed: 0 }))).toBe(0);
    // beatoraja divides by it there: the infinity overflows its `(int)` cast to -1.
    const covered = cover({ sudden: 0.5, suddenOn: true });
    expect(variants(input({ chart: everyBPM(0), cover: covered }))).toEqual(fourTimes([0, 0, 0, 0]));
    expect(variants(input({ hiSpeed: 0, cover: covered }))).toEqual(fourTimes([0, 0, 0, 0]));
  });
});

describe('resolveBeatorajaPlayNumber — BPMs and time', () => {
  const segments = [
    { timeMs: 0, bpm: 120 },
    { timeMs: 10_000, bpm: 240 },
    { timeMs: 20_000, bpm: 0 },
    { timeMs: 21_000, bpm: 90 },
  ];
  const chart = { bpm: 120, mainBPM: 150, minBPM: 90, maxBPM: 240, bpmSegments: segments, playLevel: '☆12' };

  it('reads the chart BPMs and #PLAYLEVEL', () => {
    const numbers = input({ chart: { ...chart, minBPM: 89.6, maxBPM: 240.4 } });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAXBPM, numbers)).toBe(240);
    // beatoraja keeps the chart's BPMs as ints: 89.6 is 89.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MINBPM, numbers)).toBe(89);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAINBPM, numbers)).toBe(150);
    // The main BPM falls back on the header BPM.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.MAINBPM, input({ chart: { ...chart, mainBPM: 0 } }))).toBe(120);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYLEVEL, input({ chart: { ...chart, playLevel: '12' } }))).toBe(
      12,
    );
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYLEVEL, input({ chart: { ...chart, playLevel: 7.9 } }))).toBe(7);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYLEVEL, numbers)).toBe(0);
  });

  it('tracks the BPM at the playhead, a STOP holding the BPM before it', () => {
    const at = (currentSeconds: number): number | undefined =>
      resolveBeatorajaPlayNumber(BEATORAJA_NUM.NOWBPM, input({ chart, clock: clockAt(currentSeconds, 60) }));
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.NOWBPM, input({ chart }))).toBe(120);
    expect(at(5)).toBe(120);
    expect(at(15)).toBe(240);
    expect(at(20.5)).toBe(240);
    expect(at(30)).toBe(90);
  });

  it('holds the BPM at an LR2 negative-BPM reversal', () => {
    const numbers = input({ chart, clock: clockAt(30, 60, { reversalSeconds: 12 }) });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.NOWBPM, numbers)).toBe(240);
  });

  it('times the play, the time left and the song from the engine clock', () => {
    // The time left counts the 5 s a play goes on after its last note, and a second more: 190 + 5 - 125.5 + 1 = 70.5.
    const numbers = input({ clock: clockAt(125.5, 190) });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYTIME_MINUTE, numbers)).toBe(2);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYTIME_SECOND, numbers)).toBe(5);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TIMELEFT_MINUTE, numbers)).toBe(1);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TIMELEFT_SECOND, numbers)).toBe(10);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SONGLENGTH_MINUTE, numbers)).toBe(3);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SONGLENGTH_SECOND, numbers)).toBe(10);
    // Past the end the time left stays at 0; before the first frame everything reads 0.
    const overrun = input({ clock: clockAt(200, 190) });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TIMELEFT_SECOND, overrun)).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYTIME_SECOND, input())).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SONGLENGTH_MINUTE, input())).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.LOADING_PROGRESS, input())).toBe(100);
  });

  it('counts the time played and left at the tempo of the play, and the song length as the chart has it', () => {
    // 60 s into a 180 s chart at tempo 0.5: 120 s played, 240 + 5 + 1 s left.
    const time = { playedSeconds: 120, lengthSeconds: 360 };
    const numbers = input({ clock: { currentSeconds: 60, totalSeconds: 180, time } });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYTIME_MINUTE, numbers)).toBe(2);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.PLAYTIME_SECOND, numbers)).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TIMELEFT_MINUTE, numbers)).toBe(4);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TIMELEFT_SECOND, numbers)).toBe(6);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SONGLENGTH_MINUTE, numbers)).toBe(3);
  });

  it('shows the clock, the time running and the frame rate as given', () => {
    const numbers = input({
      wallClock: { year: 2026, month: 10, day: 16, hour: 9, minute: 5, second: 42 },
      operatingMs: 3 * 3_600_000 + 25 * 60_000 + 7_900,
      fps: 120,
    });
    expect(
      [
        BEATORAJA_NUM.TIME_YEAR,
        BEATORAJA_NUM.TIME_MONTH,
        BEATORAJA_NUM.TIME_DAY,
        BEATORAJA_NUM.TIME_HOUR,
        BEATORAJA_NUM.TIME_MINUTE,
        BEATORAJA_NUM.TIME_SECOND,
      ].map((id) => resolveBeatorajaPlayNumber(id, numbers)),
    ).toEqual([2026, 10, 16, 9, 5, 42]);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.OPERATING_TIME_HOUR, numbers)).toBe(3);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.OPERATING_TIME_MINUTE, numbers)).toBe(25);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.OPERATING_TIME_SECOND, numbers)).toBe(7);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.CURRENT_FPS, numbers)).toBe(120);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TIME_YEAR, input())).toBeUndefined();
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.CURRENT_FPS, input())).toBe(0);
  });
});

describe('resolveBeatorajaPlayNumber — score rates', () => {
  const score = { total: 100, perfect: 30, great: 8, good: 2, bad: 0, poor: 0, exScore: 68, score: 0 };

  it('rates the EX score over the notes judged so far on 102 / 103, over every note on 115 / 116', () => {
    // 68 / (40 × 2) = 85 % so far; 68 / 200 = 34 % of the chart.
    const numbers = input({ score });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SCORE_RATE, numbers)).toBe(85);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SCORE_RATE_AFTERDOT, numbers)).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TOTAL_RATE, numbers)).toBe(34);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TOTAL_RATE_AFTERDOT, numbers)).toBe(0);
    const odd = input({ score: { ...score, perfect: 2, great: 1, good: 0, exScore: 5 } });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SCORE_RATE, odd)).toBe(83);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.SCORE_RATE_AFTERDOT, odd)).toBe(33);
  });

  it("reads the running EX score on 71, twice the chart's notes on 72, and the distance to the next rank on 154", () => {
    const read = (numbers: ReturnType<typeof input>) =>
      [71, 72, 154, 171].map((id) => resolveBeatorajaPlayNumber(id, numbers));
    // 68 of 200 is 34 %, below the step at 12/27: 12/27 of the 80 points judged so far less 34 % of them is 8.3….
    expect(read(input({ score }))).toEqual([68, 200, 9, 68]);
    expect(read(input())).toEqual([undefined, 0, 0, undefined]);
    // 155 / 156 rate the EX score over every note, as 115 / 116.
    const odd = input({ score: { ...score, total: 3, exScore: 5 } });
    expect([155, 156].map((id) => resolveBeatorajaPlayNumber(id, odd))).toEqual([83, 33]);
  });

  it("hides the score's own numbers before the first judgment, and rates 100 % while only empty POORs are judged", () => {
    const start = { ...score, perfect: 0, great: 0, good: 0, exScore: 0 };
    const scored = [71, 101, 171, 80, 84, 85, 89, 102, 103, 115, 116, 155, 156];
    const read = (ids: readonly number[], numbers: ReturnType<typeof input>) =>
      ids.map((id) => resolveBeatorajaPlayNumber(id, numbers));
    for (const numbers of [input(), input({ score: start })]) {
      expect(read(scored, numbers)).toEqual(scored.map(() => undefined));
      // The displayed score, the highest EX score, the combos, the judgment counts and the next rank read 0.
      expect(read([100, 72, 75, 104, 105, 110, 114, 154, 410, 420, 427], numbers)).toEqual(Array(11).fill(0));
    }
    const emptyPoor = input({ score: { ...start, emptyPoor: 1 } });
    expect(read([71, 72, 102, 103, 115, 116], emptyPoor)).toEqual([0, 200, 100, 0, 0, 0]);
  });
});

describe('resolveBeatorajaPlayNumber — judge popup and records', () => {
  it("reads each plate's combo and offset at its latest judgment, the offset truncated", () => {
    const numbers = input({ plateCombos: [12, 0, 7], plateDeltasMs: [-12.7, 140.9, -0.4], maxCombo: 40 });
    expect(resolveBeatorajaPlayNumber(SYNTHETIC_NUM_JUDGE_COMBO_1P, numbers)).toBe(12);
    expect(resolveBeatorajaPlayNumber(SYNTHETIC_NUM_JUDGE_COMBO_2P, numbers)).toBe(0);
    expect(resolveBeatorajaPlayNumber(SYNTHETIC_NUM_JUDGE_COMBO_3P, numbers)).toBe(7);
    // An early press (a negative offset here) reads positive, as beatoraja's judge timing does.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.JUDGE_1P_OFFSET_MS, numbers)).toBe(12);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.JUDGE_2P_OFFSET_MS, numbers)).toBe(-140);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.JUDGE_3P_OFFSET_MS, numbers)).toBe(0);
    for (const id of [525, 526, 527]) expect(resolveBeatorajaPlayNumber(id, input())).toBe(0);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.BEST_MAXCOMBO, numbers)).toBe(40);
  });

  it('reads 0 without a record, hides without a target, and the score numbers through the shared table', () => {
    for (const id of [BEATORAJA_NUM.HIGHSCORE, BEATORAJA_NUM.BEST_RATE, BEATORAJA_NUM.TOTALPLAYTIME_HOUR]) {
      expect(resolveBeatorajaPlayNumber(id, input())).toBe(0);
    }
    for (const id of [
      BEATORAJA_NUM.TARGET_SCORE,
      BEATORAJA_NUM.DIFF_EXSCORE,
      BEATORAJA_NUM.TARGET_SCORE_RATE,
      // The play counts and the miss count belong to the select and result screens.
      BEATORAJA_NUM.PLAYCOUNT,
      BEATORAJA_NUM.BEST_MISSCOUNT,
    ]) {
      expect(resolveBeatorajaPlayNumber(id, input())).toBeUndefined();
    }
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.COMBO, input({ combo: 9 }))).toBe(9);
    expect(resolveBeatorajaPlayNumber(99_999, input())).toBeUndefined();
  });

  it('reads a fed target’s EX score and its rate over the chart’s notes', () => {
    const score = { total: 300, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0, score: 0 };
    const paced = input({ targetEXScore: 455, score });
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TARGET_SCORE, paced)).toBe(455);
    // 455 / 600 = 75.83 %.
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TARGET_SCORE_RATE, paced)).toBe(75);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TARGET_SCORE_RATE_AFTERDOT, paced)).toBe(83);
    expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.TARGET_SCORE_RATE, input({ score }))).toBeUndefined();
  });

  it("reads each plate's own offset, the volumes and the chart's note kinds", () => {
    const numbers = input({
      plateDeltasMs: [-12.7, 0, 4],
      volumes: { system: 1, key: 0.29, background: 0.5 },
      chart: {
        bpm: 130,
        minBPM: 130,
        maxBPM: 130,
        noteBreakdown: { normal: 600, ln: 100, scratch: 70, bss: 7 },
        density: {
          peak: { whole: 21, afterDot: 4 },
          end: { whole: 9, afterDot: 0 },
          average: { whole: 6, afterDot: 5 },
        },
      },
    });
    const read = (id: number): number | undefined => resolveBeatorajaPlayNumber(id, numbers);
    expect([525, 526, 527].map(read)).toEqual([12, 0, -4]);
    // (int)(0.29f * 100) is 29 on beatoraja's floats, not the 28 a double gives.
    expect([57, 58, 59].map(read)).toEqual([100, 29, 50]);
    expect([350, 351, 352, 353, 360, 361, 364].map(read)).toEqual([600, 100, 70, 7, 21, 4, 6]);
    expect(resolveBeatorajaPlayNumber(57, input())).toBeUndefined();
  });

  it("reads the offset of each plate's keys and scratch, hidden until one is judged", () => {
    const numbers = input({ splitDeltasMs: [-12.7, undefined, 4, 0, undefined, undefined] });
    expect([528, 529, 530, 531, 532, 533].map((id) => resolveBeatorajaPlayNumber(id, numbers))).toEqual([
      12,
      undefined,
      -4,
      0,
      undefined,
      undefined,
    ]);
    expect(resolveBeatorajaPlayNumber(528, input())).toBeUndefined();
  });

  it("reads the chart's judge rank and level, and the 2P side's covers as the 1P side's", () => {
    const chart = { bpm: 130, minBPM: 130, maxBPM: 130, playLevel: 11 };
    expect(resolveBeatorajaPlayNumber(400, input({ chart: { ...chart, judgeRank: 3 } }))).toBe(3);
    expect(resolveBeatorajaPlayNumber(400, input({ chart }))).toBe(2);
    expect([45, 49, 96].map((id) => resolveBeatorajaPlayNumber(id, input({ chart })))).toEqual([11, 11, 11]);
    const numbers = input({ hiSpeed: 2.3, chart });
    for (const [second, first] of [
      [11, 10],
      [15, 14],
      [317, 312],
    ] as const) {
      expect(resolveBeatorajaPlayNumber(second, numbers)).toBe(resolveBeatorajaPlayNumber(first, numbers));
    }
  });
});

describe('beatorajaBPMAt', () => {
  it('walks segments out of time order in their order, up to the first one after the time', () => {
    const unordered = [
      { timeMs: 0, bpm: 100 },
      { timeMs: 5000, bpm: 200 },
      { timeMs: 3000, bpm: 150 },
      { timeMs: 9000, bpm: 300 },
    ];
    expect(beatorajaBPMAt(unordered, 6000, 120)).toBe(150);
    expect(beatorajaBPMAt([], 1000, 150)).toBe(150);
    // A chart starting on a STOP reads the header BPM until the first positive one.
    expect(
      beatorajaBPMAt(
        [
          { timeMs: 0, bpm: 0 },
          { timeMs: 500, bpm: 180 },
        ],
        100,
        150,
      ),
    ).toBe(150);
  });
});

it('reports the calibration value and the BPM at the adjusted display time', () => {
  const numbers = input({
    judgeTimingMs: 100,
    clock: clockAt(1.95, 4),
    chart: {
      bpm: 120,
      minBPM: 120,
      maxBPM: 240,
      bpmSegments: [
        { timeMs: 0, bpm: 120 },
        { timeMs: 2000, bpm: 240 },
      ],
    },
  });
  expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.JUDGETIMING, numbers)).toBe(100);
  expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.NOWBPM, numbers)).toBe(240);
  expect(resolveBeatorajaPlayNumber(BEATORAJA_NUM.NOWBPM, { ...numbers, judgeTimingMs: 0 })).toBe(120);
  expect(numbers.clock?.currentSeconds).toBe(1.95);
});
