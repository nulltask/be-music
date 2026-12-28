import type { Texture } from 'pixi.js';
import { logger } from '../../logger.ts';
import { decodeDDSImageData, resolveLR2AssetBytes, type LR2Skin } from '@be-music/skin-lr2';
import {
  attachBlobURLToTexture,
  loadVideoTexture,
  loadTextureFromBytes,
  prepareVideoStream,
  registerImageDecoder,
} from '../../media/textures.ts';

const log = logger('lr2-texture');

const VIDEO_PATH = /\.(?:mp4|m4v|webm|ogv|mpg|mpeg|m1v|m2v|wmv|avi)$/i;

// The generic image / video loaders live in `media/textures.ts`; re-export them so existing importers of this module
// (and the `@be-music/player-browser/skin` barrel) keep resolving the same symbols.
export {
  attachBlobURLToTexture,
  destroyTextureAndRevokeBlobURL,
  loadTextureFromBytes,
  loadVideoTexture,
  type LoadTextureOptions,
  type VideoTextureHandle,
  type VideoTranscodeOptions,
} from '../../media/textures.ts';

// Browsers don't decode DDS natively, and LR2 themes like LITONE4 ship every skin texture as `.dds`. Plug the in-tree
// decoder into the shared loader at module load so every `loadTextureFromBytes` call (skin chrome, fonts, BGA) keeps
// handling the format. Unsupported DDS variants (DXT-compressed, R5G6B5, etc.) return `undefined` from the decoder and
// fall through to the blob path, which then fails gracefully.
registerImageDecoder('.dds', decodeDDSImageData);

/**
 * Resolves an LR2 skin asset (image, font sheet, etc.) to a Pixi texture using the skin's bundled file map. Honors the
 * skin's `#TRANSCOLOR` chroma key.
 */
export async function loadSkinAssetTexture(skin: LR2Skin, path: string): Promise<Texture | undefined> {
  const bytes = resolveLR2AssetBytes(skin, path);
  if (!bytes) {
    return undefined;
  }
  if (VIDEO_PATH.test(path)) {
    const handle = await loadVideoTexture(path, bytes);
    if (!handle) {
      log.warn(`cannot play the skin video ${path}`);
      return undefined;
    }
    attachBlobURLToTexture(handle.texture, handle.objectURL);
    handle.video.loop = true;
    void handle.video.play().catch(() => {});
    return handle.texture;
  }
  const texture = await loadTextureFromBytes(path, bytes, skin.transparentColor);
  if (!texture) log.warn(`cannot decode the skin image ${path}`);
  return texture;
}

/** Starts transcoding the videos among `paths`, for a screen of `skin` that comes later ({@link prepareVideoStream}). */
export function prepareSkinVideos(skin: LR2Skin, paths: Iterable<string>): void {
  for (const path of paths) {
    const bytes = VIDEO_PATH.test(path) ? resolveLR2AssetBytes(skin, path) : undefined;
    if (bytes) void prepareVideoStream(path, bytes);
  }
}
