import type { PlayEnvironment } from '@be-music/app-play/app-title';

const PREVIEW_PLAY_HOST = 'play.preview.be-music.app';

/**
 * The deployment a Worker serves: its `PLAY_ENVIRONMENT` binding (cloudflare.config.ts), which a deployment on any host
 * sets, else its public origin (`PUBLIC_ORIGIN`).
 */
export function playEnvironment(env: {
  PLAY_ENVIRONMENT?: string;
  PUBLIC_ORIGIN: string;
}): Exclude<PlayEnvironment, 'development'> {
  if (env.PLAY_ENVIRONMENT === 'preview' || env.PLAY_ENVIRONMENT === 'production') return env.PLAY_ENVIRONMENT;
  return playEnvironmentOfOrigin(env.PUBLIC_ORIGIN);
}

/** The deployment a Worker serves, from its public origin: the official preview host is the preview. */
export function playEnvironmentOfOrigin(origin: string): Exclude<PlayEnvironment, 'development'> {
  return new URL(origin).hostname.toLowerCase() === PREVIEW_PLAY_HOST ? 'preview' : 'production';
}
