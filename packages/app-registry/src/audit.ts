import type { AppContext } from './context.ts';
import { newId } from './context.ts';
import { ChangeRecord } from './db/change.ts';
import { auditEvents } from './db/schema.ts';

export interface AuditInput {
  actorSub: string;
  action: string;
  targetId: string;
  publisherId?: string | null;
  detail?: object;
}

/** The insert of an audit event for what always happens. The event of a change that may be refused is an {@link auditRecord}. */
export function auditStatement(c: AppContext, input: AuditInput) {
  return c.get('db').insert(auditEvents).values(auditRow(c, input));
}

/** The audit event of a guarded change that may match nothing: a refused change leaves no record of having happened. */
export function auditRecord(c: AppContext, input: AuditInput): ChangeRecord {
  return ChangeRecord.insert(c.env.DB, auditEvents, auditRow(c, input));
}

const auditRow = (c: AppContext, input: AuditInput): typeof auditEvents.$inferInsert => ({
  id: newId(c),
  actorSub: input.actorSub,
  publisherId: input.publisherId ?? null,
  action: input.action,
  targetId: input.targetId,
  requestId: c.get('requestId'),
  createdAt: c.get('deps').now(),
  detailJSON: JSON.stringify(input.detail ?? {}),
});
