import { DEFAULT_PLAY_OPTIONS, type BeMusicJudgeRuleset, type BeMusicSelectActions } from '@be-music/player-skin-sdk';
import { seedLibraryChartPlayVariant } from '@be-music/player-scene-model';
import { describe, expect, it, vi } from 'vite-plus/test';
import { quickOptionColumns, quickPlayOptions } from './select-play-options.ts';

type Frame = Parameters<typeof quickPlayOptions>[0];

const DOUBLE = { chartPath: 'double.bms', chart: { bms: { controlFlow: [] }, events: [] } } as unknown as NonNullable<
  Frame['focusedChart']
>;
seedLibraryChartPlayVariant(DOUBLE, '14');

function strip(judgeRuleset?: BeMusicJudgeRuleset, focusedChart?: Frame['focusedChart']) {
  const setJudgeRuleset = vi.fn();
  const actions = { setPlayOption: vi.fn(), cyclePlayOption: vi.fn(), setJudgeRuleset };
  const items = quickPlayOptions({
    playOptions: { ...DEFAULT_PLAY_OPTIONS },
    actions: actions as unknown as BeMusicSelectActions,
    focusedChart,
    judgeRuleset,
  });
  return { items, setJudgeRuleset };
}

const LR2: BeMusicJudgeRuleset = { selected: 'lr2', choices: ['lr2', 'beatoraja', 'dx'], default: 'lr2' };

describe('quickPlayOptions', () => {
  it('starts with the judge ruleset, which steps through the choices and wraps', () => {
    const { items, setJudgeRuleset } = strip(LR2);
    expect(items[0]).toMatchObject({ label: 'RULESET', value: 'LR2' });
    items[0]!.step!(1);
    items[0]!.step!(-1);
    expect(setJudgeRuleset.mock.calls).toEqual([['beatoraja'], ['dx']]);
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
