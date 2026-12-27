import { createEmptyJSON } from '@be-music/chart-source';
import type { PlayScene, SelectScene } from '@be-music/player-browser/host';
import { createDecideScene, type DecideSceneOptions } from '@be-music/player-browser/host';
import type { LibraryChart } from '@be-music/player-scene-model';
import { expect, test, vi } from 'vite-plus/test';
import type { PlayerScene } from '../../types.ts';
import { SceneRouter } from '../scene-router.ts';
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

test('Escape on the decide screen of an F10 AUTO run goes back to the select screen, not to the next chart', async () => {
  const router = new SceneRouter<PlayerScene, PlayScene, SelectScene>({
    host: { setScene: async () => {} },
    recorder: { finalize: async () => {} },
  });
  const select = {
    identity: { kind: 'select', family: 'built-in' },
    snapshot: () => ({ folderPath: [] }),
    dispose: vi.fn(),
  } as unknown as SelectScene;
  await router.show(select, { role: 'select' });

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

  // The select route's own `showSelect` head and `endAutoPlaylist`, on the real decide route and router.
  const shown = vi.fn();
  const selectRoute = Object.create(SelectRoute.prototype) as SelectRoute;
  const state = selectRoute as unknown as { autoPlaylist: LibraryChart[] };
  state.autoPlaylist = [chartEntry('a'), chartEntry('b'), chartEntry('c')];
  const realShowSelect = SelectRoute.prototype.showSelect;
  const showSelect = async (): Promise<void> => {
    if (state.autoPlaylist.length > 0) return realShowSelect.call(selectRoute);
    shown();
    await router.show(select, { role: 'select' });
  };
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
    showDecide: (chart: LibraryChart, overrides: { autoPlay?: boolean }) => decideRoute.showDecide(chart, overrides),
  });

  // F10: the run starts with its first chart.
  await showSelect();
  await vi.waitFor(() => expect(started).toEqual(['a']));
  await vi.waitFor(() => expect(router.current?.identity.kind).toBe('decide'));

  decides[0]!.on.cancel!();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(started).toEqual(['a']);
  expect(shown).toHaveBeenCalledOnce();
  expect(router.current).toBe(select);
});
