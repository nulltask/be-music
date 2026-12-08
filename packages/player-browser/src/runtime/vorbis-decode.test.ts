import { describe, expect, test } from 'vite-plus/test';
import { executeBrowserTask } from '../compute/tasks.ts';
import { decodeVorbisTask, isOggVorbis, type DecodedVorbis } from './vorbis-decode.ts';
import { OGG_VORBIS_PROBE, OGG_VORBIS_PROBE_ONSET_FRAME, OGG_VORBIS_PROBE_SAMPLE_RATE } from './vorbis-probe-sound.ts';

const probe = (): Uint8Array => Uint8Array.from(atob(OGG_VORBIS_PROBE), (character) => character.charCodeAt(0));
const onsetOf = (samples: Float32Array): number => samples.findIndex((sample) => Math.abs(sample) > 0.25);

describe('isOggVorbis', () => {
  test('reads the Vorbis identification header of the first Ogg page', () => {
    expect(isOggVorbis(probe())).toBe(true);
  });

  test('refuses other Ogg codecs, other containers and a cut header', () => {
    const opus = probe();
    opus.set(new TextEncoder().encode('OpusHead'), 28);
    expect(isOggVorbis(opus)).toBe(false);
    expect(isOggVorbis(new TextEncoder().encode('RIFF\0\0\0\0WAVEfmt \0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0'))).toBe(
      false,
    );
    expect(isOggVorbis(probe().subarray(0, 34))).toBe(false);
    expect(isOggVorbis(new Uint8Array())).toBe(false);
  });
});

describe('decodeVorbisTask', () => {
  test('decodes the whole stream at its own rate, from its first frame to its last granule position', async () => {
    const decoded = await decodeVorbisTask({ bytes: probe() });
    expect(decoded.sampleRate).toBe(OGG_VORBIS_PROBE_SAMPLE_RATE);
    expect(decoded.channels).toHaveLength(1);
    // 40 ms at 44.1 kHz: the stream's end trim is applied at the end.
    expect(decoded.channels[0]!.length).toBe(1764);
    expect(onsetOf(decoded.channels[0]!)).toBe(OGG_VORBIS_PROBE_ONSET_FRAME);
  });

  test('decodes one stream after another on one decoder, also when they are asked for together', async () => {
    const results = await Promise.all([1, 2, 3].map(() => decodeVorbisTask({ bytes: probe() })));
    for (const decoded of results) expect(onsetOf(decoded.channels[0]!)).toBe(OGG_VORBIS_PROBE_ONSET_FRAME);
  });

  test('rejects a stream without audio and decodes the next one', async () => {
    // The three header packets only: the first two Ogg pages of the probe.
    const bytes = probe();
    let offset = 0;
    for (let page = 0; page < 2; page += 1) {
      const segments = bytes[offset + 26]!;
      let body = 0;
      for (let index = 0; index < segments; index += 1) body += bytes[offset + 27 + index]!;
      offset += 27 + segments + body;
    }
    await expect(decodeVorbisTask({ bytes: bytes.slice(0, offset) })).rejects.toThrow();
    expect((await decodeVorbisTask({ bytes: probe() })).channels[0]!.length).toBe(1764);
  });

  test('runs as the decode-vorbis compute task', async () => {
    const decoded = (await executeBrowserTask('decode-vorbis', { bytes: probe() })) as DecodedVorbis;
    expect(decoded.channels[0]!.length).toBe(1764);
  });
});
