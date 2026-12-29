import { expect } from 'vite-plus/test';
import { createApp } from '../app.ts';
import { openDatabase } from '../db/client.ts';
import { makeChart, makeReplay, submissionBody, signInAnonymously, ORIGIN, startTestBindings } from './support.ts';

export async function insightsFixture() {
  const { env, dispose } = await startTestBindings();
  const db = openDatabase(env.DB);
  const app = createApp({ chartsetLookup: async () => undefined });
  const request = (path: string, init?: RequestInit) => Promise.resolve(app.request(ORIGIN + path, init, env));
  const cookie = await signInAnonymously(request);
  const chart = makeChart(['#00111:0101010101010101', '#00211:01010000']);
  const fingerprint = chart.chartFingerprint;
  const replay = makeReplay(chart, { noteCount: 10, hits: 4, play: { gauge: { p1: 'DEATH' }, endOnFailure: true } });
  const response = await request('/api/v0/scores', {
    method: 'POST',
    headers: { cookie, origin: ORIGIN, 'content-encoding': 'gzip', 'content-type': 'application/json' },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status).toBe(201);
  const { scoreId } = (await response.json()) as { scoreId: string };
  const list = () =>
    env.DB.prepare("update chart set status='listed' where chart_fingerprint=?").bind(fingerprint).run();
  return { env, db, dispose, request, cookie, fingerprint, scoreId, list };
}
