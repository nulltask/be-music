import { createEmptyJSON } from '@be-music/chart-source';
import type { LR2Skin } from '@be-music/skin-lr2';
import type { AudioService } from '@be-music/player-browser/audio';
import { describeChartCollection, type BrowserChartCollection } from '@be-music/player-browser/collection';
import {
  createSelectScene,
  type PlayScene,
  type SelectScene,
  type SelectSceneKit,
  type SelectSceneOptions,
} from '@be-music/player-browser/host';
import type { BeatorajaThemeBundle } from '@be-music/player-browser/skin';
import type { BeatorajaSkinConfig } from '@be-music/skin-beatoraja';
import { parseBeatorajaCourseData } from '@be-music/player-engine/course';
import type { BrowseSnapshot, LibraryChart, LibraryCourse, PlayOptions } from '@be-music/player-scene-model';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { FamilyDispatchState } from '../../family-dispatch.ts';
import { CourseRunService } from '../../services/courses.ts';
import { PlayOptionsService } from '../../services/play-options.ts';
import type { PlayerNavigation, PlayerScene, PlayAppElements } from '../../types.ts';
import type { OptionsDialog } from '../../ui/options/index.ts';
import { SceneRouter } from '../scene-router.ts';
import { SelectRoute, type SelectRouteDeps } from './select.ts';
import { storedChartLevelEdits } from '../../chart-level-edits.ts';
import { flushSharedStores } from '../../shared-store.ts';

vi.mock('@be-music/player-browser/host', () => ({ createSelectScene: vi.fn() }));

type Family = SelectSceneKit['family'];

function chartEntry(id: string): LibraryChart {
  return {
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
  };
}

/** A GRADE course of charts `a` and `b`. */
function course(playable = true): LibraryCourse {
  const definition = parseBeatorajaCourseData({
    name: 'Dan',
    hash: [{ md5: '1'.repeat(32) }, { md5: '2'.repeat(32) }],
    constraint: ['CLASS'],
  })!;
  const b = playable ? { title: 'b', chart: chartEntry('b') } : { title: 'b' };
  return { id: 'dan#0', definition, stages: [{ title: 'a', chart: chartEntry('a') }, b], playable };
}

/** Where the select screen was left, and where a course was started from. */
const AT_FOLDER = { folderPath: ['pack'] } as unknown as BrowseSnapshot;
const AT_COURSE_BAR = { folderPath: ['courses'] } as unknown as BrowseSnapshot;
/** Where the player browsed to after coming back, and where a drop opens what it brought. */
const AT_FIXTURE = { folderPath: ['fixtures'] } as unknown as BrowseSnapshot;
const AT_DROPPED = { folderPath: ['dropped'] } as unknown as BrowseSnapshot;

const BUILT_IN_KIT = { family: 'built-in', skin: { id: 'plain' } } as unknown as SelectSceneKit;
const LR2_SKIN = { barLayout: { slots: [{}] } } as unknown as LR2Skin;
const BEATORAJA_KIT = { family: 'beatoraja', entryPath: 'select/select.json' } as unknown as SelectSceneKit;

/** A select scene as `createSelectScene` makes it: the kit and options it was made with, and what it was told. */
interface FakeSelect {
  readonly identity: { readonly kind: 'select'; readonly family: Family };
  readonly kit: SelectSceneKit;
  readonly options: SelectSceneOptions;
  readonly updateKit: ReturnType<typeof vi.fn<(kit: SelectSceneKit) => void>>;
  readonly setSounds: ReturnType<typeof vi.fn<(sounds: unknown) => void>>;
  readonly setLibrary: ReturnType<typeof vi.fn<(library: BrowserChartCollection) => void>>;
  readonly restore: ReturnType<typeof vi.fn<(snapshot: BrowseSnapshot) => void>>;
  readonly snapshot: ReturnType<typeof vi.fn<() => BrowseSnapshot>>;
  readonly focused: ReturnType<typeof vi.fn<SelectScene['focused']>>;
  readonly dispose: ReturnType<typeof vi.fn<() => void>>;
}

function fakeSelect(kit: SelectSceneKit, options: SelectSceneOptions): FakeSelect {
  return {
    identity: { kind: 'select', family: kit.family },
    kit,
    options,
    updateKit: vi.fn(),
    setSounds: vi.fn(),
    setLibrary: vi.fn(),
    restore: vi.fn(),
    snapshot: vi.fn(() => ({ folderPath: [`left on ${kit.family}`] }) as unknown as BrowseSnapshot),
    focused: vi.fn(() => undefined),
    dispose: vi.fn(),
  };
}

/** The shell's class list, as a set. */
function fakeShell(): { readonly classes: Set<string>; readonly shell: HTMLDivElement } {
  const classes = new Set<string>();
  const classList = {
    add: (name: string) => void classes.add(name),
    remove: (name: string) => void classes.delete(name),
    toggle: (name: string, force?: boolean) => {
      const on = force ?? !classes.has(name);
      if (on) classes.add(name);
      else classes.delete(name);
      return on;
    },
  };
  return { classes, shell: { classList } as unknown as HTMLDivElement };
}

/** The select route on a real scene router over a fake stage, with fake services; `family` picks the family. */
function harness(options: { charts?: LibraryChart[] } = {}) {
  let family: Family = 'built-in';
  const state = (): FamilyDispatchState => ({
    beatorajaTheme:
      family === 'beatoraja' ? ({ theme: { selectSkin: {} } } as unknown as BeatorajaThemeBundle) : undefined,
    selectSkin: family === 'lr2' ? LR2_SKIN : undefined,
    decideSkin: undefined,
    resultSkin: undefined,
    playSkins: {},
    skinFamilyOverride: 'auto',
  });
  const stage: (PlayerScene | undefined)[] = [];
  const router = new SceneRouter<PlayerScene, PlayScene, SelectScene>({
    host: {
      setScene: async (scene) => {
        stage.push(scene);
      },
    },
    recorder: { finalize: async () => {} },
  });
  const made: FakeSelect[] = [];
  vi.mocked(createSelectScene).mockImplementation((kit, sceneOptions) => {
    const scene = fakeSelect(kit, sceneOptions);
    made.push(scene);
    return scene as unknown as SelectScene;
  });
  const { classes, shell } = fakeShell();
  const courses = new CourseRunService();
  const guiState = {
    autoPlay: false,
    gauge: 'GROOVE',
    random1P: 'OFF',
    random2P: 'OFF',
    dpFlip: false,
    autoScratch1P: false,
    autoScratch2P: false,
    sort: 'OFF',
    keysFilter: 'ALL',
    difficultyFilter: 'ALL',
    hiSpeed: 2,
    nonstopPlacement: 'intended',
  };
  const playOptions = new PlayOptionsService({ hiSpeed: 2 }, guiState as unknown as SelectRouteDeps['guiState']);
  const lr2: { selectSkin: LR2Skin | undefined; startingSkin: (skin: LR2Skin) => LR2Skin } = {
    selectSkin: undefined,
    startingSkin: (skin) => skin,
  };
  const deps = {
    router,
    controls: () => ({}),
    sceneSettings: {
      volumes: { read: () => ({ master: 1, key: 1, bgm: 1 }), set: vi.fn() },
      replayAutoSave: { read: () => [], set: vi.fn() },
      savesScore: vi.fn<SelectRouteDeps['sceneSettings']['savesScore']>(() => true),
    },
    showExitMenu: vi.fn(),
    closeWindow: vi.fn(),
    elements: { shell } as Pick<PlayAppElements, 'shell'>,
    library: {
      collection: { sources: [], charts: options.charts ?? [chartEntry('a')], errors: [] } as BrowserChartCollection,
      acrossScreens: (position: BrowseSnapshot) => position,
      reloadCharts: vi.fn(async () => {}),
      titleMissingCourseStages: vi.fn(async () => {}),
      noteRecentChart: vi.fn(),
      explore: { more: vi.fn() } as unknown as SelectRouteDeps['library']['explore'],
      registrySearch: { search: vi.fn() } as unknown as SelectRouteDeps['library']['registrySearch'],
      rivals: { more: vi.fn(() => false), focused: vi.fn() } as unknown as SelectRouteDeps['library']['rivals'],
      unachieved: {
        more: vi.fn(() => false),
        focused: vi.fn(),
      } as unknown as SelectRouteDeps['library']['unachieved'],
      tableCharts: {
        more: vi.fn(() => false),
        lookUp: vi.fn(),
        choiceOf: vi.fn(),
        choose: vi.fn(),
      } as unknown as SelectRouteDeps['library']['tableCharts'],
      kept: {
        noteFavorites: vi.fn(),
        check: vi.fn(),
        retry: vi.fn(() => false),
      } as unknown as SelectRouteDeps['library']['kept'],
      levelEdits: storedChartLevelEdits(),
    },
    records: {
      lookupChartBestRecord: vi.fn<SelectRouteDeps['records']['lookupChartBestRecord']>(() => undefined),
      currentRulesetRecords: vi.fn<SelectRouteDeps['records']['currentRulesetRecords']>(() => new Map()),
      currentDanRanks: vi.fn<SelectRouteDeps['records']['currentDanRanks']>(() => []),
      resolveChartHashes: vi.fn<SelectRouteDeps['records']['resolveChartHashes']>(async () => ({
        md5: 'm',
        sha256: 's',
      })),
    },
    courses,
    courseRoute: {
      startCourse: vi.fn<SelectRouteDeps['courseRoute']['startCourse']>(async () => {}),
    },
    courseMaker: {
      maker: {} as SelectRouteDeps['courseMaker']['maker'],
      panel: undefined,
      addChartToCourseBeingMade: vi.fn<SelectRouteDeps['courseMaker']['addChartToCourseBeingMade']>(() => false),
    },
    familyKits: {
      familyDispatchState: state,
      prepareDecideVideos: vi.fn(),
      selectSoundSet: vi.fn((kitFamily: Family) => ({ selectBGM: { path: `${kitFamily}.ogg` } })),
    },
    lr2,
    beatoraja: {
      loadBeatorajaSelectKit: vi.fn(async () => BEATORAJA_KIT),
      beatorajaSelectKit: undefined as { readonly entryPath: string } | undefined,
      beatorajaKitCaches: { skinConfigs: new Map<string, BeatorajaSkinConfig>() },
      applyBeatorajaSelectSkinConfig: vi.fn(async () => {}),
    },
    builtIn: { builtInKit: BUILT_IN_KIT },
    playOptions,
    guiState,
    audio: {} as AudioService,
    search: { openFromPointer: vi.fn() },
    optionsDialog: {
      refreshPlayOptionControllers: vi.fn(),
      refreshRecordConsequence: vi.fn(() => 'record'),
      scheduleFirstRunResolutionDetect: vi.fn(),
      setGhostAvailability: vi.fn(),
      openKeyConfig: vi.fn(),
      setJudgeRuleset: vi.fn(),
    },
    beatorajaSkinOptions: {
      refreshBeatorajaSelectSkinOptions: vi.fn(),
      refreshLR2SelectSkinOptions: vi.fn(),
      open: vi.fn(),
      clear: vi.fn(),
    },
    playStatusShown: vi.fn(() => false),
    showChartDiagnostics: vi.fn(),
    offerLibraryAdd: vi.fn(),
    offerRegistryCourse: vi.fn(),
    openTableChart: vi.fn(),
    setStatus: vi.fn<SelectRouteDeps['setStatus']>(),
    showChartLoadFailure: vi.fn<SelectRouteDeps['showChartLoadFailure']>(),
    unlockReplayOptions: vi.fn<SelectRouteDeps['unlockReplayOptions']>(),
    rememberHiSpeed: vi.fn<SelectRouteDeps['rememberHiSpeed']>(),
    showDecide: vi.fn<SelectRouteDeps['showDecide']>(async () => {}),
    beginStart: vi.fn<SelectRouteDeps['beginStart']>(() => router.begin()),
    selectShown: vi.fn<SelectRouteDeps['selectShown']>(),
    chartSummaries: { around: vi.fn(), lookup: vi.fn() },
    scoreboardSorts: { available: () => [], wanted: vi.fn() },
    scoreboard: { playerName: 'NAME' },
    replaySlots: { exists: vi.fn(() => [false, false, false, false]), targetOf: vi.fn(() => undefined) },
    replaySlotsPanel: { showSelect: vi.fn() },
    startReplayFromSlot: vi.fn<SelectRouteDeps['startReplayFromSlot']>(() => true),
  };
  const route = new SelectRoute({
    ...deps,
    // The fakes stand in for the services' types.
    beatoraja: deps.beatoraja as unknown as SelectRouteDeps['beatoraja'],
    guiState: deps.guiState as SelectRouteDeps['guiState'],
    optionsDialog: deps.optionsDialog as unknown as OptionsDialog,
    builtIn: deps.builtIn as unknown as SelectRouteDeps['builtIn'],
    familyKits: deps.familyKits as unknown as SelectRouteDeps['familyKits'],
  });
  const setFamily = (next: Family): void => {
    family = next;
    lr2.selectSkin = next === 'lr2' ? LR2_SKIN : undefined;
  };
  return { route, router, deps, made, stage, classes, courses, playOptions, setFamily };
}

/** The navigation a call was handed: the newest one. */
const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

/** The scene the route made last, and what it was made with. */
function lastMade(h: ReturnType<typeof harness>): FakeSelect {
  return h.made.at(-1)!;
}

describe('SelectRoute: the first select screen', () => {
  test.each([
    ['built-in', false],
    ['lr2', true],
    ['beatoraja', true],
  ] as const)('a %s screen reads the Scoreboard’s summaries signed in only: %s', async (family, signedInOnly) => {
    const h = harness();
    h.setFamily(family);
    await h.route.showSelect(h.router.begin());
    const chart = { id: 'a' } as LibraryChart;
    lastMade(h).options.on.around?.([chart], []);
    expect(h.deps.chartSummaries.around).toHaveBeenCalledWith([chart], [], signedInOnly);
  });

  test('it starts from the play options in force, the library and the cursor, with its family’s sounds', async () => {
    const h = harness();
    h.route.lastSelectNavigation = AT_FOLDER;
    h.classes.add('playing');
    await h.route.showSelect(h.router.begin());

    expect(h.made).toHaveLength(1);
    const scene = lastMade(h);
    expect(scene.kit).toBe(BUILT_IN_KIT);
    expect(scene.options.library).toBe(h.deps.library.collection);
    expect(scene.options.browse).toBe(AT_FOLDER);
    expect(scene.options.playOptions).toEqual(h.playOptions.current);
    expect(scene.options.sounds).toEqual({ selectBGM: { path: 'built-in.ogg' } });
    expect(scene.options.audio).toBe(h.deps.audio);
    expect(scene.options.courseMaker).toBe(h.deps.courseMaker.maker);
    expect(scene.options.playerName?.()).toBe('NAME');
    // The decide screen is too short to wait for its videos: they are transcoded from here on.
    expect(h.deps.familyKits.prepareDecideVideos).toHaveBeenCalledOnce();
    // The router shows it as its select scene, and keeps it.
    expect(h.router.current).toBe(scene);
    expect(h.router.select).toBe(scene);
    expect(h.stage).toEqual([scene]);
    expect(h.deps.optionsDialog.scheduleFirstRunResolutionDetect).toHaveBeenCalledOnce();
    expect(h.deps.beatorajaSkinOptions.refreshBeatorajaSelectSkinOptions).not.toHaveBeenCalled();
    expect(h.deps.beatorajaSkinOptions.clear).toHaveBeenCalledOnce();
    expect(h.deps.unlockReplayOptions).toHaveBeenCalledOnce();
    expect([...h.classes]).toEqual(['built-in-select']);
  });

  test('an empty library shows the drop hint on the built-in screen, a beatoraja theme loaded or not', async () => {
    const h = harness({ charts: [] });
    h.setFamily('beatoraja');
    await h.route.showSelect(h.router.begin());
    expect(h.deps.beatoraja.loadBeatorajaSelectKit).not.toHaveBeenCalled();
    expect(lastMade(h).kit).toBe(BUILT_IN_KIT);
    expect(h.classes.has('no-chart')).toBe(true);
    expect(h.classes.has('built-in-select')).toBe(true);
  });

  test('an LR2 theme’s select skin draws it, with the LR2 theme’s sounds', async () => {
    const h = harness();
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).kit).toEqual({ family: 'lr2', skin: LR2_SKIN });
    expect(h.deps.beatorajaSkinOptions.refreshLR2SelectSkinOptions).toHaveBeenCalledOnce();
    expect(lastMade(h).options.sounds).toEqual({ selectBGM: { path: 'lr2.ogg' } });
  });

  test('the status line goes back to the library when it described a play or result', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    expect(h.deps.setStatus).not.toHaveBeenCalled();
    h.deps.playStatusShown.mockReturnValue(true);
    await h.route.showSelect(h.router.begin());
    expect(h.deps.setStatus).toHaveBeenCalledWith(describeChartCollection(h.deps.library.collection));
  });

  test('a newer navigation begun before it shows disposes it, and the screen does nothing more', async () => {
    const h = harness();
    const showing = h.route.showSelect(h.router.begin());
    h.router.begin();
    await showing;
    expect(lastMade(h).dispose).toHaveBeenCalledOnce();
    expect(h.router.select).toBeUndefined();
    expect(h.stage).toEqual([]);
    expect(h.deps.optionsDialog.scheduleFirstRunResolutionDetect).not.toHaveBeenCalled();
  });
});

describe('SelectRoute: coming back to the select screen', () => {
  test('the kept screen takes the latest skin, sounds and library before it shows again, then the cursor', async () => {
    const h = harness();
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    const scene = lastMade(h);
    // A play took the stage; the router kept the select scene off it.
    await h.router.begin().leave();
    h.route.lastSelectNavigation = AT_FOLDER;
    const shownBefore = h.stage.length;

    await h.route.showSelect(h.router.begin());
    expect(h.made).toHaveLength(1);
    expect(scene.dispose).not.toHaveBeenCalled();
    expect(h.router.current).toBe(scene);
    expect(h.stage.slice(shownBefore)).toEqual([scene]);
    expect(scene.updateKit).toHaveBeenCalledWith({ family: 'lr2', skin: LR2_SKIN });
    expect(scene.setSounds).toHaveBeenCalledWith({ selectBGM: { path: 'lr2.ogg' } });
    expect(scene.setLibrary).toHaveBeenCalledWith(h.deps.library.collection);
    expect(scene.restore).toHaveBeenCalledWith(AT_FOLDER);
    // The skin and sounds go on before it enters (its BGM starts as it enters), the cursor once it is up.
    const takes = Math.max(
      ...[scene.updateKit, scene.setSounds, scene.setLibrary].map((fn) => fn.mock.invocationCallOrder[0]!),
    );
    expect(takes).toBeLessThan(scene.restore.mock.invocationCallOrder[0]!);
    expect(h.deps.optionsDialog.scheduleFirstRunResolutionDetect).toHaveBeenCalledOnce();
  });

  test('the built-in screen keeps its own kit on a return', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).updateKit).not.toHaveBeenCalled();
    expect(lastMade(h).setSounds).toHaveBeenCalledOnce();
  });

  test('back from a course, the cursor returns to the course bar it was started from, once', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    h.route.lastSelectNavigation = AT_FOLDER;
    h.courses.leaveSelect(AT_COURSE_BAR);
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).restore).toHaveBeenLastCalledWith(AT_COURSE_BAR);
    // Neither the route nor the course run holds on to it: the screen's own cursor is the place from now on.
    expect(h.route.lastSelectNavigation).toBeUndefined();
    expect(h.courses.takeReturnNavigation()).toBeUndefined();
  });

  test('a course still running as the select screen shows is over, and the cursor returns to its bar', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    h.courses.leaveSelect(AT_COURSE_BAR);
    h.courses.beginRun(course());
    // A stage that did not load goes back to the select screen within the run.
    await h.route.showSelect(h.router.begin({ continuesRun: true }));
    expect(h.courses.active).toBeUndefined();
    expect(lastMade(h).restore).toHaveBeenLastCalledWith(AT_COURSE_BAR);
  });

  test('another family drops the kept screen and makes the next one, carrying the cursor across', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const builtIn = lastMade(h);
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    expect(builtIn.dispose).toHaveBeenCalledOnce();
    const lr2 = lastMade(h);
    expect(lr2).not.toBe(builtIn);
    expect(lr2.kit).toEqual({ family: 'lr2', skin: LR2_SKIN });
    expect(lr2.options.browse).toEqual({ folderPath: ['left on built-in'] });
    expect(h.router.select).toBe(lr2);
    expect(h.router.current).toBe(lr2);
  });

  test('another family’s screen does not take a sort only the built-in screen has', async () => {
    const h = harness();
    h.deps.playOptions.update({ sort: 'RANK' });
    await h.route.showSelect(h.router.begin());
    expect(h.made[0]!.options.playOptions!.sort).toBe('RANK');
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    expect(h.made[1]!.options.playOptions!.sort).toBe('OFF');
    expect(h.deps.guiState.sort).toBe('OFF');
  });

  test('a cursor kept already wins over the dropped screen’s own', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    h.route.lastSelectNavigation = AT_FOLDER;
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).options.browse).toBe(AT_FOLDER);
  });

  test('the cursor kept for a return is taken once: the next showing leaves the screen’s own cursor alone', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const scene = lastMade(h);
    // A play started on the folder and came back to it.
    h.route.lastSelectNavigation = AT_FOLDER;
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    expect(scene.restore).toHaveBeenCalledExactlyOnceWith(AT_FOLDER);
    expect(h.route.lastSelectNavigation).toBeUndefined();
    // Files loading take the screen off the stage and bring it back, the cursor where the player left it.
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    expect(scene.restore).toHaveBeenCalledOnce();
  });

  test('after a play, another family’s screen opens on the cursor as it is now, not where the play started', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const builtIn = lastMade(h);
    h.route.lastSelectNavigation = AT_FOLDER;
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    // The player browses on, then a theme of another family is dropped.
    builtIn.snapshot.mockReturnValue(AT_FIXTURE);
    h.setFamily('beatoraja');
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).kit).toBe(BEATORAJA_KIT);
    expect(lastMade(h).options.browse).toBe(AT_FIXTURE);
  });

  test('after a course, another family’s screen opens on the cursor as it is now, not on the course bar', async () => {
    const h = harness();
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    const lr2 = lastMade(h);
    // A course started on its bar and was given up.
    h.courses.leaveSelect(AT_COURSE_BAR);
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    expect(lr2.restore).toHaveBeenLastCalledWith(AT_COURSE_BAR);
    lr2.snapshot.mockReturnValue(AT_FIXTURE);
    h.setFamily('beatoraja');
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).options.browse).toBe(AT_FIXTURE);
  });

  test('after a return, what a drop brought still wins over the cursor when another family takes the screen over', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    h.route.lastSelectNavigation = AT_FOLDER;
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    // A drop of charts and another family's theme opens what it brought (`LibraryService` → `browseTo`).
    h.route.lastSelectNavigation = AT_DROPPED;
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).options.browse).toBe(AT_DROPPED);
    expect(h.route.lastSelectNavigation).toBeUndefined();
  });

  test('back from a course as another family takes the screen over, the new screen opens on the course bar', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    h.courses.leaveSelect(AT_COURSE_BAR);
    await h.router.begin().leave();
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).options.browse).toBe(AT_COURSE_BAR);
  });

  test('a beatoraja theme’s select entry goes onto the kept screen on every return, and its skin options follow', async () => {
    const h = harness();
    h.setFamily('beatoraja');
    await h.route.showSelect(h.router.begin());
    const scene = lastMade(h);
    expect(scene.kit).toBe(BEATORAJA_KIT);
    expect(scene.options.sounds).toEqual({ selectBGM: { path: 'beatoraja.ogg' } });
    expect(h.deps.beatorajaSkinOptions.refreshBeatorajaSelectSkinOptions).toHaveBeenCalledOnce();

    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    // The theme service hands the entry it loaded once again (its kit cache); the route takes no other.
    expect(h.deps.beatoraja.loadBeatorajaSelectKit).toHaveBeenCalledTimes(2);
    expect(h.made).toHaveLength(1);
    expect(scene.updateKit).toHaveBeenCalledWith(BEATORAJA_KIT);
    expect(h.deps.beatorajaSkinOptions.refreshBeatorajaSelectSkinOptions).toHaveBeenCalledTimes(2);
    // A re-list while the screen is up (a course table imported) goes on with the skin it draws.
    await h.route.showSelect(h.router.begin());
    expect(h.deps.beatoraja.loadBeatorajaSelectKit.mock.calls).toEqual([[false], [false], [true]]);
  });
});

describe('SelectRoute: dropping the screen for another skin system or LR2 theme', () => {
  test('the next screen opens on the cursor as it is now, not where the last play started', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const builtIn = lastMade(h);
    h.route.lastSelectNavigation = AT_FOLDER;
    await h.router.begin().leave();
    await h.route.showSelect(h.router.begin());
    // The player browses on, then picks another skin system in the Options dialog.
    builtIn.snapshot.mockReturnValue(AT_FIXTURE);
    await h.route.dropSelect();
    expect(builtIn.dispose).toHaveBeenCalledOnce();
    expect(h.router.select).toBeUndefined();
    h.setFamily('lr2');
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).options.browse).toBe(AT_FIXTURE);
  });

  test('a place a drop or a course has put the cursor already wins over the dropped screen’s own', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    h.route.lastSelectNavigation = AT_DROPPED;
    await h.route.dropSelect();
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).options.browse).toBe(AT_DROPPED);
  });

  test('with no screen up, it keeps only what it had', async () => {
    const h = harness();
    await h.route.dropSelect();
    expect(h.route.lastSelectNavigation).toBeUndefined();
    h.route.lastSelectNavigation = AT_DROPPED;
    await h.route.dropSelect();
    expect(h.route.lastSelectNavigation).toBe(AT_DROPPED);
  });
});

describe('SelectRoute: what the screen tells the app', () => {
  test('chart warnings follow focus and clear on non-chart entries', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { focus } = lastMade(h).options.on;
    const chart = chartEntry('a');
    focus?.({ kind: 'chart', chart });
    expect(h.deps.showChartDiagnostics).toHaveBeenLastCalledWith(chart.chart, chart.chartPath);
    focus?.(undefined);
    expect(h.deps.showChartDiagnostics).toHaveBeenLastCalledWith(undefined, undefined);
  });

  test('the add-to-library offer follows the chart under the cursor', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { focus } = lastMade(h).options.on;
    const chart = chartEntry('a');
    focus?.({ kind: 'chart', chart });
    expect(h.deps.offerLibraryAdd).toHaveBeenLastCalledWith(chart);
    focus?.(undefined);
    expect(h.deps.offerLibraryAdd).toHaveBeenLastCalledWith(undefined);
  });

  test("the built-in screen's search is sent to the Registry search", async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    lastMade(h).options.on.searched?.('freedom');
    expect(h.deps.library.registrySearch.search).toHaveBeenLastCalledWith('freedom');
  });

  test('the Registry course panel follows the course under the cursor', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { focus } = lastMade(h).options.on;
    const saved = course();
    focus?.({ kind: 'course', course: saved });
    expect(h.deps.offerRegistryCourse).toHaveBeenLastCalledWith(saved);
    expect(h.deps.offerLibraryAdd).toHaveBeenLastCalledWith(undefined);
    focus?.({ kind: 'chart', chart: chartEntry('a') });
    expect(h.deps.offerRegistryCourse).toHaveBeenLastCalledWith(undefined);
  });

  test("a difficulty table's chart the library lacks is looked up on focus and offers its choice when decided", async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { on } = lastMade(h).options;
    const { tableCharts } = h.deps.library;
    const looking = { ...chartEntry('t'), availability: 'looking' as const };
    on.focus?.({ kind: 'chart', chart: looking });
    expect(tableCharts.lookUp).toHaveBeenCalledWith(looking);
    expect(on.start({ kind: 'chart', chart: looking }, { autoPlay: false })).toBe(false);
    expect(h.deps.openTableChart).not.toHaveBeenCalled();
    const choice = { song: { level: '1', md5: 'a'.repeat(32) }, entries: [] };
    vi.mocked(tableCharts.choiceOf).mockReturnValue(choice);
    const candidates = { ...looking, availability: 'candidates' as const };
    expect(on.start({ kind: 'chart', chart: candidates }, { autoPlay: false })).toBe(false);
    expect(h.deps.openTableChart).toHaveBeenCalledWith(choice, expect.any(Function));
    // A table folder's song list goes to the tables; any other id to the Registry's newest releases.
    vi.mocked(tableCharts.more).mockReturnValueOnce(true);
    on.more?.('table-songs:https://example.com/t');
    on.more?.('registry-newest');
    expect(h.deps.library.explore.more).toHaveBeenCalledTimes(1);
    expect(h.deps.library.explore.more).toHaveBeenCalledWith('registry-newest');
  });

  test('a chart played lately that can no longer be reached says so and does not start', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const gone = { ...chartEntry('gone'), title: 'Gone Song', availability: 'unavailable' as const };
    expect(lastMade(h).options.on.start({ kind: 'chart', chart: gone }, { autoPlay: false })).toBe(false);
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Gone Song: The folder it was played from is not open');
    expect(h.deps.showChartLoadFailure).not.toHaveBeenCalled();
    expect(h.deps.library.noteRecentChart).not.toHaveBeenCalled();
  });

  test('a Registry chart that turned out gone as it was picked says why in the dialog', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const chart: LibraryChart = { ...chartEntry('gone'), availability: 'unavailable', unavailableReason: 'not-found' };
    expect(lastMade(h).options.on.start({ kind: 'chart', chart }, { autoPlay: false })).toBe(false);
    expect(h.deps.showChartLoadFailure).toHaveBeenCalledWith({ kind: 'not-found' });
  });

  test('a chart out of reach is tried again: it starts once it can be read, not while it is looked up', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { on } = lastMade(h).options;
    const chart: LibraryChart = { ...chartEntry('far'), availability: 'unavailable', unavailableReason: 'unreachable' };
    expect(on.start({ kind: 'chart', chart }, { autoPlay: false })).toBe(false);
    expect(h.deps.library.kept.retry).toHaveBeenCalledWith(chart);
    expect(h.deps.library.noteRecentChart).not.toHaveBeenCalled();
    vi.mocked(h.deps.library.kept.retry).mockImplementation((row) => {
      row.availability = 'online';
      delete row.unavailableReason;
      return true;
    });
    expect(on.start({ kind: 'chart', chart }, { autoPlay: false })).toBe(true);
    expect(h.deps.library.noteRecentChart).toHaveBeenCalledWith(chart);
  });

  test('a focused course asks the library to title the stages it is missing; a chart does not', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { focus } = lastMade(h).options.on;
    focus?.({ kind: 'chart', chart: chartEntry('a') });
    expect(h.deps.library.titleMissingCourseStages).not.toHaveBeenCalled();
    const course = { id: 'Table#0', stages: [{ title: 'course 1' }], playable: false } as unknown as LibraryCourse;
    focus?.({ kind: 'course', course });
    expect(h.deps.library.titleMissingCourseStages).toHaveBeenCalledWith(course);
  });

  test('a chart started goes to its decide screen, with AUTO only from the skin’s AUTO', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { start } = lastMade(h).options.on;
    expect(start({ kind: 'chart', chart: chartEntry('a') }, { autoPlay: true })).toBe(true);
    expect(h.deps.showDecide).toHaveBeenLastCalledWith(CURRENT, chartEntry('a'), { autoPlay: true });
    expect(start({ kind: 'chart', chart: chartEntry('b') }, { autoPlay: false })).toBe(true);
    expect(h.deps.showDecide).toHaveBeenLastCalledWith(CURRENT, chartEntry('b'), {});
  });

  test('while a course is being made, a chart started joins it and plays nothing', async () => {
    const h = harness();
    h.deps.courseMaker.addChartToCourseBeingMade.mockReturnValue(true);
    await h.route.showSelect(h.router.begin());
    expect(lastMade(h).options.on.start({ kind: 'chart', chart: chartEntry('a') }, { autoPlay: false })).toBe(false);
    expect(h.deps.courseMaker.addChartToCourseBeingMade).toHaveBeenCalledWith(chartEntry('a'));
    expect(h.deps.showDecide).not.toHaveBeenCalled();
  });

  test('a course bar goes to the course route, and starts a play only when it is playable', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { start } = lastMade(h).options.on;
    const playable = course();
    expect(start({ kind: 'course', course: playable }, { autoPlay: true })).toBe(true);
    expect(h.deps.courseRoute.startCourse).toHaveBeenLastCalledWith(CURRENT, playable, { autoPlay: true });
    const missing = course(false);
    expect(start({ kind: 'course', course: missing }, { autoPlay: false })).toBe(false);
    expect(h.deps.courseRoute.startCourse).toHaveBeenLastCalledWith(CURRENT, missing, {});
    expect(h.deps.showDecide).not.toHaveBeenCalled();
  });

  test('its play option edits go to the play options in force and the Options dialog; a new hi-speed is remembered', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const edit = (changes: Partial<PlayOptions>): void =>
      lastMade(h).options.on.playOptions!({ ...h.playOptions.current, ...changes });

    edit({ autoPlay: true, hsFix: 'MAXBPM' });
    expect(h.playOptions.current).toMatchObject({ autoPlay: true, hsFix: 'MAXBPM' });
    expect(h.deps.guiState.autoPlay).toBe(true);
    expect(h.deps.rememberHiSpeed).not.toHaveBeenCalled();
    expect(h.deps.optionsDialog.refreshPlayOptionControllers).toHaveBeenCalledOnce();

    edit({ hiSpeed: 3.5 });
    expect(h.deps.rememberHiSpeed).toHaveBeenCalledWith(3.5, 'select');

    // The status line says what the options do to the record when that changes, and not otherwise.
    expect(h.deps.setStatus).not.toHaveBeenCalledWith('record');
    vi.mocked(h.deps.optionsDialog.refreshRecordConsequence).mockReturnValue('LIGHT ASSIST');
    edit({ autoScratch1P: true });
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('LIGHT ASSIST');
    const calls = vi.mocked(h.deps.setStatus).mock.calls.length;
    edit({ hiSpeed: 4 });
    expect(vi.mocked(h.deps.setStatus).mock.calls.length).toBe(calls);
  });

  test('it takes the settings a skin’s own controls change, and KEY CONFIG opens the Options dialog there', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { options } = lastMade(h);
    expect(options).toMatchObject({
      volumes: h.deps.sceneSettings.volumes,
      replayAutoSave: h.deps.sceneSettings.replayAutoSave,
    });
    vi.mocked(h.deps.sceneSettings.savesScore).mockReturnValue(false);
    expect(options.savesScore!()).toBe(false);
    options.on.keyConfig!();
    expect(h.deps.optionsDialog.openKeyConfig).toHaveBeenCalledOnce();
  });

  test('a skin’s own option controls offer what the Options dialog does, and its ruleset goes through the dialog', async () => {
    const h = harness();
    Object.assign(h.deps.guiState, { judgeRuleset: 'lr2', showAllOptions: false });
    await h.route.showSelect(h.router.begin());
    const { options } = lastMade(h);
    const ruleset = options.judgeRuleset!;
    expect(ruleset.read()).toEqual({ selected: 'lr2', choices: ['lr2', 'beatoraja', 'dx'], default: 'lr2' });
    const common = options.playOptionChoices!().gauge1P!;
    Object.assign(h.deps.guiState, { showAllOptions: true });
    expect(ruleset.read().choices).toContain('plugout');
    expect(options.playOptionChoices!().gauge1P!.length).toBeGreaterThan(common.length);

    vi.mocked(h.deps.optionsDialog.refreshRecordConsequence).mockReturnValue('NOT SAVED');
    ruleset.set('beatoraja');
    expect(h.deps.optionsDialog.setJudgeRuleset).toHaveBeenCalledWith('beatoraja');
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('NOT SAVED');
  });

  test('Escape at the root asks first, and staying keeps the screen', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const scene = lastMade(h);
    scene.options.on.exitMenu!();
    expect(h.deps.showExitMenu).toHaveBeenCalledOnce();
    vi.mocked(h.deps.showExitMenu).mock.calls[0]![0]('cancel');
    expect(h.classes.has('no-chart')).toBe(false);
    expect(h.router.select).toBe(scene);
  });

  test('confirming exit closes the window without returning to the drop screen', async () => {
    const h = harness();
    h.setFamily('beatoraja');
    await h.route.showSelect(h.router.begin());
    const scene = lastMade(h);
    h.route.lastSelectNavigation = AT_FOLDER;
    scene.options.on.exitMenu!();
    vi.mocked(h.deps.showExitMenu).mock.calls[0]![0]('leave');
    expect(h.deps.closeWindow).toHaveBeenCalledOnce();
    expect(h.classes.has('no-chart')).toBe(false);
    expect(h.route.lastSelectNavigation).toBe(AT_FOLDER);
    expect(h.deps.beatorajaSkinOptions.clear).not.toHaveBeenCalled();
    expect(scene.dispose).not.toHaveBeenCalled();
    expect(h.router.select).toBe(scene);
    expect(h.router.current).toBe(scene);
  });

  test('a beatoraja skin’s JUDGE TIMING keeps its options for the entry and loads it again with them', async () => {
    const h = harness();
    h.setFamily('beatoraja');
    await h.route.showSelect(h.router.begin());
    const config = { offset: { 1: { x: 0 } } } as unknown as BeatorajaSkinConfig;
    const { skinConfigChange } = lastMade(h).options.on as { skinConfigChange(config: BeatorajaSkinConfig): void };

    skinConfigChange(config);
    expect(h.deps.beatoraja.applyBeatorajaSelectSkinConfig).not.toHaveBeenCalled();

    h.deps.beatoraja.beatorajaSelectKit = { entryPath: 'select/select.json' };
    skinConfigChange(config);
    expect(h.deps.beatoraja.beatorajaKitCaches.skinConfigs.get('select/select.json')).toBe(config);
    expect(h.deps.beatoraja.applyBeatorajaSelectSkinConfig).toHaveBeenCalledWith('select/select.json', config);
  });

  test('a skin’s own button for its options opens their panel', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    lastMade(h).options.on.skinConfig?.();
    expect(h.deps.beatorajaSkinOptions.open).toHaveBeenCalledOnce();
  });

  test('its bars show the records of the judge ruleset in force, and a skin’s search box opens the search field', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { records, on } = lastMade(h).options;
    records!.chart(chartEntry('a'));
    expect(h.deps.records.lookupChartBestRecord).toHaveBeenCalledWith(chartEntry('a'));
    expect(records!.course(course())).toBeUndefined();
    expect(h.deps.records.currentRulesetRecords).toHaveBeenCalled();
    expect(records!.danRanks!()).toEqual([]);
    expect(h.deps.records.currentDanRanks).toHaveBeenCalled();
    on.search!();
    expect(h.deps.search.openFromPointer).toHaveBeenCalledOnce();
  });
});

describe('the folder reload', () => {
  test('the select screen’s reload key reads the library again', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    lastMade(h).options.on.reload!();
    expect(h.deps.library.reloadCharts).toHaveBeenCalledOnce();
  });
});

describe('LR2’s held keys on the select screen', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('key 4 held opens the chart’s ranking on the Scoreboard', async () => {
    const open = vi.fn();
    vi.stubGlobal('window', { open });
    vi.stubGlobal('location', { hostname: 'play.be-music.app' });
    const h = harness();
    await h.route.showSelect(h.router.begin());
    lastMade(h).options.on.ranking!(chartEntry('a'));
    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/scoreboard\.be-music\.app\/charts\//u),
      '_blank',
      'noopener',
    );
  });

  test('F3 + an arrow keeps the chart’s own level and gives the screen the library again', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    });
    const chart = chartEntry('a');
    const h = harness({ charts: [chart] });
    await h.route.showSelect(h.router.begin());
    const scene = lastMade(h);
    scene.options.on.levelEdit!(chart, 'level', 1);
    expect(chart.playLevel).toBe(Number(String(chartEntry('a').playLevel ?? 0).match(/\d+/u)?.[0] ?? 0) + 1);
    flushSharedStores();
    expect(values.size).toBe(1);
    expect(scene.setLibrary).toHaveBeenCalledWith(h.deps.library.collection);
  });
});

describe('beatoraja’s extra keys on the select screen', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('Ctrl+F3 copies the chart’s MD5 and Ctrl+Shift+F3 its SHA-256', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const { on } = lastMade(h).options;
    on.copyChartHash!(chartEntry('a'), 'md5');
    on.copyChartHash!(chartEntry('a'), 'sha256');
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls).toEqual([['m'], ['s']]);
  });

  test('F10 plays the folder’s charts in AUTO, one where each play leads on, until the select screen shows', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const [a, b, c] = [chartEntry('a'), chartEntry('b'), chartEntry('c')];
    lastMade(h).options.on.autoplayFolder!([a, b, c]);
    expect(h.deps.showDecide).toHaveBeenLastCalledWith(CURRENT, a, { autoPlay: true });
    await h.route.goOn(h.router.begin({ continuesRun: true }));
    expect(h.deps.showDecide).toHaveBeenLastCalledWith(CURRENT, b, { autoPlay: true });
    // A play given up, or a drop: the select screen it opens is the end of the run, whatever charts were left.
    await h.route.showSelect(h.router.begin({ continuesRun: true }));
    expect(h.router.current).toBe(lastMade(h));
    await h.route.goOn(h.router.begin({ continuesRun: true }));
    expect(h.deps.showDecide).toHaveBeenCalledTimes(2);
  });
});

describe('SelectRoute: a showing a newer start overtakes', () => {
  test('a beatoraja skin that loads after another chart was started does not take the stage from it', async () => {
    const h = harness();
    h.setFamily('beatoraja');
    let load!: () => void;
    const loading = new Promise<void>((resolve) => (load = resolve));
    h.deps.beatoraja.loadBeatorajaSelectKit.mockImplementationOnce(async () => {
      await loading;
      return BEATORAJA_KIT;
    });
    const showing = h.route.showSelect(h.router.begin());
    h.router.begin();
    load();
    await showing;
    expect(h.made).toHaveLength(0);
    expect(h.stage).toEqual([]);
    expect(h.deps.selectShown).not.toHaveBeenCalled();
  });

  test('where a play leads is left alone once something newer began: no chart of the folder is taken for it', async () => {
    const h = harness();
    h.courses.startFolder([chartEntry('a')]);
    const over = h.router.begin({ continuesRun: true });
    h.router.begin({ continuesRun: true });
    await h.route.goOn(over);
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    expect(h.courses.takeFolderChart()?.id).toBe('a');
  });

  test('says when the select screen is up, made or kept, and not for one a newer navigation replaced', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    expect(h.deps.selectShown).toHaveBeenCalledTimes(1);
    await h.route.showSelect(h.router.begin());
    expect(h.deps.selectShown).toHaveBeenCalledTimes(2);
    const stale = h.router.begin();
    h.router.begin();
    await h.route.showSelect(stale);
    expect(h.deps.selectShown).toHaveBeenCalledTimes(2);
  });

  test('a chart started plays on the navigation its pick began, and says nothing of the pick’s own', async () => {
    const h = harness();
    await h.route.showSelect(h.router.begin());
    const picked = h.router.begin();
    h.deps.beginStart.mockReturnValueOnce(picked);
    lastMade(h).options.on.start({ kind: 'chart', chart: chartEntry('a') }, { autoPlay: false });
    expect(h.deps.beginStart).toHaveBeenCalledWith(chartEntry('a'), {});
    expect(h.deps.showDecide.mock.calls[0]![0]).toBe(picked);
    expect(picked.current).toBe(true);
  });
});
