import type { AppContext } from '../context.ts';
import type { Row } from '../db/rows.ts';
import type { ReleaseVisibility } from '../db/schema.ts';

/** The publication settings of an update's current Release, which its registration starts from. */
export interface PreviousSettings {
  visibility: ReleaseVisibility;
  /** Whether every public Package may list the Release. */
  publicPackageAllowed: boolean;
}

/**
 * The settings of the latest published Release of an update's track as they are now, or of the latest one taken down
 * when none is published. They are read for the form rather than stored in the draft: a draft that holds a visibility
 * counts as a registration its author sent (`../prepare/auto.ts`, `./expiry.ts`).
 */
export async function previousSettingsOf(
  c: AppContext,
  draft: { distributionId: string | null },
): Promise<PreviousSettings | undefined> {
  const row = await c.env.DB.prepare(
    `select r.visibility, exists (select 1 from release_package_grants g
       where g.release_id = r.id and g.scope = 'public_packages' and g.revoked_at is null) as allowed
     from releases r where r.distribution_id = ?
     order by r.state = 'published' desc, r.revision desc limit 1`,
  )
    .bind(draft.distributionId)
    .first<Row<'releases', 'visibility'> & { allowed: number }>();
  return row === null ? undefined : { visibility: row.visibility, publicPackageAllowed: row.allowed === 1 };
}
