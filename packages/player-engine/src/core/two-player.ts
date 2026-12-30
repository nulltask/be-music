import type { SessionPlaybackChart } from './chart-in-play.ts';
import { shareConditionalClock, type ConditionalPlay } from './conditional-play.ts';
import type { JudgeCoreScore } from './judge-core-types.ts';
import type { PlayerSummary } from './engine-types.ts';
import type { PlaySession } from './play-session.ts';
import type { JudgeStrategy, PlayJudge, PlayJudgeSeek } from './play-strategy.ts';
import type { RulesetConfig } from '../ruleset/definitions.ts';
import type { PlayerHCNLaneState } from './ui-signal-bus.ts';

/**
 * Two players on one chart: LR2 BATTLE (`battle` 1) and That-Which-Must-Not-Be-Named two-player play. Each side of
 * the duplicated chart is its own player, with its own judgments, combo, score and gauge; the chart, its clock and its
 * audio are shared. Each side is judged by the play's own strategy on a view of the session that sees only that side.
 * Each player takes the branches of the chart's `#CONDITIONAL` blocks by their own values. What the players share follows
 * the 1P player's branches: the clock (tempo, STOPs, measure lengths, reversal), the scroll and the background audio.
 */

/** The second player of a two-player play: its ruleset (its gauge and its notes' TOTAL), score and summary. */
export interface SecondPlayer {
  readonly ruleset: RulesetConfig;
  readonly score: JudgeCoreScore;
  readonly summary: PlayerSummary;
  readonly endOnFailure: boolean;
  readonly resetScore: () => void;
  /** The gauge the 2P player runs on: a chart's GAMELEVEL / EXTRA (#845), else its own pick, else 1P's. */
  readonly gauge?: string;
  /** The chart's `#CONDITIONAL` blocks as the 2P player plays them. */
  readonly conditional?: ConditionalPlay;
}

/** Whether two players play `chart`, one on each side. */
export function isTwoPlayerChart(chart: Pick<SessionPlaybackChart, 'battleMode'>): boolean {
  return chart.battleMode === 'TWO-PLAYER' || chart.battleMode === 'COUPLE';
}

/** A side owns its lane channels (`1x` / `2x`), including its mines and invisible objects. */
export function isSideChannel(channel: string, side: 1 | 2): boolean {
  return channel.startsWith(String(side));
}

/**
 * The view of the prepared chart a side's judge reads: that side's notes, lanes and key bindings. The note objects are
 * the shared ones, so the judged marks reach the renderer.
 */
export function selectPlaybackChartSide(chart: SessionPlaybackChart, side: 1 | 2): SessionPlaybackChart {
  const own = (channel: string): boolean => isSideChannel(channel, side);
  const inputTokenToChannels = new Map<string, string[]>();
  for (const [token, channels] of chart.inputTokenToChannels) {
    const owned = channels.filter(own);
    if (owned.length > 0) inputTokenToChannels.set(token, owned);
  }
  return {
    ...chart,
    notes: chart.notes.filter((note) => own(note.channel)),
    scorableNotes: chart.scorableNotes.filter((note) => own(note.channel)),
    landmineNotes: chart.landmineNotes.filter((note) => own(note.channel)),
    invisibleNotes: chart.invisibleNotes.filter((note) => own(note.channel)),
    ...(chart.dummyNotes !== undefined ? { dummyNotes: chart.dummyNotes.filter((note) => own(note.channel)) } : {}),
    freeZoneNotes: chart.freeZoneNotes.filter((note) => own(note.channel)),
    laneSoundNotes: chart.laneSoundNotes.filter((note) => own(note.channel)),
    laneBindings: chart.laneBindings.filter((binding) => own(binding.channel)),
    inputTokenToChannels,
  };
}

/** The session a side's judge sees: the shared session (its clock and buses read live) with the side's own parts. */
function sideSession(
  session: PlaySession,
  side: 1 | 2,
  parts: Pick<PlaySession, 'ruleset' | 'score' | 'summary' | 'endOnFailure' | 'conditional'>,
): PlaySession {
  const view = Object.create(session) as PlaySession;
  const own = (channel: string): boolean => isSideChannel(channel, side);
  const replayInputs = session.options.replayInputs
    ?.map((event) => ({ ...event, channels: event.channels.filter(own) }))
    .filter((event) => event.channels.length > 0);
  Object.defineProperties(view, {
    playbackChart: { value: selectPlaybackChartSide(session.playbackChart, side) },
    ruleset: { value: parts.ruleset },
    score: { value: parts.score },
    summary: { value: parts.summary },
    endOnFailure: { value: parts.endOnFailure },
    conditional: { value: parts.conditional },
    options: { value: replayInputs === undefined ? session.options : { ...session.options, replayInputs } },
    readHCNLanes: { value: undefined, writable: true },
  });
  return view;
}

/**
 * One judge for both players: each side's judge from `strategy`, ticked, sought and finished together. The play ends
 * when both sides are settled, or when judging closed for both (LR2 stops once both players have failed).
 *
 * The 1P player's branches of the chart's `#CONDITIONAL` blocks move the clock for both. The 2P judge goes first and
 * brings the 1P one to each block it reaches, so both cross a block at its time and on the clock its branch sets.
 */
export function createTwoPlayerJudge(strategy: JudgeStrategy, session: PlaySession, second: SecondPlayer): PlayJudge {
  const judges: PlayJudge[] = [];
  const advanceFirst = (seconds: number): void => judges[0]?.advanceTo?.(seconds);
  let lead = advanceFirst;
  const views = [sideSession(session, 1, session), sideSession(session, 2, second)] as const;
  if (session.conditional !== undefined && second.conditional !== undefined) {
    shareConditionalClock(
      [session.conditional, second.conditional],
      session.playbackChart,
      [views[0].playbackChart, views[1].playbackChart],
      (seconds) => lead(seconds),
    );
  }
  for (const view of views) judges.push(strategy.createJudge(view));
  const order = session.conditional === undefined ? judges : [...judges].reverse();
  const empty: readonly PlayerHCNLaneState[] = [];
  session.readHCNLanes = (seconds) => {
    const lanes = views.flatMap((view) => view.readHCNLanes?.(seconds) ?? empty);
    return lanes.length === 0 ? empty : lanes;
  };
  const each = (run: (judge: PlayJudge) => void): void => order.forEach(run);
  return {
    beforeAudio: (tick) => each((judge) => judge.beforeAudio?.(tick)),
    judge: (tick) => each((judge) => judge.judge(tick)),
    ...(judges.every((judge) => judge.seek !== undefined)
      ? {
          seek: (seconds: number) => {
            let secondSeek: PlayJudgeSeek | undefined;
            const rebuilt1P = judges[0]!.seek!(seconds, (advanceTo) => {
              lead = advanceTo;
              secondSeek = judges[1]!.seek!(seconds);
              lead = advanceFirst;
            });
            const rebuilt2P = secondSeek ?? judges[1]!.seek!(seconds);
            const rebuilt = [rebuilt1P, rebuilt2P];
            return {
              bmsonBGAInputs: rebuilt
                .flatMap((part) => part.bmsonBGAInputs ?? [])
                .sort((a, b) => a.seconds - b.seconds),
              chartTextInputs: rebuilt
                .flatMap((part) => part.chartTextInputs ?? [])
                .sort((a, b) => a.seconds - b.seconds),
              judgments: rebuilt1P.judgments,
              judgments2P: rebuilt2P.judgments,
              heldLongNotes: rebuilt.flatMap((part) => part.heldLongNotes),
              hellChargeNotes: rebuilt.flatMap((part) => part.hellChargeNotes ?? []),
            };
          },
        }
      : {}),
    ...(judges.some((judge) => judge.handleLaneCommand !== undefined)
      ? { handleLaneCommand: (command) => each((judge) => judge.handleLaneCommand?.(command)) }
      : {}),
    takeLoopInput: () => {
      const carried = judges.map((judge) => judge.takeLoopInput?.());
      return (shiftSeconds, nowSec) => carried.forEach((judgeCarried) => judgeCarried?.(shiftSeconds, nowSec));
    },
    judgedThroughSeconds: (tick) => Math.min(...judges.map((judge) => judge.judgedThroughSeconds(tick))),
    isSettled: () => judges.every((judge) => judge.isSettled() || judge.isClosed()),
    isClosed: () => judges.every((judge) => judge.isClosed()),
    beforeFinish: () => each((judge) => judge.beforeFinish?.()),
    finish: () => each((judge) => judge.finish()),
    abort: () => each((judge) => judge.abort?.()),
    settledThroughSeconds: () => Math.max(...judges.map((judge) => judge.settledThroughSeconds())),
  };
}
