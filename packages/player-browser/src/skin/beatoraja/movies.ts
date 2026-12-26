/**
 * A beatoraja skin's movie sources (`SkinSourceMovie`): a `source[]` whose file is a video. An image cut from one shows
 * the whole picture, and the movie loops from its start on every screen that shows it.
 */

import type { BeatorajaImageElement } from '@be-music/skin-beatoraja';
import { VideoSource, type Texture } from 'pixi.js';
import type { BeatorajaTextureCache } from './textures.ts';

/** `image` with the whole picture for its only cell when its source is a movie, else as it is. */
export function withMoviePicture(image: BeatorajaImageElement, texture: Texture | undefined): BeatorajaImageElement {
  if (!(texture?.source instanceof VideoSource)) return image;
  return { ...image, x: 0, y: 0, w: texture.width, h: texture.height, divx: 1, divy: 1, len: 1, cycle: 0 };
}

/** How many screens show each movie. A kit's textures stay cached, and a rebuilt screen overlaps the one it replaces. */
const showing = new WeakMap<HTMLVideoElement, number>();

/**
 * Plays a kit's movies from their start for a screen that opens, until the function returned is called. A movie stays
 * paused while no screen shows it.
 */
export function playBeatorajaMovies(textures: Pick<BeatorajaTextureCache, 'values'>): () => void {
  const movies: HTMLVideoElement[] = [];
  for (const { source } of textures.values()) {
    if (source instanceof VideoSource) movies.push(source.resource as HTMLVideoElement);
  }
  for (const movie of movies) {
    const screens = showing.get(movie) ?? 0;
    showing.set(movie, screens + 1);
    if (screens > 0) continue;
    movie.loop = true;
    movie.currentTime = 0;
    // Refused until the page has had a click, or dropped when the screen closes before it starts.
    movie.play().catch(() => {});
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const movie of movies) {
      const screens = (showing.get(movie) ?? 1) - 1;
      showing.set(movie, screens);
      if (screens === 0) movie.pause();
    }
  };
}
