import { expect, test } from 'vite-plus/test';
import { unreferencedMedia } from './unreferenced-media.ts';

const bytesOf = (charts: Record<string, string>) =>
  new Map(Object.entries(charts).map(([path, text]) => [path, new TextEncoder().encode(text)]));
const unreferenced = (charts: Record<string, string>, files: string[]) =>
  unreferencedMedia([...Object.keys(charts), ...files], bytesOf(charts));

test('names the sounds, images and videos no chart uses, and no other file', () => {
  const chart =
    '#TITLE full\n#STAGEFILE stage.png\n#WAV01 kick.wav\n#WAV02 never-played.wav\n#BMP01 bga.mpg\n#00111:01';
  expect(
    unreferenced({ 's/a.bms': chart }, [
      's/KICK.ogg',
      's/never-played.wav',
      's/stage.png',
      's/bga.mpg',
      's/full.wav',
      's/jacket.jpg',
      's/making.mp4',
      's/readme.txt',
      's/りどみ.txt',
      's/song.flp',
    ]),
  ).toEqual(['s/full.wav', 's/jacket.jpg', 's/making.mp4']);
});

test('keeps what any one of the charts uses', () => {
  const charts = { 's/a.bms': '#WAV01 a.wav', 's/b.bms': '#WAV01 b.wav' };
  expect(unreferenced(charts, ['s/a.wav', 's/b.wav', 's/c.wav'])).toEqual(['s/c.wav']);
});

test('keeps the files of every branch, and the one an #EXWAV takes the place of', () => {
  const chart = [
    '#PATH_WAV snd',
    '#WAV01 plain.wav',
    '#EXWAV01 pv 0 9000 ex tra.wav',
    '#RANDOM 2',
    '#IF 1',
    '#WAV02 one.wav',
    '#BMP01 one.bmp',
    '#ENDIF',
    '#IF 2',
    '#WAV02 two',
    '#ENDIF',
    '#ENDRANDOM',
  ].join('\n');
  const used = ['s/snd/plain.wav', 's/snd/ex tra.wav', 's/snd/one.ogg', 's/one.png', 's/snd/two.wav'];
  expect(unreferenced({ 's/a.bms': chart }, [...used, 's/snd/three.wav'])).toEqual(['s/snd/three.wav']);
});

test('keeps a video under the name the chart gives beside the one the player takes', () => {
  expect(unreferenced({ 'a.bms': '#BMP01 bga.mpg' }, ['bga.mpg', 'bga.mp4', 'bga2.mp4'])).toEqual(['bga2.mp4']);
});

test('keeps a sound whose name starts with preview, and no other file of that name', () => {
  const files = ['s/preview.ogg', 's/Preview_auto.WAV', 's/preview.png', 's/preview/full.wav', 's/my preview.wav'];
  expect(unreferenced({ 's/a.bms': '#WAV01 a.wav' }, files)).toEqual(files.slice(2));
});

test('reads the names of a bmson', () => {
  const chart = JSON.stringify({
    version: '1.0.0',
    info: { title: 't', init_bpm: 120, resolution: 240, eyecatch_image: 'eye.png', preview_music: 'pre.ogg' },
    sound_channels: [
      { name: 'a.wav', notes: [{ x: 1, y: 0, l: 0, c: false }] },
      { name: 'silent.wav', notes: [] },
    ],
    bga: { bga_header: [{ id: 1, name: 'b.png' }], bga_events: [], layer_events: [], poor_events: [] },
  });
  expect(unreferenced({ 'a.bmson': chart }, ['a.wav', 'silent.wav', 'eye.png', 'pre.ogg', 'b.png', 'c.png'])).toEqual([
    'c.png',
  ]);
});

test('says nothing without a chart, or with one it cannot read', () => {
  expect(unreferenced({}, ['a.wav'])).toEqual([]);
  expect(unreferenced({ 'a.bms': '', 'b.bmson': '{' }, ['a.wav'])).toEqual([]);
  expect(unreferenced({ 'a.bms': '', 'b.lrs': '' }, ['a.wav'])).toEqual([]);
  expect(unreferencedMedia(['a.bms', 'a.wav'], new Map())).toEqual([]);
});
