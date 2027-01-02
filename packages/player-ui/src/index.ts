export { defineBeMusicElements, type BeMusicElementsOptions } from './register.ts';
export { setBeMusicTheme, type BeMusicTheme } from './theme.ts';
export type * from './events.ts';
export type * from './models.ts';
export { BeMusicScoreSummaryElement } from './components/score-summary.ts';
export { BeMusicJudgmentTableElement } from './components/judgment-table.ts';
export { BeMusicGaugePanelElement } from './components/gauge-panel.ts';
export { BeMusicTimingGraphElement } from './components/timing-graph.ts';
export { BeMusicPlaySettingsElement } from './components/play-settings.ts';
export { BeMusicChartListElement } from './components/chart-list.ts';
export { BeMusicChartDetailsElement } from './components/chart-details.ts';
export { BeMusicReadmeDialogElement } from './components/readme-dialog.ts';
export { splitLinkedText, type BeMusicTextRun } from './linkify.ts';
export { BeMusicPlayOptionsElement } from './components/play-options.ts';
export { BeMusicSelectScreenElement } from './components/select-screen.ts';
export { BeMusicResultScreenElement } from './components/result-screen.ts';
export { BeMusicDecideScreenElement } from './components/decide-screen.ts';
export { BeMusicGameplayHUDElement } from './components/gameplay-hud.ts';
export { BeMusicBGAElement } from './components/bga.ts';
export { BeMusicLanesElement } from './components/lanes.ts';
export { BeMusicNotesElement } from './components/notes.ts';
export { BeMusicLaneCoversElement } from './components/lane-covers.ts';
export { BeMusicJudgeLineElement } from './components/judge-line.ts';
export { BeMusicBombsElement } from './components/bombs.ts';
export { BeMusicJudgmentDisplayElement } from './components/judgment-display.ts';
export { BeMusicPlayfieldElement } from './components/playfield.ts';
export { BeMusicPlaybackControlsElement } from './components/playback-controls.ts';
export { BeMusicPreviewHUDElement } from './components/preview-hud.ts';
export { BeMusicPreviewSelectElement } from './components/preview-select.ts';
export { BeMusicPreviewStartElement } from './components/preview-start.ts';
export { BeMusicChartScoreElement } from './components/chart-score.ts';
export {
  chartScoreRangeTimes,
  isChartScoreBarEmpty,
  layoutChartScore,
  packChartScoreColumns,
  selectChartScoreBars,
  type ChartScoreBar,
  type ChartScoreBarRange,
  type ChartScoreLane,
  type ChartScoreLayout,
  type ChartScoreLayoutOptions,
  type ChartScoreLongNote,
  type ChartScoreNote,
  type ChartScoreStop,
  type ChartScoreTempo,
} from './chart-score/layout.ts';
export {
  chartScoreRowAt,
  DEFAULT_CHART_SCORE_METRICS,
  resolveChartScoreColumn,
  resolveChartScoreLanes,
  type ChartScoreBarBox,
  type ChartScoreLaneBox,
  type ChartScoreLaneGeometry,
  type ChartScoreMetrics,
} from './chart-score/geometry.ts';
export { formatPlaybackTime, PLAYBACK_HI_SPEED_MAX, PLAYBACK_HI_SPEED_MIN, resolveSeekTarget } from './playback.ts';
export {
  PREVIEW_CONTROLS_CSS_HEIGHT,
  PREVIEW_CONTROLS_RATIO,
  PREVIEW_GUTTER,
  PREVIEW_WIDE_RATIO,
  PREVIEW_INFO_BELOW_HEIGHT,
  PREVIEW_INFO_MIN_WIDTH,
  PREVIEW_PORTRAIT_FONT_RATIO,
  PREVIEW_PORTRAIT_INFO_HEIGHT,
  previewContentBottom,
  previewJudgementInset,
  resolvePreviewBGARect,
  resolvePreviewInfoBox,
  resolvePreviewPortrait,
  type PreviewPortraitPlacement,
  type PreviewInfoBox,
  type PreviewLayout,
} from './preview-layout.ts';
export { resolveGameplayPanels, type BeMusicGameplayPanels } from './gameplay-data.ts';
export { BeMusicPlayfieldCanvasElement } from './playfield/canvas-element.ts';
export { resolvePlayfieldParts } from './playfield/parts.ts';
export { paintPlayfieldParts, type BeMusicPlayfieldPaintContext } from './playfield/paint.ts';
export type {
  BeMusicBGAFrame,
  BeMusicDOMGameplayFrame,
  BeMusicDOMSelectFrame,
  BeMusicDOMResultFrame,
  BeMusicDOMDecideFrame,
  BeMusicGameplayFrame,
  BeMusicRect,
  LibraryChart,
  LibraryCourse,
  LibraryEntry,
} from '@be-music/player-skin-sdk';
