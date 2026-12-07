import type { AppContext } from './context.ts';
import { newId } from './context.ts';
import { auditEvents } from './db/schema.ts';

export interface AuditInput {
  actorSub: string;
  action: string;
  targetId: string;
  publisherId?: string;
  detail?: Record<string, unknown>;
}

/** The insert of one audit event, to run in the same batch as the update it records. */
export function auditStatement(c: AppContext, input: AuditInput) {
  return c
    .get('db')
    .insert(auditEvents)
    .values({
      id: newId(c),
      actorSub: input.actorSub,
      publisherId: input.publisherId ?? null,
      action: input.action,
      targetId: input.targetId,
      requestId: c.get('requestId'),
      createdAt: c.get('deps').now(),
      detailJSON: JSON.stringify(input.detail ?? {}),
    });
}

/**
 * An audit event that is written only if the statement before it in the same `D1Database.batch` changed a row
 * (`changes()`), for a guarded update that may match nothing: a refused change leaves no record of having happened.
 */
export function auditIfChangedStatement(c: AppContext, input: AuditInput): D1PreparedStatement {
  return c.env.DB.prepare(
    'insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json) select ?, ?, ?, ?, ?, ?, ?, ? where changes() > 0',
  ).bind(
    newId(c),
    input.actorSub,
    input.publisherId ?? null,
    input.action,
    input.targetId,
    c.get('requestId'),
    c.get('deps').now(),
    JSON.stringify(input.detail ?? {}),
  );
}
