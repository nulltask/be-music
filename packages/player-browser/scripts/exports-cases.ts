import * as playerBrowserAPI from '@be-music/player-browser';
import {
  evaluateBeatorajaLuaSkin,
  type BeatorajaDestinationGroup,
  type BeatorajaLuaFunctionValue,
  type BeatorajaPlaySkinMap,
  type BeatorajaSkin,
  type BeatorajaSkinEntry,
  type BeatorajaSkinFileEntry,
  type BeatorajaSkinHeader,
  type BeatorajaSourceBundle,
} from '@be-music/skin-beatoraja';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import type { LR2Skin } from '@be-music/skin-lr2';
import { parseBeatorajaCourseData, parseBeatorajaRandomCourseData } from '@be-music/player-engine/course';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type PlayResult } from '@be-music/player-scene-model';
import { Container } from 'pixi.js';
import type { BenchFixtures, DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

/** Minimal stand-in for an `AudioContext` (Node has none) — enough for `masterOutput` to create and wire its gain. */
const BENCH_AUDIO_CONTEXT = {
  state: 'running',
  destination: {},
  createGain: () => ({ gain: { value: 1 }, connect: () => undefined }),
  addEventListener: () => undefined,
} as unknown as BaseAudioContext;

let benchLuaTimer: BeatorajaLuaFunctionValue | undefined;

/** The Lua timer every run reads, made at the first one so the other cases load no Lua skin. */
function resolveBenchLuaTimer(): BeatorajaLuaFunctionValue {
  if (benchLuaTimer === undefined) {
    const entry = new TextEncoder().encode('return { timer = function() return 500000 end }');
    const result = evaluateBeatorajaLuaSkin({ entry, modules: [], skinConfig: {} });
    if (!result.ok) throw new Error(result.error.message);
    benchLuaTimer = (result.value as { timer: BeatorajaLuaFunctionValue }).timer;
  }
  return benchLuaTimer;
}

/** One stand-in system context shared by every run, so `masterOutput` keeps one gain for it. */
const BENCH_SYSTEM_AUDIO_CONTEXT = createFakeSystemAudioContext();
const BENCH_AUDIO_OWNER = {};

/** A context whose speakers play context time 1.98 at 1000 ms, while `currentTime` reads 2.02. */
const BENCH_OUTPUT_LATENCY_SOURCE: playerBrowserAPI.OutputLatencySource = {
  currentTime: 2.02,
  getOutputTimestamp: () => ({ contextTime: 1.98, performanceTime: 1000 }),
};
/** Stand-in for `navigator` with an audio session (Node has none), so the session helpers take their applying path. */
const BENCH_AUDIO_SESSION_HOST: playerBrowserAPI.SystemAudioSessionHost = { audioSession: { type: 'auto' } };

/** A host whose ticker only records callbacks, and a session and view that do nothing, for `SessionScene`. */
const BENCH_SCENE_HOST = {
  app: { ticker: { add: () => undefined, remove: () => undefined } },
} as unknown as playerBrowserAPI.PixiSceneHost;
/** A host a family view can draw on: the ticker, a canvas for its pointer listeners, the screen and the renderer. */
const BENCH_VIEW_HOST = {
  app: {
    ticker: { add: () => undefined, remove: () => undefined },
    canvas: { addEventListener: () => undefined, removeEventListener: () => undefined },
    screen: { width: 1280, height: 720 },
    renderer: { resolution: 1 },
  },
  setStageOrientation: () => undefined,
} as unknown as playerBrowserAPI.PixiSceneHost;
/** An LR2 decide skin with nothing to draw, for the LR2 decide scene. */
const BENCH_LR2_DECIDE_SKIN = {
  width: 640,
  height: 480,
  timing: { startInput: 300 },
  images: [],
  buttons: [],
  numbers: [],
  texts: [],
  bargraphs: [],
  sliders: [],
  lr2FontPaths: [],
  systemFonts: [],
  files: new Map(),
} as unknown as LR2Skin;
/** An LR2 result skin with nothing to draw, for the LR2 result scene. */
const BENCH_LR2_RESULT_SKIN = {
  width: 640,
  height: 480,
  timing: { startInput: 300 },
  images: [],
  buttons: [],
  numbers: [],
  texts: [],
  bargraphs: [],
  sliders: [],
  gaugeCharts: [],
  scoreCharts: [],
  lr2FontPaths: [],
  systemFonts: [],
  files: new Map(),
} as unknown as LR2Skin;
/** No keys reach a benchmarked scene. */
const BENCH_KEY_TARGET: playerBrowserAPI.SessionKeyTarget = {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
};
const BENCH_SCENE_SESSION: playerBrowserAPI.SceneSession<number, never> = {
  kind: 'select',
  enter: () => undefined,
  exit: () => undefined,
  dispose: () => undefined,
  handleKey: () => false,
  dispatch: () => undefined,
  frame: (nowMs) => nowMs,
};
const BENCH_FAMILY_VIEW: playerBrowserAPI.FamilyView<number, never> = {
  family: 'built-in',
  root: new Container(),
  attach: () => undefined,
  draw: () => undefined,
  detach: () => undefined,
  dispose: () => undefined,
};

const BENCH_BYTES = new Uint8Array([35, 84, 73, 84, 76, 69, 32, 66, 101, 110, 99, 104, 10]);
const BENCH_HASHED_CHART = createEmptyJSON('bms');
const BENCH_BMS_FILE = makeBenchFile('Songs/Bench/main.bms', '#TITLE Bench\n#BPM 130\n#00111:0100\n');
const BENCH_APPEND_BMS_FILE = makeBenchFile('Songs/BenchExtra/main.bms', '#TITLE Bench Extra\n#BPM 130\n#00111:0100\n');
const BENCH_WAV_FILE = makeBenchFile('Songs/Bench/kick.wav', 'RIFF');
const BENCH_DROPPED_ENTRY = {
  name: 'kick.wav',
  file: (resolve: (file: File) => void) => resolve(BENCH_WAV_FILE),
};
const BENCH_SOURCE = makeBenchSource();
const BENCH_SONG = makeBenchSong();
const BENCH_PLAY_RESULT: PlayResult = {
  score: { total: 1, perfect: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 2, score: 2 },
  maxCombo: 1,
  gauge: 100,
  missCount: 0,
  finalGauge: { current: 100, max: 100 },
  lamp: 'MAX',
  assisted: false,
  savesScore: true,
  battleMode: 'OFF',
  cleared: true,
  playSeconds: 1,
  chart: BENCH_SONG,
  gaugeHistory: [],
  scoreHistory: [],
};
const BENCH_COLLECTION = {
  sources: [BENCH_SOURCE],
  charts: [BENCH_SONG],
  errors: [],
} satisfies playerBrowserAPI.BrowserChartCollection;
const BENCH_SONG_MD5 = '0123456789abcdef0123456789abcdef';
const BENCH_COURSE_DEFINITION = parseBeatorajaCourseData({
  name: 'Bench Dan',
  hash: [{ md5: BENCH_SONG_MD5 }],
  constraint: ['MIRROR', 'GAUGE_LR2', 'NO_SPEED', 'HCN'],
})!;
const BENCH_COURSE_GROUPS = [{ label: 'Bench', courses: [BENCH_COURSE_DEFINITION] }];
const BENCH_HASHED_SONGS = [{ chart: BENCH_SONG, md5: BENCH_SONG_MD5 }];
const BENCH_COURSE_LOOKUP = playerBrowserAPI.createChartHashLookup(BENCH_HASHED_SONGS);
/** An `.n2x` list naming the bench chart and a chart the drop does not hold. */
const BENCH_N2X_GROUPS = playerBrowserAPI.readCourseFile(
  'list.n2x',
  new TextEncoder().encode(
    `<bmslist><bms><file>${BENCH_SONG.chartPath}</file></bms><bms><file>missing.n2s</file></bms></bmslist>`,
  ),
);
const BENCH_RANDOM_COURSE = parseBeatorajaRandomCourseData({
  name: 'Bench Random',
  stage: [{ sql: 'level >= 0' }],
  constraint: ['GAUGE_LR2'],
})!;
const BENCH_RANDOM_ENTRY = playerBrowserAPI.createRandomCourseEntry('Bench#r0', BENCH_RANDOM_COURSE);
const BENCH_LR2CRS_BYTES = new TextEncoder().encode(
  `<?xml version="1.0"?><courselist><course><title>Bench</title><line>7</line><type>2</type><hash>${'0'.repeat(32)}${BENCH_SONG_MD5}</hash></course></courselist>`,
);
const BENCH_BEATORAJA_FILES = new Map<string, BeatorajaSkinFileEntry>([
  ['sound/cursor.wav', BENCH_BYTES],
  ['sound/decide.wav', BENCH_BYTES],
  ['sound/cancel.wav', BENCH_BYTES],
  ['BGM/select.ogg', BENCH_BYTES],
]);
const BENCH_BEATORAJA_SKIN_ENTRY = {
  entryPath: 'skin/bench/play7.json',
  header: { type: 0, name: 'Bench', w: 1280, h: 720 },
} satisfies BeatorajaSkinEntry;
const BENCH_BEATORAJA_PLAY_SKINS = {
  '7': BENCH_BEATORAJA_SKIN_ENTRY,
} satisfies BeatorajaPlaySkinMap;
const BENCH_BEATORAJA_THEME_BUNDLE = {
  files: BENCH_BEATORAJA_FILES,
  theme: { playSkins: BENCH_BEATORAJA_PLAY_SKINS, entries: [BENCH_BEATORAJA_SKIN_ENTRY] },
  warnings: [],
};
/** A theme with one JSON select skin and no sources or fonts, so loading it as a scene kit decodes nothing. */
const BENCH_BEATORAJA_KIT_ENTRY_PATH = 'skin/bench/select.json';
const BENCH_BEATORAJA_KIT_HEADER = {
  type: 5,
  name: 'Bench Select',
  w: 1280,
  h: 720,
  property: [
    {
      name: 'Bench Option',
      def: 'On',
      item: [
        { name: 'Off', op: 900 },
        { name: 'On', op: 901 },
      ],
    },
  ],
} satisfies BeatorajaSkinHeader;
const BENCH_BEATORAJA_KIT_FILES = new Map<string, BeatorajaSkinFileEntry>([
  [BENCH_BEATORAJA_KIT_ENTRY_PATH, new TextEncoder().encode(JSON.stringify(BENCH_BEATORAJA_KIT_HEADER))],
]);
const BENCH_BEATORAJA_SOURCE_BUNDLE = {
  assets: [],
  byId: new Map(),
  unresolved: [],
} satisfies BeatorajaSourceBundle;
const BENCH_BEATORAJA_DESTINATION = {
  id: 'bench',
  timer: 0,
  loop: 0,
  offset: 0,
  op: [],
  blend: 2,
  filter: 0,
  center: 0,
  offsets: [],
  ifCodes: [],
  dst: [{ time: 0, x: 10, y: 20, w: 100, h: 50, r: 255, g: 255, b: 255, a: 255, angle: 0, acc: 0 }],
  acc: 0,
  stretch: 0,
  mouseRect: undefined,
  relative: false,
  declarationOrder: 0,
} satisfies BeatorajaDestinationGroup;

export function registerPlayerBrowserExportsCases(define: DefineBenchmarkCase): void {
  define('player-browser.defaultBrowserWorkerCount', {
    run: () => {
      playerBrowserAPI.defaultBrowserWorkerCount(8);
    },
  });
  define('player-browser.normalizeBrowserWorkerCount', {
    run: () => {
      playerBrowserAPI.normalizeBrowserWorkerCount(3, 8);
    },
  });
  define('player-browser.getBrowserWorkerCount', {
    run: () => {
      playerBrowserAPI.getBrowserWorkerCount();
    },
  });
  define('player-browser.setBrowserWorkerCount', {
    run: () => {
      playerBrowserAPI.setBrowserWorkerCount(2);
    },
  });
  define('player-browser.runBrowserTask', {
    run: async () => {
      await playerBrowserAPI.runBrowserTask('benchmark', 0, () => 0);
    },
  });
  define('player-browser.executeBrowserTask', {
    run: () => {
      playerBrowserAPI.executeBrowserTask('parse-chart', {
        path: 'a.bms',
        bytes: new TextEncoder().encode('#TITLE Bench\n#00111:01'),
      });
    },
  });
  define('player-browser.configureBrowserWorkers', {
    interactive: true,
    run: () => {
      playerBrowserAPI.configureBrowserWorkers(() => {
        throw new Error('No browser worker');
      });
    },
  });
  define('player-browser.configureBGAVideoWorkers', {
    interactive: true,
    run: () => {
      playerBrowserAPI.configureBGAVideoWorkers(undefined);
    },
  });
  define('player-browser.configureLoudnessMeasurementStore', {
    interactive: true,
    run: () => {
      playerBrowserAPI.configureLoudnessMeasurementStore(undefined);
    },
  });
  define('player-browser.runBGAVideoDecodeWorker', {
    interactive: true,
    run: () => {
      playerBrowserAPI.runBGAVideoDecodeWorker({ onmessage: null, postMessage: () => undefined });
    },
  });
  define('player-browser.runBGAVideoEncodeWorker', {
    interactive: true,
    run: () => {
      playerBrowserAPI.runBGAVideoEncodeWorker({ onmessage: null, postMessage: () => undefined });
    },
  });
  define('player-browser.disposeBrowserWorkers', {
    interactive: true,
    run: () => {
      playerBrowserAPI.disposeBrowserWorkers();
    },
  });

  define('player-browser.applyBeatorajaStretchRect', {
    run: () => {
      playerBrowserAPI.applyBeatorajaStretchRect(
        { x: 0, y: 0, width: 320, height: 180 },
        { width: 128, height: 256 },
        2,
      );
    },
  });
  define('player-browser.asLoadedBytes', {
    run: () => {
      playerBrowserAPI.asLoadedBytes(BENCH_BYTES);
    },
  });
  define('player-browser.buildAudioBus', {
    run: () => {
      const bus = playerBrowserAPI.buildAudioBus(createFakeAudioContext(), 'split');
      bus.setStageEnabled('master', false);
      bus.setMode('legacy');
      void bus.dispose();
    },
  });
  define('player-browser.blendCodeToPixi', {
    run: () => {
      playerBrowserAPI.blendCodeToPixi(3);
      playerBrowserAPI.blendCodeToPixi(9);
    },
  });
  define('player-browser.BrowserChartCollectionStore', {
    run: async () => {
      const store = new playerBrowserAPI.BrowserChartCollectionStore();
      await store.loadFromFiles([BENCH_BMS_FILE]);
      await store.appendFromFiles([BENCH_APPEND_BMS_FILE]);
    },
  });
  define('player-browser.ChartPreviewEngine', {
    run: () => {
      const node = createFakeAudioNode();
      const engine = new playerBrowserAPI.ChartPreviewEngine(createFakeAudioContext(), node, { focusDelayMs: 1 });
      engine.stop();
      engine.dispose();
    },
  });
  define('player-browser.checkBrowserCompat', {
    run: () => {
      playerBrowserAPI.checkBrowserCompat();
    },
  });
  const largeChartSource = ({ largeBMSBuffer }: BenchFixtures) => ({
    ...BENCH_SOURCE,
    files: new Map([['Songs/Bench/main.bms', largeBMSBuffer]]),
  });
  define('player-browser.computeChartFileSHA256', {
    revision: 2,
    run: async (fixtures) => {
      await playerBrowserAPI.computeChartFileSHA256(largeChartSource(fixtures), 'Songs/Bench/main.bms');
    },
  });
  define('player-browser.computeChartFileHashes', {
    revision: 2,
    run: async (fixtures) => {
      await playerBrowserAPI.computeChartFileHashes(largeChartSource(fixtures), 'Songs/Bench/main.bms');
    },
  });
  define('player-browser.md5HexOfBytes', {
    revision: 2,
    run: (fixtures) => {
      playerBrowserAPI.md5HexOfBytes(fixtures.largeBMSBuffer);
    },
  });
  define('player-browser.computeSHA256Hex', {
    revision: 2,
    run: async (fixtures) => {
      await playerBrowserAPI.computeSHA256Hex(fixtures.largeBMSBuffer);
    },
  });
  define('player-browser.parsedChartPathKind', {
    run: () => {
      playerBrowserAPI.parsedChartPathKind('Songs/Bench/main.bmson');
      playerBrowserAPI.parsedChartPathKind('Songs/Bench/main.pms');
      playerBrowserAPI.parsedChartPathKind('music/bench/01_bench_n.n2s');
    },
  });
  define('player-browser.parsedChartCacheKey', {
    run: () => {
      playerBrowserAPI.parsedChartCacheKey('0'.repeat(64), 'Songs/Bench/main.bms');
    },
  });
  define('player-browser.parseChartThroughCache', {
    revision: 2,
    run: async (fixtures) => {
      const file = { path: 'Songs/Bench/main.bms', bytes: fixtures.largeBMSBuffer };
      const entries = new Map<string, Awaited<ReturnType<typeof playerBrowserAPI.parseChartThroughCache>>>();
      const cache = {
        get: async (key: string) => entries.get(key),
        set: async (key: string, value: Awaited<ReturnType<typeof playerBrowserAPI.parseChartThroughCache>>) => {
          entries.set(key, value);
        },
      };
      await playerBrowserAPI.parseChartThroughCache(file, cache);
      await playerBrowserAPI.parseChartThroughCache(file, cache);
    },
  });
  define('player-browser.chartFileHashesOfCacheKey', {
    run: () => {
      playerBrowserAPI.chartFileHashesOfCacheKey(`${'0'.repeat(64)}:bms`, '0'.repeat(32));
    },
  });
  define('player-browser.seedChartFileHashes', {
    run: () => {
      playerBrowserAPI.seedChartFileHashes(BENCH_HASHED_CHART, { sha256: '0'.repeat(64), md5: '0'.repeat(32) });
    },
  });
  define('player-browser.seededChartFileHashes', {
    run: () => {
      playerBrowserAPI.seededChartFileHashes(BENCH_HASHED_CHART);
    },
  });
  let benchParsedChart: ReturnType<typeof playerBrowserAPI.parseChartThroughCache> | undefined;
  define('player-browser.readParsedCharts', {
    revision: 2,
    run: async () => {
      // Parsed once: the case times reading the cache, not parsing the chart kept in it.
      benchParsedChart ??= playerBrowserAPI.parseChartThroughCache(
        { path: 'Songs/Bench/main.bms', bytes: BENCH_BYTES },
        undefined,
      );
      const entries = new Map([['kept', await benchParsedChart]]);
      const cache = {
        get: async (key: string) => entries.get(key),
        getMany: async (keys: readonly string[]) => keys.map((key) => entries.get(key)),
        set: async () => {},
      };
      await playerBrowserAPI.readParsedCharts(cache, ['kept', 'missing']);
    },
  });
  define('player-browser.createAudioService', {
    run: async () => {
      const service = playerBrowserAPI.createAudioService({ createContext: () => BENCH_SYSTEM_AUDIO_CONTEXT });
      service.setTheme({ sounds: { cursor: { bytes: BENCH_BYTES } } });
      await service.playCue('cursor', { owner: BENCH_AUDIO_OWNER });
      // The chart sample cache a quick retry reuses: claimed by a play, released once the select focus leaves its track.
      service.chartSamples.claim({ source: BENCH_AUDIO_OWNER, chartPath: 'a/a.bms', sampleRate: 48_000 }, []);
      service.chartSamples.keepTrackOf(BENCH_AUDIO_OWNER, 'b/b.bms');
      service.stopOwned(BENCH_AUDIO_OWNER);
      service.dispose();
    },
  });
  define('player-browser.createDecideScene', {
    run: async () => {
      const kits: playerBrowserAPI.DecideSceneKit[] = [
        // A Be-Music Skin without a decide screen: entering one that draws (Synesthesia's) makes Pixi text, which needs
        // a document the Node benchmark has not got.
        { family: 'built-in', skin: playerBrowserAPI.plainSkin },
        { family: 'lr2', skin: BENCH_LR2_DECIDE_SKIN },
        {
          family: 'beatoraja',
          kit: { skin: makeBenchBeatorajaSkin(), textures: makeEmptyBeatorajaTextureCache(), files: new Map() },
        },
      ];
      for (const kit of kits) {
        const scene = playerBrowserAPI.createDecideScene(kit, {
          chart: BENCH_SONG,
          sounds: { decideBGM: { bytes: BENCH_BYTES } },
          audio: playerBrowserAPI.createAudioService({ createContext: () => undefined }),
          on: { continue: () => undefined, cancel: () => undefined },
          keyTarget: BENCH_KEY_TARGET,
          now: () => 0,
        });
        await scene.enter(BENCH_VIEW_HOST);
        scene.exit();
        scene.dispose();
      }
    },
  });
  define('player-browser.createBeatorajaDecideLoadState', {
    run: () => {
      playerBrowserAPI
        .createBeatorajaDecideLoadState({
          chart: BENCH_SONG,
          playChart: BENCH_SONG.chart,
          playOptions: DEFAULT_PLAY_OPTIONS,
        })
        .number?.(96);
    },
  });
  define('player-browser.createBeatorajaResultLoadState', {
    run: () => {
      playerBrowserAPI.createBeatorajaResultLoadState({ result: BENCH_PLAY_RESULT, playerName: 'DJ' }).number?.(71);
    },
  });

  define('player-browser.createResultScene', {
    run: () => {
      const kits: playerBrowserAPI.ResultSceneKit[] = [
        { family: 'built-in', skin: playerBrowserAPI.synesthesiaSkin },
        { family: 'lr2', skin: BENCH_LR2_RESULT_SKIN },
        {
          family: 'beatoraja',
          kit: { skin: makeBenchBeatorajaSkin(), textures: makeEmptyBeatorajaTextureCache(), files: new Map() },
        },
      ];
      for (const kit of kits) {
        const scene = playerBrowserAPI.createResultScene(kit, {
          result: BENCH_PLAY_RESULT,
          sounds: { clear: { bytes: BENCH_BYTES } },
          audio: playerBrowserAPI.createAudioService({ createContext: () => undefined }),
          on: { continue: () => undefined, retry: () => undefined },
          keyTarget: BENCH_KEY_TARGET,
          now: () => 0,
        });
        scene.exit();
        scene.dispose();
      }
    },
  });
  define('player-browser.createPlayScene', {
    run: () => {
      const scene = playerBrowserAPI.createPlayScene(
        { family: 'built-in', skin: playerBrowserAPI.synesthesiaSkin },
        {
          chart: BENCH_SONG,
          settings: { autoPlay: true },
          audio: playerBrowserAPI.createAudioService({ createContext: () => undefined }),
          on: { finish: () => undefined, exit: () => undefined, restart: () => undefined },
          keyTarget: BENCH_KEY_TARGET,
          now: () => 0,
        },
      );
      scene.getHiSpeed();
      scene.dispose();
    },
  });
  define('player-browser.createSelectScene', {
    run: () => {
      const scene = playerBrowserAPI.createSelectScene(
        { family: 'built-in', skin: playerBrowserAPI.synesthesiaSkin },
        {
          library: { sources: [], charts: [BENCH_SONG], errors: [] },
          sounds: { selectBGM: { bytes: BENCH_BYTES } },
          audio: playerBrowserAPI.createAudioService({ createContext: () => undefined }),
          on: { start: () => undefined },
          keyTarget: BENCH_KEY_TARGET,
          now: () => 0,
        },
      );
      scene.snapshot();
      scene.dispose();
    },
  });
  define('player-browser.createSkinFamilyRegistry', {
    run: () => {
      const registry = playerBrowserAPI.createSkinFamilyRegistry([
        { id: 'default', label: 'Default' },
        { id: 'lr2', label: 'LR2', matchesThemeFile: (path) => path.endsWith('.lr2skin') },
        { id: 'beatoraja', label: 'beatoraja', matchesThemeFile: (path) => path.endsWith('.luaskin') },
      ]);
      registry.byId('lr2');
      registry.detectThemeFile('Theme/play_7.lr2skin');
      registry.detectThemeFamilies(['Theme/play_7.lr2skin', 'Skin/play7.luaskin']);
    },
  });
  define('player-browser.createEagerDropPathPredicate', {
    run: () => {
      const isEager = playerBrowserAPI.createEagerDropPathPredicate([
        'Songs/Example/main.bms',
        'Songs/Example/kick.wav',
        'Theme/play_7.lr2skin',
      ]);
      isEager('Songs/Example/kick.wav');
      isEager('Theme/play_7.lr2skin');
    },
  });
  define('player-browser.createBeMusicSkinRegistry', {
    run: () => {
      const registry = playerBrowserAPI.createBeMusicSkinRegistry([playerBrowserAPI.synesthesiaSkin]);
      registry.resolve('synesthesia');
      registry.resolve('missing');
    },
  });
  define('player-browser.resolveBeMusicSkinFeatures', {
    run: () => {
      playerBrowserAPI.resolveBeMusicSkinFeatures({ id: 'synesthesia' });
      playerBrowserAPI.resolveBeMusicSkinFeatures({ id: 'missing' });
    },
  });
  define('player-browser.resolveSelectListWindow', {
    run: () => {
      playerBrowserAPI.resolveSelectListWindow(playerBrowserAPI.synesthesiaSkin.select.layout, 480, 50, 100);
    },
  });
  define('player-browser.createCroppedBeatorajaTexture', {
    run: () => {
      playerBrowserAPI.createCroppedBeatorajaTexture(undefined, { x: 0, y: 0, w: 16, h: 16 });
    },
  });
  define('player-browser.destinationToSpriteProps', {
    run: () => {
      playerBrowserAPI.destinationToSpriteProps(
        BENCH_BEATORAJA_DESTINATION,
        { activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 },
        720,
      );
    },
  });
  define('player-browser.timerStartFromLuaFunction', {
    run: () => {
      playerBrowserAPI.timerStartFromLuaFunction(resolveBenchLuaTimer(), {
        activeOps: new Set(),
        getTimerStart: () => 0,
        nowMs: 0,
      });
    },
  });
  define('player-browser.resolveBeatorajaStretch', {
    run: () => {
      playerBrowserAPI.resolveBeatorajaStretch(
        { x: 0, y: 0, width: 256, height: 256 },
        { x: 0, y: 0, w: 640, h: 480 },
        2,
      );
    },
  });
  define('player-browser.DeferredDroppedFile', {
    run: async () => {
      const file = new playerBrowserAPI.DeferredDroppedFile(BENCH_DROPPED_ENTRY, 'Songs/Bench/kick.wav');
      await file.arrayBuffer();
    },
  });
  define('player-browser.describeChartCollection', {
    run: () => {
      playerBrowserAPI.describeChartCollection(BENCH_COLLECTION);
    },
  });
  define('player-browser.downloadBlob', {
    run: () => {
      playerBrowserAPI.downloadBlob(new Blob([BENCH_BYTES]), 'bench.webm');
    },
    interactive: true,
  });
  define('player-browser.GameplayRecorder', {
    run: () => {
      const recorder = new playerBrowserAPI.GameplayRecorder({
        canvas: { captureStream: () => ({ getVideoTracks: () => [] }) } as unknown as HTMLCanvasElement,
        audioContext: {
          createMediaStreamDestination: () => ({ stream: { getAudioTracks: () => [] } }),
        } as unknown as AudioContext,
        audioOutput: createFakeAudioNode(),
      });
      recorder.isActive();
      recorder.dispose();
    },
  });
  define('player-browser.createNonstopAssets', {
    run: () => {
      const assets = playerBrowserAPI.createNonstopAssets([
        { chart: BENCH_SONG.chart, source: BENCH_SOURCE, chartPath: BENCH_SONG.chartPath },
        { chart: BENCH_SONG.chart, source: BENCH_SOURCE, chartPath: BENCH_SONG.chartPath },
      ]);
      assets.assetPath(0, 'wav', 'kick.wav');
      assets.assetPath(1, 'bmp', 'banner.png');
    },
  });
  define('player-browser.isCourseFilePath', {
    run: () => {
      playerBrowserAPI.isCourseFilePath('Songs/dan.lr2crs');
      playerBrowserAPI.isCourseFilePath('beatoraja/course/dan.json');
      playerBrowserAPI.isCourseFilePath('beatoraja/folder/default.json');
      playerBrowserAPI.isCourseFilePath('Songs/Bench/info.json');
    },
  });
  define('player-browser.readCourseFile', {
    run: () => {
      playerBrowserAPI.readCourseFile('Songs/dan.lr2crs', BENCH_LR2CRS_BYTES);
    },
  });
  define('player-browser.bindCourseStagePaths', {
    run: () => {
      playerBrowserAPI.bindCourseStagePaths(BENCH_N2X_GROUPS, BENCH_HASHED_SONGS);
    },
  });
  define('player-browser.createChartHashLookup', {
    run: () => {
      playerBrowserAPI.createChartHashLookup(BENCH_HASHED_SONGS);
    },
  });
  define('player-browser.resolveSceneChartFacts', {
    run: () => {
      playerBrowserAPI.resolveSceneChartFacts(BENCH_COLLECTION, BENCH_SONG, { recordOf: () => undefined });
    },
  });
  define('player-browser.resolveCourseFolders', {
    run: () => {
      playerBrowserAPI.resolveCourseFolders(BENCH_COURSE_GROUPS, BENCH_COURSE_LOOKUP);
    },
  });
  define('player-browser.createRandomCourseEntry', {
    run: () => {
      playerBrowserAPI.createRandomCourseEntry('Bench#r0', BENCH_RANDOM_COURSE);
    },
  });
  define('player-browser.createCourseChartRecord', {
    run: () => {
      playerBrowserAPI.createCourseChartRecord(BENCH_SONG, { md5: BENCH_SONG_MD5 });
    },
  });
  define('player-browser.drawBrowserRandomCourse', {
    run: () => {
      playerBrowserAPI.drawBrowserRandomCourse(BENCH_RANDOM_ENTRY, BENCH_HASHED_SONGS, () => 0);
    },
  });
  define('player-browser.resolveCourseEntry', {
    run: () => {
      playerBrowserAPI.resolveCourseEntry('Bench#0', BENCH_COURSE_DEFINITION, BENCH_COURSE_LOOKUP);
    },
  });
  define('player-browser.createNewCourseEntry', {
    run: () => {
      playerBrowserAPI.createNewCourseEntry('nonstop');
    },
  });
  define('player-browser.CourseMaker', {
    run: () => {
      const maker = new playerBrowserAPI.CourseMaker({ md5Of: async () => undefined });
      maker.start('expert');
      maker.finish();
      maker.drawRandomMix('expert', 7, [playerBrowserAPI.createRandomMixChart(BENCH_SONG, BENCH_SONG_MD5)], () => 0);
    },
  });
  define('player-browser.createRandomMixEntry', {
    run: () => {
      playerBrowserAPI.createRandomMixEntry('nonstop');
    },
  });
  define('player-browser.createRandomMixChart', {
    run: () => {
      playerBrowserAPI.createRandomMixChart(BENCH_SONG, BENCH_SONG_MD5);
    },
  });
  define('player-browser.createRandomMixCandidate', {
    run: () => {
      playerBrowserAPI.createRandomMixCandidate(BENCH_SONG);
    },
  });
  define('player-browser.resolveRandomMixBPM', {
    run: () => {
      playerBrowserAPI.resolveRandomMixBPM(BENCH_SONG);
    },
  });
  define('player-browser.createDrawnRandomMixEntry', {
    run: () => {
      playerBrowserAPI.createDrawnRandomMixEntry(BENCH_COURSE_DEFINITION, BENCH_HASHED_SONGS);
    },
  });
  define('player-browser.resolveCourseMakerFolders', {
    run: () => {
      playerBrowserAPI.resolveCourseMakerFolders([BENCH_COURSE_DEFINITION], BENCH_COURSE_LOOKUP);
    },
  });
  define('player-browser.findBeatorajaThemeBGM', {
    run: async () => {
      await playerBrowserAPI.findBeatorajaThemeBGM(BENCH_BEATORAJA_THEME_BUNDLE);
    },
  });
  define('player-browser.flipRectToPixi', {
    run: () => {
      playerBrowserAPI.flipRectToPixi({ x: 10, y: 20, w: 100, h: 50 }, 720);
    },
  });
  define('player-browser.isBeatorajaLuaSkinFilePath', {
    run: () => {
      playerBrowserAPI.isBeatorajaLuaSkinFilePath('skin/bench/play7.luaskin');
    },
  });
  define('player-browser.isBeatorajaSkinIndicator', {
    run: () => {
      playerBrowserAPI.isBeatorajaSkinIndicator('skin/bench/play7.json');
    },
  });
  define('player-browser.isChartFilePath', {
    run: () => {
      playerBrowserAPI.isChartFilePath('Songs/Bench/main.bms');
    },
  });
  define('player-browser.isLR2SkinFilePath', {
    run: () => {
      playerBrowserAPI.isLR2SkinFilePath('theme/play_7.lr2skin');
    },
  });
  define('player-browser.prepareLR2DecideVideos', {
    run: () => {
      playerBrowserAPI.prepareLR2DecideVideos(BENCH_LR2_DECIDE_SKIN);
    },
  });
  define('player-browser.loadAssetBytes', {
    run: async () => {
      await playerBrowserAPI.loadAssetBytes(BENCH_BYTES);
    },
  });
  define('player-browser.loadAssetFile', {
    run: async () => {
      await playerBrowserAPI.loadAssetFile(BENCH_BYTES);
    },
  });
  define('player-browser.loadBeatorajaChartImages', {
    run: async () => {
      // The bench chart has no images, so the source is walked without decoding anything.
      await playerBrowserAPI.loadBeatorajaChartImages(BENCH_SONG, BENCH_SOURCE);
    },
  });
  define('player-browser.loadBeatorajaChartImage', {
    run: async () => {
      // A path the bench source does not hold: the lookup misses without decoding anything.
      await playerBrowserAPI.loadBeatorajaChartImage(BENCH_SONG.chartPath, 'back.png', BENCH_SOURCE);
    },
  });
  define('player-browser.resolveBeatorajaChartImage', {
    run: () => {
      playerBrowserAPI.resolveBeatorajaChartImage({}, -100);
      playerBrowserAPI.resolveBeatorajaChartImage(undefined, -102);
    },
  });
  define('player-browser.loadBeatorajaFonts', {
    run: async () => {
      const cache = await playerBrowserAPI.loadBeatorajaFonts({
        files: BENCH_BEATORAJA_FILES,
        entryPath: 'skin/bench/play7.json',
        fonts: [],
      });
      cache.dispose();
    },
  });
  define('player-browser.loadBeatorajaTexturesFromBundle', {
    run: async () => {
      await playerBrowserAPI.loadBeatorajaTexturesFromBundle(BENCH_BEATORAJA_SOURCE_BUNDLE);
    },
  });
  define('player-browser.loadBeatorajaThemeFromFiles', {
    run: async () => {
      await playerBrowserAPI.loadBeatorajaThemeFromFiles([]);
    },
  });
  define('player-browser.createBeatorajaSceneKitCaches', {
    run: () => {
      playerBrowserAPI.createBeatorajaSceneKitCaches();
    },
  });
  define('player-browser.defaultBeatorajaSkinConfig', {
    run: () => {
      playerBrowserAPI.defaultBeatorajaSkinConfig(
        BENCH_BEATORAJA_KIT_HEADER,
        BENCH_BEATORAJA_KIT_FILES,
        BENCH_BEATORAJA_KIT_ENTRY_PATH,
      );
    },
  });
  define('player-browser.resolveBeatorajaSkinConfig', {
    run: () => {
      const caches = playerBrowserAPI.createBeatorajaSceneKitCaches();
      playerBrowserAPI.resolveBeatorajaSkinConfig(
        caches,
        BENCH_BEATORAJA_KIT_ENTRY_PATH,
        BENCH_BEATORAJA_KIT_HEADER,
        BENCH_BEATORAJA_KIT_FILES,
      );
      playerBrowserAPI.resolveBeatorajaSkinConfig(
        caches,
        BENCH_BEATORAJA_KIT_ENTRY_PATH,
        BENCH_BEATORAJA_KIT_HEADER,
        BENCH_BEATORAJA_KIT_FILES,
      );
    },
  });
  define('player-browser.createBeatorajaSkinLoadContext', {
    run: () => {
      const context = playerBrowserAPI.createBeatorajaSkinLoadContext({
        difficulty: 4,
        skinConfig: { option: { 'Bench Option': 901 } },
      });
      context.option?.(901);
    },
  });
  define('player-browser.loadBeatorajaSceneKit', {
    run: async () => {
      const caches = playerBrowserAPI.createBeatorajaSceneKitCaches();
      await playerBrowserAPI.loadBeatorajaSceneKit({
        files: BENCH_BEATORAJA_KIT_FILES,
        entryPath: BENCH_BEATORAJA_KIT_ENTRY_PATH,
        caches,
      });
      playerBrowserAPI.releaseBeatorajaSceneKitAssets(caches);
    },
  });
  define('player-browser.releaseBeatorajaSceneKitAssets', {
    run: () => {
      playerBrowserAPI.releaseBeatorajaSceneKitAssets(playerBrowserAPI.createBeatorajaSceneKitCaches());
    },
  });
  define('player-browser.logger', {
    run: () => {
      playerBrowserAPI.logger('bench');
    },
  });
  define('player-browser.loadChartCollectionFromDrop', {
    run: async () => {
      await playerBrowserAPI.loadChartCollectionFromDrop({
        files: [BENCH_BMS_FILE, BENCH_WAV_FILE],
      } as unknown as DataTransfer);
    },
  });
  define('player-browser.loadChartCollectionFromFiles', {
    run: async () => {
      await playerBrowserAPI.loadChartCollectionFromFiles([BENCH_BMS_FILE, BENCH_WAV_FILE]);
    },
  });
  define('player-browser.loadTextureFromBytes', {
    run: async () => {
      await playerBrowserAPI.loadTextureFromBytes('bench.png', BENCH_BYTES);
      await playerBrowserAPI.loadTextureFromBytes(
        'keyed.png',
        Uint8Array.from(
          atob(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAMAAAAoyzS7AAAAA1BMVEV/f3+QyhsjAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
          ),
          (character) => character.charCodeAt(0),
        ),
        { bmsColorKey: { a: 0, r: 127, g: 127, b: 127 }, swBGAColorKey: { a: 255, r: 255, g: 255, b: 255 } },
      );
    },
    interactive: true,
  });
  define('player-browser.makeWebMSeekable', {
    run: async () => {
      await playerBrowserAPI.makeWebMSeekable(new Blob([BENCH_BYTES]));
    },
    interactive: true,
  });
  define('player-browser.materializeDroppedFiles', {
    run: async () => {
      await playerBrowserAPI.materializeDroppedFiles([
        BENCH_BMS_FILE,
        new playerBrowserAPI.DeferredDroppedFile(BENCH_DROPPED_ENTRY, 'Songs/Bench/kick.wav'),
      ]);
    },
  });
  define('player-browser.createRemoteDownloads', {
    run: () => {
      playerBrowserAPI.createRemoteDownloads().add(1024);
    },
  });
  define('player-browser.remoteBytesOf', {
    run: () => {
      playerBrowserAPI.remoteBytesOf([
        new playerBrowserAPI.DeferredDroppedFile(BENCH_DROPPED_ENTRY, 'Songs/Bench/kick.wav', 1024),
      ]);
    },
  });
  define('player-browser.followRemoteLoad', {
    run: () => {
      const downloads = playerBrowserAPI.createRemoteDownloads();
      const progress = playerBrowserAPI.followRemoteLoad(2048, () => undefined, downloads);
      downloads.add(1024);
      progress.items(1);
      progress.close();
    },
  });
  define('player-browser.parseCompressorMode', {
    run: () => {
      playerBrowserAPI.parseCompressorMode('split');
    },
  });
  define('player-browser.parseCompressorEngine', {
    run: () => {
      playerBrowserAPI.parseCompressorEngine('low-latency');
    },
  });
  define('player-browser.sanitizeBusVolume', {
    run: () => {
      playerBrowserAPI.sanitizeBusVolume(0.75);
    },
  });
  define('player-browser.mergeCompressorParams', {
    run: () => {
      playerBrowserAPI.mergeCompressorParams(playerBrowserAPI.KEY_BUS_COMPRESSOR_PARAMS, {
        threshold: -12,
        attack: 0.02,
      });
    },
  });
  define('player-browser.shouldCaptureFrame', {
    run: () => {
      playerBrowserAPI.shouldCaptureFrame(1033.3, 1000, 30);
    },
  });
  define('player-browser.resolveCaptureSize', {
    run: () => {
      playerBrowserAPI.resolveCaptureSize(2944, 2108, { width: 1920, height: 1080 });
    },
  });
  define('player-browser.alignAudioChunk', {
    run: () => {
      playerBrowserAPI.alignAudioChunk(47_000, 4096, 48_000, 48_000);
    },
  });
  define('player-browser.resolveFrameTimestamp', {
    run: () => {
      playerBrowserAPI.resolveFrameTimestamp(12.5, 10, 2.48);
    },
  });
  define('player-browser.supportsWebCodecsRecording', {
    run: () => {
      playerBrowserAPI.supportsWebCodecsRecording({} as BaseAudioContext);
    },
  });
  define('player-browser.sanitizeMasterVolume', {
    run: () => {
      playerBrowserAPI.sanitizeMasterVolume(1.5);
    },
  });
  define('player-browser.setMasterVolume', {
    run: () => {
      playerBrowserAPI.setMasterVolume(1);
    },
  });
  define('player-browser.getMasterVolume', {
    run: () => {
      playerBrowserAPI.getMasterVolume();
    },
  });
  define('player-browser.masterOutput', {
    run: () => {
      playerBrowserAPI.masterOutput(BENCH_AUDIO_CONTEXT);
    },
  });
  define('player-browser.getSystemAudioSession', {
    run: () => {
      playerBrowserAPI.getSystemAudioSession(BENCH_AUDIO_SESSION_HOST);
    },
  });
  define('player-browser.readOutputLatencySeconds', {
    run: () => {
      playerBrowserAPI.readOutputLatencySeconds(BENCH_OUTPUT_LATENCY_SOURCE, 1010);
    },
  });
  define('player-browser.canDecodeOggOpus', {
    run: async () => {
      await playerBrowserAPI.canDecodeOggOpus(async (bytes) => bytes.byteLength);
    },
  });
  define('player-browser.createOutputLatencySampler', {
    run: () => {
      const sampler = playerBrowserAPI.createOutputLatencySampler();
      for (let index = 0; index < 64; index += 1) sampler.add(0.02 + (index % 7) / 1000);
      sampler.estimate();
    },
  });
  define('player-browser.supportsSystemAudioSession', {
    run: () => {
      playerBrowserAPI.supportsSystemAudioSession(BENCH_AUDIO_SESSION_HOST);
    },
  });
  define('player-browser.applySystemAudioSessionType', {
    run: () => {
      playerBrowserAPI.applySystemAudioSessionType('ambient', BENCH_AUDIO_SESSION_HOST);
      playerBrowserAPI.applySystemAudioSessionType('auto', BENCH_AUDIO_SESSION_HOST);
    },
  });
  define('player-browser.resolveSilentModeAudioSessionType', {
    run: () => {
      playerBrowserAPI.resolveSilentModeAudioSessionType(true);
      playerBrowserAPI.resolveSilentModeAudioSessionType(false);
    },
  });
  define('player-browser.applySilentModePlayback', {
    run: () => {
      playerBrowserAPI.applySilentModePlayback(true, BENCH_AUDIO_SESSION_HOST);
      playerBrowserAPI.applySilentModePlayback(false, BENCH_AUDIO_SESSION_HOST);
    },
  });
  define('player-browser.pickRecorderMIMEType', {
    run: () => {
      playerBrowserAPI.pickRecorderMIMEType((type) => type === 'video/webm');
    },
  });
  define('player-browser.recorderMIMECandidates', {
    run: () => {
      playerBrowserAPI.recorderMIMECandidates({ container: 'mp4', videoCodec: 'avc' });
    },
  });
  define('player-browser.recordingVideoCodecs', {
    run: () => {
      playerBrowserAPI.recordingVideoCodecs({ container: 'webm', videoCodec: 'vp8' });
    },
  });
  define('player-browser.recordingAudioCodecs', {
    run: () => {
      playerBrowserAPI.recordingAudioCodecs('mp4');
    },
  });
  define('player-browser.describeRecordingFormat', {
    run: () => {
      playerBrowserAPI.describeRecordingFormat({ container: 'mp4', videoCodec: 'hevc' });
    },
  });
  define('player-browser.describeRecordingQuality', {
    run: () => {
      playerBrowserAPI.describeRecordingQuality('very-high');
    },
  });
  define('player-browser.resolveRecordingBitrates', {
    run: () => {
      playerBrowserAPI.resolveRecordingBitrates('high', { width: 1920, height: 1080, fps: 60 });
    },
  });
  define('player-browser.recordingFileExtension', {
    run: () => {
      playerBrowserAPI.recordingFileExtension('video/mp4;codecs=avc1,mp4a.40.2');
    },
  });
  define('player-browser.chartPlayVariantForBeatorajaVariant', {
    run: () => {
      playerBrowserAPI.chartPlayVariantForBeatorajaVariant('7');
      playerBrowserAPI.chartPlayVariantForBeatorajaVariant('24d');
    },
  });
  define('player-browser.pickBeatorajaPlayableSkinVariant', {
    run: () => {
      playerBrowserAPI.pickBeatorajaPlayableSkinVariant(BENCH_BEATORAJA_PLAY_SKINS, '7');
    },
  });
  define('player-browser.pickBeatorajaPlayableVariant', {
    run: () => {
      playerBrowserAPI.pickBeatorajaPlayableVariant({ keys: 7, isDouble: false, isPMS: false });
      playerBrowserAPI.pickBeatorajaPlayableVariant({ keys: 9, isDouble: false, isPMS: true });
    },
  });
  define('player-browser.PixiSceneHost', {
    run: () => {
      new playerBrowserAPI.PixiSceneHost();
    },
    interactive: true,
  });
  define('player-browser.SceneController', {
    run: () => {
      const controller = new playerBrowserAPI.SceneController(BENCH_SCENE_SESSION);
      const store = controller.createStore((frame) => frame);
      const unsubscribe = store.subscribe(() => undefined);
      controller.enter(0);
      controller.advance(1);
      store.getSnapshot();
      unsubscribe();
      controller.dispose();
    },
  });
  define('player-browser.createSelectController', {
    run: () => {
      const controller = playerBrowserAPI.createSelectController({
        library: { sources: [], charts: [BENCH_SONG], errors: [] },
        sounds: {},
        audio: playerBrowserAPI.createAudioService({ createContext: () => undefined }),
        on: { start: () => undefined },
        now: () => 0,
      });
      controller.enter(0);
      controller.advance(0);
      controller.dispose();
    },
  });
  define('player-browser.SessionScene', {
    run: async () => {
      const scene = new playerBrowserAPI.SessionScene(BENCH_SCENE_SESSION, BENCH_FAMILY_VIEW, { now: () => 0 });
      await scene.enter(BENCH_SCENE_HOST);
      scene.exit();
      scene.dispose();
    },
  });
  define('player-browser.PlayOptionMismatchError', {
    run: () => {
      new playerBrowserAPI.PlayOptionMismatchError(['Random 1P: CONVERGE'], undefined);
    },
  });
  define('player-browser.dropEntries', {
    run: () => {
      playerBrowserAPI.dropEntries({ items: [] } as unknown as DataTransfer);
    },
  });
  define('player-browser.readDropEntries', {
    run: async () => {
      await playerBrowserAPI.readDropEntries([]);
    },
  });
  define('player-browser.readDroppedFiles', {
    run: async () => {
      await playerBrowserAPI.readDroppedFiles({ files: [BENCH_BMS_FILE] } as unknown as DataTransfer);
    },
  });
  define('player-browser.readFilesIntoBytesMap', {
    ioBound: true,
    run: async () => {
      await playerBrowserAPI.readFilesIntoBytesMap([BENCH_BMS_FILE], { deferAudio: false });
    },
  });
  define('player-browser.resolveChartAsset', {
    run: () => {
      playerBrowserAPI.resolveChartAsset(BENCH_SOURCE, BENCH_SONG.chartPath, 'kick.wav');
    },
  });
  define('player-browser.estimateBGADownloadBytes', {
    run: () => {
      playerBrowserAPI.estimateBGADownloadBytes({
        chart: BENCH_SONG.chart,
        source: BENCH_SOURCE,
        chartPath: BENCH_SONG.chartPath,
      });
    },
  });
  define('player-browser.playSampleRemoteBytes', {
    run: () => {
      playerBrowserAPI.playSampleRemoteBytes({
        chart: BENCH_SONG.chart,
        source: BENCH_SOURCE,
        chartPath: BENCH_SONG.chartPath,
      });
    },
  });
  define('player-browser.resolveChartAudioAsset', {
    run: () => {
      playerBrowserAPI.resolveChartAudioAsset(BENCH_SOURCE, BENCH_SONG.chartPath, 'kick.wav');
    },
  });
  define('player-browser.resolveChartAudioAssetCandidates', {
    run: () => {
      playerBrowserAPI.resolveChartAudioAssetCandidates(BENCH_SOURCE, BENCH_SONG.chartPath, 'kick.wav');
    },
  });
  define('player-browser.resolveChartBGAAsset', {
    run: () => {
      playerBrowserAPI.resolveChartBGAAsset(BENCH_SOURCE, BENCH_SONG.chartPath, '_bga.mpg');
    },
  });
  define('player-browser.resolveChartImageAsset', {
    run: () => {
      playerBrowserAPI.resolveChartImageAsset(BENCH_SOURCE, BENCH_SONG.chartPath, 'banner.bmp');
    },
  });
  define('player-browser.resolveDropFilePath', {
    run: () => {
      playerBrowserAPI.resolveDropFilePath(BENCH_BMS_FILE);
    },
  });
  define('player-browser.keyboardEventToTokens', {
    run: () => {
      playerBrowserAPI.keyboardEventToTokens({ code: 'ShiftLeft' });
    },
  });
  define('player-browser.effectiveControlKey', {
    run: () => {
      playerBrowserAPI.effectiveControlKey({ '1P-start': ['tab'] }, '1P-start');
    },
  });
  define('player-browser.createGamepadMenuInput', {
    run: () => {
      playerBrowserAPI.createGamepadMenuInput().stop();
    },
  });
  define('player-browser.resolveControlButtons', {
    run: () => {
      playerBrowserAPI.resolveControlButtons({ laneKeys: { beat: { '11': ['a'] } } });
    },
  });
  define('player-browser.controlActionKeys', {
    run: () => {
      playerBrowserAPI.controlActionKeys('select.back', 'lr2', { 'select.activate': ['KeyE'] });
    },
  });
  define('player-browser.resolveControlActions', {
    run: () => {
      playerBrowserAPI.resolveControlActions('beatoraja', { 'select.activate': ['KeyE'] }).is('select.activate', {
        code: 'KeyE',
      });
    },
  });
  define('player-browser.resolveControlScheme', {
    run: () => {
      playerBrowserAPI.resolveControlScheme('built-in', 'beatoraja');
    },
  });
  define('player-browser.resolveRendererPreference', {
    run: () => {
      playerBrowserAPI.resolveRendererPreference('?renderer=webgl');
    },
  });
  define('player-browser.resolveRenderResolution', {
    run: () => {
      playerBrowserAPI.resolveRenderResolution(2, '?resolution=1.5');
    },
  });
  define('player-browser.Rectangle', {
    run: () => {
      new playerBrowserAPI.Rectangle(0, 0, 320, 180);
    },
  });
  define('player-browser.resolveChartSource', {
    run: () => {
      playerBrowserAPI.resolveChartSource(BENCH_COLLECTION, BENCH_SONG);
    },
  });
  define('player-browser.splitDroppedChartAndThemeFiles', {
    run: () => {
      playerBrowserAPI.splitDroppedChartAndThemeFiles([
        { name: 'main.bms', webkitRelativePath: 'Songs/Example/main.bms' },
        { name: 'kick.wav', webkitRelativePath: 'Songs/Example/kick.wav' },
        { name: 'play_7.lr2skin', webkitRelativePath: 'Theme/play_7.lr2skin' },
      ]);
    },
  });
  define('player-browser.summarizeBrowserCompat', {
    run: () => {
      playerBrowserAPI.summarizeBrowserCompat({
        ok: false,
        items: [
          {
            id: 'webgl2',
            label: 'WebGL2',
            supported: false,
            required: true,
            note: 'benchmark',
          },
        ],
      });
    },
  });
  define('player-browser.summarizeBeatorajaPlaySkins', {
    run: () => {
      playerBrowserAPI.summarizeBeatorajaPlaySkins(BENCH_BEATORAJA_PLAY_SKINS);
    },
  });
}

function makeBenchFile(path: string, body: string | Uint8Array<ArrayBuffer>): File {
  const name = path.split('/').at(-1) ?? path;
  const file = new File([body], name);
  Object.defineProperty(file, 'webkitRelativePath', {
    configurable: true,
    enumerable: true,
    value: path,
  });
  return file;
}

function makeBenchSource(): playerBrowserAPI.BrowserAssetSource {
  return {
    id: 'files:bench',
    kind: 'directory',
    label: 'Bench',
    files: new Map([
      ['Songs/Bench/main.bms', BENCH_BYTES],
      ['Songs/Bench/kick.wav', BENCH_BYTES],
      ['Songs/Bench/banner.png', BENCH_BYTES],
    ]),
  };
}

function makeBenchSong(): LibraryChart {
  const chart: BeMusicJSON = createEmptyJSON('bms');
  chart.metadata.title = 'Bench Song';
  chart.events = [
    { measure: 0, position: [0, 1], channel: '11', value: '01' },
    { measure: 0, position: [0, 1], channel: '18', value: '01' },
  ];
  chart.resources.wav = { '01': 'kick.wav' };
  chart.resources.bmp = { '01': 'banner.bmp' };
  return {
    id: 'files:bench:Songs/Bench/main.bms',
    sourceId: 'files:bench',
    sourceLabel: 'Bench',
    sourceKind: 'directory',
    chartPath: 'Songs/Bench/main.bms',
    directoryLabel: 'Songs/Bench',
    fileLabel: 'main.bms',
    title: 'Bench Song',
    totalNotes: 2,
    chart,
  };
}

function makeBenchBeatorajaSkin(): BeatorajaSkin {
  return {
    type: 0,
    name: 'bench',
    w: 1280,
    h: 720,
    destination: [],
  };
}

function makeEmptyBeatorajaTextureCache(): playerBrowserAPI.BeatorajaTextureCache {
  const textures = new Map<never, NonNullable<ReturnType<playerBrowserAPI.BeatorajaTextureCache['get']>>>();
  return {
    get: () => undefined,
    values: () => textures.values(),
    pathOf: () => undefined,
  };
}

function makeAudioBufferLike(): AudioBuffer {
  const left = new Float32Array(128);
  left[32] = 0.5;
  return {
    numberOfChannels: 1,
    sampleRate: 1000,
    length: left.length,
    getChannelData: () => left,
  } as unknown as AudioBuffer;
}

interface FakeAudioParam {
  value: number;
}

interface FakeAudioNode {
  gain?: FakeAudioParam;
  threshold?: FakeAudioParam;
  ratio?: FakeAudioParam;
  attack?: FakeAudioParam;
  release?: FakeAudioParam;
  knee?: FakeAudioParam;
  connect(target: unknown): void;
  disconnect(): void;
}

function createFakeAudioNode(kind: 'gain' | 'compressor' | 'destination' = 'gain'): AudioNode {
  const node: FakeAudioNode = {
    connect: () => {},
    disconnect: () => {},
  };
  if (kind === 'gain') node.gain = { value: 1 };
  if (kind === 'compressor') {
    node.threshold = { value: 0 };
    node.ratio = { value: 1 };
    node.attack = { value: 0 };
    node.release = { value: 0 };
    node.knee = { value: 0 };
  }
  return node as AudioNode;
}

function createFakeAudioContext(): AudioContext {
  return {
    destination: createFakeAudioNode('destination'),
    createGain: () => createFakeAudioNode('gain'),
    createDynamicsCompressor: () => createFakeAudioNode('compressor') as DynamicsCompressorNode,
  } as AudioContext;
}

/** A stand-in for the audio service's system context: gains, an analyser, buffer sources and a decode. */
function createFakeSystemAudioContext(): AudioContext {
  const buffer = makeAudioBufferLike();
  return {
    state: 'running',
    sampleRate: 48_000,
    currentTime: 0,
    destination: createFakeAudioNode('destination'),
    addEventListener: () => undefined,
    createGain: () => createFakeAudioNode('gain'),
    createAnalyser: () => ({
      connect: () => undefined,
      disconnect: () => undefined,
      fftSize: 2048,
      frequencyBinCount: 1024,
      getByteFrequencyData: () => undefined,
      getFloatTimeDomainData: () => undefined,
    }),
    createBufferSource: () => ({
      connect: () => undefined,
      disconnect: () => undefined,
      buffer: null,
      loop: false,
      onended: null,
      start: () => undefined,
      stop: () => undefined,
    }),
    decodeAudioData: async () => buffer,
    resume: async () => undefined,
    close: async () => undefined,
  } as unknown as AudioContext;
}
