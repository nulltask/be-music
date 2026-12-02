import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * English / Japanese Markdown pairs (`pnpm run check`, AGENTS.md "Markdown Localization Rules"). Every tracked `.md`
 * has a `.ja.md` counterpart, and each file links to its counterpart at the top. A Japanese file links to another
 * document's Japanese version when one exists.
 *
 * The pair must also have the same shape: the same heading levels in the same order, the same fenced code blocks
 * (by language, so the Mermaid diagrams stay in sync), and the same number of tables. A translation does not have to
 * match word for word, but a section, diagram or table added to one side only is reported.
 */

/** Files that stay English only, or that are not documents. */
export function isMarkdownPairExempt(path: string): boolean {
  return path === 'AGENTS.md' || path.startsWith('.changeset/') || basename(path) === 'CHANGELOG.md';
}

/** The counterpart's path: `a.md` ↔ `a.ja.md`. */
export function markdownCounterpart(path: string): string {
  return path.endsWith('.ja.md') ? path.replace(/\.ja\.md$/, '.md') : path.replace(/\.md$/, '.ja.md');
}

export interface MarkdownShape {
  /** Heading levels in document order. */
  headings: number[];
  /** The info-string language of each fenced code block, `-` when it has none. */
  fences: string[];
  tables: number;
}

/** Headings, fenced code blocks and tables outside code fences. */
export function markdownShape(text: string): MarkdownShape {
  const shape: MarkdownShape = { headings: [], fences: [], tables: 0 };
  let fence: string | undefined;
  for (const line of text.split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(line);
    if (marker !== null) {
      if (fence === undefined) {
        fence = marker[1]!;
        shape.fences.push(marker[2] || '-');
      } else if (marker[1]!.startsWith(fence) && marker[2] === '') {
        fence = undefined;
      }
      continue;
    }
    if (fence !== undefined) {
      continue;
    }
    const heading = /^(#{1,6})\s/.exec(line);
    if (heading !== null) {
      shape.headings.push(heading[1]!.length);
    } else if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)) {
      shape.tables += 1;
    }
  }
  return shape;
}

export interface MarkdownDocument {
  /** Repository-relative path with `/` separators. */
  path: string;
  text: string;
}

const TOP_LINES = 5;

/** Problems with one document. `paths` holds every tracked Markdown path. */
export function checkMarkdownDocument(document: MarkdownDocument, paths: ReadonlySet<string>): string[] {
  const { path, text } = document;
  const counterpart = markdownCounterpart(path);
  if (!paths.has(counterpart)) {
    return [`${path}: add ${counterpart}`];
  }
  const problems: string[] = [];
  const top = text.split('\n').slice(0, TOP_LINES).join('\n');
  const name = basename(counterpart);
  if (!top.includes(`](./${name}`) && !top.includes(`](${name}`)) {
    problems.push(`${path}: link to ./${name} at the top`);
  }
  if (path.endsWith('.ja.md')) {
    for (const match of text.matchAll(/\]\(([^)\s#]+\.md)(?:#[^)\s]*)?\)/g)) {
      const target = match[1]!;
      if (/^[a-z][a-z+.-]*:/i.test(target) || target.endsWith('.ja.md')) {
        continue;
      }
      const resolved = posix.normalize(posix.join(dirname(path), target));
      const japanese = markdownCounterpart(resolved);
      if (resolved !== counterpart && paths.has(japanese)) {
        problems.push(`${path}: link to ${target.replace(/\.md$/, '.ja.md')} instead of ${target}`);
      }
    }
  }
  return problems;
}

/** Differences in shape between an English document and its Japanese counterpart. */
export function compareMarkdownShapes(path: string, english: string, japanese: string): string[] {
  const left = markdownShape(english);
  const right = markdownShape(japanese);
  const problems: string[] = [];
  const counterpart = markdownCounterpart(path);
  const firstDifference = left.headings.findIndex((level, index) => level !== right.headings[index]);
  if (firstDifference !== -1 || left.headings.length !== right.headings.length) {
    const index = firstDifference === -1 ? Math.min(left.headings.length, right.headings.length) : firstDifference;
    problems.push(
      `${path} and ${counterpart}: headings differ from heading ${index + 1} (${left.headings.length} and ${right.headings.length} headings)`,
    );
  }
  if (left.fences.join() !== right.fences.join()) {
    problems.push(
      `${path} and ${counterpart}: code blocks differ (${left.fences.join(', ') || 'none'} and ${right.fences.join(', ') || 'none'})`,
    );
  }
  if (left.tables !== right.tables) {
    problems.push(`${path} and ${counterpart}: ${left.tables} and ${right.tables} tables`);
  }
  return problems;
}

export function checkMarkdownPairs(documents: readonly MarkdownDocument[]): string[] {
  const checked = documents.filter((document) => !isMarkdownPairExempt(document.path));
  const paths = new Set(checked.map((document) => document.path));
  const texts = new Map(checked.map((document) => [document.path, document.text]));
  const problems = checked.flatMap((document) => checkMarkdownDocument(document, paths));
  for (const document of checked) {
    const japanese = texts.get(markdownCounterpart(document.path));
    if (!document.path.endsWith('.ja.md') && japanese !== undefined) {
      problems.push(...compareMarkdownShapes(document.path, document.text, japanese));
    }
  }
  return problems;
}

function main(): void {
  const rootDir = resolve(fileURLToPath(import.meta.url), '../../..');
  // The working tree, untracked files included, so the pre-commit hook sees a renamed or new document before it is staged.
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md'], {
    cwd: rootDir,
    encoding: 'utf8',
  }).split('\0');
  const paths = [...new Set(listed)].filter((path) => path !== '' && existsSync(resolve(rootDir, path)));
  const problems = checkMarkdownPairs(
    paths.map((path) => ({ path, text: readFileSync(resolve(rootDir, path), 'utf8') })),
  );
  for (const problem of problems) {
    process.stderr.write(`error: ${problem}\n`);
  }
  if (problems.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
