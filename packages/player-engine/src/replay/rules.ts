import { isRulesetId, RULESET_IDS, type RulesetId } from '../ruleset/definitions.ts';
import { RULES_VERSIONS, type RulesVersions } from '../ruleset/rules-versions.ts';
import { expectRecord, onlyKnownFields, ReplayParseError, type FieldNames, type RawFields } from './parse.ts';

/**
 * The revision of the long-note semantics a replay is recorded with (`play.rules.longNotes`): a note is judged by the
 * mode its chart (or the Long Note Override) gives it under every ruleset (ADR 0063). `0` while the format is unstable,
 * as `BE_MUSIC_REPLAY_VERSION`.
 */
export const LONG_NOTE_SEMANTICS = 0;

/** The rules a play ran on. A replay of any other rules than this build's is not read. */
export interface ReplayRules {
  /** The ruleset the live engine judged by (`PlayerOptions.judgeRuleset`). */
  ruleset: RulesetId;
  /** The rules of every source: a play can run another source's gauge or lane option than its ruleset's own. */
  versions: RulesVersions;
  /** How the long notes were judged ({@link LONG_NOTE_SEMANTICS}). */
  longNotes: typeof LONG_NOTE_SEMANTICS;
}

/** The rules a play under `ruleset` runs on in this build. */
export function createReplayRules(ruleset: RulesetId): ReplayRules {
  return { ruleset, versions: { ...RULES_VERSIONS }, longNotes: LONG_NOTE_SEMANTICS };
}

const RULES_FIELDS: FieldNames<ReplayRules> = { ruleset: true, versions: true, longNotes: true };

export function parseReplayRules(raw: unknown): ReplayRules {
  const record = expectRecord(raw, 'play.rules');
  const rules = record as RawFields<ReplayRules>;
  // Each version before the field names: a play of other rules is refused by their version, not by what came with them.
  if (rules.longNotes !== LONG_NOTE_SEMANTICS)
    throw new ReplayParseError(`play.rules.longNotes: unsupported revision ${JSON.stringify(rules.longNotes)}`);
  const versions = expectRecord(rules.versions, 'play.rules.versions');
  for (const id of RULESET_IDS) {
    if (versions[id] !== RULES_VERSIONS[id])
      throw new ReplayParseError(`play.rules.versions.${id}: unsupported rules ${JSON.stringify(versions[id])}`);
  }
  onlyKnownFields<RulesVersions>(versions, 'play.rules.versions', RULES_VERSIONS);
  onlyKnownFields<ReplayRules>(record, 'play.rules', RULES_FIELDS);
  if (!isRulesetId(rules.ruleset))
    throw new ReplayParseError(`play.rules.ruleset: expected ${RULESET_IDS.map((id) => `'${id}'`).join(' | ')}`);
  return createReplayRules(rules.ruleset);
}
