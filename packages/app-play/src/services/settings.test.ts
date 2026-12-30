import { DEFAULT_HISPEED } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import type { DeviceSignals } from '../device-profile.ts';
import { OPTION_SETTINGS_STORAGE_KEY, readPageOptionSettings } from '../option-settings.ts';
import { createPlayerGUIState, resolveCompressorMode, type SettingStorage } from './settings.ts';

/** A `localStorage` stand-in, seeded with `entries`. */
function memoryStorage(
  entries: Record<string, string> = {},
): SettingStorage & { readonly values: Map<string, string> } {
  const values = new Map(Object.entries(entries));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

/** Storage that throws on every call, as a blocked `localStorage` does in a private window. */
const blockedStorage: SettingStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

const desktop: DeviceSignals = {
  coarsePointer: false,
  anyCoarsePointer: false,
  prefersReducedMotion: false,
  screenWidth: 1920,
  screenHeight: 1080,
};
const phone: DeviceSignals = {
  ...desktop,
  coarsePointer: true,
  anyCoarsePointer: true,
  screenWidth: 390,
  screenHeight: 844,
};

describe('createPlayerGUIState', () => {
  const actions = {
    openFolder: vi.fn(),
    openFiles: vi.fn(),
    screenshot: vi.fn(),
  };
  const create = (storage: SettingStorage, overrides: { devicePixelRatio?: number; signals?: DeviceSignals } = {}) =>
    createPlayerGUIState({
      settings: readPageOptionSettings(storage),
      signals: overrides.signals ?? desktop,
      devicePixelRatio: overrides.devicePixelRatio ?? 2,
      builtInSkinId: (stored) => (stored === 'plain' ? 'plain' : 'synesthesia'),
      actions,
    });

  test('starts a first visit from the defaults', () => {
    const state = create(memoryStorage());
    expect(state).toMatchObject({
      autoPlay: false,
      masterVolume: 100,
      muted: false,
      keyVolume: 100,
      bgmVolume: 100,
      playInSilentMode: true,
      loudnessNormalization: false,
      loudnessOffsetDb: 0,
      compressor: true,
      autoSaveReplay: false,
      // Device names stay out of replays until the player opts in.
      replayDeviceNames: false,
      tempoEnabled: false,
      tempoStretchAlgorithm: 'wsola',
      tempoPercent: 0,
      judgeRuleset: 'lr2',
      gauge: 'GROOVE',
      random1P: 'OFF',
      sort: 'OFF',
      hiSpeed: DEFAULT_HISPEED,
      skinFamilyOverride: 'auto',
      builtInSkin: 'synesthesia',
      skinEffects: 'full',
      renderResolution: 1.5,
      playLayout: 'auto',
      recordingFormat: 'mp4/avc',
      status: 'Ready',
    });
    expect(state.openFolder).toBe(actions.openFolder);
    expect(state.recordGameplay).toBe(false);
    expect(state.recordingResultSeconds).toBe(3);
  });

  test('picks up every remembered setting from its be-music.* key', () => {
    const state = create(
      memoryStorage({
        'be-music.volumes': JSON.stringify({ masterVolume: 70, keyVolume: 60, bgmVolume: 50 }),
        'be-music.play-in-silent-mode': 'off',
        'be-music.play-tempo': JSON.stringify({
          tempoEnabled: true,
          tempoPercent: 10,
          tempoPitchMode: 'keep-pitch',
        }),
        'be-music.hi-speed': '3.5',
        'be-music.built-in-skin': 'plain',
        'be-music.skin-effects': 'off',
        'be-music.render-resolution': '1',
        'be-music.play-layout': 'touch',
        'be-music.recording-format': 'webm/vp9',
      }),
    );
    expect(state).toMatchObject({
      masterVolume: 70,
      muted: false,
      keyVolume: 60,
      bgmVolume: 50,
      playInSilentMode: false,
      tempoEnabled: true,
      tempoPercent: 10,
      tempoPitchMode: 'keep-pitch',
      hiSpeed: 3.5,
      builtInSkin: 'plain',
      skinEffects: 'off',
      renderResolution: 1,
      playLayout: 'touch',
      recordingFormat: 'webm/vp9',
    });
  });

  test('fits the render resolution to the display, and the skin effects to the device', () => {
    expect(create(memoryStorage({ 'be-music.render-resolution': '3' }), { devicePixelRatio: 2 }).renderResolution).toBe(
      2,
    );
    expect(create(memoryStorage(), { devicePixelRatio: 1 }).renderResolution).toBe(1);
    expect(create(memoryStorage(), { signals: phone }).skinEffects).toBe('reduced');
    expect(create(memoryStorage(), { signals: { ...desktop, prefersReducedMotion: true } }).skinEffects).toBe(
      'reduced',
    );
    expect(create(blockedStorage, { signals: phone }).skinEffects).toBe('reduced');
    expect(create(memoryStorage({ 'be-music.skin-effects': 'off' }), { signals: phone }).skinEffects).toBe('off');
  });

  test('fits a render resolution from the account to the display too', () => {
    const settings = { renderResolution: 3 };
    const document = JSON.stringify({ version: 0, updatedAt: 1, settings });
    expect(create(memoryStorage({ [OPTION_SETTINGS_STORAGE_KEY]: document })).renderResolution).toBe(2);
  });

  test('a saved Options dialog document replaces the visit defaults', () => {
    const state = create(
      memoryStorage({
        [OPTION_SETTINGS_STORAGE_KEY]: JSON.stringify({
          version: 0,
          updatedAt: 1,
          settings: { gauge: 'HARD', autoPlay: true, loudnessNormalization: true, judgeRuleset: 'beatoraja' },
        }),
      }),
    );
    expect(state).toMatchObject({
      gauge: 'HARD',
      autoPlay: true,
      loudnessNormalization: true,
      judgeRuleset: 'beatoraja',
    });
  });

  test('starts from the defaults when storage is blocked', () => {
    const state = create(blockedStorage);
    expect(state).toMatchObject({
      masterVolume: 100,
      hiSpeed: DEFAULT_HISPEED,
      builtInSkin: 'synesthesia',
      playLayout: 'auto',
    });
  });
});

describe('resolveCompressorMode', () => {
  const at = (query: string) => resolveCompressorMode(`https://be-music.app/${query}`);

  test('keeps the split compressor on without a flag, or with one it does not know', () => {
    expect(at('')).toEqual({ mode: 'split', enabled: true });
    expect(at('?compressor=loud')).toEqual({ mode: 'split', enabled: true });
  });

  test('split and legacy pick that architecture, on; off turns it off', () => {
    expect(at('?compressor=split')).toEqual({ mode: 'split', enabled: true });
    expect(at('?compressor=legacy')).toEqual({ mode: 'legacy', enabled: true });
    expect(at('?e2e=1&compressor=off')).toEqual({ mode: 'split', enabled: false });
    expect(at('?compressor=LEGACY')).toEqual({ mode: 'legacy', enabled: true });
  });
});
