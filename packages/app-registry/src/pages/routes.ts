import { mountCardRoutes, sitePicture } from './card-routes.ts';
import { acceptMissingSounds } from '../drafts/missing-sounds.ts';
import { html } from '@be-music/service-web-theme/server';
import { Hono } from 'hono';
import { currentActor, type Actor, type AppContext, type AppEnv } from '../context.ts';
import {
  activeUpdateId,
  createDraft,
  draftConfigSchema,
  draftView,
  FINAL_DRAFT_STATES,
  JOB_HELD_DRAFT_STATES,
  loadDraftFor,
  updateDraftConfig,
  type DraftConfig,
  type RegistrationSettings,
  type StoredDraftConfig,
} from '../drafts/drafts.ts';
import {
  ADD_ON_MAY_PUBLISH,
  addOnBaseForRelease,
  addOnPolicyOf,
  setAddOnPolicy,
  trackOfDistribution,
} from '../drafts/add-ons.ts';
import { ADD_ON_POLICIES, RELEASE_VISIBILITIES } from '../db/schema.ts';
import { changeReleasePermissions, releasePermissions } from '../releases/permissions.ts';
import { changeReleaseVisibility } from '../releases/visibility.ts';
import { publisherAllows } from '../drafts/access.ts';
import { commitInventory, loadJob } from '../drafts/inventory.ts';
import { cancelJob, loadScanReport, retryJob } from '../drafts/jobs.ts';
import { listMyDrafts } from '../drafts/list.ts';
import { earlierRevisions, publishedTitleOf } from '../drafts/tracks.ts';
import { previousSettingsOf } from '../drafts/previous-settings.ts';
import { previousRoleOf } from '../drafts/rights-model.ts';
import { declareRights, rightsDeclarationSchema, RIGHTS_USES, termsVersionOf } from '../drafts/rights.ts';
import { setDraftArchived } from '../drafts/archive.ts';
import { deleteDraft } from '../drafts/delete.ts';
import { listDraftUploads, removeUploads } from '../drafts/uploads.ts';
import { carryFiles, updateChanges } from '../drafts/update-files.ts';
import { Problem } from '../http/problem.ts';
import { readIntake } from '../operations/intake.ts';
import { scoreboardOrigin } from '../http/scoreboard-origin.ts';
import { sameWork } from '../scoreboard/chartsets.ts';
import { dispatchJob } from '../jobs/dispatch.ts';
import { createPreview } from '../prepare/preview.ts';
import { issuerOf } from '../prepare/run.ts';
import { loadPrepared, loadPrepareSummary, startPrepare } from '../prepare/start.ts';
import { deliverOutbox } from '../api/v0-releases.ts';
import { awaitDecision } from '../releases/automatic.ts';
import { ReleaseHeld } from '../releases/holds.ts';
import { publishDraft, releaseOfDraft, yankRelease } from '../releases/publish.ts';
import { listPackageGrants } from '../packages/grants.ts';
import { embedReleaseURL, releaseShareLinks } from '../browse/browse.ts';
import { ARCHIVED_REGISTRATIONS_PATH, restoredPath } from './archive-controls.ts';
import { mountAdminPages } from './admin-routes.ts';
import { mountBrowsePages } from './browse-routes.ts';
import { mountAddToPackagePages } from './add-to-package-routes.ts';
import { mountPackagePages } from './package-routes.ts';
import { mountCoursePages } from './course-routes.ts';
import { mountHomePages } from './home-routes.ts';
import { mountModeratedStudioPages } from './moderated-studio-routes.ts';
import { mountStudioPages } from './studio-routes.ts';
import { mountNotificationPages } from './notification-routes.ts';
import { mountMyTracksPages } from './my-tracks-routes.ts';
import { mountPublisherPages } from './publisher-routes.ts';
import { mountReportPages } from './report-pages.ts';
import { mountTablePages } from './table-routes.ts';
import { mountTransferPages } from './transfer-routes.ts';
import {
  EMBED_JS,
  EMBED_JS_HASH,
  CLIENT_JS,
  CLIENT_JS_HASH,
  LINK_PREVIEW_PATH,
  UPLOAD_HASH_JS,
  UPLOAD_MEDIA_JS,
  UPLOAD_ZIP_JS,
} from './client.generated.ts';
import {
  archivedDraftsBody,
  draftBody,
  draftPageName,
  draftFormError,
  draftPageRefreshes,
  DRAFT_RELOAD_SECONDS,
  type AutoPublication,
  type DraftFormState,
  type DraftPageInput,
} from './draft-pages.ts';
import { problemBody, problemHeading, type ProblemPageInput } from './problem-page.ts';
import { pageText } from './text.ts';
import { guideBody, guideLead, guideTitle } from './guide-pages.ts';
import { GUIDE_PATH, pageHeaders, STUDIO_TRACKS_PATH, renderPage, TERMS_PATH } from './layout.ts';
import { termsBody, termsTitle } from './terms-pages.ts';
import {
  authorOrSignIn,
  confirmTakeDown,
  frameFor,
  generationOf,
  idParam,
  page,
  parse,
  publicFrame,
  seeOther,
  signInReturnPath,
  text,
  visibilityOf,
} from './page-kit.ts';

/** Runs a form's change and returns to the draft; a draft that changed meanwhile says so instead of failing. */
async function draftForm(c: AppContext, draftId: string, change: () => Promise<unknown>): Promise<Response> {
  try {
    await change();
  } catch (error) {
    if (error instanceof Problem && error.code === 'generation-mismatch') {
      return seeOther(c, `/drafts/${draftId}?notice=stale`);
    }
    throw error;
  }
  return seeOther(c, `/drafts/${draftId}?notice=saved`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Changing a draft's files and the draft itself from its page: finishing the upload for an author who comes back after
 * the files were sent, removing files sent by mistake, deleting the draft, and starting an update of a published one.
 */
function mountDraftChangePages(pages: Hono<AppEnv>) {
  pages.post('/drafts/:id/commit', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    return draftForm(c, draftId, async () => {
      const committed = await commitInventory(c, author.actor, draftId, generationOf(form));
      dispatchJob(c, committed.job.id);
    });
  });

  pages.post('/drafts/:id/files/remove', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const ids = form.getAll('upload').filter((id): id is string => typeof id === 'string' && UUID.test(id));
    if (ids.length > 0) await removeUploads(c, author.actor, draftId, ids);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  // An update started before files were carried over, or whose files were cleaned up, takes them on request.
  pages.post('/drafts/:id/files/carry', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { draft } = await loadDraftFor(c, author.actor, idParam(c));
    await carryFiles(c, author.actor, draft);
    return seeOther(c, `/drafts/${draft.id}`);
  });

  pages.post('/drafts/:id/delete', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    confirmTakeDown(await c.req.formData());
    await deleteDraft(c, author.actor, idParam(c));
    return seeOther(c, `${STUDIO_TRACKS_PATH}?notice=deleted`);
  });

  // Archiving leaves for the list, whose notice offers to undo it; restoring returns to the page it was done on.
  pages.post('/drafts/:id/archive', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    await setDraftArchived(c, author.actor, draftId, true);
    return seeOther(c, `${STUDIO_TRACKS_PATH}?archived=${draftId}`);
  });

  pages.post('/drafts/:id/restore', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const from = text(await c.req.formData(), 'from');
    await setDraftArchived(c, author.actor, draftId, false);
    return seeOther(c, restoredPath(from, draftId));
  });

  pages.post('/drafts/:id/update', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { draft, publisher } = await loadDraftFor(c, author.actor, idParam(c));
    if (draft.state !== 'PUBLISHED' || draft.distributionId === null) {
      throw new Problem(409, 'invalid-state', 'Only a published registration can be updated.');
    }
    // The information, the rights settings and the files carry over; the rights are declared again under the current terms.
    const { track, rights } = JSON.parse(draft.configJSON) as DraftConfig;
    const next = await createDraft(
      c,
      author.actor,
      {
        publisherId: publisher.id,
        distributionId: draft.distributionId,
        config: { ...(track === undefined ? {} : { track }), ...(rights === undefined ? {} : { rights }) },
      },
      draft.addOnReleaseId,
      { resumeUpdate: true },
    );
    await carryFiles(c, author.actor, (await loadDraftFor(c, author.actor, next.id)).draft);
    return seeOther(c, `/drafts/${next.id}`);
  });
}

/**
 * Where a sign-in for an ended session lands (client/session.ts): the upload's hidden frame, or the tab the author
 * signed in again from. Only this page may sit in a frame, and only in the Registry's own pages.
 */
function mountSessionRenewed(pages: Hono<AppEnv>) {
  pages.get('/session-renewed', async (c) => {
    const frame = await frameFor(c, await currentActor(c));
    const t = pageText(frame.locale);
    const body = html`<div class="grid gap-4">
      <h1 class="text-2xl font-semibold tracking-tight">${t.sessionRenewed}</h1>
      <p class="text-muted-foreground">${t.sessionRenewedLead}</p>
    </div>`;
    return c.body(renderPage(frame, t.sessionRenewed, body), 200, pageHeaders(c.req.url, "'self'"));
  });
}

/** The page groups that live in modules or functions of their own, mounted after the drafts' pages. */
const PAGE_GROUPS = [
  mountHomePages,
  mountStudioPages,
  mountMyTracksPages,
  mountTransferPages,
  mountAddToPackagePages,
  mountPackagePages,
  mountCoursePages,
  mountTablePages,
  mountBrowsePages,
  mountPublisherPages,
  mountNotificationPages,
  mountReportPages,
  mountAuthorInformation,
  mountAdminPages,
  mountModeratedStudioPages,
  mountSessionRenewed,
  mountDraftChangePages,
  mountDraftSettingsPages,
];

/** Where a registration sent to be published stands, as its page says it. */
function autoPublicationOf({ blocked, heldBy }: NonNullable<StoredDraftConfig['publication']>): AutoPublication {
  if (blocked !== undefined) return blocked === 'release-taken-down' ? 'taken-down' : 'blocked';
  return heldBy === undefined ? 'pending' : 'held';
}

/** Everything one draft's page shows, loaded for the actor. */
async function draftPageInput(c: AppContext, actor: Actor, draftId: string): Promise<DraftPageInput> {
  const { draft, publisher } = await loadDraftFor(c, actor, draftId);
  const view = await draftView(c, draft, publisher);
  const [uploads, job, report, prepared, release, mayPublish, addOnBase, addOnCanPublish] = await Promise.all([
    listDraftUploads(c, actor, draft.id),
    view.latestJob === null ? null : loadJob(c, actor, view.latestJob.id),
    loadScanReport(c, actor, draft.id).then(
      ({ report }) => report,
      () => null,
    ),
    view.state === 'READY'
      ? loadPrepared(c, actor, draft.id).then(
          ({ summary }) => summary,
          () => null,
        )
      : view.state === 'PUBLISHED'
        ? loadPrepareSummary(c, draft.id, draft.generation)
        : null,
    view.state === 'PUBLISHED' || view.state === 'YANKED' ? releaseOfDraft(c, draft.id) : null,
    publisherAllows(c, actor, publisher.id, 'publish'),
    draft.addOnReleaseId === null ? null : addOnBaseForRelease(c.env.DB, draft.addOnReleaseId),
    draft.addOnReleaseId === null
      ? null
      : c.env.DB.prepare(`select 1 from drafts d where d.id = ? and ${ADD_ON_MAY_PUBLISH}`).bind(draftId).first(),
  ]);
  const notice = c.req.query('notice');
  const { publication } = JSON.parse(draft.configJSON) as StoredDraftConfig;
  // Only the Release's owners, admins and Artist manage its permissions; for anyone else the control stays hidden.
  const grants =
    release?.state === 'published' ? await listPackageGrants(c, actor, release.id).catch(() => undefined) : undefined;
  const share =
    release === null || release === undefined ? undefined : await releaseShareLinks(c, release, view.publisher);
  // The registration's add-on policy starts from the track's, for an update or a published registration.
  const trackId = draft.addOnReleaseId === null ? await trackOfDistribution(c, draft.distributionId) : null;
  // Tracks of the same work, as the Scoreboard files the charts: only a main registration names its track. Asked
  // alongside the add-on policy, so a slow Scoreboard adds no wait of its own.
  const [
    earlier,
    updateId,
    trackAddOnPolicy,
    permissions,
    work,
    changes,
    previousRole,
    previousSettings,
    publishedTitle,
  ] = await Promise.all([
    release && draft.distributionId ? earlierRevisions(c, draft.distributionId, release.revision) : [],
    release?.state === 'published' && draft.distributionId
      ? activeUpdateId(c, publisher.id, draft.distributionId)
      : null,
    trackId === null ? null : addOnPolicyOf(c.env.DB, trackId),
    release?.state === 'published' ? releasePermissions(c, draft.id, release.id) : undefined,
    report === null || draft.addOnReleaseId !== null
      ? undefined
      : sameWork(
          c.env,
          report.charts.map((chart) => chart.chartFingerprint),
          trackId,
        ),
    draft.distributionId === null || FINAL_DRAFT_STATES.has(draft.state) || JOB_HELD_DRAFT_STATES.has(draft.state)
      ? undefined
      : updateChanges(c, draft, report),
    draft.distributionId === null || FINAL_DRAFT_STATES.has(draft.state) ? undefined : previousRoleOf(c, draft),
    draft.distributionId === null || FINAL_DRAFT_STATES.has(draft.state) ? undefined : previousSettingsOf(c, draft),
    draft.distributionId === null || view.config.track?.title ? null : publishedTitleOf(c.env.DB, draft.distributionId),
  ]);
  return {
    draft: view,
    showArchive: c.env.SHOW_REGISTRATION_ARCHIVE === 'true',
    ...(updateId ? { updateId } : {}),
    uploads,
    ...(draft.addOnReleaseId === null
      ? {}
      : {
          addOn: {
            base: addOnBase,
            rejected: draft.addOnReview === 'rejected' && draft.addOnReviewGeneration === draft.generation,
            allowed: addOnCanPublish !== null,
          },
        }),
    mayPublish: mayPublish !== undefined,
    ...(publication?.generation === view.generation ? { autoPublication: autoPublicationOf(publication) } : {}),
    job,
    report,
    prepared,
    release,
    ...(permissions === undefined ? {} : { permissions }),
    ...(changes === undefined ? {} : { changes }),
    ...(previousRole === undefined ? {} : { previousRole }),
    ...(previousSettings === undefined ? {} : { previousSettings }),
    ...(publishedTitle === null ? {} : { publishedTitle }),
    earlier,
    ...(share === undefined ? {} : { share }),
    ...(trackAddOnPolicy === null ? {} : { trackAddOnPolicy }),
    // Be-Music Play opens only a Release it can link to: a private one is previewed before it is published.
    ...(release !== null && release !== undefined && share?.playURL != null
      ? { embedURL: embedReleaseURL(c, release.manifestURL) }
      : {}),
    ...(grants === undefined ? {} : { publicGranted: grants.some((grant) => grant.scope === 'public_packages') }),
    ...(notice === 'saved' ||
    notice === 'stale' ||
    (notice === 'restored' && c.env.SHOW_REGISTRATION_ARCHIVE === 'true')
      ? { notice }
      : {}),
    scoreboardOrigin: scoreboardOrigin(c.env, c.req.url),
    ...(work === undefined ? {} : { sameWork: work }),
  };
}

/** A form's text fields as the author sent them, to show again when the form is refused. */
function sentValues(form: FormData, names: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of names) {
    const value = form.get(name);
    if (typeof value === 'string') values[name] = value;
  }
  return values;
}

/**
 * Saves a settings form of the draft page. When the server refuses it (a field it does not take, a draft changed
 * meanwhile, terms that changed), the page comes back with what the author sent and why, instead of an error page
 * that loses the input.
 */
async function draftSettingsForm(
  c: AppContext,
  actor: Actor,
  draftId: string,
  sent: Omit<DraftFormState, 'error'>,
  change: () => Promise<unknown>,
): Promise<Response> {
  try {
    await change();
  } catch (error) {
    if (!(error instanceof Problem) || error.status >= 500 || error.status === 404) throw error;
    const input = await draftPageInput(c, actor, draftId);
    input.form = { ...sent, error: draftFormError(error) };
    delete input.notice;
    const frame = await frameFor(c, actor, draftPageRefreshes(input) ? { refreshSeconds: DRAFT_RELOAD_SECONDS } : {});
    const t = pageText(frame.locale);
    return page(
      c,
      frame,
      draftPageName(t, input),
      draftBody(frame.locale, { ...input, issuer: c.env.AUTH_ISSUER }),
      error.status,
    );
  }
  // A saved edit sends a prepared draft back to SCANNED; prepare it again in the background, as after a scan.
  await prepareAgain(c, actor, draftId);
  // A batch stays on the list. Skip the redirect and the full draft page for each successful submission.
  if (sent.section === 'settings' && c.req.header('Prefer') === 'return=minimal') return c.body(null, 204);
  return seeOther(c, `/drafts/${draftId}?notice=saved`);
}

/** Queues the preparation of a draft whose settings were just saved, where it can start; else its page offers it. */
async function prepareAgain(c: AppContext, actor: Actor, draftId: string): Promise<void> {
  try {
    const { draft } = await loadDraftFor(c, actor, draftId);
    if (draft.state !== 'SCANNED') return;
    const job = await startPrepare(c, actor, draftId, draft.generation);
    dispatchJob(c, job.id);
  } catch (error) {
    if (!(error instanceof Problem) || error.status >= 500) throw error;
  }
}

const TRACK_FIELDS = ['title', 'artist', 'genre'] as const;

function trackFromForm(form: FormData): NonNullable<DraftConfig['track']> {
  const track: NonNullable<DraftConfig['track']> = {};
  for (const name of TRACK_FIELDS) {
    const value = text(form, name);
    if (value !== undefined) track[name] = value;
  }
  return track;
}

function rightsFromForm(form: FormData, selected: readonly string[], mainBmsURL?: string) {
  const ticked = new Set(selected);
  const uses = Object.fromEntries(RIGHTS_USES.map((use) => [use, ticked.has(use)])) as Record<
    (typeof RIGHTS_USES)[number],
    boolean
  >;
  if (mainBmsURL !== undefined) uses.bemuseDistribution = false;
  const sourceURL = mainBmsURL ?? text(form, 'sourceURL');
  return parse(rightsDeclarationSchema, {
    role: mainBmsURL === undefined ? (text(form, 'role') ?? '') : 'addon-author',
    uses,
    termsVersion: text(form, 'termsVersion') ?? '',
    ...(sourceURL === undefined ? {} : { sourceURL }),
  });
}

function mountDraftSettingsPages(pages: Hono<AppEnv>) {
  pages.post('/drafts/:id/settings', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const sent = {
      section: 'settings',
      values: sentValues(form, [
        'title',
        'artist',
        'genre',
        'role',
        'publicPackageAllowed',
        'releaseVisibility',
        'addOnPolicy',
      ]),
      uses: form.getAll('uses').filter((use): use is string => typeof use === 'string'),
    } as const;
    return draftSettingsForm(c, author.actor, draftId, sent, async () => {
      const { draft } = await loadDraftFor(c, author.actor, draftId);
      const old = JSON.parse(draft.configJSON) as DraftConfig;
      const base = draft.addOnReleaseId === null ? null : await addOnBaseForRelease(c.env.DB, draft.addOnReleaseId);
      if (draft.addOnReleaseId !== null && (base === null || base.add_on_policy === 'closed')) {
        throw new Problem(409, 'invalid-state', 'The main BMS is not accepting add-ons.');
      }
      const declaration = rightsFromForm(
        form,
        sent.uses,
        base === null ? undefined : `${issuerOf(c.env.PUBLIC_ORIGIN)}/tracks/${base.track_id}`,
      );
      const packageId = draft.packageId;
      const intent = text(form, 'intent');
      const process = intent === 'process';
      const publishAfterPrepare =
        (process || intent === 'publish') &&
        (await publisherAllows(c, author.actor, draft.publisherId, 'publish')) !== undefined;
      if ((process || publishAfterPrepare) && !declaration.uses.webPlayback) {
        throw new Problem(422, 'invalid-body', 'Browser playback is required to prepare a release.', [
          { path: 'webPlayback', message: 'Allow browser playback.' },
        ]);
      }
      const settings: RegistrationSettings = {
        packageId,
        publishAfterPrepare,
        config: parse(draftConfigSchema, {
          track: trackFromForm(form),
          rights: { ...old.rights, ...declaration.uses },
          releaseVisibility: text(form, 'releaseVisibility') ?? '',
          publicPackageAllowed: text(form, 'publicPackageAllowed') === 'yes',
          // An add-on's track is the main package's, whose policy is not the add-on author's to set.
          ...(base === null && text(form, 'addOnPolicy') !== undefined
            ? { addOnPolicy: text(form, 'addOnPolicy') }
            : {}),
        }),
        declaration,
      };
      const generation = generationOf(form);
      // Sent once every file has arrived, the registration commits them; sent while they are still uploading, it is
      // saved, and the upload commits them when it finishes, so the author may close the page from then on.
      if (process && draft.state === 'UPLOADING') {
        try {
          const committed = await commitInventory(c, author.actor, draftId, generation, settings);
          dispatchJob(c, committed.job.id);
          return;
        } catch (error) {
          if (!(error instanceof Problem && error.code === 'upload-incomplete')) throw error;
        }
      }
      const saved = await updateDraftConfig(c, author.actor, draftId, generation, settings.config, settings);
      // A prepared draft whose preparation still holds is published now, with the visibility just sent; otherwise it
      // is prepared again and published once that finishes.
      if (publishAfterPrepare && saved.state === 'READY' && settings.config.releaseVisibility !== undefined) {
        try {
          await publishDraft(c, author.actor, draftId, saved.generation, settings.config.releaseVisibility);
        } catch (error) {
          // It is saved, and waits as one whose preparation just ended does; its page says for what.
          if (!(error instanceof ReleaseHeld)) throw error;
          await awaitDecision(c.env.DB, draftId, saved.generation, error, c.get('deps').now());
        }
        deliverOutbox(c);
      }
    });
  });

  // A published registration's add-on policy, changed on the track it became.
  pages.post('/drafts/:id/add-on-policy', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const value = text(await c.req.formData(), 'addOnPolicy');
    const policy = ADD_ON_POLICIES.find((item) => item === value);
    if (policy === undefined) throw new Problem(400, 'invalid-body', 'Choose an add-on policy.');
    const { draft } = await loadDraftFor(c, author.actor, draftId);
    const trackId = draft.addOnReleaseId === null ? await trackOfDistribution(c, draft.distributionId) : null;
    if (trackId === null) throw new Problem(409, 'invalid-state', 'Only a published registration has a track.');
    await setAddOnPolicy(c, author.actor, trackId, policy);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  pages.post('/drafts/:id/information', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const sent = { section: 'information', values: sentValues(form, ['title', 'artist', 'genre']), uses: [] } as const;
    return draftSettingsForm(c, author.actor, draftId, sent, async () => {
      const patch = parse(draftConfigSchema, { track: trackFromForm(form) });
      await updateDraftConfig(c, author.actor, draftId, generationOf(form), patch);
    });
  });

  pages.post('/drafts/:id/rights', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const sent = {
      section: 'rights',
      values: sentValues(form, ['role', 'sourceURL']),
      uses: form.getAll('uses').filter((use): use is string => typeof use === 'string'),
    } as const;
    return draftSettingsForm(c, author.actor, draftId, sent, async () => {
      const declaration = rightsFromForm(form, sent.uses);
      // A patch replaces the rights whole, so the license details an earlier version of the form took stay.
      const kept = (await loadDraftFor(c, author.actor, draftId)).draft;
      const { licenseExpression, licenseURL, attribution } = (JSON.parse(kept.configJSON) as DraftConfig).rights ?? {};
      const patch: DraftConfig = parse(draftConfigSchema, {
        rights: {
          ...declaration.uses,
          ...(licenseExpression === undefined ? {} : { licenseExpression }),
          ...(licenseURL === undefined ? {} : { licenseURL }),
          ...(attribution === undefined ? {} : { attribution }),
        },
      });
      // The settings ask for exactly the uses declared, so a draft never asks for more than its uploader granted.
      await updateDraftConfig(c, author.actor, draftId, generationOf(form), patch);
      await declareRights(c, author.actor, draftId, declaration);
    });
  });
}

/** The picture of the link previews that have none of their own, named after its content. */
function mountLinkPreviewPicture(pages: Hono<AppEnv>) {
  pages.get(LINK_PREVIEW_PATH, (c) =>
    c.body(sitePicture(), 200, {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    }),
  );
}

function mountPageAvailability(pages: Hono<AppEnv>) {
  for (const path of [ARCHIVED_REGISTRATIONS_PATH, '/drafts/:id/archive', '/drafts/:id/restore']) {
    pages.use(path, async (c, next) => (c.env.SHOW_REGISTRATION_ARCHIVE === 'true' ? next() : c.notFound()));
  }

  // Keep the published table files available to existing clients while hiding the HTML pages and forms.
  for (const path of [
    '/courses/*',
    '/difficulty-tables/*',
    '/tables/*',
    '/studio/courses',
    '/studio/tables',
    '/cards/courses/*',
    '/cards/difficulty-tables/*',
  ]) {
    pages.use(path, async (c, next) => {
      if (c.env.SHOW_COURSES_AND_TABLES === 'true' || /^\/tables\/[^/]+\/(header|data)\.json$/.test(c.req.path))
        return next();
      return c.notFound();
    });
  }
}

/** The pages that explain publishing here: the guide for authors and the terms an upload is made under. */
function mountAuthorInformation(pages: Hono<AppEnv>) {
  // Public: an author reads it before deciding whether to publish here.
  pages.get(GUIDE_PATH, async (c) => {
    const [actor, intake] = await Promise.all([currentActor(c).catch(() => null), readIntake(c.env.DB)]);
    const frame = await frameFor(c, actor);
    return page(
      c,
      publicFrame(c, frame, { path: GUIDE_PATH, description: guideLead(frame.locale), listed: true }),
      guideTitle(frame.locale),
      guideBody(frame.locale, { intakePaused: intake.paused }),
    );
  });

  // What an upload agrees to; public, so it can be read before signing in.
  pages.get(TERMS_PATH, async (c) => {
    const frame = await frameFor(c, await currentActor(c));
    return page(
      c,
      publicFrame(c, frame, { path: TERMS_PATH, description: '', listed: true }),
      termsTitle(frame.locale),
      termsBody(frame.locale, termsVersionOf(c)),
    );
  });
}

/**
 * The author pages (docs/registry-spec.md section 3.1), rendered on the server; the only script is the upload. Forms
 * post to the same paths the pages live under and call the same operations as the API, with its checks.
 */
export function createPages() {
  const pages = new Hono<AppEnv>();

  mountPageAvailability(pages);
  pages.get('/assets/upload-zip.js', (c) =>
    c.body(UPLOAD_ZIP_JS, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    }),
  );
  pages.get('/assets/upload-hash.js', (c) =>
    c.body(UPLOAD_HASH_JS, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    }),
  );
  pages.get('/assets/upload-media.js', (c) =>
    c.body(UPLOAD_MEDIA_JS, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    }),
  );

  pages.get('/assets/embed.js', (c) =>
    c.body(EMBED_JS, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      // The page asks for it by content hash (`?v=`), so a deployed change is fetched at once.
      'cache-control': c.req.query('v') === EMBED_JS_HASH ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    }),
  );

  mountLinkPreviewPicture(pages);
  mountCardRoutes(pages);
  pages.get('/assets/client.js', (c) =>
    c.body(CLIENT_JS, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      // The page asks for it by content hash (`?v=`), so a deployed change is fetched at once.
      'cache-control': c.req.query('v') === CLIENT_JS_HASH ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    }),
  );

  pages.get(ARCHIVED_REGISTRATIONS_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const drafts = await listMyDrafts(c, author.actor, { publisherId: frame.context?.current.id, archived: true });
    const body = archivedDraftsBody(frame.locale, {
      issuer: c.env.AUTH_ISSUER,
      publisherId: frame.context?.current.id,
      drafts,
      ...(c.req.query('notice') === 'restored' ? { notice: 'restored' } : {}),
    });
    return page(c, frame, pageText(frame.locale).archive.list, body);
  });

  pages.get('/drafts/:id', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { actor } = author;
    const input = await draftPageInput(c, actor, idParam(c));
    const frame = await frameFor(c, actor, draftPageRefreshes(input) ? { refreshSeconds: DRAFT_RELOAD_SECONDS } : {});
    const t = pageText(frame.locale);
    return page(c, frame, draftPageName(t, input), draftBody(frame.locale, { ...input, issuer: c.env.AUTH_ISSUER }));
  });

  pages.post('/drafts/:id/accept-missing-sounds', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    return draftForm(c, draftId, async () => {
      await acceptMissingSounds(c, author.actor, draftId, generationOf(form));
      await prepareAgain(c, author.actor, draftId);
    });
  });

  pages.post('/drafts/:id/prepare', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    return draftForm(c, draftId, async () => {
      const job = await startPrepare(c, author.actor, draftId, generationOf(form));
      dispatchJob(c, job.id);
    });
  });

  // A fresh link each time: the page never holds one that could expire while it is open.
  pages.post('/drafts/:id/try', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const preview = await createPreview(c, author.actor, idParam(c));
    return seeOther(c, preview.playURL);
  });

  // The draft page's frame of Be-Music Play's embed: each load of the frame gets a fresh link, as trying it does, so a
  // page left open never frames one that has expired. Signed out, the frame answers 404 rather than framing Accounts.
  pages.get('/drafts/:id/preview-embed', async (c) => {
    const actor = await currentActor(c);
    if (actor === null) throw new Problem(404, 'not-found', 'No such draft.');
    const preview = await createPreview(c, actor, idParam(c));
    c.header('cache-control', 'private, no-store');
    return c.redirect(preview.embedURL, 302);
  });

  pages.post('/drafts/:id/visibility', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const release = await releaseOfDraft(c, draftId);
    if (release === null || release.id !== text(form, 'releaseId'))
      throw new Problem(404, 'not-found', 'No such page.');
    const visibility = visibilityOf(form, RELEASE_VISIBILITIES);
    const combined = visibility === 'public' && text(form, 'editPublicSettings') === 'yes';
    const policy = ADD_ON_POLICIES.find((item) => item === text(form, 'addOnPolicy'));
    if (combined && form.has('addOnPolicy')) {
      const { draft } = await loadDraftFor(c, author.actor, draftId);
      if (!policy || draft.addOnReleaseId !== null) throw new Problem(422, 'invalid-body', 'Invalid add-on policy.');
    }
    await changeReleaseVisibility(
      c,
      author.actor,
      release.id,
      visibility,
      combined
        ? {
            publicPackageAllowed: text(form, 'publicPackageAllowed') === 'yes',
            ...(policy ? { addOnPolicy: policy } : {}),
          }
        : undefined,
    );
    deliverOutbox(c);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  pages.post('/drafts/:id/permissions', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const release = await releaseOfDraft(c, draftId);
    if (release === null || release.id !== text(form, 'releaseId'))
      throw new Problem(404, 'not-found', 'No such page.');
    const uses = new Set(form.getAll('uses'));
    try {
      const { jobId } = await changeReleasePermissions(c, author.actor, release.id, {
        uses: {
          originalDownload: uses.has('originalDownload'),
          bemuseDistribution: uses.has('bemuseDistribution'),
        },
        termsVersion: text(form, 'termsVersion') ?? '',
      });
      if (jobId !== null) dispatchJob(c, jobId);
    } catch (error) {
      // The release or the terms changed since the page was read: it comes back as it is now.
      const stale = error instanceof Problem && ['generation-mismatch', 'terms-changed'].includes(error.code);
      if (!stale) throw error;
      return seeOther(c, `/drafts/${draftId}?notice=stale`);
    }
    deliverOutbox(c);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  pages.post('/drafts/:id/take-down', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    confirmTakeDown(form);
    const release = await releaseOfDraft(c, draftId);
    if (release === null || release.id !== text(form, 'releaseId'))
      throw new Problem(404, 'not-found', 'No such page.');
    await yankRelease(c, author.actor, release.id, undefined);
    deliverOutbox(c);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  pages.post('/jobs/:id/cancel', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const job = await cancelJob(c, author.actor, idParam(c));
    return seeOther(c, `/drafts/${job.draftId}`);
  });

  pages.post('/jobs/:id/retry', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const job = await retryJob(c, author.actor, idParam(c));
    dispatchJob(c, job.id);
    return seeOther(c, `/drafts/${job.draftId}`);
  });

  for (const mount of PAGE_GROUPS) mount(pages);
  return pages;
}

/** A problem on a page, as a page (src/pages/problem-page.ts). */
export async function problemPage(c: AppContext, problem: Problem): Promise<Response> {
  const actor = await currentActor(c).catch(() => null);
  const frame = await frameFor(c, actor);
  const from = signInReturnPath(c);
  const input: ProblemPageInput = {
    problem,
    requestId: c.get('requestId'),
    ...(c.req.method === 'GET' || c.req.method === 'HEAD' ? { path: from } : { path: undefined, sentFrom: from }),
    signedIn: actor !== null,
    scripted: frame.clientScript !== undefined,
  };
  return page(c, frame, problemHeading(frame.locale, input), problemBody(frame.locale, input), problem.status);
}
