import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import { BMZPlayState, type BMZPlayFrame, type BMZPlayOptions } from './bmz-play-state.ts';

const chartOf = (...lines: readonly string[]) => resolveChart(parseChart(['#BPM 120', ...lines].join('\n'), 'bms'));
const texts = chartOf('#TEXT00 oops', '#TEXT01 one', '#00199:01', '#00411:01');
const tempo = chartOf('#00203:F0', '#00311:01');

/** A play whose clock starts with the chart, at `rate` times its speed. */
function play(options: BMZPlayOptions, rate = 1) {
  const state = new BMZPlayState(options);
  const ops = new Set<number>();
  return {
    state,
    ops,
    at(seconds: number, frame: Partial<BMZPlayFrame> = {}): void {
      state.update(
        {
          nowMs: (seconds * 1000) / rate,
          playing: true,
          stopped: false,
          seconds,
          judgeTimingMs: 0,
          playSecondsAt: (chartSeconds) => chartSeconds / rate,
          speed: rate,
          text: '',
          hiSpeed: { multiplier: 1 } as BMZPlayFrame['hiSpeed'],
          judgedNotes: 0,
          firstPlay: false,
          ...frame,
        },
        ops,
      );
    },
  };
}

describe("the chart's text", () => {
  it('shows from its event on, timed by the chart', () => {
    const { state, ops, at } = play({ chart: texts });
    at(1);
    expect([state.readText(20100), ops.has(20101), state.timerStart(20102)]).toEqual(['', false, undefined]);
    at(3, { text: 'one' });
    expect([state.readText(20100), ops.has(20101), state.timerStart(20102)]).toEqual(['one', true, 2000]);
    at(3, { text: 'one', playing: false });
    expect([state.readText(20100), ops.has(20101), state.timerStart(20102)]).toEqual(['', false, undefined]);
  });

  it('times the text of a miss while it shows, without starting the text again', () => {
    const { state, ops, at } = play({ chart: texts });
    state.handle({ kind: 'poor-bga', shown: true, seconds: 3, atMs: 3000 });
    at(3.2, { text: 'oops' });
    expect(state.readText(20103)).toBe('oops');
    expect(ops.has(20104)).toBe(true);
    expect([20105, 20102].map((id) => Math.round(state.timerStart(id)!))).toEqual([3000, 2000]);
    at(3.6, { text: 'one' });
    expect([ops.has(20104), state.timerStart(20105)]).toEqual([false, undefined]);
  });

  it('hides Be-Music’s own once the skin has asked for it, until the skin is loaded again', () => {
    const { state } = play({ chart: texts });
    state.readText(1900);
    expect(state.drawsChartText).toBe(false);
    state.readText(20100);
    expect(state.drawsChartText).toBe(true);
    state.setSkin(new Set(), undefined);
    expect(state.drawsChartText).toBe(false);
  });
});

describe('the BPM change ahead', () => {
  const numbers = (state: BMZPlayState) => [19060, 19061, 19062, 19063].map((id) => state.number(id, new Set()));
  const lit = (ops: ReadonlySet<number>) => [19064, 19065, 19066, 19067].filter((op) => ops.has(op));

  it('is announced for as long as the skin declares, then has happened', () => {
    const { state, ops, at } = play({ chart: tempo, bpmLeadMs: 1500 });
    at(1);
    expect(numbers(state)).toEqual([3000, 240, 120, 200]);
    expect(lit(ops)).toEqual([19065, 19067]);
    expect([state.timerStart(19068), state.timerStart(19069)]).toEqual([undefined, undefined]);
    at(3);
    expect(lit(ops)).toEqual([19064, 19065, 19067]);
    expect(state.timerStart(19068)).toBe(2500);
    at(5);
    expect([...numbers(state), ...lit(ops)]).toEqual([undefined, undefined, undefined, undefined]);
    expect([state.timerStart(19068), state.timerStart(19069)]).toEqual([undefined, 4000]);
  });

  it('counts in real time at another tempo, and shows the BPM played', () => {
    const { state, at } = play({ chart: tempo, bpmLeadMs: 1500 }, 2);
    at(2);
    expect(numbers(state)).toEqual([1000, 480, 240, 200]);
    expect(state.timerStart(19068)).toBe(500);
  });

  it('is never near for a skin that does not declare it, and follows the judge timing', () => {
    const { state, ops, at } = play({ chart: tempo });
    at(3.9, { judgeTimingMs: 50 });
    expect(state.number(19060, new Set())).toBe(50);
    expect(ops.has(19064)).toBe(false);
  });
});

describe('the keys and the scratch', () => {
  const key = { side: 1, plate: 1, lane: 3 } as const;

  it('keep their own judgment until a seek', () => {
    const { state, ops, at } = play({ chart: texts });
    state.judge(1000, { judge: 'GREAT', combo: 1, deltaMs: -8 }, key as never);
    at(1);
    expect([state.timerStart(19011), state.number(19051, ops), ops.has(19031)]).toEqual([1000, 8, true]);
    state.judge(1200, { judge: 'PERFECT', combo: 2, deltaMs: 2 }, key as never);
    at(1.2);
    expect([ops.has(19031), ops.has(19021), state.number(19050, ops)]).toEqual([false, true, undefined]);
    state.handle({ kind: 'seek', seconds: 0, gauge: 20, judgments: [], atMs: 1300 });
    at(0);
    expect([state.timerStart(19011), state.number(19051, ops), ops.has(19021)]).toEqual([undefined, undefined, false]);
  });
});

describe('START and SELECT', () => {
  const hold = (start: boolean, select = false) => ({ heldButtons: { start, select } });
  const timers = (state: BMZPlayState) => [19000, 19001, 19008, 19009].map((id) => state.timerStart(id));

  it('time a press each, and both together from the first to the last', () => {
    const { state, ops, at } = play({});
    at(0, hold(false));
    at(1, hold(true));
    at(2, hold(true, true));
    expect(timers(state)).toEqual([1000, 2000, 1000, undefined]);
    expect([1920, 1921, 1928].filter((op) => !ops.has(op))).toEqual([]);
    at(3, hold(false, true));
    expect(timers(state)).toEqual([undefined, 2000, 1000, undefined]);
    at(4, hold(false));
    expect(timers(state)).toEqual([undefined, undefined, undefined, 4000]);
  });

  it('do not count a button held since before the play as a press', () => {
    const { state, ops, at } = play({});
    at(0, hold(true));
    expect([ops.has(1920), ...timers(state)]).toEqual([true, undefined, undefined, undefined, undefined]);
    at(1, hold(false));
    expect(timers(state)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('the settled result', () => {
  const window = { bad: { earlyMs: 200, lateMs: 200 }, emptyPoor: { earlyMs: 1000, lateMs: 0 } };
  const judgeWindows = { note: window, scratch: window } as unknown as BMZPlayFrame['judgeWindows'] & object;
  const done = { judgedNotes: 1, score: { exScore: 2, total: 1 }, judgeWindows };

  it('waits for the last note and for the end of its late window', () => {
    // The note is at 8 seconds.
    const { state, at } = play({ chart: texts });
    at(9, { ...done, judgedNotes: 0 });
    at(8.1, done);
    expect(state.timerStart(19075)).toBeUndefined();
    at(8.3, done);
    at(9, done);
    expect(state.timerStart(19075)).toBe(8300);
  });

  it('is none of a play that failed or is left', () => {
    const { state, at } = play({ chart: texts });
    at(9, { ...done, stopped: true });
    expect(state.timerStart(19075)).toBeUndefined();
  });
});

describe("the chart's difficulty tables", () => {
  it('are named once the frame has them', () => {
    const { state, ops, at } = play({ facts: { sessionMode: 1 } });
    at(0);
    expect([state.readText(20400), state.readText(20401), ops.has(20411)]).toEqual(['', '', false]);
    at(1, { tableLevels: ['★11', 'sl7'] });
    expect([20400, 20401, 20402, 20403].map((id) => state.readText(id))).toEqual(['★11 sl7', '★11', 'sl7', '']);
    expect(ops.has(20411)).toBe(true);
    // The session mode holds for the whole play.
    expect(state.number(1970, ops)).toBe(1);
  });
});

describe('the ops a skin gives to its own options', () => {
  it('stay as the skin has them', () => {
    const { ops, at } = play({ facts: { keyMode: 7 }, skinOps: new Set([1908, 1973]) });
    ops.add(1973);
    at(0);
    expect([1908, 1914, 1973].map((op) => ops.has(op))).toEqual([false, true, true]);
  });
});
