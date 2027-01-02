import { eq } from 'drizzle-orm';
import { openDatabase } from '../db/client.ts';
import { courseScore, score } from '../db/schema.ts';
import { ICONS } from './icons.generated.ts';
import type { PageContext } from './page.ts';

/** A player or moderator can hide a play without changing its card URL. */
const CARD_CACHE = 'public, no-cache';

let defaultCard: Uint8Array<ArrayBuffer> | undefined;
/** The site's card, for what has none of its own. */
export function defaultCardBytes(): Uint8Array<ArrayBuffer> {
  if (defaultCard === undefined) {
    const text = atob(ICONS.ogDefault.base64);
    defaultCard = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) defaultCard[i] = text.charCodeAt(i);
  }
  return defaultCard;
}

/** A stored card, or the site's default card when there is none (or its object is gone). */
async function cardResponse(c: PageContext, cardKey: string | null) {
  if (cardKey !== null) {
    const object = await c.env.BLOBS.get(cardKey);
    if (object !== null) {
      return c.body(object.body, 200, {
        'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
        'cache-control': CARD_CACHE,
        'x-content-type-options': 'nosniff',
      });
    }
  }
  return c.body(defaultCardBytes(), 200, { 'content-type': 'image/png', 'cache-control': CARD_CACHE });
}

/** A play's share card (og:image): the one its player's browser drew, or the site's default card. */
export async function scoreCardImage(c: PageContext<'/scores/:id/card'>) {
  const found = await openDatabase(c.env.DB).query.score.findFirst({
    where: eq(score.id, c.req.param('id')),
    columns: { cardKey: true, hidden: true },
  });
  if (found === undefined || found.hidden) return c.body('Not Found', 404);
  return cardResponse(c, found.cardKey);
}

/** A course run's share card (og:image), as `scoreCardImage`. */
export async function courseScoreCardImage(c: PageContext<'/course-scores/:id/card'>) {
  const found = await openDatabase(c.env.DB).query.courseScore.findFirst({
    where: eq(courseScore.id, c.req.param('id')),
    columns: { cardKey: true, hidden: true },
  });
  if (found === undefined || found.hidden) return c.body('Not Found', 404);
  return cardResponse(c, found.cardKey);
}
