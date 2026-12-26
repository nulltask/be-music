import { ImageSource, Rectangle, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { resolveSmoothTexture, setTextureSmoothing } from './smooth-texture.ts';

const sheet = () =>
  new Texture({
    source: new ImageSource({ resource: { width: 64, height: 32 } as unknown as ImageBitmap, scaleMode: 'nearest' }),
  });

describe('resolveSmoothTexture', () => {
  it('gives the same frame of a bilinear source, which every crop of the sheet shares', () => {
    const texture = sheet();
    const crop = new Texture({ source: texture.source, frame: new Rectangle(8, 4, 16, 8) });
    const smooth = resolveSmoothTexture(crop);
    expect(smooth.source.scaleMode).toBe('linear');
    expect(smooth.source.resource).toBe(texture.source.resource);
    expect(smooth.frame).toMatchObject({ x: 8, y: 4, width: 16, height: 8 });
    expect(texture.source.scaleMode).toBe('nearest');
    expect(resolveSmoothTexture(crop)).toBe(smooth);
    expect(resolveSmoothTexture(texture).source).toBe(smooth.source);
    expect(resolveSmoothTexture(smooth)).toBe(smooth);
  });

  it('frees the bilinear source with the sheet', () => {
    const texture = sheet();
    const smooth = resolveSmoothTexture(texture);
    texture.destroy(true);
    expect(smooth.source.destroyed).toBe(true);
  });

  it('leaves a single pixel as it is and turns any other source smooth itself', () => {
    expect(resolveSmoothTexture(Texture.WHITE)).toBe(Texture.WHITE);
    const video = new Texture({
      source: new TextureSource({ resource: new Uint8Array(4), width: 8, height: 8, scaleMode: 'nearest' }),
    });
    expect(resolveSmoothTexture(video)).toBe(video);
    expect(video.source.scaleMode).toBe('linear');
    setTextureSmoothing(video, false);
    expect(video.source.scaleMode).toBe('nearest');
  });
});
