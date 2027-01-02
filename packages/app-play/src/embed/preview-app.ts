import { html, nothing, render, type TemplateResult } from 'lit';
// The embed's preview player: loads the `?track=` archive (or the `?release=` Registry release, or every release of a
// `?catalog=` / `?package=` Registry catalog), lists its charts when it has several, and plays the one
// picked from the preview skin, with video controls: in AUTO, or played by the viewer with `?mode=play` or the AUTO checkbox cleared
// (before or during the play). `?course=` selects an LR2 / beatoraja course file;
// staged courses advance automatically, NONSTOP courses use the shared stitching pipeline. `?chart=` naming a chart
// (`findEmbedChart`) plays it on its own, as a track of one chart does. A play ends back on the list, or — for a chart played on its own — on a
// replay button. Nothing is recorded.

import { playerText } from '../player-copy.ts';
import { createAudioService, setMasterVolume, type AudioService } from '@be-music/player-browser/audio';
import {
  BrowserChartCollectionStore,
  loadAssetBytes,
  resolveChartImageAsset,
  resolveChartSource,
  type BrowserChartCollection,
  type BrowserDroppedFile,
} from '@be-music/player-browser/collection';
import {
  createPlayScene,
  PixiSceneHost,
  type PlayScene,
  type PlaySceneCourse,
  type PlaySceneSettings,
} from '@be-music/player-browser/host';
import type { LibraryChart, LibraryCourse, PlayResult } from '@be-music/player-scene-model';
import type { BrowserAssetSource } from '@be-music/player-browser/collection';
import type { CourseRunStagePlan } from '@be-music/player-engine/course';
import { prepareNonstopPlay } from '../nonstop-course.ts';
import { describeUnplayableCourse, describeNonstopPrepareFailure } from '../course-flow.ts';
import { loadEmbedCourses, previewCourseOptions, PreviewCourseRun } from './course-preview.ts';
import {
  BeMusicPlaybackControlsElement,
  defineBeMusicElements,
  resolveSeekTarget,
  type BeMusicPlaylist,
  type BeMusicPreviewSection,
  type BeMusicPreviewSelectElement,
  type BeMusicUIEvent,
} from '@be-music/player-ui';
import { basecoatTheme } from '@be-music/player-ui/themes/basecoat';
import { progressTemplate } from '@be-music/service-web-theme/client';
import { previewArtworkPath } from './artwork.ts';
import { findEmbedChart } from './chart-match.ts';
import { orderChartsByDifficulty } from './chart-order.ts';
import { embedChartSections, type EmbedListedRelease } from './chart-sections.ts';
import { applyPlaybackOption, DEFAULT_EMBED_PLAYBACK_OPTIONS, playbackOptionSettings } from './playback-options.ts';
import { createPreviewSkin, type PreviewChrome, type PreviewChromeState } from './preview-skin.ts';
import {
  embedModeOfAutoPlay,
  embedResumeSeconds,
  embedStageTapPauses,
  embedWaitsToDownload,
  type EmbedArchive,
  type EmbedCatalog,
  type EmbedMode,
  type EmbedRelease,
  type EmbedTrack,
} from './track-url.ts';
import { readRegistryReleaseFiles, registryReleaseFolder } from '../services/registry-releases.ts';
import { readCatalog } from '../services/registry-library.ts';
import { RegistryCatalogCharts } from '../services/registry-catalog-charts.ts';
import { catalogReleaseEntries, orderChartsByFolder, readCatalogReleases } from './catalog-releases.ts';
import { readDeviceSignals, resolveDeviceProfile } from '../device-profile.ts';
import { describeDownload, readDownloadSize } from './download-size.ts';

/** How far ← / → seek. */
const SEEK_STEP_SECONDS = 5;

function imageType(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'gif') return 'image/gif';
  if (extension === 'webp') return 'image/webp';
  if (extension === 'bmp') return 'image/bmp';
  return 'image/png';
}

export interface PreviewAppElements {
  /** Fills the page; the full-screen target. */
  readonly root: HTMLElement;
  /** The stage the host mounts in. */
  readonly stage: HTMLElement;
  /** The select list, the play and replay buttons and messages go here, over the stage. */
  readonly overlay: HTMLElement;
}

/** The preview player of one embed page. See the module comment. */
export class PreviewApp {
  private readonly elements: PreviewAppElements;
  private readonly host = new PixiSceneHost();
  private readonly audio: AudioService = createAudioService();
  private readonly chrome: PreviewChromeController;
  /** AUTO (`'preview'`), or the viewer's own play (`'play'`): `?mode=` at first, then the AUTO checkbox. */
  private mode: EmbedMode = 'preview';
  /** The controls' options menu, kept from one play to the next. */
  private playbackOptions = DEFAULT_EMBED_PLAYBACK_OPTIONS;
  private collection: BrowserChartCollection | undefined;
  private readonly registryCharts = new RegistryCatalogCharts();
  /** The list's heading: the archive's file name, the release's track title, or the catalog's name. */
  private trackName = '';
  /** A `?release=` release's chart paths by chart ID, so `?chart=` may name a chart as a play link does. */
  private releaseChartPaths = new Map<string, string>();
  /** A catalog's release folders in its order, which the list follows; `undefined` for one track. */
  private releaseFolders: readonly string[] | undefined;
  /** The list's charts, ordered once: a chart read for its play may change what it sorts by, but not its index. */
  private orderedCharts: readonly LibraryChart[] | undefined;
  /** A catalog's releases, which head their charts in the list. */
  private listedReleases: readonly EmbedListedRelease[] = [];
  /** The list's headings, worked out with {@link orderedCharts}; `undefined` for a list without them. */
  private sections: readonly BeMusicPreviewSection[] | undefined;
  private scene: PlayScene | undefined;
  /** The chart the scene plays, and whether it has started (its play button was pressed, or it was picked). */
  /** The play shown, with what `prepare` made it from, so the AUTO checkbox can make it again in the other mode. */
  private current:
    | { chart: LibraryChart; started: boolean; button: 'play' | 'replay' | undefined; overrides: PrepareOverrides }
    | undefined;
  /** The chart played on its own (`?chart=`, or a track of one chart): its play ends on a replay button. */
  private single: LibraryChart | undefined;
  private courses: readonly LibraryCourse[] | undefined;
  private singleCourse: LibraryCourse | undefined;
  private courseRun: PreviewCourseRun | undefined;
  /** The list's index of the chart or course picked from it; `undefined` while the page plays one on its own. */
  private picked: number | undefined;
  /** Object URLs of the list's stage files and banners. Revoked when the list is built again. */
  private artworkUrls: string[] = [];

  public constructor(elements: PreviewAppElements) {
    this.elements = elements;
    this.chrome = new PreviewChromeController(elements.root);
    defineBeMusicElements(undefined, { theme: basecoatTheme });
  }

  private get charts(): readonly LibraryChart[] {
    if (this.collection === undefined) return [];
    if (this.orderedCharts === undefined) {
      this.orderedCharts = orderChartsByDifficulty(
        this.releaseFolders === undefined
          ? this.collection.charts
          : orderChartsByFolder(this.collection.charts, this.releaseFolders),
      );
      this.sections = embedChartSections(this.orderedCharts, this.listedReleases);
    }
    return this.orderedCharts;
  }

  /** Loads `track` and shows its list, or its single chart behind a play button. */
  public async open(track: EmbedTrack | undefined): Promise<void> {
    if (track === undefined) {
      this.showMessage(playerText().embed.needTrack);
      return;
    }
    this.mode = track.mode;
    this.trackName = track.kind === 'archive' ? track.fileName.replace(/\.zip$/iu, '') : '';
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (embedWaitsToDownload(resolveDeviceProfile(readDeviceSignals()), saveData)) await this.waitForLoad(track);
    const progress = new LoadingProgress();
    this.showOverlay(progress.element);
    try {
      await this.host.mount(this.elements.stage);
      window.addEventListener('keydown', this.handleKey, true);
      const files =
        track.kind === 'archive'
          ? await this.downloadArchive(track, progress)
          : track.kind === 'release'
            ? await this.readRelease(track)
            : await this.readCatalogReleases(track, progress);
      progress.reading(0, 0);
      const collection = await new BrowserChartCollectionStore().loadFromFiles(files, {
        onProgress: ({ current, total }) => progress.reading(current, total),
      });
      this.collection = this.registryCharts.withCollection(collection);
    } catch (error) {
      this.showMessage(playerText().embed.loadFailed(error instanceof Error ? error.message : String(error)));
      return;
    }
    const coursePath = track.course;
    if (coursePath !== undefined) {
      await this.tryPlay(async () => {
        this.courses = await loadEmbedCourses(this.collection!, coursePath);
        if (track.courseName !== undefined) {
          const namedCourse = this.courses.find((course) => course.definition.name === track.courseName);
          if (namedCourse === undefined) throw new Error(`Course not found: ${track.courseName}`);
          this.singleCourse = namedCourse;
        } else if (this.courses.length === 1) this.singleCourse = this.courses[0];
        if (this.singleCourse !== undefined) await this.startCourse(this.singleCourse, 'play');
        else this.showSelect();
      });
      return;
    }
    // `?chart=` names a release's chart by its ID, as on Be-Music Play, or any track's by its path.
    const chartQuery =
      track.chart === undefined ? undefined : (this.releaseChartPaths.get(track.chart.toLowerCase()) ?? track.chart);
    const named = chartQuery === undefined ? undefined : findEmbedChart(this.charts, chartQuery);
    this.single = named ?? (this.charts.length === 1 ? this.charts[0] : undefined);
    if (this.single !== undefined) {
      const chart = this.single;
      if (this.registryCharts.needsLoading(chart)) {
        const start = document.createElement('be-music-preview-start');
        Object.assign(start, { mode: 'play', autoPlay: this.mode === 'preview', caption: chart.title });
        start.addEventListener('play-request', () => void this.tryPlay(() => this.play(chart)), { once: true });
        start.addEventListener('auto-play-change', (event) => {
          this.mode = embedModeOfAutoPlay((event as BeMusicUIEvent<'auto-play-change'>).detail.autoPlay);
        });
        this.showOverlay(start);
      } else await this.prepare(chart, 'play');
    } else if (this.charts.length === 0) {
      this.showMessage(playerText().embed.noChart);
    } else {
      this.showSelect();
    }
  }

  /** Downloads a `?track=` archive as the one file the collection opens. */
  private async downloadArchive(track: EmbedArchive, progress: LoadingProgress): Promise<File[]> {
    const bytes = await downloadTrack(track.fetchURL, (loaded, total) => progress.downloading(loaded, total));
    return [new File([bytes], track.fileName)];
  }

  /**
   * Reads a `?release=` Registry release into the folder the collection opens: its charts now, checked against the
   * manifest, and its assets as a play opens them. The list is headed with the release's track title.
   */
  private async readRelease(track: EmbedRelease): Promise<BrowserDroppedFile[]> {
    const release = await readRegistryReleaseFiles(track.manifestURL);
    this.trackName = release.manifest.track.title;
    this.releaseChartPaths = new Map(
      release.manifest.charts.map(({ chartId, sourcePath }) => [chartId.toLowerCase(), sourcePath]),
    );
    for (const { path, reason } of release.skipped) console.warn(`Registry release: skipped ${path}: ${reason}`);
    return release.files;
  }

  /**
   * Reads every release of a `?catalog=` catalog, each into its own folder, and lists their charts together in the
   * catalog's order under the catalog's name. A release that cannot be read is left out.
   */
  private async readCatalogReleases(track: EmbedCatalog, progress: LoadingProgress): Promise<BrowserDroppedFile[]> {
    const snapshot = await readCatalog(track.catalogURL);
    const entries = catalogReleaseEntries(snapshot.entries);
    if (track.course === undefined && entries.every((entry) => entry.charts !== undefined)) {
      this.registryCharts.replace(entries.map((entry) => ({ entry, issuer: snapshot.issuer })));
      this.trackName = snapshot.target.name;
      this.listedReleases = entries.map((entry) => ({
        folder: registryReleaseFolder({ releaseId: entry.releaseId, track: entry }),
        title: entry.title,
        artist: entry.artist,
      }));
      return [];
    }
    const releases = new Map<string, EmbedListedRelease>();
    const catalog = await readCatalogReleases(track.catalogURL, {
      readCatalog: async () => snapshot,
      readRelease: async (url, entry) => {
        const release = await readRegistryReleaseFiles(url, {
          chartIds: entry.chartIds,
          expectedRelease: {
            issuer: snapshot.issuer,
            releaseId: entry.releaseId,
            manifestDigest: entry.manifestDigest,
          },
        });
        for (const { path, reason } of release.skipped) console.warn(`Registry release: skipped ${path}: ${reason}`);
        releases.set(release.folder, { folder: release.folder, title: entry.title, artist: entry.artist });
        return release;
      },
      onProgress: (done, total) => progress.releases(done, total),
    });
    for (const { title, reason } of catalog.failures) console.warn(`Registry catalog: skipped ${title}: ${reason}`);
    if (catalog.omitted > 0)
      console.warn(`Registry catalog: listed only the first releases, ${catalog.omitted} left out`);
    this.trackName = catalog.name;
    this.releaseFolders = catalog.folders;
    this.listedReleases = catalog.folders.map((folder) => releases.get(folder)!);
    return catalog.files;
  }

  /**
   * Shows the Load button with the track's name, and an archive's size once a HEAD request tells it (a release's
   * title once its manifest does), and resolves once the button is pressed.
   */
  private waitForLoad(track: EmbedTrack): Promise<void> {
    const load = document.createElement('be-music-preview-start');
    const name =
      track.kind === 'archive'
        ? track.fileName
        : track.kind === 'release'
          ? playerText().embed.registryRelease
          : playerText().embed.registryCatalog;
    Object.assign(load, { mode: 'load', caption: describeDownload(name, undefined) });
    this.showOverlay(load);
    if (track.kind === 'archive') {
      void fetch(track.fetchURL, { method: 'HEAD', redirect: 'follow' })
        .then((response) => {
          if (response.ok) load.caption = describeDownload(track.fileName, readDownloadSize(response.headers));
        })
        .catch(() => undefined);
    } else {
      void fetch(track.kind === 'release' ? track.manifestURL : track.catalogURL)
        .then((response) => (response.ok ? (response.json() as Promise<unknown>) : undefined))
        .then((document) => {
          const title = track.kind === 'release' ? releaseTitleOf(document) : catalogNameOf(document);
          if (title !== undefined) load.caption = title;
        })
        .catch(() => undefined);
    }
    return new Promise((resolve) => load.addEventListener('play-request', () => resolve(), { once: true }));
  }

  private showSelect(): void {
    this.revokeArtwork();
    const list = document.createElement('be-music-preview-select');
    this.courseRun = undefined;
    this.picked = undefined;
    list.charts = this.courses === undefined ? this.charts : [];
    list.courses = this.courses;
    list.sections = this.sections;
    list.heading = this.trackName;
    list.autoPlay = this.mode === 'preview';
    list.addEventListener('auto-play-change', (event) => {
      this.mode = embedModeOfAutoPlay((event as BeMusicUIEvent<'auto-play-change'>).detail.autoPlay);
    });
    const images = new Map<string, string>();
    list.images = images;
    list.addEventListener('activate-request', (event) => {
      const { index } = (event as BeMusicUIEvent<'activate-request'>).detail;
      void this.tryPlay(() => this.pick(index));
    });
    this.showOverlay(list);
    if (this.courses === undefined) void this.fillArtwork(list, images);
  }

  /**
   * Loads each chart's `#STAGEFILE`, or its `#BANNER`, and puts the picture on its row; a section needs one for its
   * heading.
   */
  private async fillArtwork(list: BeMusicPreviewSelectElement, images: Map<string, string>): Promise<void> {
    const collection = this.collection;
    if (collection === undefined) return;
    for (const chart of this.charts) {
      if (this.elements.overlay.firstElementChild !== list) return;
      const section = this.sections?.find(({ chartIds }) => chartIds.includes(chart.id));
      if (section?.chartIds.some((id) => images.has(id))) continue;
      const path = previewArtworkPath(chart);
      const source = path === undefined ? undefined : resolveChartSource(collection, chart);
      if (path === undefined || source === undefined) continue;
      const bytes = await loadAssetBytes(resolveChartImageAsset(source, chart.chartPath, path)).catch(() => undefined);
      if (this.elements.overlay.firstElementChild !== list || bytes === undefined) continue;
      const url = URL.createObjectURL(new Blob([bytes.slice()], { type: imageType(path) }));
      this.artworkUrls.push(url);
      images.set(chart.id, url);
      list.images = new Map(images);
    }
  }

  private revokeArtwork(): void {
    for (const url of this.artworkUrls) URL.revokeObjectURL(url);
    this.artworkUrls = [];
  }

  /** Plays the list's chart or course at `index`, picked from the list or from the playlist of another one's play. */
  private async pick(index: number): Promise<void> {
    const course = this.courses?.[index];
    const chart = this.courses === undefined ? this.charts[index] : undefined;
    if (course === undefined && chart === undefined) return;
    this.picked = index;
    if (course !== undefined) await this.startCourse(course);
    else if (chart !== undefined) await this.play(chart);
  }

  /** The list for the controls' playlist, or `undefined` for a chart or course the page plays on its own. */
  private playlist(): BeMusicPlaylist | undefined {
    if (this.picked === undefined) return undefined;
    return {
      heading: this.trackName,
      current: this.picked,
      ...(this.courses === undefined ? { charts: this.charts, sections: this.sections } : { courses: this.courses }),
    };
  }

  /** Plays `chart` at once: picking it from the list is the gesture that lets the audio start. */
  private async play(chart: LibraryChart): Promise<void> {
    this.showPreparing();
    if (await this.prepare(chart, undefined)) this.begin();
  }

  /**
   * Shows `chart`'s play loading, with the play (or replay) button over it when `button` is set: the button starts it
   * once the play is loaded. The play shown before it stops first. Resolves `false` when the viewer left the play, for
   * the list or for another chart, while it loaded: what the page shows by then is not this play's to change.
   */
  private async prepare(
    chart: LibraryChart,
    button: 'play' | 'replay' | undefined,
    overrides: PrepareOverrides = {},
  ): Promise<boolean> {
    // Reading a catalog's chart can take a while: the play it takes over from does not sound on meanwhile.
    await this.closeScene();
    if (this.collection !== undefined && this.registryCharts.needsLoading(chart)) {
      await this.registryCharts.load(chart);
      this.collection = this.registryCharts.withCollection(this.collection);
    }
    const scene = createPlayScene(
      {
        family: 'built-in',
        skin: createPreviewSkin(this.chrome, {
          stageTapPauses: embedStageTapPauses(this.mode),
          autoPlay: this.mode === 'preview',
          onAutoPlayChange: (autoPlay) => void this.tryPlay(() => this.switchAutoPlay(scene, autoPlay)),
          playbackOptions: () => this.playbackOptions,
          onPlaybackOptionChange: (change) => {
            this.playbackOptions = applyPlaybackOption(this.playbackOptions, change, scene);
          },
          playlist: this.playlist(),
          onPlaylistPick: (index) => void this.tryPlay(() => this.pick(index)),
        }),
      },
      {
        chart,
        ...this.sourceOf(chart),
        ...overrides,
        // The AUTO checkbox hands the lanes over while the play runs.
        autoPlaySwitch: true,
        settings: {
          ...playbackOptionSettings(this.playbackOptions),
          ...overrides.settings,
          autoPlay: this.mode === 'preview',
          layoutMode: 'standard',
          // A preview is for listening: it ends once the last sound has rung out.
          playAudioTail: true,
        },
        audio: this.audio,
        host: this.host,
        on: {
          finish: (result) => void this.tryPlay(() => this.ended(scene, result)),
          exit: () => void this.tryPlay(() => this.ended(scene)),
          restart: () => void this.tryPlay(() => this.ended(scene)),
          // ↑ / ↓ stepped it during the play.
          hiSpeed: (hiSpeed) => {
            this.playbackOptions = { ...this.playbackOptions, hiSpeed };
          },
        },
      },
    );
    this.scene = scene;
    this.current = { chart, started: false, button, overrides };
    await this.host.setScene(scene);
    if (this.scene !== scene) return false;
    let start: HTMLElement | undefined;
    if (button !== undefined) {
      start = document.createElement('be-music-preview-start');
      Object.assign(start, { mode: button, disabled: true, autoPlay: this.mode === 'preview' });
      start.addEventListener('play-request', () => this.begin());
      // The scene starts in the mode picked; one that cannot switch is made again, behind the same button.
      start.addEventListener('auto-play-change', (event) => {
        const { autoPlay } = (event as BeMusicUIEvent<'auto-play-change'>).detail;
        this.mode = embedModeOfAutoPlay(autoPlay);
        if (this.scene === scene && scene.setAutoPlay(autoPlay)) return;
        void this.tryPlay(() => this.prepare(chart, button, overrides));
      });
      this.showOverlay(start);
    } else {
      // The scene is on the stage: its HUD shows the rest of the loading.
      this.showOverlay(undefined);
    }
    try {
      await scene.prepare();
    } catch (error) {
      // A play left while it loaded may fail on its way out.
      if (this.scene !== scene) return false;
      throw error;
    }
    if (this.scene !== scene) return false;
    if (start !== undefined) Object.assign(start, { disabled: false });
    return true;
  }

  /**
   * The AUTO checkbox changed during the play: the running play hands its lanes to AUTO or back to the viewer
   * (`PlayScene.setAutoPlay`), and its sound, its position and its score go on. A play that cannot switch (a two-player
   * chart) is made again in the other mode, without its intro, and goes on from the second it had reached.
   */
  private async switchAutoPlay(scene: PlayScene, autoPlay: boolean): Promise<void> {
    const current = this.current;
    const mode = embedModeOfAutoPlay(autoPlay);
    if (this.scene !== scene || current === undefined || mode === this.mode) return;
    if (scene.setAutoPlay(autoPlay)) {
      this.mode = mode;
      return;
    }
    const resumeSeconds = embedResumeSeconds(current.started, scene.controller.getSnapshot()?.seconds);
    this.mode = mode;
    const shown = await this.prepare(
      current.chart,
      current.started ? undefined : current.button,
      resumeSeconds === undefined
        ? current.overrides
        : { ...current.overrides, allowSeek: 'practice', skipIntro: true },
    );
    if (!shown) return;
    // The next switch, and a replay, start from the play's own options again.
    if (this.current !== undefined) this.current.overrides = current.overrides;
    if (!current.started) return;
    this.begin();
    const next = this.scene;
    if (next === undefined || resumeSeconds === undefined) return;
    // The play takes a seek once its intro is over.
    const unsubscribe = next.controller.subscribe(() => {
      if (this.scene === next && next.controller.getSnapshot()?.seekable !== true) return;
      unsubscribe();
      if (this.scene === next) void next.seek(resumeSeconds);
    });
  }

  /** Prepares a course from its first stage; its Replay button also starts from the first stage. */
  private async startCourse(course: LibraryCourse, button?: 'play' | 'replay'): Promise<void> {
    if (!course.playable) throw new Error(describeUnplayableCourse(course));
    this.showPreparing();
    // Joining a NONSTOP course's charts takes a while too (see `prepare`).
    await this.closeScene();
    this.courseRun = undefined;
    let shown: boolean;
    if (course.definition.kind === 'nonstop') {
      const result = await prepareNonstopPlay(course, {
        sourceOf: (chart) => this.sourceOf(chart).source,
      });
      if (!result.ok) throw new Error(describeNonstopPrepareFailure(course.definition.name, result));
      const { chart, source, stitched } = result.prepared;
      const options = previewCourseOptions(course);
      shown = await this.prepare(chart, button, {
        ...options,
        source,
        settings: { ...options.settings, nonstop: stitched.map },
      });
    } else {
      this.courseRun = new PreviewCourseRun(course);
      const plan = this.courseRun.next();
      if (plan === undefined) throw new Error(playerText().embed.noStage);
      shown = await this.prepareCourseStage(plan, button);
    }
    if (shown && button === undefined) this.begin();
  }

  /** Prepares a course's stage as `prepare` does a chart, with its result. */
  private prepareCourseStage(plan: CourseRunStagePlan<LibraryChart>, button?: 'play' | 'replay'): Promise<boolean> {
    const options = previewCourseOptions(this.courseRun!.course, plan);
    return this.prepare(plan.stage, button, options);
  }

  private async tryPlay(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      await this.closeScene();
      this.showMessage(error instanceof Error ? error.message : String(error));
    }
  }

  private sourceOf(chart: LibraryChart): { source?: ReturnType<typeof resolveChartSource> } {
    const source = this.collection === undefined ? undefined : resolveChartSource(this.collection, chart);
    return source === undefined ? {} : { source };
  }

  /** Starts the prepared play (its intro, then the chart). */
  private begin(): void {
    const current = this.current;
    if (this.scene === undefined || current === undefined || current.started) return;
    current.started = true;
    this.showOverlay(undefined);
    this.scene.start();
  }

  /** A play ended (or was left): back to the list, or to the single chart behind a replay button. */
  private async ended(scene: PlayScene, result?: PlayResult): Promise<void> {
    if (this.scene !== scene) return;
    if (this.courses !== undefined) {
      const next = result === undefined ? undefined : this.courseRun?.finish(result);
      if (next !== undefined) {
        if (await this.prepareCourseStage(next)) this.begin();
      } else if (this.singleCourse !== undefined) {
        await this.startCourse(this.singleCourse, 'replay');
      } else {
        await this.closeScene();
        this.showSelect();
      }
      return;
    }
    const chart = this.current?.chart;
    if (chart === undefined || chart !== this.single) {
      await this.closeScene();
      this.showSelect();
      return;
    }
    await this.prepare(chart, 'replay');
  }

  private async closeScene(): Promise<void> {
    const scene = this.scene;
    this.scene = undefined;
    this.current = undefined;
    if (scene === undefined) return;
    await this.host.setScene(undefined);
    scene.dispose();
  }

  /** Covers the stage until a play's scene is on it: a catalog's chart is fetched, or a NONSTOP course joined, first. */
  private showPreparing(): void {
    const progress = new LoadingProgress();
    progress.preparing();
    this.showOverlay(progress.element);
  }

  private showMessage(text: string): void {
    this.showOverlay(html`<p class="preview-message text-muted-foreground text-sm">${text}</p>`);
  }

  private showOverlay(content: HTMLElement | TemplateResult | undefined): void {
    render(content ?? nothing, this.elements.overlay);
    this.elements.overlay.hidden = content === undefined;
  }

  /**
   * The preview's shortcuts, ahead of the play's own keys: Space plays a play not started yet and pauses or resumes
   * a started AUTO one, ← / → seek five seconds during AUTO play, M mutes and F toggles full screen. While the
   * viewer plays (`?mode=play`), M and F are lanes, so they go to the play, and the arrows do not seek.
   */
  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const controls = event
      .composedPath()
      .find((node): node is BeMusicPlaybackControlsElement => node instanceof BeMusicPlaybackControlsElement);
    // Escape closes the options menu or the playlist before it leaves the play.
    if (event.code === 'Escape' && controls?.menuOpen) {
      event.preventDefault();
      event.stopImmediatePropagation();
      controls.closeMenu();
      return;
    }
    const target = event.composedPath()[0];
    // In an open menu Tab moves on to the next control and Space or Enter presses the focused one, instead of pausing
    // the play or sounding a lane.
    if (
      controls?.menuOpen &&
      (event.code === 'Tab' || (target instanceof HTMLButtonElement && /^(Space|Enter|NumpadEnter)$/u.test(event.code)))
    ) {
      event.stopImmediatePropagation();
      return;
    }
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/u.test(target.tagName))
    )
      return;
    const scene = this.scene;
    const current = this.current;
    const take = (): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    switch (event.code) {
      case 'Space':
        if (scene === undefined || current === undefined || event.repeat) return;
        if (!current.started) {
          take();
          this.begin();
          return;
        }
        // Started, Space pauses or resumes, as a video player's does, unless the viewer plays the lanes: there it is
        // the turntable's second key.
        if (this.playsLanes(current)) return;
        take();
        scene.requestTogglePause();
        return;
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (scene === undefined || !current?.started) return;
        take();
        // The same rule as the main play: arrows seek only while AUTO (`preview`) is on.
        if (this.mode !== 'preview') return;
        const frame = scene.controller.getSnapshot();
        if (frame === undefined || frame.autoPlay !== true || !frame.seekable) return;
        const step = event.code === 'ArrowLeft' ? -SEEK_STEP_SECONDS : SEEK_STEP_SECONDS;
        void scene.seek(resolveSeekTarget(frame.seconds, step, frame.state.totalSeconds));
        return;
      }
      case 'KeyM': {
        if (this.playsLanes(current)) return;
        take();
        const { volume, muted } = this.chrome.state();
        this.chrome.setVolume(volume, !muted);
        return;
      }
      case 'KeyF':
        if (this.playsLanes(current)) return;
        take();
        this.chrome.toggleFullscreen();
        return;
    }
  };

  /** The viewer is playing `current` by hand: the letter keys are its lanes. */
  private playsLanes(current: { started: boolean } | undefined): boolean {
    return this.mode === 'play' && current?.started === true;
  }
}

type PrepareOverrides = {
  source?: BrowserAssetSource;
  course?: PlaySceneCourse;
  settings?: PlaySceneSettings;
  allowSeek?: 'practice';
  skipIntro?: boolean;
};

/** The page's volume, mute and full-screen state, shared with the preview HUD. */
class PreviewChromeController implements PreviewChrome {
  private current: PreviewChromeState = { volume: 1, muted: false, fullscreen: false };
  private readonly listeners = new Set<() => void>();
  private readonly root: HTMLElement;

  public constructor(root: HTMLElement) {
    this.root = root;
    document.addEventListener('fullscreenchange', () =>
      this.update({ fullscreen: document.fullscreenElement !== null }),
    );
  }

  public state(): PreviewChromeState {
    return this.current;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public setVolume(volume: number, muted: boolean): void {
    const level = Math.max(0, Math.min(1, volume));
    // Unmuting at zero would stay silent: it comes back at full volume.
    const next = !muted && level === 0 ? 1 : level;
    setMasterVolume(muted ? 0 : next);
    this.update({ volume: next, muted });
  }

  public toggleFullscreen(): void {
    if (document.fullscreenElement !== null) void document.exitFullscreen().catch(() => undefined);
    else void this.root.requestFullscreen?.().catch(() => undefined);
  }

  private update(change: Partial<PreviewChromeState>): void {
    this.current = { ...this.current, ...change };
    for (const listener of this.listeners) listener();
  }
}

/** The track title a release manifest names, for the Load button before the release is read; `undefined` if none. */
function releaseTitleOf(manifest: unknown): string | undefined {
  if (typeof manifest !== 'object' || manifest === null) return undefined;
  const track = (manifest as { track?: unknown }).track;
  if (typeof track !== 'object' || track === null) return undefined;
  const title = (track as { title?: unknown }).title;
  return typeof title === 'string' && title.trim() !== '' ? title : undefined;
}

/** The name a catalog page gives its subject, for the Load button before the catalog is read; `undefined` if none. */
function catalogNameOf(catalog: unknown): string | undefined {
  if (typeof catalog !== 'object' || catalog === null) return undefined;
  const target = (catalog as { target?: unknown }).target;
  if (typeof target !== 'object' || target === null) return undefined;
  const name = (target as { name?: unknown }).name;
  return typeof name === 'string' && name.trim() !== '' ? name : undefined;
}

/**
 * Fetches the track archive, reporting the bytes received (`total` is 0 when the response gives no length, or when it
 * is compressed in transit and the length counts the compressed bytes).
 */
async function downloadTrack(url: string, onProgress: (loaded: number, total: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
  const encoded = (response.headers.get('content-encoding') ?? 'identity') !== 'identity';
  const length = Number(response.headers.get('content-length'));
  const total = !encoded && Number.isFinite(length) && length > 0 ? length : 0;
  if (response.body === null) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  onProgress(0, total);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress(loaded, total);
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

/** The track's loading state over the stage: what is happening, and a bar that fills as it goes. */
class LoadingProgress {
  public readonly element: HTMLElement;

  public constructor() {
    this.element = document.createElement('div');
    this.element.className = 'card preview-loading gap-2 p-4 [&>div]:px-0';
    this.downloading(0, 0);
  }

  public downloading(loaded: number, total: number): void {
    const size =
      total > 0 ? `${formatMegabytes(loaded)} / ${formatMegabytes(total)} MB` : `${formatMegabytes(loaded)} MB`;
    this.show(playerText().embed.downloading(size), loaded, total);
  }

  public releases(done: number, total: number): void {
    this.show(playerText().embed.readingReleases(done, total), done, total);
  }

  public reading(current: number, total: number): void {
    this.show(playerText().embed.reading(current, total), current, total);
  }

  /** A play's chart is on its way. Usually over at once, so the card appears only after a moment. */
  public preparing(): void {
    this.element.classList.add('preview-preparing');
    this.show(playerText().embed.preparing, 0, 0);
  }

  /**
   * Basecoat's progress bar. While the total is unknown the bar is indeterminate: a `progressbar` with no value whose
   * span sweeps across the track (`.preview-loading-indeterminate`), as a native `<progress>` without a value does.
   */
  private show(text: string, value: number, max: number): void {
    const label = playerText().embed.loadingTrack;
    render(
      html`<p class="text-muted-foreground text-sm">${text}</p>
        ${
          max > 0
            ? progressTemplate({ value, max, label })
            : html`<div class="progress" role="progressbar" aria-label=${label}>
                <span class="preview-loading-indeterminate"></span>
              </div>`
        }`,
      this.element,
    );
  }
}

function formatMegabytes(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}
