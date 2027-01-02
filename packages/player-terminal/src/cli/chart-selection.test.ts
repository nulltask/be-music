import { mkdtemp, mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { buildChartSelectionEntries, listChartFiles, resolveChartSummaryDifficulty } from './chart-selection.ts';

const tempDirectories: string[] = [];
const originalHome = process.env.HOME;
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

beforeEach(async () => {
  const tempHome = await mkdtemp(join(tmpdir(), 'be-music-chart-selection-home-'));
  tempDirectories.push(tempHome);
  process.env.HOME = tempHome;
});

afterEach(async () => {
  if (typeof originalHome === 'string') {
    process.env.HOME = originalHome;
  } else {
    delete process.env.HOME;
  }
  vi.restoreAllMocks();
  await Promise.all(
    tempDirectories
      .splice(0, tempDirectories.length)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('chart selection', () => {
  test('listChartFiles: recursively includes .bmson files', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'be-music-chart-selection-'));
    tempDirectories.push(rootDir);

    await mkdir(join(rootDir, 'nested'));
    await writeFile(join(rootDir, 'alpha.bms'), '');
    await writeFile(join(rootDir, 'nested', 'beta.bmson'), '');
    await writeFile(join(rootDir, 'nested', 'ignore.txt'), '');

    const files = await listChartFiles(rootDir);

    expect(files).toEqual([join(rootDir, 'alpha.bms'), join(rootDir, 'nested', 'beta.bmson')]);
  });

  test('buildChartSelectionEntries: a folder without charts has no entries, the random one neither', async () => {
    await expect(buildChartSelectionEntries(rootDir, [])).resolves.toEqual([]);
  });

  test('buildChartSelectionEntries: includes chart TITLE and ARTIST metadata', async () => {
    const chartPath = resolve(rootDir, 'test/fixtures/sample.bms');

    const entries = await buildChartSelectionEntries(rootDir, [chartPath]);
    const chartEntry = entries.find((entry) => entry.kind === 'chart' && entry.filePath === chartPath);

    expect(chartEntry).toMatchObject({
      kind: 'chart',
      title: 'Sample',
      artist: 'Be-Music Dev Team',
    });
  });

  test('resolveChartSummaryDifficulty: keeps #DIFFICULTY, else estimates one from the names, else the notes', () => {
    expect(resolveChartSummaryDifficulty({ difficulty: 2, fileLabel: 'song_7a.bms' })).toEqual({
      value: 2,
      basis: 'chart',
    });
    expect(resolveChartSummaryDifficulty({ title: 'Song', subtitle: '[INSANE]', fileLabel: 'song.bms' })).toEqual({
      value: 5,
      basis: 'names',
    });
    expect(resolveChartSummaryDifficulty({ title: 'Song', fileLabel: 'song.bms', totalNotes: 700 })).toEqual({
      value: 3,
      basis: 'notes',
    });
    expect(resolveChartSummaryDifficulty({ title: 'Song', fileLabel: 'song.bms' })).toBeUndefined();
  });

  test('buildChartSelectionEntries: marks a difficulty estimated from the file name', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'be-music-chart-selection-'));
    tempDirectories.push(directory);
    const chartPath = join(directory, 'song_7h.bms');
    await writeFile(chartPath, '#TITLE Song\n#00111:01\n');

    const entries = await buildChartSelectionEntries(directory, [chartPath]);

    expect(entries.find((entry) => entry.kind === 'chart')).toMatchObject({ difficulty: 3, difficultyBasis: 'names' });
  });

  test('listChartFiles: picks up every chart extension the test/fixtures corpus uses', async () => {
    // The allow-list has the BMS-family extensions, KaleidBeat's `.bmd` and `.bmson`. Pointing it at the shared fixture directory keeps
    // it honest against real files instead of synthetic names — `.bml` in particular had no fixture to open.
    const files = await listChartFiles(resolve(rootDir, 'test/fixtures'));
    const extensions = new Set(files.map((file) => extname(file).toLowerCase()));

    expect(extensions).toEqual(new Set(['.bms', '.bme', '.bml', '.pms', '.bmd', '.bmson']));
    expect(files.some((file) => file.endsWith('7key-longnote.bml'))).toBe(true);
  });

  test('buildChartSelectionEntries: includes music metadata extras used by music-select', async () => {
    const bmsPath = resolve(rootDir, 'test/fixtures/four-measure-command-combo-test.bms');
    const bmsonPath = resolve(rootDir, 'test/fixtures/bmson-strict-features.bmson');

    const entries = await buildChartSelectionEntries(rootDir, [bmsPath, bmsonPath]);
    const bmsEntry = entries.find((entry) => entry.kind === 'chart' && entry.filePath === bmsPath);
    const bmsonEntry = entries.find((entry) => entry.kind === 'chart' && entry.filePath === bmsonPath);

    expect(bmsEntry).toMatchObject({
      kind: 'chart',
      subtitle: 'Visual 4-Bar Command Blocks',
      genre: 'TEST',
      comment: 'Each 4-measure block targets a different command combination set.',
    });
    expect(bmsonEntry).toMatchObject({
      kind: 'chart',
      subtitle: 'Strict',
      subartist: 'Alice, Bob',
      genre: 'TEST',
      bannerPath: 'banner.png',
    });
  });

  test('buildChartSelectionEntries: counts the notes a play scores (no FREE ZONE, .pms channel 17 is a key)', async () => {
    // Not mkdtemp: `fp` among its random letters would make channel 17 a foot pedal.
    const chartDir = join(tmpdir(), `be-music-chart-selection-notes-${process.pid}`);
    await mkdir(chartDir, { recursive: true });
    tempDirectories.push(chartDir);
    const body = ['#BPM 120', '#00111:01', '#00116:01', '#00117:01', '#00118:01'].join('\n');
    const bmsPath = join(chartDir, 'free-zone.bms');
    const pmsPath = join(chartDir, 'nine.pms');
    await writeFile(bmsPath, body);
    await writeFile(pmsPath, ['#BPM 120', '#00111:01', '#00112:01', '#00117:01'].join('\n'));

    const entries = await buildChartSelectionEntries(chartDir, [bmsPath, pmsPath]);
    const totalNotes = (path: string) => {
      const entry = entries.find((candidate) => candidate.kind === 'chart' && candidate.filePath === path);
      return entry?.kind === 'chart' ? entry.totalNotes : undefined;
    };
    expect(totalNotes(bmsPath)).toBe(3);
    expect(totalNotes(pmsPath)).toBe(3);
  });

  test('listChartFiles: finds MacBeat .mbm charts, whatever the case of the extension', async () => {
    const chartDir = await mkdtemp(join(tmpdir(), 'be-music-chart-selection-mbm-'));
    tempDirectories.push(chartDir);
    await writeFile(join(chartDir, 'mod.MBM'), '#00111:01');
    await writeFile(join(chartDir, 'readme.txt'), '');

    expect(await listChartFiles(chartDir)).toEqual([join(chartDir, 'mod.MBM')]);
  });

  test('buildChartSelectionEntries: counts a judged FREE ZONE once and leaves the scratch notes inside it out', async () => {
    const chartDir = await mkdtemp(join(tmpdir(), 'be-music-chart-selection-zone-'));
    tempDirectories.push(chartDir);
    const zonePath = join(chartDir, 'zone.bms');
    // A tap, a one-beat zone at the start of measure 1 with two scratch notes in it, and a scratch note after it.
    await writeFile(zonePath, ['#BPM 120', '#00011:01', '#001SF:01000000', '#00116:0101000000000100'].join('\n'));
    const entries = await buildChartSelectionEntries(chartDir, [zonePath]);
    const entry = entries.find((candidate) => candidate.kind === 'chart');
    expect(entry?.kind === 'chart' ? entry.totalNotes : undefined).toBe(3);
  });

  test('buildChartSelectionEntries: carries BMS #BANNER into music-select metadata', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-banner-'));
    tempDirectories.push(tempRoot);
    const chartPath = join(tempRoot, 'banner-test.bms');
    await writeFile(
      chartPath,
      ['#TITLE Banner Test', '#ARTIST Be-Music Dev Team', '#BANNER banner.bmp', '#PLAYER 1', '#BPM 120'].join('\n'),
    );

    const entries = await buildChartSelectionEntries(tempRoot, [chartPath]);
    const chartEntry = entries.find((entry) => entry.kind === 'chart' && entry.filePath === chartPath);

    expect(chartEntry).toMatchObject({
      kind: 'chart',
      bannerPath: 'banner.bmp',
    });
  });

  test('buildChartSelectionEntries: reports progress for every chart while building in parallel', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-progress-'));
    tempDirectories.push(tempRoot);

    const chartPaths = [join(tempRoot, 'alpha.bms'), join(tempRoot, 'beta.bms'), join(tempRoot, 'gamma.bms')];
    await Promise.all(
      chartPaths.map((chartPath, index) =>
        writeFile(
          chartPath,
          [`#TITLE Chart ${index + 1}`, '#ARTIST Be-Music Dev Team', '#PLAYER 1', '#BPM 120'].join('\n'),
        ),
      ),
    );

    const progressUpdates: Array<{ filePath: string; currentIndex: number; totalCount: number }> = [];
    const entries = await buildChartSelectionEntries(tempRoot, chartPaths, {
      onLoadingFile: (progress) => {
        progressUpdates.push(progress);
      },
    });

    expect(entries.filter((entry) => entry.kind === 'chart')).toHaveLength(chartPaths.length);
    expect(progressUpdates).toHaveLength(chartPaths.length);
    expect(progressUpdates.at(-1)).toMatchObject({
      currentIndex: chartPaths.length,
      totalCount: chartPaths.length,
    });
    expect(new Set(progressUpdates.map((progress) => progress.filePath))).toEqual(new Set(chartPaths));
  });

  test('buildChartSelectionEntries: completes large parallel loads without stalling on preview key resolution', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-stress-'));
    tempDirectories.push(tempRoot);

    const chartSource = [
      '#TITLE Stress',
      '#ARTIST Be-Music Dev Team',
      '#PLAYER 1',
      '#BPM 120',
      '#WAV01 sample.wav',
      '#00101:01',
    ].join('\n');
    const chartPaths = Array.from({ length: 128 }, (_, index) => join(tempRoot, `stress-${index}.bms`));
    await Promise.all(chartPaths.map((chartPath) => writeFile(chartPath, chartSource)));

    const entries = await Promise.race([
      buildChartSelectionEntries(tempRoot, chartPaths),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('chart selection build timed out')), 3_000);
      }),
    ]);

    expect(entries.filter((entry) => entry.kind === 'chart')).toHaveLength(chartPaths.length);
  });

  test('buildChartSelectionEntries: reuses cached summaries when chart content is unchanged', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-hit-'));
    const tempHome = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-home-'));
    tempDirectories.push(tempRoot, tempHome);
    process.env.HOME = tempHome;

    const chartPath = join(tempRoot, 'cached-hit.bms');
    const originalSource = ['#TITLE Cache Hit', '#ARTIST Be-Music Dev Team', '#PLAYER 1', '#BPM 120'].join('\n');
    await writeFile(chartPath, originalSource);

    const firstEntries = await buildChartSelectionEntries(tempRoot, [chartPath]);
    const firstChart = firstEntries.find((entry) => entry.kind === 'chart' && entry.filePath === chartPath);
    expect(firstChart).toMatchObject({
      kind: 'chart',
      title: 'Cache Hit',
      artist: 'Be-Music Dev Team',
    });

    const initialStat = await stat(chartPath);
    const parser = await import('@be-music/chart-parser');
    const parseChartSpy = vi.spyOn(parser, 'parseChart');
    const shiftedMtime = new Date(initialStat.mtimeMs + 10_000);
    await utimes(chartPath, shiftedMtime, shiftedMtime);

    const secondEntries = await buildChartSelectionEntries(tempRoot, [chartPath]);
    const secondChart = secondEntries.find((entry) => entry.kind === 'chart' && entry.filePath === chartPath);
    expect(secondChart).toMatchObject({
      kind: 'chart',
      title: 'Cache Hit',
      artist: 'Be-Music Dev Team',
    });
    expect(parseChartSpy).not.toHaveBeenCalled();

    const cachePath = join(tempHome, '.be-music', 'chart-selection-cache.json');
    const cacheJSON = JSON.parse(await readFile(cachePath, 'utf8')) as {
      entries: Record<
        string,
        {
          contentHash: string;
          cacheHash: string;
          summary: Record<string, unknown>;
        }
      >;
    };
    const [cacheEntry] = Object.values(cacheJSON.entries);
    expect(cacheEntry).toBeDefined();
    expect(cacheEntry?.contentHash).toEqual(expect.any(String));
    expect(cacheEntry?.cacheHash).toEqual(expect.any(String));
    expect(cacheEntry?.summary.filePath).toBeUndefined();
  });

  test('buildChartSelectionEntries: invalidates cached summaries when cache contents are tampered without updating cacheHash', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-tamper-'));
    const tempHome = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-home-'));
    tempDirectories.push(tempRoot, tempHome);
    process.env.HOME = tempHome;

    const chartPath = join(tempRoot, 'cached-tamper.bms');
    await writeFile(chartPath, ['#TITLE Original', '#ARTIST Be-Music Dev Team', '#PLAYER 1', '#BPM 120'].join('\n'));

    await buildChartSelectionEntries(tempRoot, [chartPath]);

    const cachePath = join(tempHome, '.be-music', 'chart-selection-cache.json');
    const cacheJSON = JSON.parse(await readFile(cachePath, 'utf8')) as {
      entries: Record<
        string,
        {
          contentHash: string;
          cacheHash: string;
          summary: Record<string, unknown>;
        }
      >;
    };
    const [contentHash] = Object.keys(cacheJSON.entries);
    cacheJSON.entries[contentHash]!.summary.title = 'Tampered';
    await writeFile(cachePath, `${JSON.stringify(cacheJSON, null, 2)}\n`, 'utf8');

    const parser = await import('@be-music/chart-parser');
    const parseChartSpy = vi.spyOn(parser, 'parseChart');

    const secondEntries = await buildChartSelectionEntries(tempRoot, [chartPath]);
    const secondChart = secondEntries.find((entry) => entry.kind === 'chart' && entry.filePath === chartPath);

    expect(secondChart).toMatchObject({
      kind: 'chart',
      title: 'Original',
    });
    expect(parseChartSpy).toHaveBeenCalled();
  });

  test('buildChartSelectionEntries: reads the charts again when the cache has an earlier format', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-format-'));
    const tempHome = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-home-'));
    tempDirectories.push(tempRoot, tempHome);
    process.env.HOME = tempHome;

    const chartPath = join(tempRoot, 'cached-format.bmson');
    const info = { title: 'Preview', init_bpm: 120, resolution: 240, preview_music: 'preview.ogg' };
    await writeFile(chartPath, JSON.stringify({ version: '1.0.0', info, sound_channels: [] }));
    await buildChartSelectionEntries(tempRoot, [chartPath]);

    // Format 7 had the summaries of bmson charts without their preview file.
    const cachePath = join(tempHome, '.be-music', 'chart-selection-cache.json');
    const cacheJSON = JSON.parse(await readFile(cachePath, 'utf8')) as { format: string };
    cacheJSON.format = 'be-music-player-chart-selection-cache/7';
    await writeFile(cachePath, JSON.stringify(cacheJSON), 'utf8');

    const parser = await import('@be-music/chart-parser');
    const parseChartSpy = vi.spyOn(parser, 'parseChart');
    const entries = await buildChartSelectionEntries(tempRoot, [chartPath]);
    expect(entries.find((entry) => entry.kind === 'chart')).toMatchObject({ title: 'Preview' });
    expect(parseChartSpy).toHaveBeenCalled();
    const { format } = JSON.parse(await readFile(cachePath, 'utf8')) as { format: string };
    expect(format).not.toBe(cacheJSON.format);
  });

  test('buildChartSelectionEntries: invalidates cached summaries when chart contents change without size or mtime changes', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-miss-'));
    const tempHome = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-home-'));
    tempDirectories.push(tempRoot, tempHome);
    process.env.HOME = tempHome;

    const chartPath = join(tempRoot, 'cached-miss.bms');
    const firstSource = ['#TITLE First', '#ARTIST Be-Music Dev Team', '#PLAYER 1', '#BPM 120'].join('\n');
    const secondSource = ['#TITLE Other', '#ARTIST Be-Music Dev Team', '#PLAYER 1', '#BPM 120'].join('\n');
    expect(Buffer.byteLength(firstSource)).toBe(Buffer.byteLength(secondSource));
    await writeFile(chartPath, firstSource);

    const firstEntries = await buildChartSelectionEntries(tempRoot, [chartPath]);
    const firstChart = firstEntries.find((entry) => entry.kind === 'chart' && entry.filePath === chartPath);
    expect(firstChart).toMatchObject({
      kind: 'chart',
      title: 'First',
    });

    const initialStat = await stat(chartPath);
    await writeFile(chartPath, secondSource);
    await utimes(chartPath, initialStat.atime, initialStat.mtime);

    const secondEntries = await buildChartSelectionEntries(tempRoot, [chartPath]);
    const secondChart = secondEntries.find((entry) => entry.kind === 'chart' && entry.filePath === chartPath);
    expect(secondChart).toMatchObject({
      kind: 'chart',
      title: 'Other',
    });
  });

  test('buildChartSelectionEntries: reuses cached summaries for newly added files with identical content at different paths', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-path-agnostic-'));
    const tempHome = await mkdtemp(join(tmpdir(), 'be-music-chart-cache-home-'));
    tempDirectories.push(tempRoot, tempHome);
    process.env.HOME = tempHome;

    const firstPath = join(tempRoot, 'first.bms');
    const secondPath = join(tempRoot, 'nested', 'second.bms');
    const source = ['#TITLE Shared', '#ARTIST Be-Music Dev Team', '#PLAYER 1', '#BPM 120'].join('\n');
    await mkdir(dirname(secondPath), { recursive: true });
    await writeFile(firstPath, source);

    await buildChartSelectionEntries(tempRoot, [firstPath]);

    const parser = await import('@be-music/chart-parser');
    const parseChartSpy = vi.spyOn(parser, 'parseChart');
    await writeFile(secondPath, source);

    const entries = await buildChartSelectionEntries(tempRoot, [firstPath, secondPath]);
    const chartEntries = entries.filter((entry) => entry.kind === 'chart');

    expect(chartEntries).toHaveLength(2);
    expect(chartEntries).toContainEqual(
      expect.objectContaining({
        kind: 'chart',
        filePath: secondPath,
        title: 'Shared',
        artist: 'Be-Music Dev Team',
      }),
    );
    expect(parseChartSpy).not.toHaveBeenCalled();

    const cachePath = join(tempHome, '.be-music', 'chart-selection-cache.json');
    const cacheJSON = JSON.parse(await readFile(cachePath, 'utf8')) as {
      entries: Record<string, unknown>;
    };
    expect(Object.keys(cacheJSON.entries)).toHaveLength(1);
  });
});
