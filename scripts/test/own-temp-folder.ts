import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vite-plus/test';

// Vitest setup for the packages whose tests start Miniflare: gives each test file a temp folder of its own and removes it
// after the file's last hook. Miniflare 5.20261006.1-alpha starts to delete its folder in `dispose()` without waiting for
// it, and Vitest ends the worker process right after that hook, so every instance left its databases and buckets behind
// in the system's temp folder: about 300 MB for each run of the services' tests. Miniflare waits from 5.20261023 on, so
// this can go once the tests use a later version.
const systemFolder = process.env.TMPDIR;
const ownFolder = mkdtempSync(join(tmpdir(), 'be-music-test-'));
process.env.TMPDIR = ownFolder;

// Vitest runs `afterAll` hooks in reverse order, so this one follows the file's own, which dispose of Miniflare.
afterAll(async () => {
  if (systemFolder === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = systemFolder;
  await rm(ownFolder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
