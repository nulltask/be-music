import { DEFAULT_PLAY_OPTIONS, type BeMusicJudgeRuleset, type BeMusicSelectActions } from '@be-music/player-skin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { quickOptionColumns, quickPlayOptions } from './select-play-options.ts';

type Frame = Parameters<typeof quickPlayOptions>[0];

/** A chart with a note on each side's seventh key. */
const DOUBLE = {
  chartPath: 'double.bms',
  chart: { bms: { controlFlow: [], player: 3 }, events: [{ channel: '19' }, { channel: '29' }] },
} as unknown as NonNullable<Frame['focusedChart']>;

function strip(judgeRuleset?: BeMusicJudgeRuleset, focusedChart?: Frame['focusedChart']) {
  const setJudgeRuleset = vi.fn();
  const cycleJudgeRuleset = vi.fn();
  const actions = { setPlayOption: vi.fn(), cyclePlayOption: vi.fn(), setJudgeRuleset, cycleJudgeRuleset };
  const items = quickPlayOptions({
    playOptions: { ...DEFAULT_PLAY_OPTIONS },
    actions: actions as unknown as BeMusicSelectActions,
    focusedChart,
    judgeRuleset,
  });
  return { items, setJudgeRuleset, cycleJudgeRuleset };
}

const LR2: BeMusicJudgeRuleset = { selected: 'lr2', choices: ['lr2', 'beatoraja', 'dx'], default: 'lr2' };

describe('quickPlayOptions', () => {
  it('starts with the judge ruleset, which steps from the one in force', () => {
    const { items, setJudgeRuleset, cycleJudgeRuleset } = strip(LR2);
    expect(items[0]).toMatchObject({ label: 'RULESET', value: 'LR2' });
    items[0]!.step!(1);
    items[0]!.step!(-1);
    expect(cycleJudgeRuleset.mock.calls).toEqual([[1], [-1]]);
    expect(setJudgeRuleset).not.toHaveBeenCalled();
  });

  it('resets the judge ruleset to the host’s default', () => {
    const { items, setJudgeRuleset } = strip({ ...LR2, selected: 'dx' });
    expect(items[0]!.value).toBe('DX MODE');
    items[0]!.reset!();
    expect(setJudgeRuleset.mock.calls).toEqual([['lr2']]);
  });

  it('has no judge ruleset when the host gives none', () => {
    expect(strip().items[0]!.label).toBe('NOTES');
  });

  it('keeps figures in place and lets every name scroll', () => {
    expect(
      strip(LR2)
        .items.filter((item) => item.numeric)
        .map((item) => item.label),
    ).toEqual(['HI-SPEED', 'COVER HEIGHT']);
  });
});

it('the strip stays within one row in landscape and two in portrait', () => {
  const double = strip(LR2, DOUBLE).items.length;
  expect(double).toBe(9);
  expect(quickOptionColumns(double, false)).toBe(9);
  expect(quickOptionColumns(double, true)).toBe(5);
  expect(quickOptionColumns(strip(LR2).items.length, true)).toBe(4);
});
