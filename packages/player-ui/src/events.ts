import type { FolderFilter } from '@be-music/player-scene-model';
import type { BeMusicPlayOptions as PlayOptions } from '@be-music/player-skin-sdk';
import type { BeMusicPlaybackOptions } from './models.ts';

export type BeMusicPlayOptionChange = {
  [K in keyof PlayOptions]: { key: K; value: PlayOptions[K] };
}[keyof PlayOptions];

/** One option of the playback controls' menu and its new value. */
export type BeMusicPlaybackOptionChange = {
  [K in keyof Omit<BeMusicPlaybackOptions, 'hiSpeedLocked'>]: { key: K; value: BeMusicPlaybackOptions[K] };
}[keyof Omit<BeMusicPlaybackOptions, 'hiSpeedLocked'>];

/** Semantic requests carry data, never engine instances or callback functions. */
export interface BeMusicUIEventMap {
  'pause-request': undefined;
  'retry-request': undefined;
  'quit-request': undefined;
  'continue-request': undefined;
  'cancel-request': undefined;
  'back-request': undefined;
  'readme-request': undefined;
  /** `<be-music-readme-dialog>`: the player asked to close it (its close button, Escape or the backdrop). */
  'readme-close': undefined;
  /** `<be-music-readme-dialog>`: the player chose the text file at `index` of its tabs. */
  'readme-tab': { index: number };
  'gesture-request': undefined;
  'play-request': { autoPlay: boolean };
  'auto-play-change': { autoPlay: boolean };
  'selection-change': { index: number };
  'activate-request': { index: number };
  'folder-filter-change': FolderFilter | undefined;
  'search-change': { value: string };
  'play-option-change': BeMusicPlayOptionChange;
  'seek-request': { seconds: number };
  'volume-change': { volume: number; muted: boolean };
  'fullscreen-request': undefined;
  'playback-option-change': BeMusicPlaybackOptionChange;
  /** `<be-music-chart-score>`: the bars selected (`first`..`last`), the bar pressed, and whether it extended the run. */
  'bar-selection-change': { first: number; last: number; bar: number; extend: boolean };
}
export type BeMusicUIEvent<K extends keyof BeMusicUIEventMap> = CustomEvent<BeMusicUIEventMap[K]>;
