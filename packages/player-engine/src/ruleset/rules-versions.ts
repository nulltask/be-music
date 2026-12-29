import type { RulesetId } from './definitions.ts';

/** The version of the rules of each source ({@link RULES_VERSIONS}). */
export interface RulesVersions extends Readonly<Record<RulesetId, string>> {
  readonly lr2: 'beta3 100201';
  readonly beatoraja: '0.9.0';
  readonly dx: '0';
  readonly plugout: '0';
}

/**
 * The rules Be-Music plays by, for each source it takes them from: the release of the source they follow, or `0` where
 * the source has no release to name. A replay records them all (`play.rules.versions`), because an option of one source
 * runs that source's rules under any ruleset: a play judged by the rules of another release is not read as if it were
 * this one's.
 */
export const RULES_VERSIONS: RulesVersions = {
  lr2: 'beta3 100201',
  beatoraja: '0.9.0',
  dx: '0',
  plugout: '0',
};
