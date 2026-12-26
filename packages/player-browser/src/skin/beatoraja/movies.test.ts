import { normalizeBeatorajaImages } from '@be-music/skin-beatoraja';
import { Texture, TextureSource, VideoSource } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { playBeatorajaMovies, withMoviePicture } from './movies.ts';

function movieTexture() {
  const video = { loop: false, currentTime: 12, play: vi.fn(() => Promise.resolve()), pause: vi.fn() };
  const source = new VideoSource({
    resource: video as unknown as HTMLVideoElement,
    width: 1920,
    height: 1080,
    autoLoad: false,
    autoPlay: false,
  });
  return { video, texture: new Texture({ source }) };
}

const still = () => new Texture({ source: new TextureSource({ resource: new Uint8Array(4), width: 64, height: 64 }) });

describe('withMoviePicture', () => {
  const [image] = normalizeBeatorajaImages([
    { id: 'bg', src: 1, x: 10, y: 20, w: 300, h: 200, divx: 2, divy: 3, cycle: 500, ref: 40, len: 2 },
  ]);

  it('shows the whole picture of a movie, whatever the image cuts out', () => {
    expect(withMoviePicture(image!, movieTexture().texture)).toMatchObject({
      id: 'bg',
      src: 1,
      x: 0,
      y: 0,
      w: 1920,
      h: 1080,
      divx: 1,
      divy: 1,
      len: 1,
      cycle: 0,
    });
  });

  it('leaves an image of any other source as it is', () => {
    expect(withMoviePicture(image!, still())).toBe(image);
    expect(withMoviePicture(image!, undefined)).toBe(image);
  });
});

describe('playBeatorajaMovies', () => {
  it('loops a movie from its start while a screen shows it', () => {
    const { video, texture } = movieTexture();
    const textures = { values: () => [still(), texture].values() };
    const release = playBeatorajaMovies(textures);
    expect(video).toMatchObject({ loop: true, currentTime: 0 });
    expect(video.play).toHaveBeenCalledTimes(1);

    // The screen is built again: the new one opens before the old one closes.
    video.currentTime = 5;
    const releaseRebuilt = playBeatorajaMovies(textures);
    release();
    release();
    expect(video.currentTime).toBe(5);
    expect(video.pause).not.toHaveBeenCalled();

    releaseRebuilt();
    expect(video.pause).toHaveBeenCalledTimes(1);
    playBeatorajaMovies(textures);
    expect(video.currentTime).toBe(0);
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it('survives a browser that refuses to play', async () => {
    const { video, texture } = movieTexture();
    video.play.mockImplementation(() => Promise.reject(new Error('NotAllowedError')));
    playBeatorajaMovies({ values: () => [texture].values() })();
    await Promise.resolve();
    expect(video.pause).toHaveBeenCalledTimes(1);
  });
});
