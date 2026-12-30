import { readdirSync, readFileSync } from 'node:fs';
import { DEFAULT_HISPEED, HISPEED_MAX, HISPEED_MIN } from '@be-music/player-scene-model';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { defaultCompressorTunings } from './compressor-tuning.ts';
import {
  DEVICE_SETTINGS,
  FORMER_SHARED_KEYS,
  readDeviceSettings,
  readFormerSharedSettings,
  writeDeviceSettings,
} from './device-settings.ts';
import { readPageOptionSettings, writeOptionSettings, type OptionSettings } from './option-settings.ts';
import { setLibraryOwner } from './services/library-owner.ts';
import { createPlayerGUIState } from './services/settings.ts';

function memory(entries: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(entries));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    key: (index) => [...values.keys()][index] ?? null,
  };
}

/** The settings a page starts with on a browser that holds only `text` under `key`. */
const imported = (key: string, text: string): Partial<OptionSettings> =>
  readPageOptionSettings(memory({ [`be-music.${key}`]: text }));

/** The same, over the defaults of the player. */
const startedWith = (key: string, text: string) =>
  createPlayerGUIState({
    settings: imported(key, text),
    signals: {
      coarsePointer: false,
      anyCoarsePointer: false,
      prefersReducedMotion: false,
      screenWidth: 1920,
      screenHeight: 1080,
    },
    devicePixelRatio: 2,
    builtInSkinId: (stored) => stored ?? 'synesthesia',
    actions: { openFolder() {}, openFiles() {}, screenshot() {} },
  });

afterEach(() => setLibraryOwner(undefined));

/** The other keys the sources name: the document itself, records, lists, caches and what a page remembers. */
const NOT_OPTIONS = [
  'be-music.app',
  'be-music.bemuse-chunk-cache',
  'be-music.bemuse-proxied-origins',
  'be-music.bga-camera',
  'be-music.chart-best-records',
  'be-music.chart-level-edits',
  'be-music.dan-ranks',
  'be-music.favorites',
  'be-music.kept-registry-charts',
  'be-music.library-membership',
  'be-music.local-only',
  'be-music.lr2-skin-config',
  'be-music.option-settings',
  'be-music.overtaken-seen',
  'be-music.player-totals',
  'be-music.select-position',
  'be-music.settings-acknowledged',
  'be-music.settings-reset-pending',
  'be-music.silent-mode-hint-seen',
  'be-music.start-account-state',
  'be-music.table-chart-picks',
  'be-music.withdrawn-registry-charts',
];

describe('the shared keys', () => {
  test('stay the be-music.* keys returning players and the end-to-end suite rely on', () => {
    expect(DEVICE_SETTINGS.map(({ key }) => key)).toEqual([
      'be-music.volumes',
      'be-music.play-in-silent-mode',
      'be-music.renderer',
      'be-music.render-resolution',
      'be-music.skin-effects',
      'be-music.play-layout',
      'be-music.worker-count',
    ]);
    expect(FORMER_SHARED_KEYS.map(({ key }) => key)).toEqual([
      'be-music.play-tempo',
      'be-music.replay-view',
      'be-music.hi-speed',
      'be-music.built-in-skin',
      'be-music.recording-format',
      'be-music.compressor-tuning',
      'be-music.skin-settings',
    ]);
  });

  test('no other module names one, and a new key of the app is not an option', () => {
    const listed = new Set<string>([...DEVICE_SETTINGS, ...FORMER_SHARED_KEYS].map(({ key }) => key));
    const names = new Map<string, string[]>();
    for (const file of readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })) {
      // The local data viewer describes every key.
      if (!file.endsWith('.ts') || file.endsWith('.test.ts') || /(^|[\\/])local-data\.ts$/.test(file)) continue;
      const source = readFileSync(`${import.meta.dirname}/${file}`, 'utf8');
      for (const [, key] of source.matchAll(/['"`](be-music\.[a-z0-9-]+)['"`]/g)) {
        names.set(key!, [...(names.get(key!) ?? []), file]);
      }
    }
    for (const key of listed) expect(names.get(key), key).toEqual(['device-settings.ts']);
    // None of these is an option of the Options dialog. Store one of those in the document (`OptionSettings`), and only
    // for the reasons `DEVICE_SETTINGS` gives, a copy of it there.
    const others = [...names.keys()].filter((key) => !listed.has(key));
    expect(others.sort()).toEqual(NOT_OPTIONS);
  });
});

describe('device settings', () => {
  test('read back what a save wrote, and leave a key whose options the save has none of', () => {
    const settings: Partial<OptionSettings> = {
      masterVolume: 70,
      muted: true,
      keyVolume: 60,
      bgmVolume: 50,
      playInSilentMode: false,
      renderer: 'webgpu',
      renderResolution: 1,
      skinEffects: 'off',
      playLayout: 'touch',
      workerCount: 3,
    };
    const storage = memory();
    writeDeviceSettings(settings, storage);
    expect(readDeviceSettings(storage)).toEqual(settings);
    writeDeviceSettings({ workerCount: 4 }, storage);
    expect(readDeviceSettings(storage)).toEqual({ ...settings, workerCount: 4 });
    expect(readDeviceSettings(memory())).toEqual({});
    expect(readDeviceSettings(undefined)).toEqual({});
  });

  test('a save writes only them, not the keys earlier versions had', () => {
    const storage = memory();
    writeOptionSettings({ version: 0, updatedAt: 1, settings: { hiSpeed: 3, builtInSkin: 'plain' } }, storage);
    for (const { key } of FORMER_SHARED_KEYS) expect(storage.getItem(key), key).toBeNull();
  });
});

describe('the first settings of a browser that has only the shared keys', () => {
  const former = {
    'be-music.hi-speed': '3.5',
    'be-music.volumes': JSON.stringify({ masterVolume: 70, keyVolume: 60, bgmVolume: 50 }),
    'be-music.skin-settings': JSON.stringify({ version: 0, skins: { test: { glow: false } } }),
  };
  const settings = {
    hiSpeed: 3.5,
    masterVolume: 70,
    keyVolume: 60,
    bgmVolume: 50,
    skinSettings: { test: { glow: false } },
  };

  test('come from them for the first owner, and for no other', () => {
    const storage = memory(former);
    setLibraryOwner('account-a');
    expect(readPageOptionSettings(storage)).toEqual(settings);
    writeOptionSettings({ version: 0, updatedAt: 1, settings: { ...settings, hiSpeed: 4 } }, storage);
    expect(readPageOptionSettings(storage).hiSpeed).toBe(4);
    setLibraryOwner('account-b');
    expect(readPageOptionSettings(storage)).toEqual({});
    // An older version still finds its keys.
    expect(storage.getItem('be-music.hi-speed')).toBe('3.5');
  });

  test('a saved document wins over them', () => {
    const storage = memory(former);
    storage.setItem(
      'be-music.option-settings',
      JSON.stringify({ version: 0, updatedAt: 1, settings: { hiSpeed: 2, gauge: 'HARD' } }),
    );
    expect(readPageOptionSettings(storage)).toEqual({ ...settings, hiSpeed: 2, gauge: 'HARD' });
  });

  test('hold every option of the keys', () => {
    expect(readFormerSharedSettings(memory({ ...former, 'be-music.renderer': 'webgpu' }))).toMatchObject({
      hiSpeed: 3.5,
      masterVolume: 70,
      renderer: 'webgpu',
    });
  });
});

describe('the text of a shared key', () => {
  test('hi-speed snaps and clamps to the in-game range, and falls back to the default', () => {
    expect(imported('hi-speed', '2.5').hiSpeed).toBe(2.5);
    expect(imported('hi-speed', '1.3000000000000003').hiSpeed).toBe(1.3);
    expect(imported('hi-speed', '0').hiSpeed).toBe(HISPEED_MIN);
    expect(imported('hi-speed', '99').hiSpeed).toBe(HISPEED_MAX);
    for (const text of ['', 'fast']) expect(startedWith('hi-speed', text).hiSpeed, text).toBe(DEFAULT_HISPEED);
  });

  test('the worker count is a whole number of at least one, or nothing, which keeps the CPU default', () => {
    expect(imported('worker-count', '3').workerCount).toBe(3);
    for (const text of ['', '0', 'garbage', '1.5']) expect(imported('worker-count', text)).toEqual({});
  });

  test('volumes are each clamped to 0..100, a missing or non-numeric one at 100', () => {
    const full = { masterVolume: 100, muted: false, keyVolume: 100, bgmVolume: 100 };
    expect(startedWith('volumes', '{not json')).toMatchObject(full);
    expect(startedWith('volumes', JSON.stringify({ masterVolume: 80, keyVolume: 55, bgmVolume: 30 }))).toMatchObject({
      masterVolume: 80,
      muted: false,
      keyVolume: 55,
      bgmVolume: 30,
    });
    expect(startedWith('volumes', JSON.stringify({ masterVolume: 140, keyVolume: -5, bgmVolume: 'x' }))).toMatchObject({
      masterVolume: 100,
      muted: false,
      keyVolume: 0,
      bgmVolume: 100,
    });
  });

  test('silent mode turns off only for a stored off', () => {
    expect(startedWith('play-in-silent-mode', 'off').playInSilentMode).toBe(false);
    for (const text of ['on', 'true', '']) {
      expect(startedWith('play-in-silent-mode', text).playInSilentMode, text).toBe(true);
    }
  });

  test('a render resolution is a number above zero', () => {
    expect(imported('render-resolution', '2').renderResolution).toBe(2);
    for (const text of ['', 'abc', '0', '-1']) expect(imported('render-resolution', text), text).toEqual({});
  });

  test('the renderer, the play layout, the skin effects and the recording format are known values, or the default', () => {
    expect(startedWith('renderer', 'webgpu').renderer).toBe('webgpu');
    expect(startedWith('renderer', 'canvas').renderer).toBe('webgl');
    expect(startedWith('play-layout', 'touch').playLayout).toBe('touch');
    expect(startedWith('play-layout', 'standard').playLayout).toBe('standard');
    expect(startedWith('play-layout', 'sideways').playLayout).toBe('auto');
    expect(startedWith('skin-effects', 'off').skinEffects).toBe('off');
    expect(startedWith('skin-effects', 'loud').skinEffects).toBe('full');
    expect(startedWith('recording-format', 'webm/vp9').recordingFormat).toBe('webm/vp9');
    expect(startedWith('recording-format', 'gif/none').recordingFormat).toBe('mp4/avc');
  });

  test('tempo, replay view, compressor tuning and skins are read field by field', () => {
    expect(
      startedWith('play-tempo', JSON.stringify({ tempoEnabled: true, tempoPercent: -120, tempoPitchMode: 'other' })),
    ).toMatchObject({ tempoEnabled: true, tempoPercent: -50, tempoPitchMode: 'pitch', tempoStretchAlgorithm: 'wsola' });
    expect(startedWith('replay-view', JSON.stringify({ tempo: false, hiSpeed: 'no' })).replayView).toEqual({
      tempo: false,
      hiSpeed: true,
      covers: true,
      lift: true,
    });
    const tuning = defaultCompressorTunings();
    tuning.key.thresholdDb = -20;
    expect(imported('compressor-tuning', JSON.stringify({ key: { thresholdDb: -20 } })).compressorTuning).toEqual(
      tuning,
    );
    expect(imported('skin-settings', JSON.stringify({ version: 1, skins: { a: { x: 1 } } }))).toEqual({});
    for (const key of ['play-tempo', 'compressor-tuning', 'skin-settings']) {
      expect(startedWith(key, '{').tempoPercent, key).toBe(0);
    }
  });
});
