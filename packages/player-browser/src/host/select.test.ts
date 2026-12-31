// Pixi's event mixin (`eventMode`, `isInteractive`) is installed by its events entry; nothing else loads it in Node.
import 'pixi.js/events';
import type { BeatorajaSkin } from '@be-music/skin-beatoraja';
import type { LR2Skin } from '@be-music/skin-lr2';
import type { Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { SILENT_AUDIO } from '../runtime/audio-analysis.ts';
import type { AudioService } from '../runtime/audio-service.ts';
import { makeChart, makeCollection } from '../session/select/test-support.ts';
import type { SessionKeyTarget } from '../session/session-scene.ts';
import { synesthesiaSkin } from '../skins/synesthesia/index.ts';
import { BuiltInSelectView } from '../view/built-in/select-view.ts';
import type { BeatorajaTextureCache } from '../skin/beatoraja/textures.ts';
import type { BeatorajaKit, BuiltInKit } from './family-kit.ts';
import { createSelectScene } from './select.ts';

/** A key target the test presses keys on. */
function createKeys() {
  const listeners = new Set<(event: KeyboardEvent) => void>();
  const target: SessionKeyTarget = {
    addEventListener: (type, listener) => {
      if (type === 'keydown') listeners.add(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === 'keydown') listeners.delete(listener);
    },
  };
  const press = (key: string, code = key): void => {
    const event = { key, code, repeat: false, timeStamp: 0, target: null, preventDefault: vi.fn() };
    for (const listener of Array.from(listeners)) listener(event as unknown as KeyboardEvent);
  };
  return { target, press };
}

function createFakeAudio() {
  const audio = {
    playBGM: vi.fn(async () => true),
    stopBGM: vi.fn(),
    playCue: vi.fn(async () => true),
    playJingle: vi.fn(async () => true),
    stopOwned: vi.fn(),
    resume: vi.fn(),
    preview: { focus: vi.fn(), playWindow: vi.fn(), prepareWindows: vi.fn(), stop: vi.fn(), playing: false },
    analyzer: { sample: () => SILENT_AUDIO },
  };
  return { audio, service: audio as unknown as AudioService };
}

const KIT: BuiltInKit = { family: 'built-in', skin: synesthesiaSkin, effects: 'off' };

describe('createSelectScene', () => {
  it('is the built-in family’s select screen, taking no keys off the stage', () => {
    const keys = createKeys();
    const { service, audio } = createFakeAudio();
    const start = vi.fn();
    const scene = createSelectScene(KIT, {
      library: makeCollection([makeChart('a', 'pack'), makeChart('b', 'pack')]),
      sounds: { decideBGM: { bytes: new Uint8Array([1]) } },
      audio: service,
      on: { start },
      keyTarget: keys.target,
      now: () => 0,
    });
    expect(scene.identity).toEqual({ kind: 'select', family: 'built-in' });
    keys.press('Enter');
    expect(start).not.toHaveBeenCalled();
    expect(audio.playBGM).not.toHaveBeenCalled();
    scene.dispose();
  });

  it('keeps its place and play options for the host, and ignores a kit of another family', () => {
    const { service } = createFakeAudio();
    const scene = createSelectScene(KIT, {
      library: makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]),
      browse: { folderPath: ['Library', 'All tracks'], cursors: [0, 0, 1] },
      playOptions: { sort: 'TITLE' },
      sounds: {},
      audio: service,
      on: { start: () => undefined },
      now: () => 0,
    });
    // The built-in screen lists the library by category.
    expect(scene.snapshot()).toMatchObject({ folderPath: ['Library', 'All tracks'], focusKey: 'chart:b' });
    expect(scene.getPlayOptions().sort).toBe('TITLE');
    scene.setPlayOptions({ sort: 'LEVEL' });
    expect(scene.getPlayOptions().sort).toBe('LEVEL');
    scene.restore({ folderPath: ['Library', 'All tracks'], cursors: [0, 0, 0] });
    expect(scene.focused()).toMatchObject({ chart: { id: 'a' } });
    expect(scene.searchFieldRect()).toBeUndefined();
    scene.updateKit({ family: 'lr2' } as unknown as BuiltInKit);
    scene.dispose();
  });
});

describe('createSelectScene with an LR2 kit', () => {
  it('is the LR2 family’s select screen, with no launch outro, and keeps its family', () => {
    const { service } = createFakeAudio();
    const start = vi.fn();
    const scene = createSelectScene(
      { family: 'lr2', skin: {} as LR2Skin },
      {
        library: makeCollection([makeChart('a', 'pack')]),
        sounds: {},
        audio: service,
        on: { start },
        now: () => 0,
      },
    );
    expect(scene.identity).toEqual({ kind: 'select', family: 'lr2' });
    expect(() => scene.updateKit(KIT)).not.toThrow();
    expect(scene.identity).toEqual({ kind: 'select', family: 'lr2' });
    scene.dispose();
  });
});

describe('createSelectScene with a beatoraja kit', () => {
  /** A beatoraja select skin with nothing to draw. */
  function beatorajaKit(): BeatorajaKit {
    const skin: BeatorajaSkin = { type: 5, w: 1280, h: 720, image: [], destination: [] };
    const empty = new Map<number | string, Texture>();
    const textures: BeatorajaTextureCache = {
      get: (id) => empty.get(id),
      values: () => empty.values(),
      pathOf: () => undefined,
    };
    return { family: 'beatoraja', kit: { skin, textures, files: new Map() } };
  }

  function createAudioWithSkinSounds() {
    const { audio } = createFakeAudio();
    const skinSounds = { play: vi.fn(() => true), loop: vi.fn(() => true), stop: vi.fn(() => true) };
    const withSkinSounds = { ...audio, skinSounds: { ...skinSounds, owned: vi.fn(() => skinSounds) } };
    return { audio: withSkinSounds, service: withSkinSounds as unknown as AudioService };
  }

  it('is the beatoraja family’s select screen, its skin sounds the session’s, and keeps its family', () => {
    const { audio, service } = createAudioWithSkinSounds();
    const scene = createSelectScene(beatorajaKit(), {
      library: makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]),
      sounds: {},
      audio: service,
      on: { start: () => undefined },
      now: () => 0,
    });
    expect(scene.identity).toEqual({ kind: 'select', family: 'beatoraja' });
    expect(audio.skinSounds.owned).toHaveBeenCalledTimes(1);
    // The beatoraja screen keeps its sort and filters in the browse position: the play options leave the list alone.
    scene.setPlayOptions({ sort: 'TITLE' });
    expect(scene.snapshot().list?.sort).toBe('OFF');
    // A library of one chart folder stays at the root, as beatoraja's does.
    expect(scene.snapshot().folderPath).toEqual([]);
    expect(scene.searchFieldRect()).toBeUndefined();
    expect(() => scene.updateKit(KIT)).not.toThrow();
    expect(() => scene.updateKit(beatorajaKit())).not.toThrow();
    expect(scene.identity).toEqual({ kind: 'select', family: 'beatoraja' });
    scene.dispose();
  });
});

describe('BuiltInSelectView', () => {
  it('plays the skin’s launch outro unless its effects are off', () => {
    const outro = { ...synesthesiaSkin, select: { ...synesthesiaSkin.select, outroMs: 600 } };
    expect(new BuiltInSelectView({ family: 'built-in', skin: outro }).launchOutroMs).toBe(600);
    expect(new BuiltInSelectView({ family: 'built-in', skin: outro, effects: 'off' }).launchOutroMs).toBe(0);
  });
});
