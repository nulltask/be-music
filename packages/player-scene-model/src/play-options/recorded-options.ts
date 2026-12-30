import { readRecordedChartModifiers, withoutIdleChartSettings } from '@be-music/player-engine/lanes';
import type { ReplayPlay } from '@be-music/player-engine/replay';
import type { PlayOptions } from './options.ts';

/** The play options a replay's own fields hold, and those of its option state as the player picked them. */
export type RecordedPlayOptions = Readonly<Partial<Record<keyof PlayOptions, unknown>>>;

/**
 * The options `play` ran with, by the names of `PlayOptions`. An option the play left off reads as off, without the
 * settings that come with it (a rate, a level): a host keeps the player's own for those. The hi-speed is left out, since
 * it can change during a play: it follows the replay's view (`ReplayViewCursor`). The values are the replay's, so
 * `resolvePlayOptions` checks them as it does stored ones.
 */
export function readRecordedPlayOptions(play: ReplayPlay): RecordedPlayOptions {
  return {
    ...play.options,
    autoPlay: play.mode === 'auto',
    autoScratch1P: play.autoScratch.p1,
    autoScratch2P: play.autoScratch.p2,
    gauge1P: play.gauge.p1,
    gauge2P: play.gauge.p2 ?? play.gauge.p1,
    gaugeAutoShift: play.gaugeAutoShift ?? 'NONE',
    ...(play.bottomShiftableGauge !== undefined ? { bottomShiftableGauge: play.bottomShiftableGauge } : {}),
    ...(play.judgeAlgorithm !== undefined ? { judgeAlgorithm: play.judgeAlgorithm } : {}),
    bmsonTotalMode: play.bmsonTotalMode ?? 'beatoraja',
    lr2Gambol: play.lr2Gambol ?? 0,
    random1P: play.randomLane?.p1 ?? 'OFF',
    random2P: play.randomLane?.p2 ?? 'OFF',
    dpFlip: play.dpFlip ?? false,
    ...(play.view?.hsFix !== undefined ? { hsFix: play.view.hsFix } : {}),
    ...(play.view?.bpmGuide !== undefined ? { bpmGuide: play.view.bpmGuide } : {}),
    ...readCustomJudge(play.customJudge),
    ...readChartModifiers(play),
  };
}

function readCustomJudge(customJudge: ReplayPlay['customJudge']): RecordedPlayOptions {
  if (customJudge === undefined) return { customJudge: false };
  return {
    customJudge: true,
    customJudgeKeyPerfectGreat: customJudge.keyPerfectGreat,
    customJudgeKeyGreat: customJudge.keyGreat,
    customJudgeKeyGood: customJudge.keyGood,
    customJudgeScratchPerfectGreat: customJudge.scratchPerfectGreat,
    customJudgeScratchGreat: customJudge.scratchGreat,
    customJudgeScratchGood: customJudge.scratchGood,
    customJudgeLongNoteMargin: customJudge.longNoteMargin,
  };
}

/** The options that change the chart. */
function readChartModifiers(play: ReplayPlay): RecordedPlayOptions {
  const modifiers = readRecordedChartModifiers(play);
  const { lr2Mania, mineModifier, ...recorded } = withoutIdleChartSettings(modifiers);
  const { judge = 'OFF', hellJudge = false, notes = 'OFF' } = play.playerChartPlayOptions ?? {};
  // nanasigroove's ADDMINE is an option of its own, beside the mine modifier.
  const nanasiMines = mineModifier === 'NANASI_ADD';
  return {
    crazyJudge: judge,
    crazyHellJudge: hellJudge,
    crazyNotes: notes,
    crazyAddMine: nanasiMines,
    mineModifier: nanasiMines ? 'OFF' : mineModifier,
    ...recorded,
    // A battle without its scratches is recorded as any other: the option was off.
    dBattleScratch: modifiers.dBattleScratch,
    lr2AddNotes: lr2Mania?.addNotes,
    lr2Loudness: lr2Mania?.loudness,
    lr2AddLongNotes: lr2Mania?.addLongNotes,
    lr2AddMines: lr2Mania?.addMines,
  };
}
