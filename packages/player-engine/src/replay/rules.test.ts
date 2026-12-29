import { describe, expect, test } from 'vite-plus/test';
import { RULESET_IDS } from '../ruleset/definitions.ts';
import { RULES_VERSIONS } from '../ruleset/rules-versions.ts';
import { createReplayRules, LONG_NOTE_SEMANTICS, parseReplayRules } from './rules.ts';

describe('the rules a replay names', () => {
  test.each(RULESET_IDS)('are the rules of this build for a play under %s, and are read back', (ruleset) => {
    const rules = createReplayRules(ruleset);
    expect(rules).toEqual({ ruleset, versions: RULES_VERSIONS, longNotes: LONG_NOTE_SEMANTICS });
    // A play can run another source's gauge or lane option, so the versions of every source are there.
    expect(Object.keys(rules.versions).sort()).toEqual([...RULESET_IDS].sort());
    expect(parseReplayRules(JSON.parse(JSON.stringify(rules)))).toEqual(rules);
  });

  const rules = createReplayRules('lr2');
  test.each<[string, unknown, string]>([
    ['no rules', undefined, 'play.rules: '],
    ['a ruleset it does not know', { ...rules, ruleset: 'popn' }, "play.rules.ruleset: expected 'lr2'"],
    ['no ruleset', { ...rules, ruleset: undefined }, "play.rules.ruleset: expected 'lr2'"],
    ['no versions', { ...rules, versions: undefined }, 'play.rules.versions: '],
    ['another revision of the long notes', { ...rules, longNotes: 1 }, 'play.rules.longNotes: unsupported revision 1'],
    ['no revision of the long notes', { ...rules, longNotes: undefined }, 'play.rules.longNotes: unsupported revision'],
    [
      'the version of a source it does not know',
      { ...rules, versions: { ...rules.versions, popn: '1' } },
      'play.rules.versions.popn: unknown field',
    ],
    ['a field it does not know', { ...rules, region: 'JP' }, 'play.rules.region: unknown field'],
  ])('are refused with %s', (_name, raw, message) => {
    expect(() => parseReplayRules(raw)).toThrow(message);
  });

  test.each(RULESET_IDS)('are refused when the rules of %s are not of this build', (source) => {
    for (const version of ['other', undefined]) {
      const other = { ...rules, versions: { ...rules.versions, [source]: version }, futureField: 1 };
      // The version is what is wrong, not the field that came with it.
      expect(() => parseReplayRules(other)).toThrow(`play.rules.versions.${source}: unsupported rules`);
    }
  });
});
