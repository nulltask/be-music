import { describe, expect, it } from 'vite-plus/test';
import { REPLAY_AUTO_SAVE_RULES } from '@be-music/player-scene-model';
import { LR2_BUTTON, LR2_NUM, LR2_SLIDER } from '../ids/index.ts';
import {
  LR2_REPLAY_SAVE_CYCLE,
  lr2ReplaySaveCell,
  lr2ReplaySaveText,
  lr2VolumeSliderChannel,
  resolveLR2HostButton,
  resolveLR2VolumeNumber,
  resolveLR2VolumeSlider,
  stepLR2ReplaySave,
} from './host-settings.ts';

const VOLUMES = { master: 0.8, key: 1.5, bgm: 0.254 };
const NUMBERS = [LR2_NUM.MASTER_VOLUME, LR2_NUM.KEY_VOLUME, LR2_NUM.BGM_VOLUME];
const SLIDERS = [LR2_SLIDER.MASTER_VOLUME, LR2_SLIDER.KEY_VOLUME, LR2_SLIDER.BGM_VOLUME];

describe('the volumes', () => {
  it('read 0 to 100 on numbers 57-59 and 0 to 1 on sliders 17-19', () => {
    expect(NUMBERS.map((num) => resolveLR2VolumeNumber(num, VOLUMES))).toEqual([80, 100, 25]);
    expect(SLIDERS.map((type) => resolveLR2VolumeSlider(type, VOLUMES))).toEqual([0.8, 1, 0.254]);
    expect(SLIDERS.map(lr2VolumeSliderChannel)).toEqual(['master', 'key', 'bgm']);
  });

  it('leave other ids, and every one without volumes, to the rest', () => {
    expect([56, 60].map((num) => resolveLR2VolumeNumber(num, VOLUMES))).toEqual([undefined, undefined]);
    expect([16, 20].map((type) => resolveLR2VolumeSlider(type, VOLUMES))).toEqual([undefined, undefined]);
    expect(resolveLR2VolumeNumber(LR2_NUM.MASTER_VOLUME, undefined)).toBeUndefined();
    expect(resolveLR2VolumeSlider(LR2_SLIDER.MASTER_VOLUME, undefined)).toBeUndefined();
  });
});

describe('the replay save button', () => {
  it('shows LR2’s five choices by their cells and labels', () => {
    expect(LR2_REPLAY_SAVE_CYCLE.map(lr2ReplaySaveCell)).toEqual([0, 1, 2, 3, 4]);
    expect(LR2_REPLAY_SAVE_CYCLE.map(lr2ReplaySaveText)).toEqual(['OFF', 'ALWAYS', 'HISCORE', 'CLEAR', 'FULLCOMBO']);
  });

  it('draws a rule LR2 does not have as the nearest one', () => {
    const others = REPLAY_AUTO_SAVE_RULES.filter((rule) => !LR2_REPLAY_SAVE_CYCLE.includes(rule));
    expect(Object.fromEntries(others.map((rule) => [rule, lr2ReplaySaveText(rule)]))).toEqual({
      'score-update': 'HISCORE',
      'miss-count-update': 'HISCORE',
      'miss-count-update-or-equal': 'HISCORE',
      'max-combo-update': 'HISCORE',
      'max-combo-update-or-equal': 'HISCORE',
      'clear-update': 'CLEAR',
      'clear-update-or-equal': 'CLEAR',
      'any-update': 'HISCORE',
    });
  });

  it('steps either way round from the cell shown', () => {
    expect(stepLR2ReplaySave('never', 1)).toBe('always');
    expect(stepLR2ReplaySave('never', -1)).toBe('lr2:full-combo');
    expect(stepLR2ReplaySave('lr2:full-combo', 1)).toBe('never');
    expect(stepLR2ReplaySave('score-update', 1)).toBe('lr2:clear');
  });
});

describe('resolveLR2HostButton', () => {
  it('shows the volumes on and the replay save rule, each only when the host keeps it', () => {
    const host = { volumes: VOLUMES, replaySave: 'always' } as const;
    expect(resolveLR2HostButton(LR2_BUTTON.VOLUME_ON, host)).toBe(1);
    expect(resolveLR2HostButton(LR2_BUTTON.REPLAY_SAVE, host)).toBe(1);
    expect(resolveLR2HostButton(LR2_BUTTON.VOLUME_ON, {})).toBeUndefined();
    expect(resolveLR2HostButton(LR2_BUTTON.REPLAY_SAVE, {})).toBeUndefined();
    expect(resolveLR2HostButton(LR2_BUTTON.BGA, host)).toBeUndefined();
  });
});
