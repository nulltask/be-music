import { describe, expect, it } from 'vite-plus/test';
import { loadLR2SkinFromSourceFiles, readLR2SkinForState } from './skin.ts';

function loadSkin(directive: string, width = 1920, height = 1080) {
  return loadLR2SkinFromSourceFiles(
    new Map([
      [
        'theme/play.lr2skin',
        new TextEncoder().encode(
          [
            '#INFORMATION,0,Resolution fixture,Be-Music',
            directive,
            '#IMAGE,chrome.png',
            '#SRC_IMAGE,0,0,0,0,100,100,1,1,0,0',
            `#DST_IMAGE,0,0,120,240,${width - 120},${height - 240},0,255,255,255,255`,
          ].join('\n'),
        ),
      ],
    ]),
  );
}

describe('LR2 CSV resolution declarations', () => {
  it.each([
    [0, 640, 480],
    [1, 1280, 720],
    [2, 1920, 1080],
    [3, 3840, 2160],
  ])('maps index %i to %i × %i and keeps authored coordinates', (index, width, height) => {
    // The deliberate FHD rectangle must not override an explicit smaller resolution.
    const skin = loadSkin(`#RESOLUTION,${index}`);
    expect(skin).toMatchObject({ width, height });
    expect(skin?.images[0]?.destination).toMatchObject({ x: 120, y: 240, w: 1800, h: 840 });
  });

  it.each(['#RESOLUTION,1,', '#RESOLUTION, 1 , '])('accepts an empty trailing height: %s', (directive) => {
    expect(loadSkin(directive)).toMatchObject({ width: 1280, height: 720 });
  });

  it('retains explicit width,height as an extension', () => {
    expect(loadSkin('#RESOLUTION,1600,900')).toMatchObject({ width: 1600, height: 900 });
  });

  it.each([
    '',
    '#RESOLUTION',
    '#RESOLUTION,',
    '#RESOLUTION, ',
    '#RESOLUTION,-1',
    '#RESOLUTION,4',
    '#RESOLUTION,1.5',
    '#RESOLUTION,nope',
    '#RESOLUTION,Infinity',
    '#RESOLUTION,1280',
    '#RESOLUTION,1280,0',
    '#RESOLUTION,0,720',
    '#RESOLUTION,1280,-1',
    '#RESOLUTION,1280,NaN',
  ])('keeps coordinate detection after a missing or invalid declaration: %s', (directive) => {
    expect(loadSkin(directive)).toMatchObject({ width: 1920, height: 1080 });
  });

  it('keeps the classic 640 × 480 canvas when neither declaration nor coordinates require HD', () => {
    expect(loadSkin('', 640, 480)).toMatchObject({ width: 640, height: 480 });
  });

  it('does not erase an earlier valid declaration after an invalid one', () => {
    expect(loadSkin('#RESOLUTION,1\n#RESOLUTION,-1')).toMatchObject({ width: 1280, height: 720 });
  });

  it.each([
    ['1920,1080', 1920, 1080],
    ['1280,720', 1280, 720],
    ['320,1080', 640, 1080],
    ['1920,-1', 1920, 480],
  ])('takes the screen size of an #INFORMATION row: %s', (size, width, height) => {
    expect(loadSkin(`#INFORMATION,0,Sized,Be-Music,,0,${size}`, 640, 480)).toMatchObject({ width, height });
  });

  it.each(['', '1280', '1280,', '0,720', 'nope,720'])('ignores an incomplete #INFORMATION size: %s', (size) => {
    expect(loadSkin(`#INFORMATION,0,Sized,Be-Music,,0,${size}`)).toMatchObject({ width: 1920, height: 1080 });
  });

  it('lets a #RESOLUTION row after the #INFORMATION row decide', () => {
    const directives = '#INFORMATION,0,Sized,Be-Music,,0,1920,1080\n#RESOLUTION,1';
    expect(loadSkin(directives)).toMatchObject({ width: 1280, height: 720 });
  });

  it.each(['#RESOLUTION,3', '#INFORMATION,0,Sized,Be-Music,,0,3840,2160'])(
    'ignores a size an included file declares: %s',
    (directive) => {
      const encode = (rows: readonly string[]) => new TextEncoder().encode(rows.join('\n'));
      const included = [
        directive,
        '#IMAGE,chrome.png',
        '#SRC_IMAGE,0,0,0,0,100,100,1,1,0,0',
        '#DST_IMAGE,0,0,0,0,1280,720,0,255,255,255,255',
      ];
      const skin = loadLR2SkinFromSourceFiles(
        new Map([
          ['theme/play.lr2skin', encode(['#INFORMATION,0,Included,Be-Music', '#INCLUDE,parts.csv'])],
          ['theme/parts.csv', encode(included)],
        ]),
      );
      expect(skin).toMatchObject({ width: 1280, height: 720 });
    },
  );
});

describe('the canvas of a skin read again for a state', () => {
  const load = (...rows: string[]) =>
    loadLR2SkinFromSourceFiles(
      new Map([['theme/play.lr2skin', new TextEncoder().encode(['#INFORMATION,0,HD,Be-Music', ...rows].join('\n'))]]),
      { parseOps: [32] },
    )!;
  const panel = (w: number, h: number) => [
    '#SRC_IMAGE,0,0,0,0,100,100,1,1,0,0',
    `#DST_IMAGE,0,0,0,0,${w},${h},0,255,255,255,255`,
  ];

  it('stays the one the skin was loaded with, though the state shows only small elements', () => {
    const skin = load('#IMAGE,a.png', '#IF,32', ...panel(1280, 720), '#ELSE', ...panel(300, 200), '#ENDIF');
    expect(skin).toMatchObject({ width: 1280, height: 720 });
    const read = readLR2SkinForState(skin, new Set());
    expect(read).not.toBe(skin);
    expect(read.images[0]?.destination).toMatchObject({ w: 300, h: 200 });
    expect(read).toMatchObject({ width: 1280, height: 720 });
  });

  it('follows a #RESOLUTION row the state reads', () => {
    const skin = load('#IMAGE,a.png', '#IF,32', ...panel(1280, 720), '#ELSE', '#RESOLUTION,2', '#ENDIF');
    expect(readLR2SkinForState(skin, new Set())).toMatchObject({ width: 1920, height: 1080 });
  });
});
