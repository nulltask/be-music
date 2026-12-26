import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { d1DatabaseId } from './env.ts';

/**
 * `node d1-rerun.ts <ID variable> <migration file> [cf flags...]` runs a migration's SQL once more on the remote database
 * whose ID the variable holds. `cf d1 migrations apply` runs each file only once, so this is for a migration written to
 * run again. `cf d1 query` has no local equivalent, so there is no `--local`.
 */
const [variable, file, ...flags] = process.argv.slice(2);
if (!variable || !file) {
  console.error('Usage: node d1-rerun.ts <ID variable> <migration file> [cf flags...]');
  process.exit(1);
}

const id = d1DatabaseId(variable, flags);
// One argument: the file may start with an SQL comment, whose `--` would read as a flag.
const result = spawnSync('cf', ['d1', 'query', id, `--sql=${readFileSync(file, 'utf8')}`, ...flags], {
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
