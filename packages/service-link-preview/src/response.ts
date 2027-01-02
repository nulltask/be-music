import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { linkCardVersion, type LinkCard } from './card.ts';
import type { LinkCardPictures } from './pictures.ts';

/** Draws a card as a PNG: `drawLinkCard` of `./worker` in a Worker, of `./node` in Node. */
export type DrawLinkCard = (card: LinkCard, pictures?: LinkCardPictures) => Promise<Uint8Array>;

/**
 * Draws with the renderer `load` imports, which brings the typefaces and resvg with it: only a request for a card pays
 * for them.
 */
export const loadedOnDraw =
  (load: () => Promise<{ drawLinkCard: DrawLinkCard }>): DrawLinkCard =>
  async (card, pictures) =>
    (await load()).drawLinkCard(card, pictures);

/**
 * Previews ask again every time, so a page that is taken down, renamed or hidden loses its picture at once; the caller
 * reads the page's data before it answers.
 */
const HEADERS = {
  'content-type': 'image/png',
  'cache-control': 'public, no-cache',
  'x-content-type-options': 'nosniff',
} as const;

/** The cache of the data centre a Worker runs in; `undefined` outside a Worker. */
export const workerCache = (): Cache | undefined =>
  typeof caches === 'undefined' ? undefined : (caches as unknown as { default?: Cache }).default;

/** How long the data centre keeps a drawn picture. */
const DRAWN_CACHE = 'public, max-age=604800';

/**
 * The answer to a request for `card`. The Worker's cache keeps the drawn picture under what it says and shows, at a URL of
 * `origin` no route answers, so a card is drawn once per data centre until it changes. `cache` is `undefined` where
 * there is none.
 */
export async function linkCardResponse(
  card: LinkCard,
  draw: DrawLinkCard,
  options: {
    origin: string;
    pictures?: LinkCardPictures | undefined;
    cache?: Pick<Cache, 'match' | 'put'> | undefined;
    keep?: (work: Promise<unknown>) => void;
  },
): Promise<Response> {
  const { origin, pictures = {}, cache, keep } = options;
  const shown = Object.entries(pictures)
    .filter(([, file]) => file !== undefined)
    .map(([name, file]) => `-${name}-${typeof file === 'string' ? file : sha256HexOfBytes(file).slice(0, 16)}`);
  const key = new URL(`/.link-cards/${linkCardVersion(card)}${shown.join('')}.png`, origin).href;
  const drawn = await cache?.match(key);
  if (drawn !== undefined) return new Response(drawn.body, { headers: HEADERS });
  const picture = new Uint8Array(await draw(card, pictures));
  const stored = cache?.put(key, new Response(picture, { headers: { ...HEADERS, 'cache-control': DRAWN_CACHE } }));
  if (stored !== undefined) {
    const settled = stored.catch((error: unknown) => console.warn('A link card was not cached', error));
    if (keep === undefined) await settled;
    else keep(settled);
  }
  return new Response(picture, { headers: HEADERS });
}
