import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { describe, expect, test } from 'vite-plus/test';

// A workflow that runs only when its sources changed lists those sources by hand. A package missing from the list means
// that a pull request which breaks it skips the job, so the lists are held against what the packages depend on.

const repository = new URL('../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, repository), 'utf8');
const list = (path: string): string[] => readdirSync(new URL(path, repository));

interface Manifest {
  readonly name: string;
  readonly dependencies?: Readonly<Record<string, string>>;
}

const directories = list('packages/').filter((name) => list(`packages/${name}/`).includes('package.json'));
const manifests = new Map(
  directories.map((directory) => [directory, JSON.parse(read(`packages/${directory}/package.json`)) as Manifest]),
);
const directoryOf = new Map([...manifests].map(([directory, { name }]) => [name, directory]));

/** The package in `directory` and every workspace package it takes in at run time. */
function bundledPackages(directory: string): Set<string> {
  const found = new Set([directory]);
  // A set visits what is added while it is walked.
  for (const next of found) {
    for (const name of Object.keys(manifests.get(next)!.dependencies ?? {})) {
      const dependency = directoryOf.get(name);
      if (dependency !== undefined) found.add(dependency);
    }
  }
  return found;
}

/** The files outside `directory` that its files import by a relative path, from the repository root. */
function outsideImports(directory: string, files: readonly string[]): string[] {
  return files.flatMap((file) =>
    [...read(`${directory}/${file}`).matchAll(/ from '(\.\.?\/[^']+)'/g)]
      .map((match) => posix.join(directory, posix.dirname(file), match[1]!))
      .filter((path) => !path.startsWith(`${directory}/`)),
  );
}

/** Whether a filter of `dorny/paths-filter` takes `path`. */
function takes(workflow: string, filter: string, path: string): boolean {
  const lines = new RegExp(`^ +${filter}:\\n((?: +- '[^']*'\\n)+)`, 'm').exec(
    read(`.github/workflows/${workflow}`),
  )?.[1];
  if (lines === undefined) throw new Error(`${workflow} has no filter ${filter}`);
  const patterns = [...lines.matchAll(/'([^']*)'/g)].map((match) => match[1]!);
  return patterns.some((pattern) => !pattern.startsWith('!') && posix.matchesGlob(path, pattern));
}

const packagesTaken = (workflow: string, filter: string): string[] =>
  directories.filter((directory) => takes(workflow, filter, `packages/${directory}/src/index.ts`));

describe('the path filters of the workflows', () => {
  test('run the E2E smoke tests for every package the player is built from', () => {
    // The Vite config and the build scripts also import other packages' files by path, without depending on them.
    const buildFiles = [
      'vite.config.ts',
      'e2e/global-setup.ts',
      ...list('packages/app-play/scripts/').flatMap((name) =>
        name.endsWith('.ts') && !name.endsWith('.test.ts') ? [`scripts/${name}`] : [],
      ),
    ];
    const imported = outsideImports('packages/app-play', buildFiles);
    const expected = bundledPackages('app-play');
    for (const path of imported) {
      const directory = /^packages\/([^/]+)\//.exec(path)?.[1];
      if (directory !== undefined) expected.add(directory);
    }
    expect(packagesTaken('e2e.yml', 'player')).toEqual([...expected].sort());
    expect(imported.filter((path) => !takes('e2e.yml', 'player', path))).toEqual([]);
  });

  test.each([
    ['sea_player', 'player-terminal'],
    ['sea_audio_renderer', 'chart-audio-renderer'],
  ])('check the executable of %s for every package it bundles', (filter, directory) => {
    expect(packagesTaken('ci.yml', filter)).toEqual([...bundledPackages(directory)].sort());
  });
});
