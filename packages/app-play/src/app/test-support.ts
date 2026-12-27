// What the routes' tests share.

import type { PlayScene, SelectScene } from '@be-music/player-browser/host';
import type { PlayerRouter, PlayerScene } from '../types.ts';
import { SceneRouter } from './scene-router.ts';

/** The scene router on a stage that shows nothing: its navigations go stale, and interrupt the run, as the app's do. */
export function stagelessRouter(onInterrupt?: () => void): PlayerRouter {
  return new SceneRouter<PlayerScene, PlayScene, SelectScene>({
    host: { setScene: async () => {} },
    recorder: { finalize: async () => {} },
    ...(onInterrupt !== undefined ? { onInterrupt } : {}),
  });
}
