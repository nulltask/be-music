import { describe, expect, test } from 'vite-plus/test';
import {
  checkMarkdownDocument,
  checkMarkdownPairs,
  compareMarkdownShapes,
  isMarkdownPairExempt,
  markdownCounterpart,
  markdownShape,
} from './markdown-pairs.ts';

const EN =
  '[Japanese version](./guide.ja.md)\n\n# Guide\n\n## Usage\n\n```mermaid\nflowchart LR\n```\n\n| a | b |\n| --- | --- |\n';
const JA =
  '[English version](./guide.md)\n\n# ガイド\n\n## 使い方\n\n```mermaid\nflowchart LR\n```\n\n| a | b |\n| --- | --- |\n';

describe('markdown pairs', () => {
  test('exempts AGENTS.md, changesets and changelogs', () => {
    expect(isMarkdownPairExempt('AGENTS.md')).toBe(true);
    expect(isMarkdownPairExempt('.changeset/README.md')).toBe(true);
    expect(isMarkdownPairExempt('packages/a/CHANGELOG.md')).toBe(true);
    expect(isMarkdownPairExempt('docs/AGENTS.md')).toBe(false);
    expect(isMarkdownPairExempt('README.md')).toBe(false);
  });

  test('pairs a.md with a.ja.md', () => {
    expect(markdownCounterpart('docs/a.md')).toBe('docs/a.ja.md');
    expect(markdownCounterpart('docs/a.ja.md')).toBe('docs/a.md');
  });

  test('reads headings, code blocks and tables outside code', () => {
    expect(markdownShape(EN)).toEqual({ headings: [1, 2], fences: ['mermaid'], tables: 1 });
    expect(markdownShape('```ts\n# not a heading\n| --- | --- |\n```\n````\n```\n````\n### Real')).toEqual({
      headings: [3],
      fences: ['ts', '-'],
      tables: 0,
    });
    expect(markdownShape('#hashtag\n|:---:|---|')).toEqual({ headings: [], fences: [], tables: 1 });
  });

  test('accepts a well-formed pair', () => {
    expect(
      checkMarkdownPairs([
        { path: 'docs/guide.md', text: EN },
        { path: 'docs/guide.ja.md', text: JA },
        { path: 'AGENTS.md', text: '# Rules' },
      ]),
    ).toEqual([]);
  });

  test('asks for a missing counterpart and the link to it at the top', () => {
    const paths = new Set(['a.md', 'b.md', 'b.ja.md']);
    expect(checkMarkdownDocument({ path: 'a.md', text: '# A' }, paths)).toEqual(['a.md: add a.ja.md']);
    expect(checkMarkdownDocument({ path: 'b.md', text: '# B\n\n\n\n\n[日本語](./b.ja.md)' }, paths)).toEqual([
      'b.md: link to ./b.ja.md at the top',
    ]);
    expect(checkMarkdownDocument({ path: 'b.ja.md', text: '[English](b.md)\n# B' }, paths)).toEqual([]);
  });

  test('sends a Japanese document’s links to Japanese counterparts where they exist', () => {
    const paths = new Set(['docs/a.md', 'docs/a.ja.md', 'docs/b.md', 'docs/b.ja.md', 'README.md', 'docs/c.md']);
    const text = [
      '[English](./a.md)',
      '[B](./b.md#usage) [B](./b.ja.md) [C](./c.md) [Root](../README.md) [Web](https://example.com/x.md)',
    ].join('\n');
    expect(checkMarkdownDocument({ path: 'docs/a.ja.md', text }, paths)).toEqual([
      'docs/a.ja.md: link to ./b.ja.md instead of ./b.md',
    ]);
  });

  test('reports a section, diagram or table on one side only', () => {
    expect(compareMarkdownShapes('a.md', EN, JA)).toEqual([]);
    expect(compareMarkdownShapes('a.md', `${EN}\n## More\n`, JA)).toEqual([
      'a.md and a.ja.md: headings differ from heading 3 (3 and 2 headings)',
    ]);
    expect(compareMarkdownShapes('a.md', EN, JA.replace('## 使い方', '### 使い方'))).toEqual([
      'a.md and a.ja.md: headings differ from heading 2 (2 and 2 headings)',
    ]);
    expect(compareMarkdownShapes('a.md', EN, JA.replace('```mermaid', '```text'))).toEqual([
      'a.md and a.ja.md: code blocks differ (mermaid and text)',
    ]);
    expect(compareMarkdownShapes('a.md', EN, JA.replace('| --- | --- |', ''))).toEqual([
      'a.md and a.ja.md: 1 and 0 tables',
    ]);
  });
});
