import type { Env } from '../env.ts';

/**
 * How many preparations run at once (docs/registry-spec.md section 9.3): in all, and of one Publisher, so that one
 * Publisher's batch of registrations leaves room for the others. A queued preparation holds its slot as a running one.
 */
export interface PrepareSlots {
  total: number;
  perPublisher: number;
}

export const DEFAULT_PREPARE_SLOTS: PrepareSlots = { total: 4, perPublisher: 2 };

const positiveInteger = (value: string | undefined, fallback: number) => {
  const parsed = value === undefined ? Number.NaN : Number(value.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * The slots `PREPARES_IN_TOTAL` and `PREPARES_PER_PUBLISHER` set, each a positive integer, else the defaults. A
 * Publisher never has more slots than there are in all.
 */
export function prepareSlotsOf(env: Pick<Env, 'PREPARES_IN_TOTAL' | 'PREPARES_PER_PUBLISHER'>): PrepareSlots {
  const total = positiveInteger(env.PREPARES_IN_TOTAL, DEFAULT_PREPARE_SLOTS.total);
  const perPublisher = positiveInteger(env.PREPARES_PER_PUBLISHER, DEFAULT_PREPARE_SLOTS.perPublisher);
  return { total, perPublisher: Math.min(perPublisher, total) };
}

/**
 * Preparations of the Publisher named by the SQL expression `publisher` that are queued or running. One put off until
 * later (`retry_at`) holds no slot meanwhile.
 */
export const publisherPreparations = (publisher: string) =>
  `(select count(*) from jobs j join drafts d on d.id = j.draft_id
    where d.publisher_id = ${publisher} and j.kind = 'prepare' and j.state in ('queued', 'running')
      and j.retry_at is null)`;

/** Preparations that are queued or running, of every Publisher, besides those put off until later. */
export const allPreparations = `(select count(*) from jobs
  where kind = 'prepare' and state in ('queued', 'running') and retry_at is null)`;

/**
 * A SQL condition that holds while the Publisher named by the SQL expression `publisher` has a free slot: checked in
 * the statement that queues a preparation, so two starts cannot both take the last one. The limits are integers
 * `prepareSlotsOf` checked, written into the statement.
 */
export function freePrepareSlot(publisher: string, slots: PrepareSlots): string {
  return `${publisherPreparations(publisher)} < ${slots.perPublisher} and ${allPreparations} < ${slots.total}`;
}
