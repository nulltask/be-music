import type { Locale } from '@be-music/service-web-theme';
import { html, nothing } from '@be-music/service-web-theme/server';
import { RIGHTS_USES, type RightsUse } from '../drafts/rights-model.ts';
import {
  CHANGEABLE_USES,
  FILES_MISSING,
  type ChangeableUse,
  type ChangeableUses,
} from '../releases/permissions-manifest.ts';
import type { ReleasePermissions } from '../releases/permissions.ts';
import { actionIcon } from './action-icon.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { jobProgressView } from './job-progress.ts';
import type { PageText } from './text.ts';
import { WAITING_RING_CLASS, waitingStatusClass } from './waiting-status.ts';

const TEXT = {
  en: {
    fixed: {
      webPlayback: 'This cannot be changed after publishing. To stop access, set the visibility to Private.',
      derivatives: 'To change this, update the track and publish a new revision.',
    },
    ends: 'If you turn a use off, new downloads and distribution stop right away. Files people already downloaded stay with them.',
    starts: 'If you turn a use on, it takes effect once the files it needs are ready.',
    heldHint: 'You can allow this once the review is finished.',
    preparing: 'Preparing',
    pending: (uses: string) => `Preparing: ${uses}`,
    pendingLead: 'The track stays available with its current settings until this is ready. You can close this page.',
    failed: (uses: string) => `Couldn’t prepare: ${uses}`,
    failedLead: 'The track is still available with its previous settings.',
    missing: 'Some of the original files are not stored. To allow this use, update the track with all of its files.',
    retry: 'Try again',
    join: (uses: readonly string[]) => uses.join(', '),
  },
  ja: {
    fixed: {
      webPlayback: '公開後は変更できません。公開をやめるときは、公開範囲を「非公開」にしてください。',
      derivatives: '変更するには、楽曲を更新して新しいリビジョンを公開してください。',
    },
    ends: '許可をやめると、新しいダウンロードや配信はすぐに止まります。すでにダウンロードされたファイルは回収できません。',
    starts: '新しく許可した利用方法は、必要なデータの準備が終わると有効になります。',
    heldHint: '運営による確認が終わると、許可できるようになります。',
    preparing: '準備中',
    pending: (uses: string) => `${uses}の準備をしています`,
    pendingLead: '準備が終わるまでは、今の設定のまま公開を続けます。このページは閉じてもかまいません。',
    failed: (uses: string) => `${uses}の準備に失敗しました`,
    failedLead: '楽曲は、変更前の設定のまま公開しています。',
    missing: '元のファイルの一部が保存されていません。許可するには、すべてのファイルをそろえて楽曲を更新してください。',
    retry: 'もう一度試す',
    join: (uses: readonly string[]) => uses.map((use) => `「${use}」`).join(''),
  },
} as const;

const isChangeable = (use: RightsUse): use is ChangeableUse => (CHANGEABLE_USES as readonly string[]).includes(use);

const ORDER: readonly RightsUse[] = ['webPlayback', ...RIGHTS_USES.filter((use) => use !== 'webPlayback')];

/** The uses a change adds to what the Release allows now, by name. */
const added = (t: PageText, locale: Locale, now: ChangeableUses, wanted: ChangeableUses) =>
  TEXT[locale].join(CHANGEABLE_USES.filter((use) => wanted[use] && !now[use]).map((use) => t.uses[use]));

/**
 * The uses of a published Release, which its publisher changes without a new revision where that leaves the play as it
 * is (docs/registry-spec.md section 10.1). The others stay in view and say why they are fixed.
 */
export function permissionsForm(
  t: PageText,
  locale: Locale,
  input: {
    draftId: string;
    releaseId: string;
    termsVersion: string;
    addOn: boolean;
    held: boolean;
    permissions: ReleasePermissions;
    /** The terms a saved change is made under. */
    terms: unknown;
  },
) {
  const text = TEXT[locale];
  const { current, pending } = input.permissions;
  const action = `/drafts/${input.draftId}/permissions`;
  return html`<form
    class="mb-4 grid gap-3 border-b pb-4"
    method="post"
    action=${action}
    hx-post=${action}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
    data-permissions-form
  >
    <input type="hidden" name="releaseId" value=${input.releaseId} />
    <input type="hidden" name="termsVersion" value=${input.termsVersion} />
    <fieldset class="grid min-w-0 gap-3 text-sm">
      <legend class="mb-2 font-medium">${t.permittedUses}</legend>
      ${ORDER.filter((use) => !input.addOn || use !== 'bemuseDistribution').map((use) => {
        const changeable = isChangeable(use);
        const preparing = changeable && pending?.[use] === true && !current[use];
        // A release under review is offered in no new way; what it allows may still end.
        const held = changeable && input.held && !current[use] && !preparing;
        const disabled = !changeable || held;
        return html`<label class=${disabled ? 'flex items-start gap-2' : 'flex cursor-pointer items-start gap-2'}>
          <input
            class="input mt-0.5 shrink-0"
            type="checkbox"
            name="uses"
            value=${use}
            ?checked=${changeable ? (pending ?? current)[use] : current[use]}
            ?disabled=${disabled}
            aria-describedby=${`permission-hint-${use}`}
          />
          <span class="grid gap-0.5">
            <span class=${disabled ? 'text-muted-foreground' : nothing}
              >${t.uses[use]}
              ${preparing ? html`<span class="badge" data-variant="secondary">${text.preparing}</span>` : nothing}</span
            >
            <span id=${`permission-hint-${use}`} class="text-muted-foreground text-xs"
              >${changeable ? (held ? text.heldHint : t.useHints[use]) : text.fixed[use as keyof typeof text.fixed]}</span
            >
          </span>
        </label>`;
      })}
    </fieldset>
    <div class="text-muted-foreground grid gap-1 text-xs [&>p]:text-xs">
      <p>${text.ends}</p>
      <p>${text.starts}</p>
      ${input.terms}
    </div>
    <div class="flex">
      <button class="btn ml-auto" type="submit">${actionIcon('Save')} ${t.publish.saveChanges}</button>
    </div>
  </form>`;
}

/** A use that is being prepared, or that could not be, on the published draft's page. */
export function permissionsStatus(t: PageText, locale: Locale, permissions: ReleasePermissions | undefined) {
  const text = TEXT[locale];
  const { job, pending, failed, current } = permissions ?? {};
  if (job === undefined || current === undefined) return nothing;
  if (pending !== undefined) {
    return html`<div class="grid gap-2 text-sm" data-permissions-status="preparing">
      <p class=${waitingStatusClass(false)} role="status">
        <span class=${WAITING_RING_CLASS} aria-hidden="true"></span>
        ${text.pending(added(t, locale, current, pending))}
      </p>
      ${job.state === 'running' ? jobProgressView(t, job) : nothing}
      <p class="text-muted-foreground">${text.pendingLead}</p>
    </div>`;
  }
  if (failed === undefined) return nothing;
  const { details = [] } = job.progress as { details?: readonly string[] };
  const retry = `/jobs/${job.id}/retry`;
  return html`<div class="grid gap-2 text-sm" data-permissions-status="failed">
    <p class="text-destructive flex items-start gap-2" role="alert">
      ${actionIcon('TriangleAlert')} ${text.failed(added(t, locale, current, failed))}
    </p>
    <p class="text-muted-foreground">${text.failedLead}</p>
    ${
      details.includes(FILES_MISSING)
        ? html`<p>${text.missing}</p>`
        : html`<form
            method="post"
            action=${retry}
            hx-post=${retry}
            hx-target=${IN_PLACE_TARGET}
            hx-select=${IN_PLACE_TARGET}
            hx-swap=${IN_PLACE_SWAP}
          >
            <button class="btn" data-size="sm" type="submit">${actionIcon('RotateCw')} ${text.retry}</button>
          </form>`
    }
  </div>`;
}
