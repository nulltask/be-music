import { expect, test, vi } from 'vite-plus/test';
import type { LinkCard } from './card.ts';
import { linkCardResponse, loadedOnDraw, type DrawLinkCard } from './response.ts';

const CARD: LinkCard = { service: 'Registry', kind: 'Track', title: 'Air' };
const origin = 'https://registry.example';

function memoryCache() {
  const entries = new Map<string, Response>();
  return {
    entries,
    match: async (key: RequestInfo | URL) => entries.get(String(key))?.clone(),
    put: async (key: RequestInfo | URL, response: Response) => void entries.set(String(key), response),
  };
}

test('a card is drawn once until what it says changes', async () => {
  const cache = memoryCache();
  const draw = vi.fn(async (card: LinkCard) => new TextEncoder().encode(card.title));
  for (const card of [CARD, CARD, { ...CARD, title: 'Water' }]) {
    const response = await linkCardResponse(card, draw, { origin, cache });
    expect(await response.text()).toBe(card.title);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('public, no-cache');
  }
  expect(draw).toHaveBeenCalledTimes(2);
});

test('a card is drawn again when one of its pictures changes', async () => {
  const cache = memoryCache();
  const draw = vi.fn<DrawLinkCard>(async () => Uint8Array.of(1));
  const pictures = [
    {},
    { avatar: undefined },
    { avatar: Uint8Array.of(1) },
    { avatar: Uint8Array.of(2) },
    { icon: Uint8Array.of(2) },
  ];
  for (const shown of [...pictures, ...pictures])
    await linkCardResponse(CARD, draw, { origin, cache, pictures: shown });
  expect(draw.mock.calls.map(([, shown]) => shown)).toEqual([pictures[0], ...pictures.slice(2)]);
});

test('a card is answered without a cache and when the cache fails', async () => {
  const draw = async () => Uint8Array.of(1);
  expect((await linkCardResponse(CARD, draw, { origin })).status).toBe(200);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const cache = { match: async () => undefined, put: async () => Promise.reject(new Error('full')) };
  expect((await linkCardResponse(CARD, draw, { origin, cache })).status).toBe(200);
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});

test('the renderer is loaded for a card alone, and is given its pictures', async () => {
  const drawLinkCard = vi.fn<DrawLinkCard>(async () => Uint8Array.of(1));
  const load = vi.fn(async () => ({ drawLinkCard }));
  const draw = loadedOnDraw(load);
  expect(load).not.toHaveBeenCalled();
  const pictures = { avatar: Uint8Array.of(1), avatarShape: 'circle' as const };
  await linkCardResponse(CARD, draw, { origin, pictures });
  expect(drawLinkCard).toHaveBeenCalledWith(CARD, pictures);
});
