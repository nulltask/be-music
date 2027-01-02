import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/** The cards are set in a font pack git does not keep: build it before the tests. */
export default function setup(): void {
  const packageDir = resolve(import.meta.dirname, '..');
  execFileSync(process.execPath, [resolve(packageDir, 'scripts/build-fonts.ts')], { cwd: packageDir, stdio: 'ignore' });
}
