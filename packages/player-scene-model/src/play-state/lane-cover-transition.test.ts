import { describe, expect, test } from 'vite-plus/test';
import { easeHiSpeed } from '../play-options/hi-speed.ts';
import type { LaneCoverState } from './lane-cover.ts';
import { LaneCoverTransition } from './lane-cover-transition.ts';

const cover = (values: Partial<LaneCoverState> = {}): LaneCoverState => ({
  side: '1P',
  sudden: 0.2,
  suddenOn: true,
  hidden: 0.1,
  hiddenOn: false,
  lift: 0.1,
  liftOn: false,
  ...values,
});

describe('LaneCoverTransition', () => {
  test('takes the first setting at once', () => {
    const transition = new LaneCoverTransition(200);
    const covers = [cover()];
    expect(transition.update(covers, 0)).toBe(covers);
  });

  test('slides a raised cover with the hi-speed ease and lands on the setting itself', () => {
    const transition = new LaneCoverTransition(200);
    transition.update([cover()], 0);
    const raised = [cover({ sudden: 0.4 })];
    expect(transition.update(raised, 1000)[0]!.sudden).toBe(0.2);
    expect(transition.update(raised, 1100)[0]!.sudden).toBeCloseTo(easeHiSpeed(0.2, 0.4, 1000, 1100, 200));
    expect(transition.update(raised, 1200)).toBe(raised);
  });

  test('raises a LIFT switched on from 0 and lowers one switched off to 0', () => {
    const transition = new LaneCoverTransition(200);
    transition.update([cover()], 0);
    const on = [cover({ liftOn: true })];
    transition.update(on, 1000);
    const rising = transition.update(on, 1100)[0]!;
    expect(rising.lift).toBeGreaterThan(0);
    expect(rising.lift).toBeLessThan(0.1);
    expect(rising.liftOn).toBe(true);
    transition.update(on, 2000);
    const off = [cover({ liftOn: false })];
    transition.update(off, 3000);
    expect(transition.update(off, 3100)[0]!.lift).toBeLessThan(0.1);
    expect(transition.update(off, 3200)).toBe(off);
  });

  test('a new setting mid-slide starts from where the cover is drawn', () => {
    const transition = new LaneCoverTransition(200);
    transition.update([cover()], 0);
    transition.update([cover({ sudden: 0.4 })], 1000);
    const midway = easeHiSpeed(0.2, 0.4, 1000, 1100, 200);
    const back = [cover({ sudden: 0.2 })];
    expect(transition.update(back, 1100)[0]!.sudden).toBeCloseTo(midway);
  });

  test('jump and other sides take the setting at once', () => {
    const transition = new LaneCoverTransition(200);
    transition.update([cover()], 0);
    const raised = [cover({ sudden: 0.6 })];
    transition.jump(raised);
    expect(transition.update(raised, 10)).toBe(raised);
    const both = [cover(), cover({ side: '2P' })];
    expect(transition.update(both, 20)).toBe(both);
  });
});
