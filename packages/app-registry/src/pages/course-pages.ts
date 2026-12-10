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
import { entityLabel, entityLink } from './entity-icon.ts';
import { contextPublisherField, REGISTRATIONS_PATH, type PageContent } from './layout.ts';
import { compilationText } from './compilation-text.ts';
import { takeDownControl } from './take-down.ts';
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
  input: { context: PublisherContext | undefined; courses: CourseView[] },
): TemplateResult {
  const t = courseText(locale);
  const shared = compilationText(locale);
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
              ${contextPublisherField(shared.owner, 'ownerPublisherId', input.context)}
              <label class="grid gap-1 text-sm"
                >${shared.slug}
                <input
                  class="input"
                  name="slug"
                  required
                  minlength="3"
                  maxlength="40"
                  pattern="[a-z0-9](?:-?[a-z0-9]){2,39}"
                  autocomplete="off"
              /></label>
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
      input.courses.length === 0
        ? html`<p class="text-muted-foreground">${t.none}</p>`
        : html`<div class="table-container">
            <table class="table">
              <thead>
                <tr>
                  <th>${t.name}</th>
                  <th>${t.kind}</th>
                  <th>${shared.owner}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${input.courses.map(
                  (course) =>
                    html`<tr>
                      <td><a href=${`/courses/${course.id}/edit`}>${course.name}</a></td>
                      <td>${t.kinds[course.kind]}</td>
                      <td>${course.owner.name}</td>
                      <td><span class="badge" data-variant="secondary">${shared.states[course.state]}</span></td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>`
    }`;
}

export interface CourseEditInput {
  course: CourseView;
  draft: CourseDraftView;
  notice?: 'saved' | 'stale';
  /** Why the last publication was refused. */
  issues?: readonly string[];
}

/** Editing a Course: its definition, publishing a revision and taking it down (section 3.7). */
export function courseEditBody(locale: Locale, input: CourseEditInput): PageContent {
  const t = courseText(locale);
  const shared = compilationText(locale);
  const { course, draft } = input;
  const definition = draft.definition;
  const revision = course.currentRevision?.revision;
  const generation = html`<input type="hidden" name="generation" value=${String(draft.generation)} />`;
  const crumbs: PageContent['crumbs'] = [
    { label: pageText(locale).drafts, href: REGISTRATIONS_PATH },
    { label: browseText(locale).mine.courses, href: `${REGISTRATIONS_PATH}/courses`, kind: 'course' },
    { label: definition.name, kind: 'course' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${definition.name}</h1>
      <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
        ${course.owner.name}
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
              ${options(['public', 'unlisted'] as const, shared.visibilities, definition.visibility)}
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
        <label class="grid gap-1 text-sm"
          >${t.trophies}
          <textarea class="textarea" name="trophies" rows="3">${trophyLines(definition.trophies)}</textarea>
          <span class="text-muted-foreground">${t.trophiesLead}</span>
        </label>
        <p><button class="btn" type="submit">${shared.save}</button></p>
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
          <input class="input" type="file" name="files" multiple required accept=".bms,.bme,.bml,.pms,.bmson" />
          <button class="btn" type="submit">${shared.add}</button>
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
            <button class="btn" type="submit" ?disabled=${definition.stages.length === 0}>${shared.publish}</button>
          </form>
        </div>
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

/** A Course's public page: its stages, fingerprints, exports and the link that adds it to Be-Music Play. */
export function coursePublicBody(
  locale: Locale,
  input: { course: CourseView; followURL: string; chartLinks?: ChartLinks },
): PageContent {
  const browse = browseText(locale);
  const t = courseText(locale);
  const shared = compilationText(locale);
  const { course } = input;
  const revision = course.currentRevision!;
  const exportURL = (format: string) => `/v0/courses/${course.id}/export?format=${format}`;
  const lr2 = revision.definition.stages.every((stage) => stage.md5 !== undefined);
  const crumbs: PageContent['crumbs'] = [
    { label: browse.nav.courses, href: '/courses', kind: 'course' },
    { label: course.owner.name, href: publisherPath(course.owner), kind: course.owner.kind },
    { label: course.name, kind: 'course' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${entityLabel('course', course.name)}</h1>
      <p class="text-muted-foreground text-sm">${t.kinds[course.kind]} · ${t.revision(revision.revision)}</p>
      <p class="text-muted-foreground text-sm">${publisherAnchor(course.owner)}</p>
      <p class="flex flex-wrap items-center gap-3">
        <a class="btn no-underline" href=${input.followURL}>${shared.follow}</a>
        <span class="text-sm">${t.exports}:</span>
        ${lr2 ? html`<a class="text-sm" href=${exportURL('lr2crs')}>LR2 (.lr2crs)</a>` : nothing}
        ${course.kind === 'nonstop' ? nothing : html`<a class="text-sm" href=${exportURL('beatoraja')}>beatoraja</a>`}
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
    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th>${t.stage}</th>
            <th>${t.title}</th>
            <th>${t.hashes}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${revision.definition.stages.map((stage, index) => {
            const link = input.chartLinks?.of(stage);
            const title = stage.title ?? link?.trackTitle ?? '';
            return html`<tr>
              <td>${index + 1}</td>
              <td>
                ${link === undefined ? title : entityLink('track', link.href, title)}${
                  stage.artist === undefined ? nothing : html` — ${stage.artist}`
                }
              </td>
              <td class="text-xs">
                ${stage.md5 === undefined ? nothing : html`<div><code>md5 ${stage.md5}</code></div>`}
                ${stage.sha256 === undefined ? nothing : html`<div><code class="break-all">sha256 ${stage.sha256}</code></div>`}
                <div><code class="break-all">${stage.chartFingerprint}</code></div>
              </td>
              <td>
                ${link === undefined ? nothing : html`<a class="text-sm" href=${link.tryURL} data-try>${browse.try}</a>`}
              </td>
            </tr>`;
          })}
        </tbody>
      </table>
    </div>`;
  return { crumbs, body };
}
