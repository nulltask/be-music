import { describe, expect, test, vi } from 'vite-plus/test';
import { formatJudgeComboDisplay, PlayerTUI } from './tui.ts';
import type { TUINoteHeight } from '@be-music/player-engine/display';
import type { ChartOptionState } from '@be-music/chart-model';

function stripANSI(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
}

const PLAY_PROGRESS_HEAD_MARKER = '\u001b[38;2;255;186;54m┃\u001b[0m';
const PLAY_PROGRESS_GROOVE_MARKER = '\u001b[38;2;18;18;18m┃\u001b[0m';

interface TestNote {
  channel: string;
  beat: number;
  seconds: number;
  endBeat?: number;
  judged?: boolean;
  visibleUntilBeat?: number;
  freeZone?: true;
}

function renderOutputRaw(
  notes: TestNote[],
  options: {
    chartText?: string;
    chartOptions?: ChartOptionState;
    currentBeat?: number;
    currentSeconds?: number;
    totalSeconds?: number;
    landmineNotes?: Array<{ channel: string; beat: number; seconds: number; endBeat?: number }>;
    invisibleNotes?: Array<{ channel: string; beat: number; seconds: number; endBeat?: number }>;
    lanes?: Array<{ channel: string; key: string; isScratch?: boolean }>;
    laneDisplayMode?: string;
    splitAfterIndex?: number;
    highSpeed?: number;
    visibleNotesLimit?: number;
    noteHeight?: TUINoteHeight;
    scrollTimeline?: Array<{ beat: number; speed: number }>;
    speedTimeline?: Array<{ beat: number; speed: number }>;
  } = {},
): string[] {
  const chunks: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  }) as typeof process.stdout.write;

  try {
    const tui = new PlayerTUI({
      mode: 'AUTO',
      laneDisplayMode: options.laneDisplayMode ?? '5 KEY SP',
      title: 'test',
      lanes: options.lanes ?? [{ channel: '11', key: 'z' }],
      speed: 1,
      highSpeed: options.highSpeed ?? 1,
      visibleNotesLimit: options.visibleNotesLimit,
      noteHeight: options.noteHeight,
      judgeWindowMs: 100,
      splitAfterIndex: options.splitAfterIndex,
      scrollTimeline: options.scrollTimeline,
      speedTimeline: options.speedTimeline,
      stdoutIsTTY: true,
      stdinIsTTY: true,
    });
    tui.setTerminalSize(40, 24);
    tui.start();
    tui.render({
      chartText: options.chartText,
      chartOptions: options.chartOptions,
      currentBeat: options.currentBeat ?? 0,
      currentSeconds: options.currentSeconds ?? (options.currentBeat ?? 0) / 2,
      totalSeconds: options.totalSeconds ?? 10,
      summary: {
        total: 1,
        perfect: 0,
        fast: 0,
        slow: 0,
        great: 0,
        good: 0,
        bad: 0,
        poor: 0,
        emptyPoor: 0,
        exScore: 0,
        score: 0,
      },
      notes: notes.map((note) => ({
        judged: false,
        ...note,
      })),
      landmineNotes: options.landmineNotes?.map((note) => ({
        ...note,
        judged: false,
        mine: true,
      })),
      invisibleNotes: options.invisibleNotes?.map((note) => ({
        ...note,
        judged: false,
        invisible: true,
      })),
    });
    tui.stop();
  } finally {
    process.stdout.write = originalWrite;
  }

  return chunks.join('').split('\n');
}

function renderOutput(
  notes: TestNote[],
  options: {
    chartText?: string;
    chartOptions?: ChartOptionState;
    currentBeat?: number;
    currentSeconds?: number;
    totalSeconds?: number;
    landmineNotes?: Array<{ channel: string; beat: number; seconds: number; endBeat?: number }>;
    invisibleNotes?: Array<{ channel: string; beat: number; seconds: number; endBeat?: number }>;
    lanes?: Array<{ channel: string; key: string; isScratch?: boolean }>;
    laneDisplayMode?: string;
    splitAfterIndex?: number;
    highSpeed?: number;
    visibleNotesLimit?: number;
    noteHeight?: TUINoteHeight;
    scrollTimeline?: Array<{ beat: number; speed: number }>;
    speedTimeline?: Array<{ beat: number; speed: number }>;
  } = {},
): string[] {
  return stripANSI(renderOutputRaw(notes, options).join('\n')).split('\n');
}

function renderRowsContaining(
  notes: TestNote[],
  fragment: string,
  currentBeat = 0,
  options: {
    landmineNotes?: Array<{ channel: string; beat: number; seconds: number; endBeat?: number }>;
    invisibleNotes?: Array<{ channel: string; beat: number; seconds: number; endBeat?: number }>;
    highSpeed?: number;
    noteHeight?: TUINoteHeight;
    lanes?: Array<{ channel: string; key: string; isScratch?: boolean }>;
    visibleNotesLimit?: number;
    scrollTimeline?: Array<{ beat: number; speed: number }>;
    speedTimeline?: Array<{ beat: number; speed: number }>;
  } = {},
): number[] {
  return renderOutput(notes, {
    currentBeat,
    currentSeconds: currentBeat / 2,
    totalSeconds: 10,
    landmineNotes: options.landmineNotes,
    invisibleNotes: options.invisibleNotes,
    highSpeed: options.highSpeed,
    noteHeight: options.noteHeight,
    lanes: options.lanes,
    visibleNotesLimit: options.visibleNotesLimit,
    scrollTimeline: options.scrollTimeline,
    speedTimeline: options.speedTimeline,
  })
    .map((line, index) => [index, line] as const)
    .filter(([, line]) => line.includes(fragment))
    .map(([index]) => index);
}

function isLeftProgressRailLine(line: string): boolean {
  return line.startsWith('┃');
}

function isRightProgressRailLine(line: string): boolean {
  return line.trimEnd().endsWith('┃');
}

function isLeftProgressRailLineRaw(line: string): boolean {
  return line.startsWith(PLAY_PROGRESS_HEAD_MARKER) || line.startsWith(PLAY_PROGRESS_GROOVE_MARKER);
}

function createKittyTestImage(token: string, color: { r: number; g: number; b: number }) {
  const rgb = new Uint8Array(4 * 4 * 3);
  for (let index = 0; index < rgb.length; index += 3) {
    rgb[index] = color.r;
    rgb[index + 1] = color.g;
    rgb[index + 2] = color.b;
  }
  return {
    pixelWidth: 4,
    pixelHeight: 4,
    cellWidth: 1,
    cellHeight: 1,
    rgb,
    token,
  };
}

function createSummary(score = 0) {
  return {
    total: 1,
    perfect: 0,
    fast: 0,
    slow: 0,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
    emptyPoor: 0,
    exScore: 0,
    score,
  };
}
describe('player-terminal', () => {
  test('renders regular notes with full-height blocks by default', () => {
    const lines = renderOutput([{ channel: '11', beat: 1, seconds: 0.5 }]);

    expect(lines.some((line) => line.includes('███'))).toBe(true);
    expect(lines.some((line) => line.includes('▄▄▄'))).toBe(false);
  });

  test('renders regular notes and judge line with half-height blocks when configured', () => {
    const lines = renderOutput([{ channel: '11', beat: 1, seconds: 0.5 }], {
      noteHeight: 4,
    });

    expect(lines.some((line) => line.includes('▄▄▄'))).toBe(true);
    expect(lines.some((line) => line.includes('┃▄▄▄┃'))).toBe(true);
  });

  test('renders regular notes with gradual block heights', () => {
    const lines = renderOutput([{ channel: '11', beat: 1, seconds: 0.5 }], {
      noteHeight: 6,
    });

    expect(lines.some((line) => line.includes('▆▆▆'))).toBe(true);
    expect(lines.some((line) => line.includes('┃▆▆▆┃'))).toBe(true);
  });

  test('half-height regular notes keep long note heads on the same row at the same beat', () => {
    const regularHeadRows = renderRowsContaining([{ channel: '11', beat: 1, seconds: 0.5 }], '▄▄▄', 0, {
      noteHeight: 4,
    });
    const longNoteHeadRows = renderRowsContaining([{ channel: '11', beat: 1, endBeat: 2, seconds: 0.5 }], '███', 0, {
      noteHeight: 4,
    });

    expect(regularHeadRows.length).toBeGreaterThanOrEqual(1);
    expect(longNoteHeadRows.length).toBeGreaterThanOrEqual(1);
    expect(longNoteHeadRows[0]).toBe(regularHeadRows[0]);
  });

  test('long note tail stays on the same row as a regular note at the same beat', () => {
    const regularHeadRows = renderRowsContaining([{ channel: '11', beat: 2, seconds: 1 }], '███', 0.5);
    const longNoteTailRows = renderRowsContaining([{ channel: '11', beat: 1, endBeat: 2, seconds: 0.5 }], '▒▒▒', 0.5);

    expect(regularHeadRows.length).toBeGreaterThanOrEqual(2);
    expect(longNoteTailRows.length).toBeGreaterThanOrEqual(1);
    expect(longNoteTailRows[0]).toBe(regularHeadRows[0]);
  });

  test('the #SPEED at the playhead scales the whole lane', () => {
    const rowsAt = (currentBeat: number, speedTimeline?: Array<{ beat: number; speed: number }>) =>
      renderRowsContaining(
        [{ channel: '11', beat: currentBeat + 0.5, seconds: (currentBeat + 0.5) / 2 }],
        '███',
        currentBeat,
        speedTimeline ? { speedTimeline } : {},
      );
    const ramp = [
      { beat: 0, speed: 1 },
      { beat: 0.5, speed: 4 },
    ];
    // The last row holds the measure line, which draws the same blocks; the note stands two rows above it at 1.
    expect(rowsAt(0)).toEqual([14, 16]);
    // At the ramp's start nothing has changed yet, whatever comes before the note reaches the line.
    expect(rowsAt(0, ramp)).toEqual([14, 16]);
    // Halfway up the ramp the lane is 2.5 times as long.
    expect(rowsAt(0.25, ramp)).toEqual([11, 16]);
    // The first keyframe counts from the start of the chart.
    expect(rowsAt(0, [{ beat: 4, speed: 2 }])).toEqual([12, 16]);
  });

  test('renders notes that re-enter the visible window under bidirectional scroll', () => {
    const oscillatingScrollTimeline = Array.from({ length: 16 }, (_, index) => ({
      beat: index * 0.5,
      speed: index % 2 === 0 ? 1 : -1,
    }));

    const rows = renderRowsContaining([{ channel: '11', beat: 8, seconds: 4 }], '███', 0, {
      highSpeed: 3.5,
      scrollTimeline: oscillatingScrollTimeline,
    });

    expect(rows.length).toBeGreaterThan(0);
  });

  test('hides notes a negative scroll brings back once the chart has run past the top of the grid', () => {
    // Plain scroll for 40 beats (far past the grid), then #SCROLL -10 pulls the chart back: the note at beat 43.9 sits
    // one beat above the judge line, but beatoraja stops walking the chart at the first object past the lane top.
    const scrollTimeline = [{ beat: 40, speed: -10 }];

    // The bottom row of the grid carries its own `███` (the beat-0 measure line), so compare against an empty chart.
    const empty = renderRowsContaining([], '███', 0, { scrollTimeline });
    expect(renderRowsContaining([{ channel: '11', beat: 43.9, seconds: 22 }], '███', 0, { scrollTimeline })).toEqual(
      empty,
    );
    expect(
      renderRowsContaining([{ channel: '11', beat: 1, seconds: 0.5 }], '███', 0, { scrollTimeline }).length,
    ).toBeGreaterThan(empty.length);
  });

  test('keeps rendering visible notes when invisible notes saturate their own window', () => {
    const invisibleNotes = Array.from({ length: 64 }, (_, index) => ({
      channel: '12',
      beat: 0.05 + index * 0.05,
      seconds: 0.025 + index * 0.025,
    }));

    const rows = renderRowsContaining([{ channel: '11', beat: 1, seconds: 0.5 }], '███', 0, {
      invisibleNotes,
      visibleNotesLimit: 8,
      lanes: [
        { channel: '11', key: 'z' },
        { channel: '12', key: 's' },
      ],
    });

    expect(rows.length).toBeGreaterThan(0);
  });

  test('keeps rendering visible notes when landmines saturate their own window', () => {
    const landmineNotes = Array.from({ length: 256 }, (_, index) => ({
      channel: '12',
      beat: 0.05 + index * 0.01,
      seconds: 0.025 + index * 0.005,
    }));

    const rows = renderRowsContaining([{ channel: '11', beat: 1, seconds: 0.5 }], '███', 0, {
      landmineNotes,
      visibleNotesLimit: 16,
      lanes: [
        { channel: '11', key: 'z' },
        { channel: '12', key: 's' },
      ],
    });

    expect(rows.length).toBeGreaterThan(0);
  });

  test('renders playable notes in front of overlapping landmines', () => {
    const lines = renderOutput([{ channel: '11', beat: 1, seconds: 0.5 }], {
      currentBeat: 0,
      landmineNotes: [{ channel: '11', beat: 1, seconds: 0.5 }],
    });

    expect(lines.some((line) => line.includes('███'))).toBe(true);
    expect(lines.some((line) => line.includes('✕'))).toBe(false);
  });

  test('renders landmines in front of overlapping invisible notes', () => {
    const lines = renderOutput([], {
      currentBeat: 0,
      landmineNotes: [{ channel: '11', beat: 1, seconds: 0.5 }],
      invisibleNotes: [{ channel: '11', beat: 1, seconds: 0.5 }],
    });

    expect(lines.some((line) => line.includes('✕'))).toBe(true);
    expect(lines.some((line) => line.includes('◯'))).toBe(false);
  });

  test('renders playable notes in front of overlapping invisible notes', () => {
    const lines = renderOutput([{ channel: '11', beat: 1, seconds: 0.5 }], {
      currentBeat: 0,
      invisibleNotes: [{ channel: '11', beat: 1, seconds: 0.5 }],
    });

    expect(lines.some((line) => line.includes('███'))).toBe(true);
    expect(lines.some((line) => line.includes('◯'))).toBe(false);
  });

  test('does not render future long note bodies at the top edge under bidirectional scroll', () => {
    const bidirectionalScrollTimeline = [
      { beat: 0, speed: 1 },
      { beat: 0.5, speed: -1 },
      { beat: 1, speed: 1 },
    ];

    const bodyRows = renderRowsContaining([{ channel: '11', beat: 8, endBeat: 8.5, seconds: 4 }], '▓▓▓', 0, {
      highSpeed: 3.5,
      scrollTimeline: bidirectionalScrollTimeline,
    });

    expect(bodyRows).toHaveLength(0);
  });

  /** The grid's judge row with its colours: the judge line is made of the same blocks as a note. */
  const judgeRow = (notes: TestNote[], currentBeat: number, options: Parameters<typeof renderOutputRaw>[1] = {}) =>
    renderOutputRaw(notes, { totalSeconds: 100, ...options, currentBeat })
      .filter((line) => isLeftProgressRailLineRaw(line))
      .at(-1);

  test('holds a note past its beat on the judge line until it is judged', () => {
    const note = { channel: '11', beat: 1, seconds: 0.5 };
    const reached = judgeRow([note], 1);
    expect(reached).not.toBe(judgeRow([], 1));

    expect(judgeRow([note], 1.5)).toBe(reached);
    // However far past: a late window lasts many beats at a fast tempo.
    expect(judgeRow([note], 41.5)).toBe(reached);
    // The miss takes it off, and one judged early goes at its beat.
    expect(judgeRow([{ ...note, judged: true }], 1.5)).toBe(judgeRow([], 1.5));
  });

  test('holds the head of a long note not yet judged on the judge line, past its end too', () => {
    const note = { channel: '11', beat: 1, seconds: 0.5, endBeat: 2 };
    const reached = judgeRow([note], 1);
    expect(judgeRow([note], 1.25)).toBe(reached);
    expect(judgeRow([note], 2.5)).toBe(reached);
    expect(judgeRow([{ ...note, judged: true, visibleUntilBeat: 2 }], 2.5)).toBe(judgeRow([], 2.5));
  });

  test('takes a note off at its beat, judged or not, in a chart with #SCROLL or #SPEED', () => {
    const note = { channel: '11', beat: 1, seconds: 0.5 };
    const changing = [{ beat: 2, speed: 2 }];
    for (const timeline of [{ scrollTimeline: changing }, { speedTimeline: changing }]) {
      expect(judgeRow([note], 1, timeline)).not.toBe(judgeRow([], 1, timeline));
      expect(judgeRow([note], 1.5, timeline)).toBe(judgeRow([], 1.5, timeline));
    }
  });

  test('takes a FREE ZONE off at its end: nothing judges it', () => {
    const lanes = [{ channel: '16', key: 'a', isScratch: true }];
    const zone = { channel: '17', beat: 1, seconds: 0.5, endBeat: 2, freeZone: true as const };
    expect(judgeRow([zone], 1.5, { lanes })).not.toBe(judgeRow([], 1.5, { lanes }));
    expect(judgeRow([zone], 2.5, { lanes })).toBe(judgeRow([], 2.5, { lanes }));
  });

  test('renders play progress indicator on the left side of a single playfield', () => {
    const lines = renderOutput([]);
    const playfieldLines = lines.filter((line) => isLeftProgressRailLine(line));

    expect(playfieldLines.length).toBeGreaterThan(0);
    expect(playfieldLines.every((line) => isLeftProgressRailLine(line))).toBe(true);
  });

  test('moves the play progress marker from top to bottom over time', () => {
    const openingLines = renderOutputRaw([], { currentSeconds: 0, totalSeconds: 10 }).filter((line) =>
      isLeftProgressRailLineRaw(line),
    );
    const endingLines = renderOutputRaw([], { currentSeconds: 10, totalSeconds: 10 }).filter((line) =>
      isLeftProgressRailLineRaw(line),
    );

    expect(openingLines.findIndex((line) => line.includes(PLAY_PROGRESS_HEAD_MARKER))).toBe(0);
    expect(endingLines.findIndex((line) => line.includes(PLAY_PROGRESS_HEAD_MARKER))).toBe(endingLines.length - 1);
  });

  test('stops the play progress rail at the judge line', () => {
    const lines = renderOutput([], { currentSeconds: 10, totalSeconds: 10 });
    const playfieldLineIndices = lines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => isLeftProgressRailLine(line))
      .map(({ index }) => index);
    const postPlayfieldLines = lines.slice((playfieldLineIndices.at(-1) ?? -1) + 1);

    expect(playfieldLineIndices.length).toBeGreaterThan(0);
    expect(postPlayfieldLines.some((line) => isLeftProgressRailLine(line))).toBe(false);
  });

  test('renders the 2P play progress indicator on the right side of split lanes', () => {
    const lines = renderOutput([], {
      laneDisplayMode: '5 KEY DP',
      lanes: [
        { channel: '16', key: 'LShift', isScratch: true },
        { channel: '26', key: 'RShift', isScratch: true },
      ],
      splitAfterIndex: 0,
    });
    const playfieldLines = lines.map((line) => line.trimEnd()).filter((line) => isLeftProgressRailLine(line));

    expect(playfieldLines.length).toBeGreaterThan(0);
    expect(playfieldLines.every((line) => isRightProgressRailLine(line))).toBe(true);
  });

  test('updates kitty BGA by double-buffering image ids instead of overwriting the visible image', () => {
    const chunks: string[] = [];
    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stdout.write;

    try {
      const tui = new PlayerTUI({
        mode: 'AUTO',
        laneDisplayMode: '5 KEY SP',
        title: 'test',
        lanes: [{ channel: '11', key: 'z' }],
        speed: 1,
        highSpeed: 1,
        judgeWindowMs: 100,
        stdoutIsTTY: true,
        stdinIsTTY: true,
        terminalImageProtocol: 'kitty',
      });
      tui.setTerminalSize(40, 24);
      tui.start();
      chunks.length = 0;

      tui.render({
        currentBeat: 0,
        currentSeconds: 0,
        totalSeconds: 10,
        summary: createSummary(),
        notes: [],
        bgaKittyImage: createKittyTestImage('frame-1', { r: 255, g: 0, b: 0 }),
      });
      const firstRender = chunks.join('');
      chunks.length = 0;

      tui.render({
        currentBeat: 1,
        currentSeconds: 1,
        totalSeconds: 10,
        summary: createSummary(),
        notes: [],
        bgaKittyImage: createKittyTestImage('frame-2', { r: 0, g: 255, b: 0 }),
      });
      const secondRender = chunks.join('');
      tui.stop();

      expect(firstRender).toContain('i=1337');
      expect(firstRender).toContain('a=T');
      expect(secondRender).toContain('i=1338');
      expect(secondRender).toContain('a=T');
      expect(secondRender).toContain('a=d,d=I,i=1337');
    } finally {
      process.stdout.write = originalWrite;
    }
  });

  test.each([
    [undefined, 200000, 'EX 2/2  SCORE 200000/200000'],
    ['plugout', 100000, 'EX 2/2  SCORE 100000/100000'],
    ['beatoraja', 2, 'EX 2/2'],
    ['dx', 2, 'EX 2/2'],
  ] as const)('shows the score of the ruleset the play is judged under (%s)', (judgeRuleset, score, text) => {
    const chunks: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      chunks.push(String(chunk));
      return true;
    });
    vi.useFakeTimers();
    try {
      const tui = new PlayerTUI({
        mode: 'AUTO',
        laneDisplayMode: '5 KEY SP',
        title: 'test',
        lanes: [{ channel: '11', key: 'z' }],
        speed: 1,
        highSpeed: 1,
        judgeWindowMs: 100,
        judgeRuleset,
        stdoutIsTTY: true,
        stdinIsTTY: true,
      });
      tui.setTerminalSize(80, 24);
      tui.start();
      const frame = {
        currentBeat: 0,
        currentSeconds: 0,
        totalSeconds: 10,
        summary: { ...createSummary(score), perfect: 1, exScore: 2 },
        notes: [],
      };
      // The score counts up to its value.
      tui.render(frame);
      vi.advanceTimersByTime(60_000);
      tui.render(frame);
      tui.stop();
      const readouts = stripANSI(chunks.join('')).match(/(?<=NOTES 1\/1 {2})EX \S+(?: {2}SCORE \S+)?/g);
      expect(readouts?.at(-1)).toBe(text);
    } finally {
      vi.useRealTimers();
      write.mockRestore();
    }
  });

  test('updates only changed rows after the first frame render', () => {
    const chunks: string[] = [];
    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stdout.write;

    try {
      const tui = new PlayerTUI({
        mode: 'AUTO',
        laneDisplayMode: '5 KEY SP',
        title: 'test',
        lanes: [{ channel: '11', key: 'z' }],
        speed: 1,
        highSpeed: 1,
        judgeWindowMs: 100,
        stdoutIsTTY: true,
        stdinIsTTY: true,
      });
      tui.setTerminalSize(40, 24);
      tui.start();
      chunks.length = 0;

      tui.render({
        currentBeat: 0,
        currentSeconds: 0,
        totalSeconds: 10,
        summary: createSummary(),
        notes: [],
      });
      const firstRender = chunks.join('');
      chunks.length = 0;

      tui.render({
        currentBeat: 0.5,
        currentSeconds: 0.25,
        totalSeconds: 10,
        summary: createSummary(),
        notes: [],
      });
      const secondRender = chunks.join('');
      tui.stop();

      expect(firstRender).toContain('\u001b[H');
      expect(firstRender).toContain('\n');
      expect(secondRender).not.toContain('\u001b[2J');
      expect(secondRender).not.toContain('\u001b[H');
      // eslint-disable-next-line no-control-regex
      expect(secondRender).toMatch(/\u001b\[\d+;1H/);
      expect(secondRender).not.toContain('\n');
      expect(secondRender.length).toBeLessThan(firstRender.length);
    } finally {
      process.stdout.write = originalWrite;
    }
  });

  describe('formatJudgeComboDisplay', () => {
    // The TUI's NOWJUDGE plate pairs the judge verdict with the running combo for clean hits, but a
    // beatoraja-compatible engine preserves combo through EMPTY POOR (kara-poor — phantom press without a
    // judged note). Without a verdict-side guard the combo number leaks into the POOR plate as
    // "POOR 5", which conflicts with LR2 visual convention. Same logic for BAD (combo IS broken on
    // BAD, but if the engine ever publishes BAD with a non-zero combo we still want the plate clean).
    const NOW_MS = 1_000;

    test('PERFECT shows the running combo', () => {
      // PERFECT renders as a rainbow blink — strip the ANSI to assert on the visible text.
      expect(stripANSI(formatJudgeComboDisplay('PERFECT', 153, NOW_MS, false))).toContain('GREAT 153');
    });

    test('GREAT shows the running combo', () => {
      expect(stripANSI(formatJudgeComboDisplay('GREAT', 50, NOW_MS, false))).toContain('GREAT 50');
    });

    test('GOOD shows the running combo', () => {
      expect(stripANSI(formatJudgeComboDisplay('GOOD', 5, NOW_MS, false))).toContain('GOOD 5');
    });

    test('POOR omits the combo number even when the engine preserves combo through EMPTY POOR', () => {
      const visible = stripANSI(formatJudgeComboDisplay('POOR', 5, NOW_MS, false));
      expect(visible).toContain('POOR');
      expect(visible).not.toMatch(/POOR\s+\d/);
    });

    test('BAD omits the combo number for the same reason', () => {
      const visible = stripANSI(formatJudgeComboDisplay('BAD', 3, NOW_MS, false));
      expect(visible).toContain('BAD');
      expect(visible).not.toMatch(/BAD\s+\d/);
    });

    test('combo of 0 produces a bare verdict for any judge', () => {
      expect(stripANSI(formatJudgeComboDisplay('GREAT', 0, NOW_MS, false))).toContain('GREAT');
      expect(stripANSI(formatJudgeComboDisplay('GREAT', 0, NOW_MS, false))).not.toMatch(/GREAT\s+\d/);
    });
  });
});

test('generic channel 16 and 17 notes use normal white keys rather than scratch or FREE ZONE colors', () => {
  const output = renderOutputRaw(
    [
      { channel: '16', beat: 0.1, seconds: 0.05 },
      { channel: '17', beat: 0.2, seconds: 0.1 },
    ],
    {
      laneDisplayMode: '8 KEY GENERIC',
      lanes: [
        { channel: '16', key: 'h', isScratch: false },
        { channel: '17', key: 'j', isScratch: false },
      ],
    },
  ).join('\n');
  expect(output).toContain('8 KEY GENERIC');
  expect(output).toContain('\u001b[38;2;255;255;255;4m');
  expect(output).not.toContain('\u001b[38;2;255;95;95;4m');
  expect(output).not.toContain('\u001b[38;2;95;135;255;4m');
});

test('chart text is visible as plain data and empty selections clear it without interpreting controls', () => {
  const output = renderOutputRaw([], { chartText: '譜面 <b>text</b>\n\u001b[31mRED\u0007' }).join('\n');
  expect(stripANSI(output)).toContain('TEXT  譜面 <b>text</b> RED ');
  expect(output).not.toContain('\u001b[31m');
  expect(output).not.toContain('\u0007');
  expect(renderOutputRaw([], { chartText: '' }).join('\n')).not.toContain('譜面');
  expect(renderOutputRaw([]).join('\n')).not.toContain('TEXT  ');
});

test('terminal display uses exact authored hi-speed beyond user limits and restores the user value on clear', () => {
  for (const value of [0.25, 0.77, 100]) {
    const output = renderOutputRaw([], { highSpeed: 2, chartOptions: { hiSpeed: value } }).join('\n');
    expect(stripANSI(output)).toContain(`HS x${value.toFixed(2)}`);
  }
  expect(stripANSI(renderOutputRaw([], { highSpeed: 2, chartOptions: {} }).join('\n'))).toContain('HS x2.0');
});

test('long chart text is cut to the terminal width by display columns and never wraps the layout', () => {
  // 40 columns: "TEXT  " (6) + 17 wide characters (34). A wide character that would straddle the edge is dropped.
  const lines = renderOutputRaw([], { chartText: '譜'.repeat(30) + 'abc'.repeat(20) }).map(stripANSI);
  const rows = lines.filter((line) => line.includes('TEXT'));
  expect(rows).toEqual([`TEXT  ${'譜'.repeat(17)}`]);
  // The text row replaces one lane row instead of adding a wrapped one.
  expect(lines.length).toBe(renderOutputRaw([], { chartText: 'short' }).length);
});

test('REVERSE flips the grid so a note near the line draws near the top', () => {
  const notes = [{ channel: '11', beat: 1, seconds: 0.5 }];
  const rowOf = (lines: string[]) => lines.findIndex((line) => line.includes('███'));
  const plain = renderOutput(notes);
  const reversed = renderOutput(notes, { chartOptions: { crazyReverse: 'REVERSE' } });
  expect(rowOf(reversed)).toBeGreaterThanOrEqual(0);
  expect(rowOf(plain)).toBeGreaterThan(rowOf(reversed));
  expect(reversed.length).toBe(plain.length);
});

test('DARK keeps the lane block and HIDJUDGE keeps the layout', () => {
  expect(renderOutput([], { chartOptions: { crazyDark: 'DARK2', crazyJudge: 'HIDJUDGE' } }).length).toBe(
    renderOutput([]).length,
  );
});
