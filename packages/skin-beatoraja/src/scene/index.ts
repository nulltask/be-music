/**
 * `@be-music/skin-beatoraja/scene` — maps the family-neutral scene models (`@be-music/player-scene-model`) to a beatoraja
 * skin's vocabulary: which ops are lit, what each number and text reads, which timers start and stop, the gauge, the
 * graphs and the live offsets, for the play, select, decide and result screens, a running course, and the theme's
 * system sounds. Pure and deterministic: time, the clock and the frame rate come in as inputs, and no function reads a
 * clock or keeps state between calls (a few keep a cache keyed by the input they were given).
 *
 * - Play: {@link resolveBeatorajaPlayNumber}, {@link resolveBeatorajaPlayText}, {@link resolveBeatorajaPlayStartOps},
 *   {@link resolveBeatorajaPlayScoreOps}, {@link resolveBeatorajaCoverOps}, the timers as data
 *   ({@link resolveBeatorajaJudgeEffect}, {@link resolveBeatorajaLaneTimers}, {@link resolveBeatorajaFrameTimers}),
 *   the gauge ({@link resolveBeatorajaGaugeState}), the graphs and sliders, and the live offsets
 *   ({@link writeBeatorajaPlayOffset}).
 * - Decide: {@link resolveBeatorajaDecideNumber}, {@link resolveBeatorajaDecideOps} and
 *   {@link resolveBeatorajaDecideGraphValue}, from the chart about to be played and the play's loading progress.
 * - Result: {@link resolveBeatorajaResultNumber}, {@link resolveBeatorajaResultOps}, {@link resolveBeatorajaResultText}
 *   and its graphs, from a `PlayResult`.
 * - Select: {@link resolveBeatorajaSelectBarOps}, {@link resolveBeatorajaSelectNumber},
 *   {@link resolveBeatorajaSelectText}, {@link resolveBeatorajaSelectRefValue},
 *   {@link resolveBeatorajaSelectGraphValue}, from the focused library entry and its best record; and what each bar of
 *   the song list draws ({@link resolveBeatorajaBarValue}, {@link resolveBeatorajaBarLabels}, …).
 * - Every screen: a chart's ops ({@link resolveBeatorajaChartOps}), the screen's own ({@link
 *   resolveBeatorajaScreenOps}) and texts ({@link resolveBeatorajaScreenText}). The numbers the screens share (a
 *   chart's, the clock and the volumes, the player's totals, the internet ranking's, a score against the best record and
 *   the target) come through each screen's own resolver.
 * - Course: the course bar, stage and text ids from a `CourseView` / `LibraryCourse`.
 * - Replay slots: the slot ops of the select and result screens and the replay buttons.
 * - bmz-player's own ids: {@link resolveBMZNumber}, {@link resolveBMZText}, {@link resolveBMZIndex} and
 *   {@link resolveBMZOps} from what a screen knows, its judge areas ({@link resolveBMZSplitJudge}) and the BPM changes
 *   ahead ({@link planBMZBPMChanges}).
 * - System sounds: the cue, select BGM and jingle files of a theme.
 */
export * from './inputs.ts';
export * from './score.ts';
export * from './chart-ops.ts';
export * from './chart-text.ts';
export { resolveBeatorajaComparisonOps, type BeatorajaComparedScore } from './comparison.ts';
export type { BeatorajaPlayConfigOptions, BeatorajaScreenNumberInput, BeatorajaVolumes } from './screen-numbers.ts';
export * from './play-numbers.ts';
export * from './play-ops.ts';
export * from './play-text.ts';
export * from './play-timers.ts';
export { resolveBeatorajaSplitJudge, type BeatorajaSplitJudge, type BeatorajaSplitTimings } from './split-judge.ts';
export * from './play-style.ts';
export * from './screen-text.ts';
export * from './screen-ops.ts';
export * from './list-buttons.ts';
export * from './play-graphs.ts';
export * from './decide.ts';
export * from './result.ts';
export * from './select.ts';
export type { BeatorajaSelectRecord } from './select-record.ts';
export * from './select-numbers.ts';
export * from './select-bars.ts';
export * from './float-values.ts';
export * from './folder-distribution.ts';
export * from './course.ts';
export * from './clear-lamp.ts';
export * from './system-sounds.ts';
export * from './replay-slots.ts';
export * from './option-buttons.ts';
export * from './option-index.ts';
export { beatorajaRankingTimerStart, type BeatorajaRankingScreen } from './ranking.ts';
export * from './animation-timers.ts';
export * from './assigned-lanes.ts';
export * from './bmz.ts';
export * from './bmz-bpm-changes.ts';
export { resolveBMZSplitJudge, type BMZSplitJudge } from './bmz-split-judge.ts';
