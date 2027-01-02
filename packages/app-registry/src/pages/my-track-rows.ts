import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { DraftState } from '../db/schema.ts';
import { JOB_HELD_DRAFT_STATES } from '../drafts/drafts.ts';
import type { DraftSummary } from '../drafts/list.ts';
import { draftName } from './draft-name.ts';
import { draftStopped, type EarlierRevision, type MyTrack } from '../drafts/tracks.ts';
import { actionIcon } from './action-icon.ts';
import { compactList, compactRow } from './compact-list.ts';
import { formatRecent } from './format.ts';
import { publisherLabel } from './publisher-label.ts';
import { AUTHOR_LINKS, type StudioLinks, updatedDetail, visibilityBadge, wrappedTitle } from './studio-row.ts';
import { pageText, type PageText } from './text.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';

/** Whether the Registry is at work on a draft, so its row changes without the author. */
export const draftMoves = (draft: Pick<DraftSummary, 'state' | 'publishing'>) =>
  JOB_HELD_DRAFT_STATES.has(draft.state) || draft.publishing === true;

/** The ring beside a draft that is uploading or that the Registry is at work on. */
export const draftRing = (draft: Pick<DraftSummary, 'state' | 'publishing'>) =>
  draft.state === 'UPLOADING' || draftMoves(draft)
    ? html`<span class=${WAITING_RING_CLASS} aria-hidden="true"></span>`
    : nothing;

/** A draft's state, with a warning where it stopped and waits for the author. */
export function stateBadge(t: PageText, state: DraftState, label: string = t.states[state]): TemplateResult {
  const stopped = draftStopped(state);
  return html`<span class="badge gap-1 [&_svg]:size-3!" data-variant=${stopped ? 'destructive' : 'secondary'}
    >${stopped ? actionIcon('TriangleAlert') : nothing}${label}</span
  >`;
}

/** What an author does next with a draft, or what the Registry is doing with it. */
function nextStep(t: PageText, draft: DraftSummary): string {
  if (draft.publishing) return t.states.PREPARING;
  if (draft.held) return t.publish.review;
  return draft.state === 'SCANNED' ? t.myTracks.review : t.states[draft.state];
}

function releaseBadge(locale: Locale, t: PageText, latest: NonNullable<MyTrack['latest']>): TemplateResult {
  if (latest.state === 'yanked') return stateBadge(t, 'YANKED');
  if (latest.held) {
    return html`<span class="badge gap-1 [&_svg]:size-3!" data-variant="destructive"
      >${actionIcon('TriangleAlert')}${t.publish.review}</span
    >`;
  }
  return visibilityBadge(locale, latest.visibility);
}

/** What a track is called: as its latest Release says, or its draft before the first one. */
const mainDraft = (track: MyTrack) => track.latest?.draft ?? track.drafts[0]!;

/** Whether a track's visibility can change from the list: its latest Release is published, and no report holds it. */
export const visibilityChanges = (track: MyTrack) => track.latest?.state === 'published' && !track.latest.held;

/**
 * The checkbox that selects a track. An in-place update keeps what is checked, and never moves it to another track, as
 * the ID names the Release; it names the visibility too, so a track that changed comes back unchecked.
 */
function selectBox(t: PageText, track: MyTrack, title: string): TemplateResult {
  const { latest } = track;
  return latest === undefined || !visibilityChanges(track)
    ? html`<span class="size-4"></span>`
    : html`<label class="-m-2 flex cursor-pointer p-2"
        ><input
          class="input"
          type="checkbox"
          id=${`select-${latest.releaseId}-${latest.visibility}`}
          name="release"
          value=${latest.releaseId}
          aria-label=${t.myTracks.select(title)}
      /></label>`;
}

/**
 * A track's row in its author's lists: its latest revision and who can play it, or the registration in progress, then
 * a line for each update in progress. The row opens the registration page and the line opens the update's.
 * `publisherId` leaves that Publisher's name out of its own list. `selecting` puts a checkbox before each track whose
 * visibility can change, and keeps its place in the other rows. `links` says where the rows lead.
 */
export function myTrackRow(
  locale: Locale,
  track: MyTrack,
  issuer: string | undefined,
  publisherId?: string,
  selecting = false,
  links: StudioLinks = AUTHOR_LINKS,
): TemplateResult {
  const t = pageText(locale);
  const { latest } = track;
  const draft = mainDraft(track);
  const title = draftName(t, draft);
  const updates = track.drafts.filter((other) => other !== draft);
  return compactRow({
    ...(selecting ? { avatar: selectBox(t, track, title) } : {}),
    title: wrappedTitle('track', title),
    href: links.draft(draft.id),
    titleHint: title,
    wrapTitle: true,
    details: [
      draft.publisher.id === publisherId
        ? null
        : publisherLabel({ ...draft.publisher, name: draft.publisher.displayName }, issuer),
      draft.artist,
      draft.genre,
      latest === undefined ? t.myTracks.registration : t.publish.revision(latest.revision),
      updatedDetail(locale, draft.updatedAt),
    ],
    end:
      latest === undefined
        ? html`${draftRing(draft)} ${stateBadge(t, draft.state, nextStep(t, draft))}`
        : releaseBadge(locale, t, latest),
    extra:
      updates.length === 0
        ? nothing
        : html`${updates.map(
            (update) =>
              html`<a
                class=${`flex w-fit max-w-full items-center gap-1.5 py-1 underline-offset-4 hover:underline${selecting ? ' ms-7' : ''}`}
                href=${links.draft(update.id)}
                data-update-draft
                ><span
                  class=${`inline-flex shrink-0 [&_svg]:size-3.5! ${draftStopped(update.state) ? 'text-destructive' : 'text-muted-foreground'}`}
                  >${draftMoves(update) ? draftRing(update) : actionIcon(draftStopped(update.state) ? 'TriangleAlert' : 'Pencil')}</span
                ><span class=${draftStopped(update.state) ? 'text-destructive' : nothing}
                  >${t.myTracks.update(nextStep(t, update))}</span
                ><span aria-hidden="true">→</span></a
              >`,
          )}`,
  });
}

/** The revisions before the one a registration page shows, each with its own page; collapsed, as few need them. */
export function earlierRevisionsView(
  locale: Locale,
  revisions: readonly EarlierRevision[] | undefined,
  links: StudioLinks = AUTHOR_LINKS,
): TemplateResult | typeof nothing {
  if (revisions === undefined || revisions.length === 0) return nothing;
  const t = pageText(locale);
  return html`<details class="min-w-0 text-sm" data-earlier-revisions>
    <summary class="cursor-pointer font-medium">${t.myTracks.earlier(revisions.length)}</summary>
    <div class="mt-2">
      ${compactList(
        t.myTracks.earlier(revisions.length),
        revisions.map((revision) =>
          compactRow({
            title: t.publish.revision(revision.revision),
            href: links.draft(revision.draftId),
            details: [formatRecent(revision.publishedAt, locale)],
            end: revision.state === 'yanked' ? stateBadge(t, 'YANKED') : visibilityBadge(locale, revision.visibility),
          }),
        ),
      )}
    </div>
  </details>`;
}
