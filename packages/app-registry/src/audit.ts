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
