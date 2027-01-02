import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { lstat, readdir, rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';

/**
 * Removes the Git worktrees that are finished (`pnpm run worktree:prune`). It reads `git worktree list`, so it finds
 * every linked worktree of the repository wherever a coding agent or a person put it.
 *
 * It prints the plan and deletes nothing unless `--apply` is given. A worktree goes only when nothing in it can be
 * lost: its commit is in the base branch, it has no uncommitted change, and every file Git ignores there can be
 * generated again. A worktree that is locked, in use by a running process or recently active stays too. Branches are
 * never deleted.
 */

const run = promisify(execFile);
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

const USAGE = `Usage: pnpm run worktree:prune [options]

Lists the worktrees that are finished. Deletes nothing without --apply.

  --apply        Do what the plan says
  --caches       Also clear the Vite and Vitest caches of idle worktrees that stay
  --days <n>     Keep worktrees created or committed to within the last n days (default 1)
  --base <ref>   The branch that finished work is merged into (default origin/devel; run git fetch first)
  --help         Show this help
`;

export interface WorktreeRecord {
  path: string;
  head: string;
  /** Short branch name, `undefined` for a detached HEAD. */
  branch: string | undefined;
  locked: boolean;
  /** Git's record outlived the directory. */
  prunable: boolean;
}

/** Parses `git worktree list --porcelain -z`. The main worktree comes first. */
export function parseWorktreeList(output: string): WorktreeRecord[] {
  const records: WorktreeRecord[] = [];
  let record: WorktreeRecord | undefined;
  for (const line of output.split('\0')) {
    const [key, ...rest] = line.split(' ');
    const value = rest.join(' ');
    if (key === 'worktree') {
      record = { path: value, head: '', branch: undefined, locked: false, prunable: false };
      records.push(record);
    } else if (record === undefined) {
      continue;
    } else if (key === 'HEAD') {
      record.head = value;
    } else if (key === 'branch') {
      record.branch = value.replace(/^refs\/heads\//, '');
    } else if (key === 'locked') {
      record.locked = true;
    } else if (key === 'prunable') {
      record.prunable = true;
    }
  }
  return records;
}

export interface WorktreeStatus {
  /** Changed and untracked paths. */
  changed: string[];
  /** Ignored paths. A directory ends with `/`. */
  ignored: string[];
}

/** Parses `git status --porcelain=v1 -z --ignored=matching`. */
export function parseStatus(output: string): WorktreeStatus {
  const status: WorktreeStatus = { changed: [], ignored: [] };
  const entries = output.split('\0');
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry === '') {
      continue;
    }
    const code = entry.slice(0, 2);
    const path = entry.slice(3);
    if (code === '!!') {
      status.ignored.push(path);
      continue;
    }
    status.changed.push(path);
    if (/[RC]/.test(code)) {
      // A rename or copy is followed by the path it came from.
      index += 1;
    }
  }
  return status;
}

/**
 * Ignored paths that an install, a build or a test run writes again. Anything else Git ignores (`.dev.vars`, local
 * D1 and R2 state under `.cloudflare/`, charts in `examples/`, notes in `tmp/`) may exist only in that worktree, and
 * `git worktree remove` deletes it without a warning, so an unknown path keeps the worktree.
 */
const REGENERABLE_IGNORED_PATHS: readonly RegExp[] = [
  /(?:^|\/)(?:node_modules|dist|dist-sea|coverage|\.vitest)\//,
  /(?:^|\/)(?:\.DS_Store|Thumbs\.db|ehthumbs\.db|Desktop\.ini|\._[^/]*)$/,
  /\.generated\.[^/]+$/,
  /\.tsbuildinfo$/,
  /^\.vite-hooks\/_\//,
  /^packages\/app-play\/e2e-(?:report|results)\//,
  /^packages\/app-registry\/container\/(?:analyze-chart|compress-soundfont|render-preview)\.mjs$/,
  /^tmp\/bench\//,
];

export function isRegenerableIgnoredPath(path: string): boolean {
  return REGENERABLE_IGNORED_PATHS.some((pattern) => pattern.test(path));
}

/** The working directories in `lsof -d cwd -Fn` output. */
export function parseWorkingDirectories(output: string): string[] {
  return [...new Set(output.split('\n').flatMap((line) => (line.startsWith('n/') ? [line.slice(1)] : [])))];
}

export function isWithin(directory: string, path: string): boolean {
  return path === directory || path.startsWith(`${directory}/`);
}

export interface WorktreeFacts {
  /** The worktree this command runs in. */
  current: boolean;
  locked: boolean;
  /** `undefined` when the running processes could not be read. */
  inUse: boolean | undefined;
  /** A rebase, merge, cherry-pick, revert or bisect is unfinished. */
  operationInProgress: boolean;
  /** When the worktree was created or its HEAD last moved. */
  lastActiveMs: number;
  merged: boolean;
  status: WorktreeStatus;
}

export type KeepReasonKind =
  | 'current'
  | 'locked'
  | 'in-use'
  | 'recent'
  | 'operation'
  | 'changed'
  | 'unmerged'
  | 'ignored-files';

export interface KeepReason {
  kind: KeepReasonKind;
  text: string;
}

export interface KeepOptions {
  nowMs: number;
  days: number;
  base: string;
}

const count = (value: number, noun: string): string => `${value} ${noun}${value === 1 ? '' : 's'}`;

/** Why a worktree must stay. Empty when it can be removed. */
export function reasonsToKeep(facts: WorktreeFacts, options: KeepOptions): KeepReason[] {
  const reasons: KeepReason[] = [];
  if (facts.current) {
    reasons.push({ kind: 'current', text: 'this worktree' });
  }
  if (facts.locked) {
    reasons.push({ kind: 'locked', text: 'locked' });
  }
  if (facts.inUse !== false) {
    const text = facts.inUse === undefined ? 'cannot tell whether a process uses it' : 'in use by a running process';
    reasons.push({ kind: 'in-use', text });
  }
  if (options.nowMs - facts.lastActiveMs < options.days * DAY_MS) {
    reasons.push({ kind: 'recent', text: `active within ${count(options.days, 'day')}` });
  }
  if (facts.operationInProgress) {
    reasons.push({ kind: 'operation', text: 'unfinished rebase, merge or bisect' });
  }
  if (facts.status.changed.length > 0) {
    reasons.push({ kind: 'changed', text: count(facts.status.changed.length, 'uncommitted file') });
  }
  if (!facts.merged) {
    reasons.push({ kind: 'unmerged', text: `not merged into ${options.base}` });
  }
  const local = facts.status.ignored.filter((path) => !isRegenerableIgnoredPath(path));
  if (local.length > 0) {
    const more = local.length > 2 ? ` and ${local.length - 2} more` : '';
    reasons.push({ kind: 'ignored-files', text: `ignored files: ${local.slice(0, 2).join(', ')}${more}` });
  }
  return reasons;
}

const ACTIVE_REASONS: ReadonlySet<KeepReasonKind> = new Set(['current', 'locked', 'in-use', 'recent']);

/** True when a kept worktree is idle, so its caches can go without disturbing a session. */
export function canClearCaches(reasons: readonly KeepReason[]): boolean {
  return reasons.length > 0 && reasons.every((reason) => !ACTIVE_REASONS.has(reason.kind));
}

export function formatBytes(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

async function git(directory: string, ...args: string[]): Promise<string> {
  // `--no-optional-locks` keeps `git status` from writing to the index of a worktree that someone else is using.
  const { stdout } = await run('git', ['--no-optional-locks', '-C', directory, ...args], {
    maxBuffer: MAX_OUTPUT_BYTES,
  });
  return stdout;
}

/** The working directory of every process of this user, or `undefined` when they cannot be read. */
export async function readWorkingDirectories(): Promise<string[] | undefined> {
  const args = ['-w', '-a', '-u', String(process.getuid?.() ?? ''), '-d', 'cwd', '-Fn'];
  // lsof exits with 1 when it could not read one of the processes, so judge it by its output.
  const output = await run('lsof', args, { maxBuffer: MAX_OUTPUT_BYTES }).then(
    (result) => result.stdout,
    (error: { stdout?: string }) => error.stdout ?? '',
  );
  const directories = parseWorkingDirectories(output);
  // This process has a working directory, so an empty list means that lsof is missing or failed.
  return directories.length > 0 ? directories : undefined;
}

async function isAncestor(directory: string, commit: string, base: string): Promise<boolean> {
  try {
    await git(directory, 'merge-base', '--is-ancestor', commit, base);
    return true;
  } catch (error) {
    if ((error as { code?: unknown }).code === 1) {
      return false;
    }
    throw error;
  }
}

const OPERATION_FILES = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG'];

async function inspect(
  record: WorktreeRecord,
  context: { currentPath: string; base: string; workingDirectories: readonly string[] | undefined },
): Promise<WorktreeFacts> {
  const { path } = record;
  const gitDir = (await git(path, 'rev-parse', '--absolute-git-dir')).trimEnd();
  const head = (await git(path, 'rev-parse', 'HEAD')).trimEnd();
  const [merged, status] = await Promise.all([
    isAncestor(path, head, context.base),
    git(path, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching'),
  ]);
  // Not the index: any tool that runs `git status` rewrites it. `commondir` dates from the worktree's creation.
  const times = ['HEAD', 'logs/HEAD', 'commondir'].map(
    (name) => statSync(join(gitDir, name), { throwIfNoEntry: false })?.mtimeMs ?? 0,
  );
  return {
    current: path === context.currentPath,
    locked: record.locked,
    inUse: context.workingDirectories?.some((directory) => isWithin(path, directory)),
    operationInProgress: OPERATION_FILES.some((name) => existsSync(join(gitDir, name))),
    lastActiveMs: Math.max(...times),
    merged,
    status: parseStatus(status),
  };
}

/**
 * Allocated bytes under a directory, without the packages in `node_modules/.pnpm`: pnpm clones or links those from its
 * store, so removing them frees almost nothing. Other cloned files still count, so this is an upper bound.
 */
export async function measureBytes(directory: string): Promise<number> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const sizes = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return entry.name === '.pnpm' ? 0 : measureBytes(path);
      }
      return entry.isFile() ? ((await lstat(path).catch(() => undefined))?.blocks ?? 0) * 512 : 0;
    }),
  );
  return sizes.reduce((sum, bytes) => sum + bytes, 0);
}

/** The Vite and Vitest caches of a checkout that exist. */
async function cacheDirectories(path: string): Promise<string[]> {
  const packages = await readdir(join(path, 'packages')).catch(() => []);
  return [
    join(path, 'node_modules/.vitest-cache'),
    join(path, 'node_modules/.vite'),
    ...packages.map((name) => join(path, 'packages', name, 'node_modules/.vite')),
  ].filter((directory) => existsSync(directory));
}

async function mapInBatches<T, R>(items: readonly T[], size: number, map: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size) {
    results.push(...(await Promise.all(items.slice(start, start + size).map(map))));
  }
  return results;
}

export interface PruneOptions {
  /** Any directory inside the repository. */
  directory: string;
  base: string;
  days: number;
  caches: boolean;
  apply: boolean;
  write: (line: string) => void;
  /** Replaced in tests. */
  readWorkingDirectories?: () => Promise<string[] | undefined>;
}

/** Prints the plan and, with `apply`, carries it out. Returns false when a removal failed. */
export async function pruneWorktrees(options: PruneOptions): Promise<boolean> {
  const { base, write } = options;
  const readDirectories = options.readWorkingDirectories ?? readWorkingDirectories;
  const currentPath = (await git(options.directory, 'rev-parse', '--show-toplevel')).trimEnd();
  await git(currentPath, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`).catch(() => {
    throw new Error(`${base} is not a commit here. Fetch it, or name another branch with --base.`);
  });
  const [main, ...linked] = parseWorktreeList(await git(currentPath, 'worktree', 'list', '--porcelain', '-z'));
  const present = linked.filter((record) => existsSync(record.path));
  const judge = async (record: WorktreeRecord, workingDirectories: string[] | undefined): Promise<KeepReason[]> =>
    reasonsToKeep(await inspect(record, { currentPath, base, workingDirectories }), {
      nowMs: Date.now(),
      days: options.days,
      base,
    });
  const label = ({ path, branch }: WorktreeRecord): string => {
    const short = relative(main!.path, path);
    return `${short.startsWith('..') ? path : short} [${branch ?? 'detached HEAD'}]`;
  };

  const workingDirectories = await readDirectories();
  const judged = await mapInBatches(present, 8, async (record) => {
    const reasons = await judge(record, workingDirectories);
    const caches = options.caches && canClearCaches(reasons) ? await cacheDirectories(record.path) : [];
    return { record, reasons, caches };
  });
  const measure = async (paths: readonly string[]): Promise<number> =>
    (await mapInBatches(paths, 4, measureBytes)).reduce((sum, bytes) => sum + bytes, 0);

  const removals = judged.filter(({ reasons }) => reasons.length === 0);
  const kept = judged.filter(({ reasons }) => reasons.length > 0);
  const cleared = kept.filter(({ caches }) => caches.length > 0);
  if (kept.length > 0) {
    write(`Keep ${count(kept.length, 'worktree')}:`);
    for (const { record, reasons } of kept) {
      write(`  ${label(record)}: ${reasons.map((reason) => reason.text).join('; ')}`);
    }
  }
  if (cleared.length > 0) {
    const bytes = await measure(cleared.flatMap(({ caches }) => caches));
    write(`Clear the caches of ${count(cleared.length, 'kept worktree')} (up to ${formatBytes(bytes)}):`);
    for (const { record } of cleared) {
      write(`  ${label(record)}`);
    }
  }
  if (removals.length > 0) {
    const bytes = await measure(removals.map(({ record }) => record.path));
    write(`Remove ${count(removals.length, 'worktree')} (up to ${formatBytes(bytes)}, branches stay):`);
    for (const { record } of removals) {
      write(`  ${label(record)}`);
    }
  }
  if (present.length < linked.length) {
    const missing = linked.length - present.length;
    write(`${count(missing, 'record')} of a directory that is gone: \`git worktree prune\` clears them.`);
  }
  if (removals.length === 0 && cleared.length === 0) {
    write('Nothing to delete.');
    return true;
  }
  if (!options.apply) {
    write('Nothing was deleted. Add --apply to do this.');
    return true;
  }

  let succeeded = true;
  // Judge each worktree again right before touching it: a session may have started there since the plan was made.
  for (const { record, caches } of [...cleared, ...removals]) {
    try {
      const reasons = await judge(record, await readDirectories());
      if (caches.length > 0) {
        if (canClearCaches(reasons)) {
          await Promise.all(caches.map((directory) => rm(directory, { recursive: true, force: true })));
          write(`Cleared caches: ${label(record)}`);
        } else {
          write(`Skipped, no longer idle: ${label(record)}`);
        }
      } else if (reasons.length > 0) {
        write(`Skipped: ${label(record)}: ${reasons.map((reason) => reason.text).join('; ')}`);
      } else {
        // Without --force, Git itself refuses a worktree with uncommitted changes.
        await git(main!.path, 'worktree', 'remove', record.path);
        write(`Removed: ${label(record)}`);
      }
    } catch (error) {
      succeeded = false;
      write(`Failed: ${label(record)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return succeeded;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      apply: { type: 'boolean', default: false },
      caches: { type: 'boolean', default: false },
      days: { type: 'string', default: '1' },
      base: { type: 'string', default: 'origin/devel' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) {
    process.stdout.write(USAGE);
    return;
  }
  const days = Number(values.days);
  if (values.days.trim() === '' || !Number.isFinite(days) || days < 0) {
    throw new Error('--days must be a non-negative number');
  }
  const succeeded = await pruneWorktrees({
    directory: resolve('.'),
    base: values.base,
    days,
    caches: values.caches,
    apply: values.apply,
    write: (line) => process.stdout.write(`${line}\n`),
  });
  if (!succeeded) {
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error: unknown) => {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
