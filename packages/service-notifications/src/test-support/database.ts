import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const migrationOf = (service: string, file: string) =>
  readFile(join(import.meta.dirname, '../../..', service, 'migrations', file), 'utf8');

/** What the services' migrations create this package's tables with. */
export const readMigrations = () =>
  Promise.all([
    migrationOf('app-registry', '0029_notifications.sql'),
    migrationOf('app-scoreboard', '0038_notifications.sql'),
  ]);

/** A D1 database with this package's tables (test only). */
export async function startTestDatabase(): Promise<{ DB: D1Database; dispose: () => Promise<void> }> {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-10-01',
      d1Databases: ['DB'],
    }),
  );
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  const [migration] = await readMigrations();
  await DB.batch(migration.split('--> statement-breakpoint').map((statement) => DB.prepare(statement)));
  return { DB, dispose: () => mf.dispose() };
}

/** A browser's subscription as `PushSubscription.toJSON()` gives it. */
export const subscriptionOf = (name: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  },
});

/** A new `VAPID_KEY` secret. */
export async function createVapidSecret(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  return JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey));
}
