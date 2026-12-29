import { applyBMSColorKey, reduceVideoColors, type BmsARGB, type VideoColorDepth } from '@be-music/chart-model';
import { Texture } from 'pixi.js';
import { canDrawBGAPixelsOnGPU, drawBGAPixelsOnGPU } from './bga-gpu-pixels.ts';

const dynamicCanvases = new WeakSet<object>();
export function isColorKeyVideoCanvas(resource: object): boolean {
  return dynamicCanvases.has(resource);
}

/**
 * Key decoded video pixels before sub-region views are cut; every alias shares the live native-size canvas. A
 * `#VIDEOCOLORS` reduces the colours of its video the same way. Each frame is worked on the shared GPU context
 * (`bga-gpu-pixels.ts`), or on the CPU where WebGL2 is unavailable.
 */
export function createColorKeyVideoTexture(
  video: HTMLVideoElement,
  keys: { bmsColorKey?: BmsARGB; swBGAColorKey?: BmsARGB; colorDepth?: VideoColorDepth },
): {
  texture: Texture;
  dispose: () => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, video.videoWidth);
  canvas.height = Math.max(1, video.videoHeight);
  const onGPU = canDrawBGAPixelsOnGPU();
  // Only the CPU path reads the pixels back; on the GPU path the canvas stays on the GPU.
  const context = canvas.getContext('2d', { willReadFrequently: !onGPU })!;
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  dynamicCanvases.add(canvas);
  let disposed = false;
  let callback: number | undefined;
  const update = (): void => {
    if (disposed || !video.videoWidth || !video.videoHeight || video.readyState < 2) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    try {
      if (onGPU && drawBGAPixelsOnGPU(video, canvas.width, canvas.height, keys, context)) {
        texture.source.update();
        return;
      }
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(video, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      // EXBMP compares the inserted alpha of opaque movies against zero.
      if (keys.bmsColorKey) applyBMSColorKey(pixels.data, keys.bmsColorKey, false);
      if (keys.swBGAColorKey) applyBMSColorKey(pixels.data, keys.swBGAColorKey, true);
      if (keys.colorDepth) reduceVideoColors(pixels.data, keys.colorDepth);
      context.putImageData(pixels, 0, 0);
      texture.source.update();
    } catch {
      /* A seeking/not-yet-buffered video is retried on the next decoded frame. */
    }
  };
  const next = (): void => {
    if (disposed) return;
    update();
    callback = video.requestVideoFrameCallback?.(next);
  };
  for (const event of ['loadeddata', 'seeked', 'timeupdate']) video.addEventListener(event, update);
  update();
  callback = video.requestVideoFrameCallback?.(next);
  return {
    texture,
    dispose: () => {
      disposed = true;
      if (callback !== undefined) video.cancelVideoFrameCallback?.(callback);
      for (const event of ['loadeddata', 'seeked', 'timeupdate']) video.removeEventListener(event, update);
      dynamicCanvases.delete(canvas);
    },
  };
}
