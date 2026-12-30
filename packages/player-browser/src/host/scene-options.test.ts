// Pixi's event mixin (`eventMode`, `isInteractive`) is installed by its events entry; nothing else loads it in Node.
import 'pixi.js/events';
import type { PlayResult } from '@be-music/player-scene-model';
import { describe, expect, it, vi } from 'vite-plus/test';
import { SILENT_AUDIO } from '../runtime/audio-analysis.ts';
import type { AudioService } from '../runtime/audio-service.ts';
import type { GamepadMenuInput } from '../runtime/gamepad-menu.ts';
import { makeChart, makeCollection } from '../session/select/test-support.ts';
import type { SessionSceneOptions } from '../session/session-scene.ts';
import { synesthesiaSkin } from '../skins/synesthesia/index.ts';
import { createDecideScene } from './decide.ts';
import type { BuiltInKit } from './family-kit.ts';
import { createPlayScene } from './play.ts';
import { createResultScene } from './result.ts';
import { createSelectScene } from './select.ts';

const KIT: BuiltInKit = { family: 'built-in', skin: synesthesiaSkin, effects: 'off' };

const AUDIO = {
  playJingle: vi.fn(async () => true),
  stopOwned: vi.fn(),
  preview: { stop: vi.fn() },
  analyzer: { sample: () => SILENT_AUDIO },
} as unknown as AudioService;

const CHART = makeChart('a', 'pack');

const RESULT: PlayResult = {
  score: { total: 1, perfect: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 2, score: 2 },
  maxCombo: 1,
  missCount: 0,
  gauge: 100,
  finalGauge: { current: 100, max: 100, border: 80 },
  lamp: 'MAX',
  cleared: true,
  assisted: false,
  savesScore: true,
  battleMode: 'OFF',
  playSeconds: 1,
  chart: CHART,
  gaugeHistory: [],
  scoreHistory: [],
};

const SCENES = {
  select: (options: SessionSceneOptions) =>
    createSelectScene(KIT, {
      ...options,
      library: makeCollection([CHART]),
      sounds: {},
      audio: AUDIO,
      on: { start: vi.fn() },
    }),
  decide: (options: SessionSceneOptions) =>
    createDecideScene(KIT, {
      ...options,
      chart: CHART,
      sounds: {},
      audio: AUDIO,
      on: { continue: vi.fn(), cancel: vi.fn() },
    }),
  play: (options: SessionSceneOptions) =>
    createPlayScene(KIT, {
      ...options,
      chart: CHART,
      settings: {},
      audio: AUDIO,
      on: { finish: vi.fn(), exit: vi.fn(), restart: vi.fn() },
    }),
  result: (options: SessionSceneOptions) =>
    createResultScene(KIT, { ...options, result: RESULT, sounds: {}, audio: AUDIO, on: { continue: vi.fn() } }),
};

describe.each(Object.entries(SCENES))('the %s scene', (_kind, create) => {
  it('takes every option a scene has from its host', () => {
    const gamepad: GamepadMenuInput = { start: vi.fn(), stop: vi.fn() };
    // Named in full, so an option added to the scenes is tried here too.
    const options: Required<SessionSceneOptions> = {
      keyTarget: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      now: () => 5,
      controls: {},
      gamepad,
      shouldSkipGamepad: () => true,
    };
    const scene = create(options);
    expect(scene).toMatchObject({
      keyTarget: options.keyTarget,
      now: options.now,
      gamepad,
      shouldSkipGamepad: options.shouldSkipGamepad,
    });
    scene.dispose();
  });

  it('reads no pads when the host says so', () => {
    const scene = create({
      keyTarget: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      gamepad: false,
    });
    expect((scene as unknown as { gamepad: unknown }).gamepad).toBeUndefined();
    scene.dispose();
  });
});
