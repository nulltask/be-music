import { Texture, VideoSource, type Renderer } from 'pixi.js';
import { expect, test, vi } from 'vite-plus/test';
import { uploadTextures } from './texture-upload.ts';

test('prepares the decoded video frame before gameplay, skipping videos without frame data', async () => {
  const upload = vi.fn(async () => {});
  const initSource = vi.fn();
  const renderer = { prepare: { upload }, texture: { initSource } } as unknown as Renderer;
  const video = (readyState: number, seeking = false, videoWidth = 1920) => {
    const resource = { readyState, seeking, videoWidth, videoHeight: 1080 } as HTMLVideoElement;
    return new Texture({ source: new VideoSource({ resource, autoLoad: false, autoPlay: false }) });
  };
  const ready = video(2);
  await uploadTextures(renderer, [video(1), video(2, true), video(2, false, 0), ready, Texture.WHITE], () => false);
  expect(initSource).toHaveBeenCalledExactlyOnceWith(ready.source);
  expect(upload).toHaveBeenCalledExactlyOnceWith(Texture.WHITE);
});
