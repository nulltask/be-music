import { html, nothing, progressTemplate } from '@be-music/service-web-theme/server';
import type { JobView } from '../drafts/inventory.ts';
import type { AutoPublication, DraftPageInput } from './draft-pages.ts';
import type { PageText } from './text.ts';
import { JOB_STAGES, jobProgressOf, type JobStage } from '../jobs/progress.ts';
import type { JobKind } from '../jobs/runner.ts';

/**
 * How far a running job is: its stage among the stages of its kind, and a bar of the stage's items. Preparation shows an
 * indeterminate bar until the first count arrives. The scan omits single-item stages from its bars.
 */
export function jobProgressView(t: PageText, job: JobView) {
  const progress = jobProgressOf(job.progress);
  const stages: readonly JobStage[] = JOB_STAGES[job.kind as JobKind] ?? [];
  const step = progress === undefined ? -1 : stages.indexOf(progress.stage);
  if (progress === undefined || step < 0 || progress.total === 0)
    return job.kind !== 'scan'
      ? html`<div role="progressbar" aria-label=${t.prepare.running} class="bg-muted h-2 overflow-hidden rounded-full">
          <div class="bg-primary/40 h-full motion-safe:animate-pulse"></div>
        </div>`
      : nothing;
  const counted = progress.total > 1 || job.kind !== 'scan';
  return html`<div class="grid gap-1" data-job-progress=${progress.stage} data-job-id=${job.id}>
    <p class="text-sm">
      ${t.jobStep(step + 1, stages.length, t.jobStage[progress.stage])}${
        counted
          ? html` <span class="text-muted-foreground">${t.jobCount(Math.floor(progress.done), progress.total)}</span>`
          : nothing
      }
    </p>
    ${counted ? progressTemplate({ value: progress.done, max: progress.total, label: t.jobStage[progress.stage] }) : nothing}
  </div>`;
}

/** Why a registration that was sent is not published yet, or no more. */
export function publicationStopped(t: PageText, state: Exclude<AutoPublication, 'pending'>): string {
  if (state === 'held') return t.settings.publishHeld;
  return state === 'taken-down' ? t.settings.publishTakenDown : t.settings.publishBlocked;
}

export function preparationHint(t: PageText, input: Pick<DraftPageInput, 'mayPublish' | 'autoPublication' | 'addOn'>) {
  if (input.addOn && !input.addOn.allowed) {
    if (input.addOn.rejected) return t.settings.addOnRejected;
    return !input.addOn.base || input.addOn.base.add_on_policy === 'closed'
      ? t.settings.addOnClosed
      : t.prepare.approval;
  }
  if (input.autoPublication === 'pending') return t.prepare.automatic;
  if (input.autoPublication !== undefined) return publicationStopped(t, input.autoPublication);
  return input.mayPublish ? t.prepare.manual : t.prepare.team;
}
