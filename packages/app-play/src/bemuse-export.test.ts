import { parseBMS } from '@be-music/chart-parser';
import { bemuseChartEntry, bemuseSongEntry, packBemuseAssets } from '@be-music/chart-writer';
import { describe, expect, test } from 'vite-plus/test';
import {
  bemusePackPayload,
  extractBemuseAssetFile,
  parseBemuseAssetIndex,
  parseBemuseServerIndex,
} from './bemuse-server.ts';

/**
 * The Registry's Bemuse export (`@be-music/chart-writer`) read back by the player's Bemuse reader: a package the
 * exporter writes must load here as a Bemuse server would serve it.
 */
describe('Bemuse export read by the player', () => {
  test('every packed sound comes back byte for byte, and the song lists its charts', () => {
    const sounds = [
      { name: 'kick.ogg', bytes: new Uint8Array(2_000_000).fill(1) },
      { name: 'snare.ogg', bytes: new Uint8Array(900_000).fill(2) },
      { name: 'hat.ogg', bytes: new Uint8Array(700_000).fill(3) },
      { name: 'bass.ogg', bytes: new Uint8Array(12).fill(4) },
    ];
    const { metadata, chunks } = packBemuseAssets(sounds);
    const base = 'https://files.example/releases/r/bemuse/';
    const assetIndex = parseBemuseAssetIndex(JSON.parse(JSON.stringify(metadata)), `${base}assets/metadata.json`);
    expect(assetIndex.chunkURLs).toEqual(chunks.map((chunk) => `${base}assets/${chunk.path}`));
    expect(assetIndex.chunkHashes).toEqual(chunks.map((chunk) => chunk.hash));
    for (const sound of sounds) {
      const file = assetIndex.files.find((entry) => entry.name === sound.name)!;
      const payload = bemusePackPayload(chunks[file.chunk]!.bytes);
      expect(extractBemuseAssetFile(payload, file)).toEqual(sound.bytes);
    }

    const entry = bemuseChartEntry(parseBMS('#TITLE Song\n#ARTIST A\n#BPM 150\n#WAV01 kick.ogg\n#00111:01'), {
      md5: '0123456789abcdef0123456789abcdef',
      file: 'song.bms',
    });
    const song = { id: 'distribution', path: base, ...bemuseSongEntry([entry]) };
    const index = parseBemuseServerIndex(
      JSON.parse(JSON.stringify({ songs: [song] })),
      'https://registry.example/bemuse/index.json',
    );
    expect(index.tracks[0]).toMatchObject({
      id: 'distribution',
      title: 'Song',
      baseURL: base,
      assetIndexURL: `${base}assets/metadata.json`,
      charts: [{ file: 'song.bms', md5: '0123456789abcdef0123456789abcdef' }],
    });
  });
});
