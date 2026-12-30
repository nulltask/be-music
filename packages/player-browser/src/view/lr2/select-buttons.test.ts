import { DEFAULT_PLAY_OPTIONS, type PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import type { SelectFrame } from '../types.ts';
import { resolveLR2ButtonIntents, type LR2ButtonSkin } from './select-buttons.ts';

interface Click {
  readonly half?: 1 | -1;
  readonly plusOnly?: number;
  readonly options?: Partial<PlayOptions>;
  readonly frame?: Partial<SelectFrame>;
  readonly skin?: LR2ButtonSkin;
}

const click = (type: number, { half = 1, plusOnly = 0, options, frame, skin }: Click = {}) =>
  resolveLR2ButtonIntents(
    { type, plusOnly },
    half,
    {
      entries: [],
      cursor: 0,
      ...frame,
      playOptions: { ...DEFAULT_PLAY_OPTIONS, ...options },
    } as unknown as SelectFrame,
    skin,
  );
const option = (key: keyof PlayOptions, value: unknown) => ({ type: 'set-play-option', key, value });

describe('resolveLR2ButtonIntents', () => {
  it('steps a value by the half clicked, or by the plusOnly column on either half', () => {
    for (const half of [1, -1] as const) {
      expect(click(57, { half })).toEqual([{ type: 'play-option', key: 'hiSpeed', step: half }]);
      expect(click(57, { half, plusOnly: 1 })).toEqual([{ type: 'play-option', key: 'hiSpeed', step: 1 }]);
      expect(click(57, { half, plusOnly: 2 })).toEqual([{ type: 'play-option', key: 'hiSpeed', step: -1 }]);
    }
    expect(click(40, { half: -1, options: { gauge1P: 'HARD' } })).toEqual([option('gauge1P', 'GROOVE')]);
    // A gauge LR2 does not have steps from the cell it is drawn on.
    expect(click(40, { half: 1, options: { gauge1P: 'beatoraja:EX-HARD' } })).toEqual([option('gauge1P', 'DEATH')]);
    expect(click(40, { half: 1, options: { gauge1P: 'DEATH-CORRECTED' } })).toEqual([option('gauge1P', 'EASY')]);
    expect(click(72, { half: -1 })).toEqual([{ type: 'play-option', key: 'bga', step: -1 }]);
  });

  it('moves the difficulty, the keys and the sort on by one wherever the button is clicked', () => {
    for (const [type, key] of [
      [10, 'difficultyFilter'],
      [11, 'keysFilter'],
      [12, 'sort'],
    ] as const) {
      expect(click(type, { half: -1 })).toEqual([{ type: 'play-option', key, step: 1 }]);
    }
  });

  it('steps the target through LR2’s own and its rate within 50-100 %', () => {
    expect(click(77, { options: { scoreTarget: 'RATE_A' } })).toEqual([option('scoreTarget', 'SCORE_RATE')]);
    expect(click(77, { half: -1, options: { scoreTarget: 'RATE_AAA' } })).toEqual([option('scoreTarget', 'IR_NEXT_1')]);
    expect(click(76, { options: { scoreTargetRate: 100 } })).toEqual([option('scoreTargetRate', 50)]);
    expect(click(76, { plusOnly: 2, options: { scoreTargetRate: 90 } })).toEqual([option('scoreTargetRate', 89)]);
  });

  it('switches LIFT on both sides', () => {
    expect(click(331, { options: { liftOn1P: false, liftOn2P: true } })).toEqual([
      option('liftOn1P', true),
      option('liftOn2P', true),
    ]);
  });

  it('marks the chart under the cursor as a favourite, and no other bar', () => {
    const on = (kind: string) => click(90, { frame: { entries: [{ kind }] } as unknown as Partial<SelectFrame> });
    expect(on('chart')).toEqual([{ type: 'browse', command: { type: 'favorite', list: 'charts' } }]);
    expect(on('folder')).toEqual([]);
  });

  it('replays the slot picked, when one holds a replay', () => {
    const slots = (selected: number) => ({ replaySlots: { selected } }) as unknown as Partial<SelectFrame>;
    expect(click(19, { frame: slots(2) })).toEqual([{ type: 'replay', slot: 2 }]);
    expect(click(19, { frame: slots(-1) })).toEqual([]);
    expect(click(19)).toEqual([]);
  });

  it('steps the rule of the first replay slot through LR2’s own, when the host keeps the slots', () => {
    const frame = { replayAutoSave: ['score-update', 'never', 'never', 'never'] } as Partial<SelectFrame>;
    expect(click(83, { frame })).toEqual([{ type: 'replay-auto-save', slot: 0, rule: 'lr2:clear' }]);
    expect(click(83, { frame, half: -1 })).toEqual([{ type: 'replay-auto-save', slot: 0, rule: 'always' }]);
    expect(click(83)).toEqual([]);
  });

  it('shows a help text of the skin, unless its file is missing', () => {
    const file = { name: 'GENERAL.txt', text: 'help' };
    const skin: LR2ButtonSkin = { helpText: (index) => (index === 3 ? file : undefined) };
    expect(click(203, { skin })).toEqual([{ type: 'skin-text', file }]);
    expect(click(204, { skin })).toEqual([]);
  });

  it('opens the skin options and the key config', () => {
    expect(click(14)).toEqual([{ type: 'skin-config' }]);
    expect(click(13)).toEqual([{ type: 'key-config' }]);
  });
});
