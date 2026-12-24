import { describe, expect, it } from 'vite-plus/test';
import { KICK_COUNT, addKick, createKickTrain, stepKickTrain } from './pulse.ts';

const silence = { bands: Array.from({ length: 16 }, () => 0), onset: 0 };
const kick = { bands: Array.from({ length: 16 }, (_, band) => (band < 3 ? 0.9 : 0)), onset: 1 };

describe('stepKickTrain', () => {
  it('hears a kick once, on its attack', () => {
    const train = createKickTrain();
    stepKickTrain(train, silence, 1 / 60);
    expect(stepKickTrain(train, kick, 1 / 60)).toBeGreaterThan(0.5);
    // Held, it is no second kick.
    let more = 0;
    for (let frame = 0; frame < 60; frame += 1) more += stepKickTrain(train, { ...kick, onset: 0 }, 1 / 60);
    expect(more).toBe(0);
    expect(train.ages[0]).toBeCloseTo(1, 5);
  });

  it('hears nothing in silence or in the treble', () => {
    const train = createKickTrain();
    const treble = { bands: Array.from({ length: 16 }, (_, band) => (band > 10 ? 1 : 0)), onset: 1 };
    expect(stepKickTrain(train, silence, 1 / 60)).toBe(0);
    expect(stepKickTrain(train, treble, 1 / 60)).toBe(0);
  });

  it('keeps the last kicks, newest first', () => {
    const train = createKickTrain();
    for (let index = 0; index < KICK_COUNT + 2; index += 1) {
      addKick(train, 0.1 * (index + 1));
      stepKickTrain(train, silence, 0.5);
    }
    expect(train.ages).toHaveLength(KICK_COUNT);
    expect([...train.ages].sort((a, b) => a - b)).toEqual(train.ages);
    expect(train.powers[0]).toBeCloseTo(0.6, 6);
  });
});
