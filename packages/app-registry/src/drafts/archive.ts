import { auditRecord } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { runChange } from '../db/change.ts';
import { loadDraftFor } from './drafts.ts';

/**
 * Archives a registration or restores it (docs/registry-spec.md section 3.1). Archiving only takes it out of the
 * author's lists and totals: its state, files, jobs and Release stay as they are, so restoring brings back exactly what
 * was there, and a published Release is served all the while. Anyone who may author for the Publisher can do either, in
 * any state, and asking again changes nothing. The generation and `updated_at` stay too: no job goes stale, and the
 * grace period of the uploaded files (section 9.3) neither stops nor starts over.
 */
export async function setDraftArchived(c: AppContext, actor: Actor, draftId: string, archived: boolean): Promise<void> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  const db = c.env.DB;
  await runChange(db, {
    change: archived
      ? db
          .prepare('update drafts set archived_at = ?2 where id = ?1 and archived_at is null')
          .bind(draftId, c.get('deps').now())
      : db.prepare('update drafts set archived_at = null where id = ?1 and archived_at is not null').bind(draftId),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: archived ? 'draft.archive' : 'draft.restore',
        targetId: draftId,
      }),
    ],
  });
}
