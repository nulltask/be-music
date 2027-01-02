import {
  linkCardResponse,
  linkCardVersion,
  workerCache,
  type DrawLinkCard,
  type LinkCard,
  type LinkCardFact,
  type LinkCardPictures,
} from '@be-music/service-link-preview';
import type { RegistryChartTrack } from '@be-music/registry-schema';
import type { Hono } from 'hono';
import type { AppEnv } from '../app.ts';
import { avatarFile } from '../avatars.ts';
import { loadCourseDetail } from '../courses/detail.ts';
import { countCoursePlayers } from '../courses/ranking.ts';
import { openDatabase } from '../db/client.ts';
import { loadEvent } from '../events.ts';
import { countPlayers } from '../ranking.ts';
import { registryChartPictures, registryChartTracks } from '../registry.ts';
import { defaultCardBytes } from './card.ts';
import { loadChart, loadChartset, loadChartsetCharts, loadPlayer } from './data.ts';
import { chartTitle, difficultyName, formatLaneMode, RULESET_LABELS } from './format.ts';
import { redirectFormerHandle } from './former-handle.ts';
import type { Messages } from './i18n/index.ts';
import type { PageMeta } from './layout.ts';
import { pageLocale, pageMessages, type PageContext } from './page.ts';
import { resolveDisplayRuleset } from './preferences.ts';
import { loadPlayerStats } from './stats.ts';

/*
 * The pictures of the link previews of charts, courses, players, chartsets and events (docs/scoreboard.md section 11),
 * drawn by the Worker. A play's and a course run's are drawn by their player's browser instead (card.ts).
 */

/** Whom or what a card is about, which its page knows too; the figures are read when the picture is drawn. */
type CardSubject = Omit<LinkCard, 'service' | 'facts'>;

interface DrawnCard {
  subject: CardSubject;
  facts: LinkCardFact[];
  pictures?: LinkCardPictures;
}

/** Cards compare players under one ruleset, whoever asks: a picture is shared, and has no viewer. */
const CARD_RULESET = resolveDisplayRuleset(undefined);

const blank = (value: string | null | undefined) => (value?.trim() ? value : null);

/** A chart's name and artist: its plays' own first, then those the Registry publishes it under. */
export function chartNames(
  chart: { chartFingerprint: string; title: string | null; artist: string | null },
  tracks: readonly RegistryChartTrack[],
): { title: string; artist: string | null } {
  const [named] = tracks;
  return {
    title: chartTitle(blank(chart.title) ?? named?.chartTitle ?? named?.title ?? null, chart.chartFingerprint),
    artist: blank(chart.artist) ?? named?.artist ?? null,
  };
}

/** What each kind's card is about, by what its page shows at the top. */
export const cardSubjects = {
  chart: (t: Messages, names: { title: string; artist: string | null }, subtitle: string | null): CardSubject => ({
    kind: t.linkCard.chart,
    title: blank(subtitle) === null ? names.title : `${names.title} ${subtitle}`,
    subtitle: names.artist ?? undefined,
  }),
  course: (t: Messages, course: { name: string; kind: keyof Messages['course']['kinds'] }): CardSubject => ({
    kind: t.linkCard.course,
    title: course.name,
    subtitle: t.course.kinds[course.kind],
  }),
  player: (t: Messages, player: { displayName: string; handle: string }): CardSubject => ({
    kind: t.linkCard.player,
    title: player.displayName,
    subtitle: `@${player.handle}`,
  }),
  chartset: (t: Messages, chartset: { title: string; event: string | null }): CardSubject => ({
    kind: t.linkCard.chartset,
    title: chartset.title,
    subtitle: chartset.event ?? undefined,
  }),
  event: (t: Messages, event: { title: string; owner: { displayName: string } }): CardSubject => ({
    kind: t.linkCard.event,
    title: event.title,
    subtitle: event.owner.displayName,
  }),
};

/**
 * The `image` of a page's meta: its card under `path`. The address changes with what the card is about, so a preview
 * does not keep an older name; the figures change too often to follow.
 */
export function cardImage(c: PageContext, path: string, subject: CardSubject): PageMeta['image'] {
  const query = new URLSearchParams({
    lang: pageLocale(c),
    v: linkCardVersion({ service: 'Scoreboard', ...subject }),
  });
  return { path: `${path}/card?${query}`, alt: [subject.title, subject.subtitle].filter(Boolean).join(' · ') };
}

const factsOf = (facts: readonly [label: string, value: string | number | null | undefined][]): LinkCardFact[] =>
  facts.flatMap(([label, value]) =>
    value == null || value === '' || value === '-'
      ? []
      : [{ label, value: typeof value === 'number' ? value.toLocaleString('en-US') : value }],
  );

async function chartCard(c: PageContext, chartFingerprint: string): Promise<DrawnCard | undefined> {
  const db = openDatabase(c.env.DB);
  const t = pageMessages(c);
  const found = await loadChart(db, chartFingerprint);
  if (found === undefined) return undefined;
  const filter = {
    chartFingerprint,
    ruleset: CARD_RULESET,
    assisted: false,
    includeAnonymous: true,
    playedHereOnly: false,
    viewerId: undefined,
  };
  const [tracks, { stageFile, banner }, players] = await Promise.all([
    registryChartTracks(c.env, chartFingerprint),
    registryChartPictures(c.env, chartFingerprint),
    // Nobody else may learn that someone has played a chart that is not listed yet.
    found.status === 'listed' ? countPlayers(db, filter) : undefined,
  ]);
  const level = blank(found.playLevel);
  return {
    subject: cardSubjects.chart(t, chartNames(found, tracks), found.subtitle),
    facts: factsOf([
      [t.linkCard.keys, formatLaneMode(found.laneMode)],
      [t.linkCard.level, level && [`☆${level}`, difficultyName(found.difficulty)].filter(Boolean).join(' ')],
      [t.linkCard.notes, found.noteCount],
      [t.linkCard.players, players],
    ]),
    pictures: { stageFile, banner },
  };
}

async function courseCard(c: PageContext, courseFingerprint: string): Promise<DrawnCard | undefined> {
  const db = openDatabase(c.env.DB);
  const t = pageMessages(c);
  const found = await loadCourseDetail(db, courseFingerprint);
  if (found === undefined) return undefined;
  const players = await countCoursePlayers(db, {
    courseFingerprint,
    ruleset: CARD_RULESET,
    assisted: false,
    includeAnonymous: true,
    playedHereOnly: false,
  });
  return {
    subject: cardSubjects.course(t, found),
    facts: factsOf([
      [t.linkCard.stages, found.stages.length],
      [t.linkCard.players, players],
    ]),
  };
}

async function playerCard(c: PageContext, handle: string): Promise<DrawnCard | undefined> {
  const db = openDatabase(c.env.DB);
  const t = pageMessages(c);
  const player = await loadPlayer(db, handle);
  if (player === undefined) return undefined;
  const [stats, avatar] = await Promise.all([
    loadPlayerStats(db, player.userId, CARD_RULESET),
    avatarFile(c.env, player),
  ]);
  return {
    subject: cardSubjects.player(t, player),
    facts: factsOf([
      [t.linkCard.plays, stats.plays],
      [t.linkCard.charts, stats.charts],
    ]),
    pictures: { avatar, avatarShape: 'circle' },
  };
}

async function chartsetCard(c: PageContext, id: string): Promise<DrawnCard | undefined> {
  const db = openDatabase(c.env.DB);
  const t = pageMessages(c);
  const [found, charts] = await Promise.all([loadChartset(db, id), loadChartsetCharts(db, id)]);
  if (found === undefined) return undefined;
  const [first] = charts;
  return {
    subject: cardSubjects.chartset(t, found),
    facts: factsOf([[t.linkCard.charts, charts.length]]),
    // The work's own charts come first, and they usually name the same pictures.
    pictures: first === undefined ? {} : await registryChartPictures(c.env, first.chartFingerprint),
  };
}

async function eventCard(c: PageContext, id: string): Promise<DrawnCard | undefined> {
  if (c.env.SHOW_EVENTS !== 'true') return undefined;
  const db = openDatabase(c.env.DB);
  const t = pageMessages(c);
  const event = await loadEvent(db, id);
  if (event === undefined) return undefined;
  const owner = await loadPlayer(db, event.owner.handle);
  return {
    subject: cardSubjects.event(t, event),
    facts: factsOf([
      [t.linkCard.charts, event.charts.length],
      [t.linkCard.players, event.entryCount],
      [t.linkCard.rules, RULESET_LABELS[event.ruleset] ?? event.ruleset],
    ]),
    pictures: owner === undefined ? {} : { icon: await avatarFile(c.env, owner), avatarShape: 'circle' },
  };
}

/** Serves the cards beside their pages. Without `draw` every one of them is the site's default card. */
export function mountLinkCards(app: Hono<AppEnv>, draw: DrawLinkCard = async () => defaultCardBytes()): void {
  const serve = (path: string, load: (c: PageContext, id: string) => Promise<DrawnCard | undefined>) =>
    app.get(`${path}/:id/card`, async (c) => {
      const id = c.req.param('id');
      const found = await load(c, id);
      if (found === undefined) {
        // A preview made before a player changed their handle still asks under the old one.
        const moved = path === '/players' ? await redirectFormerHandle(c, id) : undefined;
        return moved ?? c.body('Not Found', 404);
      }
      const { subject, facts, pictures } = found;
      return linkCardResponse({ service: 'Scoreboard', ...subject, facts }, draw, {
        origin: new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).origin,
        pictures,
        cache: workerCache(),
      });
    });
  serve('/charts', chartCard);
  serve('/courses', courseCard);
  serve('/players', playerCard);
  serve('/chartsets', chartsetCard);
  serve('/events', eventCard);
}
