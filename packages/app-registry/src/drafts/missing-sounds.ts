import { auditRecord } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { runChange } from '../db/change.ts';
import type { DraftState } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { onlyMissesSounds } from '../scan/analyze.ts';
import { draftView, generationMismatch, loadDraftFor, type DraftView, type StoredDraftConfig } from './drafts.ts';
import { loadScanReport } from './jobs.ts';

/** The states in which the files are scanned and no job holds the draft. */
const ACCEPTING_STATES: ReadonlySet<DraftState> = new Set(['NEEDS_FIX', 'SCANNED', 'READY', 'FAILED', 'CANCELLED']);

/**
 * Has the release deliver the charts that miss sounds too, silent where a sound is missing
 * (docs/registry-spec.md section 5.2). The author accepts what the latest scan found: a new scan drops the acceptance,
 * and any other error still needs its files fixed.
 *
 * A draft the scan stopped goes on to SCANNED at its generation, as if the scan had passed it, so a registration sent
 * before goes on too. What was prepared without the charts is stale, so a draft past its scan gets a new generation.
 */
export async function acceptMissingSounds(
  c: AppContext,
  actor: Actor,
  draftId: string,
  generation: number,
): Promise<DraftView> {
  const { draft, publisher } = await loadDraftFor(c, actor, draftId);
  if (draft.generation !== generation) throw generationMismatch();
  const saved = JSON.parse(draft.configJSON) as StoredDraftConfig;
  if (!ACCEPTING_STATES.has(draft.state)) {
    throw new Problem(409, 'invalid-state', `Missing sounds cannot be accepted while the draft is ${draft.state}.`);
  }
  if (saved.missingSoundsAccepted === true) return draftView(c, draft, publisher);
  const { report } = await loadScanReport(c, actor, draftId);
  if (!onlyMissesSounds(report)) {
    throw new Problem(
      409,
      'invalid-state',
      'The files have no missing sounds to accept, or other errors to fix first.',
    );
  }
  const keepsGeneration = draft.state === 'NEEDS_FIX' || draft.state === 'SCANNED';
  const config: StoredDraftConfig = { ...saved, missingSoundsAccepted: true };
  if (!keepsGeneration) delete config.publication;
  const next = {
    ...draft,
    state: 'SCANNED' as const,
    generation: keepsGeneration ? draft.generation : draft.generation + 1,
    configJSON: JSON.stringify(config),
    updatedAt: c.get('deps').now(),
  };
  const moved = await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `update drafts set state = 'SCANNED', generation = ?2, config_json = ?3, updated_at = ?4
       where id = ?1 and generation = ?5 and state = ?6 and config_json = ?7`,
    ).bind(draftId, next.generation, next.configJSON, next.updatedAt, generation, draft.state, draft.configJSON),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'draft.missing-sounds.accept',
        targetId: draftId,
        detail: { generation: next.generation },
      }),
    ],
  });
  if (!moved) throw generationMismatch();
  return draftView(c, next, publisher);
}
