import { describe, expect, test } from 'vite-plus/test';
import { bemuseSoundName, planBemuseExport, type BemuseChartInput } from './bemuse-export.ts';

const encode = (text: string) => new TextEncoder().encode(text);
const chart = (path: string, text: string, chartId = path): BemuseChartInput => ({
  path,
  chartId,
  md5: '0'.repeat(32),
  bytes: encode(text),
});
const SEVEN = '#00118:01'; // a note on lane 6 (channel 18) makes it 7K

describe('bemuseSoundName', () => {
  test('names a sound as Bemuse looks it up first', () => {
    expect(bemuseSoundName('Kick.WAV')).toBe('Kick.ogg');
    expect(bemuseSoundName('drums\\snare.wav')).toBe('drums/snare.ogg');
    expect(bemuseSoundName('noext')).toBe('noext.ogg');
    expect(bemuseSoundName('.hidden')).toBe('.hidden.ogg');
    expect(bemuseSoundName('a.b/c')).toBe('a.b/c.ogg');
  });
});

describe('planBemuseExport', () => {
  test('exports the 5K and 7K BMS charts of one folder with every sound they name', () => {
    const files = ['song/a.bms', 'song/b.bme', 'song/kick.wav', 'song/Snare.ogg', 'other/c.bms', 'song/dp.bms'];
    const plan = planBemuseExport(
      [
        chart('song/a.bms', `#TITLE A\n#WAV01 kick.wav\n#WAV02 snare.wav\n#00111:0102\n${SEVEN}`),
        chart('song/b.bme', `#TITLE B\n#WAV01 KICK.WAV\n#00111:01`),
        chart('other/c.bms', `#TITLE C\n#WAV01 kick.wav\n#00111:01`),
        chart('song/dp.bms', `#TITLE D\n#WAV01 kick.wav\n#00121:01`),
      ],
      files,
    );
    expect(plan.folder).toBe('song/');
    expect(plan.charts.map((entry) => [entry.path, entry.entry.file, entry.entry.keys])).toEqual([
      ['song/a.bms', 'a.bms', '7K'],
      ['song/b.bme', 'b.bme', '5K'],
    ]);
    // The pack holds each sound once, under the chart's own name, whatever file it resolved to.
    expect(plan.sounds).toEqual([
      { name: 'kick.ogg', sourcePath: 'song/kick.wav' },
      { name: 'snare.ogg', sourcePath: 'song/Snare.ogg' },
    ]);
    expect(plan.excluded).toEqual([
      { path: 'other/c.bms', reason: 'other-folder' },
      { path: 'song/dp.bms', reason: 'unsupported-keys' },
    ]);
  });

  test('leaves out charts Bemuse could not load the sounds of', () => {
    const plan = planBemuseExport(
      [
        chart('a.bms', '#WAV01 kick.wav\n#00111:01'),
        chart('b.bms', '#WAV01 kick.mp3\n#00111:01'),
        chart('c.bms', '#WAV01 gone.wav\n#00111:01'),
        chart('d.bms', '#PATH_WAV sounds/\n#WAV01 kick.wav\n#00111:01'),
        chart('e.pms', '#WAV01 kick.wav\n#00111:01'),
      ],
      ['a.bms', 'b.bms', 'c.bms', 'd.bms', 'e.pms', 'kick.wav', 'kick.mp3'],
    );
    expect(plan.charts.map((entry) => entry.path)).toEqual(['a.bms']);
    expect(plan.excluded).toEqual([
      { path: 'b.bms', reason: 'sound-name-collision' },
      { path: 'c.bms', reason: 'unresolved-assets' },
      { path: 'd.bms', reason: 'path-wav' },
      { path: 'e.pms', reason: 'not-bms' },
    ]);
  });

  test('packs the sounds only a #RANDOM branch names, and needs the ones an object plays', () => {
    const random = (...lines: string[]) =>
      ['#WAV01 kick.wav', SEVEN, '#RANDOM 2', '#IF 2', ...lines, '#ENDIF', '#ENDRANDOM'].join('\n');
    const plan = planBemuseExport(
      [
        chart('a.bms', random('#WAV02 snare.wav', '#WAV03 unused.wav', '#00112:02')),
        chart('b.bms', random('#WAV02 gone.wav', '#00112:02')),
      ],
      ['a.bms', 'b.bms', 'kick.wav', 'snare.wav'],
    );
    expect(plan.charts.map((entry) => entry.path)).toEqual(['a.bms']);
    expect(plan.sounds.map((sound) => sound.name)).toEqual(['kick.ogg', 'snare.ogg']);
    expect(plan.excluded).toEqual([{ path: 'b.bms', reason: 'unresolved-assets' }]);
  });
});
