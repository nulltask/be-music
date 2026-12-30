/**
 * Loudness measurements kept across plays: by a key of what the analysis mix is made of (its rules, the meter,
 * the chart's sounds and the contents of the samples they play), so a chart measures once until any of that changes.
 * The host keeps them where it likes ({@link configureLoudnessMeasurementStore}, IndexedDB in the web player); without
 * a store they last for the page. Only measured values are kept: the policy (target, ceiling, boost cap) and whether
 * normalization is on are not part of the key, so changing them measures nothing again.
 */
import { resolveBmsWAVResources } from '@be-music/chart-model';
import { LOUDNESS_ANALYSIS_CHANNELS, type LoudnessMeasurement } from './loudness.ts';
import {
  describeLoudnessMix,
  LOUDNESS_MIX_VERSION,
  type LoudnessMixInput,
  type LoudnessMixPlan,
} from './loudness-render.ts';
import { decodedSampleKey } from './web-audio-session.ts';

/** Version of {@link LoudnessCacheRecord}'s shape. */
export const LOUDNESS_CACHE_SCHEMA_VERSION = 0;

/** One kept measurement. */
export interface LoudnessCacheRecord {
  readonly schemaVersion: typeof LOUDNESS_CACHE_SCHEMA_VERSION;
  /** The meter that measured it (`LOUDNESS_ANALYZER_VERSION`, such as `bs1770-js-v0`). */
  readonly analyzerVersion: string;
  /** The rules the mix was made by (`LOUDNESS_MIX_VERSION`). */
  readonly mixVersion: string;
  /** SHA-256 of the mix's sounds and settings (`describeLoudnessMix`). */
  readonly chartHash: string;
  /** SHA-256 of each played sample's PCM, by sample key. */
  readonly audioAssetsHash: string;
  /** The rate the mix rendered at (`LoudnessMixPlan.sampleRate`). */
  readonly sampleRate: number;
  readonly channels: typeof LOUDNESS_ANALYSIS_CHANNELS;
  readonly integratedLufs: number;
  readonly truePeakDbtp: number;
  readonly durationSeconds: number;
  /** When it was measured (ms since the epoch). */
  readonly analyzedAt: number;
}

/** Where measurements are kept. A failing `set` loses only that record; a failing `get` reads as a miss. */
export interface LoudnessMeasurementStore {
  get(key: string): Promise<unknown>;
  set(key: string, record: LoudnessCacheRecord): Promise<void>;
}

/** A store for the page alone: what the player uses until the host configures another. */
export function createMemoryLoudnessMeasurementStore(): LoudnessMeasurementStore {
  const records = new Map<string, LoudnessCacheRecord>();
  return {
    get: async (key) => records.get(key),
    set: async (key, record) => {
      records.set(key, record);
    },
  };
}

let store: LoudnessMeasurementStore = createMemoryLoudnessMeasurementStore();

/** Keeps measurements in `next` from now on; `undefined` goes back to a store for the page alone. */
export function configureLoudnessMeasurementStore(next: LoudnessMeasurementStore | undefined): void {
  store = next ?? createMemoryLoudnessMeasurementStore();
}

/** The store measurements are kept in. */
export function loudnessMeasurementStore(): LoudnessMeasurementStore {
  return store;
}

/** What a record must match to be used: the key's parts it was written for. */
export interface LoudnessCacheIdentity {
  readonly key: string;
  readonly analyzerVersion: string;
  readonly chartHash: string;
  readonly audioAssetsHash: string;
  /** The rate the mix renders at. */
  readonly sampleRate: number;
}

/** Whether `value` is a record of this schema for `identity`, with finite measured values. */
export function isValidLoudnessCacheRecord(
  value: unknown,
  identity: LoudnessCacheIdentity,
): value is LoudnessCacheRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Partial<Record<keyof LoudnessCacheRecord, unknown>>;
  return (
    record.schemaVersion === LOUDNESS_CACHE_SCHEMA_VERSION &&
    record.analyzerVersion === identity.analyzerVersion &&
    record.mixVersion === LOUDNESS_MIX_VERSION &&
    record.chartHash === identity.chartHash &&
    record.audioAssetsHash === identity.audioAssetsHash &&
    record.sampleRate === identity.sampleRate &&
    record.channels === LOUDNESS_ANALYSIS_CHANNELS &&
    typeof record.integratedLufs === 'number' &&
    Number.isFinite(record.integratedLufs) &&
    typeof record.truePeakDbtp === 'number' &&
    Number.isFinite(record.truePeakDbtp) &&
    typeof record.durationSeconds === 'number' &&
    Number.isFinite(record.durationSeconds) &&
    typeof record.analyzedAt === 'number'
  );
}

/** The record to keep for `measurement` of the mix `identity` names. */
export function createLoudnessCacheRecord(
  identity: LoudnessCacheIdentity,
  measurement: LoudnessMeasurement,
  durationSeconds: number,
  analyzedAt: number,
): LoudnessCacheRecord {
  return {
    schemaVersion: LOUDNESS_CACHE_SCHEMA_VERSION,
    analyzerVersion: identity.analyzerVersion,
    mixVersion: LOUDNESS_MIX_VERSION,
    chartHash: identity.chartHash,
    audioAssetsHash: identity.audioAssetsHash,
    sampleRate: identity.sampleRate,
    channels: LOUDNESS_ANALYSIS_CHANNELS,
    integratedLufs: measurement.integratedLufs,
    truePeakDbtp: measurement.truePeakDbtp,
    durationSeconds,
    analyzedAt,
  };
}

/** SHA-256 of `data` in hex; throws where Web Crypto is unavailable (an insecure context). */
async function sha256Hex(data: BufferSource): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) throw new Error('Web Crypto is unavailable');
  const digest = new Uint8Array(await subtle.digest('SHA-256', data));
  let hex = '';
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

/** The PCM a digest reads: an `AudioBuffer`'s shape and channels. */
type DigestBuffer = Pick<AudioBuffer, 'numberOfChannels' | 'sampleRate' | 'length' | 'getChannelData'>;

const bufferDigests = new WeakMap<DigestBuffer, Promise<string>>();

/**
 * SHA-256 of a buffer's rate, length and every channel's samples. Remembered per buffer, so a sample the audio service
 * keeps for a retry is hashed once.
 */
export function digestAudioBuffer(buffer: DigestBuffer): Promise<string> {
  let digest = bufferDigests.get(buffer);
  if (digest === undefined) {
    digest = (async () => {
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
        sha256Hex(buffer.getChannelData(channel)),
      );
      return [
        `${buffer.sampleRate}:${buffer.length}:${buffer.numberOfChannels}`,
        ...(await Promise.all(channels)),
      ].join(':');
    })();
    bufferDigests.set(buffer, digest);
    // A failure is not remembered.
    digest.catch(() => bufferDigests.delete(buffer));
  }
  return digest;
}

/**
 * The key a measurement of `plan` is kept under, with the parts a record must match. Hashes every sample the plan plays,
 * as the play's session finds it: a slot's prepared buffer first, else the path's decode.
 */
export async function resolveLoudnessCacheIdentity(
  input: LoudnessMixInput,
  plan: LoudnessMixPlan,
  analyzerVersion: string,
): Promise<LoudnessCacheIdentity> {
  const wavResources = resolveBmsWAVResources(input.resolved.source);
  const midiFiles = new Map((input.midiFiles ?? []).map(({ event, buffer }) => [event.value, buffer]));
  const keys = [
    ...new Set(plan.sounds.flatMap((sound) => (sound.sampleKey === undefined ? [] : [sound.sampleKey]))),
  ].sort();
  // The samples hash side by side: Web Crypto digests off the main thread.
  const assets = await Promise.all(
    keys.flatMap((key) => {
      const midiFile = midiFiles.get(key);
      if (midiFile !== undefined) return [digestAudioBuffer(midiFile).then((digest) => `${key}=${digest}`)];
      const path = wavResources[key];
      if (typeof path !== 'string') return [];
      const buffer =
        input.decodedSamples.get(decodedSampleKey(path, key)) ?? input.decodedSamples.get(decodedSampleKey(path));
      return [
        buffer === undefined
          ? Promise.resolve(`${key}=missing`)
          : digestAudioBuffer(buffer).then((digest) => `${key}=${digest}`),
      ];
    }),
  );
  const encoder = new TextEncoder();
  const chartHash = await sha256Hex(encoder.encode(describeLoudnessMix(input, plan)));
  const audioAssetsHash = await sha256Hex(encoder.encode(assets.join('\n')));
  const key = await sha256Hex(
    encoder.encode(
      JSON.stringify([
        LOUDNESS_CACHE_SCHEMA_VERSION,
        analyzerVersion,
        LOUDNESS_MIX_VERSION,
        chartHash,
        audioAssetsHash,
        plan.sampleRate,
        LOUDNESS_ANALYSIS_CHANNELS,
      ]),
    ),
  );
  return { key, analyzerVersion, chartHash, audioAssetsHash, sampleRate: plan.sampleRate };
}
