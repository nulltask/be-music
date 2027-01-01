import type { RulesetId } from '@be-music/player-engine/ruleset';
import type { ReplayAutoSaveRule } from '@be-music/player-scene-model';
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

  it('sets a replay slot’s rule, with the cue', () => {
    const kept = settings();
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 1, rule: 'score-update' }, kept)).toBe(true);
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 3, rule: 'always' }, kept)).toBe(true);
    expect(kept.replayAutoSave.set.mock.calls).toEqual([
      [1, 'score-update'],
      [3, 'always'],
    ]);
  });

  it('leaves a slot the host does not keep alone', () => {
    const kept = settings([]);
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 0, rule: 'always' }, kept)).toBe(false);
    expect(runSettingIntent({ type: 'replay-auto-save', slot: 0, rule: 'always' }, { on: {} })).toBe(false);
    expect(kept.replayAutoSave.set).not.toHaveBeenCalled();
  });

  it('picks a judge ruleset the host offers, with the cue', () => {
    const set = vi.fn();
    const judgeRuleset = {
      read: () => ({ selected: 'lr2', choices: ['lr2', 'beatoraja', 'dx'], default: 'lr2' }) as const,
      set,
    };
    const pick = (ruleset: RulesetId, kept: SelectSettings) =>
      runSettingIntent({ type: 'judge-ruleset', ruleset }, kept);
    expect(pick('beatoraja', { on: {}, judgeRuleset })).toBe(true);
    expect(set.mock.calls).toEqual([['beatoraja']]);
    // The one in force, one the host leaves out, and a host that keeps none.
    expect(pick('lr2', { on: {}, judgeRuleset })).toBe(false);
    expect(pick('plugout', { on: {}, judgeRuleset })).toBe(false);
    expect(pick('dx', { on: {} })).toBe(false);
    expect(set).toHaveBeenCalledOnce();
    expect(readSelectSettings({ on: {}, judgeRuleset }).judgeRuleset?.()).toEqual(judgeRuleset.read());
  });

  it('steps the judge ruleset from the one in force, twice for two clicks before the next frame', () => {
    const choices = ['lr2', 'beatoraja', 'dx'] as const;
    let selected: RulesetId = 'lr2';
    const judgeRuleset = {
      read: () => ({ selected, choices, default: 'lr2' as const }),
      set: (ruleset: RulesetId) => void (selected = ruleset),
    };
    const step = (by: 1 | -1) => runSettingIntent({ type: 'judge-ruleset', step: by }, { on: {}, judgeRuleset });
    expect([step(1), step(1)]).toEqual([true, true]);
    expect(selected).toBe('dx');
    step(1);
    expect(selected).toBe('lr2');
    step(-1);
    expect(selected).toBe('dx');
    expect(runSettingIntent({ type: 'judge-ruleset', step: 1 }, { on: {} })).toBe(false);
  });
});
