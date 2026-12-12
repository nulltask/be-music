import { playEnvironment } from './app-environment.ts';

/**
 * `response` with `X-Robots-Tag: noindex` in the preview, whose embed and assets are open to anyone
 * (docs/services.md section 2.1). Production passes through untouched.
 */
export function withSearchIndexing(response: Response, env: Parameters<typeof playEnvironment>[0]): Response {
  if (playEnvironment(env) === 'production') return response;
  const served = new Response(response.body, response);
  served.headers.set('x-robots-tag', 'noindex');
  return served;
}
