import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { publisherPath, trackPath } from '../browse/browse.ts';
import { TRANSFERS_PATH } from '../notifications/notices.ts';
import {
  type TransferBlocker,
  type TransferCandidate,
  type TransferDecision,
  type TransferCounts,
  type TransferView,
} from '../transfers/transfers.ts';
import { actionIcon } from './action-icon.ts';
import { compactList, compactRow } from './compact-list.ts';
import { formatRecent } from './format.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { STUDIO_TRACKS_PATH, type PageContent } from './layout.ts';
import { publisherLabel } from './publisher-label.ts';
import { visibilityBadge, wrappedTitle } from './studio-row.ts';
import { submitButton } from './team-pages.ts';
import { pageText } from './text.ts';
import { transferText, type TransferText } from './transfer-text.ts';

/** The form that offers works, which the lists and the works' own pages link with what to offer. */
export const NEW_TRANSFER_PATH = `${TRANSFERS_PATH}/new`;

/** Where the form of the selected offers posts. */
export const TRANSFER_DECISIONS_PATH = `${TRANSFERS_PATH}/decisions`;

/** The link that opens the form for one work, by the Release its page shows or the Package's ID. */
export function transferLink(locale: Locale, work: { release: string } | { package: string }): TemplateResult {
  const t = transferText(locale);
  return html`<p class="text-muted-foreground text-sm">${t.offerLead}</p>
    <a
      class="btn w-fit"
      data-variant="outline"
      href=${`${NEW_TRANSFER_PATH}?${new URLSearchParams(work).toString()}`}
      data-transfer-link
      >${actionIcon('Send')} ${t.offer}</a
    >`;
}

/** The link to the offers, with how many are open. */
export function transfersLink(locale: Locale, counts: TransferCounts): TemplateResult {
  const t = transferText(locale);
  return html`<p class="text-sm">
    <a class="underline underline-offset-4" href=${TRANSFERS_PATH} data-transfers-link
      >${counts.incoming + counts.outgoing > 0 ? t.waiting(counts) : t.view}</a
    >
  </p>`;
}

/** What the last form did, as the address it returns to says. */
export interface TransferOutcome {
  action: TransferDecision | 'offer';
  done: number;
  failed: number;
}

export const outcomePath = ({ action, done, failed }: TransferOutcome): string =>
  `${TRANSFERS_PATH}?${new URLSearchParams({ did: action, done: String(done), failed: String(failed) }).toString()}`;

const crumbsOf = (locale: Locale, ...last: PageContent['crumbs'][number][]): PageContent['crumbs'] => [
  { label: pageText(locale).drafts, href: STUDIO_TRACKS_PATH },
  ...last,
];

const blockerNote = (t: TransferText, blocker: TransferBlocker): TemplateResult =>
  html`<span class="text-destructive inline-flex items-start gap-1.5" data-transfer-blocker=${blocker}
    ><span class="mt-0.5 inline-flex [&_svg]:size-3!">${actionIcon('TriangleAlert')}</span>${t.blockers[blocker]}</span
  >`;

/** The work's public page, where it has one the other side can open. */
function workHref({ kind, from, targetId, slug, visibility, blocker }: TransferView): string | undefined {
  if (blocker === 'held' || blocker === 'taken-down' || blocker === 'gone') return undefined;
  if (kind === 'track') return visibility === 'public' ? trackPath(from, targetId) : undefined;
  return visibility === 'public' || visibility === 'unlisted' ? `/packages/${slug}` : undefined;
}

function transferRow(
  locale: Locale,
  transfer: TransferView,
  side: 'incoming' | 'outgoing',
  issuer: string | undefined,
): TemplateResult {
  const t = transferText(locale);
  const href = workHref(transfer);
  const label = (publisher: TransferView['from']) =>
    publisherLabel({ ...publisher, name: publisher.displayName }, issuer);
  return compactRow({
    avatar: html`<label class="-m-2 flex cursor-pointer p-2"
      ><input
        class="input"
        type="checkbox"
        id=${`transfer-${transfer.id}`}
        name="transfer"
        value=${transfer.id}
        aria-label=${t.select(transfer.title)}
    /></label>`,
    title: wrappedTitle(transfer.kind, transfer.title),
    titleHint: transfer.title,
    wrapTitle: true,
    ...(href === undefined ? {} : { href }),
    details: [
      html`${label(transfer.from)}<span class="mx-1.5" aria-hidden="true">→</span
        ><span class="sr-only">${t.to}</span>${label(transfer.to)}`,
      formatRecent(transfer.createdAt, locale),
    ],
    end: transfer.visibility === null ? nothing : visibilityBadge(locale, transfer.visibility),
    extra: transfer.blocker === null ? nothing : html`<div class="ms-7">${blockerNote(t, transfer.blocker)}</div>`,
  });
}

const decisionButton = (decision: TransferDecision, label: TemplateResult, outline: boolean) =>
  html`<button
    class="btn"
    type="submit"
    name="decision"
    value=${decision}
    data-variant=${outline ? 'outline' : nothing}
    data-transfer-decision
  >
    ${label}
  </button>`;

/**
 * The offers of one side as a form that decides the selected ones together. Without the script the checkboxes work one
 * by one (client/transfer-selection.ts selects all).
 */
function transferSection(
  locale: Locale,
  side: 'incoming' | 'outgoing',
  { items, total }: { items: readonly TransferView[]; total: number },
  issuer: string | undefined,
): TemplateResult {
  const t = transferText(locale);
  const words = t[side];
  return html`<section class="grid min-w-0 gap-2" aria-labelledby=${`${side}-heading`} data-transfers=${side}>
    <div class="grid gap-1">
      <h2 class="font-medium" id=${`${side}-heading`}>${words.heading}</h2>
      <p class="text-muted-foreground text-sm">${words.lead}</p>
    </div>
    ${
      items.length === 0
        ? html`<p class="text-sm">${words.none}</p>`
        : html`<form
            class="grid min-w-0 gap-3"
            method="post"
            action=${TRANSFER_DECISIONS_PATH}
            hx-post=${TRANSFER_DECISIONS_PATH}
            hx-target=${IN_PLACE_TARGET}
            hx-select=${IN_PLACE_TARGET}
            hx-swap=${IN_PLACE_SWAP}
            id=${`${side}-form`}
            data-transfer-selection
          >
            <label class="flex w-fit cursor-pointer items-center gap-3 px-3 py-1 text-sm" hidden data-select-all>
              <input class="input" type="checkbox" /> ${t.selectAll}
            </label>
            ${compactList(
              words.heading,
              items.map((transfer) => transferRow(locale, transfer, side, issuer)),
            )}
            ${total > items.length ? html`<p class="text-muted-foreground text-sm">${t.more(items.length, total)}</p>` : nothing}
            <div class="flex flex-wrap gap-2">
              ${
                side === 'incoming'
                  ? html`${decisionButton('accept', html`${actionIcon('Check')} ${t.accept}`, false)}
                    ${decisionButton('decline', html`${actionIcon('X')} ${t.decline}`, true)}`
                  : decisionButton('cancel', html`${actionIcon('X')} ${t.cancel}`, true)
              }
            </div>
          </form>`
    }
  </section>`;
}

/** `/studio/transfers`: the offers that wait for the Account's answer, and those it waits on (section 3.9). */
export function transfersBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    incoming: { items: readonly TransferView[]; total: number };
    outgoing: { items: readonly TransferView[]; total: number };
    outcome?: TransferOutcome | undefined;
  },
): PageContent {
  const t = transferText(locale);
  const { outcome, issuer } = input;
  return {
    crumbs: crumbsOf(locale, { label: t.heading }),
    body: html`<div class="grid gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
        <p class="text-muted-foreground text-sm">${t.lead}</p>
        ${
          outcome === undefined
            ? nothing
            : html`<div class="grid gap-1 text-sm" role="status" data-transfer-outcome=${outcome.action}>
                ${outcome.done > 0 ? html`<p>${t.done[outcome.action](outcome.done)}</p>` : nothing}
                ${outcome.failed > 0 ? html`<p class="text-destructive">${t.failed(outcome.failed)}</p>` : nothing}
              </div>`
        }
      </div>
      ${transferSection(locale, 'incoming', input.incoming, issuer)}
      ${transferSection(locale, 'outgoing', input.outgoing, issuer)}`,
  };
}

/** Why the form that offers works came back. */
export type RecipientError = 'unknown' | 'own';

/** `/studio/transfers/new`: the works to hand over and who to offer them to. */
export function newTransferBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    works: readonly TransferCandidate[];
    recipient?: string | undefined;
    error?: RecipientError | undefined;
  },
): PageContent {
  const t = transferText(locale);
  const { works, error, issuer } = input;
  const ready = works.filter((work) => work.blocker === null);
  const rows = works.map((work) =>
    compactRow({
      title: wrappedTitle(work.kind, work.title),
      titleHint: work.title,
      wrapTitle: true,
      details: [publisherLabel({ ...work.publisher, name: work.publisher.displayName }, issuer)],
      extra: work.blocker === null ? nothing : blockerNote(t, work.blocker),
    }),
  );
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.offerHeading}</h1>
      <p class="text-muted-foreground text-sm">${t.offerLead}</p>
    </div>
    ${
      works.length === 0
        ? html`<p class="text-sm" data-transfer-empty>${t.nothingChosen}</p>`
        : html`<section class="grid min-w-0 gap-2" aria-labelledby="works-heading">
            <h2 class="font-medium" id="works-heading">${t.works(works.length)}</h2>
            ${compactList(t.works(works.length), rows)}
          </section>`
    }
    ${
      ready.length === 0
        ? html`<p><a class="btn" data-variant="outline" href=${STUDIO_TRACKS_PATH}>${t.backToTracks}</a></p>`
        : html`<form
            class="grid max-w-prose gap-4"
            method="post"
            action=${TRANSFERS_PATH}
            id="transfer-form"
            data-update
          >
            ${ready.map((work) => html`<input type="hidden" name="work" value=${`${work.kind}:${work.id}`} />`)}
            <div class="grid gap-1 text-sm">
              <label class="grid gap-1"
                >${t.recipient}
                <input
                  class="input"
                  name="recipient"
                  value=${input.recipient ?? ''}
                  placeholder=${t.recipientPlaceholder}
                  data-suggest-url=${`${TRANSFERS_PATH}/recipient-suggestions`}
                  data-suggest-list="recipient-suggestions"
                  data-suggest-empty=${t.noRecipient}
                  required
                  maxlength="200"
                  autocomplete="off"
                  aria-invalid=${error === undefined ? nothing : 'true'}
                  aria-describedby=${error === undefined ? nothing : 'recipient-error'}
              /></label>
              ${
                error === undefined
                  ? nothing
                  : html`<p class="text-destructive" role="alert" id="recipient-error" data-form-error>
                      ${t.recipientErrors[error]}
                    </p>`
              }
              <div class="not-data-open:sr-only rounded-md border p-1" id="recipient-suggestions"></div>
            </div>
            <ul class="text-muted-foreground grid list-disc gap-1 ps-5 text-sm">
              ${t.terms.map((term) => html`<li>${term}</li>`)}
            </ul>
            <div>${submitButton('transfer-form', html`${actionIcon('Send')} ${t.send(ready.length)}`, t.sending)}</div>
          </form>`
    }`;
  return { crumbs: crumbsOf(locale, { label: t.heading, href: TRANSFERS_PATH }, { label: t.offerHeading }), body };
}

/** How a suggestion names a Publisher in the field: an Artist by its handle, a Team by the path of its page. */
export const recipientId = (publisher: { kind: 'artist' | 'team'; slug: string }): string =>
  publisher.kind === 'artist' ? publisher.slug : publisherPath(publisher).slice(1);
