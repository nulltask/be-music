import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { setMasterVolume } from '@be-music/player-browser/audio';
import { DEFAULT_PLAY_OPTIONS } from '@be-music/player-scene-model';
import { createSceneSettings, type SceneSettingOption, type SceneSettingsDeps } from './scene-settings.ts';

vi.mock('@be-music/player-browser/audio', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  setMasterVolume: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

function harness(changes: Partial<SceneSettingsDeps['settings']> = {}) {
  const settings: SceneSettingsDeps['settings'] = {
    ...DEFAULT_PLAY_OPTIONS,
    judgeRuleset: 'lr2',
    anyKey: false,
    muted: false,
    replaySlotAutoSave1: 'never',
    replaySlotAutoSave2: 'never',
    replaySlotAutoSave3: 'never',
    replaySlotAutoSave4: 'never',
    masterVolume: 80,
    keyVolume: 100,
    bgmVolume: 50,
    ...changes,
  };
  const play = { setAudioVolume: vi.fn() };
  const refreshOption = vi.fn<(option: SceneSettingOption) => void>();
  const scheduleSettingsSave = vi.fn();
  const scenes = createSceneSettings({ settings, gameplayView: () => play, refreshOption, scheduleSettingsSave });
  return { settings, play, refreshOption, scheduleSettingsSave, scenes };
}

describe('the volumes', () => {
  test('are read as ratios of the options', () => {
    expect(harness().scenes.volumes.read()).toEqual({ master: 0.8, key: 1, bgm: 0.5 });
  });

  test('one set on a screen applies at once, in whole percent, and shows in the Options dialog', () => {
    const { scenes, settings, play, refreshOption, scheduleSettingsSave } = harness();
    scenes.volumes.set('master', 0.333);
    expect(settings.masterVolume).toBe(33);
    expect(setMasterVolume).toHaveBeenLastCalledWith(0.33);
    scenes.volumes.set('key', 0.25);
    expect(play.setAudioVolume).toHaveBeenLastCalledWith('key', 0.25);
    scenes.volumes.set('bgm', 1);
    expect(play.setAudioVolume).toHaveBeenLastCalledWith('bgm', 1);
    expect(refreshOption.mock.calls.flat()).toEqual(['masterVolume', 'keyVolume', 'bgmVolume']);
    // The saved settings are what the next visit starts from, so each change is saved with them.
    expect(scheduleSettingsSave).toHaveBeenCalledTimes(3);
  });

  test('the same percent again does nothing, and Mute stays on', () => {
    const { scenes, settings, refreshOption, scheduleSettingsSave } = harness({ muted: true });
    scenes.volumes.set('master', 0.801);
    expect(refreshOption).not.toHaveBeenCalled();
    expect(scheduleSettingsSave).not.toHaveBeenCalled();
    scenes.volumes.set('master', 0.5);
    expect(settings).toMatchObject({ masterVolume: 50, muted: true });
    expect(setMasterVolume).toHaveBeenLastCalledWith(0);
  });
});

test('a replay slot’s auto-save rule set on a screen is the option’s, and is saved', () => {
  const { scenes, settings, refreshOption, scheduleSettingsSave } = harness();
  expect(scenes.replayAutoSave.read()[1]).toBe('never');
  scenes.replayAutoSave.set(1, 'always');
  expect(settings.replaySlotAutoSave2).toBe('always');
  expect(refreshOption).toHaveBeenCalledWith('replaySlotAutoSave2');
  expect(scheduleSettingsSave).toHaveBeenCalledOnce();
  scenes.replayAutoSave.set(4, 'always');
  expect(scheduleSettingsSave).toHaveBeenCalledOnce();
});

test('a play with an assisted option, or one that practises, cannot better the score', () => {
  expect(harness().scenes.savesScore()).toBe(true);
  expect(harness().scenes.savesScore({ practice: true })).toBe(false);
  expect(harness({ practice: true }).scenes.savesScore({ practice: false })).toBe(true);
  expect(harness({ autoScratch1P: true }).scenes.savesScore()).toBe(false);
});
