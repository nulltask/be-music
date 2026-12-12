import { describe, expect, it } from 'vite-plus/test';
import { withSearchIndexing } from './search-indexing.ts';

describe('withSearchIndexing', () => {
  it('keeps the preview out of search engines, leaving the rest of the response alone', async () => {
    const response = new Response('page', { status: 404, headers: { 'content-type': 'text/html' } });
    const served = withSearchIndexing(response, {
      PLAY_ENVIRONMENT: 'preview',
      PUBLIC_ORIGIN: 'https://play.preview.example.com',
    });
    expect(served.headers.get('x-robots-tag')).toBe('noindex');
    expect(served.headers.get('content-type')).toBe('text/html');
    expect(served.status).toBe(404);
    expect(await served.text()).toBe('page');
  });

  it('leaves production open to search engines', () => {
    const response = new Response('page');
    const served = withSearchIndexing(response, {
      PLAY_ENVIRONMENT: 'production',
      PUBLIC_ORIGIN: 'https://play.example.com',
    });
    expect(served).toBe(response);
    expect(served.headers.has('x-robots-tag')).toBe(false);
  });
});
