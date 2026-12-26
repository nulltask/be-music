import { REPLAY_AUTO_SAVE_RULES, type ReplayAutoSaveRule } from '@be-music/player-scene-model';
import { describe, expect, it, vi } from 'vite-plus/test';
import { readSelectSettings, runSettingIntent, type SelectSettings } from './select-settings.ts';

function settings(rules: readonly ReplayAutoSaveRule[] = ['never', 'never', 'never', 'never']) {
  return {
    volumes: { read: () => ({ master: 1, key: 1, bgm: 0.5 }), set: vi.fn() },
    replayAutoSave: { read: () => rules, set: vi.fn() },
    savesScore: () => false,
    on: { skinConfig: vi.fn(), keyConfig: vi.fn() },
  } satisfies SelectSettings;
}

describe('readSelectSettings', () => {
  it('is what the frame carries, and nothing the host does not keep', () => {
    const kept = settings();
    expect(readSelectSettings(kept)).toEqual({
      volumes: kept.volumes.read(),
      replayAutoSave: kept.replayAutoSave.read(),
      savesScore: false,
    });
    expect(readSelectSettings({ on: {} })).toEqual({});
  });
});

describe('runSettingIntent', () => {
  it('opens the skin’s options and the key config, without a cue', () => {
    const kept = settings();
    expect(runSettingIntent({ type: 'skin-config' }, kept)).toBe(false);
    expect(runSettingIntent({ type: 'key-config' }, kept)).toBe(false);
    expect(kept.on.skinConfig).toHaveBeenCalledOnce();
    expect(kept.on.keyConfig).toHaveBeenCalledOnce();
    expect(() => runSettingIntent({ type: 'key-config' }, { on: {} })).not.toThrow();
  });

  it('sets a volume, without a cue', () => {
    const kept = settings();
    expect(runSettingIntent({ type: 'set-volume', channel: 'bgm', value: 0.25 }, kept)).toBe(false);
    expect(kept.volumes.set.mock.calls).toEqual([['bgm', 0.25]]);
  });

  it('steps a replay slot’s rule either way round, with the cue', () => {
    const kept = settings();
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 1, step: 1 }, kept)).toBe(true);
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 3, step: -1 }, kept)).toBe(true);
    expect(kept.replayAutoSave.set.mock.calls).toEqual([
      [1, REPLAY_AUTO_SAVE_RULES[1]],
      [3, REPLAY_AUTO_SAVE_RULES.at(-1)],
    ]);
  });

  it('leaves a slot the host does not keep alone', () => {
    const kept = settings([]);
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 0, step: 1 }, kept)).toBe(false);
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 0, step: 1 }, { on: {} })).toBe(false);
    expect(kept.replayAutoSave.set).not.toHaveBeenCalled();
  });
});
