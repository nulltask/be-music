/**
 * What bmz-player's own ids read during a play, kept by {@link BeatorajaPlayBridge} beside beatoraja's: the chart's
 * text, the judgments of the keys and the scratch apart, the BPM changes ahead, START and SELECT, and the facts that
 * `@be-music/skin-beatoraja/scene` resolves. An op the skin gives to one of its own options stays the skin's.
 */

import type { ResolvedChart } from '@be-music/chart-model';
import type { NonstopStitchMap } from '@be-music/player-engine/course';
import { DEFAULT_POOR_BGA_DISPLAY_SECONDS } from '@be-music/player-engine/display';
import type { PlayState } from '@be-music/player-scene-model';
import type { BeMusicJudgeWindows } from '@be-music/player-skin-sdk';
import { BEATORAJA_OP, BMZ_NUM, BMZ_OP, BMZ_TEXT, BMZ_TIMER } from '@be-music/skin-beatoraja';
import {
  bmzHiSpeedOfPlay,
  findBMZBPMChanges,
  planBMZBPMChanges,
  resolveBMZIndex,
  resolveBMZNumber,
  resolveBMZOps,
  resolveBMZSplitJudge,
  resolveBMZText,
  type BMZBPMChange,
  type BMZFacts,
} from '@be-music/skin-beatoraja/scene';
import { collectBMZBPMSegments } from '../../chart/beatoraja/bmz-chart.ts';
import type { PlayViewEvent } from '../types.ts';
import { BMZChartText } from './play/bmz-chart-text.ts';

export interface BMZPlayOptions {
  /** What holds for the whole play: the key modes, the long notes and the ruleset. */
  readonly facts?: BMZFacts;
  /** The chart in the time the play runs on. */
  readonly chart?: ResolvedChart;
  /** The texts of a NONSTOP play's stages. */
  readonly nonstopText?: NonstopStitchMap['chartText'];
  /** How long before a BPM change the skin announces it; absent for a skin that does not. */
  readonly bpmLeadMs?: number;
  /** The ops the skin gives to its own options. */
  readonly skinOps?: ReadonlySet<number>;
}

/** What a frame of the play gives. */
export interface BMZPlayFrame {
  readonly nowMs: number;
  /** The play clock runs: READY is over. */
  readonly playing: boolean;
  /** The play failed or is being left. */
  readonly stopped: boolean;
  /** Chart time, up to where LR2's negative BPM turns the chart around; absent before the engine's first frame. */
  readonly seconds?: number;
  readonly judgeTimingMs: number;
  /** Seconds of play from the start to a chart second. */
  readonly playSecondsAt: (chartSeconds: number) => number;
  /** How fast the chart runs. */
  readonly speed: number;
  readonly text: string;
  readonly heldButtons?: { readonly start: boolean; readonly select: boolean };
  readonly hiSpeed: PlayState['view']['hiSpeed'];
  readonly greenNumber?: number;
  readonly score?: { readonly exScore: number; readonly total: number };
  readonly judgedNotes: number;
  readonly judgeWindows?: BeMusicJudgeWindows;
  readonly longNotes?: BMZFacts['longNotes'];
  readonly firstPlay: boolean;
}

interface BPMPreview {
  readonly change: BMZBPMChange;
  readonly remainingMs: number;
  readonly speed: number;
}

/** The scratch and the keys of three judge plates. */
const JUDGE_AREAS = 6;
const NOTHING_HELD = { start: false, select: false };

/** See the module comment. */
export class BMZPlayState {
  private readonly options: BMZPlayOptions;
  /** The ops of BMZ's lit now. */
  private readonly lit = new Set<number>();
  /** Timer id → when it started, on the play clock. */
  private readonly timers = new Map<number, number>();
  private readonly splitOps = new Map<number, number>();
  private readonly splitDurations = new Map<number, number>();
  private skinOps: ReadonlySet<number>;
  private bpmLeadMs: number | undefined;
  private chart: ResolvedChart | undefined;
  private bpmChanges: readonly BMZBPMChange[] = [];
  private chartText: BMZChartText | undefined;
  private facts: BMZFacts;
  private factOps: readonly number[] = [];
  private factsKey: readonly unknown[] = [];
  private preview: BPMPreview | undefined;
  private text = '';
  private missText = '';
  /** Chart second of the miss whose text shows. */
  private missSeconds: number | undefined;
  private held: { readonly start: boolean; readonly select: boolean } | undefined;
  /** When the last note can no longer be judged, on chart time. */
  private notesEndSeconds = 0;
  private drawsText = false;

  public constructor(options: BMZPlayOptions) {
    this.options = options;
    this.facts = options.facts ?? {};
    this.skinOps = options.skinOps ?? new Set();
    this.bpmLeadMs = options.bpmLeadMs;
    if (options.chart !== undefined) this.followChart(options.chart);
  }

  /** Whether the skin has asked for the chart's text, so that Be-Music's own does not show over it. */
  public get drawsChartText(): boolean {
    return this.drawsText;
  }

  /** Reads the texts, the BPM and the end of the notes from the path a `#CONDITIONAL` play takes. */
  public followChart(chart: ResolvedChart): void {
    this.chart = chart;
    this.bpmChanges = planBMZBPMChanges(collectBMZBPMSegments(chart));
    this.chartText = new BMZChartText(chart, this.options.nonstopText);
    this.notesEndSeconds = chart.notes.reduce((end, note) => {
      return note.kind === 'mine' || note.dummy === true ? end : Math.max(end, note.endSeconds ?? note.seconds);
    }, 0);
  }

  /** The skin was loaded again with other options. */
  public setSkin(skinOps: ReadonlySet<number>, bpmLeadMs: number | undefined): void {
    this.skinOps = skinOps;
    this.bpmLeadMs = bpmLeadMs;
    this.drawsText = false;
  }

  public handle(event: PlayViewEvent): void {
    if (event.kind === 'poor-bga') this.missSeconds = event.shown ? event.seconds : undefined;
    else if (event.kind === 'seek') this.seek(event);
  }

  private seek({ judgments }: Extract<PlayViewEvent, { kind: 'seek' }>): void {
    const last = judgments.at(-1);
    this.missSeconds = last?.judge === 'BAD' || last?.judge === 'POOR' ? last.seconds : undefined;
    for (let slot = 0; slot < JUDGE_AREAS; slot += 1) this.timers.delete(BMZ_TIMER.SPLIT_JUDGE + slot);
    this.timers.delete(BMZ_TIMER.RESULT_SETTLED);
    this.splitOps.clear();
    this.splitDurations.clear();
  }

  public judge(nowMs: number, ...judged: Parameters<typeof resolveBMZSplitJudge>): void {
    const split = resolveBMZSplitJudge(...judged);
    if (split === undefined) return;
    this.timers.set(split.timer, nowMs);
    if (split.op !== undefined) this.splitOps.set(split.timer, split.op);
    else this.splitOps.delete(split.timer);
    if (split.durationMs !== undefined) this.splitDurations.set(split.number, split.durationMs);
    else this.splitDurations.delete(split.number);
  }

  /** Takes a frame, after its events, and lights its ops in `activeOps`. */
  public update(frame: BMZPlayFrame, activeOps: Set<number>): void {
    this.updateFacts(frame);
    const next = new Set<number>([...this.factOps, ...this.splitOps.values()]);
    this.updateText(frame, next);
    this.updateBPM(frame, next);
    this.updateButtons(frame, next);
    this.updateSettled(frame);
    for (const op of this.lit) if (!next.has(op) && !this.skinOps.has(op)) activeOps.delete(op);
    this.lit.clear();
    for (const op of next) {
      if (this.skinOps.has(op)) continue;
      this.lit.add(op);
      activeOps.add(op);
    }
  }

  private setTimer(id: number, startedAtMs: number | undefined): void {
    if (startedAtMs === undefined) this.timers.delete(id);
    else this.timers.set(id, startedAtMs);
  }

  /** The facts that seldom change, whose ops are worked out again only when one does. */
  private updateFacts(frame: BMZPlayFrame): void {
    const { hiSpeed, greenNumber, score, longNotes, firstPlay } = frame;
    const key = [
      hiSpeed,
      greenNumber,
      score?.exScore,
      score?.total,
      longNotes?.longNoteMode,
      longNotes?.longNoteOverride,
      firstPlay,
    ];
    if (key.every((value, index) => value === this.factsKey[index]) && this.factsKey.length > 0) return;
    this.factsKey = key;
    this.facts = {
      ...this.options.facts,
      hiSpeed: bmzHiSpeedOfPlay(hiSpeed, greenNumber),
      firstPlay,
      ...(score !== undefined ? { score: { exScore: score.exScore, total: score.total } } : {}),
      ...(longNotes !== undefined ? { longNotes } : {}),
    };
    this.factOps = resolveBMZOps(this.facts);
  }

  private updateText({ nowMs, playing, seconds, text }: BMZPlayFrame, ops: Set<number>): void {
    const span = seconds !== undefined ? this.chartText?.at(seconds) : undefined;
    const running = playing && seconds !== undefined;
    this.text = running ? text : '';
    this.missText = span?.missText ?? '';
    const selectedAt = running ? span?.selectedAt : undefined;
    this.setTimer(BMZ_TIMER.CHART_TEXT, selectedAt !== undefined ? nowMs - (seconds! - selectedAt) * 1000 : undefined);
    const { missSeconds } = this;
    const missing =
      running &&
      span?.missText !== undefined &&
      missSeconds !== undefined &&
      seconds >= missSeconds &&
      seconds < missSeconds + DEFAULT_POOR_BGA_DISPLAY_SECONDS;
    this.setTimer(BMZ_TIMER.CHART_MISS_TEXT, missing ? nowMs - (seconds - missSeconds) * 1000 : undefined);
    if (this.text !== '') ops.add(BMZ_OP.CHART_TEXT_VISIBLE);
    if (missing) ops.add(BMZ_OP.CHART_MISS_TEXT_ACTIVE);
  }

  private updateBPM(frame: BMZPlayFrame, ops: Set<number>): void {
    const { nowMs, speed, playSecondsAt } = frame;
    const { bpmLeadMs } = this;
    this.preview = undefined;
    let nearSince: number | undefined;
    let changedAt: number | undefined;
    if (frame.seconds !== undefined) {
      const seconds = frame.seconds + frame.judgeTimingMs / 1000;
      const { previous, next } = findBMZBPMChanges(this.bpmChanges, seconds, speed);
      const now = playSecondsAt(seconds);
      if (previous !== undefined) changedAt = nowMs - (now - playSecondsAt(previous.seconds)) * 1000;
      if (next !== undefined) {
        const remainingMs = (playSecondsAt(next.seconds) - now) * 1000;
        this.preview = { change: next, remainingMs, speed };
        ops.add(BMZ_OP.BPM_CHANGE_AHEAD);
        ops.add(next.after > next.before ? BMZ_OP.BPM_CHANGE_UP : BMZ_OP.BPM_CHANGE_DOWN);
        if (bpmLeadMs !== undefined && remainingMs <= bpmLeadMs) {
          ops.add(BMZ_OP.BPM_CHANGE_NEAR);
          nearSince = nowMs - (bpmLeadMs - remainingMs);
        }
      }
    }
    this.setTimer(BMZ_TIMER.BPM_CHANGE_NEAR, nearSince);
    this.setTimer(BMZ_TIMER.BPM_CHANGED, changedAt);
  }

  /** START is E1 and SELECT E2. A button held as the play begins counts from its next press. */
  private updateButtons({ nowMs, heldButtons = NOTHING_HELD }: BMZPlayFrame, ops: Set<number>): void {
    const { timers } = this;
    const before = this.held ?? heldButtons;
    this.held = heldButtons;
    for (const [button, op, timer] of [
      ['start', BMZ_OP.E1_HELD, BMZ_TIMER.E1_PRESS],
      ['select', BMZ_OP.E2_HELD, BMZ_TIMER.E2_PRESS],
    ] as const) {
      if (heldButtons[button]) ops.add(op);
      if (!heldButtons[button]) timers.delete(timer);
      else if (!before[button]) timers.set(timer, nowMs);
    }
    const isHeld = heldButtons.start || heldButtons.select;
    const wasHeld = before.start || before.select;
    if (isHeld) ops.add(BMZ_OP.E1_OR_E2_HELD);
    if (isHeld && !wasHeld) {
      timers.set(BMZ_TIMER.E1_OR_E2_PRESS, nowMs);
      timers.delete(BMZ_TIMER.E1_AND_E2_RELEASE);
    } else if (!isHeld && wasHeld) {
      if (timers.delete(BMZ_TIMER.E1_OR_E2_PRESS)) timers.set(BMZ_TIMER.E1_AND_E2_RELEASE, nowMs);
    }
  }

  /** The result is settled once every note is judged and no press can earn a late empty POOR any more. */
  private updateSettled(frame: BMZPlayFrame): void {
    const { nowMs, playing, stopped, seconds, score, judgedNotes, judgeWindows } = frame;
    if (this.timers.has(BMZ_TIMER.RESULT_SETTLED)) return;
    if (!playing || stopped || seconds === undefined || score === undefined) return;
    if (this.chart === undefined || judgedNotes < score.total) return;
    const windows = judgeWindows !== undefined ? [judgeWindows.note, judgeWindows.scratch] : [];
    const lateMs = Math.max(0, ...windows.map(({ bad, emptyPoor }) => Math.max(bad.lateMs, emptyPoor?.lateMs ?? 0)));
    if (seconds > this.notesEndSeconds + lateMs / 1000) this.timers.set(BMZ_TIMER.RESULT_SETTLED, nowMs);
  }

  public timerStart(id: number): number | undefined {
    return this.timers.get(id);
  }

  /** A number of BMZ's; `undefined` for another id and for one without a value now. */
  public number(id: number, activeOps: ReadonlySet<number>): number | undefined {
    if (id === BMZ_NUM.JUDGE_DIRECTION) {
      return activeOps.has(BEATORAJA_OP.P1_JUDGE_EARLY) ? 1 : activeOps.has(BEATORAJA_OP.P1_JUDGE_LATE) ? 2 : 0;
    }
    return this.splitDurations.get(id) ?? this.previewNumber(id) ?? resolveBMZNumber(id, this.facts);
  }

  private previewNumber(id: number): number | undefined {
    if (this.preview === undefined) return undefined;
    const { change, remainingMs, speed } = this.preview;
    switch (id) {
      case BMZ_NUM.BPM_CHANGE_REMAINING_MS:
        return Math.max(0, Math.round(remainingMs));
      case BMZ_NUM.BPM_CHANGE_AFTER:
        return Math.round(change.after * speed);
      case BMZ_NUM.BPM_CHANGE_BEFORE:
        return Math.round(change.before * speed);
      case BMZ_NUM.BPM_CHANGE_RATE:
        return change.before !== 0 ? Math.round((change.after / change.before) * 100) : undefined;
      default:
        return undefined;
    }
  }

  /** A text of BMZ's; `undefined` for another id. */
  public readText(id: number): string | undefined {
    if (id !== BMZ_TEXT.CHART_TEXT && id !== BMZ_TEXT.CHART_MISS_TEXT) return resolveBMZText(id, this.facts);
    this.drawsText = true;
    return id === BMZ_TEXT.CHART_TEXT ? this.text : this.missText;
  }

  /** An image index of BMZ's, hidden without a value; `undefined` for another id. */
  public index(id: number): number | undefined {
    return resolveBMZIndex(id, this.facts);
  }
}
