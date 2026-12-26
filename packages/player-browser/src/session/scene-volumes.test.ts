import { describe, expect, it } from 'vite-plus/test';
import type { SceneVolumeChannel, SceneVolumes } from '../view/types.ts';
import { setSceneVolume } from './scene-volumes.ts';

function settings(initial: SceneVolumes = { master: 1, key: 0.5, bgm: 0.5 }) {
  let volumes = initial;
  const set: [SceneVolumeChannel, number][] = [];
  return {
    calls: set,
    read: () => volumes,
    set: (channel: SceneVolumeChannel, value: number) => {
      set.push([channel, value]);
      volumes = { ...volumes, [channel]: value };
    },
  };
}

describe('setSceneVolume', () => {
  it('sets the channel asked for, within 0 to 1', () => {
    const volumes = settings();
    setSceneVolume(volumes, { channel: 'key', value: 0.25 });
    setSceneVolume(volumes, { channel: 'bgm', value: 3 });
    setSceneVolume(volumes, { channel: 'master', value: -1 });
    expect(volumes.calls).toEqual([
      ['key', 0.25],
      ['bgm', 1],
      ['master', 0],
    ]);
  });

  it('leaves a volume that has the value already, and one that is no number', () => {
    const volumes = settings();
    setSceneVolume(volumes, { channel: 'key', value: 0.5 });
    setSceneVolume(volumes, { channel: 'key', value: Number.NaN });
    expect(volumes.calls).toEqual([]);
  });

  it('does nothing without settings', () => {
    expect(() => setSceneVolume(undefined, { channel: 'key', value: 0.5 })).not.toThrow();
  });
});
