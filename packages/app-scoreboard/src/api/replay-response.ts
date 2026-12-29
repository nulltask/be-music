import type { Context } from 'hono';
import type { AppEnv } from '../app.ts';
import { withoutChartPath } from '../scores/chart-path.ts';
import { readStoredText } from '../scores/stored-json.ts';

/**
 * A stored replay, of a play or a course run, as `loadReplayAccess` or `loadCourseReplayAccess` lets the viewer read it.
 * The replay never changes, but who may read it does (its player hides the play), so no cache answers for the service:
 * a public one is checked again on every read, and a private one is not kept. One stored while players still sent the
 * chart's path is served without it.
 */
export async function replayResponse(
  c: Context<AppEnv>,
  access: { key: string; public: boolean } | undefined,
): Promise<Response> {
  const object = access === undefined ? null : await c.env.BLOBS.get(access.key);
  if (access === undefined || object === null) return c.json({ error: 'not-found' }, 404);
  const text = withoutChartPath(await readStoredText(object));
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')), {
    headers: {
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'cache-control': access.public ? 'public, no-cache' : 'private, no-store',
    },
    encodeBody: 'manual',
  });
}
