import type { RulesetId } from './definitions.ts';

/**
 * The rules Be-Music plays by, for each source it takes them from: the release of the source they follow, or `0` where
 * the source has no release to name. A replay records them all (`play.rules.versions`), because an option of one source
 * runs that source's rules under any ruleset: a play judged by the rules of another release is not read as if it were
 * this one's.
 */
export const RULES_VERSIONS = {
  lr2: 'beta3 100201',
  beatoraja: '0.9.0',
  dx: '0',
  plugout: '0',
} as const satisfies Record<RulesetId, string>;

export type RulesVersions = typeof RULES_VERSIONS;
