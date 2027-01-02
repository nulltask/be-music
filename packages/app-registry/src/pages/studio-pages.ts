import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { CourseView } from '../courses/courses.ts';
import type { TrackOverview } from '../drafts/tracks.ts';
import type { MyPackage } from '../packages/listing.ts';
import type { PublisherContext } from '../publishers/context.ts';
import type { TableView } from '../tables/tables.ts';
import { actionIcon } from './action-icon.ts';
import { browseText } from './browse-text.ts';
import { compactList } from './compact-list.ts';
import { myCourseRow } from './course-pages.ts';
import { CREATE_ITEMS } from './layout.ts';
import { myTrackRow } from './my-track-rows.ts';
import { myPackageRow } from './package-pages.ts';
import { myTableRow } from './table-pages.ts';
import { AUTHOR_LINKS, type StudioLinks } from './studio-row.ts';
import { pageText } from './text.ts';
import type { TransferCounts } from '../transfers/transfers.ts';
import { transfersLink } from './transfer-pages.ts';

type Kind = (typeof CREATE_ITEMS)[number][0];

/** Studio's overview text (docs/registry-spec.md section 3.1). */
const TEXT = {
  en: {
    lead: 'See where your work stands and pick up where you left off.',
    attention: 'Needs attention',
    more: (n: number) => `${n.toLocaleString('en')} more in your tracks`,
    recent: {
      tracks: 'Recently updated tracks',
      packages: 'Recently updated packages',
      courses: 'Recently updated courses',
      tables: 'Recently updated difficulty tables',
    } satisfies Record<Kind, string>,
    total: (n: number) => `${n.toLocaleString('en')} total`,
    seeAll: 'See all',
    none: {
      tracks: 'No tracks yet.',
      packages: 'No packages yet.',
      courses: 'No courses yet.',
      tables: 'No difficulty tables yet.',
    } satisfies Record<Kind, string>,
    noOtherTracks: 'No other tracks.',
    create: {
      tracks: 'Upload a BMS',
      packages: 'Create a package',
      courses: 'Create a course',
      tables: 'Create a difficulty table',
    } satisfies Record<Kind, string>,
    first: 'Register your first track',
    firstLead: 'Upload your charts and audio files together. You can choose who can play the track later.',
  },
  ja: {
    lead: '作品の登録状況を確認し、続きから作業できます。',
    attention: '対応が必要な楽曲',
    more: (n: number) => `ほか ${n.toLocaleString('ja')} 曲を楽曲一覧で見る`,
    recent: {
      tracks: '最近更新した楽曲',
      packages: '最近更新したパッケージ',
      courses: '最近更新したコース',
      tables: '最近更新した難易度表',
    } satisfies Record<Kind, string>,
    total: (n: number) => `全${n.toLocaleString('ja')}件`,
    seeAll: 'すべて見る',
    none: {
      tracks: 'まだ楽曲はありません。',
      packages: 'まだパッケージはありません。',
      courses: 'まだコースはありません。',
      tables: 'まだ難易度表はありません。',
    } satisfies Record<Kind, string>,
    noOtherTracks: 'ほかの楽曲はありません。',
    create: {
      tracks: 'BMS をアップロード',
      packages: 'パッケージを作成',
      courses: 'コースを作成',
      tables: '難易度表を作成',
    } satisfies Record<Kind, string>,
    first: '最初の楽曲を登録しましょう',
    firstLead: '譜面と音声ファイルをまとめてアップロードします。公開範囲は後から選べます。',
  },
} as const;

/** How many rows each of the overview's lists shows before it links the whole list. */
export const STUDIO_ROWS = 5;

export interface StudioInput {
  showCoursesAndTables?: boolean | undefined;
  issuer?: string | undefined;
  context: { current: Pick<PublisherContext['current'], 'id'> };
  tracks: TrackOverview;
  packages: { total: number; recent: MyPackage[] };
  courses: CourseView[];
  tables: TableView[];
  /** Set where a moderator reads another's Studio: its rows lead to read-only pages, and nothing offers to create. */
  moderated?: StudioLinks;
  /** The Account's open transfers, whichever of its Publishers they are to or from. */
  transfers?: TransferCounts;
}

const itemOf = (kind: Kind) => CREATE_ITEMS.find(([name]) => name === kind)!;

/** Opens the kind's list with its dialog that makes a new one. */
function createLink(locale: Locale, kind: Kind, primary = false): TemplateResult {
  const [, href, dialog] = itemOf(kind);
  return html`<a
    class="btn w-fit"
    data-variant=${primary ? nothing : 'outline'}
    data-size=${primary ? nothing : 'sm'}
    href=${`${href}#${dialog}`}
    >${actionIcon(kind === 'tracks' ? 'Upload' : 'Plus')} ${TEXT[locale].create[kind]}</a
  >`;
}

/** One of the overview's lists: its heading and total, then its rows or what stands in for them. */
function studioSection(input: {
  id: string;
  heading: string;
  warning?: boolean;
  total?: string;
  link?: { href: string; label: string };
  content: TemplateResult;
}): TemplateResult {
  return html`<section
    class="grid min-w-0 gap-2"
    aria-labelledby=${`studio-${input.id}-heading`}
    data-studio-list=${input.id}
  >
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 class="flex items-baseline gap-1.5 font-medium" id=${`studio-${input.id}-heading`}>
        ${input.warning ? html`<span class="text-destructive inline-flex self-center">${actionIcon('TriangleAlert')}</span>` : nothing}${input.heading}
      </h2>
      <div class="flex items-baseline gap-3 text-sm">
        ${input.total === undefined ? nothing : html`<span class="text-muted-foreground tabular-nums" data-studio-total>${input.total}</span>`}
        ${input.link === undefined ? nothing : html`<a href=${input.link.href}>${input.link.label} <span aria-hidden="true">→</span></a>`}
      </div>
    </div>
    ${input.content}
  </section>`;
}

/** A kind's last changed works, or the way to its first one. */
function recentSection(
  locale: Locale,
  input: {
    kind: Kind;
    total: number;
    totalLabel: string;
    rows: readonly TemplateResult[];
    moderated: StudioLinks | undefined;
  },
): TemplateResult {
  const t = TEXT[locale];
  const { kind, total, rows, moderated } = input;
  return studioSection({
    id: kind,
    heading: t.recent[kind],
    ...(total === 0
      ? {}
      : { total: input.totalLabel, link: { href: (moderated ?? AUTHOR_LINKS).list(kind), label: t.seeAll } }),
    content:
      total === 0
        ? html`<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p class="text-muted-foreground">${t.none[kind]}</p>
            ${moderated === undefined ? createLink(locale, kind) : nothing}
          </div>`
        : rows.length === 0
          ? html`<p class="text-muted-foreground text-sm">${t.noOtherTracks}</p>`
          : compactList(t.recent[kind], rows),
  });
}

/** The tracks that stopped and wait for the author, before anything else. */
function attentionSection(
  locale: Locale,
  tracks: TrackOverview,
  rowsOf: (tracks: TrackOverview['stopped']) => TemplateResult[],
  links: StudioLinks,
) {
  if (tracks.stoppedTotal === 0) return nothing;
  const t = TEXT[locale];
  const more = tracks.stoppedTotal - tracks.stopped.length;
  return studioSection({
    id: 'attention',
    heading: t.attention,
    warning: true,
    total: pageText(locale).trackTotal(tracks.stoppedTotal),
    content: html`${compactList(t.attention, rowsOf(tracks.stopped))}
    ${
      more <= 0
        ? nothing
        : html`<p class="text-sm">
            <a href=${links.list('tracks')} data-studio-more>${t.more(more)} <span aria-hidden="true">→</span></a>
          </p>`
    }`,
  });
}

/**
 * `/studio`: where an author picks the work up again. The front page is about everyone's published works and starts
 * with a search; this page is about the Publisher the Account acts as, which the switch above it names, and starts
 * with what waits for its author.
 */
export function studioBody(locale: Locale, input: StudioInput): TemplateResult {
  const t = TEXT[locale];
  const { tracks, packages, issuer, transfers } = input;
  const links = input.moderated ?? AUTHOR_LINKS;
  const courses = input.showCoursesAndTables ? input.courses : [];
  const tables = input.showCoursesAndTables ? input.tables : [];
  const { id } = input.context.current;
  const rowsOf = (list: TrackOverview['recent']) =>
    list.map((track) => myTrackRow(locale, track, issuer, id, false, links));
  const latest = <T extends { updatedAt: string }>(items: readonly T[]) =>
    [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, STUDIO_ROWS);
  const empty = tracks.total + packages.total + courses.length + tables.length === 0;
  return html`${
    input.moderated === undefined
      ? html`<div class="grid gap-2" data-studio>
          <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).nav.studio}</h1>
          <p class="text-muted-foreground text-sm">${t.lead}</p>
          ${transfers === undefined || transfers.incoming + transfers.outgoing === 0 ? nothing : transfersLink(locale, transfers)}
        </div>`
      : nothing
  }
  ${
    empty && input.moderated === undefined
      ? html`<div class="grid justify-items-center gap-1 py-8 text-center" data-studio-empty>
          <p class="font-semibold">${t.first}</p>
          <p class="text-muted-foreground text-sm">${t.firstLead}</p>
          <div class="mt-3">${createLink(locale, 'tracks', true)}</div>
        </div>`
      : html`${attentionSection(locale, tracks, rowsOf, links)}
        ${recentSection(locale, {
          kind: 'tracks',
          moderated: input.moderated,
          total: tracks.total,
          totalLabel: pageText(locale).trackTotal(tracks.total),
          rows: rowsOf(tracks.recent),
        })}
        ${recentSection(locale, {
          kind: 'packages',
          moderated: input.moderated,
          total: packages.total,
          totalLabel: browseText(locale).packageTotal(packages.total, false),
          rows: packages.recent.map((pkg) => myPackageRow(locale, pkg, issuer, id, links)),
        })}
        ${
          input.showCoursesAndTables
            ? html`${recentSection(locale, {
                kind: 'courses',
                moderated: input.moderated,
                total: courses.length,
                totalLabel: t.total(courses.length),
                rows: latest(courses).map((course) => myCourseRow(locale, course, issuer, id, links)),
              })}
              ${recentSection(locale, {
                kind: 'tables',
                moderated: input.moderated,
                total: tables.length,
                totalLabel: t.total(tables.length),
                rows: latest(tables).map((table) => myTableRow(locale, table, issuer, id, links)),
              })}`
            : nothing
        }`
  }`;
}
