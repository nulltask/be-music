import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { LOCAL_D1_DATABASE_ID, LOCAL_SITE_DOMAIN } from '../../../../scripts/cloudflare/env.ts';

/** Where the Cloudflare Vite plugin writes the Worker's modules: `index.js` and the chunks it imports. */
const BUNDLE_DIR = '.cloudflare/output/v1/workers/default/bundle';

/** Every JavaScript module under `dir`, relative to it. */
async function modulePaths(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

/** Build and serve the actual Worker for browser regressions, with an isolated migrated database. */
export async function startBrowserWorker() {
  const packageDir = resolve(import.meta.dirname, '../..');
  // `cloudflare.config.ts` wants a deployment's account, database and domain for a build; nothing here is deployed, so
  // placeholders do, and the bindings below replace the configured ones.
  execFileSync('pnpm', ['exec', 'vp', 'build'], {
    cwd: packageDir,
    stdio: 'pipe',
    env: {
      ...process.env,
      CLOUDFLARE_ACCOUNT_ID: '00000000000000000000000000000000',
      SCOREBOARD_D1_PRODUCTION_ID: LOCAL_D1_DATABASE_ID,
      SITE_DOMAIN: LOCAL_SITE_DOMAIN,
    },
  });
  const bundleDir = join(packageDir, BUNDLE_DIR);
  const worker = new Miniflare(
    convertV4MiniflareOptions({
      modulesRoot: bundleDir,
      modules: (await modulePaths(bundleDir)).map((path) => ({
        type: 'ESModule' as const,
        path: join(bundleDir, path),
      })),
      compatibilityDate: '2026-10-01',
      compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
      d1Databases: ['DB'],
      r2Buckets: ['BLOBS'],
      bindings: { BETTER_AUTH_SECRET: 'test-secret-that-is-long-enough-for-better-auth' },
    }),
  );
  try {
    const database = await worker.getD1Database('DB');
    const migrationsDir = join(packageDir, 'migrations');
    for (const name of (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort()) {
      const sql = await readFile(join(migrationsDir, name), 'utf8');
      for (const statement of sql.split('--> statement-breakpoint')) {
        if (statement.trim()) await database.prepare(statement).run();
      }
    }
    return worker;
  } catch (error) {
    await worker.dispose();
    throw error;
  }
}
