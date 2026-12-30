import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import {
  computeChartFingerprint,
  computePlayFingerprint,
  createChartFingerprintDocument,
  createPlayFingerprintDocument,
  resolveChart,
} from '@be-music/chart-model';
import { parseBMS, resolveBMSControlFlowWithDraws } from '@be-music/chart-parser/core';
import {
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayNote,
  createReplayRules,
} from '@be-music/player-engine/replay';
import type { Env } from '../env.ts';

const MIGRATIONS_DIR = join(import.meta.dirname, '../..', 'migrations');
export const ORIGIN = 'http://localhost';

/** A workerd-backed D1 database and R2 bucket with every migration applied (test only). */
export async function startTestBindings(): Promise<{ env: Env; dispose: () => Promise<void> }> {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-10-01',
      d1Databases: ['DB'],
      r2Buckets: ['BLOBS'],
    }),
  );
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  const BLOBS = (await mf.getR2Bucket('BLOBS')) as unknown as R2Bucket;
  const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
  for (const file of files) {
    const text = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
    for (const statement of text.split('--> statement-breakpoint')) {
      if (statement.trim().length > 0) await DB.prepare(statement).run();
    }
  }
  return {
    env: { DB, BLOBS, BETTER_AUTH_SECRET: 'test-secret-that-is-long-enough-for-better-auth' },
    dispose: () => mf.dispose(),
  };
}

/** Lists a chart publicly, as enough players or a difficulty table do. */
export async function listChart(env: Env, chartFingerprint: string): Promise<void> {
  await env.DB.prepare("update chart set status = 'listed' where chart_fingerprint = ?").bind(chartFingerprint).run();
}

/** Signs in anonymously and returns the session cookie. */
export async function signInAnonymously(
  fetchApp: (path: string, init?: RequestInit) => Promise<Response>,
): Promise<string> {
  const response = await fetchApp('/api/auth/sign-in/anonymous', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: '{}',
  });
  if (!response.ok) throw new Error(`anonymous sign-in failed: ${response.status} ${await response.text()}`);
  const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]);
  return cookies.join('; ');
}

export interface TestChart {
  text: string;
  /** The chart parsed (`BeMusicJSON`), as a client sends a stage chart. */
  json: ReturnType<typeof parseBMS>;
  chartFingerprint: string;
  playFingerprint: string;
  chartDocument: unknown;
  playDocument: unknown;
}

/**
 * One outcome of a chart with `#RANDOM`: `lines` hold the control flow, and `value` is what its single `#RANDOM range`
 * drew. The chart fingerprint and document are the whole chart's, the play ones this outcome's, and `json` is the
 * chart as played.
 */
export function makeRandomChart(lines: readonly string[], range: number, value: number): TestChart {
  const text = ['#PLAYER 1', '#BPM 120', ...lines].join('\n');
  const source = parseBMS(text);
  const json = resolveBMSControlFlowWithDraws(source, [{ command: 'RANDOM', range, value }]);
  const options = { chartPath: undefined };
  return {
    text,
    json,
    chartFingerprint: computeChartFingerprint(source, options),
    playFingerprint: computePlayFingerprint(json, options),
    chartDocument: createChartFingerprintDocument(source, options),
    playDocument: createPlayFingerprintDocument(json, options),
  };
}

/** A chart without control flow (both fingerprints equal) built from `#xxxyy:` object lines. */
export function makeChart(lines: readonly string[]): TestChart {
  const text = ['#PLAYER 1', '#BPM 120', ...lines].join('\n');
  const json = parseBMS(text);
  const options = { chartPath: undefined };
  return {
    text,
    json,
    chartFingerprint: computeChartFingerprint(json, options),
    playFingerprint: computePlayFingerprint(json, options),
    chartDocument: createChartFingerprintDocument(json, options),
    playDocument: createPlayFingerprintDocument(json, options),
  };
}

/**
 * A replay of `chart`: its notes as the chart places them (`noteCount` of them, which the server checks against the
 * play document); `hits` of them, from note `skip` on, are pressed dead on (PGREAT), the rest are never pressed.
 */
export function makeReplay(
  chart: TestChart,
  options: {
    noteCount: number;
    hits: number;
    skip?: number;
    play?: Partial<BeMusicReplay['play']>;
    chart?: Partial<BeMusicReplay['chart']>;
  },
): BeMusicReplay {
  const skip = options.skip ?? 0;
  const inputs: ReplayInputEvent[] = [];
  const resolved = resolveChart(chart.json);
  const bpms = resolved.timing.tempoPoints.map(({ bpm }) => bpm);
  const bpmRange = { min: Math.min(...bpms), max: Math.max(...bpms) };
  const notes: ReplayNote[] = resolved.notes.map((note) => ({
    channel: note.channel,
    timeUs: Math.round(note.seconds * 1e6),
    ...(note.kind !== 'ln' || note.endSeconds === undefined
      ? { type: 'normal' }
      : note.freeZone === true
        ? { type: 'freezone', endTimeUs: Math.round(note.endSeconds * 1e6) }
        : { type: 'long', endTimeUs: Math.round(note.endSeconds * 1e6), lnMode: note.lnMode ?? resolved.lnMode }),
  }));
  if (notes.length !== options.noteCount) {
    throw new Error(`makeReplay: the chart has ${notes.length} notes, not ${options.noteCount}`);
  }
  for (const [index, { channel, timeUs }] of notes.entries()) {
    if (index >= skip && index < skip + options.hits) {
      inputs.push({ timeUs, action: 'down', channels: [channel], source: 0 });
      inputs.push({ timeUs: timeUs + 50_000, action: 'up', channels: [channel], source: 0 });
    }
  }
  return {
    format: 'be-music-replay',
    version: '0.0.0',
    createdAt: '2026-10-13T00:00:00.000Z',
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      title: 'Test Song',
      sourceFormat: 'bms',
      laneMode: resolved.layouts[0]!.label,
      lnMode: resolved.lnMode,
      judgeRank: {},
      bpmRange,
      notes,
      chartFingerprint: chart.chartFingerprint,
      playFingerprint: chart.playFingerprint,
      ...options.chart,
    },
    inputs,
    play: {
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      gauge: { p1: 'EASY' },
      ...options.play,
      inputSources: options.play?.inputSources ?? [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
    },
  };
}

/** A gzipped submission request body. */
export function submissionBody(
  replay: unknown,
  playDocument: unknown,
  chartDocument?: unknown,
): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(
    gzipSync(JSON.stringify({ replay, playDocument, ...(chartDocument !== undefined ? { chartDocument } : {}) })),
  );
}
