/**
 * The LR2 timers of the play screen, as the LR2 play view keeps them: each timer an LR2 skin's `#DST_*` and `#SRC_*`
 * entries count from, with when it started on the play clock (`PlayfieldRuntime.playClock`). The view starts and stops
 * them from the play's moments (`PlayFrame.events`, through `resolveLR2PlayTimers`). As in LR2, a timer runs on once
 * its animation has played: the skin's `loop` says whether the element goes, stays or repeats. The key-on bank
 * (100-119) is the play's own key beams: the session keeps them by channel (`PlayfieldRuntime.keyBeamStartedAt`), and
 * the timers map each lit channel onto its key-on timer (`resolveLR2LaneTimer('key-on', …)`).
 *
 * The LR2 timer ids and the lane index stay here and in the LR2 view: the session and the shared playfield go by
 * channel.
 */

import { resolveBeatorajaScoreTimers, type BeatorajaScoreTimerInput } from '@be-music/skin-beatoraja/scene';
import type { LR2JudgeRegion, LR2Skin } from '@be-music/skin-lr2';
import { LR2_LANE_TIMER_BANK_SIZE, LR2_TIMER } from '@be-music/skin-lr2/ids';
import {
  resolveLR2LaneTimer,
  resolveLR2PlayTimers,
  type LR2Lane,
  type LR2LaneTimerBank,
  type LR2TimerUpdate,
} from '@be-music/skin-lr2/state';
import { resolveSideRelativeLaneIndex } from '@be-music/player-engine/lanes';
import type { ChartPlayVariant, PlaySide } from '@be-music/chart-model';
import { describeGauge, gaugePercent, type JudgmentKind } from '@be-music/player-engine/ruleset';
import type { PlayerGaugeSummary } from '@be-music/player-engine/signals';
import { resolvePedalSkinLane } from '../../chart/pedal-lane.ts';
import { resolveScratchSideSlot } from '../../chart/scratch-side.ts';
import { KEY_ON_FADE_OUT_MS } from '../../stage/design.ts';
import type { PlayViewEvent } from '../types.ts';
import { countLR2JudgeRegions, resolveBeatorajaJudgeTimers, resolveLR2JudgeRegion } from './judge-regions.ts';
import { computeBombDurationsMs, computeKeyOnFadeDurationsMs, computeLNHoldDurationsMs } from './play-hud.ts';

/**
 * How long a bomb (timers 50-69) lasts on a lane the skin draws no bomb animation for: the 150 ms of the LR2 default
 * 7-keys skin's bomb cycle. A skin's own span is the longest keyframe time of its elements on that timer.
 */
export const LR2_BOMB_FALLBACK_MS = 150;

type LR2StartGauge = Readonly<Pick<PlayerGaugeSummary, 'type' | 'current' | 'max'>>;

/** What the timers read of the running play (`PlayfieldRuntime`'s members of these names). */
export interface LR2PlayTimerSource {
  readonly chart: unknown;
  readonly chartPlayVariant: ChartPlayVariant;
  readonly footPedalChannel?: string;
  readonly disposed: boolean;
  /**
   * The key beams the session keeps by channel, and the fades it started: the key-on bank (100-119) read through each
   * channel's key-on timer. The timers retire them as they draw.
   */
  readonly keyBeamStartedAt: Map<string, number>;
  readonly keyBeamFadeStartedAt: Map<string, number>;
  playClock(): number;
  isIntroPlaying(): boolean;
  currentBeat(seconds: number): number;
}

/** The view the timers run for, which has the play and the frame it draws. */
export interface LR2PlayTimerView {
  readonly play: LR2PlayTimerSource;
  readonly playFrame: LR2PlayTimerFrame;
}

/** What the timers read of the frame being drawn (`PlayFrame`'s members of these names). */
export interface LR2PlayTimerFrame {
  readonly seconds: number;
  readonly heldLanes: ReadonlySet<string>;
  /** The gauge of the play, which may be full before the first note. */
  readonly standing: { readonly gauge: LR2StartGauge };
  /** The 2P player of a two-player play: its gauge as a seek leaves it, and that the full combo is one side's. */
  readonly second?: { readonly state: { readonly gauge: number }; readonly gauge?: LR2StartGauge };
}

/** A player of the frame being drawn, for the timers no moment of the play starts ({@link LR2PlayTimers.follow}). */
export interface LR2PlayTimerPlayer {
  /** Whether every note of the chart is judged. */
  readonly notesDone: boolean;
  /** Whether the play is a full combo so far with every note judged. */
  readonly fullCombo: boolean;
  /** The gauge in percent, absent until the engine gives one. */
  readonly gauge?: number;
}

/**
 * Whether the full gauge's timer (44 / 45) runs from the play's start. LR2 goes by the gauge alone: it starts the timer
 * for HARD, DEATH, P-ATTACK and G-ATTACK, so a course stage entered below 100 % has it until its first judgment, and not
 * for a course's GROOVE and EASY, though they start full. Another ruleset's gauge goes by the LR2 gauge it is nearest
 * to. beatoraja, and LR2 for a recovery gauge, run it for a gauge at its top.
 */
function isFullFromStart(gauge: LR2StartGauge | undefined, dialect: LR2Skin['dialect'] | undefined): boolean {
  if (gauge === undefined) return false;
  const kind = describeGauge(gauge.type);
  if (dialect !== 'beatoraja' && kind?.survival === true) return kind.lr2 !== 'GROOVE' && kind.lr2 !== 'EASY';
  return gauge.current >= gauge.max;
}

/** The judgments a `#JUDGETIMER` counts, from 0 on. */
const BOMB_JUDGES: readonly JudgmentKind[] = ['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR'];

type TimerHandle = ReturnType<typeof setTimeout>;

/** The LR2 play screen's timers. See the module comment. */
export class LR2PlayTimers {
  private readonly view: LR2PlayTimerView;
  /** The timers the view started, by id, with their start on the play clock. */
  private readonly started = new Map<number, number>();
  /** The skin's spans per timer: the longest keyframe time of its elements on that timer. */
  private readonly keyOnFadeSpans = new Map<number, number>();
  private readonly keyOffTimers = new Set<number>();
  private readonly bombSpans = new Map<number, number>();
  private readonly lnHoldSpans = new Map<number, number>();
  /** The skin, whose `#INFORMATION` type and `#SCRATCHSIDE` say where some charts' lanes go. */
  private skin: LR2Skin | undefined;
  /** When each long-note hold timer (70-89) began fading after its release, on the play clock. */
  private readonly lnHoldFadeOutStart = new Map<number, number>();
  /** The players as the last frame showed them. */
  private players: Parameters<LR2PlayTimers['follow']>[0] | undefined;
  /** When each player's latest judgment since the play's start or its last seek was. */
  private readonly judgedAt = new Map<PlaySide, number>();
  private startInputTimeout: TimerHandle | undefined;
  private readonly lnHoldTimeouts = new Set<TimerHandle>();
  private disposed = false;

  /** Takes the view that draws the play: its play and its frame are other ones at each draw. */
  public constructor(view: LR2PlayTimerView) {
    this.view = view;
  }

  private get play(): LR2PlayTimerSource {
    return this.view.play;
  }

  /** The frame being drawn. */
  private get frame(): LR2PlayTimerFrame {
    return this.view.playFrame;
  }

  /**
   * Takes the skin's timer spans (the lengths of its key-beam, bomb and long-note hold animations) and the type it
   * numbers its lanes by.
   */
  public setSpans(skin: LR2Skin): void {
    this.skin = skin;
    this.keyOffTimers.clear();
    for (const image of [...skin.images, ...(skin.dialectElements?.imageSets ?? [])]) {
      const timer = image.destination.timer;
      if (timer >= LR2_TIMER.KEY_OFF_1P && timer < LR2_TIMER.KEY_OFF_2P + LR2_LANE_TIMER_BANK_SIZE) {
        this.keyOffTimers.add(timer);
      }
    }
    replace(this.keyOnFadeSpans, computeKeyOnFadeDurationsMs(skin));
    replace(this.bombSpans, computeBombDurationsMs(skin));
    replace(this.lnHoldSpans, computeLNHoldDurationsMs(skin));
  }

  /**
   * `channel`'s lane as LR2's lane timer banks address it: its index on its side and the play variant. A pedal chart's
   * lanes are the ones the skin draws its notes in (`resolvePedalSkinLane`), and so are a 5KEYS chart's on a skin with
   * seven keys (`resolveScratchSideSlot`).
   */
  public lane(channel: string): LR2Lane {
    const pedal = this.play.footPedalChannel;
    if (pedal !== undefined) {
      const lane = resolvePedalSkinLane(channel, pedal, this.skin?.informationType);
      return {
        channel: lane?.side === 2 ? '26' : channel,
        laneIndex: lane?.slot ?? -1,
        playVariant: lane?.layout ?? '14',
      };
    }
    const playVariant = this.play.chartPlayVariant;
    const slot = resolveSideRelativeLaneIndex(channel, playVariant);
    const side = channel.startsWith('2') ? 2 : 1;
    const laneIndex = this.skin === undefined ? slot : resolveScratchSideSlot(slot, side, playVariant, this.skin);
    return { channel, laneIndex, playVariant };
  }

  /** How many places the skin splits a player's judgments into ({@link countLR2JudgeRegions}). */
  public get judgeRegions(): number {
    return this.skin === undefined ? 1 : countLR2JudgeRegions(this.skin, this.play.chartPlayVariant);
  }

  /** The place that shows a judgment: its player's, or its lane's where the skin splits a player's judgments. */
  public judgeRegion(event: { readonly side: '1P' | '2P'; readonly channel?: string }): LR2JudgeRegion {
    const regions = this.judgeRegions;
    if (regions === 1 || event.channel === undefined) return event.side;
    return resolveLR2JudgeRegion(this.lane(event.channel).laneIndex, regions);
  }

  /** The LR2 timer of `channel`'s lane in a timer bank (`resolveLR2LaneTimer`). */
  public laneTimer(bank: LR2LaneTimerBank, channel: string): number | undefined {
    return resolveLR2LaneTimer(bank, this.lane(channel));
  }

  /** Starts and stops the timers a moment of the play changes. */
  public apply(update: LR2TimerUpdate): void {
    for (const timer of update.stop) this.started.delete(timer);
    for (const [timer, at] of update.start) this.started.set(timer, at);
  }

  /**
   * Starts and stops the timers `event` changes. `startInputMs` is the skin's `#STARTINPUT`: timer 1 starts that long
   * after the scene does (at once without one).
   */
  public handle(event: PlayViewEvent, startInputMs: number | undefined): void {
    switch (event.kind) {
      case 'scene-start':
        // Timer 0 at once and timer 1 after `#STARTINPUT`; timers 40 (READY) and 41 (play start) follow with their own
        // moments. Timer 2 (FADEOUT) starts only as the play ends normally, and timer 3 (FAILED) only as it fails, so the
        // LR2 default 7-keys shutters and FAILED plate (timer 3) paint on a failure alone.
        this.apply(resolveLR2PlayTimers({ kind: 'scene-start', at: event.atMs }));
        this.seedStartInput(event.atMs, startInputMs);
        return;
      case 'play-start':
        this.apply(resolveLR2PlayTimers({ kind: 'play-start', at: event.atMs }));
        if (isFullFromStart(this.frame.standing.gauge, this.skin?.dialect)) this.startFullGauge('1P', event.atMs);
        // The engine tells of the 2P gauge later (`follow`), unless this view takes over a play that has it.
        if (isFullFromStart(this.frame.second?.gauge, this.skin?.dialect)) this.startFullGauge('2P', event.atMs);
        return;
      case 'load-end':
      case 'exit-fade-out':
      case 'exit-close':
        this.apply(resolveLR2PlayTimers({ kind: event.kind, at: event.atMs }));
        return;
      case 'full-combo':
        // The moment is the 1P player's; the 2P player of a two-player play has its own (`follow`).
        this.apply(
          resolveLR2PlayTimers({
            kind: 'full-combo',
            ...(this.frame.second !== undefined ? { side: '1P' } : {}),
            at: event.atMs,
          }),
        );
        return;
      case 'judge':
        // Timer 46 (1P) / 47 (2P) restarts on every judgement on its side, so the `#DST_NOWJUDGE` / `#DST_NOWCOMBO`
        // chains animate from time 0 per hit.
        this.apply(
          this.skin?.dialect === 'beatoraja'
            ? resolveBeatorajaJudgeTimers(this.judgeRegion(event), this.judgeRegions, event.atMs)
            : resolveLR2PlayTimers({ kind: 'judge', side: event.side, at: event.atMs }),
        );
        this.judgedAt.set(this.frame.second === undefined ? '1P' : event.side, event.atMs);
        this.stopFullGaugeBelowTop(event);
        if (this.bombJudge !== undefined && event.channel !== undefined && this.setsBombOff(event)) {
          this.startBomb(event.channel, event.atMs);
        }
        return;
      case 'gauge':
        this.apply(resolveLR2PlayTimers({ kind: 'gauge', previous: event.previous, next: event.next, at: event.atMs }));
        return;
      case 'bomb':
        // A skin that moves the worst judgment with a bomb has its bombs from the judgments themselves.
        if (this.bombJudge === undefined) this.startBomb(event.channel, event.atMs);
        return;
      case 'lane': {
        const timer = this.laneTimer('key-off', event.channel);
        if (timer !== undefined) {
          if (event.action === 'release') this.started.set(timer, event.atMs);
          else this.started.delete(timer);
        }
        if (event.action === 'release') this.releaseLNHold(event.channel, event.atMs);
        return;
      }
      case 'lane-hold':
        this.startLNHold(event.channel, event.atMs);
        return;
      case 'seek':
        this.sought(event.gauge, event.atMs);
        return;
      case 'input-start':
      case 'music-end':
      case 'long-note-start':
      case 'long-note-end':
      case 'hell-charge':
      case 'bomb-retired':
      case 'poor-bga':
      case 'view-setting':
        return;
    }
  }

  /**
   * Starts the timers the play raises no moment for, from the players as the frame at `at` shows them: the last note of
   * each (143 / 144), and the gauge rise, the full gauge and the full combo of the 2P player of a two-player play. A
   * seek before the last note arms its timer again. On the first frame of a view that takes over a running play they
   * start at the player's latest judgment, which is what brought them.
   */
  public follow(players: { readonly '1P': LR2PlayTimerPlayer; readonly '2P'?: LR2PlayTimerPlayer }, at: number): void {
    const before = this.players;
    this.players = players;
    if (before === undefined) {
      this.takeOver(players);
      return;
    }
    if (players['1P'].notesDone && !before['1P'].notesDone) this.apply(resolveLR2PlayTimers({ kind: 'last-note', at }));
    const second = players['2P'];
    const previous = before['2P'];
    if (second === undefined || previous === undefined) return;
    if (second.gauge !== undefined && previous.gauge === undefined) {
      // The engine's first word on the 2P gauge is where it starts, not a rise.
      if (isFullFromStart(this.frame.second?.gauge, this.skin?.dialect)) this.startFullGauge('2P', at);
    } else if (second.gauge !== undefined && previous.gauge !== undefined && second.gauge !== previous.gauge) {
      this.apply(resolveLR2PlayTimers({ kind: 'gauge', side: '2P', previous: previous.gauge, next: second.gauge, at }));
    }
    if (second.notesDone && !previous.notesDone) {
      this.apply(resolveLR2PlayTimers({ kind: 'last-note', side: '2P', at }));
    }
    if (second.fullCombo && !previous.fullCombo) {
      this.apply(resolveLR2PlayTimers({ kind: 'full-combo', side: '2P', at }));
    }
  }

  /** Starts {@link follow}'s timers for what each player's judgments so far led to; nothing for one who made none. */
  private takeOver(players: Parameters<LR2PlayTimers['follow']>[0]): void {
    for (const side of ['1P', '2P'] as const) {
      const at = this.judgedAt.get(side);
      const player = players[side];
      if (at === undefined || player === undefined) continue;
      if (player.notesDone) this.apply(resolveLR2PlayTimers({ kind: 'last-note', side, at }));
      if (side === '1P') continue;
      if (player.fullCombo) this.apply(resolveLR2PlayTimers({ kind: 'full-combo', side, at }));
      if ((player.gauge ?? 0) >= 100 && !this.started.has(LR2_TIMER.GAUGE_MAX_2P)) this.startFullGauge(side, at);
    }
  }

  /**
   * Switches the timers beatoraja keeps on for a score past the A, AA and AAA marks (348-350), the best score (351) and
   * the target's (352). LR2 has no such timers, so only a skin of beatoraja's dialect has them.
   */
  public followScore(score: Omit<BeatorajaScoreTimerInput, 'started'>, at: number): void {
    if (this.skin?.dialect !== 'beatoraja') return;
    const { start, stop } = resolveBeatorajaScoreTimers({ ...score, started: new Set(this.started.keys()) });
    if (start.length === 0 && stop.length === 0) return;
    this.apply({ start: new Map(start.map((timer) => [timer, at])), stop });
  }

  /**
   * The worst judgment that sets a bomb off, on a skin that moves it (`#JUDGETIMER`): 0 a PERFECT, 3 a BAD. By itself it
   * is a GREAT, as LR2 has it.
   */
  private get bombJudge(): number | undefined {
    const judge = this.skin?.dialectElements?.judgeTimer;
    return judge === 1 ? undefined : judge;
  }

  private setsBombOff(event: Extract<PlayViewEvent, { kind: 'judge' }>): boolean {
    const judge = event.emptyPoor === true ? -1 : BOMB_JUDGES.indexOf(event.judge);
    return judge >= 0 && judge <= (this.bombJudge ?? -1);
  }

  /**
   * Stops the full gauge's timer of the player who judged unless their gauge is full. Any judgment does in LR2, one that
   * leaves the gauge as it is too, which no `gauge` moment tells of.
   */
  private stopFullGaugeBelowTop(event: Extract<PlayViewEvent, { kind: 'judge' }>): void {
    const second = this.frame.second;
    const side = second !== undefined ? event.side : '1P';
    const gaugeState = side === '2P' ? second?.gauge : this.frame.standing.gauge;
    if (gaugeState === undefined) return;
    const gauge = gaugePercent(gaugeState);
    this.apply(resolveLR2PlayTimers({ kind: 'gauge', side, previous: gauge, next: gauge, at: event.atMs }));
  }

  private startFullGauge(side: PlaySide, at: number): void {
    this.apply(resolveLR2PlayTimers({ kind: 'gauge', side, previous: 0, next: 100, at }));
  }

  private startBomb(channel: string, at: number): void {
    this.apply(resolveLR2PlayTimers({ kind: 'lane', bank: 'bomb', lane: this.lane(channel), at }));
  }

  /** `channel`'s bomb went out: its bomb timer stops with it. */
  public bombRetired(channel: string): void {
    // One a judgment set off runs on, as beatoraja's does.
    if (this.bombJudge !== undefined) return;
    const timer = this.laneTimer('bomb', channel);
    if (timer !== undefined) this.started.delete(timer);
  }

  /** How long `channel`'s bomb lasts: the skin's span on its bomb timer, else LR2's default. */
  public bombDurationMs(channel: string): number {
    const timer = this.laneTimer('bomb', channel);
    return (timer === undefined ? undefined : this.bombSpans.get(timer)) ?? LR2_BOMB_FALLBACK_MS;
  }

  /** How long the key beam of key-on timer `timer` fades: the skin's span on it, else the default fade. */
  public keyOnFadeMsOfTimer(timer: number): number {
    return this.keyOnFadeSpans.get(timer) ?? KEY_ON_FADE_OUT_MS;
  }

  /** How long `channel`'s key beam fades once its key is up: its key-on timer's span. */
  public keyOnFadeMs(channel: string): number {
    const timer = this.laneTimer('key-on', channel);
    return timer === undefined ? KEY_ON_FADE_OUT_MS : this.keyOnFadeMsOfTimer(timer);
  }

  /** When `timer` started, on the play clock: one the view started, else the key beam on its key-on timer. */
  public startedAt(timer: number): number | undefined {
    // Skins with an authored release animation switch from key-on to key-off immediately.
    // Other skins keep the existing key-on alpha fade.
    const offTimer = timer + LR2_TIMER.KEY_OFF_1P - LR2_TIMER.KEY_ON_1P;
    if (this.keyOffTimers.has(offTimer) && this.started.has(offTimer)) return undefined;
    return this.started.get(timer) ?? this.keyBeamOn(this.play.keyBeamStartedAt, timer)?.[1];
  }

  /**
   * Whether `timer` runs now. A `#DST_*` shows only while its timer counts: a started timer, and the rhythm timer 140
   * once the chart plays (not through the LOADING intro, so the lane-bottom aura does not pulse over the empty
   * playfield).
   */
  public isActive(timer: number): boolean {
    if (this.startedAt(timer) !== undefined) return true;
    if (timer === LR2_TIMER.RHYTHM) return this.play.chart !== undefined && !this.play.isIntroPlaying();
    return false;
  }

  /**
   * Milliseconds since `timer` started, for the `cycle` of a `#SRC_*` and the keyframes of a `#DST_*`; 0 for one not
   * started. The rhythm timer 140 treats one beat as 1000 ms ("this timer treats one beat as 1000"), so the stock
   * skin's lane-bottom aura stays beat-locked under BPM changes, STOPs and hi-speed changes.
   */
  public elapsed(timer: number): number {
    if (timer === LR2_TIMER.RHYTHM) {
      if (this.play.chart === undefined) return 0;
      const seconds = this.frame.seconds;
      const beat = this.play.currentBeat(seconds);
      // A play that starts before its chart counts the beats of that measure too, which are below 0; an LR2 negative-BPM
      // reversal that scrolled back past the chart's start holds the timer.
      if (!Number.isFinite(beat) || (beat < 0 && seconds >= 0)) return 0;
      return (beat - Math.floor(beat)) * 1000;
    }
    // No fallback for timers 40 / 41 before they start: the title plate and loading ring on timer 40 would otherwise
    // tick from the scene start and jump back once READY fires.
    const started = this.startedAt(timer);
    return started === undefined ? 0 : Math.max(0, this.play.playClock() - started);
  }

  /** {@link elapsed} as a function of its own, for the drawing helpers. */
  public readonly elapsedSince = (timer: number): number => this.elapsed(timer);

  /**
   * The alpha a sprite on `timer` fades to while its key beam (key-on timers 100-119) or long-note hold (70-89) fades
   * out after release, or `undefined` while it does not fade. Past the fade it retires the timer here, rather than
   * waiting for the deferred cleanup a throttled `setTimeout` may never run, so the beam is gone once its fade has
   * elapsed; a key still held keeps its key-on timer.
   */
  public releaseFadeAlpha(timer: number): number | undefined {
    let alpha: number | undefined;
    const keyOnFade = this.keyBeamOn(this.play.keyBeamFadeStartedAt, timer);
    if (keyOnFade !== undefined) {
      // Overrides the keyframe's alpha: the LR2 default skin's key-on keyframe 0 is the fade-in origin (alpha 0).
      const [channel, keyOnFadeStart] = keyOnFade;
      const elapsed = this.play.playClock() - keyOnFadeStart;
      const fadeMs = this.keyOnFadeMsOfTimer(timer);
      if (elapsed >= fadeMs) {
        alpha = 0;
        this.play.keyBeamFadeStartedAt.delete(channel);
        if (!this.frame.heldLanes.has(channel)) this.play.keyBeamStartedAt.delete(channel);
      } else {
        alpha = Math.max(0, 1 - elapsed / fadeMs);
      }
    }
    const lnHoldFadeStart = this.lnHoldFadeOutStart.get(timer);
    if (lnHoldFadeStart !== undefined) {
      const elapsed = this.play.playClock() - lnHoldFadeStart;
      const fadeMs = this.lnHoldSpans.get(timer) ?? KEY_ON_FADE_OUT_MS;
      if (elapsed >= fadeMs) {
        alpha = 0;
        this.lnHoldFadeOutStart.delete(timer);
      } else {
        alpha = Math.max(0, 1 - elapsed / fadeMs);
      }
    }
    return alpha;
  }

  /**
   * The play sought: the timers the judgments and the lanes started stop, with the deferred work that would have stopped
   * them (`resolveLR2PlayTimers`), and the gauge-max timer runs again from `at` when the gauge is full there. The scene's
   * timers run on.
   */
  private sought(gauge: number, at: number): void {
    for (const timeout of this.lnHoldTimeouts) clearTimeout(timeout);
    this.lnHoldTimeouts.clear();
    this.lnHoldFadeOutStart.clear();
    const gauge2P = this.frame.second?.state.gauge;
    this.apply(resolveLR2PlayTimers({ kind: 'seek', gauge, ...(gauge2P !== undefined ? { gauge2P } : {}), at }));
    // The players jump with the seek: the next frame is what the timers go on from.
    this.players = undefined;
    this.judgedAt.clear();
  }

  /** Cancels the timers' deferred work; the play is gone. */
  public dispose(): void {
    this.disposed = true;
    if (this.startInputTimeout !== undefined) clearTimeout(this.startInputTimeout);
    this.startInputTimeout = undefined;
    for (const timeout of this.lnHoldTimeouts) clearTimeout(timeout);
    this.lnHoldTimeouts.clear();
    this.started.clear();
    this.lnHoldFadeOutStart.clear();
  }

  /**
   * Timer 1 (`#STARTINPUT`) `startInputMs` after the scene start at `at`: at once without a delay or when it has passed
   * already, else once it has passed (stamped then, on the play clock).
   */
  private seedStartInput(at: number, startInputMs: number | undefined): void {
    const offset = startInputMs === undefined ? 0 : Math.max(0, startInputMs);
    const remainingMs = offset - (this.play.playClock() - at);
    if (offset <= 0 || remainingMs <= 0) {
      this.started.set(LR2_TIMER.START_INPUT, at + offset);
      return;
    }
    if (this.startInputTimeout !== undefined) clearTimeout(this.startInputTimeout);
    this.startInputTimeout = this.after(remainingMs, () => {
      this.startInputTimeout = undefined;
      this.started.set(LR2_TIMER.START_INPUT, this.play.playClock());
    });
  }

  /** A long note's hold began on `channel` at `at`: its hold timer (70-89) starts, fully on. */
  private startLNHold(channel: string, at: number): void {
    const timer = this.laneTimer('ln-hold', channel);
    if (timer === undefined) return;
    this.started.set(timer, at);
    this.lnHoldFadeOutStart.delete(timer);
  }

  /**
   * `channel` was released at `at`: its hold timer fades out over the skin's span (`releaseFadeAlpha`), then stops. The
   * fade starts even when the timer has already gone, so a sprite still showing tapers to nothing.
   */
  private releaseLNHold(channel: string, at: number): void {
    const timer = this.laneTimer('ln-hold', channel);
    if (timer === undefined) return;
    const fadeMs = this.lnHoldSpans.get(timer) ?? KEY_ON_FADE_OUT_MS;
    const remainingMs = fadeMs - (this.play.playClock() - at);
    if (remainingMs <= 0) {
      // Faded out by now: a release from before this view took the play over.
      this.started.delete(timer);
      this.lnHoldFadeOutStart.delete(timer);
      return;
    }
    this.lnHoldFadeOutStart.set(timer, at);
    if (!this.started.has(timer)) return;
    const timeout = this.after(remainingMs, () => {
      this.lnHoldTimeouts.delete(timeout);
      this.started.delete(timer);
      this.lnHoldFadeOutStart.delete(timer);
    });
    this.lnHoldTimeouts.add(timeout);
  }

  /**
   * The channel and time of the key beam in `beams` (the session's, by channel) that key-on timer `timer` (100-119)
   * shows, or `undefined` for another timer or with no such beam. Few beams are lit at once, so it looks them over.
   */
  private keyBeamOn(beams: ReadonlyMap<string, number>, timer: number): [channel: string, atMs: number] | undefined {
    if (beams.size === 0 || timer < LR2_TIMER.KEY_ON_1P || timer >= LR2_TIMER.KEY_ON_2P + LR2_LANE_TIMER_BANK_SIZE) {
      return undefined;
    }
    for (const [channel, atMs] of beams) {
      if (this.laneTimer('key-on', channel) === timer) return [channel, atMs];
    }
    return undefined;
  }

  /** Runs `callback` after `delayMs` (at least 0) unless the timers or the play are gone by then. */
  private after(delayMs: number, callback: () => void): TimerHandle {
    return setTimeout(
      () => {
        if (this.disposed || this.play.disposed) return;
        callback();
      },
      Math.max(0, delayMs),
    );
  }
}

function replace(target: Map<number, number>, source: ReadonlyMap<number, number>): void {
  target.clear();
  for (const [timer, span] of source) target.set(timer, span);
}
