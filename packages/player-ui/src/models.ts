import type {
  BeMusicBGAFrame,
  BeMusicBomb,
  BeMusicDOMGameplayFrame,
  BeMusicGameplayRuntime,
  BeMusicLaneFrame,
  BeMusicFreeZone,
  BeMusicLongNote,
  BeMusicMeasureLine,
  BeMusicInvisibleNote,
  BeMusicMine,
  BeMusicNote,
  BeMusicRect,
  GaugeHistorySample,
  BeMusicJudgmentTiming,
  LaneRun,
  LibraryChart,
  LibraryCourse,
} from '@be-music/player-skin-sdk';

export interface BeMusicScoreData {
  readonly exScore: number;
  readonly maximum: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly rank?: string;
  readonly score: number;
  readonly totalNotes: number;
  readonly judgedNotes: number;
  readonly missCount: number;
  readonly courseCombo?: { combo: number; maxCombo: number };
}
export interface BeMusicJudgmentData {
  readonly perfect: number;
  readonly great: number;
  readonly good: number;
  readonly bad: number;
  readonly poor: number;
  readonly emptyPoor: number;
  readonly fast: number;
  readonly slow: number;
  readonly earlyLate: BeMusicDOMGameplayFrame['state']['earlyLate'];
  readonly lastJudge?: string;
  readonly lastDeltaMs?: number;
}
export interface BeMusicGaugeData {
  readonly value: number;
  readonly label?: string;
  readonly cleared: boolean;
  readonly threshold?: number;
  readonly survival?: boolean;
  readonly history: readonly GaugeHistorySample[];
}
export interface BeMusicTimingData {
  readonly timings: readonly BeMusicJudgmentTiming[];
}
export interface BeMusicSettingsData {
  readonly options: BeMusicDOMGameplayFrame['playOptions'];
  readonly view: BeMusicDOMGameplayFrame['state']['view'];
  readonly runtime: Pick<
    BeMusicGameplayRuntime,
    'greenNumber' | 'visibleMs' | 'minBPM' | 'maxBPM' | 'mainBPM' | 'rulesetLabel' | 'gaugeLabel'
  >;
}

/** Lane backgrounds, key beams and held long-note markers, in stage design pixels. */
export interface BeMusicLanesData {
  readonly dividers?: boolean;
  readonly lanes: readonly BeMusicLaneFrame[];
}
/** Everything that scrolls down the lanes, in stage design pixels. */
export interface BeMusicNotesData {
  readonly previewHeight?: number;
  readonly notes: readonly BeMusicNote[];
  readonly longNotes: readonly BeMusicLongNote[];
  /** FREE ZONEs, drawn under the notes. */
  readonly freeZones?: readonly BeMusicFreeZone[];
  readonly mines: readonly BeMusicMine[];
  /** Notes that only sound, while the player shows them. */
  readonly invisibleNotes?: readonly BeMusicInvisibleNote[];
  readonly measureLines: readonly BeMusicMeasureLine[];
  /** Play time of the frame, for the marks that move (a held hell charge note's flowing rungs). */
  readonly nowMs?: number;
  /** The playfield's white-key lane width, which every note takes its height from (`resolveNoteHeight`). */
  readonly whiteLaneWidth?: number;
}
/** One play side's lane area with its SUDDEN (top) and HIDDEN (bottom) cover fractions. */
export interface BeMusicLaneCoverArea {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly sudden: number;
  readonly hidden: number;
  readonly lift?: number;
}
export interface BeMusicLaneCoversData {
  readonly areas: readonly BeMusicLaneCoverArea[];
}
/** The judge line, drawn once per lane run so it never crosses the gap between double-play sides. */
export interface BeMusicJudgeLineData {
  readonly previewHeight?: number;
  readonly runs: readonly (LaneRun & { readonly y?: number })[];
  readonly y: number;
}
export interface BeMusicBombsData {
  readonly bombs: readonly BeMusicBomb[];
}
/** One side's judgment word, centered on `x`. `combo` is the count under it when the judgment keeps the combo. */
export interface BeMusicJudgmentWord {
  /** Automated play caption, above the judgment even between hits. */
  readonly mode?: string;
  /** Per-side text baseline when the sides use different LIFT heights. */
  readonly y?: number;
  readonly x: number;
  readonly text: string;
  /** Colour this frame. A PGREAT's GREAT cycles; the other words stay put. */
  readonly color: string;
  readonly combo?: number;
  /** The judge detail above the word: FAST / SLOW or the offset, each in its own colour. */
  readonly details?: readonly BeMusicJudgmentWordDetail[];
}
/** One judge detail of a judgment word: its text and colour. */
export interface BeMusicJudgmentWordDetail {
  readonly text: string;
  readonly color: string;
}
/** The judgment words showing this frame, on the text baseline `y`. */
export interface BeMusicJudgmentDisplayData {
  readonly words: readonly BeMusicJudgmentWord[];
  readonly y: number;
}
/** The BGA layers showing this frame; `shown` is false when the chart has no BGA, leaving the rect empty. */
export interface BeMusicBGAData {
  readonly frame: BeMusicBGAFrame | undefined;
  readonly shown: boolean;
}
/** One canvas component of the playfield: the stage rect it covers and what it draws there. */
export interface BeMusicPlayfieldPart<Data> {
  readonly rect: BeMusicRect;
  readonly data: Data;
}
/** The playfield split into its canvas components, in drawing order. */
export interface BeMusicPlayfieldParts {
  readonly stage: { readonly width: number; readonly height: number };
  readonly bga: BeMusicPlayfieldPart<BeMusicBGAData>;
  readonly lanes: BeMusicPlayfieldPart<BeMusicLanesData>;
  readonly notes: BeMusicPlayfieldPart<BeMusicNotesData>;
  readonly laneCovers: BeMusicPlayfieldPart<BeMusicLaneCoversData>;
  readonly judgeLine: BeMusicPlayfieldPart<BeMusicJudgeLineData>;
  readonly bombs: BeMusicPlayfieldPart<BeMusicBombsData>;
  readonly judgmentDisplay: BeMusicPlayfieldPart<BeMusicJudgmentDisplayData>;
}
/** What the playback controls show: the position and length in chart seconds, and the player's own controls. */
export interface BeMusicPlaybackData {
  readonly currentSeconds: number;
  readonly durationSeconds: number;
  readonly playing: boolean;
  /** Whether the seek bar moves the play now. */
  readonly seekable: boolean;
  /** 0..1. */
  readonly volume: number;
  readonly muted: boolean;
  readonly fullscreen: boolean;
  /** AUTO plays the chart by itself; off, the viewer plays it. Set, the options menu has an AUTO checkbox. */
  readonly autoPlay?: boolean;
  /** Set, the options menu has these too. */
  readonly options?: BeMusicPlaybackOptions;
  /** Set, a button opens this playlist. */
  readonly playlist?: BeMusicPlaylist;
}
/** The charts of one release in a list, under a heading of their own. */
export interface BeMusicPreviewSection {
  readonly title: string;
  readonly artist: string;
  /** The ids of its charts, which stand together in the list. */
  readonly chartIds: readonly string[];
}
/** The charts, or the courses, that the playback controls' playlist lists beside the one playing. */
export interface BeMusicPlaylist {
  readonly heading: string;
  readonly charts?: readonly LibraryChart[];
  /** The headings over the charts; a chart in none stands on its own. */
  readonly sections?: readonly BeMusicPreviewSection[];
  /** When set, the playlist lists these courses instead of charts. */
  readonly courses?: readonly LibraryCourse[];
  /** The index of the one playing now. */
  readonly current?: number;
}
/** What the playback controls' options menu shows besides AUTO. */
export interface BeMusicPlaybackOptions {
  /** The keysounds are heard. */
  readonly keySound: boolean;
  /** The background sounds are heard. */
  readonly bgm: boolean;
  /** Invisible notes are drawn. */
  readonly invisibleNotes: boolean;
  /** The player's hi-speed, 1 to 10 (`PLAYBACK_HI_SPEED_MIN` to `PLAYBACK_HI_SPEED_MAX`). */
  readonly hiSpeed: number;
  /** The chart or the course sets the hi-speed, so the slider is disabled. */
  readonly hiSpeedLocked?: boolean;
}
