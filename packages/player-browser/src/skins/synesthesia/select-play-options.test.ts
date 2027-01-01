import {
  CLASSIC_HI_SPEED_STEPS,
  DEFAULT_PLAY_OPTIONS,
  type BeMusicJudgeRuleset,
  type BeMusicPlayOptions,
  type BeMusicSelectActions,
} from '@be-music/player-skin-sdk';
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

describe('a second click before the next frame', () => {
  /** Clicks an item of one drawn frame `clicks` times, and gives the options the host then holds. */
  function click(label: string, initial: Partial<BeMusicPlayOptions>, press: 1 | -1 | 'reset', clicks = 2) {
    let held: BeMusicPlayOptions = { ...DEFAULT_PLAY_OPTIONS, ...initial };
    const updatePlayOptions: BeMusicSelectActions['updatePlayOptions'] = (update) => {
      held = { ...held, ...update(held) };
    };
    const items = quickPlayOptions({
      playOptions: held,
      actions: { updatePlayOptions } as BeMusicSelectActions,
      focusedChart: undefined,
      judgeRuleset: undefined,
    });
    const item = items.find((entry) => entry.label === label)!;
    for (let index = 0; index < clicks; index++) {
      if (press === 'reset') item.reset!();
      else item.step!(press);
    }
    return held;
  }

  it('steps the hi-speed twice in each of its units', () => {
    expect(click('HI-SPEED', { hiSpeed: 2 }, 1).hiSpeed).toBeCloseTo(2.2);
    expect(click('HI-SPEED', { hiSpeed: 2 }, -1).hiSpeed).toBeCloseTo(1.8);
    expect(click('FLOATING HS', { hiSpeed: 2, floatingHiSpeed: true }, 1).hiSpeed).toBe(3);
    expect(click('HI-SPEED', { normalHiSpeedLevel: 19 }, 1).normalHiSpeedLevel).toBe(1);
    const [first, , third] = CLASSIC_HI_SPEED_STEPS;
    expect(click('HI-SPEED', { classicHiSpeed: true, hiSpeed: first! }, 1).hiSpeed).toBe(third);
  });

  it('turns SUDDEN+ on and off again, and keeps HIDDEN', () => {
    const hidden = { hiddenSudden1P: 'HIDDEN', laneCover: false } as const;
    expect(click('SUDDEN+', hidden, 1, 1)).toMatchObject({ hiddenSudden1P: 'HID+SUD', laneCover: true });
    expect(click('SUDDEN+', hidden, 1)).toMatchObject({ hiddenSudden1P: 'HIDDEN' });
    expect(click('SUDDEN+', { hiddenSudden1P: 'HID+SUD', laneCover: true }, 'reset').hiddenSudden1P).toBe('HIDDEN');
  });

  it('steps the cover height twice', () => {
    expect(click('COVER HEIGHT', { shutter: 0.25 }, 1).shutter).toBeCloseTo(0.35);
  });

  it('resets the hi-speed level with the hi-speed', () => {
    const { normalHiSpeedLevel, hiSpeed } = DEFAULT_PLAY_OPTIONS;
    expect(click('HI-SPEED', { normalHiSpeedLevel: 5, hiSpeed: 4 }, 'reset')).toMatchObject({
      normalHiSpeedLevel,
      hiSpeed,
    });
  });
});

it('the strip stays within one row in landscape and two in portrait', () => {
  const double = strip(LR2, DOUBLE).items.length;
  expect(double).toBe(9);
  expect(quickOptionColumns(double, false)).toBe(9);
  expect(quickOptionColumns(double, true)).toBe(5);
  expect(quickOptionColumns(strip(LR2).items.length, true)).toBe(4);
});
