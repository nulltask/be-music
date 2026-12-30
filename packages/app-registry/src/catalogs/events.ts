import { newId, type RegistryData } from '../context.ts';

/**
 * The publication and permission changes that alter what catalogs list, and which catalogs each has the outbox build
 * again (docs/registry-spec.md section 8): every one a Release is in, only the native ones among them, or a Package's.
 * The writers and `processOutbox` both read this table, so no event is written that nothing handles.
 */
export const OUTBOX_EVENTS = {
  'release.published': 'release',
  'release.yanked': 'release',
  'release.held': 'release',
  'release.restored': 'release',
  'release.grants-changed': 'release',
  'release.visibility-changed': 'release',
  'release.catalog-metadata-refreshed': 'native-release',
  'package.published': 'package',
  'package.yanked': 'package',
  'package.visibility-changed': 'package',
} as const satisfies Record<string, 'release' | 'native-release' | 'package'>;

export type OutboxEvent = keyof typeof OUTBOX_EVENTS;

export const isOutboxEvent = (type: string): type is OutboxEvent => Object.hasOwn(OUTBOX_EVENTS, type);

/** What an event says: at least the Release or the Package that changed. */
export type OutboxPayload<Event extends OutboxEvent> = Readonly<Record<string, unknown>> &
  ((typeof OUTBOX_EVENTS)[Event] extends 'package' ? { readonly packageId: string } : { readonly releaseId: string });

/** When the statement before in the batch changed a row. */
export const IF_CHANGED = { sql: 'changes() > 0', params: [] } as const;

/**
 * The statement that writes an outbox event if `when` holds: a condition over its own `params`, numbered from `?1`. It
 * belongs in the batch of the change it reports, so the two are stored together or not at all.
 */
export function outboxStatement<Event extends OutboxEvent>(
  c: RegistryData,
  type: Event,
  payload: OutboxPayload<Event>,
  when: { readonly sql: string; readonly params: readonly (string | number)[] },
): D1PreparedStatement {
  const [id, event, json, at] = [1, 2, 3, 4].map((offset) => `?${when.params.length + offset}`);
  return c.env.DB.prepare(
    `insert into outbox (id, event_type, payload_json, status, attempts, next_attempt_at, created_at)
     select ${id}, ${event}, ${json}, 'pending', 0, ${at}, ${at} where ${when.sql}`,
  ).bind(...when.params, newId(c), type, JSON.stringify(payload), c.get('deps').now());
}
