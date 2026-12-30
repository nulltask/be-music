import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vite-plus/test';
import { ScoreboardCache, ScoreboardCaches } from './scoreboard-caches.ts';

/** A cache as a new service would be one. */
class NewCache extends ScoreboardCache {
  public readonly heard: unknown[] = [];

  public constructor(caches: ScoreboardCaches) {
    super(caches);
  }

  public setPlayer(handle: string | undefined): void {
    this.heard.push(['player', handle]);
  }

  public submitted(): void {
    this.heard.push('submitted');
  }

  public rulesetChanged(): void {
    this.heard.push('ruleset');
  }
}

describe('ScoreboardCaches', () => {
  test('tells a cache everything that outdates it, from when it is made', () => {
    const caches = new ScoreboardCaches();
    const made = [new NewCache(caches), new NewCache(caches)];
    caches.setPlayer('me');
    caches.submitted();
    caches.rulesetChanged();
    caches.setPlayer(undefined);
    for (const { heard } of made)
      expect(heard).toEqual([['player', 'me'], 'submitted', 'ruleset', ['player', undefined]]);
  });

  test('every module that reads the Scoreboard’s lists keeps them in a cache that joins', () => {
    const readers: string[] = [];
    for (const file of readdirSync(`${import.meta.dirname}/..`, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const source = readFileSync(`${import.meta.dirname}/../${file}`, 'utf8');
      const names = /import \{([^}]*)\} from '[^']*\/scoreboard-lists\.ts'/.exec(source)?.[1] ?? '';
      if (!/\bfetch[A-Z]/.test(names)) continue;
      readers.push(file);
      expect(source, file).toMatch(/^export class \w+ extends ScoreboardCache\b/m);
    }
    expect(readers).not.toEqual([]);
  });
});
