import { builtinModules } from 'node:module';
import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite-plus';
import { playwright } from 'vite-plus/test/browser-playwright';
import { configDefaults } from 'vite-plus/test/config';

const workspacePackages = [
  'shared-utils',
  'chart-source',
  'chart-model',
  'chart-parser',
  'chart-writer',
  'audio-sample',
  'audio-synth',
  'service-avatar',
  'registry-schema',
  'chart-audio-renderer',
  'player-engine',
  'player-node-audio',
  'player-scene-model',
  'player-terminal',
  'skin-lr2',
  'skin-beatoraja',
  'player-skin-sdk',
  'player-ui',
  'chart-editor',
  'player-browser',
  'service-auth-client',
  'service-link-preview',
  'service-notifications',
  'app-dashboard',
  'app-registry',
  'worker-play',
  'service-web-theme',
] as const;

/**
 * The longest function body, in lines of code, before lint warns. Long preparation and dispatch functions gather the
 * bugs a change touches; split one past this into named steps.
 */
const MAX_FUNCTION_LINES = 200;

/**
 * Layering (docs/architecture.md): the chart model, the IR, the parser, the engine's core / replay / ruleset code
 * with the player entries a browser host imports (signals, lanes, display), the scene models and the LR2 and beatoraja
 * state resolvers run unchanged in the browser and in Node, so they import no
 * Node built-in and read no DOM or Node-only global. Runtime services reach them through adapters
 * (`PlayerOptions.createAudioSession`, `createUIRuntime`, the parser's `node-file.ts`, the chart model's `node-chart-folder.ts`) instead.
 */
const runtimeNeutralSources = [
  'packages/shared-utils/src/core.ts',
  'packages/shared-utils/src/audio-transform.ts',
  'packages/shared-utils/src/hash.ts',
  'packages/shared-utils/src/md5.ts',
  'packages/shared-utils/src/async.ts',
  'packages/shared-utils/src/every-field.ts',
  'packages/shared-utils/src/png.ts',
  'packages/shared-utils/src/zip.ts',
  'packages/skin-beatoraja/src/scene/**/*.ts',
  'packages/chart-model/src/**/*.ts',
  'packages/audio-synth/src/**/*.ts',
  'packages/chart-source/src/**/*.ts',
  'packages/skin-lr2/src/state/**/*.ts',
  'packages/chart-parser/src/**/*.ts',
  'packages/player-engine/src/core/**/*.ts',
  'packages/player-engine/src/audio-clock.ts',
  'packages/player-engine/src/course/**/*.ts',
  'packages/player-engine/src/difficulty-estimate.ts',
  'packages/player-engine/src/display.ts',
  'packages/player-engine/src/image-resize-algorithm.ts',
  'packages/player-engine/src/judging.ts',
  'packages/player-engine/src/lanes.ts',
  'packages/player-engine/src/lane-random.ts',
  'packages/player-engine/src/lane-random-source.ts',
  'packages/player-engine/src/lane-converge.ts',
  'packages/player-engine/src/lane-lr2-double.ts',
  'packages/player-engine/src/lane-scatter.ts',
  'packages/player-engine/src/lane-pms-random.ts',
  'packages/player-engine/src/lane-arrangement.ts',
  'packages/player-engine/src/lane-branches.ts',
  'packages/player-engine/src/lane-lr2-sort-objects.ts',
  'packages/player-engine/src/lane-random-mode.ts',
  'packages/player-engine/src/microseconds.ts',
  'packages/player-engine/src/playable-notes.ts',
  'packages/player-engine/src/replay/**/*.ts',
  'packages/player-engine/src/records/**/*.ts',
  'packages/player-engine/src/ruleset/**/*.ts',
  'packages/player-engine/src/signals.ts',
  'packages/player-engine/src/state-signals.ts',
  'packages/player-engine/src/utils.ts',
  'packages/player-scene-model/src/**/*.ts',
  'packages/registry-schema/src/**/*.ts',
];
/** Node / CLI entry points inside those trees: the runtime adapters the rule above points to. */
const runtimeAdapterSources = [
  'packages/chart-parser/src/cli.ts',
  'packages/chart-parser/src/node-file.ts',
  'packages/chart-model/src/node-chart-folder.ts',
  'packages/audio-synth/src/ffmpeg.ts',
];
/**
 * The deterministic judge (`judge-core*.ts`, `auto-judge-core.ts`, the ruleset rules and replay re-judging): the
 * same inputs must give the same judgments, so these files read no clock, set no timer and draw no random number. The
 * scene models and the LR2 and beatoraja state resolvers are held to the same rule: a scene's time comes in as an input.
 */
const deterministicJudgeSources = [
  'packages/player-engine/src/lane-random.ts',
  'packages/player-engine/src/lane-random-source.ts',
  'packages/player-engine/src/lane-converge.ts',
  'packages/player-engine/src/lane-lr2-double.ts',
  'packages/player-engine/src/lane-scatter.ts',
  'packages/player-engine/src/lane-pms-random.ts',
  'packages/player-engine/src/lane-arrangement.ts',
  'packages/player-engine/src/lane-branches.ts',
  'packages/player-engine/src/lane-lr2-sort-objects.ts',
  'packages/player-engine/src/lane-random-mode.ts',
  'packages/player-engine/src/microseconds.ts',
  'packages/skin-beatoraja/src/scene/**/*.ts',
  'packages/skin-lr2/src/state/**/*.ts',
  'packages/player-engine/src/core/judge-*.ts',
  'packages/player-engine/src/core/auto-judge-core.ts',
  'packages/player-engine/src/ruleset/**/*.ts',
  'packages/player-engine/src/replay/judgment-event.ts',
  'packages/player-engine/src/replay/simulate.ts',
  'packages/player-engine/src/replay/replay-*.ts',
  'packages/player-engine/src/replay/ruleset-result.ts',
  'packages/player-engine/src/core/conditional-*.ts',
  'packages/player-engine/src/core/notes-in-play.ts',
  'packages/player-engine/src/core/every-branch.ts',
  'packages/player-engine/src/replay/judged-time.ts',
  'packages/player-engine/src/replay/judgment-timeline.ts',
  'packages/player-engine/src/replay/rejudge.ts',
  'packages/player-engine/src/replay/arranged-notes.ts',
  'packages/player-engine/src/replay/course-carry.ts',
  'packages/player-engine/src/replay/course-plays.ts',
  'packages/player-engine/src/replay/end.ts',
  'packages/player-engine/src/replay/modifiers.ts',
  'packages/player-engine/src/replay/native-result.ts',
  'packages/player-engine/src/replay/nonstop.ts',
  'packages/player-engine/src/replay/rules.ts',
  'packages/player-scene-model/src/**/*.ts',
];
const nodeBuiltinMessage = 'Runtime-neutral code must not import Node built-ins; use a runtime adapter.';
const parserCoreImport = {
  name: '@be-music/chart-parser',
  message: 'Use @be-music/chart-parser/core to keep the Node file adapter out of this layer.',
};
const nodeBuiltinImports = {
  paths: [
    ...builtinModules.filter((name) => !name.startsWith('_')).map((name) => ({ name, message: nodeBuiltinMessage })),
    parserCoreImport,
  ],
  patterns: [{ group: ['node:*'], message: nodeBuiltinMessage }],
};
const runtimeGlobals = [
  'window',
  'document',
  'navigator',
  'location',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'AudioContext',
  'requestAnimationFrame',
  'process',
  'Buffer',
  'require',
  '__dirname',
  '__filename',
].map((name) => ({ name, message: 'Runtime-neutral code must not read DOM or Node globals; use a runtime adapter.' }));
const clockGlobals = ['Date', 'performance', 'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask'].map(
  (name) => ({ name, message: 'Deterministic code takes time as an input instead of reading a clock.' }),
);

/**
 * The web runtime's layers (docs/player-browser.md, "Layering"; ADR 0001). From the top: the host API (`host/` and the
 * package barrel), the scene sessions (`session/`) and the family views (`view/`). Every other directory is a lower
 * layer: the audio and input runtimes, chart and media preparation, the collection, the Pixi stage helpers, the skin
 * loaders, the built-in skins and the recorder. Every file starts out as a lower layer, so a new directory is one too.
 *
 * - A lower layer knows no scene: it imports no host, session or view module, not even a type.
 * - A session holds a screen's behaviour and is tested in Node with a fake view, so it uses Pixi only for types: the
 *   view owns everything drawn. It reaches its view and the host only for types.
 * - A view only draws frames and returns intents, so it reaches neither the engine nor its web runtimes, and its session
 *   and the host only for types.
 * - Only a session and the engine driver run the engine; every other file imports its types only.
 * - Only the audio layer (`runtime/`) creates an audio context; the rest of the runtime and the web player play through
 *   the audio service.
 *
 * Oxlint does not merge the options of two overrides that set the same rule: the last one wins. So each file group
 * below gets one complete `no-restricted-imports` object, and a group comes after the wider one it narrows.
 */
const playerBrowserSources = ['packages/player-browser/src/**/*.ts'];
const engineDriverSources = ['packages/player-browser/src/runtime/engine-driver.ts'];
const webAudioLayerSources = ['packages/player-browser/src/runtime/**/*.ts'];
const sceneSessionSources = ['packages/player-browser/src/session/**/*.ts'];
const familyViewSources = ['packages/player-browser/src/view/**/*.ts'];
const webHostSources = ['packages/player-browser/src/host/**/*.ts', 'packages/player-browser/src/index.ts'];
const webPlayerSources = ['packages/app-play/src/**/*.ts'];
/** Import specifiers that reach the named directories of `player-browser/src` (or of the web player's `src`). */
const webLayerGroup = (...dirs: string[]): string[] => dirs.flatMap((dir) => [`**/${dir}`, `**/${dir}/**`]);
const lowerLayerMessage =
  'A lower layer of the web runtime knows no scene: it imports no host, session or view module.';
const lowerLayerPatterns = [{ group: webLayerGroup('host', 'session', 'view'), message: lowerLayerMessage }];
/**
 * The engine is the root of `@be-music/player-engine`. Its other entries (`./signals`, `./lanes`, `./display`, `./ruleset`, …)
 * are the vocabulary a host shares with a play, not the engine, so any layer may import them.
 */
const engineModule = '@be-music/player-engine';
const engineMessage = `Only a scene session (and runtime/engine-driver.ts) runs the engine (${engineModule}); import its types only.`;
const engineTypeImports = {
  paths: [parserCoreImport, { name: engineModule, allowTypeImports: true, message: engineMessage }],
};
const lowerLayerImports = { ...engineTypeImports, patterns: lowerLayerPatterns };
const engineDriverImports = { paths: [parserCoreImport], patterns: lowerLayerPatterns };
const sceneSessionPixiMessage = 'A scene session uses Pixi only for types; the family view draws.';
const sceneSessionImports = {
  paths: [parserCoreImport, { name: 'pixi.js', allowTypeImports: true, message: sceneSessionPixiMessage }],
  patterns: [
    { group: ['pixi.js/*', '@pixi/*'], allowTypeImports: true, message: sceneSessionPixiMessage },
    {
      group: webLayerGroup('view', 'host'),
      allowTypeImports: true,
      message: 'A scene session reaches its family view and the host only for types.',
    },
  ],
};
const familyViewEngineMessage = 'A family view draws frames and returns intents; the scene session drives the engine.';
const familyViewImports = {
  paths: [
    parserCoreImport,
    { name: engineModule, message: `${familyViewEngineMessage} Import nothing from ${engineModule}, not even a type.` },
  ],
  patterns: [
    { group: ['**/runtime/engine-driver*', '**/runtime/web-*-runtime*'], message: familyViewEngineMessage },
    {
      group: webLayerGroup('session', 'host'),
      allowTypeImports: true,
      message: 'A family view reaches its scene session and the host only for types.',
    },
  ],
};
const audioContextNames = ['AudioContext', 'OfflineAudioContext', 'webkitAudioContext', 'webkitOfflineAudioContext'];
const webAudioMessage = 'Only the audio layer (runtime/) creates an audio context; play through the audio service.';
const webAudioGlobals = audioContextNames.map((name) => ({ name, message: webAudioMessage }));
const webAudioProperties = ['globalThis', 'window', 'self'].flatMap((object) =>
  audioContextNames.map((property) => ({ object, property, message: webAudioMessage })),
);
/**
 * Every open tab of the web player writes the same `localStorage`. A value that is read, changed and written back goes
 * through a store of `shared-store.ts` (`SharedStore`, `SharedMap`, `StoredList`), which makes the change on top of what
 * the other tabs stored and has them take turns: written directly, it undoes what another tab changed since. Only the
 * files here write directly, each for the reason given.
 */
const directStorageSources: Readonly<Record<string, string>> = {
  'shared-store.ts': 'The store itself.',
  'account.ts': 'The account state the start card last showed.',
  'device-settings.ts': 'The device settings, one value per key.',
  'local-only.ts': 'Whether this browser stays local.',
  'option-settings.ts':
    'The options document, whose edits `option-settings-merge.ts` merges, and its copies of the lists.',
  'option-settings-sync.ts': 'The document the server last acknowledged, and the mark of a reset to send.',
  'player-language.ts': 'The language picked last.',
  'select-position-storage.ts': 'The place on the select screen the last tab closed left.',
  'services/source-additions.ts': 'When a source was added, one key per source.',
  'services/stored-list.ts': 'The storage of a `SharedStore` whose value takes several keys.',
  'silent-mode-playback.ts': 'Whether the hint was shown.',
};
const directStorageProperty = {
  property: 'setItem',
  message:
    'Every tab writes this storage: keep the value in a SharedStore, SharedMap or StoredList (shared-store.ts), or list the file in directStorageSources with its reason.',
};

/**
 * The web player's layers (docs/player-browser.md, "How the player is built"): `main.ts` boots the app, `app/` composes it (the
 * scene router, the routes, the shell), `ui/` is the Options dialog and the panels, and `services/` hold the state and rules
 * the others share. A service knows neither the UI nor the wiring: it imports no Tweakpane, `ui/` or `app/` module, not
 * even a type, and reaches the app through the deps it is given.
 */
/**
 * The web player fingerprints a library chart only through `services/library-chart-fingerprint.ts`: a chart listed
 * before it is read (a Registry chart's placeholder) would otherwise be fingerprinted from its empty content.
 */
const libraryChartFingerprintSources = ['packages/app-play/src/services/library-chart-fingerprint.ts'];
const libraryChartFingerprintImport = {
  name: '@be-music/chart-model',
  importNames: ['computeChartFingerprint'],
  message:
    'Fingerprint a library chart with libraryChartFingerprint (services/library-chart-fingerprint.ts), which knows a placeholder from a read chart.',
};
const webPlayerImports = { paths: [...engineTypeImports.paths, libraryChartFingerprintImport] };
const webPlayerServiceSources = ['packages/app-play/src/services/**/*.ts'];
const webPlayerServiceMessage =
  'A player service imports no Tweakpane, ui/ or app/ module; it takes what it needs as deps.';
const webPlayerServiceImports = {
  paths: [...webPlayerImports.paths, { name: 'tweakpane', message: webPlayerServiceMessage }],
  patterns: [
    {
      group: ['tweakpane', 'tweakpane/*', '@tweakpane/core', '@tweakpane/core/*', ...webLayerGroup('ui', 'app')],
      message: webPlayerServiceMessage,
    },
  ],
};

const browserTests = [
  'packages/*/src/**/*.browser.test.ts',
  'packages/{app-registry,app-scoreboard,service-notifications}/client/**/*.browser.test.ts',
];
const nodeTestExcludes = [...configDefaults.exclude, ...browserTests];

/** Packages whose tests need generated modules git does not keep, built by a global setup first. */
const generatedTestSetups: Partial<Record<(typeof workspacePackages)[number], string>> = {
  'app-registry': 'packages/app-registry/scripts/test-global-setup.ts',
  'service-link-preview': 'packages/service-link-preview/scripts/test-global-setup.ts',
};
/** Packages with a browser client next to `src/`, whose node tests run with the package's. */
const clientTestPackages = new Set<string>(['app-registry', 'service-notifications']);
/**
 * Packages whose API tests start a workerd process (Miniflare) for real D1 and R2 bindings. Every statement is a round
 * trip to that process, so on a busy runner such a test outlasts Vitest's default timeout of 5 s.
 */
const workerdTestPackages = new Set<string>(['app-dashboard', 'app-registry']);
/** Packages with tests that start Miniflare, which leaves its temp folder behind; see the setup file. */
const miniflareTestPackages = new Set<string>(['app-dashboard', 'app-registry', 'service-web-theme']);
const miniflareTestSetup = 'scripts/test/own-temp-folder.ts';

const workspaceProjects = workspacePackages.map((name) => ({
  extends: true as const,
  test: {
    name: `@be-music/${name}`,
    include: [
      `packages/${name}/src/**/*.test.ts`,
      ...(clientTestPackages.has(name) ? [`packages/${name}/client/**/*.test.ts`] : []),
    ],
    exclude: nodeTestExcludes,
    ...(generatedTestSetups[name] === undefined ? {} : { globalSetup: [generatedTestSetups[name]] }),
    ...(workerdTestPackages.has(name) ? { testTimeout: 30_000, hookTimeout: 60_000 } : {}),
    ...(miniflareTestPackages.has(name) ? { setupFiles: [miniflareTestSetup] } : {}),
  },
}));

// Shards hand their coverage maps to the blob reporter. Only the merged run can judge package totals.
const coverageShard = process.env.BE_MUSIC_COVERAGE_SHARD === '1';

export default defineConfig({
  // Workspace imports resolve to TypeScript sources through each package's `exports` `source` condition, so
  // `package.json` `exports` is the only list of entry points: a new subpath needs just a `"source"` entry there
  // (listed before `"types"`, which `customConditions` in tsconfig.json relies on). Setting conditions
  // replaces Vite's defaults, so they are spread back in. For the `ssr` (Node) projects, Vitest's own
  // default drops `module` because a `module` build is not always native ESM that Node can load.
  resolve: {
    conditions: ['source', ...defaultClientConditions],
  },
  ssr: {
    resolve: {
      conditions: ['source', ...defaultServerConditions.filter((condition) => condition !== 'module')],
    },
  },
  test: {
    environment: 'node',
    // Node 26 warns on every read of `globalThis.localStorage` without `--localstorage-file`; the browser code under test
    // reads it to see whether storage exists. Turning Web Storage off leaves it undefined, as it already was, but quiet.
    execArgv: ['--no-webstorage'],
    // Many engine tests wait on the wall clock (input scheduled in real time) rather than compute, so on CI's few cores
    // more workers than cores keep them overlapping instead of queueing behind each other.
    ...(process.env.CI === 'true' ? { maxWorkers: '200%' } : {}),
    projects: [
      ...workspaceProjects,
      {
        extends: true as const,
        test: {
          name: '@be-music/app-play',
          include: ['packages/app-play/src/**/*.test.ts', 'packages/app-play/scripts/**/*.test.ts'],
          exclude: nodeTestExcludes,
        },
      },
      {
        extends: true as const,
        test: {
          name: '@be-music/app-scoreboard',
          // The pages' stylesheet, icons and client script are generated, not kept in git.
          globalSetup: ['packages/app-scoreboard/src/test-support/global-setup.ts'],
          setupFiles: [miniflareTestSetup],
          include: ['packages/app-scoreboard/src/**/*.test.ts', 'packages/app-scoreboard/client/**/*.test.ts'],
          exclude: nodeTestExcludes,
          // The API tests start a workerd process (Miniflare) for real D1 and R2 bindings.
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        extends: true as const,
        optimizeDeps: {
          entries: browserTests,
          // Prebundle the media loader's dependencies before the browser starts a test and Vite can reload its iframe.
          include: [
            '@be-music/player-browser > @ffmpeg/ffmpeg',
            '@be-music/player-browser > @ffmpeg/util',
            '@be-music/player-browser > pixi.js',
            '@be-music/player-ui-react > @lit/react',
            '@be-music/player-ui-react > react',
            '@be-music/player-ui-react > react-dom/client',
            '@be-music/player-ui-vue > vue',
          ],
        },
        test: {
          name: 'browser',
          include: browserTests,
          // One Node process serves every module to the pages and reads every network event Chromium reports for them,
          // over 100,000 in a run. More pages than it keeps up with leave it seconds behind the browser, and a click or a
          // key waits in that queue: it times out, or goes to the iframe of the file before ("Frame was detached").
          maxWorkers: 2,
          // Vitest runs projects with different `maxWorkers` in groups of their own, this one after the Node projects.
          sequence: { groupOrder: 1 },
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
      {
        extends: true as const,
        test: {
          name: 'regression',
          include: ['test/regression/**/*.test.ts'],
        },
      },
      {
        extends: true as const,
        test: {
          name: 'benchmark-scripts',
          include: [
            'scripts/bench/**/*.test.ts',
            'scripts/cloudflare/**/*.test.ts',
            'scripts/compatibility/**/*.test.ts',
            'scripts/course-checklist/**/*.test.ts',
            'scripts/css/**/*.test.ts',
            'scripts/database/**/*.test.ts',
            'scripts/lint/**/*.test.ts',
            'scripts/performance/**/*.test.ts',
            'scripts/release/**/*.test.ts',
            'scripts/worktree/**/*.test.ts',
          ],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: coverageShard ? [] : ['text', 'text-summary', 'html', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      include: [
        `packages/{${workspacePackages.join(',')},app-play,app-scoreboard}/src/**/*.ts`,
        'packages/app-scoreboard/client/**/*.ts',
        'packages/app-registry/client/**/*.ts',
      ],
      exclude: [
        'packages/**/*.test.ts',
        'packages/app-scoreboard/src/test-support/**',
        'packages/service-auth-client/src/test-support/**',
        'packages/app-scoreboard/src/**/*.generated.ts',
        'packages/app-registry/src/**/*.generated.ts',
        'packages/app-scoreboard/client/**/*.d.ts',
        'packages/*/src/cli.ts',
        'packages/*/src/**/*.d.ts',
        'packages/chart-audio-renderer/src/index.ts',
        'packages/chart-parser/src/index.ts',
        'packages/player-engine/src/index.ts',
        'packages/player-terminal/src/cli.ts',
        'packages/player-terminal/src/tui.ts',
        'packages/player-terminal/src/node/*protocol.ts',
        'packages/player-browser/src/index.ts',
      ],
      thresholds: coverageShard
        ? undefined
        : {
            // Use package-level thresholds so lower-coverage packages don't hide behind unrelated ones.
            'packages/chart-audio-renderer/src/**/*.ts': {
              statements: 65,
              branches: 57,
              functions: 74,
              lines: 66,
            },
            'packages/chart-model/src/**/*.ts': {
              statements: 90,
              branches: 81,
              functions: 93,
              lines: 90,
            },
            'packages/chart-editor/src/**/*.ts': {
              statements: 95,
              branches: 84,
              functions: 95,
              lines: 96,
            },
            'packages/chart-source/src/**/*.ts': {
              statements: 94,
              branches: 91,
              functions: 70,
              lines: 99,
            },
            'packages/chart-parser/src/**/*.ts': {
              statements: 87,
              branches: 76,
              functions: 93,
              lines: 87,
            },
            'packages/player-engine/src/**/*.ts': {
              statements: 59,
              branches: 51,
              functions: 64,
              lines: 59,
            },
            'packages/player-terminal/src/**/*.ts': {
              statements: 59,
              branches: 51,
              functions: 64,
              lines: 59,
            },
            // The components count through their browser tests (`*.browser.test.ts`).
            'packages/player-ui/src/**/*.ts': {
              statements: 87,
              branches: 72,
              functions: 80,
              lines: 90,
            },
            'packages/chart-writer/src/**/*.ts': {
              statements: 87,
              branches: 77,
              functions: 96,
              lines: 86,
            },
            'packages/shared-utils/src/**/*.ts': {
              statements: 96,
              branches: 91,
              functions: 99,
              lines: 96,
            },
          },
    },
  },
  staged: {
    '*': 'vp check --fix',
    // Documentation-only commits skip CI (`[ci skip]`), so the English / Japanese pairs are checked here too.
    '*.md': () => 'node scripts/lint/markdown-pairs.ts',
  },
  fmt: {
    printWidth: 120,
    singleQuote: true,
    ignorePatterns: [
      'node_modules/**',
      'packages/*/node_modules/**',
      'packages/*/dist/**',
      'examples/**',
      'test/fixtures/**',
      'tmp/**',
      // Real-world beatoraja skins are lenient JSON (missing / trailing commas) and the parser tests depend on them
      // staying byte-for-byte as shipped.
      'packages/*/src/__fixtures__/**',
      // Regression snapshots are compared byte-for-byte by `toMatchFileSnapshot`; reformatting them would fail the suite.
      'test/regression/__expected__/**',
      'test/regression/golden-replays/__expected__/**',
      'test/regression/golden-replays/replays/**',
      // So are the engine characterization snapshots.
      'packages/player-engine/src/core/characterization/__expected__/**',
      // Generated by Changesets on every release; reformatting them would churn each version bump.
      '**/CHANGELOG.md',
      // Generated by `build:css`; rewritten whole on every rebuild.
      'packages/app-scoreboard/src/pages/styles.generated.ts',
      'packages/service-web-theme/src/styles.generated.ts',
      'packages/service-web-theme/src/server.generated.ts',
      'packages/player-ui/src/themes/basecoat.generated.ts',
      'packages/app-scoreboard/src/pages/icons.generated.ts',
      'packages/app-scoreboard/src/pages/fonts.generated.ts',
      'packages/app-scoreboard/src/pages/client.generated.ts',
      'packages/app-scoreboard/src/pages/reference.generated.ts',
      'packages/app-registry/src/pages/client.generated.ts',
      // Generated by drizzle-kit, which compares and rewrites them in its own layout.
      'packages/app-scoreboard/migrations/meta/**',
      'packages/app-registry/migrations/meta/**',
      // Written by the Scoreboard's OpenAPI test, which compares it byte for byte.
      'packages/app-scoreboard/openapi.json',
    ],
  },
  lint: {
    env: {
      builtin: true,
    },
    ignorePatterns: [
      'node_modules/**',
      'packages/*/node_modules/**',
      'packages/*/dist/**',
      'examples/**',
      'test/fixtures/**',
      'tmp/**',
      'packages/app-scoreboard/src/pages/styles.generated.ts',
      'packages/service-web-theme/src/styles.generated.ts',
      'packages/service-web-theme/src/server.generated.ts',
      'packages/player-ui/src/themes/basecoat.generated.ts',
      'packages/app-scoreboard/src/pages/icons.generated.ts',
      'packages/app-scoreboard/src/pages/fonts.generated.ts',
      'packages/app-scoreboard/src/pages/client.generated.ts',
      'packages/app-scoreboard/src/pages/reference.generated.ts',
      'packages/app-registry/src/pages/client.generated.ts',
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: [
      {
        name: 'vite-plus',
        specifier: 'vite-plus/oxlint-plugin',
      },
    ],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      // A `default` would take a kind added later without a word, so every `switch` over a union names each of its members.
      // Where the rest really is one case, disable the rule there and say why.
      'typescript/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: false }],
      // A file budget (`scripts/lint/file-size-budget.ts`) does not stop one function from growing to fill its file.
      'max-lines-per-function': ['warn', { max: MAX_FUNCTION_LINES, skipBlankLines: true, skipComments: true }],
    },
    overrides: [
      {
        // `expect(mock.method).toHaveBeenCalled()` reads a `vi.fn()` that never touches `this`; typescript-eslint pairs
        // this rule with a test-aware variant that Oxlint does not ship, so it only applies to non-test sources.
        files: ['**/*.test.ts'],
        rules: {
          'typescript/unbound-method': 'off',
          // A `describe` block is one function however many cases it holds.
          'max-lines-per-function': 'off',
        },
      },
      {
        // A package's benchmark cases register in one list function per entry, one `define` after another.
        files: ['packages/*/scripts/*exports-cases.ts', 'packages/*/e2e/**/*.ts'],
        rules: {
          'max-lines-per-function': 'off',
        },
      },
      {
        files: runtimeNeutralSources,
        rules: {
          'no-restricted-imports': ['error', nodeBuiltinImports],
          'no-restricted-globals': ['error', ...runtimeGlobals],
        },
      },
      {
        files: deterministicJudgeSources,
        rules: {
          'no-restricted-globals': ['error', ...runtimeGlobals, ...clockGlobals],
          'no-restricted-properties': [
            'error',
            {
              object: 'Math',
              property: 'random',
              message: 'Deterministic code takes randomness as an input.',
            },
          ],
        },
      },
      {
        // Every web runtime file starts out as a lower layer; the groups below narrow it.
        files: playerBrowserSources,
        rules: {
          'no-restricted-imports': ['error', lowerLayerImports],
          'no-restricted-globals': ['error', ...webAudioGlobals],
          'no-restricted-properties': ['error', ...webAudioProperties],
        },
      },
      {
        files: engineDriverSources,
        rules: {
          'no-restricted-imports': ['error', engineDriverImports],
        },
      },
      {
        files: webAudioLayerSources,
        rules: {
          'no-restricted-globals': 'off',
          'no-restricted-properties': 'off',
        },
      },
      {
        files: sceneSessionSources,
        rules: {
          'no-restricted-imports': ['error', sceneSessionImports],
        },
      },
      {
        files: familyViewSources,
        rules: {
          'no-restricted-imports': ['error', familyViewImports],
        },
      },
      {
        files: webHostSources,
        rules: {
          'no-restricted-imports': ['error', engineTypeImports],
        },
      },
      {
        files: webPlayerSources,
        rules: {
          'no-restricted-imports': ['error', webPlayerImports],
          'no-restricted-globals': ['error', ...webAudioGlobals],
          'no-restricted-properties': ['error', ...webAudioProperties, directStorageProperty],
        },
      },
      {
        // A test's own storage holds what it likes.
        files: [
          'packages/app-play/src/**/*.test.ts',
          ...Object.keys(directStorageSources).map((file) => `packages/app-play/src/${file}`),
        ],
        rules: {
          'no-restricted-properties': ['error', ...webAudioProperties],
        },
      },
      {
        files: webPlayerServiceSources,
        rules: {
          'no-restricted-imports': ['error', webPlayerServiceImports],
        },
      },
      {
        files: libraryChartFingerprintSources,
        rules: {
          'no-restricted-imports': [
            'error',
            {
              ...webPlayerServiceImports,
              paths: webPlayerServiceImports.paths.filter((path) => path !== libraryChartFingerprintImport),
            },
          ],
        },
      },
      {
        files: ['packages/app-scoreboard/src/**/*.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [
                parserCoreImport,
                {
                  name: engineModule,
                  message: 'The Scoreboard verifies runs through the replay, course, records, and ruleset entries.',
                },
              ],
            },
          ],
        },
      },
      {
        // Tests read fixtures from disk, and the adapters exist to hold the runtime-specific code.
        files: ['**/*.test.ts', ...runtimeAdapterSources],
        rules: {
          'no-restricted-imports': 'off',
          'no-restricted-globals': 'off',
          'no-restricted-properties': 'off',
        },
      },
    ],
  },
});
