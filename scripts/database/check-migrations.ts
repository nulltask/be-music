import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  DATABASE_PACKAGES,
  databaseNotesPath,
  migratedShape,
  migrationsPath,
  parseDatabaseNotes,
  readMigrations,
  type DatabasePackage,
  type Migration,
} from './migrations.ts';
import { breakingChanges, vouchedChanges } from './running-code.ts';

/**
 * `node scripts/database/check-migrations.ts [ref...]` refuses a migration that takes away what the code of a deployed
 * branch still uses (`origin/main` and `origin/devel` by default). The Deploy workflow applies the migrations before it
 * deploys any code, so for some minutes the code of the branch as it was runs on the new database.
 */
const repository = resolve(import.meta.dirname, '../..');
const git = (...parameters: string[]) =>
  execFileSync('git', parameters, { cwd: repository, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function migrationsAt(ref: string, name: DatabasePackage): Migration[] {
  return git('ls-tree', '--name-only', ref, `${migrationsPath(name)}/`)
    .split('\n')
    .filter((path) => path.endsWith('.sql'))
    .sort()
    .map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), sql: git('show', `${ref}:${path}`) }));
}

function retiredAt(ref: string, name: DatabasePackage): ReadonlySet<string> {
  const path = databaseNotesPath(name);
  const found = git('ls-tree', '--name-only', ref, path).trim() !== '';
  return new Set(parseDatabaseNotes(found ? git('show', `${ref}:${path}`) : '{}').retired);
}

const refs = process.argv.length > 2 ? process.argv.slice(2) : ['origin/main', 'origin/devel'];
let failed = false;
for (const name of DATABASE_PACKAGES) {
  const migrations = readMigrations(name);
  const next = migratedShape(migrations);
  for (const ref of refs) {
    const applied = migrationsAt(ref, name);
    const names = new Set(applied.map((migration) => migration.name));
    const added = migrations.filter((migration) => !names.has(migration.name));
    const vouched = vouchedChanges(added);
    for (const { item, problem } of breakingChanges(migratedShape(applied), next, retiredAt(ref, name))) {
      const allowed = vouched.has(item);
      failed ||= !allowed;
      console.log(
        allowed
          ? `note: ${name}: ${item} ${problem}, which its migration says the code on ${ref} can take`
          : `error: ${name}: ${item} ${problem}, and the code on ${ref} still declares it`,
      );
    }
    console.log(`${name}: ${added.length} migration(s) to apply on ${ref}`);
  }
}
if (failed) {
  console.log(
    '\nMigrations run before any code is deployed. Deploy code that does without it first (docs/versioning.md section 6),\n' +
      'or say in the migration that the running code can take it: -- running code may lose: table.column',
  );
  process.exit(1);
}
