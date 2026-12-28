// Side-effect import: registers Pixi's `PrepareSystem` on the renderer so {@link uploadTextures} can drive eager GPU
// uploads. Pixi v8 deliberately ships the prepare module out of the default bundle (it's a large optional system that
// not every app needs); the import has to land before any `Application.init` runs that expects `renderer.prepare` to
// exist.
import 'pixi.js/prepare';
import { VideoSource, type Renderer, type Texture } from 'pixi.js';
import { logger } from '../../logger.ts';

const log = logger('gameplay');

// Match Pixi's default uploads per frame. A separate await per image costs a tick even for cached sheets.
const UPLOAD_BATCH_SIZE = 4;

/**
 * Hands `textures` to Pixi's `PrepareSystem` so the renderer's GPU upload happens NOW, before the first frame that
 * would otherwise touch them. Without this, Pixi defers the upload to the moment a sprite first samples each texture —
 * which means the chart's opening frames pay the cumulative `texSubImage2D` cost of the entire skin sheet (and,
 * mid-chart, the first BGA cue stalls on its image upload). Eager-uploading while a play loads spreads the work across
 * the decide screen's window, where the play isn't visible yet.
 *
 * The PrepareSystem is conditionally optional — the static `import 'pixi.js/prepare'` at the top of this module
 * registers it when bundled, but its presence is still detected defensively so a future tree-shaking config that
 * eliminates the side-effect import doesn't break loading at runtime. When absent the upload is skipped; first-frame
 * stutter returns to the pre-PrepareSystem baseline but nothing else breaks.
 *
 * Errors thrown by the upload (e.g. a corrupt texture, a transient WebGL context loss) are logged and the loop stops —
 * there's no point queuing more uploads on a renderer that just rejected one. The textures not yet uploaded fall
 * through to lazy upload on first paint, which is the original behavior. `isCancelled` stops the loop between batches
 * (the play was disposed).
 */
export async function uploadTextures(
  renderer: Renderer | undefined,
  textures: Iterable<Texture | undefined>,
  isCancelled: () => boolean,
): Promise<void> {
  if (!renderer) return;
  type PrepareLike = { upload: (resource: Texture | Texture[]) => Promise<unknown> };
  const prepare = (renderer as { prepare?: PrepareLike }).prepare;
  if (!prepare || typeof prepare.upload !== 'function') return;
  const seen = new Set<Texture['source']>();
  let batch: Texture[] = [];
  const flush = async (): Promise<boolean> => {
    try {
      await prepare.upload(batch.length === 1 ? batch[0]! : batch);
      batch = [];
      return true;
    } catch (error) {
      log.warn('prepare.upload failed; falling back to lazy upload for the rest', error);
      return false;
    }
  };
  for (const texture of textures) {
    if (isCancelled()) return;
    if (!texture || texture.destroyed || seen.has(texture.source)) continue;
    seen.add(texture.source);
    // The BGA loader waits for the first decoded frame. Upload it before the cue so the first video
    // copy cannot stall the playfield. Pixi's prepare queue runs on a later tick, when disposal or a
    // seek may already have invalidated the frame. Check and upload in the same turn for WebGPU.
    if (texture.source instanceof VideoSource) {
      const source = texture.source;
      const video = source.resource;
      if (!source.isValid || video.readyState < 2 || video.seeking) continue;
      try {
        renderer.texture.initSource(source);
      } catch (error) {
        log.warn('Video upload failed; falling back to lazy upload', error);
      }
      continue;
    }
    batch.push(texture);
    if (batch.length === UPLOAD_BATCH_SIZE && !(await flush())) return;
  }
  if (batch.length > 0 && !isCancelled()) await flush();
}
