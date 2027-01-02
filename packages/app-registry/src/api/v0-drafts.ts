import type { Hono } from 'hono';
import { requireAccount, type AppContext, type AppEnv } from '../context.ts';
import {
  createDraft,
  draftConfigSchema,
  draftCreateSchema,
  draftETag,
  draftView,
  loadDraftFor,
  requireIfMatch,
  updateDraftConfig,
  type DraftView,
} from '../drafts/drafts.ts';
import { setDraftArchived } from '../drafts/archive.ts';
import { deleteDraft } from '../drafts/delete.ts';
import { registrationStartSchema, startRegistration } from '../drafts/start.ts';
import { createUploadBundle } from '../drafts/upload-bundles.ts';
import { claimUploads, uploadClaimSchema } from '../drafts/upload-claims.ts';
import { commitInventory, loadJob } from '../drafts/inventory.ts';
import { acceptMissingSounds } from '../drafts/missing-sounds.ts';
import { cancelJob, loadScanReport, retryJob } from '../drafts/jobs.ts';
import { listMyDrafts } from '../drafts/list.ts';
import { declareRights, listRightsDeclarations, rightsDeclarationSchema } from '../drafts/rights.ts';
import { dispatchJob } from '../jobs/dispatch.ts';
import { createPreview } from '../prepare/preview.ts';
import { loadPrepared, startPrepare } from '../prepare/start.ts';
import {
  abortUploadSession,
  completeUploadSession,
  createUploadSession,
  listDraftUploads,
  loadUploadSession,
  putUploadPart,
  removeUploads,
  uploadCreateSchema,
  uploadRemovalSchema,
} from '../drafts/uploads.ts';
import { readJSONBody } from '../http/body.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { Problem } from '../http/problem.ts';
import { privateJSON, uuidParam } from './v0.ts';

function draftResponse(c: AppContext, draft: DraftView, status: 200 | 201 = 200): Response {
  c.header('etag', draftETag(draft.generation));
  return privateJSON(c, draft, status);
}

/**
 * Drafts, uploads, the inventory commit and jobs (docs/registry-spec.md sections 5.1, 7 and 8). Everything here is
 * private to those who may author under the draft's Publisher; anyone else gets 404.
 */
export function mountDraftRoutes(v0: Hono<AppEnv>): void {
  v0.post('/drafts', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, draftCreateSchema);
    return runIdempotent(c, actor, 'draft.create', input, async () => ({
      status: 201,
      body: await createDraft(c, actor, input),
    }));
  });

  // A registration that starts from its upload: the draft and the uploader's declaration in one call.
  v0.post('/registrations', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, registrationStartSchema);
    return runIdempotent(c, actor, 'draft.start', input, async () => ({
      status: 201,
      body: await startRegistration(c, actor, input),
    }));
  });

  v0.get('/drafts', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listMyDrafts(c, actor, { archived: c.req.query('archived') === 'true' }) });
  });

  v0.get('/drafts/:id', async (c) => {
    const actor = await requireAccount(c);
    const { draft, publisher } = await loadDraftFor(c, actor, uuidParam(c, 'id'));
    return draftResponse(c, await draftView(c, draft, publisher));
  });

  v0.patch('/drafts/:id', async (c) => {
    const actor = await requireAccount(c);
    const generation = requireIfMatch(c.req.header('if-match'));
    const patch = await readJSONBody(c.req.raw, draftConfigSchema);
    return draftResponse(c, await updateDraftConfig(c, actor, uuidParam(c, 'id'), generation, patch));
  });

  v0.delete('/drafts/:id', async (c) => {
    const actor = await requireAccount(c);
    await deleteDraft(c, actor, uuidParam(c, 'id'));
    return c.body(null, 204);
  });

  // Archiving hides a registration from the lists and changes nothing else, so it needs no If-Match and can be undone.
  v0.put('/drafts/:id/archive', async (c) => {
    const actor = await requireAccount(c);
    await setDraftArchived(c, actor, uuidParam(c, 'id'), true);
    return c.body(null, 204);
  });

  v0.delete('/drafts/:id/archive', async (c) => {
    const actor = await requireAccount(c);
    await setDraftArchived(c, actor, uuidParam(c, 'id'), false);
    return c.body(null, 204);
  });

  v0.get('/drafts/:id/uploads', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listDraftUploads(c, actor, uuidParam(c, 'id')) });
  });

  v0.post('/drafts/:id/uploads', async (c) => {
    const actor = await requireAccount(c);
    const draftId = uuidParam(c, 'id');
    const input = await readJSONBody(c.req.raw, uploadCreateSchema);
    return runIdempotent(c, actor, 'upload.create', input, async () => ({
      status: 201,
      body: await createUploadSession(c, actor, draftId, input),
    }));
  });

  // Many small files in one request: a ZIP of stored entries, each file completed at once (section 5.1).
  v0.post('/drafts/:id/upload-bundles', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await createUploadBundle(c, actor, uuidParam(c, 'id'), c.req.raw), 201);
  });

  // Files the Registry holds already, taken without their bytes being sent again (section 5.1).
  v0.post('/drafts/:id/upload-claims', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, uploadClaimSchema);
    return privateJSON(c, await claimUploads(c, actor, uuidParam(c, 'id'), input));
  });

  // Several files at once: what an author who sends the whole BMS again leaves out (section 3.1).
  v0.post('/drafts/:id/upload-removals', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, uploadRemovalSchema);
    await removeUploads(c, actor, uuidParam(c, 'id'), input.uploads);
    return c.body(null, 204);
  });

  v0.post('/drafts/:id/inventory/commit', async (c) => {
    const actor = await requireAccount(c);
    const draftId = uuidParam(c, 'id');
    const generation = requireIfMatch(c.req.header('if-match'));
    const response = await runIdempotent(c, actor, 'draft.inventory.commit', { generation }, async () => {
      const committed = await commitInventory(c, actor, draftId, generation);
      // Start the scan now rather than at the next scheduled sweep; the sweep takes over if this one stops.
      dispatchJob(c, committed.job.id);
      return { status: 202, body: committed };
    });
    return response;
  });

  v0.get('/drafts/:id/rights-declarations', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listRightsDeclarations(c, actor, uuidParam(c, 'id')) });
  });

  v0.post('/drafts/:id/rights-declarations', async (c) => {
    const actor = await requireAccount(c);
    const draftId = uuidParam(c, 'id');
    const input = await readJSONBody(c.req.raw, rightsDeclarationSchema);
    return runIdempotent(c, actor, 'draft.rights.declare', { draftId, ...input }, async () => ({
      status: 201,
      body: await declareRights(c, actor, draftId, input),
    }));
  });

  v0.post('/drafts/:id/accept-missing-sounds', async (c) => {
    const actor = await requireAccount(c);
    const generation = requireIfMatch(c.req.header('if-match'));
    return draftResponse(c, await acceptMissingSounds(c, actor, uuidParam(c, 'id'), generation));
  });

  v0.post('/drafts/:id/prepare', async (c) => {
    const actor = await requireAccount(c);
    const draftId = uuidParam(c, 'id');
    const generation = requireIfMatch(c.req.header('if-match'));
    return runIdempotent(c, actor, 'draft.prepare', { draftId, generation }, async () => {
      const job = await startPrepare(c, actor, draftId, generation);
      dispatchJob(c, job.id);
      return { status: 202, body: job };
    });
  });

  v0.get('/drafts/:id/prepared', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await loadPrepared(c, actor, uuidParam(c, 'id')));
  });

  v0.post('/drafts/:id/previews', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await createPreview(c, actor, uuidParam(c, 'id')), 201);
  });

  v0.get('/drafts/:id/scan-report', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await loadScanReport(c, actor, uuidParam(c, 'id')));
  });

  v0.get('/uploads/:id', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await loadUploadSession(c, actor, uuidParam(c, 'id')));
  });

  v0.put('/uploads/:id/parts/:number', async (c) => {
    const actor = await requireAccount(c);
    const number = c.req.param('number');
    if (!/^\d{1,5}$/.test(number)) throw new Problem(404, 'not-found', 'No such part.');
    return privateJSON(c, await putUploadPart(c, actor, uuidParam(c, 'id'), Number(number)));
  });

  v0.post('/uploads/:id/complete', async (c) => {
    const actor = await requireAccount(c);
    const sessionId = uuidParam(c, 'id');
    return runIdempotent(c, actor, 'upload.complete', { sessionId }, async () => ({
      status: 200,
      body: await completeUploadSession(c, actor, sessionId),
    }));
  });

  v0.delete('/uploads/:id', async (c) => {
    const actor = await requireAccount(c);
    await abortUploadSession(c, actor, uuidParam(c, 'id'));
    return c.body(null, 204);
  });

  v0.get('/jobs/:id', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await loadJob(c, actor, uuidParam(c, 'id')));
  });

  v0.post('/jobs/:id/cancel', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await cancelJob(c, actor, uuidParam(c, 'id')));
  });

  v0.post('/jobs/:id/retry', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await retryJob(c, actor, uuidParam(c, 'id')));
  });
}
