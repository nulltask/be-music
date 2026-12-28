/** What the browser harness works out from its recordings: frame figures, sampled bytes, and the tables it prints. */

/** How a run of animation frames went, from the time between each two of them. */
export interface FrameFigures {
  frames: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  over17: number;
  over33: number;
}

/** One capture: a stretch of play, a screen, or a load. The figures a browser cannot give are left out. */
export interface CaptureSummary extends FrameFigures {
  name: string;
  elapsedMs: number;
  /** The skin family drawing the screen when the capture ended. */
  family?: string;
  /** Time in JavaScript per frame. */
  scriptMsPerFrame?: number;
  /** Bytes allocated per frame, by sampling. */
  allocatedKBPerFrame?: number;
  /** Bytes a one-off action such as a load allocated, in place of the per-frame figures. */
  allocatedMB?: number;
  garbageCollections?: { minor: number; major: number; pauseMs: number };
  /** What was left after a full collection when the capture ended. */
  heapMB?: number;
  buffersMB?: number;
}

export function summarizeFrames(intervals: readonly number[]): FrameFigures {
  if (intervals.length === 0) throw new Error('No animation frame was recorded');
  const sorted = [...intervals].sort((a, b) => a - b);
  const quantile = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
  return {
    frames: sorted.length,
    p50: quantile(0.5),
    p95: quantile(0.95),
    p99: quantile(0.99),
    max: sorted.at(-1)!,
    over17: sorted.filter((value) => value > 16.7).length,
    over33: sorted.filter((value) => value > 33.4).length,
  };
}

interface SamplingNode {
  selfSize: number;
  children: readonly SamplingNode[];
}

/** All the bytes of a sampling heap profile. */
export function sampledBytes(node: SamplingNode): number {
  return node.children.reduce((total, child) => total + sampledBytes(child), node.selfSize);
}

/** A stack WebKit's sampling profiler took, the running function first. */
export interface WebKitStackTrace {
  /** In seconds. */
  timestamp: number;
  stackFrames: ReadonlyArray<{ name: string; url: string; line: number; column: number }>;
}

interface CPUProfileNode {
  id: number;
  callFrame: { functionName: string; scriptId: string; url: string; lineNumber: number; columnNumber: number };
  children: number[];
}

/** The part of the `.cpuprofile` format DevTools needs to open a profile. */
export interface CPUProfile {
  nodes: CPUProfileNode[];
  startTime: number;
  endTime: number;
  samples: number[];
  timeDeltas: number[];
}

/** WebKit samples about once a millisecond, and only while JavaScript runs. */
const WEBKIT_SAMPLE_US = 1000;

/**
 * WebKit's sampled stacks as a `.cpuprofile`, so one tool reads the profiles of both browsers. The time between two
 * samples far apart becomes `(idle)`, which the format would otherwise count towards the function sampled last.
 */
export function toCPUProfile(traces: readonly WebKitStackTrace[]): CPUProfile {
  const outside = (id: number, functionName: string, children: number[]): CPUProfileNode => ({
    id,
    callFrame: { functionName, scriptId: '0', url: '', lineNumber: -1, columnNumber: -1 },
    children,
  });
  const idle = outside(2, '(idle)', []);
  const root = outside(1, '(root)', [idle.id]);
  const nodes = [root, idle];
  const byCaller = new Map<string, CPUProfileNode>();
  const samples: number[] = [];
  const timeDeltas: number[] = [];
  const startTime = Math.round((traces[0]?.timestamp ?? 0) * 1e6);
  let last = startTime;
  for (const { timestamp, stackFrames } of traces) {
    let node = root;
    for (let depth = stackFrames.length - 1; depth >= 0; depth -= 1) {
      const { name, url, line, column } = stackFrames[depth]!;
      const key = `${node.id}\n${name}\n${url}\n${line}\n${column}`;
      let child = byCaller.get(key);
      if (!child) {
        child = {
          id: nodes.length + 1,
          // WebKit counts lines and columns from 1, the format from 0.
          callFrame: { functionName: name, scriptId: '0', url, lineNumber: line - 1, columnNumber: column - 1 },
          children: [],
        };
        nodes.push(child);
        node.children.push(child.id);
        byCaller.set(key, child);
      }
      node = child;
    }
    const at = Math.round(timestamp * 1e6);
    if (at - last > 2 * WEBKIT_SAMPLE_US) {
      samples.push(idle.id);
      timeDeltas.push(WEBKIT_SAMPLE_US);
      last += WEBKIT_SAMPLE_US;
    }
    samples.push(node.id);
    timeDeltas.push(at - last);
    last = at;
  }
  return { nodes, startTime, endTime: last, samples, timeDeltas };
}

const COLUMNS: ReadonlyArray<{ title: string; read: (row: CaptureSummary) => number | undefined; digits: number }> = [
  { title: 'time', read: (row) => row.elapsedMs, digits: 0 },
  { title: 'p50', read: (row) => row.p50, digits: 1 },
  { title: 'p99', read: (row) => row.p99, digits: 1 },
  { title: 'max', read: (row) => row.max, digits: 1 },
  { title: 'over 33 ms', read: (row) => row.over33, digits: 0 },
  { title: 'script ms/f', read: (row) => row.scriptMsPerFrame, digits: 2 },
  { title: 'KB/f', read: (row) => row.allocatedKBPerFrame, digits: 0 },
  { title: 'allocated MB', read: (row) => row.allocatedMB, digits: 0 },
  { title: 'GC ms', read: (row) => row.garbageCollections?.pauseMs, digits: 1 },
  { title: 'heap MB', read: (row) => row.heapMB, digits: 0 },
  { title: 'buffers MB', read: (row) => row.buffersMB, digits: 0 },
];

/**
 * The captures as a Markdown table, one row each; with `before`, each figure as `before → after`. A column no capture has
 * is left out.
 */
export function formatCaptures(captures: readonly CaptureSummary[], before?: readonly CaptureSummary[]): string {
  const baseline = new Map(before?.map((row) => [row.name, row]));
  const columns = COLUMNS.filter(({ read }) => captures.some((row) => read(row) !== undefined));
  const lines = [
    `| capture | ${columns.map(({ title }) => title).join(' | ')} |`,
    `| --- |${' ---: |'.repeat(columns.length)}`,
  ];
  for (const row of captures) {
    const base = baseline.get(row.name);
    const cells = columns.map(({ read, digits }) => {
      const show = (value: number | undefined) => value?.toFixed(digits) ?? '–';
      return base ? `${show(read(base))} → ${show(read(row))}` : show(read(row));
    });
    lines.push(`| ${row.name} | ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}
