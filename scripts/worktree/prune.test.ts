import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import {
  canClearCaches,
  formatBytes,
  isRegenerableIgnoredPath,
  isWithin,
  measureBytes,
  parseStatus,
  parseWorkingDirectories,
  parseWorktreeList,
  pruneWorktrees,
  reasonsToKeep,
  type PruneOptions,
  type WorktreeFacts,
} from './prune.ts';

describe('parseWorktreeList', () => {
  test('reads branches, detached heads, locks and records without a directory', () => {
    const output = [
      'worktree /repo\0HEAD aaa\0branch refs/heads/devel\0',
      'worktree /with space/a\0HEAD bbb\0branch refs/heads/fix/a\0locked on a USB drive\0',
      'worktree /b\0HEAD ccc\0detached\0prunable gitdir file points to non-existent location\0',
      '',
    ].join('\0');
    expect(parseWorktreeList(output)).toEqual([
      { path: '/repo', head: 'aaa', branch: 'devel', locked: false, prunable: false },
      { path: '/with space/a', head: 'bbb', branch: 'fix/a', locked: true, prunable: false },
      { path: '/b', head: 'ccc', branch: undefined, locked: false, prunable: true },
    ]);
  });
});

describe('parseStatus', () => {
  test('separates ignored paths and does not count the source of a rename', () => {
    expect(parseStatus('R  new.ts\0old.ts\0?? a b.ts\0!! node_modules/\0 M c.ts\0')).toEqual({
      changed: ['new.ts', 'a b.ts', 'c.ts'],
      ignored: ['node_modules/'],
    });
    expect(parseStatus('')).toEqual({ changed: [], ignored: [] });
  });
});

describe('isRegenerableIgnoredPath', () => {
  test.each([
    'node_modules/',
    'packages/app-play/node_modules/',
    'packages/chart-model/dist/',
    'packages/player-terminal/dist-sea/',
    'coverage/',
    '.vitest/',
    '.vite-hooks/_/',
    'docs/.DS_Store',
    'packages/app-scoreboard/src/pages/styles.generated.ts',
    'packages/app-play/src/basecoat.generated.css',
    'packages/chart-model/tsconfig.tsbuildinfo',
    'packages/app-play/e2e-results/',
    'packages/app-registry/container/analyze-chart.mjs',
    'packages/app-registry/container/render-preview.mjs',
    'tmp/bench/',
  ])('%s can be generated again', (path) => {
    expect(isRegenerableIgnoredPath(path)).toBe(true);
  });

  test.each([
    '.env.cloudflare',
    'packages/app-registry/.dev.vars',
    'packages/app-registry/.cloudflare/',
    'packages/app-dashboard/.wrangler/',
    'examples/my-chart/',
    'tmp/notes.md',
    'tmp/compatibility/',
    'packages/app-registry/container/notes.mjs',
  ])('%s may exist only here', (path) => {
    expect(isRegenerableIgnoredPath(path)).toBe(false);
  });
});

test('parseWorkingDirectories keeps each absolute path once', () => {
  expect(parseWorkingDirectories('p1\nfcwd\nn/repo/a\np2\nfcwd\nn/repo/a\np3\nfcwd\nn/\nnunknown\n')).toEqual([
    '/repo/a',
    '/',
  ]);
});

test('isWithin matches the directory and its descendants only', () => {
  expect(isWithin('/repo/a', '/repo/a')).toBe(true);
  expect(isWithin('/repo/a', '/repo/a/packages/x')).toBe(true);
  expect(isWithin('/repo/a', '/repo/ab')).toBe(false);
  expect(isWithin('/repo/a', '/repo')).toBe(false);
});

test('formatBytes', () => {
  expect(formatBytes(0)).toBe('0 MB');
  expect(formatBytes(120 * 1024 ** 2)).toBe('120 MB');
  expect(formatBytes(1.5 * 1024 ** 3)).toBe('1.5 GB');
});

describe('reasonsToKeep', () => {
  const DAY = 86_400_000;
  const options = { nowMs: 100 * DAY, days: 1, base: 'origin/devel' };
  const finished: WorktreeFacts = {
    current: false,
    locked: false,
    inUse: false,
    operationInProgress: false,
    lastActiveMs: 98 * DAY,
    merged: true,
    status: { changed: [], ignored: ['node_modules/'] },
  };
  const kinds = (facts: Partial<WorktreeFacts>, days = 1): string[] =>
    reasonsToKeep({ ...finished, ...facts }, { ...options, days }).map((reason) => reason.kind);

  test('lets a finished worktree go', () => {
    expect(kinds({})).toEqual([]);
  });

  test.each<[string, Partial<WorktreeFacts>]>([
    ['current', { current: true }],
    ['locked', { locked: true }],
    ['in-use', { inUse: true }],
    ['in-use', { inUse: undefined }],
    ['recent', { lastActiveMs: 99.5 * DAY }],
    ['operation', { operationInProgress: true }],
    ['changed', { status: { changed: ['a.ts'], ignored: [] } }],
    ['unmerged', { merged: false }],
    ['ignored-files', { status: { changed: [], ignored: ['.env.cloudflare'] } }],
  ])('keeps a worktree: %s %o', (kind, facts) => {
    expect(kinds(facts)).toEqual([kind]);
  });

  test('takes the number of days from the options', () => {
    expect(kinds({ lastActiveMs: 99.5 * DAY }, 0)).toEqual([]);
    expect(kinds({}, 7)).toEqual(['recent']);
  });

  test('names the first ignored files and counts the rest', () => {
    const status = { changed: [], ignored: ['node_modules/', 'tmp/a', 'tmp/b', 'tmp/c'] };
    expect(reasonsToKeep({ ...finished, status }, options)[0]!.text).toBe('ignored files: tmp/a, tmp/b and 1 more');
  });

  test('clears caches only of a kept worktree that is idle', () => {
    const clearable = (facts: Partial<WorktreeFacts>): boolean =>
      canClearCaches(reasonsToKeep({ ...finished, ...facts }, options));
    expect(clearable({ merged: false })).toBe(true);
    expect(clearable({ merged: false, inUse: true })).toBe(false);
    expect(clearable({ merged: false, lastActiveMs: 100 * DAY })).toBe(false);
    expect(clearable({})).toBe(false);
  });
});

describe('with a repository', () => {
  let root: string;
  let repository: string;

  const git = (directory: string, ...args: string[]): string =>
    execFileSync('git', ['-C', directory, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
  const write = (path: string, text = 'x'): void => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const add = (name: string): string => {
    const path = join(root, name);
    git(repository, 'worktree', 'add', '--quiet', '-b', name, path);
    write(join(path, 'node_modules/.vite/deps/a.js'));
    return path;
  };
  const prune = async (overrides: Partial<PruneOptions> = {}): Promise<{ succeeded: boolean; output: string }> => {
    const lines: string[] = [];
    const succeeded = await pruneWorktrees({
      directory: repository,
      base: 'devel',
      days: 0,
      caches: false,
      apply: false,
      write: (line) => lines.push(line),
      readWorkingDirectories: async () => ['/'],
      ...overrides,
    });
    return { succeeded, output: lines.join('\n') };
  };

  beforeEach(() => {
    // Git prints resolved paths, and the macOS temporary directory is a symbolic link.
    root = realpathSync(mkdtempSync(join(tmpdir(), 'be-music-worktree-prune-')));
    repository = join(root, 'repository');
    mkdirSync(repository);
    git(repository, 'init', '--quiet', '--initial-branch=devel');
    git(repository, 'config', 'core.hooksPath', join(root, 'no-hooks'));
    write(join(repository, '.gitignore'), 'node_modules/\n.dev.vars\n');
    git(repository, 'add', '.');
    git(repository, 'commit', '--quiet', '-m', 'initial');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test('deletes nothing without apply', async () => {
    const finished = add('finished');
    const { output } = await prune({ caches: true });
    expect(output).toContain('Remove 1 worktree ');
    expect(output).toContain('Nothing was deleted.');
    expect(existsSync(join(finished, 'node_modules/.vite'))).toBe(true);
  });

  test('removes only the worktree with nothing to lose, and keeps its branch', async () => {
    const finished = add('finished');
    const changed = add('changed');
    write(join(changed, 'new.ts'));
    const secret = add('secret');
    write(join(secret, '.dev.vars'));
    const unmerged = add('unmerged');
    git(unmerged, 'commit', '--quiet', '--allow-empty', '-m', 'work');
    const locked = add('locked');
    git(repository, 'worktree', 'lock', locked);
    const busy = add('busy');

    const { succeeded, output } = await prune({
      apply: true,
      readWorkingDirectories: async () => [join(busy, 'node_modules')],
    });

    expect(succeeded).toBe(true);
    expect(existsSync(finished)).toBe(false);
    expect(git(repository, 'branch', '--list', 'finished').trim()).toBe('finished');
    for (const path of [repository, changed, secret, unmerged, locked, busy]) {
      expect(existsSync(path), path).toBe(true);
    }
    expect(output).toContain('ignored files: .dev.vars');
    // Caches stay unless asked for.
    expect(existsSync(join(unmerged, 'node_modules/.vite'))).toBe(true);
  });

  test('clears the caches of an idle worktree that stays', async () => {
    const unmerged = add('unmerged');
    git(unmerged, 'commit', '--quiet', '--allow-empty', '-m', 'work');
    write(join(unmerged, 'node_modules/kept/index.js'));
    write(join(unmerged, 'packages/a/node_modules/.vite/deps/b.js'));
    await prune({ apply: true, caches: true });
    expect(existsSync(join(unmerged, 'node_modules/.vite'))).toBe(false);
    expect(existsSync(join(unmerged, 'packages/a/node_modules/.vite'))).toBe(false);
    expect(existsSync(join(unmerged, 'node_modules/kept/index.js'))).toBe(true);
  });

  test('checks again before removing, so a session that started after the plan keeps its worktree', async () => {
    const finished = add('finished');
    let calls = 0;
    const { output } = await prune({
      apply: true,
      readWorkingDirectories: async () => {
        calls += 1;
        return calls === 1 ? ['/'] : [finished];
      },
    });
    expect(output).toContain('Skipped');
    expect(existsSync(finished)).toBe(true);
  });

  test('keeps the worktree it runs in and everything when processes cannot be read', async () => {
    const finished = add('finished');
    expect((await prune({ directory: finished })).output).toContain('this worktree');
    expect((await prune({ apply: true, readWorkingDirectories: async () => undefined })).output).toContain(
      'cannot tell whether a process uses it',
    );
    expect(existsSync(finished)).toBe(true);
  });

  test('keeps a new worktree for the given number of days', async () => {
    const finished = add('finished');
    expect((await prune({ apply: true, days: 1 })).output).toContain('active within 1 day');
    expect(existsSync(finished)).toBe(true);
  });

  test('reports records whose directory is gone', async () => {
    rmSync(add('gone'), { recursive: true });
    expect((await prune()).output).toContain('1 record of a directory that is gone');
  });

  test('rejects a base that does not exist', async () => {
    await expect(prune({ base: 'origin/none' })).rejects.toThrow('origin/none is not a commit here');
  });

  test('measureBytes adds up every file except the packages pnpm shares', async () => {
    const directory = join(root, 'size');
    const files = ['a', 'b/c', 'b/d', 'node_modules/.vite/e'].map((name) => join(directory, name));
    files.forEach((path) => write(path, 'x'.repeat(10_000)));
    write(join(directory, 'node_modules/.pnpm/big'), 'x'.repeat(100_000));
    const expected = files.reduce((sum, path) => sum + statSync(path).blocks * 512, 0);
    expect(await measureBytes(directory)).toBe(expected);
  });
});
