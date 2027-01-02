import { scoreboardChartURL, scoreboardCourseURL } from '../http/scoreboard-origin.ts';
import { courseExports } from './course-exports.ts';
import { publisherLabel } from './publisher-label.ts';
import { actionIcon } from './action-icon.ts';
import { AUTHOR_LINKS, ownWorkDetails, ownWorkState, type StudioLinks } from './studio-row.ts';
import { compactList, compactRow, numberedTitle } from './compact-list.ts';
import { createRegistrationDialog } from './create-registration-dialog.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { ChartLinks } from '../browse/chart-links.ts';
import type { CourseDraftView, CourseView } from '../courses/courses.ts';
import { stageLines, trophyLines } from '../courses/form.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { publisherPath } from '../browse/browse.ts';
import { pageText } from './text.ts';
import { publisherAnchor } from './browse-pages.ts';
import { browseText } from './browse-text.ts';
import { entityLabel } from './entity-icon.ts';
import { contextPublisherField, STUDIO_PATH, STUDIO_TRACKS_PATH, type PageContent } from './layout.ts';
import { packageText } from './package-text.ts';
import { allTakenDown, takenDownLink } from './taken-down.ts';
import { takeDownControl } from './take-down.ts';
import { visibilityControl } from './visibility-control.ts';
import { courseText } from './course-text.ts';

const card = (id: string, title: string, body: TemplateResult | typeof nothing) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid gap-4">${body}</section>
  </section>`;

const KINDS = ['grade', 'expert', 'nonstop'] as const;

/** The constraints the edit page offers, by beatoraja's group. */
const CONSTRAINT_GROUPS = [
  ['grade', 'grade_mirror', 'grade_random'],
  ['no_speed'],
  ['no_good', 'no_great'],
  ['gauge_lr2', 'gauge_5k', 'gauge_7k', 'gauge_9k', 'gauge_24k'],
  ['ln', 'cn', 'hcn'],
] as const;

const options = <T extends string>(values: readonly T[], labels: Record<T, string>, selected: string) =>
  values.map((value) => html`<option value=${value} ?selected=${value === selected}>${labels[value]}</option>`);

/** The Account's Courses and a form to start one (docs/registry-spec.md section 3.7). */
export function coursesBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    context: PublisherContext | undefined;
    list: { courses: CourseView[]; takenDown: number };
    /** Whether those that were taken down are listed, too. */
    takenDown?: boolean;
  },
): TemplateResult {
  const t = courseText(locale);
  const shared = packageText(locale);
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.courses}</h1>
      <p class="text-muted-foreground text-sm">${t.coursesLead}</p>
    </div>
    ${
      input.context === undefined
        ? nothing
        : createRegistrationDialog(locale, {
            id: 'new-course-dialog',
            title: t.newCourse,
            action: '/courses',
            fields: html`
              ${contextPublisherField(shared.owner, 'ownerPublisherId', input.context, input.issuer)}
              <label class="grid gap-1 text-sm"
                >${t.name} <input class="input" name="name" required maxlength="200" autocomplete="off"
              /></label>
              <label class="grid gap-1 text-sm"
                >${t.kind}
                <select class="select" name="kind">
                  ${options(KINDS, t.kinds, 'grade')}
                </select></label
              >
            `,
          })
    }
    ${
      input.list.courses.length === 0
        ? input.list.takenDown > 0
          ? allTakenDown(locale, 'courses')
          : html`<p class="text-muted-foreground">${t.none}</p>`
        : compactList(
            browseText(locale).mine.courses,
            input.list.courses.map((course) => myCourseRow(locale, course, input.issuer, input.context?.current.id)),
          )
    }
    ${takenDownLink(locale, 'courses', { count: input.list.takenDown, shown: input.takenDown })}`;
}

export interface CourseEditInput {
  issuer?: string | undefined;
  course: CourseView;
  draft: CourseDraftView;
  notice?: 'saved' | 'stale';
  /** Why the last publication was refused. */
  issues?: readonly string[];
}

/** Editing a Course: its definition, publishing a revision and taking it down (section 3.7). */
export function courseEditBody(locale: Locale, input: CourseEditInput): PageContent {
  const t = courseText(locale);
  const shared = packageText(locale);
  const { course, draft } = input;
  const definition = draft.definition;
  const revision = course.currentRevision?.revision;
  const generation = html`<input type="hidden" name="generation" value=${String(draft.generation)} />`;
  const crumbs: PageContent['crumbs'] = [
    { label: pageText(locale).drafts, href: STUDIO_TRACKS_PATH },
    { label: browseText(locale).mine.courses, href: `${STUDIO_PATH}/courses`, kind: 'course' },
    { label: definition.name, kind: 'course' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${definition.name}</h1>
      <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
        ${publisherLabel(course.owner, input.issuer)}
        <span class="badge" data-variant="secondary">${shared.states[course.state]}</span>
        ${course.state === 'published' ? html`<a href=${`/courses/${course.slug}`}>${shared.publicPage}</a>` : nothing}
      </p>
      <p class="text-muted-foreground text-xs">${t.courseId} <code data-course-id>${course.id}</code></p>
      ${
        input.notice === undefined
          ? nothing
          : html`<p class=${input.notice === 'stale' ? 'text-destructive text-sm' : 'text-sm'} role="status">
              ${input.notice === 'stale' ? shared.stale : shared.saved}
            </p>`
      }
      ${
        input.issues === undefined || input.issues.length === 0
          ? nothing
          : html`<div class="alert" data-variant="destructive" role="alert">
              <h2>${t.issues}</h2>
              <section>
                <ul>
                  ${input.issues.map((issue) => html`<li>${issue}</li>`)}
                </ul>
              </section>
            </div>`
      }
    </div>
    ${card(
      'definition',
      shared.details,
      html`<form class="grid gap-3" method="post" action=${`/courses/${course.id}/draft`}>
        ${generation}
        <label class="grid gap-1 text-sm"
          >${t.name} <input class="input" name="name" required maxlength="200" value=${definition.name}
        /></label>
        <div class="flex flex-wrap gap-3">
          <label class="grid gap-1 text-sm"
            >${t.kind}
            <select class="select" name="kind">
              ${options(KINDS, t.kinds, definition.kind)}
            </select></label
          >
          <label class="grid gap-1 text-sm"
            >${shared.visibility}
            <select class="select" name="visibility">
              ${options(['public', 'unlisted', 'private'] as const, shared.visibilities, definition.visibility)}
            </select></label
          >
          <label class="grid gap-1 text-sm"
            >${t.keyMode}
            <input
              class="input"
              name="keyMode"
              type="number"
              min="1"
              max="48"
              value=${definition.keyMode === undefined ? '' : String(definition.keyMode)}
          /></label>
        </div>
        <div data-editor="stages" data-title=${t.stages}></div>
        <label class="grid gap-1 text-sm"
          >${t.stages}
          <textarea class="textarea font-mono" name="stages" rows="6">${stageLines(definition.stages)}</textarea>
          <span class="text-muted-foreground">${t.stagesLead}</span>
        </label>
        <fieldset class="grid gap-1 text-sm">
          <legend>${t.constraints}</legend>
          <div class="flex flex-wrap gap-x-4 gap-y-1">
            ${CONSTRAINT_GROUPS.flat().map(
              (constraint) =>
                html`<label class="flex items-center gap-1"
                  ><input
                    class="input"
                    type="checkbox"
                    name="constraints"
                    value=${constraint}
                    ?checked=${definition.constraints.includes(constraint)}
                  />
                  <code>${constraint}</code></label
                >`,
            )}
          </div>
          <span class="text-muted-foreground">${t.constraintsLead}</span>
        </fieldset>
        <div data-editor="trophies" data-title=${t.trophies}></div>
        <label class="grid gap-1 text-sm"
          >${t.trophies}
          <textarea class="textarea" name="trophies" rows="3">${trophyLines(definition.trophies)}</textarea>
          <span class="text-muted-foreground">${t.trophiesLead}</span>
        </label>
        <p><button class="btn" type="submit">${actionIcon('Save')} ${shared.save}</button></p>
      </form>`,
    )}
    ${card(
      'stage-files',
      t.stageFiles,
      html`<p class="text-muted-foreground text-sm">${t.stageFilesLead}</p>
        <form
          class="flex flex-wrap items-end gap-2"
          method="post"
          enctype="multipart/form-data"
          action=${`/courses/${course.id}/stage-files`}
        >
          ${generation}
          <input
            class="input"
            type="file"
            name="files"
            multiple
            required
            accept=".bms,.bme,.bml,.pms,.mbm,.bmc,.bmd,.bmson"
          />
          <button class="btn" type="submit">${actionIcon('Plus')} ${shared.add}</button>
        </form>`,
    )}
    ${card(
      'publish',
      shared.publish,
      html`<p class="text-sm" role="status">
          ${revision === undefined || course.state !== 'published' ? shared.publishedNever : t.published(revision)}
        </p>
        <p class="text-muted-foreground text-sm">${t.publishLead((revision ?? 0) + 1)}</p>
        <div class="flex flex-wrap gap-2">
          <form method="post" action=${`/courses/${course.id}/publish`}>
            ${generation}
            <button class="btn" type="submit" ?disabled=${definition.stages.length === 0}>
              ${actionIcon('Upload')} ${shared.publish}
            </button>
          </form>
        </div>
        ${
          course.state === 'published'
            ? visibilityControl(
                `/courses/${course.id}/visibility`,
                {
                  label: shared.visibility,
                  choices: shared.visibilities,
                  note: shared.visibilityNote.course,
                  submit: shared.changeVisibility,
                },
                course.visibility,
              )
            : nothing
        }
        ${
          course.state === 'published'
            ? takeDownControl(`/courses/${course.id}/take-down`, {
                ...shared.takeDownDialog,
                warning: shared.takeDownDialog.warning.course,
              })
            : nothing
        }`,
    )}`;
  return { crumbs, body };
}

/** A Course's public page: its stages, fingerprints, exports and the links that play it in Be-Music Play and add it there. */
export function coursePublicBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    course: CourseView;
    addURL: string;
    /** Be-Music Play's link to the Course (`playCourseURL`). */
    playURL: string;
    chartLinks?: ChartLinks;
    /** The Scoreboard's origin with its trailing slash (`scoreboardOrigin`), for the course's ranking. */
    scoreboardOrigin: string;
    /** The stage charts the Scoreboard has a page for, which their fingerprints link to. */
    rankedCharts?: ReadonlySet<string>;
  },
): PageContent {
  const browse = browseText(locale);
  const t = courseText(locale);
  const { course } = input;
  const revision = course.currentRevision!;
  const exports = courseExports(course);
  const crumbs: PageContent['crumbs'] = [
    { label: browse.nav.courses, href: '/courses', kind: 'course' },
    {
      label: course.owner.name,
      artistSlug: course.owner.slug,
      href: publisherPath(course.owner),
      kind: course.owner.kind,
    },
    { label: course.name, kind: 'course' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${entityLabel('course', course.name)}</h1>
      <p class="text-muted-foreground text-sm">${t.kinds[course.kind]} · ${t.revision(revision.revision)}</p>
      <p class="text-muted-foreground text-sm">${publisherAnchor(course.owner, input.issuer)}</p>
      <p class="flex flex-wrap items-center gap-3">
        <a class="btn" href=${input.playURL} data-play>${actionIcon('Play')} ${browse.tryInPlay}</a>
        <a class="btn" data-variant="outline" href=${input.addURL} data-library="add"
          >${actionIcon('Plus')} ${browse.addCourse}</a
        >
        <a class="text-sm" href=${scoreboardCourseURL(input.scoreboardOrigin, revision.courseFingerprint)} data-ranking
          >${t.ranking}</a
        >
        ${
          revision.lr2CourseFingerprint === undefined
            ? nothing
            : html`<a class="text-sm" href=${scoreboardCourseURL(input.scoreboardOrigin, revision.lr2CourseFingerprint)}
                >${t.rankingLR2Placement}</a
              >`
        }
        ${
          exports.length === 0
            ? nothing
            : html`<span class="text-sm">${t.exports}:</span>
                ${exports.map((file) => html`<a class="text-sm" href=${file.href} download>${file.label}</a>`)}`
        }
      </p>
      <p class="text-sm">${t.courseFingerprint}: <code class="break-all">${revision.courseFingerprint}</code></p>
      <p class="text-sm">${t.courseId}: <code data-course-id>${course.id}</code></p>
      ${
        revision.definition.constraints.length === 0
          ? nothing
          : html`<p class="text-sm">
              ${t.constraints}:
              ${revision.definition.constraints.map((constraint) => html`<code>${constraint}</code> `)}
            </p>`
      }
    </div>
    ${compactList(
      t.stages,
      revision.definition.stages.map((stage, index) => {
        const link = input.chartLinks?.of(stage);
        const title = stage.title ?? link?.trackTitle ?? '';
        return compactRow({
          title: numberedTitle(index + 1, link === undefined ? title : entityLabel('track', title)),
          href: link?.href,
          titleHint: title,
          details: [stage.artist],
          end:
            link?.tryURL === undefined
              ? nothing
              : html`<a class="text-sm font-medium underline underline-offset-4" href=${link.tryURL} data-try
                  >${browse.try}</a
                >`,
          extra: html`<details>
            <summary class="text-muted-foreground cursor-pointer">${t.hashes}</summary>
            ${stage.md5 === undefined ? nothing : html`<div><code class="break-all">md5 ${stage.md5}</code></div>`}
            ${stage.sha256 === undefined ? nothing : html`<div><code class="break-all">sha256 ${stage.sha256}</code></div>`}
            <div>
              ${
                input.rankedCharts?.has(stage.chartFingerprint)
                  ? html`<a
                      class="break-all"
                      href=${scoreboardChartURL(input.scoreboardOrigin, stage.chartFingerprint)}
                      data-ranking
                      ><code>${stage.chartFingerprint}</code></a
                    >`
                  : html`<code class="break-all">${stage.chartFingerprint}</code>`
              }
            </div>
          </details>`,
        });
      }),
    )}`;
  return { crumbs, body };
}

/**
 * A Course's row in the author's own list: its kind, owner (left out in `publisherId`'s own list), visibility and last
 * change, then its state unless published; it opens the edit page.
 */
export function myCourseRow(
  locale: Locale,
  course: CourseView,
  issuer: string | undefined,
  publisherId?: string,
  links: StudioLinks = AUTHOR_LINKS,
): TemplateResult {
  const href = links.course(course);
  return compactRow({
    title: entityLabel('course', course.name),
    ...(href === undefined ? {} : { href }),
    titleHint: course.name,
    details: [courseText(locale).kinds[course.kind], ...ownWorkDetails(locale, course, issuer, publisherId)],
    end: ownWorkState(locale, course),
  });
}
