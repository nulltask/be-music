import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/** The pages import the client script git does not keep: build it from the current sources before the tests. */
export default function setup(): void {
  const packageDir = resolve(import.meta.dirname, '..');
  execFileSync(process.execPath, [resolve(packageDir, 'scripts/build-client.ts')], {
    cwd: packageDir,
    stdio: 'ignore',
  });
}
