import { describe, expect, it } from 'vite-plus/test';
import { createDynamicGainSchedule } from './dynamic-gain-schedule.ts';

describe('createDynamicGainSchedule', () => {
  it('starts both volumes at 1 and sets each side on its own', () => {
    const schedule = createDynamicGainSchedule();
    expect(schedule.gainAt(true, 0)).toBe(1);
    schedule.set(true, 0.5);
    schedule.set(false, 0.25);
    expect(schedule.gainAt(true, 0)).toBe(0.5);
    expect(schedule.gainAt(false, 0)).toBe(0.25);
  });

  it('gives a voice the volume queued for its start time without applying it early', () => {
    const schedule = createDynamicGainSchedule();
    schedule.queue(true, 2, 0.5);
    schedule.queue(false, 1, 0.75);
    expect(schedule.gainAt(true, 1.5)).toBe(1);
    expect(schedule.gainAt(true, 2)).toBe(0.5);
    expect(schedule.gainAt(false, 1)).toBe(0.75);
    schedule.settle(1.5);
    expect(schedule.gainAt(false, 0)).toBe(0.75);
    expect(schedule.gainAt(true, 0)).toBe(1);
    schedule.settle(2);
    expect(schedule.gainAt(true, 0)).toBe(0.5);
  });

  it('keeps queued changes in time order, a later one at the same time winning', () => {
    const schedule = createDynamicGainSchedule();
    schedule.queue(true, 3, 0.3);
    schedule.queue(true, 1, 0.1);
    schedule.queue(true, 1, 0.2);
    expect(schedule.gainAt(true, 1)).toBe(0.2);
    expect(schedule.gainAt(true, 3)).toBe(0.3);
  });

  it('resets to the chart start values', () => {
    const schedule = createDynamicGainSchedule();
    schedule.set(false, 0.5);
    schedule.queue(true, 1, 0.5);
    schedule.reset();
    expect(schedule.gainAt(false, 0)).toBe(1);
    expect(schedule.gainAt(true, 5)).toBe(1);
  });
});
