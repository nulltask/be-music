import {
  BE_MUSIC_SKIN_API_VERSION,
  STAGE_HEIGHT,
  STAGE_MARGIN,
  STAGE_WIDTH,
  TALL_STAGE_HEIGHT,
  TALL_STAGE_WIDTH,
  defineBeMusicSkin,
  type BeMusicDOMGameplayActions,
  type BeMusicDOMGameplayFrame,
  type BeMusicDOMGameplayScreen,
  type BeMusicRect,
  type BeMusicSkin,
  type BeMusicStage,
  type BeMusicSurface,
} from '@be-music/player-skin-sdk';
import {
  defineBeMusicElements,
  paintPlayfieldParts,
  PREVIEW_GUTTER,
  PREVIEW_WIDE_RATIO,
  previewJudgementInset,
  resolvePreviewBGARect as resolvePreviewBGARectOnStage,
  resolvePreviewPortrait,
  resolvePlayfieldParts,
  type BeMusicPlaybackOptionChange,
  type BeMusicPlaylist,
  type BeMusicUIEvent,
} from '@be-music/player-ui';
import { basecoatTheme } from '@be-music/player-ui/themes/basecoat';
import { ControlsIdleController } from './controls-idle.ts';
import type { EmbedPlaybackOptions } from './playback-options.ts';
import { embedModeOfAutoPlay, embedStageTapPauses } from './track-url.ts';

/** Between HUD redraws (12 a second); a stage, view or seekability change redraws at once. */
const HUD_INTERVAL_MS = 80;

/** The volume, mute and full-screen state of the page around the preview, which its controls show and change. */
export interface PreviewChromeState {
  readonly volume: number;
  readonly muted: boolean;
  readonly fullscreen: boolean;
}

export interface PreviewChrome {
  state(): PreviewChromeState;
  /** Calls `listener` whenever the state changes; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  setVolume(volume: number, muted: boolean): void;
  toggleFullscreen(): void;
}

/**
 * The BGA square on a landscape stage of `size`: as large as fits right of the lanes and above the video controls
 * (`resolvePreviewBGARect`).
 */
export function resolvePreviewBGARect(
  playfieldRight: number,
  size: { width: number; height: number } = { width: STAGE_WIDTH, height: STAGE_HEIGHT },
  viewport?: Parameters<typeof previewJudgementInset>[1],
): BeMusicRect {
  return resolvePreviewBGARectOnStage(size, playfieldRight, viewport);
}

/**
 * The preview's stage at `size`. It is fluid ({@link BeMusicStage.resize}): the player resizes it to the window, so the
 * preview fills any aspect ratio. Landscape gives keyboard charts wider lanes and keeps the BGA and the play's facts on the
 * right; a tall stage puts the BGA square across the top and the lanes in the band under it.
 */
export function createPreviewStage(
  size: { width: number; height: number },
  viewport?: Parameters<typeof previewJudgementInset>[1],
): BeMusicStage {
  const { width, height } = size;
  const portrait = resolvePreviewPortrait(size);
  if (portrait) {
    const playfield = { top: portrait.laneTop, judgementY: portrait.judgementY };
    return {
      width,
      height,
      playfield: { standard: playfield, touch: playfield },
      resolveBGARect: () => portrait.bga,
      resize: createPreviewStage,
    };
  }
  const variant = viewport?.playVariant;
  const keyboard =
    width >= height * PREVIEW_WIDE_RATIO && (variant === '24' || variant === '48')
      ? {
          left: STAGE_MARGIN,
          right: width * (variant === '24' ? 0.51 : 0.68),
          sideGap: 12,
          blackWeight: 0.84,
          wheelWeight: 1.65,
        }
      : undefined;
  const playfield = {
    top: 0,
    judgementY: height - previewJudgementInset(size, viewport),
    ...(keyboard ? { keyboard } : { maxRight: width / 2 - PREVIEW_GUTTER }),
  };
  return {
    width,
    height,
    playfield: { standard: playfield, touch: playfield },
    viewportAware: true,
    resolveBGARect: (playfieldRight) => resolvePreviewBGARect(playfieldRight, size, viewport),
    resize: createPreviewStage,
  };
}

export interface PreviewSkinOptions {
  /** A click on the stage pauses and resumes the play (`embedStageTapPauses`); on by default. */
  readonly stageTapPauses?: boolean;
  /** The play's mode, shown by the controls' AUTO checkbox; unset, the controls have no checkbox. */
  readonly autoPlay?: boolean;
  /**
   * The viewer changed the AUTO checkbox during the play. With it the controls follow the play's frames: the checkbox
   * shows who has the lanes, and a click on the stage pauses only while AUTO has them (`embedStageTapPauses`).
   */
  readonly onAutoPlayChange?: (autoPlay: boolean) => void;
  /** The sounds and invisible notes the options menu shows; the hi-speed it shows is the play's own. */
  readonly playbackOptions?: () => EmbedPlaybackOptions;
  readonly onPlaybackOptionChange?: (change: BeMusicPlaybackOptionChange) => void;
  /** The list the play was picked from, for the controls' playlist; unset, the controls have no playlist button. */
  readonly playlist?: BeMusicPlaylist | undefined;
  /** The viewer picked the playlist's chart or course at `index`. */
  readonly onPlaylistPick?: (index: number) => void;
}

/** The embed's Be-Music Skin: a DOM playfield and preview HUD, no Canvas of its own. */
export function createPreviewSkin(chrome: PreviewChrome, options: PreviewSkinOptions = {}): BeMusicSkin {
  return defineBeMusicSkin({
    apiVersion: BE_MUSIC_SKIN_API_VERSION,
    id: 'preview',
    label: 'Preview',
    description:
      'The embed preview: lanes on the left and the BGA on the right, or the BGA above the lanes on a tall screen, and video controls.',
    version: '0.0.0',
    author: { name: 'Be-Music' },
    license: 'MIT',
    fontLoads: [],
    context: '2d',
    stage: createPreviewStage({ width: STAGE_WIDTH, height: STAGE_HEIGHT }),
    portraitStage: createPreviewStage({ width: TALL_STAGE_WIDTH, height: TALL_STAGE_HEIGHT }),
    gameplay: {
      draw: drawPlayfield,
      drawsOnDOM: true,
      drawsBGA: true,
      drawsMines: true,
      drawsInvisibleNotes: true,
      drawsLaneCover: true,
      drawsMeasureLines: true,
    },
    select: { layout: { listX: 0, listTop: 0, listBottomInset: 0, rowHeight: 40 }, draw: drawNothing },
    result: { draw: drawNothing },
    dom: { gameplay: (container, actions) => mountPreviewGameplay(container, actions, chrome, options) },
  });
}

/** The preview only plays; the select and result screens are the embed's own. */
function drawNothing(): void {}

/** The playfield on one surface, for hosts without DOM screens. */
function drawPlayfield(
  { context, width, height }: BeMusicSurface<'2d'>,
  frame: Parameters<BeMusicSkin['gameplay']['draw']>[1],
): void {
  context.fillStyle = '#171717';
  context.fillRect(0, 0, width, height);
  paintPlayfieldParts(context as CanvasRenderingContext2D, resolvePlayfieldParts(frame, true));
}

/**
 * Leaves the play for the list (or the replay button). A paused play resumes first: the exit fade runs on the play
 * clock, so it would otherwise freeze on the pause.
 */
export function quitPreviewPlay(actions: Pick<BeMusicDOMGameplayActions, 'pause' | 'quit'>, paused: boolean): void {
  if (paused) actions.pause();
  actions.quit();
}

function mountPreviewGameplay(
  container: HTMLElement,
  actions: BeMusicDOMGameplayActions,
  chrome: PreviewChrome,
  options: PreviewSkinOptions,
): BeMusicDOMGameplayScreen {
  const document = container.ownerDocument;
  const registry = document.defaultView?.customElements;
  if (!registry) throw new Error('The preview needs a window with Custom Elements support.');
  defineBeMusicElements(registry, { theme: basecoatTheme });
  const playfield = document.createElement('be-music-playfield');
  playfield.setAttribute('preview', '');
  const hud = document.createElement('be-music-preview-hud');
  hud.stageTapPauses = options.stageTapPauses ?? true;
  hud.autoPlay = options.onAutoPlayChange === undefined ? undefined : options.autoPlay;
  hud.playlist = options.playlist;
  const showChrome = (): void => {
    const state = chrome.state();
    hud.volume = state.volume;
    hud.muted = state.muted;
    hud.fullscreen = state.fullscreen;
  };
  showChrome();
  const unsubscribe = chrome.subscribe(showChrome);
  /** The frame the HUD shows; a stage change shows at once, so its `stage` is current. */
  let previous: BeMusicDOMGameplayFrame | undefined;
  const listeners: Record<string, EventListener> = {
    'pause-request': () => actions.pause(),
    'quit-request': () => quitPreviewPlay(actions, previous?.stage === 'paused'),
    'seek-request': (event) => actions.seek((event as BeMusicUIEvent<'seek-request'>).detail.seconds),
    'volume-change': (event) => {
      const { volume, muted } = (event as BeMusicUIEvent<'volume-change'>).detail;
      chrome.setVolume(volume, muted);
    },
    'fullscreen-request': () => chrome.toggleFullscreen(),
    'auto-play-change': (event) =>
      options.onAutoPlayChange?.((event as BeMusicUIEvent<'auto-play-change'>).detail.autoPlay),
    'playback-option-change': (event) =>
      options.onPlaybackOptionChange?.((event as BeMusicUIEvent<'playback-option-change'>).detail),
    'activate-request': (event) => options.onPlaylistPick?.((event as BeMusicUIEvent<'activate-request'>).detail.index),
  };
  for (const [name, listener] of Object.entries(listeners)) hud.addEventListener(name, listener);
  container.append(playfield, hud);
  const idle = new ControlsIdleController(hud, document.defaultView!);
  let shownAtMs = -Infinity;
  return {
    update(frame) {
      idle.setPlaying(frame.stage === 'playing');
      const nowMs = performance.now();
      if (
        previous !== undefined &&
        previous.stage === frame.stage &&
        previous.seekable === frame.seekable &&
        previous.autoPlay === frame.autoPlay &&
        previous.layout.stage === frame.layout.stage &&
        nowMs - shownAtMs < HUD_INTERVAL_MS
      )
        return;
      previous = frame;
      shownAtMs = nowMs;
      if (options.onAutoPlayChange !== undefined) {
        hud.autoPlay = frame.autoPlay;
        hud.stageTapPauses = embedStageTapPauses(embedModeOfAutoPlay(frame.autoPlay));
      }
      if (options.playbackOptions !== undefined) {
        const { player, locked } = frame.state.view.hiSpeed;
        hud.playbackOptions = { ...options.playbackOptions(), hiSpeed: player, hiSpeedLocked: locked };
      }
      hud.frame = frame;
    },
    drawPlayfield(frame) {
      playfield.frame = frame;
    },
    dispose() {
      idle.dispose();
      unsubscribe();
      for (const [name, listener] of Object.entries(listeners)) hud.removeEventListener(name, listener);
      playfield.remove();
      hud.remove();
    },
  };
}
