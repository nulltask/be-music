/** Records the CPU, the allocations and the garbage collector of a page, in Chromium and in WebKit. */
import { writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { sampledBytes, toCPUProfile, type CaptureSummary, type WebKitStackTrace } from './measure.ts';

/** What a profiler adds to a capture, before its per-frame figures are worked out. */
export type ProfilerFigures = Pick<CaptureSummary, 'garbageCollections' | 'heapMB' | 'buffersMB' | 'allocatedMB'> & {
  scriptMs?: number;
};

export interface Profiler {
  start(): Promise<void>;
  /** Ends the recording, writes the profiles as `<path>.cpuprofile` and `<path>.heapprofile`, and reads the figures. */
  stop(path: string): Promise<ProfilerFigures>;
}

const MB = 1024 * 1024;
/** Marks around a capture, to tell the page's own trace events in it from the others. */
export const START_MARK = 'be-music-perf-start';
export const END_MARK = 'be-music-perf-end';

/**
 * Chromium's profilers through its DevTools protocol. `sample: false` leaves the CPU and allocation profilers and the
 * trace out, whose own work lengthens the frames, and keeps the figures that cost nothing.
 */
export async function chromiumProfiler(
  page: Page,
  { sample, throttle }: { sample: boolean; throttle: number },
): Promise<Profiler> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Profiler.enable');
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });

  interface TraceEvent {
    pid: number;
    tid: number;
    ts: number;
    name: string;
    ph: string;
    dur?: number;
  }
  let events: TraceEvent[] = [];
  // Tracing includes other renderer threads and workers; the marks tell the page's own.
  cdp.on('Tracing.dataCollected', ({ value }) => {
    // CDP leaves trace event payloads untyped.
    for (const event of value as unknown as TraceEvent[]) {
      if (/^(?:MinorGC|MajorGC)$/.test(event.name) || event.name === START_MARK || event.name === END_MARK)
        events.push(event);
    }
  });
  const scriptSeconds = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find(({ name }) => name === 'ScriptDuration')?.value ?? 0;
  };
  let scriptBefore = 0;

  return {
    async start() {
      await cdp.send('HeapProfiler.collectGarbage');
      scriptBefore = await scriptSeconds();
      if (!sample) return;
      events = [];
      await cdp.send('HeapProfiler.startSampling', {
        samplingInterval: 16384,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true,
      });
      await cdp.send('Profiler.start');
      await cdp.send('Tracing.start', {
        categories: 'devtools.timeline,blink.user_timing',
        transferMode: 'ReportEvents',
      });
    },
    async stop(path) {
      const figures: ProfilerFigures = {};
      if (sample) {
        const complete = new Promise<void>((resolve) => cdp.once('Tracing.tracingComplete', () => resolve()));
        await cdp.send('Tracing.end');
        await complete;
        const { profile: cpu } = await cdp.send('Profiler.stop');
        const { profile: heap } = await cdp.send('HeapProfiler.stopSampling');
        await writeFile(`${path}.cpuprofile`, JSON.stringify(cpu));
        await writeFile(`${path}.heapprofile`, JSON.stringify(heap));
        figures.allocatedMB = sampledBytes(heap.head) / MB;
        figures.garbageCollections = pauses(events);
      }
      figures.scriptMs = ((await scriptSeconds()) - scriptBefore) * 1000;
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
      figures.heapMB = usedSize / MB;
      figures.buffersMB = backingStorageSize / MB;
      return figures;
    },
  };

  function pauses(all: readonly TraceEvent[]): NonNullable<ProfilerFigures['garbageCollections']> {
    const start = all.find(({ name }) => name === START_MARK);
    const end = all.find(({ name }) => name === END_MARK);
    if (!start || !end) throw new Error('Missing page trace marks');
    const found = { minor: 0, major: 0, pauseMs: 0 };
    for (const { ph, pid, tid, ts, name, dur = 0 } of all) {
      if (ph !== 'X' || pid !== start.pid || tid !== start.tid || ts < start.ts || ts >= end.ts) continue;
      if (name === 'MinorGC') found.minor += 1;
      else if (name === 'MajorGC') found.major += 1;
      else continue;
      found.pauseMs += dur / 1000;
    }
    return found;
  }
}

/** The part of WebKit's inspector session this file uses. */
interface InspectorSession {
  send(method: string, params?: object): Promise<unknown>;
  on(event: string, listener: (payload: never) => void): void;
  once(event: string, listener: (payload: never) => void): void;
}

/**
 * WebKit's sampling profiler and garbage collector events. Playwright has no public way to them, so this reaches for the
 * inspector session it drives the page with; a Playwright release that moves it fails here, by name.
 */
export async function webkitProfiler(page: Page): Promise<Profiler> {
  const internals = page as unknown as {
    _connection?: { toImpl?: (page: Page) => { delegate?: { _session?: InspectorSession } } | undefined };
  };
  const session = internals._connection?.toImpl?.(page)?.delegate?._session;
  if (!session) throw new Error('This Playwright does not expose its WebKit session; use PERF_FRAMES_ONLY=1');
  await session.send('Heap.enable');
  let collections: Array<{ type: string; startTime: number; endTime: number }> = [];
  session.on('Heap.garbageCollected', ({ collection }: { collection: (typeof collections)[number] }) => {
    collections.push(collection);
  });

  return {
    async start() {
      await session.send('Heap.gc');
      collections = [];
      await session.send('ScriptProfiler.startTracking', { includeSamples: true });
    },
    async stop(path) {
      const during = collections;
      const complete = new Promise<{ samples?: { stackTraces: WebKitStackTrace[] } }>((resolve) =>
        session.once('ScriptProfiler.trackingComplete', resolve),
      );
      await session.send('ScriptProfiler.stopTracking');
      const { samples } = await complete;
      await writeFile(`${path}.cpuprofile`, JSON.stringify(toCPUProfile(samples?.stackTraces ?? [])));
      return {
        garbageCollections: {
          minor: during.filter(({ type }) => type === 'partial').length,
          major: during.filter(({ type }) => type === 'full').length,
          pauseMs: during.reduce((total, { startTime, endTime }) => total + (endTime - startTime) * 1000, 0),
        },
      };
    },
  };
}
