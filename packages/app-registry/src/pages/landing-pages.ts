import { publisherAnchor } from './browse-pages.ts';
import type { Locale } from '@be-music/service-web-theme';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { trackPath, type TrackListing } from '../browse/browse.ts';
import { browseText } from './browse-text.ts';
import { entityLink } from './entity-icon.ts';
import { REGISTRATIONS_PATH } from './layout.ts';
import { pageText } from './text.ts';

/** The front page's text (docs/registry-spec.md section 3). */
const TEXT = {
  en: {
    heading: 'Be-Music Registry',
    lead: 'Explore BMS tracks published by their artists. Try one in Be-Music Play, or follow an artist to get their new releases.',
    newTracks: 'New tracks',
    noTracks: 'Nothing has been published yet.',
    allTracks: 'All tracks',
    explore: 'Browse',
    publish: 'Publish your BMS',
    publishLead: 'Register your BMS and publish them under your own name or as a team.',
  },
  ja: {
    heading: 'Be-Music Registry',
    lead: 'アーティスト自身が公開した BMS の楽曲を集めています。Be-Music Play でテストプレイしたり、アーティストをフォローして新しい release を受け取ったりできます。',
    newTracks: '新着の楽曲',
    noTracks: 'まだ公開された楽曲はありません。',
    allTracks: 'すべての楽曲',
    explore: '探す',
    publish: '自分の BMS を公開する',
    publishLead: '個人または Team の名義で BMS を登録・公開できます。',
  },
} as const;

export interface LandingInput {
  issuer?: string | undefined;
  /**
   * Who reads the page. A visitor signs in to register; a guest account cannot register and is asked to keep its
   * account instead; an author goes on to their registrations.
   */
  viewer: 'visitor' | 'guest' | 'author';
  tracks: (TrackListing & { tryURL: string })[];
}

/** `/`: what the Registry holds, its newest tracks, and the way in for an author. */
export function landingBody(locale: Locale, input: LandingInput): TemplateResult {
  const t = TEXT[locale];
  const b = browseText(locale);
  const p = pageText(locale);
  return html`<div class="grid gap-2" data-landing>
      <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
      <p class="text-muted-foreground max-w-prose">${t.lead}</p>
      <p class="flex flex-wrap gap-4 text-sm" aria-label=${t.explore}>
        ${entityLink('artist', '/artists', html`${b.nav.artists} →`)}
        ${entityLink('track', '/tracks', html`${b.nav.tracks} →`)}
        ${entityLink('package', '/packages', html`${b.nav.packages} →`)}
        ${entityLink('course', '/courses', html`${b.nav.courses} →`)}
        ${entityLink('table', '/difficulty-tables', html`${b.nav.tables} →`)}
      </p>
    </div>
    <section class="card" data-size="sm" aria-labelledby="new-tracks-heading">
      <header><h2 id="new-tracks-heading">${t.newTracks}</h2></header>
      <section class="grid gap-3">
        ${
          input.tracks.length === 0
            ? html`<p class="text-muted-foreground text-sm">${t.noTracks}</p>`
            : html`<ul class="grid gap-2 text-sm">
                ${input.tracks.map(
                  (track) =>
                    html`<li class="flex flex-wrap items-baseline gap-x-2">
                      ${entityLink('track', trackPath(track.publisher, track.id), track.title)}
                      <span class="text-muted-foreground">${track.artist}</span>
                      <span class="text-muted-foreground">· ${publisherAnchor(track.publisher, input.issuer)}</span>
                      <a class="ms-auto" href=${track.tryURL} data-play=${track.title}>${b.try}</a>
                    </li>`,
                )}
              </ul>`
        }
        <p class="text-sm"><a href="/tracks">${t.allTracks} →</a></p>
      </section>
    </section>
    <section class="card" data-size="sm" aria-labelledby="publish-heading">
      <header><h2 id="publish-heading">${t.publish}</h2></header>
      <section class="grid gap-3">
        <p class="text-muted-foreground text-sm">${input.viewer === 'guest' ? p.guestLead : t.publishLead}</p>
        ${
          input.viewer === 'guest'
            ? nothing
            : input.viewer === 'author'
              ? html`<p>
                  <a class="text-sm font-medium underline underline-offset-4" href=${REGISTRATIONS_PATH}
                    >${b.nav.register}</a
                  >
                </p>`
              : html`<p>
                  <a
                    class="text-sm font-medium underline underline-offset-4"
                    href=${accountSignInPath(REGISTRATIONS_PATH)}
                    >${p.signIn}</a
                  >
                </p>`
        }
      </section>
    </section>`;
}
