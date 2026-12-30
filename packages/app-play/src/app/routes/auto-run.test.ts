import { createEmptyJSON } from '@be-music/chart-source';
import type { SelectScene } from '@be-music/player-browser/host';
import { createDecideScene, type DecideSceneOptions } from '@be-music/player-browser/host';
import type { LibraryChart } from '@be-music/player-scene-model';
import { expect, test, vi } from 'vite-plus/test';
import { CourseRunService } from '../../services/courses.ts';
import type { PlayerNavigation } from '../../types.ts';
import { stagelessRouter } from '../test-support.ts';
import { DecideRoute, type DecideRouteDeps } from './decide.ts';
import { SelectRoute } from './select.ts';

vi.mock('@be-music/player-browser/host', () => ({ createDecideScene: vi.fn(), createSelectScene: vi.fn() }));
vi.mock('../../recording-controller.ts', () => ({ startAutomaticRecording: vi.fn() }));

const chartEntry = (id: string): LibraryChart => ({
  id,
  sourceId: 'drop1',
  sourceLabel: 'pack',
  sourceKind: 'directory',
  chartPath: `${id}.bms`,
  directoryLabel: 'pack',
  fileLabel: `${id}.bms`,
  title: id,
  artist: 'artist',
  totalNotes: 10,
  chart: createEmptyJSON('bms'),
});

/** The select route's own `goOn`, on the real decide route, router and run, with a folder of `a`, `b` and `c` started. */
async function folderRun() {
  const courses = new CourseRunService();
  const router = stagelessRouter(() => void courses.endRun());
  const select = {
    identity: { kind: 'select', family: 'built-in' },
    snapshot: () => ({ folderPath: [] }),
    dispose: vi.fn(),
  } as unknown as SelectScene;
  await router.begin().show(select, { role: 'select' });

  const started: string[] = [];
  const decides: DecideSceneOptions[] = [];
  vi.mocked(createDecideScene).mockImplementation((_kit, options) => {
    decides.push(options);
    started.push(options.chart.id);
    return {
      identity: { kind: 'decide', family: 'built-in' },
      resolved: { chart: options.chart.chart, draws: [] },
      dispose: vi.fn(),
    } as unknown as ReturnType<typeof createDecideScene>;
  });
  /** The select screen, which ends the run as `SelectRoute.showSelect` does. */
  const shown = vi.fn();
  const showSelect = async (navigation: PlayerNavigation): Promise<void> => {
    if (!navigation.current) return;
    courses.endRun();
    shown();
    await navigation.show(select, { role: 'select' });
  };
  const selectRoute = Object.create(SelectRoute.prototype) as SelectRoute;
  const deps = {
    router,
    controls: () => ({}),
    sceneSettings: { volumes: { read: () => ({ master: 1, key: 1, bgm: 1 }), set: vi.fn() }, savesScore: () => true },
    selectRoute,
    elements: { shell: { classList: { add: () => {} } } },
    library: {
      needsRegistryChart: () => false,
      loadRegistryChart: async () => undefined,
      collection: { sources: [], charts: [], errors: [] },
    },
    records: { resolveChartHashes: async () => undefined },
    familyKits: {
      familyDispatchState: () => ({ playSkins: {}, skinFamilyOverride: 'auto' }),
      playsOnBeatoraja: () => false,
      decideKitFor: async () => ({ family: 'built-in' }),
      resolvePlayKit: async () => ({ kit: { family: 'built-in' } }),
    },
    beatoraja: { beatorajaThemeBGM: {} },
    playOptions: { current: { practice: false } },
    guiState: { autoPlay: false, tempoEnabled: false, tempoPercent: 0, tempoPitchMode: 'pitch' },
    audio: {},
    beatorajaSkinOptions: { refreshBeatorajaPlaySkinOptions: vi.fn() },
    lastPlay: () => undefined,
    recordingDeps: () => ({}),
    setRecordingFilenameBase: vi.fn(),
    showChartDiagnostics: vi.fn(),
    setStatus: vi.fn(),
    setPlayStatus: vi.fn(),
    lockReplayOptionsForPlay: vi.fn(),
    showSelect,
    showChartLoadFailure: vi.fn(),
    playChart: vi.fn(async () => {}),
    chartFacts: () => ({ siblings: [], readme: false, replayExists: false }),
    scoreboard: { playerName: undefined },
    buildPlayScene: () => ({
      identity: { kind: 'play', family: 'built-in' },
      prepare: () => new Promise<void>(() => {}),
      start: vi.fn(),
      getTempo: () => 1,
      dispose: vi.fn(),
    }),
    latchPlay: vi.fn(),
  } as unknown as DecideRouteDeps;
  const decideRoute = new DecideRoute(deps);
  Object.assign(selectRoute, {
    courses,
    showSelect,
    showDecide: (navigation: PlayerNavigation, chart: LibraryChart, overrides: { autoPlay?: boolean }) =>
      decideRoute.showDecide(navigation, chart, overrides),
  });

  // F10: the run starts with its first chart.
  const start = router.begin();
  courses.startFolder([chartEntry('a'), chartEntry('b'), chartEntry('c')]);
  await selectRoute.goOn(start);
  await vi.waitFor(() => expect(router.current?.identity.kind).toBe('decide'));
  expect(started).toEqual(['a']);
  return { router, select, selectRoute, showSelect, shown, started, decides };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

test('Escape on the decide screen of an F10 AUTO run goes back to the select screen, not to the next chart', async () => {
  const run = await folderRun();
  run.decides[0]!.on.cancel!();
  await settle();
  expect(run.started).toEqual(['a']);
  expect(run.shown).toHaveBeenCalledOnce();
  expect(run.router.current).toBe(run.select);
});

test('a play of an F10 AUTO run leads to the next chart, and the last one to the select screen', async () => {
  const run = await folderRun();
  for (const played of [
    ['a', 'b'],
    ['a', 'b', 'c'],
  ]) {
    await run.selectRoute.goOn(run.router.begin({ continuesRun: true }));
    expect(run.started).toEqual(played);
  }
  expect(run.shown).not.toHaveBeenCalled();
  await run.selectRoute.goOn(run.router.begin({ continuesRun: true }));
  expect(run.router.current).toBe(run.select);
});

test('files dropped during an F10 AUTO run end it: the select screen lists them, and no further chart starts', async () => {
  const run = await folderRun();
  // What the library asks for once it has read them.
  await run.showSelect(run.router.begin());
  await run.selectRoute.goOn(run.router.begin({ continuesRun: true }));
  await settle();
  expect(run.started).toEqual(['a']);
  expect(run.router.current).toBe(run.select);
});
