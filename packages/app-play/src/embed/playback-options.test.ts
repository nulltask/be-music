import { describe, expect, it } from 'vite-plus/test';
import { applyPlaybackOption, DEFAULT_EMBED_PLAYBACK_OPTIONS, playbackOptionSettings } from './playback-options.ts';

describe('playbackOptionSettings', () => {
  it('starts with both sounds on, invisible notes off and the hi-speed up to 10', () => {
    expect(playbackOptionSettings(DEFAULT_EMBED_PLAYBACK_OPTIONS)).toEqual({
      audioVolumes: { key: 1, bgm: 1 },
      showInvisibleNotes: false,
      initialHiSpeed: 2,
      hiSpeedMax: 10,
    });
  });

  it('silences only the sound turned off', () => {
    expect(playbackOptionSettings({ ...DEFAULT_EMBED_PLAYBACK_OPTIONS, keySound: false }).audioVolumes).toEqual({
      key: 0,
      bgm: 1,
    });
  });
});

describe('applyPlaybackOption', () => {
  it('changes the running play and remembers the choice for the next one', () => {
    const calls: unknown[] = [];
    const scene = {
      setAudioVolume: (channel: string, volume: number) => calls.push([channel, volume]),
      setShowInvisibleNotes: (shown: boolean) => calls.push(['invisible', shown]),
      setHiSpeed: (hiSpeed: number) => calls.push(['hi-speed', hiSpeed]),
    };
    let options = applyPlaybackOption(DEFAULT_EMBED_PLAYBACK_OPTIONS, { key: 'keySound', value: false }, scene);
    options = applyPlaybackOption(options, { key: 'bgm', value: false }, scene);
    options = applyPlaybackOption(options, { key: 'bgm', value: true }, scene);
    options = applyPlaybackOption(options, { key: 'invisibleNotes', value: true }, scene);
    options = applyPlaybackOption(options, { key: 'hiSpeed', value: 8.5 }, scene);
    expect(calls).toEqual([
      ['key', 0],
      ['bgm', 0],
      ['bgm', 1],
      ['invisible', true],
      ['hi-speed', 8.5],
    ]);
    expect(options).toEqual({ keySound: false, bgm: true, invisibleNotes: true, hiSpeed: 8.5 });
  });
});
