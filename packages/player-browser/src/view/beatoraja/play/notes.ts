// Note rendering layer for a beatoraja play skin.
//
// Drives a per-channel sprite stack from the engine's `frame.notes[]`. The skin's `note` block holds
// per-lane image IDs (`note[]`, `lnstart[]`, `lnbody[]`, `lnend[]`, `mine[]`) — each is an
// `image[].id` that points at a source-bitmap rect — and per-lane geometry (`note.dst[]`). The
// renderer:
//
//   1. Resolves the active lane geometry against the runtime op set (`resolveBeatorajaNoteDstBlockIndex`).
//   2. For each in-flight engine note, picks the matching per-lane image id, looks up the image[]
//      entry, takes the cell its timer and cycle are at, and paints it as a Pixi sprite in the box
//      `note-geometry.ts` works out.
//   3. Long notes (with `endBeat`) compose three sprites — start cap, stretched body, end cap — using
//      the `lnstart[]` / `lnbody[]` / `lnend[]` ids respectively.
//   4. Falls back to a colored Graphics rectangle when an image id can't be resolved (skin omitted
//      the per-lane sprite, image[] entry missing, or texture decode failed). Keeps something visible
//      so a partial-asset theme still plays — better than silent blanks.

import { drawFreeZoneBand } from '../../../skins/pixi-kit/free-zone-band.ts';
import { resolveDummyNoteAlpha } from '../../shared/playfield/dummy-note.ts';
import { PROCESSED_NOTE_ALPHA } from '../../shared/playfield/processed-note.ts';
import { createGenericLaneRects } from './generic-lane-rects.ts';
import { isFreeZoneNote, resolveFreeZoneEndBeat, resolveNoteDrawChannel } from '../../../chart/free-zone-lane.ts';
import { resolveConstantCutBeat } from '../../../chart/constant-cut.ts';
import { resolvePedalSkinLane } from '../../../chart/pedal-lane.ts';
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import {
  resolveConstantAlpha,
  type ConstantVisibility,
  type PlayHistory,
  type PlayJudgment,
} from '@be-music/player-scene-model';
import { findFirstIndexAtOrAfter } from '@be-music/shared-utils/core';
import { resolveSideKeySlot } from '@be-music/player-engine/lanes';
import type { PlayerUIFrameNote, PlayerUIFramePayload } from '@be-music/player-engine/signals';
import type { ScrollDistanceMapperLike } from '@be-music/player-engine/display';
import {
  beatorajaOffsetShift,
  combineBeatorajaOffsets,
  imageFrameAt,
  imageFrameRect,
  type BeatorajaImageElement,
  type BeatorajaImageId,
  type BeatorajaNoteRect,
  type BeatorajaNoteSection,
} from '@be-music/skin-beatoraja';
import {
  createCroppedBeatorajaTexture,
  flipRectToPixi,
  type BeatorajaRenderContext,
} from '../../../skin/beatoraja/render.ts';
import { resolveInvertedTexture } from '../../../stage/inverted-texture.ts';
import type { BeatorajaTextureCache } from '../../../skin/beatoraja/textures.ts';
import {
  resolveGenericBmsonKeyCount,
  resolveLaneSide,
  type TempoReversalPoint,
  type ChartPlayVariant,
} from '@be-music/chart-model';
import {
  advanceDrawCursor,
  GoneDrawObjects,
  isDrawnAtTime,
  isPastDrawWindow,
  resolveDrawBottom,
  resolveDrawY,
} from '../../../chart/note-draw-window.ts';
import { sourceAnimationElapsed, withNaturalSourceSize } from '../skin-view/common.ts';
import { MissedNotes } from './missed-notes.ts';
import { resolveBeatorajaNoteDstBlockIndex } from './note-dst-block.ts';
import {
  BeatorajaQuarterClock,
  beatorajaNoteFall,
  beatorajaNoteFallLimit,
  beatorajaNotePulse,
  placeBeatorajaNote,
  PLAIN_NOTE_FIT,
  resolveBeatorajaHCNBody,
  type BeatorajaNoteFit,
} from './note-geometry.ts';
import { resolveBeatorajaScrollPlacement } from './scroll-placement.ts';
import type { NoteDrawWindow } from '../../../chart/note-draw-window.ts';
import type { ChartOptionState } from '@be-music/chart-model';
import { hasChartNoteVisual, placeChartNoteVisual } from '../../shared/playfield/chart-note-visual.ts';

/** How far above a lane's top a note still draws: the lead-in band notes scroll in through. */
const TAP_LEAD_IN_PX = 24;

/**
 * The last beat the note walk needs under LR2's drawing rules: LR2's window ends at the lane top, but a note still
 * draws in the {@link TAP_LEAD_IN_PX} band above it, so the walk stops one pixel past that band — every later note is
 * above it too. `Infinity` (no stop) under beatoraja's rules, which stop at their own window, or with no scroll speed.
 */
export function lr2LastWalkedBeat(window: Pick<NoteDrawWindow, 'rules' | 'lastBeat'>, pixelsPerBeat: number): number {
  if (window.rules !== 'lr2' || !(pixelsPerBeat > 0)) {
    return Number.POSITIVE_INFINITY;
  }
  return window.lastBeat + (TAP_LEAD_IN_PX + 1) / pixelsPerBeat;
}

/**
 * Beats per standard 4/4 measure. Mirrors `getMeasureBeats(1.0) === 4` from
 * `@be-music/chart-model`'s beat resolver, which the engine uses to convert a measure into the
 * per-beat scroll math below. We pin the constant here (rather than importing the chart
 * helper) because the lane renderer doesn't otherwise need to know about chart structure;
 * the value is fixed by BMS spec.
 */
const BEATS_PER_STANDARD_MEASURE = 4;

/**
 * The beatoraja skin lane (index into the play skin's `note[]` / `lane[]` tables) a note on `channel` draws in, or
 * `undefined` for a channel the variant has no lane for. That-Which-Must-Not-Be-Named: keys `0..N-1`, then the scratch, per side; POPN-9: the
 * nine buttons. The keyboard modes have no scratch: each side is 26 lanes, the 24 keys (`0..23`) then the wheel up /
 * down (`1P` / `1Q` → `24` / `25`), with the 2P side from `26` (its wheel on `50` / `51`) — the skin lanes beatoraja's
 * `play24` / `play24d` skins author.
 */
export function resolveBeatorajaNoteLane(
  channel: string,
  variant: ChartPlayVariant,
  pedal?: { channel: string; type: number },
): number | undefined {
  if (pedal) {
    const lane = resolvePedalSkinLane(channel, pedal.channel, pedal.type);
    if (lane === undefined) return undefined;
    if (lane.layout === '9') return lane.slot - 1;
    const keys = lane.layout === '10' ? 5 : 7;
    return (lane.side === 2 ? keys + 1 : 0) + (lane.slot === 0 ? keys : lane.slot - 1);
  }
  const slot = resolveSideKeySlot(channel, variant);
  if (slot < 0) return undefined;
  if (variant === '24' || variant === '48') {
    const baseLane = slot - 1;
    const isPlayer2 = variant === '48' && channel.startsWith('2');
    return isPlayer2 ? KEYBOARD_SKIN_SIDE_LANES + baseLane : baseLane;
  }
  if (variant === '9') return slot - 1;
  const numKeys = variant === '5' || variant === '10' ? 5 : 7;
  const baseLane = slot === 0 ? numKeys : slot - 1;
  if (variant === '10' || variant === '14') {
    const isPlayer2 = channel.startsWith('2');
    const sideLanes = numKeys + 1;
    return isPlayer2 ? sideLanes + baseLane : baseLane;
  }
  return baseLane;
}

/**
 * Compute the per-beat scroll distance in skin-pixel space. Mirrors upstream
 * `LaneRenderer.java:271-276`'s `rxhs = (hu - hl) * hispeed`:
 *
 *   - `(hu - hl)` is the lane's authored height (skin coords, libGDX Y-UP — equivalent to
 *     the Pixi-flipped `laneBottomY - laneTopY` we pass in here).
 *   - `rxhs` is the y-delta per UNIT MEASURE; one measure (= 4 beats) of music traverses
 *     exactly one lane height when `hispeed === 1`.
 *
 * Re-derived per beat: `pixelsPerBeat = laneHeight / 4 * hispeed`. ModernChic authors a
 * 841-px lane → 1 beat = 210 px at hispeed 1, matching upstream beatoraja's "4 beats
 * visible on the lane" baseline. The previous fixed-72 constant scrolled ~2.9× slower
 * than upstream on the same skin (and also slower than the LR2 path on tighter authored
 * lanes), which the user reported as the beatoraja note scroll falling visibly slower
 * than the LR2 path at the same hispeed.
 *
 * `laneHeight <= 0` falls back to `0` (no scroll), matching the upstream `nscroll > 0`
 * guard. Callers are expected to pass `Math.max(0, judgementY - laneTopY)`; defensive
 * `<= 0` handling here is just to keep the renderer from dividing by garbage if the
 * caller forgets.
 */
export function beatorajaPixelsPerBeat(laneHeight: number, hispeed: number): number {
  if (!Number.isFinite(laneHeight) || laneHeight <= 0) return 0;
  if (!Number.isFinite(hispeed) || hispeed <= 0) return 0;
  return (laneHeight / BEATS_PER_STANDARD_MEASURE) * hispeed;
}

/**
 * Beat the display layers scroll from. Past an LR2 negative-BPM reversal (issue #134) the engine publishes a
 * mirrored `displayBeat` — the chart visually scrolls backwards at |BPM| — while `currentBeat` stays on the
 * true clock for judging / audio. Display consumers (note layer, marker layer) fall back to `currentBeat`
 * when no reversal is armed.
 */
export function beatorajaDisplayScrollBeat(frame: Pick<PlayerUIFramePayload, 'currentBeat' | 'displayBeat'>): number {
  return frame.displayBeat ?? frame.currentBeat;
}

/**
 * Where the notes scroll from on a frame: the engine frame's notes, chart time and beat (with the mirrored display beat
 * past an LR2 negative-BPM reversal).
 */
export interface BeatorajaNoteClock {
  readonly notes: readonly PlayerUIFrameNote[];
  readonly landmineNotes?: readonly PlayerUIFrameNote[];
  readonly invisibleNotes?: readonly PlayerUIFrameNote[];
  readonly currentSeconds: number;
  readonly currentBeat: number;
  readonly displayBeat?: number;
  readonly reversalActivation?: TempoReversalPoint;
  /** The chart-authored display state (#843): HIDDEN, CHANGE-HS and CRAZY move, fade and size the notes. */
  readonly chartOptions?: ChartOptionState;
  /** The running combo, for the CHANGE-HS COMBO-* families. */
  readonly summary?: { readonly combo?: number };
}

/** Fallback palette when the skin omits a per-lane sprite or texture decode fails. */
const FALLBACK_COLOR_BY_KEY: Record<string, number> = {
  white: 0xf5f5f5,
  blue: 0x4ea8ff,
  red: 0xff5050,
};
const SEVEN_KEY_PALETTE = ['red', 'white', 'blue', 'white', 'blue', 'white', 'blue', 'white'] as const;
const POP_KEY_PALETTE = ['white', 'yellow', 'green', 'blue', 'red', 'blue', 'green', 'yellow', 'white'] as const;
/**
 * 24-key fallback tint, one chromatic octave wide. The Keyboardmania bank is a piano keyboard, so the pattern follows
 * white / black keys (C C# D D# E F F# G G# A A# B) and repeats every 12 lanes.
 */
const KEYBOARD_KEY_PALETTE = [
  'white',
  'blue',
  'white',
  'blue',
  'white',
  'white',
  'blue',
  'white',
  'blue',
  'white',
  'blue',
  'white',
] as const;
/**
 * Lane slots one side occupies in a `play24` / `play24d` skin's `note[]` table: 24 key columns, then the wheel up /
 * down pair (`note-su` / `note-sd`, skin lanes 24 / 25 — 50 / 51 on the 2P side). The engine's `1P` / `1Q` (`2P` /
 * `2Q`) wheel lanes resolve to slots 25 / 26, so they land on that pair, and the 2P bank starts after it.
 */
const KEYBOARD_SKIN_SIDE_LANES = 26;
/** Key columns per side in a `play24` skin; the side's remaining lanes are the wheel. */
const KEYBOARD_SKIN_SIDE_KEYS = 24;
const PALETTE_COLOR: Record<string, number> = {
  white: FALLBACK_COLOR_BY_KEY.white!,
  blue: FALLBACK_COLOR_BY_KEY.blue!,
  red: FALLBACK_COLOR_BY_KEY.red!,
  yellow: 0xf2cf3a,
  green: 0x59c863,
};

export interface BeatorajaNoteLayerOptions {
  noteSection: BeatorajaNoteSection;
  variant: ChartPlayVariant;
  footPedal?: { channel: string; type: number };
  /**
   * `image[]` map keyed by id (string OR number). The renderer resolves per-lane image ids
   * (`note-w`, `lns-b`, etc.) through this to find the source rect to crop. Pass an empty Map to
   * disable sprite rendering and force the fallback rectangle path.
   */
  images: ReadonlyMap<BeatorajaImageId, BeatorajaImageElement>;
  /** Texture cache the resolved image entries crop against. */
  textures: BeatorajaTextureCache;
  /**
   * Skin canvas height in skin-pixel units. Used to flip the note section's libGDX Y-UP lane
   * rects (origin at canvas bottom-left) into Pixi Y-DOWN screen rects, so the rest of the
   * layer can treat lane rects as ordinary screen-space rectangles.
   */
  canvasHeight: number;
  /** Optional override for the judgement-line Y. Defaults to the active lane rect's bottom edge. */
  judgementY?: number;
  /**
   * The play's `#SCROLL` / `#SPEED` distance integrator (`resolveBeatorajaPlayScroll`). When set, notes sit at their
   * scrolled distance and draw by beatoraja's `LaneRenderer` window, as in the core gameplay view; when omitted they
   * sit at their beat distance.
   */
  scrollMapper?: ScrollDistanceMapperLike;
  /** Beats of the play's lane timelines (`resolveBeatorajaPlayScroll`), used with `scrollMapper`. */
  timelineBeats?: ArrayLike<number>;
  /** True when autoplay plays every lane: under LR2's rules a note then goes once its beat has passed, judged or not. */
  autoplay?: boolean;
  /** The `OFFSET_*` ids the skin's `notes` destination lists, which move and size every note. */
  offsetIds?: readonly number[];
  /** That destination's `offsetcenter` (1-9): the point of a note the offsets' size leaves in place. */
  offsetCenter?: number;
}

/** What a frame tells the notes of the skin and the play besides the clock. */
export interface BeatorajaNoteFrameState {
  /** The skin's frame: the timers the note images step by, the offsets and the scene clock. */
  readonly context?: BeatorajaRenderContext;
  /** Whether the hell charge note with its head at `beat` gains or drains the gauge now, past its head. */
  readonly hellCharge?: (channel: string, beat: number) => 'gaining' | 'draining' | undefined;
  /** The play's bar lines, in beats. */
  readonly barLines?: ArrayLike<number>;
  /** The play's judgments so far, for a skin that lets missed notes fall (`note.dst2`). */
  readonly judgments?: PlayHistory<PlayJudgment>;
  /** How long after its time a missed note stays on the line before it falls, in ms. */
  readonly fallAfterMs?: number;
  readonly beatAtSeconds?: ((seconds: number) => number) | undefined;
}

/** A lane's image: its source texture and the cells taken from it so far (`null` for one that cannot be). */
interface LaneImage {
  readonly element: BeatorajaImageElement;
  readonly texture: Texture;
  readonly cellH: number;
  readonly cells: (Texture | null)[];
}

/** The cell of a lane's image a frame shows, and the cells' height in the skin. */
interface LaneSprite {
  readonly texture: Texture;
  readonly cellH: number;
}

export class BeatorajaNoteLayer {
  readonly container: Container = new Container();
  /** Inspection markers stay behind the skin's regular notes and long-note bodies. */
  private readonly invisibleLayer = new Graphics({ label: 'invisible-notes', visible: false });
  /** FREE ZONEs, as bands under every note: a zone is not a long note. */
  private readonly zoneLayer = new Graphics({ label: 'free-zones' });
  /**
   * Two-tier layering so LN bodies always sit BEHIND head/tail caps and tap notes,
   * regardless of pool-reuse order across frames.
   *
   * `paintLongNote` acquires three sprites in sequence (body → start cap → end cap) and
   * the previous implementation added them all to a single root container, relying on
   * Pixi's `addChild` order to determine Z. That order, however, is captured the FIRST
   * time a slot is allocated and persists through reuse — so a frame that mounts a
   * tap-note via `acquireSprite(0)` before any LN exists captures `spritePool[0]` at
   * Z position 0. A later frame that drops the tap-note and uses pool index 0 for an LN
   * START CAP draws the head behind every subsequently-mounted body sprite (which were
   * added LATER and thus sit on top). User-reported symptom: the LN head sprite
   * appeared BEHIND the body instead of in front of it.
   *
   * Splitting bodies and caps into their own containers fixes the Z order at the
   * CONTAINER level, which doesn't depend on pool slot ordering. The body container
   * is added first (= back); caps + tap-notes are added second (= front). Inside each
   * tier the addChild order between pool slots still doesn't matter — every LN body
   * draws behind every cap/tap regardless of which pool index landed where.
   */
  private readonly bodyLayer = new Container();
  private readonly noteLayer = new Container();
  private readonly noteSection: BeatorajaNoteSection;
  private readonly variant: ChartPlayVariant;
  private readonly footPedal?: BeatorajaNoteLayerOptions['footPedal'];
  private readonly images: ReadonlyMap<BeatorajaImageId, BeatorajaImageElement>;
  private readonly textures: BeatorajaTextureCache;
  private readonly canvasHeight: number;
  private readonly judgementYOverride?: number;
  private lift = 0;
  private readonly scrollMapper?: ScrollDistanceMapperLike;
  private readonly timelineBeats?: ArrayLike<number>;
  private readonly autoplay: boolean;
  /** Set at each update: whether a judged tap note is drawn as processed. */
  private markProcessedNotes = false;
  /** Notes gone under LR2's rules, so the mirrored scroll past a negative-BPM reversal does not redraw them. */
  private readonly goneDrawObjects = new GoneDrawObjects();
  /**
   * LR2's `draw_count` for the frame's notes under LR2's drawing rules ({@link advanceDrawCursor}), kept between frames
   * so a frame starts past the notes already gone. Rebuilt when the note array changes or the playhead moves back.
   */
  private drawCursor: { notes: readonly PlayerUIFrameNote[]; seconds: number; index: number } | undefined;
  /** Pool of generic Graphics nodes for the fallback path. Reused across frames. */
  private readonly graphicsPool: Graphics[] = [];
  /** Pool of skin-sprite nodes (tap notes / mines / LN caps). One sprite per slot — texture swapped per use. */
  private readonly spritePool: Sprite[] = [];
  /** Pool of long-note bodies, on their own layer behind the caps. */
  private readonly bodyPool: Sprite[] = [];
  /** `note.dst[]` block `cachedRects` was flipped from (`-1` = none matched); `undefined` until the first resolve. */
  private cachedBlockIndex: number | undefined;
  private cachedRects: ReadonlyArray<BeatorajaNoteRect> = [];
  /** The lanes' images by id, looked up on first use and kept for the layer's lifetime. */
  private readonly laneImages = new Map<BeatorajaImageId, LaneImage | undefined>();
  private readonly offsetIds: readonly number[];
  private readonly offsetCenter: number | undefined;
  /** The frame's skin context, for the timers the note images step by. */
  private context: BeatorajaRenderContext | undefined;
  /** What moves and sizes the frame's notes: the skin's offsets and the beat. */
  private fit: BeatorajaNoteFit = PLAIN_NOTE_FIT;
  private readonly quarterClock = new BeatorajaQuarterClock();
  private readonly missedNotes = new MissedNotes();
  private firstFrameLogged = false;
  private noteSources:
    | {
        notes: readonly PlayerUIFrameNote[];
        mines: readonly PlayerUIFrameNote[];
        merged: readonly PlayerUIFrameNote[];
      }
    | undefined;

  /** Engine frames keep mines separate; merge once without copying the live judgment objects. */
  private drawingNotes(frame: BeatorajaNoteClock): readonly PlayerUIFrameNote[] {
    const mines = frame.landmineNotes;
    if (mines === undefined || mines.length === 0) return frame.notes;
    if (this.noteSources?.notes !== frame.notes || this.noteSources.mines !== mines) {
      this.noteSources = {
        notes: frame.notes,
        mines,
        merged: [...frame.notes, ...mines].sort((a, b) => a.beat - b.beat),
      };
    }
    return this.noteSources.merged;
  }

  constructor(options: BeatorajaNoteLayerOptions) {
    this.noteSection = options.noteSection;
    this.variant = options.variant;
    this.footPedal = options.footPedal;
    this.images = options.images;
    this.textures = options.textures;
    this.canvasHeight = options.canvasHeight;
    this.judgementYOverride = options.judgementY;
    this.scrollMapper = options.scrollMapper;
    this.timelineBeats = options.timelineBeats;
    this.autoplay = options.autoplay === true;
    this.offsetIds = options.offsetIds ?? [];
    this.offsetCenter = options.offsetCenter;
    // Inspection markers behind bodies, then caps / taps in front. See field doc for rationale.
    this.container.addChild(this.invisibleLayer);
    this.container.addChild(this.zoneLayer);
    this.container.addChild(this.bodyLayer);
    this.container.addChild(this.noteLayer);
  }

  /** The active LIFT as a fraction of the authored lane height. The spawn edge stays fixed. */
  setLift(value: number): void {
    this.lift = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  }

  update(
    frame: BeatorajaNoteClock,
    hiSpeed: number,
    activeOps: ReadonlySet<number>,
    /**
     * Live "is the player currently holding the LN on this lane?" lookup. Returns the runtime
     * adapter's `isLaneLNHeld(channel)` so the LN body sprite can flip between the held /
     * unheld variants beatoraja's modern-mode skins author. When omitted the layer always
     * paints the held variant — matches the legacy-mode skin behavior where `lnBodyHeld`
     * resolves to the same sprite as `lnBodyUnheld`.
     */
    isLaneLNHeld?: (channel: string) => boolean,
    showInvisibleNotes = false,
    /**
     * Visual CONSTANT: a note shows only in the last `durationMs` before its time, faded by `fadeMs`, as beatoraja's
     * `LaneRenderer` sets each timeline's colour; a long note by its head's time, its body cut at
     * {@link resolveConstantCutBeat}. Omitted or off: every note is opaque.
     */
    constant?: ConstantVisibility,
    /** Lanes whose notes are not drawn: the scratch lanes AUTO SCRATCH plays while their notes are hidden (#1137). */
    hiddenChannels?: ReadonlySet<string>,
    /** beatoraja's mark processed note: a judged tap note takes the skin's processed image, or is dimmed (#1130). */
    markProcessedNotes = false,
    timeline?: Pick<BeatorajaNoteLayerOptions, 'scrollMapper' | 'timelineBeats'>,
    state: BeatorajaNoteFrameState = {},
  ): void {
    this.markProcessedNotes = markProcessedNotes;
    this.context = state.context;
    this.fit = this.resolveFit(frame, state);
    const falling = this.noteSection.dst2 !== undefined;
    if (falling) this.missedNotes.follow(state.judgments ?? [], frame.notes);
    this.invisibleLayer.clear();
    this.invisibleLayer.visible = false;
    this.zoneLayer.clear();
    const rects = this.resolveLaneRects(activeOps);
    if (rects.length === 0) {
      this.releaseAll();
      if (!this.firstFrameLogged && frame.notes.length > 0) {
        this.firstFrameLogged = true;
        // eslint-disable-next-line no-console
        console.log(
          '[beatoraja-notes] no lane rects matched activeOps',
          JSON.stringify({
            variant: this.variant,
            dstBlocks: this.noteSection.dst.length,
            activeOpsCount: activeOps.size,
          }),
        );
      }
      return;
    }
    const judgementY = this.resolveJudgementY(rects);
    // Per upstream `LaneRenderer.java:271-276` the scroll distance is proportional to the
    // lane's authored height: `rxhs = (hu - hl) * hispeed`, so 1 measure (= 4 beats) of
    // music covers exactly 1 lane at hispeed=1. `laneTopY` is read from the same flipped
    // Pixi rects `judgementY` was derived from, so the two stay in lock-step on layout
    // changes (lift / `if`-gated alt blocks).
    const laneTopY = this.resolveLaneTopY(rects);
    const pixelsPerBeat = beatorajaPixelsPerBeat(judgementY - laneTopY, hiSpeed);
    // With `#SCROLL` / `#SPEED` the lane distance follows the scroll rate and beatoraja's `LaneRenderer` window decides
    // what draws: the walk stops past the lane top, a note whose time has come is gone, and a note a negative rate puts
    // below the line while its time is ahead still draws, down to the stage bottom. Every other chart draws by LR2's
    // rules: a note scrolls down to the line, stays on it until it is judged and its beat (a long note's end) has
    // passed, and a note hit early keeps scrolling until its beat.
    // The lane scrolls from the mirrored display beat past an LR2 negative-BPM reversal (see
    // `beatorajaDisplayScrollBeat`); judging state (`note.judged`, LN held flags) stays engine-driven.
    const { window: drawWindow, distance } = resolveBeatorajaScrollPlacement({
      currentBeat: beatorajaDisplayScrollBeat(frame),
      nowSeconds: frame.currentSeconds,
      reversal: frame.reversalActivation,
      mapper: timeline ? timeline.scrollMapper : this.scrollMapper,
      laneBeats: pixelsPerBeat > 0 ? (judgementY - laneTopY) / pixelsPerBeat : 0,
      timelineBeats: timeline ? timeline.timelineBeats : this.timelineBeats,
      stageBottomY: this.canvasHeight,
    });
    const scrolling = drawWindow.rules === 'beatoraja';
    const drawBottom = resolveDrawBottom(drawWindow, judgementY);
    this.goneDrawObjects.sync(frame.currentSeconds);
    let usedG = 0;
    let usedS = 0;
    let usedT = 0;
    if (!this.firstFrameLogged) {
      this.firstFrameLogged = true;
      // eslint-disable-next-line no-console
      console.log(
        '[beatoraja-notes] first frame',
        JSON.stringify({
          variant: this.variant,
          rects: rects.length,
          judgementY,
          pixelsPerBeat,
          notes: frame.notes.length,
          spriteImages: this.images.size,
        }),
      );
    }

    if (showInvisibleNotes) {
      const toY = (beat: number): number => judgementY - distance(beat) * pixelsPerBeat;
      this.paintInvisibleNotes(frame, rects, { drawWindow, drawBottom, toY }, constant);
    }

    const notes = this.drawingNotes(frame);
    const chartOptions = frame.chartOptions;
    const chartVisual = hasChartNoteVisual(chartOptions)
      ? (y: number, rect: BeatorajaNoteRect, note: PlayerUIFrameNote) =>
          placeChartNoteVisual(chartOptions, {
            y,
            judgementY,
            laneTopY,
            laneWidth: rect.w,
            channel: note.channel,
            beat: note.beat,
            seconds: frame.currentSeconds,
            combo: frame.summary?.combo,
          })
      : undefined;
    const firstIndex = this.advanceLR2DrawCursor(frame, drawWindow, notes);
    const lr2LastBeat = lr2LastWalkedBeat(drawWindow, pixelsPerBeat);
    const cutBeat = resolveConstantCutBeat(constant, frame.currentSeconds, state.beatAtSeconds);
    for (let noteIndex = firstIndex; noteIndex < notes.length; noteIndex += 1) {
      const note = notes[noteIndex]!;
      if (scrolling && isPastDrawWindow(drawWindow, note.beat)) break;
      if (note.beat > lr2LastBeat) break;
      // A note of a `#CONDITIONAL` branch the play is not taking.
      if (note.conditionalHidden === true) continue;
      const isLongNote = note.endBeat !== undefined && Number.isFinite(note.endBeat);
      // Where missed notes fall, a note that was hit goes at once (`LaneRenderer` with `dst2`).
      if (falling && !isLongNote && !note.mine && note.judged && !this.missedNotes.has(note)) continue;
      // A judged note is not dropped on the spot: beatoraja's `LaneRenderer` draws a note while its time is ahead, judged
      // or not (and keeps a long note while its end is), and LR2 keeps one until it is judged and its beat has passed, so
      // a note hit early keeps scrolling down to the line. The engine flags `note.judged` at the long-note head
      // (`markScorableJudged`), so a long note in particular must not go then: the player sees the sustain glow /
      // `lnactive` frame while holding the key.
      if (this.isGone(drawWindow, note)) continue;
      // A FREE ZONE column draws on its side's scratch lane.
      const drawChannel =
        this.footPedal?.channel === note.channel ? note.channel : resolveNoteDrawChannel(note.channel, this.variant);
      const lane = resolveBeatorajaNoteLane(drawChannel, this.variant, this.footPedal);
      if (lane === undefined || hiddenChannels?.has(drawChannel)) continue;
      const rect = rects[lane];
      if (rect === undefined) continue;
      const constantAlpha =
        constant === undefined ? 1 : resolveConstantAlpha(note.seconds, frame.currentSeconds, constant);
      if (constantAlpha <= 0) continue;

      // LR2's rules hold a passed note on the judgement line.
      const rawY = judgementY - distance(note.beat) * pixelsPerBeat;
      const visual = chartVisual?.(rawY, rect, note);
      const y = resolveDrawY(drawWindow, visual?.y ?? rawY, judgementY);
      const alpha = constantAlpha * (visual?.alpha ?? 1) * resolveDummyNoteAlpha(note);
      if (alpha <= 0) continue;

      if (isLongNote) {
        // beatoraja keeps a long note while its end is ahead (the frame carries no end time, so its beat stands in).
        if (scrolling && note.endBeat! < drawWindow.currentBeat) continue;
        // A long note keeps its lane geometry: only CHANGE-HS moves its tail, and its head's HIDDEN opacity applies.
        const endBeat = resolveFreeZoneEndBeat(notes, noteIndex)!;
        if (note.beat >= cutBeat) continue;
        const rawEndY = judgementY - distance(Math.min(endBeat, cutBeat)) * pixelsPerBeat;
        const yEnd = resolveDrawY(drawWindow, chartVisual?.(rawEndY, rect, note).y ?? rawEndY, judgementY);
        // Under beatoraja's rules a tail below the stage bottom has nothing left to draw (LR2's hold it on the line).
        if (yEnd > drawBottom) continue;
        // Cull when the entire LN has scrolled past the top of the lane. Both head AND
        // tail must be off the top edge — if the tail is still on-screen but the head
        // has just slipped past, we want to keep drawing the part that's still visible.
        if (y < rect.y - TAP_LEAD_IN_PX && yEnd < rect.y - TAP_LEAD_IN_PX) continue;
        // The head sits on the judgement line once it has passed: LR2 caps its position there, and under beatoraja's
        // window a head whose time has passed sits on the line, and a long note whose tail does not sit above its head is
        // skipped, as in `LaneRenderer`.
        const headY = scrolling && note.seconds < drawWindow.nowSeconds ? judgementY : y;
        if (scrolling && yEnd >= headY) continue;
        const yStartClipped = Math.min(headY, drawBottom);
        if (isZoneColumn(note)) {
          // A FREE ZONE is a band on its side's scratch lane, not a long note.
          drawFreeZoneBand(this.zoneLayer, rect.x, rect.w, yEnd, yStartClipped, alpha);
          continue;
        }
        // "Held" = THIS specific LN is the one currently being judged on its lane.
        // `isLaneLNHeld(channel)` is a channel-level flag (true while ANY LN on the lane is in
        // its active judgement window), so a future, not-yet-judged LN on the same lane
        // would also satisfy it.  Pair it with `note.judged` — engine flips this to `true`
        // ONLY for the LN whose head has been judged (mirrors upstream's `state.processing`
        // pointer in `JudgeManager`, which holds the specific `LongNote` pair currently
        // resolving).  Result: only the judged LN gets the held / glow sprite; unrelated
        // LNs further down the lane render their unheld variant. User-reported symptom:
        // un-judged LNs on the same lane glowed alongside the currently-judged one.
        const isThisNoteBeingJudged = note.judged;
        const heldChannel = isLaneLNHeld !== undefined ? isLaneLNHeld(note.channel) : true;
        const held = isThisNoteBeingJudged && heldChannel;
        const r = this.paintLongNote(
          usedG,
          usedS,
          usedT,
          rect,
          lane,
          yEnd,
          yStartClipped,
          held,
          isThisNoteBeingJudged ? state.hellCharge?.(note.channel, note.beat) : undefined,
          note.longNoteMode,
          alpha,
          endBeat > cutBeat,
        );
        usedG = r.g;
        usedS = r.s;
        usedT = r.t;
        continue;
      }

      // Tap notes draw from a small lead-in margin above the lane top down to the draw bottom: the judgement line (LR2's
      // rules hold a passed note there), or under beatoraja's rules the stage bottom while the note's time is ahead.
      if (y < rect.y - TAP_LEAD_IN_PX || y > drawBottom) continue;
      if (scrolling && !isDrawnAtTime(drawWindow, note.seconds)) continue;
      const scaledRect = (xOffset: number): BeatorajaNoteRect =>
        visual === undefined || (visual.scale === 1 && xOffset === 0)
          ? rect
          : { ...rect, x: rect.x + (rect.w - rect.w * visual.scale) / 2 + xOffset, w: rect.w * visual.scale };
      // CLONE afterimages first, so the note paints over them; STAR and SPIN apply to both (#931).
      for (const clone of note.mine ? [] : (visual?.clones ?? [])) {
        if (clone.y < rect.y - TAP_LEAD_IN_PX || clone.y > judgementY) continue;
        const c = this.paintTapNote(
          usedG,
          usedS,
          scaledRect(clone.xOffset),
          lane,
          note,
          clone.y,
          alpha * clone.alpha,
          visual?.scale,
          visual,
        );
        usedG = c.g;
        usedS = c.s;
      }
      const r = this.paintTapNote(
        usedG,
        usedS,
        scaledRect(visual?.xOffset ?? 0),
        lane,
        note,
        y,
        alpha,
        visual?.scale,
        visual,
      );
      usedG = r.g;
      usedS = r.s;
    }
    if (falling) {
      const r = this.paintFallingNotes(usedG, usedS, frame, rects, { judgementY, laneTopY, scrolling }, state);
      usedG = r.g;
      usedS = r.s;
    }

    this.shrinkPoolsTo(usedG, usedS, usedT);
  }

  /** Marks the keysound objects no judgment reads, for inspection, on a layer of their own behind the skin's notes. */
  private paintInvisibleNotes(
    frame: BeatorajaNoteClock,
    rects: readonly BeatorajaNoteRect[],
    place: { readonly drawWindow: NoteDrawWindow; readonly drawBottom: number; readonly toY: (beat: number) => number },
    constant: ConstantVisibility | undefined,
  ): void {
    const { drawWindow, drawBottom, toY } = place;
    const notes = frame.invisibleNotes ?? [];
    const first = findFirstIndexAtOrAfter(notes, drawWindow.currentBeat, (note) => note.beat);
    for (let i = first; i < notes.length; i += 1) {
      const note = notes[i]!;
      if (isPastDrawWindow(drawWindow, note.beat)) break;
      if (note.conditionalHidden === true || !isDrawnAtTime(drawWindow, note.seconds)) continue;
      const lane = resolveBeatorajaNoteLane(note.channel, this.variant, this.footPedal);
      const rect = lane === undefined ? undefined : rects[lane];
      if (rect === undefined) continue;
      const y = toY(note.beat);
      if (y < rect.y - TAP_LEAD_IN_PX || y > drawBottom) continue;
      const alpha = constant === undefined ? 1 : resolveConstantAlpha(note.seconds, frame.currentSeconds, constant);
      if (alpha <= 0) continue;
      const { offset, anchored } = this.fit;
      const { x: dx, y: dy, w: dw } = anchored === true ? offset : PLAIN_NOTE_FIT.offset;
      this.invisibleLayer
        .rect(rect.x + dx + 2, y - dy - 4, Math.max(4, rect.w + dw - 4), 4)
        .fill({ color: 0x33dd66, alpha: 0.7 * alpha });
      this.invisibleLayer.visible = true;
    }
  }

  /** What the frame's offsets and beat do to every note. */
  private resolveFit(frame: BeatorajaNoteClock, state: BeatorajaNoteFrameState): BeatorajaNoteFit {
    const { x, y } = this.noteSection.expansionRate;
    const resolveOffset = state.context?.resolveOffset;
    const { offsetCenter } = this;
    const anchored = offsetCenter !== undefined;
    let { offset } = PLAIN_NOTE_FIT;
    if (this.offsetIds.length > 0 && resolveOffset !== undefined) {
      const sum = combineBeatorajaOffsets(this.offsetIds, resolveOffset);
      // Without an `offsetcenter` a note keeps its bottom left corner, unlike the other destinations' middle.
      offset = anchored ? { ...beatorajaOffsetShift({ relative: false, offsetCenter }, sum), w: sum.w, h: sum.h } : sum;
    }
    if ((x === 100 && y === 100) || state.barLines === undefined || state.context === undefined) {
      return offset === PLAIN_NOTE_FIT.offset ? PLAIN_NOTE_FIT : { offset, pulse: PLAIN_NOTE_FIT.pulse, anchored };
    }
    const elapsed = this.quarterClock.follow(state.barLines, frame.currentBeat, state.context.nowMs);
    const grown = elapsed === undefined ? 0 : beatorajaNotePulse(elapsed);
    return { offset, pulse: { x: 1 + (x / 100 - 1) * grown, y: 1 + (y / 100 - 1) * grown }, anchored };
  }

  /**
   * The missed notes under a skin whose `note.dst2` lets them fall (9 KEY's POOR notes): each stays on the line until
   * its late window has ended, then falls below it at the speed of hi-speed 1 until it reaches `dst2`. The skin's
   * offsets reach it only under an `offsetcenter`.
   */
  private paintFallingNotes(
    usedG: number,
    usedS: number,
    frame: BeatorajaNoteClock,
    rects: ReadonlyArray<BeatorajaNoteRect>,
    lane: { readonly judgementY: number; readonly laneTopY: number; readonly scrolling: boolean },
    { beatAtSeconds, fallAfterMs = 0 }: BeatorajaNoteFrameState,
  ): { g: number; s: number } {
    let g = usedG;
    let s = usedS;
    if (beatAtSeconds === undefined) return { g, s };
    const { notes, currentSeconds } = frame;
    const laneHeight = Math.max(0, lane.judgementY - lane.laneTopY);
    const limit = beatorajaNoteFallLimit(this.noteSection.dst2!, {
      lineY: lane.judgementY,
      laneHeight: rects[0]!.h,
      canvasHeight: this.canvasHeight,
    });
    const nowBeat = beatAtSeconds(currentSeconds);
    const fit = this.fit.anchored === true ? this.fit : { ...PLAIN_NOTE_FIT, pulse: this.fit.pulse };
    for (let i = findFirstIndexAtOrAfter(notes, currentSeconds, (note) => note.seconds) - 1; i >= 0; i -= 1) {
      const note = notes[i]!;
      const fall = beatorajaNoteFall(laneHeight, nowBeat - beatAtSeconds(note.seconds + fallAfterMs / 1000));
      if (fall > limit) break;
      if (note.endBeat !== undefined || note.conditionalHidden === true) continue;
      // LR2's rules already hold a note no judgment has come for on the line.
      if (note.judged ? !this.missedNotes.has(note) : !lane.scrolling) continue;
      const index = resolveBeatorajaNoteLane(note.channel, this.variant, this.footPedal);
      const rect = index === undefined ? undefined : rects[index];
      if (rect === undefined) continue;
      const r = this.paintTapNote(g, s, rect, index!, note, lane.judgementY + fall, resolveDummyNoteAlpha(note), 1, {
        plain: true,
        rotation: 0,
        fit,
      });
      g = r.g;
      s = r.s;
    }
    return { g, s };
  }

  /** Whether LR2's rules no longer draw `note`. */
  private isGone(drawWindow: NoteDrawWindow, note: PlayerUIFrameNote): boolean {
    return this.goneDrawObjects.isGone(drawWindow, note, this.autoplay || isZoneColumn(note));
  }

  /**
   * Under LR2's drawing rules, moves {@link drawCursor} past the notes gone by this frame and returns where the walk
   * starts; 0 otherwise.
   */
  private advanceLR2DrawCursor(
    frame: BeatorajaNoteClock,
    drawWindow: NoteDrawWindow,
    notes: readonly PlayerUIFrameNote[],
  ): number {
    if (drawWindow.rules !== 'lr2') {
      this.drawCursor = undefined;
      return 0;
    }
    let cursor = this.drawCursor;
    if (!cursor || cursor.notes !== notes || frame.currentSeconds < cursor.seconds) {
      cursor = { notes, seconds: frame.currentSeconds, index: 0 };
    }
    cursor.index = advanceDrawCursor(notes, cursor.index, (note) => this.isGone(drawWindow, note));
    cursor.seconds = frame.currentSeconds;
    this.drawCursor = cursor;
    return cursor.index;
  }

  dispose(): void {
    if (!this.container.destroyed) {
      this.container.destroy({ children: true, context: true });
    }
    this.graphicsPool.length = 0;
    this.spritePool.length = 0;
    this.bodyPool.length = 0;
    this.laneImages.clear();
    this.context = undefined;
    this.noteSources = undefined;
  }

  /**
   * Bounds of the lane area for the current frame's active op set, surfaced for sibling layers
   * (marker layer, key-bomb layer, etc.) that need to scroll-align with notes. Returns
   * `undefined` when no lane block matched — the caller should fall back to skin-canvas defaults.
   */
  getLaneBounds(activeOps: ReadonlySet<number>, withLift = true): { topY: number; bottomY: number } | undefined {
    const rects = this.resolveLaneRects(activeOps);
    if (rects.length === 0) return undefined;
    let top = Number.POSITIVE_INFINITY;
    let bottom = 0;
    for (const rect of rects) {
      if (rect.y < top) top = rect.y;
      if (rect.y + rect.h > bottom) bottom = rect.y + rect.h;
    }
    if (!Number.isFinite(top)) return undefined;
    return { topY: top, bottomY: withLift ? this.resolveJudgementY(rects) : (this.judgementYOverride ?? bottom) };
  }

  /** The active lane rectangles used by notes, for information placed on their cover edges. */
  getDisplayAreaLanes(activeOps: ReadonlySet<number>, channels: readonly string[]) {
    const rects = this.resolveLaneRects(activeOps);
    return channels.flatMap((channel) => {
      const index = resolveBeatorajaNoteLane(channel, this.variant, this.footPedal);
      const rect = index === undefined ? undefined : rects[index];
      return rect
        ? [
            {
              side: resolveLaneSide(channel, this.variant, this.footPedal?.channel),
              x: rect.x,
              w: rect.w,
              top: rect.y,
              bottom: this.judgementYOverride ?? rect.y + rect.h,
            },
          ]
        : [];
    });
  }

  // ─── Internals ────────────────────────────────────────────────────────────────────────────────

  private resolveLaneRects(activeOps: ReadonlySet<number>): ReadonlyArray<BeatorajaNoteRect> {
    // The caller passes the same mutated-in-place `activeOps` Set every frame, so the cache is keyed on the block it
    // selects: a lift / alternate-layout op toggling mid-play swaps the geometry, and every other frame reuses it.
    const blockIndex = resolveBeatorajaNoteDstBlockIndex(this.noteSection, activeOps);
    if (blockIndex === this.cachedBlockIndex) return this.cachedRects;
    // beatoraja's `note.dst[]` rects are in libGDX Y-UP coordinates (origin at canvas bottom-
    // left). Flip each rect once on resolve so the rest of the layer (judgement-Y, getLaneBounds,
    // per-frame scroll math) can treat lane rects as ordinary Pixi Y-DOWN screen rects.
    const raw = blockIndex < 0 ? [] : this.noteSection.dst[blockIndex]!.rects;
    const rects = raw.map((rect) => flipRectToPixi(rect, this.canvasHeight));
    const genericCount = resolveGenericBmsonKeyCount(`${this.variant}keys`);
    this.cachedRects = genericCount === undefined ? rects : createGenericLaneRects(rects, genericCount);
    this.cachedBlockIndex = blockIndex;
    return this.cachedRects;
  }

  private resolveJudgementY(rects: ReadonlyArray<BeatorajaNoteRect>): number {
    let bottom = this.judgementYOverride ?? 0;
    if (this.judgementYOverride === undefined) for (const rect of rects) bottom = Math.max(bottom, rect.y + rect.h);
    return bottom - Math.max(0, bottom - this.resolveLaneTopY(rects)) * this.lift;
  }

  /**
   * Lane top edge in Pixi-Y coords across the active rect set. Mirrors upstream's
   * `hu = lanes[0].region.y + lanes[0].region.height` (`LaneRenderer.java:274`) — the
   * spawn line — but expressed in Pixi terms (smallest `rect.y` = topmost edge after the
   * Y-flip). Used together with `resolveJudgementY` to derive the per-beat scroll distance
   * via {@link beatorajaPixelsPerBeat} (= upstream's `rxhs / 4`).
   */
  private resolveLaneTopY(rects: ReadonlyArray<BeatorajaNoteRect>): number {
    let top = Number.POSITIVE_INFINITY;
    for (const rect of rects) top = Math.min(top, rect.y);
    return Number.isFinite(top) ? top : 0;
  }

  /**
   * The cell a lane's image shows this frame: the one its timer and cycle are at (`SkinSourceImage.getImage`). Returns
   * `undefined` when the skin declares no image for the slot or its texture cannot be bound.
   */
  private resolveLaneSprite(imageId: BeatorajaImageId | undefined, inverted = false): LaneSprite | undefined {
    const image = this.resolveLaneImage(imageId, inverted);
    if (image === undefined) return undefined;
    const { element, cells, cellH } = image;
    const index =
      element.cycle > 0 && this.context !== undefined
        ? imageFrameAt(element, sourceAnimationElapsed(element, this.context))
        : 0;
    cells[index] ??= createCroppedBeatorajaTexture(image.texture, imageFrameRect(element, index)) ?? null;
    const texture = cells[index];
    return texture === null || texture === undefined ? undefined : { texture, cellH };
  }

  private resolveLaneImage(imageId: BeatorajaImageId | undefined, inverted: boolean): LaneImage | undefined {
    if (this.variant.startsWith('generic-') || imageId === undefined || imageId === '') return undefined;
    const cacheKey = inverted ? `\u0000inverted:${imageId}` : imageId;
    if (this.laneImages.has(cacheKey)) return this.laneImages.get(cacheKey);
    // The note section reads its ids as text, and an image may carry a number.
    const declared = this.images.get(imageId) ?? this.images.get(Number(imageId));
    const loadedTexture = declared === undefined ? undefined : this.textures.get(declared.src);
    // An inverted image that cannot be made yet is not cached, so a later frame tries again.
    const texture = inverted ? resolveInvertedTexture(loadedTexture) : loadedTexture;
    if (declared === undefined || texture === undefined) {
      if (declared === undefined || !inverted) this.laneImages.set(cacheKey, undefined);
      return undefined;
    }
    const element = withNaturalSourceSize(declared, texture);
    const image: LaneImage = { element, texture, cellH: imageFrameRect(element, 0).h, cells: [] };
    this.laneImages.set(cacheKey, image);
    return image;
  }

  /**
   * How tall the notes of a lane are, mines and long-note ends included: the skin's `note.size`, else the height of the
   * lane's note image. `undefined` where neither is there.
   */
  private noteHeight(lane: number): number | undefined {
    const { size, note } = this.noteSection;
    return lane < size.length ? size[lane] : this.resolveLaneImage(note[lane], false)?.cellH;
  }

  private paintTapNote(
    usedG: number,
    usedS: number,
    rect: BeatorajaNoteRect,
    lane: number,
    note: PlayerUIFrameNote,
    y: number,
    alpha: number,
    /** CRAZY size: the cell height follows the rect's width scale. */
    scale = 1,
    /**
     * STAR's colour and SPIN's rotation (#931); a mine keeps its own colour. `plain` never draws it as processed, and
     * `fit` stands in for the frame's.
     */
    style?: {
      readonly tint?: number;
      readonly rotation: number;
      readonly plain?: boolean;
      readonly fit?: BeatorajaNoteFit;
    },
  ): { g: number; s: number } {
    // A processed note takes the skin's processed image; a skin without one keeps the note, dimmed.
    const processed = this.markProcessedNotes && !note.mine && note.judged === true && style?.plain !== true;
    const processedId = processed ? this.noteSection.processed[lane] : undefined;
    const processedSprite = processedId !== undefined ? this.resolveLaneSprite(processedId) : undefined;
    if (processed && processedSprite === undefined) alpha *= PROCESSED_NOTE_ALPHA;
    const potion = note.mine === true && note.potion === true;
    const potionId = potion ? this.noteSection.potion[lane] : undefined;
    const imageId = note.mine ? this.noteSection.mine[lane] : this.noteSection.note[lane];
    // A KaleidBeat potion takes the note set's `potion` image, else the mine image inverted.
    const cropped =
      processedSprite ??
      (potion
        ? (this.resolveLaneSprite(potionId) ?? this.resolveLaneSprite(imageId, true))
        : this.resolveLaneSprite(imageId));
    if (cropped !== undefined) {
      const sprite = this.acquireSprite(usedS);
      sprite.texture = cropped.texture;
      // The width is the lane's and the height the note's own, whatever the image's aspect: the default skin's note
      // images are 12 px tall and 21 / 27 / 46 px wide on lanes of 40 / 50 / 70 px.
      const height = (this.noteHeight(lane) ?? cropped.cellH) * scale;
      const box = placeBeatorajaNote(rect, y, height, style?.fit ?? this.fit);
      sprite.x = box.x;
      sprite.y = box.bottom - box.h;
      sprite.width = box.w;
      sprite.height = box.h;
      sprite.tint = note.mine ? 0xffffff : (style?.tint ?? 0xffffff);
      sprite.alpha = alpha;
      // SPIN turns a note about its centre; `acquireSprite` stands a reused sprite straight again.
      const rotation = note.mine ? 0 : (style?.rotation ?? 0);
      if (rotation !== 0) {
        sprite.anchor.set(0.5);
        sprite.x += box.w / 2;
        sprite.y += box.h / 2;
        sprite.rotation = rotation;
      }
      return { g: usedG, s: usedS + 1 };
    }
    // Fallback Graphics — the skin didn't ship a per-lane sprite for this slot or the cell-crop
    // failed. Better than silent blanks.
    const color = note.mine ? FALLBACK_COLOR_BY_KEY.red! : this.fallbackColorForLane(lane);
    const g = this.acquireGraphics(usedG);
    g.clear();
    g.alpha = alpha;
    g.tint = note.mine ? 0xffffff : (style?.tint ?? 0xffffff);
    g.rect(rect.x, y - 6, rect.w, 12).fill({ color });
    return { g: usedG + 1, s: usedS };
  }

  private paintLongNote(
    usedG: number,
    usedS: number,
    usedT: number,
    rect: BeatorajaNoteRect,
    lane: number,
    yEnd: number,
    yStart: number,
    /**
     * `true` when the player is actively holding this LN's lane (the play bridge's
     * `isLaneLNHeld` returned true for the note's channel). Drives held-vs-unheld body
     * sprite switching:
     *
     *   - `lnBodyHeld`   → painted while the player is holding (matches beatoraja's
     *     `lns[2]` slot). Modern-mode authoring uses this for the "active" variant.
     *   - `lnBodyUnheld` → painted while the player is NOT holding (matches `lns[3]`).
     *     Modern-mode "neutral" body shown before / after the press window.
     *
     * Legacy-mode skins resolve both slots to the same sprite, so the held flag has no
     * visible effect there — preserves the prior behavior on the 3 reference skins.
     */
    held: boolean,
    /** Whether a hell charge note past its head gains or drains the gauge, for its own two bodies. */
    passing: 'gaining' | 'draining' | undefined,
    /**
     * LN authoring mode (`1` = LN, `2` = CN, `3` = HCN). Drives top-cap presence per
     * upstream `LaneRenderer.drawLongNote` (`LaneRenderer.java:671-697`):
     *
     *   - mode 2 (CN) / mode 3 (HCN): top cap uses `lnend[lane]` — upstream's
     *     `longImage[0]` slot (= `lne-*` on `play5.json`, the LN's future-side cap).
     *   - mode 1 (LN): upstream's LN branch (lines 691-697) deliberately skips
     *     `longImage[0]`; LN body simply terminates at its top edge without an end cap.
     *     The head's tap-note painting happens through the regular `note[]` path on
     *     the engine side (the BMS LN's head ChannelNote is treated as a normal tap
     *     for the purpose of head visualization).
     *   - `undefined`: defensive default — treat like mode 2/3 so any host that hasn't
     *     wired `longNoteMode` through the frame keeps the both-caps layout.
     */
    longNoteMode: 1 | 2 | 3 | 4 | undefined,
    /** Visual CONSTANT's opacity of the long note's head timeline (1 without CONSTANT). */
    alpha: number,
    /** Whether Visual CONSTANT cuts the body before the note's end, whose cap is not drawn then. */
    cut: boolean,
  ): { g: number; s: number; t: number } {
    // **upstream skin-spec convention** (`JsonPlaySkinObjectLoader.java:48-49` is the
    // ground truth):
    //
    //     lns[0] = getNoteTexture(sk.note.lnend, p);    // longImage[0] = lnend
    //     lns[1] = getNoteTexture(sk.note.lnstart, p);  // longImage[1] = lnstart
    //
    // And `LaneRenderer.drawLongNote` (Y-UP) does:
    //
    //     sprite.draw(longImage[0], x, y, width, scale);             // lnend at LN TOP
    //     sprite.draw(longImage[1], x, y - height, width, scale);    // lnstart at LN BOTTOM
    //
    // Translated to Pixi Y-DOWN, where `yStart` is the judgement-line side (screen
    // bottom = head time = LN bottom in Y-UP) and `yEnd` is the future side (screen
    // top = tail time = LN top in Y-UP):
    //
    //   - **`yStart` (screen bottom, head time)** ← `lnstart[lane]` (always drawn)
    //   - **`yEnd`   (screen top, tail time)**    ← `lnend[lane]` (CN/HCN only; LN
    //                                                  mode skips this cap, matching
    //                                                  upstream's `LaneRenderer.java:691-697`
    //                                                  which omits `longImage[0]`)
    //
    // The skin-author naming aligns with the LN's TIME order:
    //   - `lnstart` = LN's time-FIRST end (the side that hits the judgement line first)
    //   - `lnend`   = LN's time-LAST end (the side the player releases last)
    //
    // Full `longImage[]` slot layout (`JsonPlaySkinObjectLoader.java:48-69`):
    //
    //     lns[0] = lnend / lns[1] = lnstart    // CN/LN caps
    //     lns[2] / lns[3] = LN body (held / unheld)
    //     lns[4] = hcnend / lns[5] = hcnstart  // HCN-specific caps
    //     lns[6] / lns[7] = HCN body (held / unheld)
    //     lns[8..9] = HCN gain/drain body
    //
    // And `LaneRenderer.drawLongNote` branches by mode:
    //   - LN  (line 691-697): body + lnstart at LN bottom; NO top cap.
    //   - CN  (line 684-690): body + lnend at LN top + lnstart at LN bottom.
    //   - HCN (line 673-683): HCN body + hcnend at LN top + hcnstart at LN bottom.
    //
    // Pre-fix the renderer used `lnstart` / `lnend` / `lnBodyHeld` / `lnBodyUnheld` for
    // ALL three modes including HCN, ignoring the dedicated `hcnstart` / `hcnend` /
    // `hcnBody*` slots. ModernChic / GdbG / play9.json all author distinct `hcn*`
    // sprites for HCN charts, so HCN LNs rendered with the wrong art. Routing mode 3
    // to the `hcn*` field set restores the upstream-faithful visual.
    // A KaleidBeat HLN (4) ticks like an HCN and has no judged end: the HCN body, the LN's missing top cap.
    const isHCN = longNoteMode === 3 || longNoteMode === 4;
    const bottomCapId = isHCN ? this.noteSection.hcnstart[lane] : this.noteSection.lnstart[lane];
    const topCapId =
      cut || longNoteMode === 1 || longNoteMode === 4
        ? undefined
        : isHCN
          ? this.noteSection.hcnend[lane]
          : this.noteSection.lnend[lane];
    const bottomCrop = this.resolveLaneSprite(bottomCapId);
    const topCrop = topCapId !== undefined ? this.resolveLaneSprite(topCapId) : undefined;
    const bodyCrop = this.resolveBodySprite(lane, isHCN, held, passing);
    if (bottomCrop === undefined || bodyCrop === undefined) {
      // Fall back to colored rectangles when the bottom cap or body sprite is missing.
      // (Top cap is allowed to be missing — that's the legitimate LN-mode case where
      // upstream itself doesn't draw a top cap.)
      const color = this.fallbackColorForLane(lane);
      const g = this.acquireGraphics(usedG);
      g.clear();
      g.alpha = alpha;
      g.rect(rect.x + 4, yEnd, rect.w - 8, yStart - yEnd).fill({ color, alpha: 0.6 });
      g.rect(rect.x, yStart - 6, rect.w, 12).fill({ color });
      if (!cut) g.rect(rect.x, yEnd - 6, rect.w, 12).fill({ color });
      return { g: usedG + 1, s: usedS, t: usedT };
    }
    // The head sits as a tap note does, the ends are as tall as one, and the end lies the note's length above the head
    // (`LaneRenderer.drawLongNote`). The body is one image, stretched from the lower cap's top up to the end, where the
    // upper cap stands on it. Upstream draws the body, the upper cap, then the lower one: a note shorter than its caps
    // shows the end at the judgement line, so the upper cap is acquired first.
    const box = placeBeatorajaNote(rect, yStart, this.noteHeight(lane) ?? bottomCrop.cellH, this.fit);
    const endY = box.bottom - (yStart - yEnd);
    const body = this.acquireBody(usedT);
    body.texture = bodyCrop.texture;
    body.x = box.x;
    body.y = endY;
    body.width = box.w;
    body.height = Math.max(0, box.bottom - box.h - endY);
    body.alpha = alpha;

    let spritesUsed = 0;
    for (const [cap, bottom] of [
      [topCrop, endY],
      [bottomCrop, box.bottom],
    ] as const) {
      if (cap === undefined) continue;
      const sprite = this.acquireSprite(usedS + spritesUsed);
      sprite.texture = cap.texture;
      sprite.x = box.x;
      sprite.y = bottom - box.h;
      sprite.width = box.w;
      sprite.height = box.h;
      sprite.tint = 0xffffff;
      sprite.alpha = alpha;
      spritesUsed += 1;
    }

    return { g: usedG, s: usedS + spritesUsed, t: usedT + 1 };
  }

  /**
   * The image of a long note's body: the held or unheld one, and for a hell charge note past its head the one for what
   * it does to the gauge ({@link resolveBeatorajaHCNBody}). A skin without the image keeps the nearest one it has.
   */
  private resolveBodySprite(
    lane: number,
    isHCN: boolean,
    held: boolean,
    passing: 'gaining' | 'draining' | undefined,
  ): LaneSprite | undefined {
    const section = this.noteSection;
    if (!isHCN) {
      const [first, second] = held
        ? [section.lnBodyHeld, section.lnBodyUnheld]
        : [section.lnBodyUnheld, section.lnBodyHeld];
      return this.resolveLaneSprite(first[lane]) ?? this.resolveLaneSprite(second[lane]);
    }
    const images = {
      held: section.hcnBodyHeld,
      unheld: section.hcnBodyUnheld,
      reactive: section.hcnBodyReactive,
      miss: section.hcnBodyMiss,
    };
    return (
      this.resolveLaneSprite(images[resolveBeatorajaHCNBody(held, passing)][lane]) ??
      this.resolveLaneSprite(images[held ? 'held' : 'unheld'][lane]) ??
      this.resolveLaneSprite(images[held ? 'unheld' : 'held'][lane])
    );
  }

  private fallbackColorForLane(lane: number): number {
    if (this.variant.startsWith('generic-')) return PALETTE_COLOR.white!;
    if (this.variant === '24' || this.variant === '48') {
      const sideLane = lane % KEYBOARD_SKIN_SIDE_LANES;
      // The wheel takes the scratch red, like the skins' own `note-su` / `note-sd` art.
      if (sideLane >= KEYBOARD_SKIN_SIDE_KEYS) return PALETTE_COLOR.red!;
      const key = KEYBOARD_KEY_PALETTE[sideLane % KEYBOARD_KEY_PALETTE.length] ?? 'white';
      return PALETTE_COLOR[key] ?? PALETTE_COLOR.white!;
    }
    const palette = this.variant === '9' ? POP_KEY_PALETTE : SEVEN_KEY_PALETTE;
    const sided = this.variant === '10' || this.variant === '14' ? lane % 8 : lane;
    const key = palette[sided] ?? 'white';
    return PALETTE_COLOR[key] ?? PALETTE_COLOR.white!;
  }

  private acquireGraphics(index: number): Graphics {
    let g = this.graphicsPool[index];
    if (g === undefined) {
      g = new Graphics();
      this.graphicsPool.push(g);
      // Graphics nodes are used as note-shape fallbacks (e.g. LN body fill when a sprite
      // is missing AND for tap notes). Mount to `noteLayer` so they share the front-tier
      // with tap-note sprites; LN bodies live behind on `bodyLayer`.
      this.noteLayer.addChild(g);
    } else {
      g.visible = true;
    }
    return g;
  }

  private acquireSprite(index: number): Sprite {
    let s = this.spritePool[index];
    if (s === undefined) {
      s = new Sprite();
      this.spritePool.push(s);
      // Tap notes, LN start caps, and LN end caps all share this pool — mount to the
      // front-tier `noteLayer` so they sit on top of LN bodies.
      this.noteLayer.addChild(s);
    } else {
      s.visible = true;
      // A tap note SPIN turned last frame may come back as a long-note cap: stand it straight (#931).
      if (s.rotation !== 0) {
        s.rotation = 0;
        s.anchor.set(0);
      }
    }
    return s;
  }

  private acquireBody(index: number): Sprite {
    let body = this.bodyPool[index];
    if (body === undefined) {
      body = new Sprite();
      this.bodyPool.push(body);
      // Bodies live on the back-tier `bodyLayer`, so caps + tap notes (mounted to `noteLayer`) always render on top
      // regardless of frame-to-frame pool-index churn.
      this.bodyLayer.addChild(body);
    } else body.visible = true;
    return body;
  }

  private shrinkPoolsTo(usedG: number, usedS: number, usedT: number): void {
    for (let i = usedG; i < this.graphicsPool.length; i += 1) this.graphicsPool[i]!.visible = false;
    for (let i = usedS; i < this.spritePool.length; i += 1) this.spritePool[i]!.visible = false;
    for (let i = usedT; i < this.bodyPool.length; i += 1) this.bodyPool[i]!.visible = false;
  }

  private releaseAll(): void {
    for (const g of this.graphicsPool) g.visible = false;
    for (const s of this.spritePool) s.visible = false;
    for (const body of this.bodyPool) body.visible = false;
  }
}

/**
 * Whether a note is a FREE ZONE column. It is never judged itself, so it goes once its end has passed, as a note of an auto
 * lane does.
 */
function isZoneColumn(note: PlayerUIFrameNote): boolean {
  return isFreeZoneNote(note as { freeZone?: true; judgedZone?: true });
}
