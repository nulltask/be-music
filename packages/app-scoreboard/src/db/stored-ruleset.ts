import { LEGACY_DX_RULESET_ID, renameLegacyRuleset } from '@be-music/player-engine/ruleset';
import { customType } from 'drizzle-orm/sqlite-core';

/**
 * A ruleset id, a gauge pick or a ruleset revision as the database holds it: `dx`, `dx:HARD` and `dx/0` are stored under
 * {@link LEGACY_DX_RULESET_ID}. The rows were written under it, and migrations run while the Worker before a deploy
 * still reads them, so the id is translated on the way in and out instead (ADR 0067).
 *
 * The columns of `schema.ts` call it themselves. A hand-written query has to, for each value it binds, and reads what it
 * selects back with `renameLegacyRuleset`.
 */
export function storedRuleset(value: string): string {
  return value.replace(/^dx(?=$|[:/])/, LEGACY_DX_RULESET_ID);
}

/** A text column that names a ruleset, alone or at the start of a gauge pick or a revision. */
export const rulesetText = <T extends string = string>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => 'text',
    toDriver: storedRuleset,
    fromDriver: (value) => renameLegacyRuleset(value) as T,
  })(name);

/** A stored lane arrangement as it is shown: a play from before ADR 0067 names DX Mode by its earlier id. */
export function storedLaneOption(value: string): string {
  return value.replaceAll(`${LEGACY_DX_RULESET_ID}:`, 'DX:');
}

/** The `lane_option` column, read with {@link storedLaneOption}. */
export const laneOptionText = customType<{ data: string; driverData: string }>({
  dataType: () => 'text',
  fromDriver: storedLaneOption,
});
