import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { RELEASE_VISIBILITIES, type ReleaseVisibility } from '../db/schema.ts';
import type { MyTrackPage } from '../drafts/tracks.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { MAX_BULK_RELEASES } from '../releases/visibility.ts';
import { actionIcon } from './action-icon.ts';
import { ARCHIVED_REGISTRATIONS_PATH, restoreButton } from './archive-controls.ts';
import { browseText } from './browse-text.ts';
import { compactList } from './compact-list.ts';
import { draftName } from './draft-name.ts';
import { dialogOpener } from './create-registration-dialog.ts';
import { DRAFT_POLL_SECONDS, uploadDialog, uploadOpener } from './draft-pages.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { ADD_TO_PACKAGE_PATH, GUIDE_PATH, STUDIO_TRACKS_PATH } from './layout.ts';
import { listHref, listPagination } from './list-pagination.ts';
import { draftMoves, myTrackRow, visibilityChanges } from './my-track-rows.ts';
import { visibilityIcons } from './studio-row.ts';
import { pageText } from './text.ts';
import type { TransferCounts } from '../transfers/transfers.ts';
import { allTakenDown, TAKEN_DOWN_PARAM, takenDownLink, takenDownParams } from './taken-down.ts';
import { NEW_TRANSFER_PATH, transfersLink } from './transfer-pages.ts';
import { transferText } from './transfer-text.ts';

const NEW_TRACK_DIALOG = 'new-track-dialog';
const VISIBILITY_MENU = 'tracks-visibility';

/** Where the form of the selected tracks posts. */
export const TRACKS_VISIBILITY_PATH = `${STUDIO_TRACKS_PATH}/visibility`;

const TEXT = {
  en: {
    search: 'Search by title, artist or genre',
    noMatches: 'No tracks match your search.',
    selectAll: 'Select all on this page',
    clear: 'Clear selection',
    actions: 'Actions for the selected tracks',
    visibility: 'Visibility',
    change: 'Change visibility to',
    addToPackage: 'Add to package',
    limit: (n: number) => `You can select up to ${n} tracks at a time.`,
    changed: (n: number, visibility: string) => `${n} ${n === 1 ? 'track is' : 'tracks are'} now ${visibility}.`,
    visibilities: { public: 'public', unlisted: 'unlisted', private: 'private' },
    failed: (titles: string) => `Couldn’t change these tracks: ${titles}. Open each track to check its status.`,
    failedOthers: (n: number) => `${n} more`,
    join: ', ',
  },
  ja: {
    search: '曲名・作者・ジャンルで検索',
    noMatches: '条件に合う楽曲はありません。',
    selectAll: 'このページの楽曲をすべて選択',
    clear: '選択を解除',
    actions: '選択した楽曲の操作',
    visibility: '公開範囲',
    change: '公開範囲の変更先',
    addToPackage: 'パッケージに追加',
    limit: (n: number) => `一度に選択できるのは ${n} 曲までです。`,
    changed: (n: number, visibility: string) => `${n} 曲を「${visibility}」にしました。`,
    visibilities: { public: '公開', unlisted: '限定公開', private: '非公開' },
    failed: (titles: string) => `変更できなかった楽曲：${titles}。各楽曲のページで状態を確認してください。`,
    failedOthers: (n: number) => `ほか ${n} 曲`,
    join: '、',
  },
} as const;

/** What a change of the selected tracks did, as the address it returns to says. */
export interface VisibilityOutcome {
  visibility: ReleaseVisibility;
  changed: number;
  /** The Releases that did not change. */
  failed: readonly string[];
  /** When it was made, which tells it from the change before it (client/track-selection.ts). */
  at: number;
}

/** The address of the list that says what a change did. Its poll asks for the same, so the answer stays in view. */
export function outcomeHref(href: string, { visibility, changed, failed, at }: VisibilityOutcome): string {
  const params = new URLSearchParams({ visibility, changed: String(changed), at: String(at) });
  for (const id of failed) params.append('failed', id);
  return `${href}${href.includes('?') ? '&' : '?'}${params.toString()}`;
}

export interface MyTracksInput {
  issuer?: string | undefined;
  context: PublisherContext | undefined;
  list: MyTrackPage;
  q?: string | undefined;
  /** Whether the tracks that were taken down are listed, too. */
  takenDown?: boolean;
  /** Where this page starts, which its poll asks for again. */
  cursor?: string | undefined;
  termsVersion: string;
  notice?: 'deleted' | 'restored';
  outcome?: VisibilityOutcome | undefined;
  /** The registration just archived, whose notice offers to restore it. */
  archivedId?: string;
  showArchive?: boolean;
  transfers: TransferCounts;
}

/** The search of a Publisher's tracks at `action`, which keeps whether those taken down are shown. */
export function trackSearchForm(
  locale: Locale,
  input: Pick<MyTracksInput, 'q' | 'takenDown'>,
  action: string = STUDIO_TRACKS_PATH,
): TemplateResult {
  const label = TEXT[locale].search;
  return html`<form
    class="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2"
    method="get"
    action=${action}
    role="search"
  >
    ${input.takenDown ? html`<input type="hidden" name=${TAKEN_DOWN_PARAM} value="1" />` : nothing}
    <input
      class="input w-full min-w-0"
      type="search"
      name="q"
      maxlength="64"
      value=${input.q ?? ''}
      aria-label=${label}
      placeholder=${label}
    />
    <button class="btn" data-variant="outline" type="submit">
      ${actionIcon('Search')} ${browseText(locale).search}
    </button>
  </form>`;
}

/** What the last change did: the tracks that did not change are named, as their rows may be far apart. */
function outcomeNotice(locale: Locale, { list }: MyTracksInput, outcome: VisibilityOutcome): TemplateResult {
  const t = TEXT[locale];
  const titles = list.tracks.flatMap(({ latest }) =>
    latest !== undefined && outcome.failed.includes(latest.releaseId)
      ? [draftName(pageText(locale), latest.draft)]
      : [],
  );
  const others = outcome.failed.length - titles.length;
  const named = [...titles, ...(others > 0 ? [t.failedOthers(others)] : [])].join(t.join);
  const failed = outcome.failed.length > 0;
  return html`<div
    class=${failed ? 'grid gap-1 text-sm' : 'grid gap-1 text-sm group-has-[[name=release]:checked]/tracks:hidden'}
    role="status"
    data-visibility-outcome=${outcome.at}
    data-failed=${outcome.failed.join(' ')}
  >
    ${outcome.changed > 0 ? html`<p>${t.changed(outcome.changed, t.visibilities[outcome.visibility])}</p>` : nothing}
    ${failed ? html`<p class="text-destructive wrap-anywhere">${t.failed(named)}</p>` : nothing}
  </div>`;
}

/** The look the actions of a selection share: one row of equal buttons, each with its icon on top on a phone. */
const ACTION_CLASS = 'btn max-sm:h-auto max-sm:flex-col max-sm:gap-1 max-sm:px-1 max-sm:py-2 max-sm:text-xs';

/** A button that opens the page at `path` with what is selected. */
const pageAction = (path: string, icon: TemplateResult, label: string) =>
  html`<button
    class=${ACTION_CLASS}
    data-variant="outline"
    type="submit"
    formmethod="get"
    formaction=${path}
    data-selection-action
  >
    ${icon} ${label}
  </button>`;

/** The menu that changes the visibility of the selected tracks at once: choosing one sends the form. */
function visibilityMenu(locale: Locale): TemplateResult {
  const t = TEXT[locale];
  return html`<button
      class=${ACTION_CLASS}
      data-variant="outline"
      type="button"
      popovertarget=${VISIBILITY_MENU}
      style=${`anchor-name:--${VISIBILITY_MENU}`}
      data-selection-action
    >
      ${actionIcon('Eye')}
      <span>${t.visibility} <span aria-hidden="true">▾</span></span>
    </button>
    <div
      id=${VISIBILITY_MENU}
      popover="auto"
      class="bg-popover text-popover-foreground w-60 max-w-[calc(100vw-2rem)] rounded-lg border p-1 text-sm shadow-md"
      style=${`position-anchor:--${VISIBILITY_MENU};inset:auto;margin:6px 0;position-area:block-start span-inline-end;position-try-fallbacks:flip-inline,flip-block,flip-block flip-inline`}
      role="group"
      aria-labelledby=${`${VISIBILITY_MENU}-label`}
    >
      <p class="text-muted-foreground px-2 py-1.5 text-xs" id=${`${VISIBILITY_MENU}-label`}>${t.change}</p>
      ${RELEASE_VISIBILITIES.map(
        (visibility) =>
          html`<button
            class="hover:bg-muted focus-visible:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left"
            type="submit"
            name="visibility"
            value=${visibility}
          >
            ${actionIcon(visibilityIcons[visibility])} ${pageText(locale).publish.visibilities[visibility]}
          </button>`,
      )}
    </div>`;
}

/** How many tracks are selected, and what can be done with them. */
function selectionActions(locale: Locale): TemplateResult {
  const t = TEXT[locale];
  return html`<div
    class="hidden gap-2 group-has-[[name=release]:checked]/tracks:grid sm:flex-wrap sm:items-center sm:group-has-[[name=release]:checked]/tracks:flex"
  >
    <div class="flex items-center gap-1 max-sm:justify-between sm:me-auto">
      <span class="text-sm font-medium tabular-nums" aria-live="polite" data-selected-count></span>
      <button class="btn" data-variant="ghost" data-size="icon-sm" type="reset" aria-label=${t.clear} title=${t.clear}>
        ${actionIcon('X')}
      </button>
    </div>
    <div class="grid grid-cols-3 gap-2 sm:flex" role="group" aria-label=${t.actions}>
      ${visibilityMenu(locale)} ${pageAction(ADD_TO_PACKAGE_PATH, actionIcon('Package'), t.addToPackage)}
      ${pageAction(NEW_TRANSFER_PATH, actionIcon('Send'), transferText(locale).offer)}
    </div>
    <p class="text-destructive w-full text-sm" role="status" hidden data-selection-limit>
      ${t.limit(MAX_BULK_RELEASES)}
    </p>
  </div>`;
}

/**
 * The tracks as a form whose actions take the selected ones. Its controls stay at the foot of the window
 * while anything is selected. Without the script the checkboxes still work, one by one.
 * Enter on a checkbox presses the form's first enabled submit button, so that one only opens the list again; otherwise
 * it would be the first choice of the menu, which publishes the tracks. The script keeps Enter from sending at all.
 */
function selectableList(locale: Locale, input: MyTracksInput, rows: TemplateResult): TemplateResult {
  const t = TEXT[locale];
  const { outcome } = input;
  return html`<form
    class="group/tracks grid min-w-0 gap-2"
    method="post"
    action=${TRACKS_VISIBILITY_PATH}
    hx-post=${TRACKS_VISIBILITY_PATH}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
    data-track-selection=${MAX_BULK_RELEASES}
  >
    <button type="submit" formmethod="get" formaction=${STUDIO_TRACKS_PATH} hidden data-default-action></button>
    ${input.q ? html`<input type="hidden" name="q" value=${input.q} />` : nothing}
    ${input.cursor ? html`<input type="hidden" name="cursor" value=${input.cursor} />` : nothing}
    ${input.takenDown ? html`<input type="hidden" name=${TAKEN_DOWN_PARAM} value="1" />` : nothing}
    <label class="flex w-fit cursor-pointer items-center gap-3 px-3 py-1 text-sm" hidden data-select-all>
      <input class="input" type="checkbox" /> ${t.selectAll}
    </label>
    ${rows}
    <div
      class=${`bg-card sticky bottom-3 z-20 gap-2 rounded-xl border p-3 shadow-lg ${outcome === undefined ? 'hidden group-has-[[name=release]:checked]/tracks:grid' : 'grid'}`}
      data-selection-bar
    >
      ${outcome === undefined ? nothing : outcomeNotice(locale, input, outcome)} ${selectionActions(locale)}
    </div>
  </form>`;
}

/** What stands in for the list when it has no row: nothing registered, nothing found, or only tracks taken down. */
function emptyList(locale: Locale, input: MyTracksInput): TemplateResult {
  const t = pageText(locale);
  if (input.q) return html`<p class="text-muted-foreground" role="status">${TEXT[locale].noMatches}</p>`;
  if (input.list.takenDown > 0) return allTakenDown(locale, 'tracks');
  return html`<div class="grid justify-items-center gap-1 py-8 text-center" data-empty-registrations>
    <p class="font-semibold">${t.noDrafts}</p>
    <p class="text-muted-foreground text-sm">${t.noDraftsLead}</p>
    ${input.context === undefined ? nothing : html`<div class="my-3">${dialogOpener(NEW_TRACK_DIALOG, uploadOpener(t.newTrack))}</div>`}
    <p class="text-sm"><a class="underline underline-offset-4" href=${GUIDE_PATH}>${t.guide}</a></p>
  </div>`;
}

/** The track list (section 3.1): the drafts of the Publisher the Account acts as, and a form to start one under it. */
export function myTracksBody(locale: Locale, input: MyTracksInput): TemplateResult {
  const t = pageText(locale);
  const { context, list, q } = input;
  const more = takenDownParams(input.takenDown);
  const here = listHref(STUDIO_TRACKS_PATH, q, input.cursor, more);
  const mayPublish = context !== undefined && context.current.role !== 'editor';
  const selecting = mayPublish && list.tracks.some(visibilityChanges);
  const searchable = list.total > 0 || list.takenDown > 0 || Boolean(q);
  const rows = compactList(
    browseText(locale).mine.tracks,
    list.tracks.map((track) => myTrackRow(locale, track, input.issuer, context?.current.id, selecting)),
  );
  return html`<div>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.tracks}</h1>
        ${list.total === 0 ? nothing : html`<span class="text-muted-foreground text-sm tabular-nums" data-registration-total>${t.trackTotal(list.total)}</span>`}
      </div>
      <p class="text-muted-foreground text-sm">${t.draftsLead}</p>
      ${context === undefined ? nothing : html`<div class="mt-2">${transfersLink(locale, input.transfers)}</div>`}
      ${
        input.notice === undefined
          ? nothing
          : html`<p class="text-sm" role="status">${input.notice === 'deleted' ? t.deleted : t.archive.restored}</p>`
      }
      ${
        input.archivedId === undefined
          ? nothing
          : html`<div class="mt-2 flex flex-wrap items-center gap-3" data-archived-notice>
              <p class="text-sm" role="status">${t.archive.archived}</p>
              ${restoreButton(t, input.archivedId, 'list')}
            </div>`
      }
    </div>
    ${
      context === undefined
        ? nothing
        : uploadDialog(locale, {
            id: NEW_TRACK_DIALOG,
            title: t.newTrack,
            // With nothing registered, the button stands in the middle of the page (`emptyList`).
            opener: searchable ? undefined : null,
            target: { publisherId: context.current.id, termsVersion: input.termsVersion, mayPublish },
          })
    }
    <div data-bulk-progress hidden></div>
    ${searchable ? trackSearchForm(locale, input) : nothing}
    <div id="registration-list" class="grid gap-4">
      ${list.tracks.some((track) => track.drafts.some(draftMoves)) ? html`<div hidden data-poll hx-get=${input.outcome === undefined ? here : outcomeHref(here, input.outcome)} hx-trigger=${`every ${DRAFT_POLL_SECONDS}s`} hx-target="#registration-list" hx-select="#registration-list" hx-swap=${IN_PLACE_SWAP}></div>` : nothing}
      ${list.tracks.length === 0 ? emptyList(locale, input) : selecting ? selectableList(locale, input, rows) : rows}
      ${listPagination(browseText(locale), { ...list, ...(q ? { q } : {}), more }, STUDIO_TRACKS_PATH)}
      ${takenDownLink(locale, 'tracks', { count: list.takenDown, shown: input.takenDown, q })}
    </div>
    ${
      input.showArchive
        ? html`<p class="text-sm">
            <a class="underline underline-offset-4" href=${ARCHIVED_REGISTRATIONS_PATH}>${t.archive.list}</a>
          </p>`
        : nothing
    }`;
}
