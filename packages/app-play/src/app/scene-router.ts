// The scene router (ADR 0006) hands the stage over with one `setScene` and disposes the scene that left.
// It saves recordings before changing screens, except when a result must be included in the same video.
//
// The select scene is kept alive across a decide, play and result (`docs/player-browser.md`, "Scene lifecycle"); a play
// can load off stage behind a decide screen (`prepare`); and a play's sound can outlive its screen (`playDispose`).
//
// A run is the screens the scenes lead through on their own: a decide screen, a play and its result, and a course's
// every stage. A navigation the scenes asked for carries their run on (`continuesRun`); any other one (a drop, a skin
// or theme change, files or a replay loaded) interrupts it, and the host ends it (`onInterrupt`).
//
// Only a navigation reaches the stage (`SceneRouter.begin`), and it is stale once a newer one has begun. Begin it when
// the player asks, before the first `await`, and hand it to whatever loads and shows the screen: a slow load then never
// takes the stage from what the player asked for later.

/** What the router asks of a scene: it disposes the scenes it owns. */
export interface RoutedScene {
  dispose(): void;
  setRecordingHeld?(held: boolean): void;
}

/** What the router asks of a play scene: it also loads it, off stage or while it shows. */
export interface RoutedPlayScene extends RoutedScene {
  prepare(onProgress?: (progress: number) => void): Promise<void>;
}

/**
 * The stage: `setScene(next, role)` exits the scene showing, then enters `next` (`undefined` leaves the stage empty),
 * and resolves once `next` has entered. `role` is what `next` is shown as (`undefined` with an empty stage).
 * `PixiSceneHost` is one.
 */
export interface SceneRouterHost<S> {
  setScene(scene: S | undefined, role?: SceneRole): Promise<void>;
}

/** The video recording of a play: `finalize` stops and saves one in progress, and does nothing otherwise. */
export interface SceneRouterRecorder<P> {
  finalize(): Promise<void>;
  prepareResult?(play: P): ((entranceMs: number) => Promise<void>) | undefined;
}

/** The screen a scene is shown as. */
export type SceneRole = 'select' | 'decide' | 'play' | 'result';

/** How a transition ends the play leaving the stage with it; the default is `play.dispose()`. */
export type PlayDispose<P> = (play: P) => void;

/** What a router step reports to `onError`: a recording's finalize, a scene's dispose or the host's `onInterrupt`. */
export type SceneRouterErrorStep = 'finalize' | 'dispose' | 'interrupt';

export interface SceneNavigationOptions {
  /**
   * The scenes asked for this navigation, and it carries their run on: a play's result, a result's next stage or retry,
   * a course's decide screen and stages. Without it the navigation interrupts the run
   * ({@link SceneRouterOptions.onInterrupt}).
   */
  readonly continuesRun?: boolean;
}

export interface SceneShowOptions<P> {
  readonly role: SceneRole;
  readonly resultRecordingEntranceMs?: number;
  /**
   * Keep the scene alive after another one takes over: the router exits it but never disposes it. The default is `true`
   * for the select scene, which the router then holds as {@link SceneRouter.select}, and `false` for every other
   * screen. The caller disposes a kept scene of another role itself.
   */
  readonly keep?: boolean;
  /** How the play leaving the stage with this transition is ended (`preserveAudioTail` when its result shows). */
  readonly playDispose?: PlayDispose<P>;
}

export interface SceneLeaveOptions<P> {
  /** How the play leaving the stage is ended. */
  readonly playDispose?: PlayDispose<P>;
  /**
   * Keeps the play loading off stage, for a decide screen of the same navigation that shows next: its load began as the
   * chart was picked, before the select screen left.
   */
  readonly keepHeldPlay?: boolean;
}

export interface ScenePrepareOptions {
  readonly onProgress?: (progress: number) => void;
}

/**
 * One navigation ({@link SceneRouter.begin}): the only way to the stage. Once a newer navigation has begun it is stale,
 * and shows, leaves and loads nothing any more; the scenes handed to it are disposed. What a route changes besides the
 * stage (the course run, a lock, the status line) after an `await`, it changes only while the navigation is `current`.
 */
export interface SceneNavigation<S extends RoutedScene, P extends S & RoutedPlayScene, Sel extends S = S> {
  /** Whether no navigation has begun since this one. */
  readonly current: boolean;
  /**
   * Shows `scene` as `role`, after the transitions already in line. Once any recording that ends here is saved, `scene`
   * takes the stage and the scene that went is disposed, unless it is kept. A play loading off stage survives only a
   * decide screen. Resolves `false`, with `scene` disposed unless it is kept, when the navigation is stale by its turn
   * or `scene` was already disposed.
   */
  show(scene: P, options: SceneShowOptions<P> & { readonly role: 'play' }): Promise<boolean>;
  show(scene: Sel, options: SceneShowOptions<P> & { readonly role: 'select' }): Promise<boolean>;
  show(scene: S, options: SceneShowOptions<P> & { readonly role: 'decide' | 'result' }): Promise<boolean>;
  /**
   * Takes the scene showing off the stage, after the transitions already in line, and leaves the stage empty (files
   * loading, a play being built): the recording in progress is finalized, a kept scene stays for later and any other is
   * disposed, and so is a play loading off stage (unless `options.keepHeldPlay`). Resolves `false` when the navigation
   * is stale by its turn.
   */
  leave(options?: SceneLeaveOptions<P>): Promise<boolean>;
  /**
   * Loads the play `scene` (its `prepare`) and holds it as {@link SceneRouter.play}: off stage behind a decide screen,
   * or on stage after `show`. A play it replaces is disposed when it is off stage. Not a transition: it runs at once. A
   * play that fails to load is disposed when off stage and the error rethrown; one whose navigation goes stale is
   * disposed and resolves `false`.
   */
  prepare(scene: P, options?: ScenePrepareOptions): Promise<boolean>;
}

export interface SceneRouterOptions<S, P> {
  readonly host: SceneRouterHost<S>;
  readonly recorder: SceneRouterRecorder<P>;
  /**
   * A navigation begins that does not carry the run on ({@link SceneNavigationOptions.continuesRun}): the host ends
   * what the run was part of (a course's stages), so that it does not reach into the next play. Called as the
   * navigation begins, before any of its transitions runs; the scene showing then is still the run's.
   */
  readonly onInterrupt?: () => void;
  /**
   * A recording that failed to finalize, a scene that threw on dispose or an `onInterrupt` that threw; the navigation
   * goes on. Without it the error is rethrown on its own, as an uncaught error.
   */
  readonly onError?: (error: unknown, step: SceneRouterErrorStep) => void;
}

/**
 * Owns the scene on stage, the kept select scene and the play (`S` is any scene, `P` a play scene and `Sel` a select
 * scene). Transitions run one at a time, and only those of the newest navigation ({@link begin}). A navigation that does
 * not carry the run on interrupts it as it begins (`onInterrupt`). Read `current`, `select` and `play` for what the
 * router holds.
 */
export class SceneRouter<S extends RoutedScene, P extends S & RoutedPlayScene, Sel extends S = S> {
  private readonly host: SceneRouterHost<S>;
  private readonly recorder: SceneRouterRecorder<P>;
  private resultRecording: Promise<void> | undefined;
  private readonly onInterrupt: (() => void) | undefined;
  private readonly onError: (error: unknown, step: SceneRouterErrorStep) => void;
  /** The last transition in line; each one starts once it has settled. */
  private queue: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private currentScene: S | undefined;
  private selectScene: Sel | undefined;
  private playScene: P | undefined;
  /** Scenes the router never disposes on its own. */
  private readonly kept = new WeakSet<S>();
  /** Scenes registered as plays (`prepare` or `role: 'play'`), ended with a `playDispose` when they leave. */
  private readonly plays = new WeakSet<S>();
  private readonly disposed = new WeakSet<S>();

  public constructor(options: SceneRouterOptions<S, P>) {
    this.host = options.host;
    this.recorder = options.recorder;
    this.onInterrupt = options.onInterrupt;
    this.onError =
      options.onError ??
      ((error) =>
        queueMicrotask(() => {
          throw error;
        }));
  }

  /** The scene on stage, once its transition has handed the stage over. */
  public get current(): S | undefined {
    return this.currentScene;
  }

  /** The kept select scene, on stage or off it. */
  public get select(): Sel | undefined {
    return this.selectScene;
  }

  /** The play: loading off stage behind a decide screen, or on stage. */
  public get play(): P | undefined {
    return this.playScene;
  }

  /**
   * Begins a navigation, which every one begun before is stale from now on. Unless it carries the run on
   * (`options.continuesRun`), it interrupts the run (`onInterrupt`).
   */
  public begin(options: SceneNavigationOptions = {}): SceneNavigation<S, P, Sel> {
    this.generation += 1;
    const generation = this.generation;
    const isCurrent = () => generation === this.generation;
    if (options.continuesRun !== true) this.interrupt();
    return {
      get current() {
        return isCurrent();
      },
      show: (scene: S, showOptions: SceneShowOptions<P>) => this.show(isCurrent, scene, showOptions),
      leave: (leaveOptions = {}) => this.leave(isCurrent, leaveOptions),
      prepare: (scene, prepareOptions = {}) => this.prepare(isCurrent, scene, prepareOptions),
    };
  }

  /** {@link SceneNavigation.show} for the navigation `isCurrent` tells of. */
  private show(isCurrent: () => boolean, scene: S, options: SceneShowOptions<P>): Promise<boolean> {
    return this.enqueue(async () => {
      if (!isCurrent() || this.disposed.has(scene)) {
        this.discard(scene);
        return false;
      }
      const previous = this.currentScene;
      const entranceMs = options.resultRecordingEntranceMs;
      const recordingPlay =
        options.role === 'result' && entranceMs !== undefined && previous !== undefined && this.isPlay(previous)
          ? previous
          : undefined;
      const recordResult = recordingPlay && this.recorder.prepareResult?.(recordingPlay);
      if (recordResult === undefined) await this.finalizeRecording();
      if (!isCurrent()) {
        this.discard(scene);
        return false;
      }
      const keep = options.keep ?? options.role === 'select';
      if (keep) this.kept.add(scene);
      const replacedSelect =
        options.role === 'select' && keep && this.selectScene !== scene ? this.selectScene : undefined;
      if (options.role === 'play') this.plays.add(scene);
      if (recordResult !== undefined) scene.setRecordingHeld?.(true);
      try {
        await this.host.setScene(scene, options.role);
      } catch (error) {
        if (recordResult !== undefined) {
          scene.setRecordingHeld?.(false);
          await this.finalizeRecording();
        }
        throw error;
      }
      this.currentScene = scene;
      // The overloads take only a select scene as `role: 'select'`.
      if (options.role === 'select' && keep) this.selectScene = scene as Sel;
      if (recordResult !== undefined && entranceMs !== undefined && recordingPlay !== undefined) {
        if (this.playScene === recordingPlay) this.playScene = undefined;
        this.resultRecording = Promise.resolve()
          .then(() => recordResult(entranceMs))
          .catch((error: unknown) => this.onError(error, 'finalize'))
          .finally(() => {
            this.resultRecording = undefined;
            if (!this.kept.has(recordingPlay)) this.release(recordingPlay, options.playDispose);
            scene.setRecordingHeld?.(false);
          });
      } else if (previous !== undefined && previous !== scene && !this.kept.has(previous)) {
        this.release(previous, options.playDispose);
      }
      if (replacedSelect !== undefined) this.release(replacedSelect);
      // A play loading off stage waits only behind a decide screen.
      if (options.role !== 'decide') this.dropHeldPlay(scene);
      if (options.role === 'play' && this.isPlay(scene)) this.playScene = scene;
      return true;
    });
  }

  /** {@link SceneNavigation.leave} for the navigation `isCurrent` tells of. */
  private leave(isCurrent: () => boolean, options: SceneLeaveOptions<P>): Promise<boolean> {
    return this.enqueue(async () => {
      if (!isCurrent()) return false;
      await this.finalizeRecording();
      if (!isCurrent()) return false;
      const previous = this.currentScene;
      if (previous !== undefined) {
        await this.host.setScene(undefined);
        this.currentScene = undefined;
        if (!this.kept.has(previous)) this.release(previous, options.playDispose);
      }
      if (options.keepHeldPlay !== true) this.dropHeldPlay();
      return true;
    });
  }

  /** {@link SceneNavigation.prepare} for the navigation `isCurrent` tells of. */
  private async prepare(isCurrent: () => boolean, scene: P, options: ScenePrepareOptions): Promise<boolean> {
    if (!isCurrent() || this.disposed.has(scene)) {
      this.discard(scene);
      return false;
    }
    // A play it replaces goes when off stage; one on stage goes with the transition that takes it off.
    if (this.playScene !== this.currentScene) this.dropHeldPlay(scene);
    this.plays.add(scene);
    this.playScene = scene;
    try {
      await scene.prepare(options.onProgress);
    } catch (error) {
      this.discard(scene);
      throw error;
    }
    if (!isCurrent()) {
      this.discard(scene);
      return false;
    }
    return !this.disposed.has(scene);
  }

  /**
   * Disposes the kept select scene, after the transitions already in line, first taking it off the stage when it is
   * showing (a new theme or skin family: the next select scene is built afresh).
   */
  public dropSelect(): Promise<void> {
    return this.enqueue(async () => {
      const select = this.selectScene;
      if (select === undefined) return;
      if (this.currentScene === select) {
        await this.host.setScene(undefined);
        this.currentScene = undefined;
      }
      this.selectScene = undefined;
      this.release(select);
    });
  }

  private enqueue<T>(step: () => Promise<T>): Promise<T> {
    const run = this.queue.then(step);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Tells the host the run is interrupted (`onInterrupt`); an error goes to `onError` and the navigation goes on. */
  private interrupt(): void {
    if (this.onInterrupt === undefined) return;
    try {
      this.onInterrupt();
    } catch (error) {
      this.onError(error, 'interrupt');
    }
  }

  private async finalizeRecording(): Promise<void> {
    try {
      if (this.resultRecording !== undefined) await this.resultRecording;
      else await this.recorder.finalize();
    } catch (error) {
      this.onError(error, 'finalize');
    }
  }

  private isPlay(scene: S): scene is P {
    return this.plays.has(scene);
  }

  /** Stops holding the play (other than `except`), disposing it unless it is kept. */
  private dropHeldPlay(except?: S): void {
    const held = this.playScene;
    if (held === undefined || held === except) return;
    if (this.kept.has(held)) this.playScene = undefined;
    else this.release(held);
  }

  /** Disposes a scene that will not be shown, unless the router keeps it, shows it or already disposed it. */
  private discard(scene: S): void {
    if (this.kept.has(scene) || scene === this.currentScene || scene === this.selectScene) return;
    this.release(scene);
  }

  /** Disposes `scene` once (a play with `playDispose`), and forgets it. */
  private release(scene: S, playDispose?: PlayDispose<P>): void {
    const held: S | undefined = this.playScene;
    if (held === scene) this.playScene = undefined;
    if (this.selectScene === scene) this.selectScene = undefined;
    if (this.disposed.has(scene)) return;
    this.disposed.add(scene);
    try {
      if (playDispose !== undefined && this.isPlay(scene)) playDispose(scene);
      else scene.dispose();
    } catch (error) {
      this.onError(error, 'dispose');
    }
  }
}
