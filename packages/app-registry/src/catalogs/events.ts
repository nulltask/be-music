import { newId, type RegistryData } from '../context.ts';
import { ChangeRecord } from '../db/change.ts';
import { outbox } from '../db/schema.ts';

/**
 * The changes that alter what catalogs list or say, and which catalogs each has the outbox build again
 * (docs/registry-spec.md section 8): every one a Release is in, only the native ones among them, a Package's, or those
 * that name a Publisher or a Track, or those a Track's transfer moves it between. The writers and `processOutbox` both read this table, so no event is written that nothing handles.
 */
export const OUTBOX_EVENTS = {
  'release.published': 'release',
  'release.yanked': 'release',
  'release.held': 'release',
  'release.restored': 'release',
  'release.grants-changed': 'release',
  'release.visibility-changed': 'release',
  'release.permissions-changed': 'release',
  'release.catalog-metadata-refreshed': 'native-release',
  'package.published': 'package',
  'package.yanked': 'package',
  'package.visibility-changed': 'package',
  'package.transferred': 'package',
  'publisher.renamed': 'publisher',
  'track.renamed': 'track',
  'track.transferred': 'track-transfer',
} as const satisfies Record<
  string,
  'release' | 'native-release' | 'package' | 'publisher' | 'track' | 'track-transfer'
>;

export type OutboxEvent = keyof typeof OUTBOX_EVENTS;

export const isOutboxEvent = (type: string): type is OutboxEvent => Object.hasOwn(OUTBOX_EVENTS, type);

/** The field of an event's payload that names what changed, for the catalogs it has built again. */
interface OutboxSubjects {
  release: { readonly releaseId: string };
  'native-release': { readonly releaseId: string };
  package: { readonly packageId: string };
  publisher: { readonly publisherId: string };
  track: { readonly trackId: string };
  'track-transfer': {
    readonly trackId: string;
    readonly fromPublisherId: string;
    readonly toPublisherId: string;
  };
}

/** What an event says: at least the Release, the Package, the Publisher or the Track that changed. */
export type OutboxPayload<Event extends OutboxEvent> = Readonly<Record<string, unknown>> &
  OutboxSubjects[(typeof OUTBOX_EVENTS)[Event]];

/**
 * The statement that writes an outbox event if `when` holds: a condition over its own `params`, numbered from `?1`. It
 * belongs in the batch of the change it reports, so the two are stored together or not at all. The event of a change
 * that the batch makes with `runChange` is an {@link outboxRecord}, which needs no condition of its own.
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

/** The outbox event of a guarded change. */
export function outboxRecord<Event extends OutboxEvent>(
  c: RegistryData,
  type: Event,
  payload: OutboxPayload<Event>,
): ChangeRecord {
  const now = c.get('deps').now();
  return ChangeRecord.insert(c.env.DB, outbox, {
    id: newId(c),
    eventType: type,
    payloadJSON: JSON.stringify(payload),
    nextAttemptAt: now,
    createdAt: now,
  });
}
