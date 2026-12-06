import { execFileSync } from 'node:child_process';
import { totalmem } from 'node:os';
import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

/**
 * The course browser checklist run end to end (`docs/player-browser.md#browser-verification`): the player is built and served on a free
 * port, the checklist fixtures (charts, course files, minimal LR2 / beatoraja skins) are written to a temp dir by the
 * global setup, and the specs drive the player through synthetic drops and keys, asserting on `window.__beMusicTest`.
 *
 * `pnpm run test:e2e` runs it; `E2E_PORT` pins the port and `E2E_WORKERS` the parallelism (default 1). Off CI the
 * parallelism is capped by the machine's memory, since every worker runs its own Chromium playing charts in real time.
 */

const playerDir = resolve(import.meta.dirname, '..');

/** A free TCP port on the loopback interface, found once and handed to the workers through the environment. */
function freePort(): string {
  return execFileSync(
    process.execPath,
    [
      '-e',
      "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})",
    ],
    { encoding: 'utf8' },
  );
}

process.env.E2E_PORT ??= freePort();
const port = Number(process.env.E2E_PORT);

const memoryGiB = totalmem() / 1024 ** 3;
const maxLocalWorkers = memoryGiB <= 8 ? 1 : memoryGiB <= 16 ? 2 : memoryGiB <= 32 ? 4 : 8;
const requestedWorkers = Math.max(1, Number.parseInt(process.env.E2E_WORKERS ?? '1', 10) || 1);

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: resolve(playerDir, 'e2e-results'),
  globalSetup: './global-setup.ts',
  // A course runs several short charts in real time.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  workers: process.env.CI === 'true' ? requestedWorkers : Math.min(requestedWorkers, maxLocalWorkers),
  forbidOnly: process.env.CI === 'true',
  // On CI a failed test runs once more: one that passes then is reported as flaky instead of failing the run, and the
  // report keeps the failed attempt's trace.
  retries: process.env.CI === 'true' ? 1 : 0,
  reporter:
    process.env.CI === 'true'
      ? [['list'], ['github'], ['html', { open: 'never', outputFolder: resolve(playerDir, 'e2e-report') }]]
      : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 960, height: 540 },
    // Full Chromium in its new headless mode draws on the GPU where there is one; the headless shell's software
    // renderer runs the scenes at a few frames a second.
    channel: 'chromium',
    launchOptions: {
      args: [
        // The scenes start their sound without a click.
        '--autoplay-policy=no-user-gesture-required',
        // A CI runner has no GPU. Left to fall back, Chromium draws WebGL on SwiftShader but composites the page in
        // software, reading the canvas back every frame and holding the page's main thread until SwiftShader finishes
        // it (hundreds of milliseconds), so input and timers run late. Running all of Chromium's GPU work on ANGLE's
        // SwiftShader keeps compositing on the GPU path: the frame rate stays low but the main thread stays free.
        ...(process.env.CI === 'true'
          ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
          : []),
      ],
    },
    acceptDownloads: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `pnpm exec vp build --logLevel error && pnpm exec vp preview --port ${port} --strictPort --host 127.0.0.1 --logLevel silent`,
    cwd: playerDir,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
