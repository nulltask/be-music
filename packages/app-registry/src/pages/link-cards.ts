import type { LinkCard, LinkCardFact } from '@be-music/service-link-preview';
import type { Locale } from '@be-music/service-web-theme';
import type { PublicTrack, TrackFigures } from '../browse/browse.ts';
import type { CourseView } from '../courses/courses.ts';
import type { PackageView } from '../packages/packages.ts';
import type { TableView } from '../tables/tables.ts';
import { browseText } from './browse-text.ts';
import { courseText } from './course-text.ts';
import { keysLabel } from './draft-pages.ts';
import type { PageCard } from './link-preview.ts';

/** A page's picture in the language the page is in. */
export type PageCardOf = (locale: Locale) => PageCard;

const TEXT = {
  en: {
    track: 'Track',
    artist: 'Creator',
    team: 'Team',
    package: 'Package',
    course: 'Course',
    table: 'Difficulty table',
    keys: 'Keys',
    tracks: 'Tracks',
    stages: 'Stages',
    charts: 'Charts',
  },
  ja: {
    track: '楽曲',
    artist: 'クリエイター',
    team: 'チーム',
    package: 'パッケージ',
    course: 'コース',
    table: '難易度表',
    keys: '鍵盤数',
    tracks: '楽曲数',
    stages: 'ステージ数',
    charts: '譜面数',
  },
} satisfies Record<Locale, Record<string, string>>;

/** The figures that have a value. */
const factsOf = (facts: readonly [label: string, value: string | null | undefined][]): LinkCardFact[] =>
  facts.flatMap(([label, value]) => (value == null || value.trim() === '' ? [] : [{ label, value }]));

const card = (content: Omit<LinkCard, 'service'>): LinkCard => ({ service: 'Registry', ...content });

/** What a link to a track, or to one of its Releases, shows. */
export function trackFiguresCard(locale: Locale, track: TrackFigures, releaseId?: string): LinkCard {
  const t = browseText(locale);
  const { modes = [], level = null } = track.summary ?? {};
  return card({
    kind: TEXT[locale].track,
    title: track.title,
    subtitle: track.artist,
    ...(releaseId === undefined ? {} : { picturesOf: releaseId }),
    facts: factsOf([
      [TEXT[locale].keys, modes.map(keysLabel).join(' / ')],
      [t.level, level === null ? null : level.min === level.max ? `${level.min}` : `${level.min}–${level.max}`],
      [t.bpm, track.bpm],
      [t.genre, track.genre],
      [t.publisher, track.publisher.name],
    ]),
  });
}

/** A track's card shows its main Release, as its page does. */
export const trackCard =
  (track: PublicTrack): PageCardOf =>
  (locale) => {
    const release = track.releases[0];
    const figures = { ...track, summary: release?.summary, bpm: release?.bpm ?? null };
    return { path: `/cards/tracks/${track.id}`, content: trackFiguresCard(locale, figures, release?.id) };
  };

export const publisherCard =
  (publisher: { kind: 'artist' | 'team'; id: string; slug: string; name: string }, tracks: number): PageCardOf =>
  (locale) => ({
    path: `/cards/${publisher.kind}s/${publisher.id}`,
    content: card({
      kind: TEXT[locale][publisher.kind],
      title: publisher.name,
      subtitle: `@${publisher.slug}`,
      facts: factsOf([[TEXT[locale].tracks, tracks === 0 ? null : String(tracks)]]),
    }),
  });

export const packageCard =
  (pkg: Pick<PackageView, 'id' | 'title' | 'owner'>, tracks: number): PageCardOf =>
  (locale) => ({
    path: `/cards/packages/${pkg.id}`,
    content: card({
      kind: TEXT[locale].package,
      title: pkg.title,
      subtitle: pkg.owner.name,
      facts: factsOf([[TEXT[locale].tracks, String(tracks)]]),
    }),
  });

export const courseCard =
  (course: Pick<CourseView, 'id' | 'name' | 'kind' | 'owner'>, stages: number): PageCardOf =>
  (locale) => ({
    path: `/cards/courses/${course.id}`,
    content: card({
      kind: `${TEXT[locale].course} · ${courseText(locale).kinds[course.kind]}`,
      title: course.name,
      subtitle: course.owner.name,
      facts: factsOf([[TEXT[locale].stages, String(stages)]]),
    }),
  });

export const tableCard =
  (table: Pick<TableView, 'id' | 'name' | 'owner'>, charts: number): PageCardOf =>
  (locale) => ({
    path: `/cards/difficulty-tables/${table.id}`,
    content: card({
      kind: TEXT[locale].table,
      title: table.name,
      subtitle: table.owner.name,
      facts: factsOf([[TEXT[locale].charts, String(charts)]]),
    }),
  });
