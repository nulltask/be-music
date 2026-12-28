import { describe, expect, test } from 'vite-plus/test';
import { createEmptyJSON } from '@be-music/chart-source';
import { createTimingResolver, createBeatAtSecondsResolverFromTimingResolver } from '@be-music/chart-model';
import { createScrollDistanceMapper, createLR2ConstantScrollMapper } from './scroll-distance.ts';

interface BeatorajaTimeline {
  section: number;
  time: number;
  stop: number;
  scroll: number;
  speed: number | undefined;
}

/**
 * The timelines still ahead at `now` and how high they stand, in lane heights at hi-speed 1: a port of `getCurrentSpeed`
 * and the walk of `drawLane` in beatoraja 0.9.0's `LaneRenderer`.
 */
function beatorajaNoteHeights(timelines: readonly BeatorajaTimeline[], now: number): Array<[beat: number, y: number]> {
  const next = timelines.findIndex((timeline) => timeline.time > now);
  const keyframes = timelines.filter((timeline) => timeline.speed !== undefined);
  const before = keyframes.filter((timeline) => timeline.time <= now).at(-1);
  const after = keyframes.find((timeline) => timeline.time > now);
  let speed = before?.speed ?? after?.speed ?? 1;
  if (before !== undefined && after !== undefined) {
    const current = timelines[next - 1]!;
    const following = timelines[next]!;
    const scrollStart = current.time + current.stop;
    let { section } = current;
    if (now > scrollStart)
      section += ((following.section - section) * (now - scrollStart)) / (following.time - scrollStart);
    speed += ((after.speed! - speed) * (section - before.section)) / (after.section - before.section);
  }
  const heights: Array<[number, number]> = [];
  let y = 0;
  for (let index = next; index < timelines.length; index += 1) {
    const timeline = timelines[index]!;
    const previous = timelines[index - 1]!;
    const gap = (timeline.section - previous.section) * previous.scroll * speed;
    y +=
      previous.time + previous.stop > now
        ? gap
        : (gap * (timeline.time - now)) / (timeline.time - previous.time - previous.stop);
    heights.push([timeline.section * 4, y]);
  }
  return heights;
}

describe('scroll distance', () => {
  test('measures from a remembered start exactly as from a fresh one', () => {
    const timeline = [
      { beat: 0, speed: 1 },
      { beat: 4, speed: -0.5 },
      { beat: 8, speed: 2 },
    ];
    const speeds = [{ beat: 2, speed: 1.5 }];
    const reused = createScrollDistanceMapper(timeline, speeds);
    // A frame measures many objects from one playhead, then the playhead moves on (and back, after a reversal).
    for (const from of [3, 3, 3, 6.5, 6.5, 3, Number.NaN, 10]) {
      for (const to of [0, 3.5, 5, 9, 12]) {
        const fresh = createScrollDistanceMapper(timeline, speeds).distanceBetween(from, to);
        expect(Object.is(reused.distanceBetween(from, to), fresh)).toBe(true);
      }
    }
  });

  test('distanceBetween integrates plain beat distance', () => {
    const mapper = createScrollDistanceMapper();
    expect(mapper.distanceBetween(2, 6)).toBeCloseTo(4, 6);
    expect(mapper.distanceBetween(6, 2)).toBeCloseTo(-4, 6);
    expect(mapper.distanceBetween(Number.NaN, 2)).toBeNaN();
  });

  test('distanceBetween sums the #SCROLL steps and scales them by the #SPEED at the playhead', () => {
    const mapper = createScrollDistanceMapper(
      [{ beat: 4, speed: 2 }],
      [
        { beat: 4, speed: 3 },
        { beat: 8, speed: 1 },
      ],
    );

    // #SPEED is 3 up to its first keyframe, 2 halfway to the second and 1 from there: one factor for the whole lane,
    // whatever #SPEED the notes further up stand at.
    expect(mapper.distanceBetween(0, 4)).toBeCloseTo(12, 6);
    expect(mapper.distanceBetween(0, 8)).toBeCloseTo((4 + 8) * 3, 6);
    expect(mapper.distanceBetween(6, 8)).toBeCloseTo(4 * 2, 6);
    expect(mapper.distanceBetween(6, 4)).toBeCloseTo(-4 * 2, 6);
    expect(mapper.distanceBetween(8, 10)).toBeCloseTo(4, 6);
  });

  test('#SPEED holds its first value before the first keyframe, as Bemuse and beatoraja 0.9.0 do', () => {
    const mapper = createScrollDistanceMapper(undefined, [{ beat: 4, speed: 2 }]);
    for (const beat of [-1, 0, 2, 4, 9]) expect(mapper.rateAt(beat)).toBe(2);
    expect(mapper.distanceBetween(0, 4)).toBeCloseTo(8, 6);
    // #SCROLL is a step: 1 until its first event.
    const scrollOnly = createScrollDistanceMapper([{ beat: 4, speed: 2 }], undefined);
    expect(scrollOnly.distanceBetween(0, 4)).toBeCloseTo(4, 6);
  });

  test('of several #SPEED keyframes on one beat the last counts, and negative ones turn the lane over', () => {
    const mapper = createScrollDistanceMapper(undefined, [
      { beat: 0, speed: 1 },
      { beat: 4, speed: 5 },
      { beat: 4, speed: 3 },
      { beat: 6, speed: -2 },
      { beat: 8, speed: 1 },
    ]);
    expect([2, 4, 5, 6, 8].map((beat) => mapper.rateAt(beat))).toEqual([2, 3, 0.5, -2, 1]);
    expect(mapper.distanceBetween(6, 8)).toBe(-4);
    expect(mapper.maxBeatWithinDistance(6, 4)).toBe(8);
  });

  test('places notes as beatoraja 0.9.0 across tempo changes, STOPs, #SCROLL and #SPEED', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pick = (values: readonly number[]): number => values[Math.floor(random() * values.length)]!;
    for (let round = 0; round < 200; round += 1) {
      // A timeline at every beat, as `LaneRenderer` walks them; `section` is in measures of 4 beats.
      const timelines: BeatorajaTimeline[] = [];
      let bpm = pick([60, 120, 200]);
      let scroll = 1;
      let time = 0;
      for (let beat = 0; beat <= 24; beat += 1) {
        const previous = timelines.at(-1);
        if (previous !== undefined) time += previous.stop + 60 / bpm;
        if (random() < 0.2) bpm = pick([60, 90, 120, 300]);
        if (random() < 0.3) scroll = pick([-1, 0, 0.5, 1, 2]);
        const speed = random() < 0.25 ? pick([-1, 0, 0.5, 1, 2, 4]) : undefined;
        timelines.push({ section: beat / 4, time, stop: random() < 0.15 ? pick([0.1, 0.7]) : 0, scroll, speed });
      }
      const mapper = createScrollDistanceMapper(
        timelines.map((timeline) => ({ beat: timeline.section * 4, speed: timeline.scroll })),
        timelines.flatMap((timeline) => {
          return timeline.speed === undefined ? [] : [{ beat: timeline.section * 4, speed: timeline.speed }];
        }),
      );
      const now = random() * timelines.at(-1)!.time * 0.99;
      const current = timelines.filter((timeline) => timeline.time <= now).length - 1;
      const { stop, time: from } = timelines[current]!;
      const span = timelines[current + 1]!.time - from - stop;
      const fromBeat = current + Math.max(0, now - from - stop) / span;
      for (const [toBeat, height] of beatorajaNoteHeights(timelines, now)) {
        // A lane height at hi-speed 1 is a measure of 4 beats.
        expect(mapper.distanceBetween(fromBeat, toBeat) / 4).toBeCloseTo(height, 9);
      }
    }
  });

  test('lookahead helpers handle bidirectional and zero-scroll segments', () => {
    const mapper = createScrollDistanceMapper(
      [
        { beat: 2, speed: -1 },
        { beat: 4, speed: 0 },
        { beat: 6, speed: 1 },
      ],
      undefined,
      { lookaheadBeats: 8 },
    );

    expect(mapper.hasBidirectionalScrollWithinLookahead(0)).toBe(true);
    expect(mapper.maxBeatWithinDistance(4, 1)).toBeCloseTo(7, 6);
  });

  test('maxBeatWithinDistance measures at the #SPEED of the playhead', () => {
    const mapper = createScrollDistanceMapper(
      undefined,
      [
        { beat: 4, speed: 1 },
        { beat: 8, speed: 3 },
      ],
      { lookaheadBeats: 12 },
    );

    // 1 until beat 4, 2 at beat 6 and 3 from beat 8: the same lane holds fewer beats as #SPEED grows.
    expect(mapper.maxBeatWithinDistance(0, 8)).toBeCloseTo(8, 6);
    expect(mapper.maxBeatWithinDistance(6, 8)).toBeCloseTo(10, 6);
    expect(mapper.maxBeatWithinDistance(8, 6)).toBeCloseTo(10, 6);
    // At #SPEED 0 the whole chart stands on the judgement line.
    const still = createScrollDistanceMapper(undefined, [{ beat: 0, speed: 0 }], { lookaheadBeats: 12 });
    expect(still.maxBeatWithinDistance(1, 0.5)).toBe(13);
    expect(still.distanceBetween(1, 9)).toBe(0);
  });

  test('firstBeatBeyondDistance finds where the lane is first overrun, through negative and zero scroll', () => {
    // Up 2 beats of distance, back down with SCROLL -1, flat with SCROLL 0, then up again.
    const mapper = createScrollDistanceMapper([
      { beat: 2, speed: -1 },
      { beat: 4, speed: 0 },
      { beat: 6, speed: 1 },
    ]);

    // A 3-beat lane is never overrun before beat 6 (peak distance 2), then at beat 6 + 3.
    expect(mapper.firstBeatBeyondDistance(0, 3)).toBeCloseTo(9, 6);
    // A 1.5-beat lane is overrun on the way up: everything after beat 1.5 lies beyond the lane top, even the notes the
    // negative scroll brings back down — beatoraja stops walking the chart there.
    expect(mapper.firstBeatBeyondDistance(0, 1.5)).toBeCloseTo(1.5, 6);
    // From inside the falling segment the distance first goes negative, so the overrun comes after the climb.
    expect(mapper.firstBeatBeyondDistance(3, 1)).toBeCloseTo(6 + 2, 6);
  });

  test('firstBeatBeyondDistance is infinite when the lane is never overrun', () => {
    expect(createScrollDistanceMapper([{ beat: 2, speed: 0 }]).firstBeatBeyondDistance(0, 4)).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(createScrollDistanceMapper([{ beat: 2, speed: -1 }]).firstBeatBeyondDistance(0, 4)).toBe(
      Number.POSITIVE_INFINITY,
    );
    // #SPEED 0 holds the notes still for good.
    expect(createScrollDistanceMapper(undefined, [{ beat: 0, speed: 0 }]).firstBeatBeyondDistance(0, 4)).toBe(
      Number.POSITIVE_INFINITY,
    );
    // Plain scroll: the lane ends `distance` beats ahead.
    expect(createScrollDistanceMapper().firstBeatBeyondDistance(5, 4)).toBeCloseTo(9, 6);
  });

  test('firstBeatBeyondDistance measures at the #SPEED of the playhead', () => {
    const mapper = createScrollDistanceMapper(
      [{ beat: 10, speed: -1 }],
      [
        { beat: 4, speed: 1 },
        { beat: 8, speed: 3 },
      ],
    );
    expect(mapper.firstBeatBeyondDistance(0, 8)).toBeCloseTo(8, 6);
    expect(mapper.firstBeatBeyondDistance(6, 6)).toBeCloseTo(9, 6);
    // Two beats up at #SPEED 3 before the chart turns back: a lane 6 beats tall is never overrun.
    expect(mapper.firstBeatBeyondDistance(8, 5.9)).toBeCloseTo(8 + 5.9 / 3, 6);
    expect(mapper.firstBeatBeyondDistance(8, 6)).toBe(Number.POSITIVE_INFINITY);
    // A negative #SPEED sends the lane down, and a negative #SCROLL under it back up.
    const turned = createScrollDistanceMapper([{ beat: 10, speed: -1 }], [{ beat: 0, speed: -2 }]);
    expect(turned.firstBeatBeyondDistance(6, 6)).toBe(10 + 4 + 3);
    expect(turned.firstBeatBeyondDistance(-1, 6)).toBe(10 + 11 + 3);
    expect(createScrollDistanceMapper([], [{ beat: 0, speed: -2 }]).firstBeatBeyondDistance(0, 1)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  test('rateAt is the scroll distance per beat at a beat: #SCROLL times the interpolated #SPEED', () => {
    const mapper = createScrollDistanceMapper(
      [
        { beat: 4, speed: -2 },
        { beat: 8, speed: 0 },
      ],
      [
        { beat: 0, speed: 1 },
        { beat: 4, speed: 3 },
      ],
    );
    expect(mapper.rateAt(0)).toBeCloseTo(1, 9);
    expect(mapper.rateAt(2)).toBeCloseTo(2, 9);
    expect(mapper.rateAt(5)).toBeCloseTo(-6, 9);
    expect(mapper.rateAt(9)).toBe(0);
    expect(createScrollDistanceMapper().rateAt(3)).toBe(1);
  });

  test('before the chart scrolls at #SCROLL 1 and at the first #SPEED', () => {
    // beatoraja puts a timeline at SCROLL 1.0 in front of a chart it moves back. #SPEED scales the lane there too.
    const mapper = createScrollDistanceMapper([{ beat: 0, speed: 2 }], [{ beat: 0, speed: 3 }]);
    expect(mapper.distanceBetween(-4, 0)).toBe(12);
    expect(mapper.distanceBetween(-4, 1)).toBe(18);
    expect(mapper.distanceBetween(1, -4)).toBe(-18);
    expect(mapper.rateAt(-1)).toBe(3);
    expect(mapper.rateAt(0)).toBe(6);
    expect(mapper.firstBeatBeyondDistance(-4, 6)).toBe(-2);
    expect(mapper.firstBeatBeyondDistance(-4, 18)).toBe(1);
    expect(mapper.maxBeatWithinDistance(-4, 6)).toBe(-2);
    expect(mapper.maxBeatWithinDistance(-4, 18)).toBeCloseTo(1, 6);
    // The lane is still coming up when a chart opens scrolling backwards.
    const reversed = createScrollDistanceMapper([{ beat: 0, speed: -1 }]);
    expect(reversed.hasBidirectionalScrollWithinLookahead(-1)).toBe(true);
    expect(reversed.hasBidirectionalScrollWithinLookahead(0)).toBe(false);
  });

  test('invalidDistance option customizes invalid input fallback', () => {
    const mapper = createScrollDistanceMapper(undefined, undefined, { invalidDistance: 0 });
    expect(mapper.distanceBetween(Number.NaN, 2)).toBe(0);
  });
});

describe('LR2 HS-FIX CONSTANT', () => {
  test('uses 150-BPM distance across abrupt tempo changes, independently of MAIN or header BPM', () => {
    const mapper = createLR2ConstantScrollMapper([
      { beat: 0, bpm: 120 },
      { beat: 4, bpm: 240 },
      { beat: 8, bpm: 60 },
    ]);
    expect(mapper.distanceBetween(0, 2)).toBeCloseTo(2.5);
    expect(mapper.distanceBetween(4, 8)).toBeCloseTo(2.5);
    expect(mapper.distanceBetween(8, 9)).toBeCloseTo(2.5);
    expect(mapper.distanceBetween(0, 12)).toBeCloseTo(17.5);
    expect(mapper.distanceBetween(12, 0)).toBeCloseTo(-17.5);
    expect(mapper.rateAt(2)).toBeCloseTo(1.25);
    expect(mapper.rateAt(5)).toBeCloseTo(0.625);
    expect(mapper.hasBidirectionalScrollWithinLookahead(0)).toBe(false);
  });

  test('preserves STOPs without stretching the note, LN or bar-line distances', () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 120;
    json.resources.bpm['01'] = 240;
    json.resources.stop['01'] = 192;
    json.events = [
      { measure: 1, channel: '08', position: [0, 1], value: '01' },
      { measure: 1, channel: '09', position: [0, 1], value: '01' },
    ];
    const timing = createTimingResolver(json);
    const beatAt = createBeatAtSecondsResolverFromTimingResolver(timing);
    const mapper = createLR2ConstantScrollMapper(timing.tempoPoints);
    expect(beatAt(2.2)).toBe(4);
    expect(beatAt(2.8)).toBe(4);
    expect(mapper.distanceBetween(beatAt(2.2), 8)).toBeCloseTo(mapper.distanceBetween(beatAt(2.8), 8));
    expect(mapper.distanceBetween(4, 8)).toBeCloseTo(2.5);
    expect(mapper.distanceBetween(3, 6)).toBeCloseTo(2.5);
    expect(timing.beatToSeconds(8)).toBeCloseTo(4);
  });

  test('keeps very high BPM gimmicks within the distance-based lookahead', () => {
    const mapper = createLR2ConstantScrollMapper([{ beat: 0, bpm: 150000 }]);
    expect(mapper.distanceBetween(0, 1000)).toBeCloseTo(1);
    expect(mapper.firstBeatBeyondDistance(0, 3)).toBeCloseTo(3000);
    expect(mapper.maxBeatWithinDistance(0, 3)).toBeCloseTo(3000);
  });

  test('runs the beats before the chart at the header BPM when the first beat changes it', () => {
    const mapper = createLR2ConstantScrollMapper([{ beat: 0, bpm: 300 }], 75);
    // Two seconds of beats at 75 BPM, then two at 300: the same distance.
    expect(mapper.distanceBetween(-2.5, 0)).toBe(5);
    expect(mapper.distanceBetween(0, 10)).toBe(5);
    expect(mapper.firstBeatBeyondDistance(-2.5, 6)).toBe(2);
    expect(createLR2ConstantScrollMapper([{ beat: 0, bpm: 300 }]).distanceBetween(-10, 0)).toBe(5);
  });

  test('uses the magnitude for a negative-BPM tempo and rejects incomplete or invalid maps', () => {
    expect(createLR2ConstantScrollMapper([{ beat: 0, bpm: -300 }]).distanceBetween(0, 4)).toBe(2);
    for (const tempo of [
      [],
      [{ beat: 1, bpm: 150 }],
      [{ beat: 0, bpm: 0 }],
      [{ beat: 0, bpm: NaN }],
      [{ beat: 0, bpm: Infinity }],
    ]) {
      expect(() => createLR2ConstantScrollMapper(tempo)).toThrow(RangeError);
    }
  });
});

test('LR2 CONSTANT mirrors converted distance, even before chart zero', () => {
  const mapper = createLR2ConstantScrollMapper([
    { beat: 0, bpm: 120 },
    { beat: 4, bpm: 240 },
  ]);
  expect(mapper.mirrorBeatAt(4, 8)).toBeCloseTo(2);
  expect(mapper.mirrorBeatAt(4, 20)).toBeCloseTo(-4);
  for (const forward of [4, 6, 8, 12, 20]) {
    const mirrored = mapper.mirrorBeatAt(4, forward);
    expect(mapper.distanceBetween(mirrored, 4)).toBeCloseTo(mapper.distanceBetween(4, forward));
  }
  expect(mapper.firstBeatBeyondDistance(-4, 2.5)).toBeCloseTo(-2);
  expect(mapper.firstBeatBeyondDistance(-4, 7.5)).toBeCloseTo(2);
  expect(mapper.maxBeatWithinDistance(-4, 7.5)).toBeCloseTo(2);
});
