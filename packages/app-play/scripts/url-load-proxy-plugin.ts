// The dev server's `/__url-load-proxy?url=<https URL>`, which the deployed `play` Worker answers in production
// (`packages/worker-play/src/url-load-proxy.ts`).

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite-plus';

const URL_LOAD_PROXY_PATH = '/__url-load-proxy';
// The same User-Agent the deployed proxy sends (`packages/worker-play/src/url-load-proxy.ts`), so the dev server meets
// a host that refuses a request without one, or keys on it, the way production does.
const URL_LOAD_PROXY_USER_AGENT = 'Be-Music URL proxy (+https://play.be-music.app)';

function resolveURLLoadProxyTarget(rawURL: string | null): URL {
  if (!rawURL) {
    throw new Error('missing url query parameter');
  }
  const target = new URL(rawURL);
  if (target.protocol !== 'https:') {
    throw new Error('only https proxy targets are allowed');
  }
  if (target.username || target.password) {
    throw new Error('proxy target credentials are not allowed');
  }
  return target;
}

/** Answers one proxy request; an upstream that fails, before or while it sends the body, gives a 502. */
export async function answerURLLoadProxyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  fetcher: (input: URL, init: RequestInit) => Promise<Response> = fetch,
): Promise<void> {
  // As the deployed proxy: what another site sends runs no script on the player's origin.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.end('Method Not Allowed');
    return;
  }

  let target: URL;
  try {
    const requestURL = new URL(req.url ?? '/', 'http://localhost');
    target = resolveURLLoadProxyTarget(requestURL.searchParams.get('url'));
  } catch (error) {
    res.statusCode = 400;
    res.end(error instanceof Error ? error.message : 'invalid proxy target');
    return;
  }

  let upstream: Response;
  let data: Buffer | undefined;
  try {
    upstream = await fetcher(target, {
      method: req.method,
      headers: { 'user-agent': URL_LOAD_PROXY_USER_AGENT },
      redirect: 'follow',
    });
    // Read the whole body before setting anything on the answer: the upstream can still drop the connection here, and
    // the 502 must not carry its status or content type.
    if (req.method === 'GET') data = Buffer.from(await upstream.arrayBuffer());
  } catch (error) {
    res.statusCode = 502;
    res.end(`failed to fetch ${target.href}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  // The upstream's reason phrase stays out: Node throws on one with characters outside Latin-1.
  res.statusCode = upstream.status;
  res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (data) res.setHeader('Content-Length', String(data.byteLength));
  res.end(data);
}

export function urlLoadProxyPlugin(): Plugin {
  return {
    name: 'be-music:url-load-proxy',
    configureServer(server) {
      server.middlewares.use(URL_LOAD_PROXY_PATH, (req, res, next) => {
        // An unhandled rejection would end the dev server.
        answerURLLoadProxyRequest(req, res).catch(next);
      });
    },
  };
}
