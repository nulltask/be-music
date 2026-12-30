import { GROOVE_GAUGE_JUDGE_TO_RULESET_INDEX } from '../core/judge-player-score.ts';
import { resolveGaugeEndOnFailure, RulesetGauge } from '../ruleset/index.ts';
import { keepReplayNotes } from './arranged-notes.ts';
import type { BeMusicReplay, ReplayRulesetResult } from './format.ts';
import type { ReplayGaugeHistory } from './gauge-histories.ts';
import type { ReplayJudgmentObserver } from './judgment-event.ts';
import { isTwoPlayerReplay, resolveReplayGaugePick } from './modifiers.ts';
import type { ReplayJudgeNotes } from './replay-judge-notes.ts';
import { judgeReplay, type ReplayJudgeOptions } from './replay-judge.ts';
import { resolveRulesetConfig, type ResolveRulesetOptions, type RulesetId } from './rulesets.ts';

export type { RulesetId, BeatorajaJudgeAlgorithm, ResolveRulesetOptions } from './rulesets.ts';
export {
  resolveRulesetConfig,
  resolveLR2DefaultTotal,
  resolveBeatorajaDefaultTotal,
  resolveDXGaugeUnit,
  resolveLR2HardDamageMultiplier,
  resolveBeatorajaHardRecoverMultiplier,
} from './rulesets.ts';

export interface SimulateReplayOptions extends ResolveRulesetOptions {
  ruleset: RulesetId;
  /** Side of a recorded two-player play; defaults to player 1. Player 2 uses its recorded gauge. */
  player?: 1 | 2;
  /** Overrides the log's `play.endOnFailure`: whether judging stops the moment a survival gauge empties. */
  endOnFailure?: boolean;
  /**
   * Hears every judgment as it is scored, in that order (`judgment-timeline.ts` builds a
   * replay's judgment timeline from them). Observing changes nothing.
   */
  onJudgment?: ReplayJudgmentObserver;
  /**
   * Hears the chart µs of the judgment that empties a survival gauge and so ends the judging, once (`rejudgeReplay`
   * stops the other rulesets there). Observing changes nothing.
   */
  onFailure?: (atUs: number) => void;
}

/** The rulesets `simulateReplay` scores under, in display order. */
export const REPLAY_SIMULATOR_RULESETS: readonly ['lr2', 'beatoraja', 'dx', 'plugout'] = [
  'lr2',
  'beatoraja',
  'dx',
  'plugout',
];

/**
 * Re-derives one ruleset's judgments / EX-SCORE / combo / gauge from a replay's canonical data (resolved chart +
 * raw input stream + play settings). Pure function — never mutates the replay.
 *
 * The LR2 simulation follows lr2oraja / OpenLR2 semantics, the beatoraja simulation the current beatoraja master,
 * and the That-Which-Must-Not-Be-Named simulation the community-measured behavior of recent arcade versions (with documented stand-ins
 * where no measurement exists — see `rulesets.ts`).
 */
export function simulateReplay(replay: BeMusicReplay, options: SimulateReplayOptions): ReplayRulesetResult {
  return simulateReplayWithRuleset(replay, options.ruleset, options);
}

function simulateReplayWithRuleset(
  replay: BeMusicReplay,
  ruleset: RulesetId,
  options: Omit<SimulateReplayOptions, 'ruleset'> & Pick<ReplayJudgeOptions, 'onNotes'>,
): ReplayRulesetResult {
  const player = resolveReplayPlayer(replay, options.player);
  replay = replayForPlayer(replay, player);
  const config = resolveRulesetConfig(replay, ruleset, options);
  const endOnFailure =
    options.endOnFailure ??
    resolveGaugeEndOnFailure(
      replay.play.gaugeAutoShift,
      replay.play.endOnFailure === true,
      replay.play.course === undefined ? config.gaugeSource : undefined,
    );
  const { onJudgment, onFailure, onNotes } = options;
  return judgeReplay(replay, config, { endOnFailure, onJudgment, onFailure, onNotes, player });
}

/** The notes of `player` as the play left them: `replay` is judged as it was played. */
export function judgePlayedNotes(replay: BeMusicReplay, player: 1 | 2 | undefined): ReplayJudgeNotes {
  let played: ReplayJudgeNotes | undefined;
  simulateReplayWithRuleset(replay, replay.play.rules.ruleset, {
    ...(player !== undefined ? { player } : {}),
    onNotes: (notes) => {
      played = notes;
    },
  });
  return played!;
}

/** The player of a two-player play to judge, 1P unless asked otherwise; `undefined` for any other play. */
function resolveReplayPlayer({ play }: BeMusicReplay, player?: 1 | 2): 1 | 2 | undefined {
  if (isTwoPlayerReplay(play)) return player ?? 1;
  if (player === 2) throw new RangeError('Player 2 requires a recorded two-player play.');
  return undefined;
}

/** `replay` with the notes and inputs of `player` alone. */
export function replayForPlayer(replay: BeMusicReplay, player: 1 | 2 | undefined): BeMusicReplay {
  if (player === undefined) return replay;
  const own = (channel: string): boolean => channel.startsWith(String(player));
  return {
    ...replay,
    chart: keepReplayNotes(replay.chart, (note) => own(note.channel)),
    play: { ...replay.play, gauge: { p1: resolveReplayGaugePick(replay.play, player) } },
    inputs: replay.inputs
      .map((input) => ({ ...input, channels: input.channels.filter(own) }))
      .filter((input) => input.channels.length > 0),
  };
}

/** Internal gauge-history path. With failure stopping disabled, the chosen gauge never changes a judgment. */
export function simulateReplayGaugeSamples(
  replay: BeMusicReplay,
  ruleset: RulesetId,
  gauges: readonly string[],
  untilUs: number,
): ReplayGaugeHistory[] {
  const player = resolveReplayPlayer(replay);
  const played = replayForPlayer(replay, player);
  const configs = gauges.map((gauge) => resolveRulesetConfig(played, ruleset, { gauge, gaugeAutoShift: 'NONE' }));
  const tracks = configs.map(({ gauge, gaugeFallback, gaugeBank }): GaugeTrack => ({
    state: new RulesetGauge(gauge, gaugeFallback, gaugeBank),
    samples: [],
  }));
  const first = configs[0];
  if (first !== undefined) {
    const each =
      <A extends unknown[]>(apply: (state: RulesetGauge, ...args: A) => void) =>
      (...args: A): void => {
        for (const { state } of tracks) apply(state, ...args);
      };
    judgeReplay(played, first, {
      endOnFailure: false,
      player,
      gauges: {
        applyGaugeJudge: each((state, judge) => state.applyJudge(GROOVE_GAUGE_JUDGE_TO_RULESET_INDEX[judge])),
        applyGaugeDelta: each((state, delta) => state.applyRawDelta(delta)),
        applyGaugeTick: each((state, judge, rate) => state.applyJudge(judge, rate)),
        drainGaugeToZero: each((state) => state.drainToZero()),
        onJudgment: (atUs) => {
          if (atUs > untilUs) return;
          for (const { state, samples } of tracks) samples.push({ atUs, gauge: gaugePercent(state) });
        },
      },
    });
  }
  return gauges.map((gauge, index) => {
    // The initial marker has always used the full chart, even when the samples are for player 1.
    const spec =
      played === replay
        ? configs[index]!.gauge
        : resolveRulesetConfig(replay, ruleset, { gauge, gaugeAutoShift: 'NONE' }).gauge;
    const { state, samples } = tracks[index]!;
    const initial = spec.max > 0 ? (spec.initial / spec.max) * 100 : 0;
    const final = untilUs === Number.POSITIVE_INFINITY ? gaugePercent(state) : (samples.at(-1)?.gauge ?? initial);
    return { gauge, initial, samples, final };
  });
}

interface GaugeTrack {
  state: RulesetGauge;
  samples: { atUs: number; gauge: number }[];
}

/** Runs {@link simulateReplay} for each requested ruleset (default: LR2, beatoraja, DX Mode). */
export function simulateReplayRulesets(
  replay: BeMusicReplay,
  rulesets: readonly RulesetId[] = REPLAY_SIMULATOR_RULESETS,
  options: ResolveRulesetOptions = {},
): Record<string, ReplayRulesetResult> {
  const results: Record<string, ReplayRulesetResult> = {};
  for (const ruleset of rulesets) {
    results[ruleset] = simulateReplayWithRuleset(replay, ruleset, options);
  }
  return results;
}

function gaugePercent(gauge: RulesetGauge): number {
  const max = gauge.spec.max;
  return max === 100 ? gauge.value : max > 0 ? (gauge.value / max) * 100 : 0;
}
