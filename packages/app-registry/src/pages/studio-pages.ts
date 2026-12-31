import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { artistAvatarURL, publisherPath } from '../browse/browse.ts';
import type { CourseView } from '../courses/courses.ts';
import type { MyTrackPage } from '../drafts/tracks.ts';
import type { MyPackagePage } from '../packages/listing.ts';
import type { PublisherContext } from '../publishers/context.ts';
import type { TableView } from '../tables/tables.ts';
import { actionIcon } from './action-icon.ts';
import { browseText } from './browse-text.ts';
import { compactList } from './compact-list.ts';
import { myCourseRow } from './course-pages.ts';
import { draftRow } from './draft-pages.ts';
import { myTrackRow, trackUpdatedAt } from './my-track-rows.ts';
import { entityIcon, entityLabel, type EntityKind } from './entity-icon.ts';
import { CREATE_ITEMS, PROFILE_PATH, STUDIO_TRACKS_PATH, TEAMS_PATH, teamManagePath } from './layout.ts';
import { myPackageRow } from './package-pages.ts';
import { artistAvatar, teamAvatar } from './publisher-label.ts';
import { myTableRow } from './table-pages.ts';

/** Studio's overview text (docs/registry-spec.md section 3.1). */
const TEXT = {
  en: {
    heading: 'Studio',
    artistLead: (name: string) =>
      `Your work as ${name}: what needs you, what you are working on, and what you published.`,
    teamLead: (name: string) =>
      `${name}'s work, which its members manage together: what needs attention, what is in progress, and what is published.`,
    counts: 'What you manage',
    published: (n: number) => `${n} published`,
    inProgress: (n: number) => `${n} in progress`,
    drafts: (n: number) => `${n} drafts`,
    create: 'New',
    attention: 'Needs attention',
    attentionLead: 'These registrations stopped and wait for you: fix the files or retry.',
    recentTracks: 'Recent registrations',
    noTracks: 'No registrations yet. Upload a BMS to start one.',
    recent: { packages: 'Packages', courses: 'Courses', tables: 'Difficulty tables' },
    none: 'None yet.',
    seeAll: 'Manage all',
    settings: 'Profile and Teams',
    profile: 'Edit your Artist profile',
    teamSettings: 'Members and roles',
    teams: 'Your Teams',
    publicPage: 'View the public page',
  },
  ja: {
    heading: 'Studio',
    artistLead: (name: string) =>
      `${name} としての作品を管理します。対応が必要なもの、作業中のもの、公開したものをまとめて確認できます。`,
    teamLead: (name: string) =>
      `${name} の作品を、チームのメンバーと共同で管理します。対応が必要なもの、作業中のもの、公開したものをまとめて確認できます。`,
    counts: '管理している作品',
    published: (n: number) => `公開 ${n}`,
    inProgress: (n: number) => `作業中 ${n}`,
    drafts: (n: number) => `下書き ${n}`,
    create: '新規',
    attention: '対応が必要な登録',
    attentionLead: '処理が止まり、対応を待っている登録です。ファイルを直すか、もう一度試してください。',
    recentTracks: '最近の登録',
    noTracks: 'まだ登録はありません。BMS をアップロードして始めましょう。',
    recent: { packages: 'パッケージ', courses: 'コース', tables: '難易度表' },
    none: 'まだありません。',
    seeAll: 'すべて管理',
    settings: 'プロフィールとチーム',
    profile: 'アーティストのプロフィールを編集',
    teamSettings: 'メンバーと役割',
    teams: '所属チーム',
    publicPage: '公開ページを見る',
  },
} as const;

type Text = (typeof TEXT)[Locale];

/** Registrations that stopped and wait for the author. */
const NEEDS_ATTENTION = new Set(['NEEDS_FIX', 'FAILED']);

/** How many rows each of the overview's lists shows before it links the whole list. */
export const STUDIO_RECENT_TRACKS = 8;
export const STUDIO_RECENT_OTHERS = 4;

export interface StudioInput {
  showCoursesAndTables?: boolean | undefined;
  issuer?: string | undefined;
  context: PublisherContext;
  /** The first page of the Publisher's tracks, as its list shows them (not archived). */
  tracks: MyTrackPage;
  /** The first page of its Packages. */
  packages: MyPackagePage;
  courses: CourseView[];
  tables: TableView[];
}

/** What each kind's tile counts: how many there are, and how they split between published and the rest. */
interface Tally {
  key: (typeof CREATE_ITEMS)[number][0];
  kind: EntityKind;
  total: number;
  published: number;
  /** The rest, named for the kind: registrations in progress, or drafts. */
  other: string;
}

function tallies(t: Text, input: StudioInput): Tally[] {
  const published = <T extends { state: string }>(items: readonly T[], state: string) =>
    items.filter((item) => item.state === state).length;
  const { tracks } = input.tracks;
  const tracksPublished = tracks.filter((track) => track.latest?.state === 'published').length;
  const tracksInProgress = tracks.reduce((sum, track) => sum + track.drafts.length, 0);
  const other = (items: readonly { state: string }[]) => t.drafts(published(items, 'draft'));
  return [
    {
      key: 'tracks',
      kind: 'track',
      total: input.tracks.total,
      published: tracksPublished,
      other: t.inProgress(tracksInProgress),
    },
    {
      key: 'packages',
      kind: 'package',
      total: input.packages.total,
      published: published(input.packages.packages, 'published'),
      other: other(input.packages.packages),
    },
    {
      key: 'courses',
      kind: 'course',
      total: input.courses.length,
      published: published(input.courses, 'published'),
      other: other(input.courses),
    },
    {
      key: 'tables',
      kind: 'table',
      total: input.tables.length,
      published: published(input.tables, 'published'),
      other: other(input.tables),
    },
  ];
}

/**
 * Each kind the Publisher manages: how many, split by state, a link to its list and one that makes a new one. Unlike
 * the front page's counts, which only lead to a list, each tile also starts the work.
 */
function tallyTiles(locale: Locale, t: Text, input: StudioInput): TemplateResult {
  const nav = browseText(locale).nav;
  return html`<ul
    class=${input.showCoursesAndTables ? 'grid grid-cols-2 gap-2 lg:grid-cols-4' : 'grid grid-cols-1 gap-2 sm:grid-cols-2'}
    aria-label=${t.counts}
    data-studio-counts
  >
    ${tallies(t, input)
      .filter(({ key }) => input.showCoursesAndTables || (key !== 'courses' && key !== 'tables'))
      .map((tally) => {
        const [, href, dialog] = CREATE_ITEMS.find(([name]) => name === tally.key)!;
        return html`<li
          class="card flex-row items-center gap-3 overflow-visible px-3 py-2.5"
          data-studio-count=${tally.key}
        >
          <span class="text-xl">${entityIcon(tally.kind)}</span>
          <a class="grid min-w-0 flex-1 no-underline" href=${href}>
            <span class="text-muted-foreground text-xs">${nav[tally.key]}</span>
            <span class="text-lg leading-6 font-semibold tabular-nums" data-count-value>${tally.total}</span>
            <span class="text-muted-foreground text-xs">${t.published(tally.published)} · ${tally.other}</span>
          </a>
          <a
            class="btn"
            data-size="icon-sm"
            data-variant="ghost"
            href=${`${href}#${dialog}`}
            data-dialog-open=${dialog}
            aria-label=${`${t.create}: ${nav[tally.key]}`}
            data-tooltip=${t.create}
            >${actionIcon('Plus')}</a
          >
        </li>`;
      })}
  </ul>`;
}

/** One of the overview's lists: its heading with the link to the whole list, then its rows or what to do instead. */
function studioSection(input: {
  id: string;
  kind: EntityKind;
  heading: string;
  href: string;
  seeAll: string;
  rows: readonly TemplateResult[];
  empty: string;
}): TemplateResult {
  return html`<section
    class="grid min-w-0 content-start gap-2"
    aria-labelledby=${`${input.id}-heading`}
    data-studio-list=${input.id}
  >
    <header class="flex items-baseline justify-between gap-3">
      <h2 class="text-base font-semibold" id=${`${input.id}-heading`}>${entityLabel(input.kind, input.heading)}</h2>
      <a class="text-sm" href=${input.href}>${input.seeAll} →</a>
    </header>
    ${
      input.rows.length === 0
        ? html`<p class="text-muted-foreground rounded-lg border border-dashed px-3 py-4 text-sm">${input.empty}</p>`
        : compactList(input.heading, input.rows)
    }
  </section>`;
}

/** The newest first by their last change. */
const byUpdate = <T extends { updatedAt: string }>(items: readonly T[]) =>
  [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/**
 * `/studio`: where an author starts. The front page is about everyone's published works and starts with a search;
 * this page is about the Publisher the Account acts as, and starts with who that is and what waits for them.
 */
export function studioBody(locale: Locale, input: StudioInput): TemplateResult {
  const t = TEXT[locale];
  const current = input.context.current;
  const team = current.kind === 'team';
  const attention = input.tracks.tracks
    .flatMap((track) => track.drafts)
    .filter((draft) => NEEDS_ATTENTION.has(draft.state));
  const recentTracks = [...input.tracks.tracks]
    .sort((a, b) => trackUpdatedAt(b).localeCompare(trackUpdatedAt(a)))
    .slice(0, STUDIO_RECENT_TRACKS);
  const latest = <T extends { updatedAt: string }>(items: readonly T[]) =>
    byUpdate(items).slice(0, STUDIO_RECENT_OTHERS);
  const others = [
    [
      'packages',
      'package',
      latest(input.packages.packages).map((pkg) => myPackageRow(locale, pkg, input.issuer, current.id)),
    ],
    ['courses', 'course', latest(input.courses).map((course) => myCourseRow(locale, course, input.issuer, current.id))],
    ['tables', 'table', latest(input.tables).map((table) => myTableRow(locale, table, input.issuer, current.id))],
  ] as const;
  return html`<div class="flex flex-wrap items-center gap-4" data-studio>
      <span class="shrink-0"
        >${
          team
            ? teamAvatar(current, 48)
            : artistAvatar({ name: current.displayName, avatarURL: artistAvatarURL(input.issuer, current.slug) }, 48)
        }</span
      >
      <div class="grid min-w-0 flex-1 gap-1">
        <h1 class="text-2xl font-semibold tracking-tight">${t.heading} · ${current.displayName}</h1>
        <p class="text-muted-foreground text-sm">
          ${team ? t.teamLead(current.displayName) : t.artistLead(current.displayName)}
        </p>
      </div>
    </div>
    ${tallyTiles(locale, t, input)}
    ${
      attention.length === 0
        ? nothing
        : html`<section
            class="card border-destructive/40"
            data-size="sm"
            aria-labelledby="studio-attention-heading"
            data-studio-attention
          >
            <header>
              <h2 id="studio-attention-heading">${t.attention}</h2>
              <p class="text-muted-foreground text-sm">${t.attentionLead}</p>
            </header>
            <section>
              ${compactList(
                t.attention,
                attention.map((draft) => draftRow(locale, draft, input.issuer, undefined, current.id)),
              )}
            </section>
          </section>`
    }
    <div class="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      ${studioSection({
        id: 'studio-tracks',
        kind: 'track',
        heading: t.recentTracks,
        href: STUDIO_TRACKS_PATH,
        seeAll: t.seeAll,
        rows: recentTracks.map((track) => myTrackRow(locale, track, input.issuer, current.id)),
        empty: t.noTracks,
      })}
      <div class="grid min-w-0 content-start gap-8">
        ${others
          .filter(([key]) => input.showCoursesAndTables || key === 'packages')
          .map(([key, kind, rows]) =>
            studioSection({
              id: `studio-${key}`,
              kind,
              heading: t.recent[key],
              href: CREATE_ITEMS.find(([name]) => name === key)![1],
              seeAll: t.seeAll,
              rows,
              empty: t.none,
            }),
          )}
      </div>
    </div>
    <section class="card" data-size="sm" aria-labelledby="studio-settings-heading" data-studio-settings>
      <header><h2 id="studio-settings-heading">${t.settings}</h2></header>
      <section>
        <ul class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <li>
            <a href=${team ? teamManagePath(current.id) : PROFILE_PATH}>${team ? t.teamSettings : t.profile}</a>
          </li>
          <li><a href=${TEAMS_PATH}>${t.teams}</a></li>
          <li><a href=${publisherPath(current)} data-public-page>${t.publicPage}</a></li>
        </ul>
      </section>
    </section>`;
}
