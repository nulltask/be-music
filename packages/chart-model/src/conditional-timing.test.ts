import { describe, expect, test } from 'vite-plus/test';
import type { BeMusicEvent, BMSConditionalBlock } from '@be-music/chart-source';
import { settleConditionalTiming } from './conditional-timing.ts';

const WHEN = 0;
const DEFAULT = 1;
const branches = [{ when: 'MISS>0' }, { default: true as const }];

function change(channel: string, measure: number, block: number, branch: number): BeMusicEvent {
  const whole = Math.floor(measure);
  return {
    channel,
    measure: whole,
    position: [Math.round((measure - whole) * 192), 192],
    value: '01',
    prepared: { conditional: { block, branch } },
  };
}

describe('settleConditionalTiming', () => {
  const blocks: BMSConditionalBlock[] = [{ measure: 2.5, branches }];

  test.each(['03', '08', '09', 'SC'])(
    'ahead of its block, a %s of #DEFAULT always holds and another never',
    (channel) => {
      const [settled, ...rest] = settleConditionalTiming(
        [change(channel, 2.25, 0, DEFAULT), change(channel, 2.25, 0, WHEN)],
        blocks,
      );
      expect(rest).toEqual([]);
      expect(settled).toEqual({ channel, measure: 2, position: [48, 192], value: '01' });
    },
  );

  test('leaves the changes from the block on, the notes and the untagged objects as they are', () => {
    const { prepared: _, ...shared } = change('08', 1, 0, WHEN);
    const events = [change('08', 2.5, 0, WHEN), change('09', 3, 0, DEFAULT), change('11', 2, 0, WHEN), shared];
    expect(settleConditionalTiming(events, blocks)).toEqual(events);
  });

  test('gives a change ahead of a nested block to the enclosing branch, by the same rule', () => {
    const nested: BMSConditionalBlock[] = [
      { measure: 2, branches },
      { measure: 4, branches, parent: { block: 0, branch: WHEN } },
      { measure: 4, branches, parent: { block: 0, branch: DEFAULT } },
    ];
    const settle = (measure: number, block: number, branch: number) =>
      settleConditionalTiming([change('08', measure, block, branch)], nested).map(
        (event) => event.prepared?.conditional,
      );
    expect(settle(3, 1, DEFAULT)).toEqual([{ block: 0, branch: WHEN }]);
    expect(settle(3, 1, WHEN)).toEqual([]);
    expect(settle(1, 1, DEFAULT)).toEqual([]);
    expect(settle(1, 2, DEFAULT)).toEqual([undefined]);
    expect(settle(4, 1, WHEN)).toEqual([{ block: 1, branch: WHEN }]);
  });

  test('takes a position written as a rounded fraction for the block it means', () => {
    const third = change('08', 2, 0, WHEN);
    third.position = [2, 3];
    expect(settleConditionalTiming([third], [{ measure: 2 + 2 / 3 + 1e-12, branches }])).toEqual([third]);
  });
});
