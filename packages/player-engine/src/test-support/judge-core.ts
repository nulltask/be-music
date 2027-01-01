import { resolveChart } from '@be-music/chart-model';
import { resolveIdBase, type BeMusicJSON } from '@be-music/chart-source';
import { preparePlaybackChart } from '../core/bootstrap.ts';
import { createJudgeCoreState, type JudgeCoreConfig, type JudgeCoreState } from '../core/judge-core.ts';
import { createInitialPlayerSummary } from '../core/judge-player-score.ts';
import { createScoreTracker } from '../core/scoring.ts';
import { resolveRuleset, rulesetChartFactsFromChart, type RulesetId } from '../ruleset/index.ts';

/**
 * The judge core of a play of `source` under a ruleset, on chart time and with no option on. `parts` replaces what a test
 * is about.
 */
export function createTestJudgeCore(
  source: BeMusicJSON,
  rulesetId: RulesetId = 'lr2',
  parts: Partial<JudgeCoreConfig> = {},
): JudgeCoreState {
  const resolved = resolveChart(source);
  const prepared = preparePlaybackChart(resolved);
  const ruleset = resolveRuleset(rulesetChartFactsFromChart(source, prepared), rulesetId);
  return createJudgeCoreState(
    {
      ruleset,
      scorableNotes: prepared.scorableNotes,
      landmineNotes: prepared.landmineNotes,
      invisibleNotes: prepared.invisibleNotes,
      dummyNotes: prepared.dummyNotes,
      freeZoneNotes: prepared.freeZoneNotes,
      laneSoundNotes: prepared.laneSoundNotes,
      scratchChannels: new Set(
        prepared.laneBindings.filter((binding) => binding.isScratch).map((binding) => binding.channel),
      ),
      autoScratch: false,
      autoScratchChannels: undefined,
      anyKey: false,
      judgeMsPerChartSecond: 1000,
      omitTraceEffects: false,
      wavResources: source.resources.wav,
      landmineSampleKeys: undefined,
      idBase: resolveIdBase(source),
      sourceFormat: source.sourceFormat,
      mineDamageBase: 36,
      reversalSeconds: resolved.reversal?.seconds,
      reversalAnchor: undefined,
      endOnFailure: false,
      practiceFromSeconds: undefined,
      startSeconds: 0,
      conditional: undefined,
      ...parts,
    },
    {
      ...createInitialPlayerSummary(ruleset, ruleset.noteCount),
      scoreTracker: createScoreTracker({ moneyScore: ruleset.moneyScore }),
    },
  );
}
