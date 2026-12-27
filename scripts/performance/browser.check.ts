/** Profiles the player in a browser; `docs/player-performance.md` describes the scenarios, settings and output. */
import { mkdir, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { test, expect, SONGS } from '../../packages/app-play/e2e/support.ts';
import { formatCaptures, summarizeFrames, type CaptureSummary } from './measure.ts';
import { chromiumProfiler, END_MARK, START_MARK, webkitProfiler } from './profilers.ts';

const env = process.env;
const out = env.PERF_OUTPUT ?? 'tmp/remaining-work/performance/current';
const captureMs = Number(env.PERF_SECONDS ?? '15') * 1000;
const trials = Number(env.PERF_TRIALS ?? '3');
const skins = env.PERF_SKINS?.split(',') ?? [];
const families = env.PERF_FAMILIES?.split(',') ?? (skins.length > 0 ? [] : ['built-in', 'native', 'lr2', 'beatoraja']);

test('capture real-skin CPU and allocation profiles', async ({ player, browserName }) => {
  await mkdir(out, { recursive: true });
  const errors: string[] = [];
  player.page.on('pageerror', (e) => errors.push(e.message));
  await player.open(
    { 'be-music.built-in-skin': 'synesthesia', 'be-music.skin-effects': env.PERF_EFFECTS ?? 'full' },
    env.PERF_RENDERER ? { renderer: env.PERF_RENDERER } : {},
  );
  await player.drop('songs', { prefix: SONGS });
  const sample = !env.PERF_FRAMES_ONLY;
  const profiler =
    browserName === 'webkit'
      ? sample
        ? await webkitProfiler(player.page)
        : undefined
      : await chromiumProfiler(player.page, { sample, throttle: Number(env.PERF_CPU_THROTTLE ?? '1') });
  const summaries: CaptureSummary[] = [];

  /**
   * Starts a capture; what it returns ends it, writes its files and adds its summary. A `oneOff` action, such as a load,
   * has its allocations in all rather than per frame.
   */
  async function begin(name: string, { oneOff = false } = {}): Promise<() => Promise<void>> {
    await profiler?.start();
    const stopFrames = await player.page.evaluateHandle(
      ([startMark, endMark]) => {
        const frames: number[] = [];
        let last: number | undefined;
        let request = requestAnimationFrame(tick);
        function tick(now: number) {
          if (last !== undefined) frames.push(now - last);
          last = now;
          request = requestAnimationFrame(tick);
        }
        performance.mark(startMark);
        return () => {
          performance.mark(endMark);
          cancelAnimationFrame(request);
          return frames;
        };
      },
      [START_MARK, END_MARK] as const,
    );
    const start = Date.now();
    return async () => {
      const elapsedMs = Date.now() - start;
      const frames = await stopFrames.evaluate((stop) => stop());
      await stopFrames.dispose();
      const { scriptMs, allocatedMB, ...figures } = (await profiler?.stop(`${out}/${name}`)) ?? {};
      const summary: CaptureSummary = {
        name,
        elapsedMs,
        family: (await player.state()).scene.family,
        ...summarizeFrames(frames),
        ...(oneOff
          ? { allocatedMB }
          : {
              scriptMsPerFrame: scriptMs && scriptMs / frames.length,
              allocatedKBPerFrame: allocatedMB && (allocatedMB * 1024) / frames.length,
            }),
        ...figures,
      };
      summaries.push(summary);
      await writeFile(`${out}/${name}.json`, JSON.stringify({ summary, frames }, null, 2));
      await player.page.screenshot({ path: `${out}/${name}.png` });
    };
  }

  async function capture(name: string, action: () => Promise<unknown>, options?: { oneOff: boolean }): Promise<void> {
    const end = await begin(name, options);
    await action();
    await end();
  }

  /** Plays the performance chart on AUTO and captures it once the play is under way. */
  async function capturePlay(name: string): Promise<void> {
    await player.setOption(['Play options'], 'Auto play', true);
    await player.browseTo(SONGS, 'Performance chart');
    await player.key('Enter');
    await player.waitFor((s) => s.scene.kind === 'play' && (s.play?.seconds ?? 0) > 5, 'warm gameplay', 120000);
    for (let trial = 1; trial <= trials; trial++)
      await capture(`${name}-play-${trial}`, () => player.page.waitForTimeout(captureMs));
    await player.key('Escape');
    const stopped = await player.waitFor(
      (s) => s.scene.kind === 'select' || s.scene.kind === 'result',
      'stopped play',
      30000,
    );
    if (stopped.scene.kind === 'result') await player.leaveResult();
    await player.waitFor((s) => s.scene.kind === 'select', 'select');
  }

  for (const family of families) {
    if (family === 'native') await player.setOption(['Skin & display'], 'Built-in skin', 'Native (DOM + Canvas)');
    else if (family !== 'built-in') await player.drop(`real/${family}`);
    await player.waitFor(
      (s) => s.scene.kind === 'select' && s.scene.family === (family === 'native' ? 'built-in' : family),
      'family select',
      300000,
    );
    await capturePlay(family);
  }

  for (const skin of skins) {
    const name = basename(skin);
    const label = name.replaceAll(/[^\w-]+/g, '_');
    let end = (): Promise<void> => Promise.resolve();
    // The clock starts once the files are in the page, so the load is the player's own work.
    await player.drop(`real-skins/${name}`, {
      prefix: name,
      beforeDrop: async () => void (end = await begin(`${label}-load`, { oneOff: true })),
    });
    await end();
    await player.waitFor((s) => s.scene.kind === 'select', 'the skin’s select screen', 300000);
    await player.page.waitForTimeout(1500);
    await capture(`${label}-select`, () => player.page.waitForTimeout(captureMs));
    await capturePlay(label);
  }

  if (!env.PERF_FAMILIES && skins.length === 0) {
    await capture('bulk-drop', () => player.drop('bulk', { prefix: 'Bulk' }), { oneOff: true });
    await player.openFolder('Bulk');
    await capture('select-scroll', async () => {
      for (let i = 0; i < 150; i++) {
        await player.key('ArrowDown');
        await player.page.waitForTimeout(50);
      }
    });
  }
  await writeFile(`${out}/summary.json`, JSON.stringify({ browser: browserName, summaries, errors }, null, 2));
  console.log(`\n${formatCaptures(summaries)}\n`);
  expect(errors).toEqual([]);
});
