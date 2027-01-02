import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { PackageBlocker, PackageCandidate, PackageTarget } from '../packages/listing.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { actionIcon } from './action-icon.ts';
import { browseText } from './browse-text.ts';
import { compactList, compactRow } from './compact-list.ts';
import {
  ADD_TO_PACKAGE_PATH,
  contextPublisherField,
  STUDIO_PATH,
  STUDIO_TRACKS_PATH,
  type PageContent,
} from './layout.ts';
import { visibilityOptions } from './package-pages.ts';
import { packageText } from './package-text.ts';
import { visibilityBadge, wrappedTitle } from './studio-row.ts';
import { submitButton } from './team-pages.ts';

interface AddToPackageText {
  heading: string;
  lead: string;
  tracks: (count: number) => string;
  nothingChosen: string;
  noneUsable: string;
  backToTracks: string;
  blockers: Record<PackageBlocker, string>;
  /** The form for a new Package. */
  newLead: string;
  newNotPublic: string;
  create: (count: number) => string;
  creating: string;
  /** The form for a Package there is. */
  existing: string;
  existingLead: string;
  choose: string;
  target: (target: PackageTarget, visibility: string) => string;
  existingNotPublic: string;
  add: (count: number) => string;
  adding: string;
}

const TEXT: Record<Locale, AddToPackageText> = {
  en: {
    heading: 'Add to a package',
    lead: 'Players get the tracks once you publish the package on the next page. You can reorder them there first.',
    tracks: (count) => `Selected tracks (${count})`,
    nothingChosen: 'Select the tracks to add in your track list.',
    noneUsable: 'None of the selected tracks can go into a package.',
    backToTracks: 'Back to tracks',
    blockers: {
      'taken-down': 'Left out: this track was taken down.',
      held: 'Left out: this track is on hold while a report is reviewed.',
      private: 'Left out: this track is private. Make it public or unlisted to include it.',
      unavailable: 'Left out: this track is not available right now.',
    },
    newLead: 'Starts a draft with the selected tracks.',
    newNotPublic:
      'The package cannot be public, as unlisted tracks are selected. To publish it for everyone, make those tracks public first.',
    create: (count) => `Create with ${count} ${count === 1 ? 'track' : 'tracks'}`,
    creating: 'Creating',
    existing: 'Add to an existing package',
    existingLead: 'The tracks go to the end. Those already in the package stay where they are.',
    choose: 'Choose a package',
    target: ({ title, tracks }, visibility) =>
      `${title} (${visibility} · ${tracks} ${tracks === 1 ? 'track' : 'tracks'})`,
    existingNotPublic: 'Unlisted tracks cannot go into a public package.',
    add: (count) => `Add ${count} ${count === 1 ? 'track' : 'tracks'}`,
    adding: 'Adding',
  },
  ja: {
    heading: 'パッケージに追加',
    lead: '追加した内容は、次のページでパッケージを公開すると、プレイヤーに反映されます。公開する前に曲順も変更できます。',
    tracks: (count) => `選択した楽曲（${count} 曲）`,
    nothingChosen: '楽曲の一覧で、パッケージに追加する楽曲を選んでください。',
    noneUsable: '選択した楽曲は、どれもパッケージに追加できません。',
    backToTracks: '楽曲の一覧に戻る',
    blockers: {
      'taken-down': '取り下げ済みのため、追加できません。',
      held: '通報の確認中のため、追加できません。',
      private: '非公開のため、追加できません。先に「公開」か「限定公開」に変更してください。',
      unavailable: '現在利用できないため、追加できません。',
    },
    newLead: '選択した楽曲の入った下書きを作成します。',
    newNotPublic:
      '限定公開の楽曲を選択しているため、パッケージを「公開」にはできません。「公開」にするには、先に楽曲を「公開」に変更してください。',
    create: (count) => `${count} 曲で作成`,
    creating: '作成中',
    existing: '既存のパッケージに追加',
    existingLead: '今の曲順を保ったまま、末尾に追加します。',
    choose: 'パッケージを選択',
    target: ({ title, tracks }, visibility) => `${title}（${visibility}・${tracks} 曲）`,
    existingNotPublic: '限定公開の楽曲は「公開」のパッケージに追加できません。',
    add: (count) => `${count} 曲を追加`,
    adding: '追加中',
  },
};

export const addToPackageHeading = (locale: Locale): string => TEXT[locale].heading;

const trackRow = (locale: Locale, track: PackageCandidate): TemplateResult =>
  compactRow({
    title: wrappedTitle('track', track.title),
    titleHint: track.title,
    wrapTitle: true,
    details: [track.artist],
    end: visibilityBadge(locale, track.visibility),
    extra:
      track.blocker === null
        ? nothing
        : html`<span class="text-destructive inline-flex items-start gap-1.5" data-package-blocker=${track.blocker}
            ><span class="mt-0.5 inline-flex [&_svg]:size-3!">${actionIcon('TriangleAlert')}</span>${
              TEXT[locale].blockers[track.blocker]
            }</span
          >`,
  });

/** One of the two ways on, as a card around its form. */
const choiceCard = (id: string, title: string, lead: string, action: string, fields: TemplateResult) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`}>
    <header>
      <h2 id=${`${id}-heading`}>${title}</h2>
      <p>${lead}</p>
    </header>
    <section>
      <form class="grid gap-4" method="post" action=${action} id=${`${id}-form`} data-update>${fields}</form>
    </section>
  </section>`;

interface AddToPackageInput {
  issuer?: string | undefined;
  context: PublisherContext | undefined;
  tracks: readonly PackageCandidate[];
  targets: readonly PackageTarget[];
}

/** The two forms for the tracks a Package can hold; only the one for a new Package where there is none yet. */
function choices(locale: Locale, input: AddToPackageInput, usable: readonly PackageCandidate[]): TemplateResult {
  const t = TEXT[locale];
  const words = packageText(locale);
  const { targets } = input;
  const publicAllowed = usable.every((track) => track.inPublic);
  const closed = (target: PackageTarget) => target.visibility === 'public' && !publicAllowed;
  const releases = usable.map((track) => html`<input type="hidden" name="release" value=${track.releaseId} />`);
  const note = (id: string, text: string) => html`<p class="text-muted-foreground" id=${id}>${text}</p>`;
  const create = choiceCard(
    'new-package',
    words.newPackage,
    t.newLead,
    '/packages',
    html`${releases} ${contextPublisherField(words.owner, 'ownerPublisherId', input.context, input.issuer)}
      <label class="grid gap-1 text-sm"
        >${words.title} <input class="input" name="title" required maxlength="200" autocomplete="off"
      /></label>
      <div class="grid gap-1 text-sm">
        <label class="grid gap-1"
          >${words.visibility}
          <select
            class="select w-full"
            name="visibility"
            aria-describedby=${publicAllowed ? nothing : 'package-not-public'}
          >
            ${visibilityOptions(words, publicAllowed ? 'public' : 'unlisted', publicAllowed ? undefined : 'public')}
          </select></label
        >
        ${publicAllowed ? nothing : note('package-not-public', t.newNotPublic)}
      </div>
      <div>
        ${submitButton('new-package-form', html`${actionIcon('Plus')} ${t.create(usable.length)}`, t.creating)}
      </div>`,
  );
  if (targets.length === 0) return html`<div class="max-w-prose">${create}</div>`;
  const someClosed = targets.some(closed);
  const add = choiceCard(
    'existing-package',
    t.existing,
    t.existingLead,
    ADD_TO_PACKAGE_PATH,
    html`${releases}
      <div class="grid gap-1 text-sm">
        <label class="grid min-w-0 gap-1"
          >${words.package}
          <select
            class="select w-full"
            name="packageId"
            required
            aria-describedby=${someClosed ? 'target-not-public' : nothing}
          >
            <option value="">${t.choose}</option>
            ${targets.map(
              (target) =>
                html`<option value=${target.id} ?disabled=${closed(target)}>
                  ${t.target(target, words.visibilityShort[target.visibility])}
                </option>`,
            )}
          </select></label
        >
        ${someClosed ? note('target-not-public', t.existingNotPublic) : nothing}
      </div>
      <div>
        ${submitButton('existing-package-form', html`${actionIcon('Plus')} ${t.add(usable.length)}`, t.adding)}
      </div>`,
  );
  return html`<div class="grid items-start gap-4 md:grid-cols-2">${create} ${add}</div>`;
}

/** `/studio/packages/add`: the selected tracks, and the Package they go into: a new one, or one there is. */
export function addToPackageBody(locale: Locale, input: AddToPackageInput): PageContent {
  const t = TEXT[locale];
  const { tracks } = input;
  const usable = tracks.filter((track) => track.blocker === null);
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
      ${usable.length === 0 ? nothing : html`<p class="text-muted-foreground text-sm">${t.lead}</p>`}
    </div>
    ${
      usable.length === 0
        ? html`<p class="text-sm" data-package-empty>${tracks.length === 0 ? t.nothingChosen : t.noneUsable}</p>`
        : choices(locale, input, usable)
    }
    ${
      tracks.length === 0
        ? nothing
        : html`<section class="grid min-w-0 gap-2" aria-labelledby="tracks-heading">
            <h2 class="font-medium" id="tracks-heading">${t.tracks(tracks.length)}</h2>
            ${compactList(
              t.tracks(tracks.length),
              tracks.map((track) => trackRow(locale, track)),
            )}
          </section>`
    }
    ${
      usable.length === 0
        ? html`<p><a class="btn" data-variant="outline" href=${STUDIO_TRACKS_PATH}>${t.backToTracks}</a></p>`
        : nothing
    }`;
  return {
    crumbs: [{ label: browseText(locale).mine.packages, href: `${STUDIO_PATH}/packages` }, { label: t.heading }],
    body,
  };
}
